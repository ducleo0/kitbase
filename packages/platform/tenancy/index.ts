import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import pino from 'pino';
import { z } from 'zod';
import { appDatabases } from './internal/state.js';
import { systemPurposeSchema, type SystemPurpose } from './system-tables.js';
import { assertDeploymentReady } from '../registry/deployment.js';
import type { ManifestSnapshot } from '../registry/snapshot.js';

export type { SystemPurpose } from './system-tables.js';
export type { Transaction } from 'kysely';

// C03 checks the current request permissions. C01-S07 populates them after membership validation.
const actorSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('user'),
    accountId: z.uuid(),
    role: z.enum(['owner', 'staff']),
    permissions: z.set(z.string()).optional(),
    via: z
      .object({
        kind: z.literal('agent'),
        agentRunId: z.uuid(),
        conversationId: z.uuid(),
      })
      .optional(),
  }),
  z.object({
    kind: z.literal('account'),
    accountId: z.uuid(),
    email: z.email(),
  }),
  z.object({ kind: z.literal('customer') }),
  z.object({ kind: z.literal('system'), name: z.string().min(1) }),
]);
export type Actor = z.infer<typeof actorSchema>;
export interface Tenancy<Database> {
  withWorkspace<Result>(
    workspaceId: string,
    actor: Actor,
    fn: (tx: Transaction<Database>) => Promise<Result>,
    options?: { isolationLevel: 'serializable' | 'repeatable read' },
  ): Promise<Result>;
  withSystem<Result>(
    purpose: SystemPurpose,
    fn: (tx: Transaction<Database>) => Promise<Result>,
  ): Promise<Result>;
  close(): Promise<void>;
}
interface TenancyOptions {
  registrySnapshots?: readonly ManifestSnapshot[];
  appUrl: string;
  sysUrl: string;
  appPoolSize?: number;
  sysPoolSize?: number;
  logger?: {
    info: (fields: { purpose: SystemPurpose }, message: string) => void;
  };
}

async function assertRuntimeRole<Database>(
  db: Kysely<Database>,
  expectedRole: string,
): Promise<void> {
  const result = await sql<{ safe: boolean }>`
    select current_user = ${expectedRole}
      and not rolsuper and not rolbypassrls and not rolcreaterole
      and not rolcreatedb and not rolinherit
      and not exists (select 1 from pg_auth_members where member = r.oid)
      and not exists (select 1 from pg_class where relowner = r.oid)
      as safe
    from pg_roles r where rolname = current_user
  `.execute(db);
  if (!result.rows[0]?.safe)
    throw new Error(
      `Unsafe database credentials: expected restricted ${expectedRole}`,
    );
}

export async function createTenancy<Database>(
  options: TenancyOptions,
): Promise<Tenancy<Database>> {
  const app = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({
        connectionString: z.url().parse(options.appUrl),
        max: options.appPoolSize ?? 10,
      }),
    }),
  });
  const sys = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({
        connectionString: z.url().parse(options.sysUrl),
        max: options.sysPoolSize ?? 3,
      }),
    }),
  });
  try {
    await assertRuntimeRole(app, 'kitbase_app');
    await assertRuntimeRole(sys, 'kitbase_sys');
    if (options.registrySnapshots)
      await assertDeploymentReady(
        app as Kysely<unknown>,
        options.registrySnapshots,
      );
  } catch (error) {
    await Promise.all([app.destroy(), sys.destroy()]);
    throw error;
  }
  const logger = options.logger ?? pino();
  const tenancy: Tenancy<Database> = {
    async withWorkspace(workspaceId, actor, fn, options) {
      const validatedWorkspace = z.uuid().parse(workspaceId);
      const validatedActor = actorSchema.parse(actor);
      return app
        .transaction()
        .setIsolationLevel(options?.isolationLevel ?? 'read committed')
        .execute(async (tx) => {
          await sql`select set_config('app.workspace_id', ${validatedWorkspace}, true), set_config('app.actor', ${JSON.stringify(validatedActor, (_key, value: unknown) => (value instanceof Set ? [...value].sort() : value))}, true)`.execute(
            tx,
          );
          return fn(tx);
        });
    },
    async withSystem(purpose, fn) {
      const validatedPurpose = systemPurposeSchema.parse(purpose);
      logger.info({ purpose: validatedPurpose }, 'System transaction');
      return sys.transaction().execute(fn);
    },
    async close() {
      await Promise.all([app.destroy(), sys.destroy()]);
    },
  };
  appDatabases.set(tenancy, app as Kysely<unknown>);
  return tenancy;
}

// Better Auth needs a long-lived Kysely adapter rather than a request transaction.
// This narrowly scoped factory owns its restricted sys pool; callers must close it.
export async function createAuthDatabase(
  sysUrl: string,
): Promise<Kysely<unknown>> {
  const db = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: z.url().parse(sysUrl), max: 3 }),
    }),
  });
  try {
    await assertRuntimeRole(db, 'kitbase_sys');
  } catch (error) {
    await db.destroy();
    throw error;
  }
  return db;
}

// Authentication policy and server administration need only the system entry
// point. Keep this pool separate from Better Auth's transactions so concurrent
// creation hooks cannot exhaust the same pool while waiting on policy queries.
export async function createSystemTenancy(
  sysUrl: string,
  logger: TenancyOptions['logger'] = pino(),
): Promise<Pick<Tenancy<unknown>, 'withSystem' | 'close'>> {
  const database = await createAuthDatabase(sysUrl);
  return {
    async withSystem(purpose, fn) {
      const validatedPurpose = systemPurposeSchema.parse(purpose);
      logger.info({ purpose: validatedPurpose }, 'System transaction');
      return database.transaction().execute(fn);
    },
    close: () => database.destroy(),
  };
}
