import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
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
  } finally {
    await runtime.close();
  }
});
