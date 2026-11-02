import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PgBoss } from '../../packages/platform/node_modules/pg-boss/dist/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import { consumeEvent } from '../../packages/platform/events/consumer.js';
import { resolveJobFailure } from '../../packages/platform/events/operations.js';
import { startWorkerRuntime } from '../../packages/platform/worker-runtime.js';
import {
  defineCommand,
  type CommandContext,
} from '../../packages/sdk/src/command.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineQuery } from '../../packages/sdk/src/query.js';
import type { SubscriberContext } from '../../packages/sdk/src/subscriber.js';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
let appUrl: string, sysUrl: string;
let calls = 0;
let handler: (ctx: SubscriberContext) => Promise<void>;
let orderedHandler: (ctx: SubscriberContext) => Promise<void> = async () => {};
const actor = { kind: 'system' as const, name: 'fixture' };
const workspaceA = crypto.randomUUID(),
  workspaceB = crypto.randomUUID();
const account = crypto.randomUUID();
const write = defineCommand({
  name: 'consumer.write',
  permission: 'consumer.manage',
  sources: ['system'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.object({}),
  output: z.object({}),
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: CommandContext<unknown>) {
    await sql`insert into consumer.item(workspace_id,id,value) values (${ctx.workspaceId},${crypto.randomUUID()},1)`.execute(
      ctx.db,
    );
    return {};
  },
});
const forbidden = defineCommand({
  ...write,
  name: 'consumer.admin_only',
  sources: ['admin'],
});
const denied = defineCommand({
  ...write,
  name: 'consumer.denied',
  handler: (ctx: CommandContext<unknown>) => ctx.reject('workspace.forbidden'),
});
const unrelated = defineCommand({
  ...write,
  name: 'unrelated.write',
  permission: 'unrelated.manage',
});
const dependency = defineCommand({
  ...write,
  name: 'dependency.write',
  permission: 'dependency.manage',
});
const install = defineCommand({
  ...write,
  name: 'consumer.install',
  inverse: { kind: 'none', reason: 'fixture' },
  input: z.object({ status: z.enum(['active', 'disabled']) }),
  async handler(ctx: CommandContext<unknown>, input: { status: string }) {
    await sql`insert into identity.workspace(id,name,created_by) values (${ctx.workspaceId},'fixture',${account}) on conflict(id) do nothing`.execute(
      ctx.db,
    );
    await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${ctx.workspaceId},${crypto.randomUUID()},${account},'consumer@example.test','owner') on conflict(workspace_id,account_id) do nothing`.execute(
      ctx.db,
    );
    for (const module of ['consumer', 'dependency', 'unrelated']) {
      await sql`insert into platform.module_install(workspace_id,module_id,version,status) values (${ctx.workspaceId},${module},'1.0.0',${input.status}) on conflict(workspace_id,module_id) do update set status=excluded.status`.execute(
        ctx.db,
      );
    }
    return {};
  },
});
async function installModules(
  workspaceId: string,
  status: 'active' | 'disabled',
) {
  const setup = new CommandBus({ tenancy, commands: () => [install] });
  const result = await setup.applyDirect({
    workspaceId,
    actor,
    source: { kind: 'system', job: 'fixture' },
    idempotencyKey: crypto.randomUUID(),
    commands: [{ name: install.name, input: { status } }],
  });
  expect(result.status, JSON.stringify(result)).toBe('applied');
}
const read = defineQuery({
  name: 'consumer.read',
  permission: 'consumer.manage',
  input: z.object({ workspace: z.uuid() }),
  output: z.number(),
  async handler(ctx: { actor: typeof actor; db: Transaction<unknown> }, input) {
    return (
      await sql`select * from consumer.item where workspace_id=${input.workspace}`.execute(
        ctx.db,
      )
    ).rows.length;
  },
});
const moduleBase = {
  version: '1.0.0',
  labelKey: 'nav.settings',
  dependsOn: {},
  permissions: [{ key: 'consumer.manage', labelKey: 'nav.settings' }],
  tables: {},
  commands: [],
  queries: [],
  events: [],
  migrations: 'fixture',
};
const registry = createModuleRegistry([
  ...platformModules,
  defineModule({
    ...moduleBase,
    id: 'dependency',
    permissions: [{ key: 'dependency.manage', labelKey: 'nav.settings' }],
    commands: [dependency],
  }),
  defineModule({
    ...moduleBase,
    id: 'unrelated',
    permissions: [{ key: 'unrelated.manage', labelKey: 'nav.settings' }],
    commands: [unrelated],
  }),
  defineModule({
    ...moduleBase,
    id: 'consumer',
    dependsOn: { dependency: '^1.0.0' },
    commands: [write, forbidden, denied],
    queries: [read],
    events: [
      {
        type: 'consumer.changed',
        version: 1,
        aggregateType: 'item',
        payload: z.object({}),
      },
    ],
    subscriptions: [
      {
        id: 'consumer.ordered',
        on: ['consumer.changed'],
        kind: 'internal',
        ordered: true,
        retry: 'internal',
        handler: (ctx: SubscriberContext) => orderedHandler(ctx),
      },
      {
        id: 'consumer.receive',
        on: ['consumer.changed'],
        kind: 'internal',
        ordered: false,
        retry: 'internal',
        handler: async (ctx: SubscriberContext) => {
          calls++;
          await handler(ctx);
        },
      },
    ],
  }),
]);
async function event(
  workspaceId = workspaceA,
  version = 1,
  type = 'consumer.changed',
) {
  const eventId = crypto.randomUUID();
  await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,command_run_id,occurred_at) values (${eventId},${workspaceId},${type},${version},'item',${crypto.randomUUID()},1,'{}','{}',${crypto.randomUUID()},now())`.execute(
    admin,
  );
  return { workspaceId, eventId };
}
function consume(data: unknown) {
  return consumeEvent({
    tenancy,
    bus,
    registry,
    subscriberId: 'consumer.receive',
    data,
  });
}
async function orderedEvent(seq: number, aggregateId: string, prevSeq: number) {
  const eventId = crypto.randomUUID();
  await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,command_run_id,occurred_at,dispatched_at) values (${eventId},${workspaceA},'consumer.changed',1,'item',${aggregateId},${seq},'{}','{}',${crypto.randomUUID()},now(),now())`.execute(
    admin,
  );
  return { eventId, workspaceId: workspaceA, prevSeq };
}
function consumeOrdered(data: unknown) {
  return consumeEvent({
    tenancy,
    bus,
    registry,
    subscriberId: 'consumer.ordered',
    data,
  });
}
async function count(table: string, workspaceId: string, eventId?: string) {
  return tenancy.withWorkspace(
    workspaceId,
    actor,
    async (tx) =>
      (
        await sql`select * from ${sql.table(table)} ${eventId ? sql`where event_id=${eventId}` : sql``}`.execute(
          tx,
        )
      ).rows.length,
  );
}
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const url = (role: string) => {
    const value = new URL(adminUrl);
    value.username = role;
    value.password = `${role}_test`;
    return value.toString();
  };
  appUrl = url('kitbase_app');
  sysUrl = url('kitbase_sys');
  await migrateDatabase({
    adminUrl,
    appUrl,
    sysUrl,
    deployment: { registry, build: 'consumer-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified","createdAt","updatedAt") values (${account},'Consumer','consumer@example.test',true,now(),now())`.execute(
    admin,
  );
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema consumer authorization kitbase_owner`.execute(tx);
    await sql`create table consumer.item(workspace_id uuid not null,id uuid not null,value integer not null,primary key(workspace_id,id))`.execute(
      tx,
    );
    await sql`select platform.register_business_table('consumer.item'::regclass,'workspace_id',array['value'])`.execute(
      tx,
    );
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  for (const workspace of [workspaceA, workspaceB])
    await installModules(workspace, 'active');
  bus = new CommandBus({
    tenancy,
    registry,
    moduleAccess: createWorkspaceModuleAccess(() => registry).commandGate,
    commands: () => [write, forbidden, denied, unrelated, dependency],
  });
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

it('orders delivered predecessors, ignores old events and isolates aggregates and workspaces', async () => {
  const aggregate = crypto.randomUUID();
  const one = await orderedEvent(1, aggregate, 0);
  const two = await orderedEvent(2, aggregate, 1);
  const three = await orderedEvent(3, aggregate, 2);
  const seen: string[] = [];
  orderedHandler = async (ctx) => {
    await Promise.resolve(seen.push(ctx.event.seq));
  };
  await expect(consumeOrdered(two)).rejects.toThrow('ordered.waiting');
  await consumeOrdered(await orderedEvent(1, crypto.randomUUID(), 0));
  expect(seen).toEqual(['1']);
  seen.length = 0;
  await consumeOrdered(one);
  await consumeOrdered(two);
  await consumeOrdered(three);
  await sql`delete from platform.processed_event where event_id=${one.eventId}`.execute(
    admin,
  );
  await consumeOrdered(one);
  await consumeOrdered(three);
  expect(seen).toEqual(['1', '2', '3']);
  await expect(
    consumeOrdered({ ...one, workspaceId: workspaceB }),
  ).rejects.toMatchObject({ code: 'event.not_found' });
  const hidden = await tenancy.withWorkspace(workspaceB, actor, (tx) =>
    sql`select * from platform.consumer_cursor where aggregate_id=${aggregate}`.execute(
      tx,
    ),
  );
  expect(hidden.rows).toHaveLength(0);
});

it('uses delivered predecessors for filtered events and skips queued work while inactive', async () => {
  const aggregate = crypto.randomUUID();
  const one = await orderedEvent(1, aggregate, 0);
  const three = await orderedEvent(3, aggregate, 1);
  const seen: string[] = [];
  orderedHandler = async (ctx) => {
    await Promise.resolve(seen.push(ctx.event.seq));
  };
  await consumeOrdered(one);
  await consumeOrdered(three);
  const four = await orderedEvent(4, aggregate, 3);
  await installModules(workspaceA, 'disabled');
  try {
    await consumeOrdered(four);
  } finally {
    await installModules(workspaceA, 'active');
  }
  await consumeOrdered(await orderedEvent(6, aggregate, 4));
  expect(seen).toEqual(['1', '3', '6']);
});

it('pg-boss FIFO blocks retrying and failed keys, leaves other keys free, and resumes 1,2,3 after ops retry', async () => {
  const boss = new PgBoss({
    connectionString: sysUrl,
    migrate: false,
    createSchema: false,
    schedule: false,
    supervise: true,
    superviseIntervalSeconds: 1,
    queueCacheIntervalSeconds: 1,
  });
  await boss.start();
  const aggregate = crypto.randomUUID();
  const seen: string[] = [];
  orderedHandler = async (ctx) => {
    await Promise.resolve(seen.push(ctx.event.seq));
  };
  try {
    const data = await orderedEvent(1, aggregate, 0);
    const first = await boss.send('consumer.ordered', data, {
      singletonKey: `item:${aggregate}`,
    });
    await boss.send('consumer.ordered', await orderedEvent(2, aggregate, 1), {
      singletonKey: `item:${aggregate}`,
    });
    await boss.send('consumer.ordered', await orderedEvent(3, aggregate, 2), {
      singletonKey: `item:${aggregate}`,
    });
    const [job] = await boss.fetch('consumer.ordered');
    expect(job?.id).toBe(first);
    if (!first) throw new Error('fixture.job_missing');
    await boss.fail('consumer.ordered', first);
    expect(await boss.fetch('consumer.ordered')).toHaveLength(0);
    await sql`update pgboss.job_common set state='failed' where id=${first}`.execute(
      admin,
    );
    const failure = (
      await sql<{
        id: string;
      }>`insert into platform.job_failure(queue,job_type,subscriber,job_id,related_workspace_id,event_id,ordered,error_code,attempts) values ('consumer.ordered','consumer.ordered','consumer.ordered',${first},${workspaceA},${data.eventId},true,'fixture.failed',1) returning id`.execute(
        admin,
      )
    ).rows[0];
    if (!failure) throw new Error('fixture.failure_missing');
    const listed = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        fileURLToPath(
          new URL(
            '../../packages/platform/events/operations-cli.ts',
            import.meta.url,
          ),
        ),
        'list',
        '--unresolved',
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, DATABASE_SYS_URL: sysUrl },
      },
    );
    expect(listed.status).toBe(0);
    expect(listed.stdout).toContain(failure.id);
    expect(await boss.fetch('consumer.ordered')).toHaveLength(0);
    const other = crypto.randomUUID();
    const otherId = await boss.send(
      'consumer.ordered',
      await orderedEvent(1, other, 0),
      { singletonKey: `item:${other}` },
    );
    const independentJobs: Awaited<ReturnType<typeof boss.fetch>> = [];
    await expect
      .poll(
        async () => {
          independentJobs.push(...(await boss.fetch('consumer.ordered')));
          return independentJobs[0]?.id;
        },
        { timeout: 10_000 },
      )
      .toBe(otherId);
    const independent = independentJobs[0];
    expect(independent?.id).toBe(otherId);
    if (!independent) throw new Error('fixture.job_missing');
    await consumeOrdered(independent.data);
    await boss.complete('consumer.ordered', independent.id);
    seen.length = 0;
    await resolveJobFailure(tenancy, {
      failureId: failure.id,
      operation: 'retry',
      actor: 'test',
      reason: 'dependency_restored',
    });
    for (let n = 1; n <= 3; n++) {
      const nextJobs: Awaited<ReturnType<typeof boss.fetch>> = [];
      await expect
        .poll(
          async () => {
            nextJobs.push(...(await boss.fetch('consumer.ordered')));
            return nextJobs.length > 0;
          },
          { timeout: 10_000 },
        )
        .toBe(true);
      const next = nextJobs[0];
      expect(next).toBeDefined();
      if (!next) throw new Error('fixture.job_missing');
      await consumeOrdered(next.data);
      await boss.complete('consumer.ordered', next.id);
    }
    expect(seen).toEqual(['1', '2', '3']);
  } finally {
    await boss.stop();
  }
});

it('validates operator identity and reason, retries failures and skips atomically without a handler', async () => {
  const aggregate = crypto.randomUUID();
  const one = await orderedEvent(1, aggregate, 0);
  const two = await orderedEvent(2, aggregate, 1);
  const boss = new PgBoss({
    connectionString: sysUrl,
    migrate: false,
    createSchema: false,
    schedule: false,
    supervise: false,
  });
  await boss.start();
  try {
    const jobId = await boss.send('consumer.ordered', one, {
      singletonKey: `item:${aggregate}`,
    });
    await sql`update pgboss.job_common set state='failed',retry_count=5 where id=${jobId}`.execute(
      admin,
    );
    const failure = (
      await sql<{
        id: string;
      }>`insert into platform.job_failure(queue,job_type,subscriber,job_id,related_workspace_id,event_id,ordered,error_code,attempts) values ('consumer.ordered','consumer.ordered','consumer.ordered',${jobId},${workspaceA},${one.eventId},true,'fixture.failed',6) returning id`.execute(
        admin,
      )
    ).rows[0];
    if (!failure) throw new Error('fixture.failure_missing');
    await expect(
      resolveJobFailure(tenancy, {
        failureId: failure.id,
        operation: 'retry',
        actor: '',
        reason: 'transient_failure',
      }),
    ).rejects.toThrow();
    await expect(
      resolveJobFailure(tenancy, {
        failureId: failure.id,
        operation: 'skip',
        actor: 'test',
        reason: 'free text',
      }),
    ).rejects.toThrow();
    await sql`update pgboss.job set created_on=now()-interval '29 days 1 second' where id=${jobId}::uuid`.execute(
      admin,
    );
    await expect(
      resolveJobFailure(tenancy, {
        failureId: failure.id,
        operation: 'retry',
        actor: 'test',
        reason: 'transient_failure',
      }),
    ).rejects.toThrow('ops.retry_expired');
    await sql`update pgboss.job set created_on=now() where id=${jobId}::uuid`.execute(
      admin,
    );
    await resolveJobFailure(tenancy, {
      failureId: failure.id,
      operation: 'retry',
      actor: 'test',
      reason: 'transient_failure',
    });
    expect(
      (
        await sql<{
          state: string;
        }>`select state from pgboss.job_common where id=${jobId}`.execute(admin)
      ).rows[0]?.state,
    ).toBe('retry');
    await sql`update pgboss.job_common set state='failed' where id=${jobId}`.execute(
      admin,
    );
    await expect(consumeOrdered(two)).rejects.toThrow('ordered.waiting');
    const seen: string[] = [];
    orderedHandler = async (ctx) => {
      await Promise.resolve(seen.push(ctx.event.seq));
    };
    const interrupted: Tenancy<unknown> = {
      ...tenancy,
      async withSystem(purpose, fn) {
        return tenancy.withSystem(purpose, async (tx) => {
          await fn(tx);
          throw new Error('fixture.interrupted_after_workspace_commit');
        });
      },
    };
    await expect(
      resolveJobFailure(interrupted, {
        failureId: failure.id,
        operation: 'skip',
        actor: 'test',
        reason: 'approved_skip',
      }),
    ).rejects.toThrow('fixture.interrupted_after_workspace_commit');
    expect(
      (
        await sql`select 1 from pgboss.job where id=${jobId}::uuid and state='failed'`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(1);
    expect(
      (
        await sql`select 1 from platform.processed_event where event_id=${one.eventId}::uuid and outcome='skipped_by_operator'`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(1);
    await resolveJobFailure(tenancy, {
      failureId: failure.id,
      operation: 'skip',
      actor: 'test',
      reason: 'approved_skip',
    });
    await resolveJobFailure(tenancy, {
      failureId: failure.id,
      operation: 'skip',
      actor: 'test',
      reason: 'approved_skip',
    });
    await consumeOrdered(one);
    await consumeOrdered(two);
    expect(seen).toEqual(['2']);
    const audit = (
      await sql<{
        resolution: string;
        resolved_by: string;
        resolution_reason: string;
      }>`select resolution,resolved_by,resolution_reason from platform.job_failure where id=${failure.id}`.execute(
        admin,
      )
    ).rows[0];
    expect(audit).toEqual({
      resolution: 'skip',
      resolved_by: 'test',
      resolution_reason: 'approved_skip',
    });
  } finally {
    await boss.stop();
  }
});

it('isolates public queries, writes through commands and journals the subscriber source', async () => {
  for (const workspaceId of [workspaceA, workspaceB]) {
    expect(
      (
        await bus.applyDirect({
          workspaceId,
          actor,
          source: { kind: 'system', job: 'fixture' },
          idempotencyKey: crypto.randomUUID(),
          commands: [{ name: 'consumer.write', input: {} }],
        })
      ).status,
    ).toBe('applied');
  }
  const job = await event();
  handler = async (ctx) => {
    expect(await ctx.query('consumer.read', { workspace: workspaceA })).toBe(1);
    expect(await ctx.query('consumer.read', { workspace: workspaceB })).toBe(0);
    expect('db' in ctx).toBe(false);
    await ctx.execute([{ name: 'consumer.write', input: {} }]);
  };
  await consume(job);
  expect(await count('platform.processed_event', workspaceA, job.eventId)).toBe(
    1,
  );
  const history = await tenancy.withWorkspace(workspaceA, actor, (tx) =>
    sql<{
      source: { kind: string; job: string };
    }>`select source from platform.command_run where source->>'job'='subscriber:consumer.receive'`.execute(
      tx,
    ),
  );
  expect(history.rows.at(-1)?.source).toEqual({
    kind: 'system',
    job: 'subscriber:consumer.receive',
  });
  const visible = await bus.listHistory(workspaceA, {
    kind: 'user',
    accountId: account,
    role: 'owner',
    permissions: new Set(['commands.view_history']),
  });
  expect(
    visible.runs.some((run) => run.source === 'subscriber:consumer.receive'),
  ).toBe(true);
});
it('T6 rejects a foreign event before the handler and rejects invalid type/version', async () => {
  const before = calls;
  const foreign = await event(workspaceB);
  await expect(
    consume({ ...foreign, workspaceId: workspaceA }),
  ).rejects.toMatchObject({ code: 'event.not_found' });
  await expect(consume(await event(workspaceA, 2))).rejects.toMatchObject({
    code: 'event.unsupported_version',
  });
  await expect(
    consume(await event(workspaceA, 1, 'consumer.other')),
  ).rejects.toMatchObject({ code: 'event.type_forbidden' });
  expect(calls).toBe(before);
});
it('serializes parallel duplicate delivery and survives delivery again after commit', async () => {
  const job = await event();
  const before = await count('consumer.item', workspaceA),
    invoked = calls;
  handler = async (ctx) => {
    await ctx.execute([{ name: 'consumer.write', input: {} }]);
  };
  await Promise.all([consume(job), consume(job)]);
  // A new connection pool and bus model delivery after the worker restarts;
  // the durable mark must own deduplication, not process-local state.
  const restarted = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  try {
    await consumeEvent({
      tenancy: restarted,
      bus: new CommandBus({
        tenancy: restarted,
        registry,
        moduleAccess: createWorkspaceModuleAccess(() => registry).commandGate,
        commands: () => [write, forbidden, denied, unrelated, dependency],
      }),
      registry,
      subscriberId: 'consumer.receive',
      data: job,
    });
  } finally {
    await restarted.close();
  }
  expect(await count('consumer.item', workspaceA)).toBe(before + 1);
  expect(calls).toBe(invoked + 1);
});
it.each([
  'throw',
  'second_batch',
  'caught_second_batch',
  'unawaited_second_batch',
] as const)('rolls back commands and processed marks on %s', async (mode) => {
  const job = await event(),
    before = await count('consumer.item', workspaceA);
  handler = async (ctx) => {
    await ctx.execute([{ name: 'consumer.write', input: {} }]);
    if (mode === 'throw') throw new Error('fixture.failure');
    const second = ctx.execute([{ name: 'consumer.write', input: {} }]);
    if (mode === 'unawaited_second_batch') {
      void second.catch(() => undefined);
      return;
    }
    if (mode === 'caught_second_batch') {
      try {
        await second;
      } catch {
        /* Wrapper must remain poisoned. */
      }
      return;
    }
    await second;
  };
  await expect(consume(job)).rejects.toThrow();
  expect(await count('consumer.item', workspaceA)).toBe(before);
  expect(await count('platform.processed_event', workspaceA, job.eventId)).toBe(
    0,
  );
  handler = async (ctx) => {
    await ctx.execute([{ name: 'consumer.write', input: {} }]);
  };
  await consume(job);
  expect(await count('consumer.item', workspaceA)).toBe(before + 1);
});
it.each(['consumer.admin_only', 'consumer.denied', 'unrelated.write'])(
  'rejects %s permanently and journals rejection independently',
  async (name) => {
    const job = await event();
    handler = async (ctx) => {
      await ctx.execute([{ name, input: {} }]);
    };
    await expect(consume(job)).rejects.toMatchObject({
      code:
        name === 'consumer.denied'
          ? 'workspace.forbidden'
          : 'command.source_forbidden',
    });
    expect(
      await count('platform.processed_event', workspaceA, job.eventId),
    ).toBe(0);
    expect(
      (
        await sql`select * from platform.command_run where status='rejected' and source->>'job'='subscriber:consumer.receive'`.execute(
          admin,
        )
      ).rows.length,
    ).toBeGreaterThan(0);
  },
);
it('permits dependency commands and handlers without commands, skips inactive modules', async () => {
  handler = async (ctx) => {
    await ctx.execute([{ name: 'dependency.write', input: {} }]);
  };
  await consume(await event());
  handler = () => Promise.resolve();
  const empty = await event();
  await consume(empty);
  expect(
    await count('platform.processed_event', workspaceA, empty.eventId),
  ).toBe(1);
  await installModules(workspaceB, 'disabled');
  const before = calls,
    skipped = await event(workspaceB);
  await consume(skipped);
  expect(calls).toBe(before);
  expect(
    (
      await sql<{
        outcome: string;
      }>`select outcome from platform.processed_event where event_id=${skipped.eventId}`.execute(
        admin,
      )
    ).rows[0]?.outcome,
  ).toBe('skipped_inactive');
});
it('enforces processed_event RLS and business-table command guards', async () => {
  await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
    expect(
      (
        await sql`select * from platform.processed_event where workspace_id=${workspaceB}`.execute(
          tx,
        )
      ).rows,
    ).toEqual([]);
  });
  await expect(
    tenancy.withWorkspace(workspaceA, actor, (tx) =>
      sql`insert into platform.processed_event(workspace_id,subscriber,event_id) values (${workspaceB},'consumer.receive',${crypto.randomUUID()})`.execute(
        tx,
      ),
    ),
  ).rejects.toThrow();
  await expect(
    tenancy.withWorkspace(workspaceA, actor, (tx) =>
      sql`insert into consumer.item(workspace_id,id,value) values (${workspaceA},${crypto.randomUUID()},1)`.execute(
        tx,
      ),
    ),
  ).rejects.toThrow();
});

it('routes T6 to the subscriber DLQ and records safe event failure metadata', async () => {
  const foreign = await event(workspaceB);
  await sql`update platform.outbox_event set dispatched_at=now()`.execute(
    admin,
  );
  const before = calls;
  const runtime = await startWorkerRuntime({
    databaseUrl: sysUrl,
    appDatabaseUrl: appUrl,
    registry,
    shutdownTimeoutMs: 1000,
  });
  try {
    const id = await runtime.boss.send('consumer.receive', {
      ...foreign,
      workspaceId: workspaceA,
    });
    await expect
      .poll(
        async () =>
          (
            await sql`select * from platform.job_failure where job_id=${id}`.execute(
              admin,
            )
          ).rows[0],
        { timeout: 10_000, interval: 100 },
      )
      .toMatchObject({
        subscriber: 'consumer.receive',
        related_workspace_id: workspaceA,
        event_id: foreign.eventId,
        ordered: false,
        error_code: 'event.not_found',
        attempts: 1,
      });
    await expect
      .poll(
        async () =>
          (
            await sql`select 1 from pgboss.job_common where name='dlq.consumer.receive' and data->>'eventId'=${foreign.eventId}`.execute(
              admin,
            )
          ).rows.length,
        { timeout: 10_000, interval: 100 },
      )
      .toBe(1);
    expect(calls).toBe(before);
    const aggregate = crypto.randomUUID();
    const orderedId = await runtime.boss.send(
      'consumer.ordered',
      {
        ...foreign,
        workspaceId: workspaceA,
        prevSeq: 0,
      },
      { singletonKey: `item:${aggregate}` },
    );
    await expect
      .poll(
        async () =>
          (
            await sql`select f.*,j.deletion_seconds from platform.job_failure f join pgboss.job j on j.id=f.job_id::uuid and j.name=f.queue where f.job_id=${orderedId}`.execute(
              admin,
            )
          ).rows[0],
        { timeout: 10_000, interval: 100 },
      )
      .toMatchObject({
        subscriber: 'consumer.ordered',
        aggregate_type: 'item',
        aggregate_id: aggregate,
        ordered: true,
        error_code: 'event.not_found',
        deletion_seconds: 2_592_000,
      });
  } finally {
    await runtime.close();
  }
});

it('QA: public queries complete when concurrent handlers occupy the app pool', async () => {
  await installModules(workspaceB, 'active');
  const limited = await createTenancy({
    appUrl,
    sysUrl,
    appPoolSize: 2,
    logger: { info: () => undefined },
  });
  const bounded: Tenancy<unknown> = {
    ...limited,
    withWorkspace: (workspaceId, jobActor, fn, options) =>
      limited.withWorkspace(
        workspaceId,
        jobActor,
        async (tx) => {
          if (options?.readOnly) return fn(tx);
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            return await Promise.race([
              fn(tx),
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                  reject(new Error('QA app pool acquisition deadlock'));
                }, 1500);
              }),
            ]);
          } finally {
            if (timer) clearTimeout(timer);
          }
        },
        options,
      ),
  };
  let entered = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  handler = async (ctx) => {
    if (++entered === 2) release();
    await ready;
    await ctx.query('consumer.read', { workspace: ctx.event.workspaceId });
  };
  // Separate workspaces avoid the intentional lifecycle lock serializing both
  // handlers before the barrier, and exercise only connection-pool progress.
  const jobs = await Promise.all([event(workspaceA), event(workspaceB)]);
  const work = Promise.allSettled(
    jobs.map((data) =>
      consumeEvent({
        tenancy: bounded,
        bus,
        registry,
        subscriberId: 'consumer.receive',
        data,
      }),
    ),
  );
  try {
    const results = await work;
    expect(
      results.map((result) => result.status),
      'handlers retain every app connection while ctx.query waits for another',
    ).toEqual(['fulfilled', 'fulfilled']);
  } finally {
    await limited.close();
  }
});

it('journals concurrent rejections while the handler pool is full', async () => {
  const limited = await createTenancy({
    appUrl,
    sysUrl,
    appPoolSize: 2,
    logger: { info: () => undefined },
  });
  const limitedBus = new CommandBus({
    tenancy: limited,
    registry,
    commands: () => [forbidden],
  });
  let entered = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  handler = async (ctx) => {
    if (++entered === 2) release();
    await ready;
    await ctx.execute([{ name: forbidden.name, input: {} }]);
  };
  const jobs = await Promise.all([event(workspaceA), event(workspaceB)]);
  try {
    const results = await Promise.allSettled(
      jobs.map((data) =>
        consumeEvent({
          tenancy: limited,
          bus: limitedBus,
          registry,
          subscriberId: 'consumer.receive',
          data,
        }),
      ),
    );
    for (const result of results) {
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected')
        expect(result.reason).toMatchObject({
          code: 'command.source_forbidden',
        });
    }
    const runs = await sql<{
      count: string;
    }>`select count(*) from platform.command_run where idempotency_key_hash in (${sql.join(jobs.map((job) => createHash('sha256').update(`consumer.receive:${job.eventId}`).digest('hex')))}) and status='rejected'`.execute(
      admin,
    );
    expect(Number(runs.rows[0]?.count)).toBe(2);
  } finally {
    await limited.close();
  }
});

it.each(['before_commit', 'after_commit'])(
  'survives SIGKILL %s and redelivers in a fresh worker process',
  async (boundary) => {
    const data = await event();
    const before = await count('consumer.item', workspaceA);
    const start = (mode: string) =>
      spawn(
        process.execPath,
        [
          '--import',
          'tsx',
          fileURLToPath(
            new URL('./fixtures/event-consumer-worker.ts', import.meta.url),
          ),
        ],
        {
          env: {
            ...process.env,
            CONSUMER_APP_URL: appUrl,
            CONSUMER_SYS_URL: sysUrl,
            CONSUMER_CRASH_AT: mode,
            CONSUMER_WORKSPACE: workspaceA,
            CONSUMER_EVENT: data.eventId,
          },
          stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        },
      );
    const message = (child: ChildProcess, expected: string) =>
      new Promise<void>((resolve, reject) => {
        let stderr = '';
        child.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        const timer = setTimeout(() => {
          reject(new Error(`Worker boundary timeout: ${stderr}`));
        }, 15_000);
        child.once('message', (value) => {
          clearTimeout(timer);
          if (value === expected) resolve();
          else
            reject(
              new Error(`Unexpected worker message: ${JSON.stringify(value)}`),
            );
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Worker exited ${String(code)}: ${stderr}`));
        });
      });
    const kill = async (child: ChildProcess) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise<void>((resolve) => {
        child.once('exit', () => {
          resolve();
        });
      });
      child.kill('SIGKILL');
      await exited;
    };
    const first = start(boundary);
    let second: ChildProcess | undefined;
    try {
      await message(first, 'boundary');
      expect(await count('consumer.item', workspaceA)).toBe(
        before + (boundary === 'after_commit' ? 1 : 0),
      );
      await kill(first);
      second = start('complete');
      await message(second, 'complete');
      expect(await count('consumer.item', workspaceA)).toBe(before + 1);
      expect(
        await count('platform.processed_event', workspaceA, data.eventId),
      ).toBe(1);
      const runs = await sql<{
        count: string;
      }>`select count(*) from platform.command_run where idempotency_key_hash=${createHash('sha256').update(`consumer.receive:${data.eventId}`).digest('hex')} and status='applied'`.execute(
        admin,
      );
      expect(Number(runs.rows[0]?.count)).toBe(1);
    } finally {
      await kill(first);
      if (second) await kill(second);
    }
  },
  40_000,
);
