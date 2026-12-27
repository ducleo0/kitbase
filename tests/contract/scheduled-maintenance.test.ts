import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import pino from '../../packages/platform/node_modules/pino/pino.js';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { createSystemTenancy } from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  checkOutboxLag,
  cleanupInfrastructure,
} from '../../packages/platform/events/maintenance.js';
import {
  startWorkerRuntime,
  type WorkerRuntime,
} from '../../packages/platform/worker-runtime.js';

let container: StartedPostgreSqlContainer;
let db: Kysely<unknown>;
let system: Awaited<ReturnType<typeof createSystemTenancy>>;
let sysUrl: string;
const logs: string[] = [];
const logger = pino(
  new Writable({
    write(chunk, _encoding, done) {
      logs.push(String(chunk));
      done();
    },
  }),
);
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  sysUrl = roleUrl('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl: roleUrl('kitbase_app'), sysUrl });
  db = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  await sql`create schema business_fixture; create table business_fixture.records(workspace_id uuid, value text); insert into business_fixture.records values (gen_random_uuid(),'preserve-a'),(gen_random_uuid(),'preserve-b')`.execute(
    db,
  );
  system = await createSystemTenancy(sysUrl, { info: () => undefined });
});
beforeEach(async () => {
  logs.length = 0;
  await sql`delete from platform.outbox_event`.execute(db);
  await sql`delete from platform.ops_alert`.execute(db);
});
afterAll(async () => {
  await system.close();
  await db.destroy();
  await container.stop();
});

async function event(
  age: number,
  dispatched: boolean,
  workspace = randomUUID(),
) {
  const id = randomUUID();
  await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,command_run_id,occurred_at,dispatched_at) values (${id},${workspace},'fixture.changed',1,'record',${randomUUID()},1,'{"email":"private@example.test"}','{}',${randomUUID()},now()-${age}*interval '1 second',case when ${dispatched} then now()-${age}*interval '1 second' else null end)`.execute(
    db,
  );
  return id;
}
it('keeps pending/recent infrastructure, drains multiple batches and preserves business tables', async () => {
  const pending = await event(100 * 86400, false);
  const recent = await event(89 * 86400, true);
  await event(91 * 86400, true);
  await sql`insert into platform.processed_event(workspace_id,subscriber,event_id,processed_at) select gen_random_uuid(),'fixture',gen_random_uuid(),now()-interval '31 days' from generate_series(1,5001)`.execute(
    db,
  );
  await sql`insert into platform.processed_event values (${randomUUID()},'fixture',${randomUUID()},now(),'processed')`.execute(
    db,
  );
  await sql`insert into platform.idempotency_key(workspace_id,key,request_hash,command_run_id,created_at) values (${randomUUID()},'old','hash',${randomUUID()},now()-interval '31 days'),(${randomUUID()},'new','hash',${randomUUID()},now())`.execute(
    db,
  );
  await sql`insert into platform.ops_alert(key,kind,resolved_at) values ('old','fixture',now()-interval '91 days'),('recent','fixture',now()),('open','fixture',null)`.execute(
    db,
  );
  await sql`insert into platform.job_failure(queue,job_type,job_id,error_code,attempts,resolved_at) values ('fixture','fixture','old','unknown',1,now()-interval '91 days'),('fixture','fixture','open','unknown',1,null)`.execute(
    db,
  );
  const business = async () =>
    (
      await sql`select (select count(*) from identity.workspace) as workspaces,(select count(*) from identity.member) as members,(select count(*) from platform.command_run) as commands`.execute(
        db,
      )
    ).rows;
  const before = await business();
  await cleanupInfrastructure(system);
  expect(
    (
      await sql<{
        event_id: string;
      }>`select event_id from platform.outbox_event order by event_id`.execute(
        db,
      )
    ).rows
      .map((r) => r.event_id)
      .sort(),
  ).toEqual([pending, recent].sort());
  expect(
    (await sql`select * from platform.processed_event`.execute(db)).rows,
  ).toHaveLength(1);
  expect(
    (await sql`select * from platform.idempotency_key`.execute(db)).rows,
  ).toHaveLength(1);
  expect(
    (await sql`select * from platform.ops_alert`.execute(db)).rows,
  ).toHaveLength(2);
  expect(
    (await sql`select * from platform.job_failure`.execute(db)).rows,
  ).toHaveLength(1);
  expect(await business()).toEqual(before);
  await expect(
    system.withSystem('maintenance', (tx) =>
      sql`select * from business_fixture.records`.execute(tx),
    ),
  ).rejects.toThrow();
  await expect(
    system.withSystem('maintenance', (tx) =>
      sql`delete from business_fixture.records`.execute(tx),
    ),
  ).rejects.toThrow();
  expect(
    (await sql`select * from business_fixture.records`.execute(db)).rows,
  ).toHaveLength(2);
  await system.withSystem('maintenance', (tx) =>
    sql`delete from platform.outbox_event`.execute(tx),
  );
  expect(
    (await sql`select * from platform.outbox_event`.execute(db)).rows,
  ).toHaveLength(2);
  await system.withSystem('maintenance', (tx) =>
    sql`delete from platform.idempotency_key`.execute(tx),
  );
  expect(
    (await sql`select * from platform.idempotency_key`.execute(db)).rows,
  ).toHaveLength(1);
});
it('serializes lag incidents, reminds hourly, resolves once and reopens without personal data', async () => {
  await event(120, false);
  await event(180, false);
  await Promise.all([
    checkOutboxLag(system, logger),
    checkOutboxLag(system, logger),
  ]);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toContain('"pending":2');
  await sql`update platform.ops_alert set last_notified_at=now()-interval '61 minutes'`.execute(
    db,
  );
  await checkOutboxLag(system, logger);
  expect(logs).toHaveLength(2);
  await sql`update platform.outbox_event set dispatched_at=now()`.execute(db);
  await checkOutboxLag(system, logger);
  await checkOutboxLag(system, logger);
  expect(logs).toHaveLength(3);
  expect(logs[2]).toContain('"resolved":true');
  await event(180, false);
  await checkOutboxLag(system, logger);
  expect(logs).toHaveLength(4);
  expect(logs.join('')).not.toContain('private@example.test');
});
it('starts two restricted runtimes with UTC skip schedules and internal retries', async () => {
  const runtimes: WorkerRuntime[] = [];
  try {
    const first = await startWorkerRuntime({
      databaseUrl: sysUrl,
      logger,
      cronMonitorIntervalSeconds: 1,
    });
    runtimes.push(first);
    runtimes.push(
      await startWorkerRuntime({
        databaseUrl: sysUrl,
        logger,
        cronMonitorIntervalSeconds: 1,
      }),
    );
    const schedules = await first.boss.getSchedules();
    const platformSchedules = schedules.filter((s) =>
      s.name.startsWith('platform.'),
    );
    expect(platformSchedules.map((s) => s.name).sort()).toEqual([
      'platform.cleanup',
      'platform.custom_scale',
      'platform.outbox_lag',
    ]);
    for (const schedule of platformSchedules) {
      expect(schedule.timezone).toBe('UTC');
      expect(schedule.options).toMatchObject({ missed: 'skip', retryLimit: 5 });
    }
    expect((await first.boss.getQueue('platform.cleanup'))?.retryLimit).toBe(5);
    expect(
      (await first.boss.getQueue('platform.custom_scale'))?.retryLimit,
    ).toBe(5);
    expect(
      (
        await sql<{ cron: string; timezone: string; missed: string }>`
          select cron, timezone, options->>'missed' as missed
          from pgboss.schedule where name='platform.custom_scale'`.execute(db)
      ).rows,
    ).toEqual([{ cron: '30 20 * * *', timezone: 'UTC', missed: 'skip' }]);
    expect(runtimes.every((r) => r.isReady())).toBe(true);
    // Accelerate only the cron expression; both production schedulers contend
    // for the same occurrence and pg-boss singleton slot on a real database.
    // pg-boss files at most one job per wall-clock 60s slot, so an expression
    // that fires every second yields two jobs whenever the run crosses a minute
    // boundary. Use exactly one occurrence per hour, a few seconds ahead: the
    // passes of both runtimes keep seeing it inside the due window and only the
    // singleton slot can stop a duplicate.
    const due = new Date(Date.now() + 3000);
    const cron = `${String(due.getUTCSeconds())} ${String(due.getUTCMinutes())} * * * *`;
    await first.boss.schedule(
      'platform.cleanup',
      cron,
      {},
      { tz: 'UTC', missed: 'skip' },
    );
    await expect
      .poll(
        async () =>
          (
            await sql<{
              count: string;
            }>`select count(*)::text as count from pgboss.job where name='platform.cleanup' and state='completed'`.execute(
              db,
            )
          ).rows[0]?.count,
        { timeout: 15000 },
      )
      .toBe('1');
    // Let several more cron passes of both runtimes run against the same
    // occurrence before asserting that no second job was filed for it.
    await new Promise((resolve) => setTimeout(resolve, 3500));
    expect(
      (
        await sql`select id from pgboss.job where name='platform.cleanup'`.execute(
          db,
        )
      ).rows,
    ).toHaveLength(1);
  } finally {
    await Promise.all(runtimes.map((r) => r.close()));
  }
});
