import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from './pool.js';
import {
  migrateDatabase,
  resetLocalDatabase,
  type MigrationOptions,
} from './migrations/runner.js';
import {
  startWorkerRuntime,
  type JobHandler,
  type WorkerRuntime,
} from '../worker-runtime.js';

let container: StartedPostgreSqlContainer | undefined;
let options: MigrationOptions;
let admin: Kysely<unknown>;

function roleUrl(url: string, role: string): string {
  const result = new URL(url);
  result.username = role;
  result.password = `${role}_test`;
  return result.toString();
}

async function count(table: string): Promise<number> {
  const result = await sql<{
    total: number;
  }>`select count(*)::int as total from ${sql.raw(table)}`.execute(admin);
  return result.rows[0]?.total ?? -1;
}

async function sendJob(data: Record<string, unknown>): Promise<void> {
  const boss = new PgBoss({
    connectionString: options.sysUrl,
    schema: 'pgboss',
    migrate: false,
    createSchema: false,
    schedule: false,
    supervise: false,
  });
  await boss.start();
  await boss.send('internal', data);
  await boss.stop({ graceful: false });
}

// Seed the state a local tester leaves behind: an account, a workspace, an
// undelivered event and a queued background job (e.g. an invitation email).
async function seedLocalState(): Promise<void> {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await sql`set session_replication_role = replica`.execute(admin);
  await sql`insert into auth."user" (id, name, email, "emailVerified") values (${accountId}, 'Reset Probe', 'reset-probe@example.test', true)`.execute(
    admin,
  );
  await sql`insert into identity.workspace (id, name, created_by) values (${workspaceId}, 'Reset probe', ${accountId})`.execute(
    admin,
  );
  await sql`insert into platform.outbox_event (event_id, workspace_id, type, version, aggregate_type, aggregate_id, aggregate_seq, payload, source, command_run_id, occurred_at)
    values (${randomUUID()}, ${workspaceId}, 'probe.created', 1, 'probe', ${randomUUID()}, 1, '{}'::jsonb, '{}'::jsonb, ${randomUUID()}, now())`.execute(
    admin,
  );
  await sql`set session_replication_role = origin`.execute(admin);
  await sendJob({ jobType: 'reset.probe', generation: 'before-reset' });
}

beforeAll(async () => {
  let adminUrl: string;
  if (process.env.TEST_DATABASE_URL) {
    adminUrl = process.env.TEST_DATABASE_URL;
  } else {
    container = await new PostgreSqlContainer('postgres:18').start();
    adminUrl = container.getConnectionUri();
  }
  options = {
    adminUrl,
    appUrl: roleUrl(adminUrl, 'kitbase_app'),
    sysUrl: roleUrl(adminUrl, 'kitbase_sys'),
  };
  await migrateDatabase(options);
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl, { max: 1 }) }),
  });
});

afterAll(async () => {
  await admin.destroy();
  await container?.stop();
});

describe('local database reset', () => {
  it('removes accounts, workspaces and pending work; a worker started afterwards never runs old jobs', async () => {
    await seedLocalState();
    expect(await count('auth."user"')).toBe(1);
    expect(await count('identity.workspace')).toBe(1);
    expect(await count('platform.outbox_event')).toBe(1);
    expect(await count(`pgboss.job where name = 'internal'`)).toBe(1);

    await resetLocalDatabase(options, true);

    expect(await count('auth."user"')).toBe(0);
    expect(await count('identity.workspace')).toBe(0);
    expect(await count('identity.member')).toBe(0);
    expect(await count('identity.invitation')).toBe(0);
    expect(await count('platform.outbox_event')).toBe(0);
    expect(await count(`pgboss.job where name = 'internal'`)).toBe(0);

    const seen: unknown[] = [];
    const handler: JobHandler = (job) => {
      seen.push(job.data);
      return Promise.resolve();
    };
    let runtime: WorkerRuntime | undefined;
    try {
      runtime = await startWorkerRuntime({
        databaseUrl: options.sysUrl,
        handlers: [{ queue: 'internal', handler }],
        logger: pino({ level: 'silent' }),
      });
      // Positive control: the worker is live and polls `internal`.
      await sendJob({ jobType: 'reset.probe', generation: 'after-reset' });
      const deadline = Date.now() + 20_000;
      while (!seen.length && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 100));
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    } finally {
      await runtime?.close();
    }
    expect(seen).toEqual([
      { jobType: 'reset.probe', generation: 'after-reset' },
    ]);
  });

  it('can reset again right after a reset', async () => {
    await resetLocalDatabase(options, true);
    expect(await migrateDatabase(options)).toEqual([]);
  });

  it('refuses without the explicit confirmation flag and keeps data', async () => {
    await seedLocalState();
    await expect(resetLocalDatabase(options, false)).rejects.toThrow(
      'Reset requires --confirm-local-reset and a localhost database',
    );
    expect(await count('auth."user"')).toBe(1);
    expect(await count(`pgboss.job where name = 'internal'`)).toBe(1);
  });

  it.each([
    'postgres://postgres:secret@db.kitbase-remote.invalid:5432/kitbase',
    'postgres://postgres:secret@10.0.0.5:5432/kitbase',
    'postgres://postgres:secret@localhost.kitbase-remote.invalid/kitbase',
    // libpq/pg let a `host` query parameter override the URL host.
    'postgres://postgres:secret@localhost:5432/kitbase?host=db.kitbase-remote.invalid',
    'postgres://postgres:secret@localhost:5432/kitbase?hostaddr=10.0.0.5',
  ])(
    'refuses a database that is not local before connecting: %s',
    async (adminUrl) => {
      // An attempted connection would fail with ENOTFOUND/timeout instead.
      await expect(
        resetLocalDatabase({ ...options, adminUrl }, true),
      ).rejects.toThrow(
        'Reset requires --confirm-local-reset and a localhost database',
      );
      expect(await count('auth."user"')).toBe(1);
    },
  );
});
