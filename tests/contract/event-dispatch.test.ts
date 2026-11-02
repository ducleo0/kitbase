import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pino from '../../packages/platform/node_modules/pino/pino.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PgBoss } from '../../packages/platform/node_modules/pg-boss/dist/index.js';
import {
  createSystemTenancy,
  createTenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { listener } from './fixtures/dispatch-module.js';
import { dispatchOutboxBatch } from '../../packages/platform/events/dispatch.js';
import { startOutboxDispatcher } from '../../packages/platform/events/runtime.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  defineCommand,
  type CommandContext,
} from '../../packages/sdk/src/command.js';

const registry = createModuleRegistry([...platformModules, listener]);
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let system: Awaited<ReturnType<typeof createSystemTenancy>>;
let tenancy: Awaited<ReturnType<typeof createTenancy>>;
let boss: PgBoss;
let sysUrl: string;
let appUrl: string;
let account: string;
let commandBus: CommandBus<unknown>;
const setupCommand = defineCommand({
  name: 'fixture.setup',
  permission: 'fixture.manage',
  sources: ['system'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  input: z.object({ status: z.enum(['active', 'disabled', 'uninstalled']) }),
  output: z.object({}),
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: CommandContext<unknown>, input) {
    await sql`insert into identity.workspace(id,name,created_by) values (${ctx.workspaceId},'fixture',${account}) on conflict(id) do nothing`.execute(
      ctx.db,
    );
    await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${ctx.workspaceId},${randomUUID()},${account},'dispatch@example.test','owner') on conflict(workspace_id,account_id) do nothing`.execute(
      ctx.db,
    );
    if (input.status === 'uninstalled')
      await sql`delete from platform.module_install where workspace_id=${ctx.workspaceId}`.execute(
        ctx.db,
      );
    else
      await sql`insert into platform.module_install(workspace_id,module_id,version,status) values (${ctx.workspaceId},'listener','1.0.0',${input.status}) on conflict(workspace_id,module_id) do update set status=excluded.status`.execute(
        ctx.db,
      );
    return {};
  },
});
const emitCommand = defineCommand({
  name: 'listener.emit',
  permission: 'fixture.manage',
  sources: ['system'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  input: z.object({ reject: z.boolean() }),
  output: z.object({}),
  emits: ['listener.changed'],
  inverse: { kind: 'none', reason: 'fixture' },
  handler(ctx: CommandContext<unknown>, input) {
    ctx.emit('listener.changed', {}, { type: 'record', id: randomUUID() });
    if (input.reject) ctx.reject('fixture.rejected');
    return Promise.resolve({});
  },
});
const commandBatch = (
  workspaceId: string,
  name: string,
  input: Record<string, unknown>,
) => ({
  workspaceId,
  actor: { kind: 'system' as const, name: 'fixture' },
  source: { kind: 'system' as const, job: 'fixture' },
  idempotencyKey: randomUUID(),
  commands: [{ name, input }],
});
async function setup(
  workspace: string,
  status: 'active' | 'disabled' | 'uninstalled',
) {
  const result = await commandBus.applyDirect(
    commandBatch(workspace, 'fixture.setup', { status }),
  );
  expect(result.status, JSON.stringify(result)).toBe('applied');
}
const workspaceA = randomUUID(),
  workspaceB = randomUUID(),
  workspaceC = randomUUID();

async function emit(
  db: Kysely<unknown>,
  workspace = workspaceA,
  type = 'listener.changed',
  aggregate = randomUUID(),
  seq = 1,
) {
  const eventId = randomUUID();
  await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,command_run_id,occurred_at)
    values (${eventId},${workspace},${type},1,'record',${aggregate},${seq},'{}','{}',${randomUUID()},clock_timestamp())`.execute(
    db,
  );
  return eventId;
}
const dispatch = (queue = boss) =>
  system.withSystem('outbox.dispatch', (tx) =>
    dispatchOutboxBatch(tx, registry, queue),
  );
async function jobs() {
  return (
    await sql<{
      name: string;
      data: { eventId: string; workspaceId: string; prevSeq?: number };
      singleton_key: string | null;
    }>`select name,data,singleton_key from pgboss.job_common where name in ('listener.receive','listener.ordered') order by created_on,id`.execute(
      admin,
    )
  ).rows;
}
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  appUrl = roleUrl('kitbase_app');
  const systemUrl = roleUrl('kitbase_sys');
  sysUrl = systemUrl;
  await migrateDatabase({
    adminUrl,
    appUrl,
    sysUrl,
    deployment: { registry, build: 'dispatch-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  system = await createSystemTenancy(sysUrl, { info: () => undefined });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  account = randomUUID();
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${account},'fixture','dispatch@example.test',true)`.execute(
    admin,
  );
  commandBus = new CommandBus({
    tenancy,
    commands: () => [setupCommand, emitCommand],
    events: listener.events,
  });
  boss = new PgBoss({
    connectionString: sysUrl,
    schema: 'pgboss',
    migrate: false,
    createSchema: false,
    schedule: false,
    supervise: false,
  });
  boss.on('error', () => undefined);
  await boss.start();
});
beforeEach(async () => {
  await sql`delete from pgboss.job_common`.execute(admin);
  await sql`delete from platform.outbox_event`.execute(admin);
  await sql`delete from platform.dispatch_cursor`.execute(admin);
  for (const workspace of [workspaceA, workspaceB])
    await setup(workspace, 'active');
  await setup(workspaceC, 'uninstalled');
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await system.close();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

describe('C04-S02 transactional dispatch', () => {
  it('provisions subscriber policies and DLQs at deploy time', async () => {
    expect((await boss.getQueue('listener.ordered'))?.policy).toBe(
      'key_strict_fifo',
    );
    expect((await boss.getQueue('listener.receive'))?.policy).toBe('standard');
    expect((await boss.getQueue('listener.receive'))?.deadLetter).toBe(
      'dlq.listener.receive',
    );
    expect(await boss.getQueue('dlq.listener.ordered')).toBeDefined();
  });
  it('creates one job per subscriber with ID-only envelopes and marks the event', async () => {
    const eventId = await emit(admin);
    expect(await dispatch()).toBe(1);
    const received = await jobs();
    expect(received).toHaveLength(2);
    expect(
      received.find((job) => job.name === 'listener.receive')?.data,
    ).toEqual({ eventId, workspaceId: workspaceA });
    expect(
      received.find((job) => job.name === 'listener.ordered')?.data,
    ).toEqual({ eventId, workspaceId: workspaceA, prevSeq: 0 });
    expect(
      (
        await sql`select 1 from platform.outbox_event where dispatched_at is null`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(0);
    expect(await dispatch()).toBe(0);
    expect(await jobs()).toHaveLength(2);
  });
  it('rolls back jobs, marks and cursors together when insertion fails', async () => {
    await emit(admin);
    const failing = {
      insert: async (...args: Parameters<PgBoss['insert']>) => {
        const inserted = await boss.insert(...args);
        if (args[0] === 'listener.ordered') throw new Error('injected');
        return inserted;
      },
    };
    await expect(
      system.withSystem('outbox.dispatch', (tx) =>
        dispatchOutboxBatch(tx, registry, failing),
      ),
    ).rejects.toThrow('injected');
    expect(await jobs()).toHaveLength(0);
    expect(
      (await sql`select 1 from platform.dispatch_cursor`.execute(admin)).rows,
    ).toHaveLength(0);
    expect(
      (
        await sql`select 1 from platform.outbox_event where dispatched_at is null`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(1);
    expect(await dispatch()).toBe(1);
  });
  it('does not dispatch a rolled back workspace transaction', async () => {
    expect(
      await commandBus.applyDirect(
        commandBatch(workspaceA, 'listener.emit', { reject: true }),
      ),
    ).toMatchObject({ status: 'rejected' });
    expect(
      await commandBus.dryRun(
        commandBatch(workspaceA, 'listener.emit', { reject: false }),
      ),
    ).toMatchObject({ status: 'draft' });
    expect(await dispatch()).toBe(0);
    expect(await jobs()).toHaveLength(0);
  });
  it('filters disabled and uninstalled modules per workspace without moving their cursors', async () => {
    await setup(workspaceA, 'disabled');
    await emit(admin, workspaceA);
    const accepted = await emit(admin, workspaceB);
    await emit(admin, workspaceC);
    expect(await dispatch()).toBe(3);
    expect((await jobs()).map((job) => job.data.eventId)).toEqual([
      accepted,
      accepted,
    ]);
    expect(
      (
        await sql`select workspace_id from platform.dispatch_cursor`.execute(
          admin,
        )
      ).rows,
    ).toEqual([{ workspace_id: workspaceB }]);
    await setup(workspaceA, 'active');
    expect(await dispatch()).toBe(0);
  });
  it('marks unmatched events and only advances ordered cursors for matched events', async () => {
    const aggregate = randomUUID();
    await emit(admin, workspaceA, 'listener.changed', aggregate, 1);
    await emit(admin, workspaceA, 'listener.unmatched', aggregate, 2);
    const last = await emit(
      admin,
      workspaceA,
      'listener.changed',
      aggregate,
      3,
    );
    expect(await dispatch()).toBe(3);
    expect(
      (await jobs()).find(
        (job) => job.name === 'listener.ordered' && job.data.eventId === last,
      )?.data.prevSeq,
    ).toBe(1);
    expect(
      (
        await sql<{
          last_seq: string;
        }>`select last_seq from platform.dispatch_cursor`.execute(admin)
      ).rows,
    ).toEqual([{ last_seq: '3' }]);
  });
  it('serializes concurrent transactions without duplicating jobs', async () => {
    await emit(admin);
    expect((await Promise.all([dispatch(), dispatch()])).sort()).toEqual([
      0, 1,
    ]);
    expect(await jobs()).toHaveLength(2);
  });
  it('finds a lower ID committed after a higher ID was dispatched', async () => {
    let release = () => {};
    let inserted = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const earlier = admin.transaction().execute(async (tx) => {
      const id = await emit(tx);
      inserted();
      await gate;
      return id;
    });
    await ready;
    try {
      await emit(admin);
      expect(await dispatch()).toBe(1);
    } finally {
      release();
    }
    const earlierId = await earlier;
    expect(await dispatch()).toBe(1);
    expect(
      (await jobs()).filter((job) => job.data.eventId === earlierId),
    ).toHaveLength(2);
  });
  it('drains 500 committed events within ten seconds in bounded batches', async () => {
    await admin.transaction().execute(async (tx) => {
      for (let i = 0; i < 500; i++) await emit(tx);
    });
    const started = performance.now();
    let count = 0;
    for (let batch = await dispatch(); batch; batch = await dispatch()) {
      count += batch;
    }
    expect(count).toBe(500);
    expect(performance.now() - started).toBeLessThan(10_000);
    const received = await jobs();
    expect(received).toHaveLength(1000);
    expect(
      new Set(received.map((job) => `${job.name}:${job.data.eventId}`)).size,
    ).toBe(1000);
  });
  it('restricts cross-workspace system reads to module activity metadata and denies app cursor access', async () => {
    await expect(
      system.withSystem('outbox.dispatch', (tx) =>
        sql`select version from platform.module_install`.execute(tx),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenancy.withWorkspace(
        workspaceA,
        { kind: 'system', name: 'fixture' },
        (tx) => sql`select * from platform.dispatch_cursor`.execute(tx),
      ),
    ).rejects.toThrow(/permission denied/);
  });
  it('wakes on committed NOTIFY and starts subscribers within one second at p95', async () => {
    const dispatcher = await startOutboxDispatcher({
      databaseUrl: sysUrl,
      registry,
      boss,
      logger: pino({ level: 'silent' }),
    });
    const starts: number[] = [];
    let committed = 0;
    await boss.work(
      'listener.receive',
      { pollingIntervalSeconds: 0.5, localConcurrency: 5 },
      (jobs) => {
        starts.push(...jobs.map(() => performance.now() - committed));
        return Promise.resolve();
      },
    );
    try {
      for (let i = 0; i < 20; i++) {
        await emit(admin);
        committed = performance.now();
        await waitUntil(() => starts.length === i + 1);
      }
      expect(starts.sort((a, b) => a - b)[18]).toBeLessThanOrEqual(1000);
    } finally {
      await boss.offWork('listener.receive');
      await dispatcher.close();
    }
  });
  it('scans within three seconds if the wake-up notification is lost', async () => {
    const dispatcher = await startOutboxDispatcher({
      databaseUrl: sysUrl,
      registry,
      boss,
      logger: pino({ level: 'silent' }),
    });
    try {
      await waitUntil(() => dispatcher.isLeader());
      await sql`alter table platform.outbox_event disable trigger outbox_event_notify`.execute(
        admin,
      );
      const started = performance.now();
      await emit(admin);
      await waitUntil(async () => (await jobs()).length === 2);
      expect(performance.now() - started).toBeLessThanOrEqual(3000);
    } finally {
      await sql`alter table platform.outbox_event enable trigger outbox_event_notify`.execute(
        admin,
      );
      await dispatcher.close();
    }
  });
  it('elects one leader across two sessions and takes over after abrupt leader connection loss', async () => {
    const options = {
      databaseUrl: sysUrl,
      registry,
      boss,
      logger: pino({ level: 'silent' }),
    };
    const first = await startOutboxDispatcher(options),
      second = await startOutboxDispatcher(options);
    try {
      await waitUntil(() => first.isLeader() || second.isLeader());
      expect(Number(first.isLeader()) + Number(second.isLeader())).toBe(1);
      await emit(admin);
      await waitUntil(async () => (await jobs()).length === 2);
      const leader = first.isLeader() ? first : second;
      const standby = first.isLeader() ? second : first;
      const started = performance.now();
      await sql`select pg_terminate_backend(pid) from pg_locks where locktype='advisory' and objid=404002 and granted`.execute(
        admin,
      );
      // Stop the failed process's election loop while retaining the other worker.
      await leader.close();
      await emit(admin);
      await waitUntil(() => standby.isLeader());
      await waitUntil(async () => (await jobs()).length === 4);
      expect(performance.now() - started).toBeLessThanOrEqual(30_000);
      expect(
        new Set((await jobs()).map((job) => `${job.name}:${job.data.eventId}`))
          .size,
      ).toBe(4);
    } finally {
      await first.close();
      await second.close();
    }
  });
  it('takes over within thirty seconds when the elected worker process is killed', async () => {
    const children = [1, 2].map(() =>
      spawn(
        process.execPath,
        [
          '--import',
          'tsx',
          fileURLToPath(
            new URL('./fixtures/event-dispatch-worker.ts', import.meta.url),
          ),
        ],
        {
          env: {
            ...process.env,
            DISPATCH_DATABASE_URL: sysUrl,
            DISPATCH_APP_DATABASE_URL: appUrl,
          },
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        },
      ),
    );
    try {
      await Promise.all(
        children.map(
          (child) =>
            new Promise<void>((resolve, reject) => {
              const timeout = setTimeout(() => {
                reject(new Error('Worker startup timeout'));
              }, 15_000);
              child.once('message', () => {
                clearTimeout(timeout);
                resolve();
              });
              child.once('exit', () => {
                clearTimeout(timeout);
                reject(new Error('Worker exited before ready'));
              });
            }),
        ),
      );
      await emit(admin);
      await waitUntil(async () => (await jobs()).length === 2);
      const locks = await sql<{
        application_name: string;
      }>`select a.application_name from pg_locks l join pg_stat_activity a on a.pid=l.pid where l.locktype='advisory' and l.objid=404002 and l.granted`.execute(
        admin,
      );
      expect(locks.rows).toHaveLength(1);
      const leader = children.find(
        (child) =>
          `dispatch-test-${String(child.pid)}` ===
          locks.rows[0]?.application_name,
      );
      expect(leader).toBeDefined();
      const started = performance.now();
      leader?.kill('SIGKILL');
      await emit(admin);
      await waitUntil(async () => (await jobs()).length === 4);
      expect(performance.now() - started).toBeLessThanOrEqual(30_000);
      expect(
        new Set((await jobs()).map((job) => `${job.name}:${job.data.eventId}`))
          .size,
      ).toBe(4);
    } finally {
      for (const child of children) child.kill('SIGKILL');
      await Promise.all(
        children.map((child) =>
          child.exitCode !== null || child.signalCode !== null
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                child.once('exit', () => {
                  resolve();
                });
              }),
        ),
      );
    }
  });
  it('re-elects after its physical connection is replaced before dispatching again', async () => {
    const dispatcher = await startOutboxDispatcher({
      databaseUrl: sysUrl,
      registry,
      boss,
      logger: pino({ level: 'silent' }),
    });
    try {
      await waitUntil(() => dispatcher.isLeader());
      const before = await sql<{
        pid: number;
      }>`select pid from pg_locks where locktype='advisory' and objid=404002 and granted`.execute(
        admin,
      );
      await sql`select pg_terminate_backend(${before.rows[0]?.pid ?? 0})`.execute(
        admin,
      );
      await emit(admin);
      await waitUntil(async () => (await jobs()).length === 2);
      const after = await sql<{
        pid: number;
      }>`select pid from pg_locks where locktype='advisory' and objid=404002 and granted`.execute(
        admin,
      );
      expect(after.rows).toHaveLength(1);
      expect(after.rows[0]?.pid).not.toBe(before.rows[0]?.pid);
      expect(dispatcher.isLeader()).toBe(true);
    } finally {
      await dispatcher.close();
    }
  });
});

async function waitUntil(check: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Dispatcher condition timed out');
}
