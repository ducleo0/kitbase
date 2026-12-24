import { createServer, type Server } from 'node:http';
import { PgBoss, type JobWithMetadata } from 'pg-boss';
import { sql } from 'kysely';
import pino from 'pino';
import { z } from 'zod';
import {
  createAuthDatabase,
  createSystemTenancy,
  createTenancy,
} from './tenancy/index.js';
import { createModuleRegistry, type ModuleRegistry } from './registry/index.js';
import { platformModules } from './registry/core.js';
import { startOutboxDispatcher } from './events/runtime.js';
import {
  consumeEvent,
  createSubscriberBus,
  subscriberJobSchema,
} from './events/consumer.js';
import { PermanentJobError } from './events/errors.js';
import {
  deliverInvitationEvent,
  invitationSubscriberId,
} from './identity/invitation-delivery.js';
import { smtpMailer, type Mailer } from './mail/index.js';
import { mailEnvironment, smtpConfig } from './mail/config.js';
import { checkOutboxLag, cleanupInfrastructure } from './events/maintenance.js';
import { parseEnvironment } from './env.js';
export { PermanentJobError } from './events/errors.js';
export { EnvironmentError, exitOnEnvironmentError } from './env.js';

const jobEnvelopeSchema = z.object({
  jobType: z.string().min(1).max(200),
  workspaceId: z.uuid().optional(),
});

export type JobHandler = (job: JobWithMetadata<unknown>) => Promise<void>;

export const retryPolicies = {
  internal: {
    retryLimit: 5,
    retryDelay: 5,
    retryBackoff: true,
    retryDelayMax: 600,
  },
  external: {
    retryLimit: 10,
    retryDelay: 10,
    retryBackoff: true,
    retryDelayMax: 3600,
  },
} as const;

export interface WorkerRuntimeOptions {
  databaseUrl: string;
  appDatabaseUrl?: string;
  registry?: ModuleRegistry;
  invitationDelivery?: { mailer: Mailer; secret: string; origin: string };
  healthPort?: number;
  logger?: pino.Logger;
  handlers?: readonly { queue: string; handler: JobHandler }[];
  shutdownTimeoutMs?: number;
  superviseIntervalSeconds?: number;
  cronMonitorIntervalSeconds?: number;
}

export interface WorkerRuntime {
  boss: PgBoss;
  close(): Promise<void>;
  isReady(): boolean;
}

export interface WorkerSignalHost {
  on(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
  exit(code: number): unknown;
}

export function installWorkerShutdownHandlers(
  runtime: WorkerRuntime,
  host: WorkerSignalHost = process,
): void {
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    host.on(signal, () => {
      if (stopping) return;
      stopping = true;
      void runtime.close().then(
        () => host.exit(0),
        () => host.exit(1),
      );
    });
  }
}

const workerEnv = z.object({
  DATABASE_APP_URL: z
    .url()
    .default('postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase'),
  DATABASE_SYS_URL: z
    .url()
    .default('postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase'),
  WORKERS_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  INVITATION_TOKEN_SECRET: z.string().min(32),
  APP_ORIGIN: z.url().default('http://127.0.0.1:5173'),
  NODE_ENV: z.string().optional(),
  ...mailEnvironment,
});

export async function startWorkerRuntime(
  options: WorkerRuntimeOptions,
): Promise<WorkerRuntime> {
  const logger = options.logger ?? pino();
  const registry = options.registry ?? createModuleRegistry(platformModules);
  const roleDb = await createAuthDatabase(options.databaseUrl);
  const role = await sql<{
    safe: boolean;
    canCreateSchema: boolean;
    canCreateDatabase: boolean;
    ownsTables: boolean;
  }>`select
      not r.rolsuper and not r.rolbypassrls and not r.rolcreaterole
        and not r.rolcreatedb and not r.rolinherit as safe,
      has_schema_privilege(current_user, 'pgboss', 'CREATE') as "canCreateSchema",
      has_database_privilege(current_user, current_database(), 'CREATE') as "canCreateDatabase",
      exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('pgboss') and c.relowner = r.oid) as "ownsTables"
    from pg_roles r where r.rolname = current_user`.execute(roleDb);
  if (
    role.rows.length !== 1 ||
    !role.rows[0]?.safe ||
    role.rows[0].canCreateSchema ||
    role.rows[0].canCreateDatabase ||
    role.rows[0].ownsTables
  ) {
    await roleDb.destroy();
    throw new Error('Unsafe worker database role');
  }
  await roleDb.destroy();
  const system = await createSystemTenancy(options.databaseUrl);

  const boss = new PgBoss({
    connectionString: options.databaseUrl,
    max: 5,
    schema: 'pgboss',
    migrate: false,
    createSchema: false,
    schedule: true,
    supervise: true,
    ...(options.cronMonitorIntervalSeconds
      ? { cronMonitorIntervalSeconds: options.cronMonitorIntervalSeconds }
      : {}),
    ...(options.superviseIntervalSeconds
      ? { superviseIntervalSeconds: options.superviseIntervalSeconds }
      : {}),
  });
  boss.on('error', (error) => {
    const code =
      'code' in error && typeof error.code === 'string'
        ? error.code
        : 'unknown';
    logger.error(
      { event: 'worker.database_error', code },
      'Worker database error',
    );
  });
  boss.on('warning', () => {
    logger.warn({ event: 'worker.warning' }, 'Worker warning');
  });
  await boss.start();
  const schemaVersion = await boss.schemaVersion().catch(() => null);
  if (schemaVersion !== 46) {
    await boss.stop({ graceful: false });
    throw new Error('Worker database schema is not migrated');
  }
  const requiredQueues = [
    'internal',
    'external',
    'dlq.internal',
    'dlq.external',
    'platform.cleanup',
    'platform.outbox_lag',
    '__pgboss__send-it',
    ...(options.handlers ?? []).map(({ queue }) => queue),
    ...registry
      .list()
      .flatMap((module) =>
        (module.subscriptions ?? []).flatMap((subscriber) => [
          subscriber.id,
          `dlq.${subscriber.id}`,
        ]),
      ),
  ];
  for (const queue of requiredQueues) {
    if (!(await boss.getQueue(queue))) {
      await boss.stop({ graceful: false });
      throw new Error('Worker queue is not provisioned');
    }
  }
  const subscribers = registry
    .list()
    .flatMap((module) => module.subscriptions ?? [])
    .filter(
      (subscriber) =>
        subscriber.kind === 'internal' ||
        (subscriber.id === invitationSubscriberId &&
          options.invitationDelivery !== undefined),
    );
  if (subscribers.length && !options.appDatabaseUrl) {
    await boss.stop({ graceful: false });
    await system.close();
    throw new Error('Subscriber workers require an app database URL');
  }
  const tenancy =
    subscribers.length && options.appDatabaseUrl
      ? await createTenancy({
          appUrl: options.appDatabaseUrl,
          sysUrl: options.databaseUrl,
          registrySnapshots: registry.snapshots(),
          logger,
        })
      : undefined;
  const bus = tenancy ? createSubscriberBus(tenancy, registry) : undefined;
  const handlers = [
    { queue: 'platform.cleanup', handler: () => cleanupInfrastructure(system) },
    {
      queue: 'platform.outbox_lag',
      handler: () => checkOutboxLag(system, logger),
    },
    ...(options.handlers ?? []),
    ...subscribers.map((subscriber) => ({
      queue: subscriber.id,
      handler: async (job: JobWithMetadata<unknown>) => {
        if (!tenancy || !bus) throw new Error('Missing subscriber tenancy');
        if (subscriber.id === invitationSubscriberId) {
          if (!options.invitationDelivery)
            throw new PermanentJobError('smtp.not_configured');
          return deliverInvitationEvent({
            tenancy,
            data: job.data,
            ...options.invitationDelivery,
          });
        }
        await consumeEvent({
          tenancy,
          bus,
          registry,
          subscriberId: subscriber.id,
          data: job.data,
        });
      },
    })),
  ];
  if (
    new Set(handlers.map((handler) => handler.queue)).size !== handlers.length
  ) {
    await tenancy?.close();
    await boss.stop({ graceful: false });
    await system.close();
    throw new Error('Duplicate worker handler');
  }
  for (const { queue, handler } of handlers) {
    await boss.work(
      queue,
      {
        includeMetadata: true,
        localConcurrency:
          subscribers.find((item) => item.id === queue)?.kind === 'external'
            ? 3
            : 5,
        pollingIntervalSeconds: 0.5,
      },
      async (jobs) => {
        const job = jobs[0];
        if (!job) return;
        try {
          await handler(job);
        } catch (error) {
          const code =
            error instanceof PermanentJobError
              ? error.code
              : error &&
                  typeof error === 'object' &&
                  'code' in error &&
                  typeof error.code === 'string'
                ? error.code
                : 'unknown';
          const safeCode = /^[a-z][a-z0-9_.:-]{0,199}$/i.test(code)
            ? code
            : 'unknown';
          if (
            error instanceof PermanentJobError ||
            job.retryCount >= job.retryLimit
          ) {
            await system.withSystem('job.queue', (tx) =>
              sql`update pgboss.job_common set retry_limit = retry_count,deletion_seconds=2592000 where name = ${queue} and id = ${job.id} and state = 'active'`.execute(
                tx,
              ),
            );
            await boss.fail(queue, job.id, { message: safeCode });
            const envelope = jobEnvelopeSchema.safeParse(job.data);
            const subscriber = subscribers.find((item) => item.id === queue);
            const event = subscriberJobSchema.safeParse(job.data);
            await system.withSystem('ops.jobs', (tx) =>
              sql`insert into platform.job_failure(queue, job_type, subscriber, job_id, related_workspace_id, event_id, aggregate_type, aggregate_id, ordered, error_code, attempts)
                values (${queue}, ${envelope.success ? envelope.data.jobType : queue}, ${subscriber?.id ?? null}, ${job.id}, ${event.success ? event.data.workspaceId : envelope.success ? (envelope.data.workspaceId ?? null) : null}, ${event.success ? event.data.eventId : null},
                ${subscriber?.ordered && job.singletonKey ? job.singletonKey.slice(0, job.singletonKey.indexOf(':')) : null},
                ${subscriber?.ordered && job.singletonKey ? job.singletonKey.slice(job.singletonKey.indexOf(':') + 1) : null},
                ${subscriber?.ordered ?? false}, ${safeCode}, ${job.retryCount + 1})
                on conflict (queue, job_id) do update set failed_at=now(), error_code=excluded.error_code,attempts=excluded.attempts,resolution=null,resolved_by=null,resolved_at=null,resolution_reason=null`.execute(
                tx,
              ),
            );
            logger.error(
              {
                alert: 'job.failed',
                queue,
                jobId: job.id,
                errorCode: safeCode,
                attempts: job.retryCount + 1,
              },
              'Background job failed',
            );
            if (subscriber?.ordered)
              logger.error(
                {
                  alert: 'ordered.blocked',
                  subscriber: subscriber.id,
                  aggregateKey: job.singletonKey,
                  jobId: job.id,
                },
                'Ordered aggregate blocked',
              );
            return;
          }
          return Promise.reject(new Error(safeCode));
        }
      },
    );
  }

  await boss.schedule(
    'platform.cleanup',
    '0 20 * * *',
    {},
    { tz: 'UTC', missed: 'skip', ...retryPolicies.internal },
  );
  await boss.schedule(
    'platform.outbox_lag',
    '* * * * *',
    {},
    { tz: 'UTC', missed: 'skip', ...retryPolicies.internal },
  );
  await boss.send(
    'platform.outbox_lag',
    {},
    {
      singletonKey: 'startup',
      singletonSeconds: 60,
      ...retryPolicies.internal,
    },
  );
  const dispatcher = await startOutboxDispatcher({
    databaseUrl: options.databaseUrl,
    registry,
    boss,
    logger,
  });
  let ready = true;
  let healthServer: Server | undefined;
  if (options.healthPort) {
    healthServer = createServer((_request, response) => {
      response.writeHead(ready ? 200 : 503, {
        'content-type': 'application/json',
      });
      response.end(JSON.stringify({ status: ready ? 'ok' : 'stopping' }));
    });
    await new Promise<void>((resolve, reject) => {
      healthServer?.once('error', reject);
      healthServer?.listen(options.healthPort, '127.0.0.1', resolve);
    });
  }
  return {
    boss,
    isReady: () => ready,
    async close() {
      if (!ready) return;
      ready = false;
      if (healthServer)
        await new Promise<void>((resolve) =>
          healthServer.close(() => {
            resolve();
          }),
        );
      try {
        await dispatcher.close();
        await boss.stop({
          graceful: true,
          timeout: options.shutdownTimeoutMs ?? 25_000,
        });
      } finally {
        await tenancy?.close();
        await system.close();
      }
    },
  };
}

/** Throws `EnvironmentError` (names only, no values) before connecting. */
export function startWorkersFromEnvironment(
  registry?: ModuleRegistry,
  source: Readonly<Record<string, string | undefined>> = process.env,
): Promise<WorkerRuntime> {
  const env = parseEnvironment(workerEnv, source);
  // Same SMTP and public-origin rules as the API (ADR-022 §4, §5).
  const mail = smtpConfig(env);
  return startWorkerRuntime({
    databaseUrl: env.DATABASE_SYS_URL,
    appDatabaseUrl: env.DATABASE_APP_URL,
    healthPort: env.WORKERS_HEALTH_PORT,
    shutdownTimeoutMs: 25_000,
    invitationDelivery: {
      mailer: smtpMailer(mail),
      secret: env.INVITATION_TOKEN_SECRET,
      origin: env.APP_ORIGIN,
    },
    ...(registry ? { registry } : {}),
  });
}
