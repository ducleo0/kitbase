import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { sql } from 'kysely';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase } from './migrations/runner.js';
import { createSystemTenancy } from './index.js';
import {
  PermanentJobError,
  retryPolicies,
  startWorkerRuntime,
} from '../worker-runtime.js';

let container: StartedPostgreSqlContainer | undefined;
let databaseUrl: string;
let sysUrl: string;
let system: Awaited<ReturnType<typeof createSystemTenancy>>;
const logStream = new PassThrough();
let logOutput = '';
logStream.on('data', (chunk: Buffer) => {
  logOutput += chunk.toString();
});
const logger = pino({ level: 'error' }, logStream);

function roleUrl(url: string, role: string): string {
  const result = new URL(url);
  result.username = role;
  result.password = `${role}_test`;
  return result.toString();
}

async function waitFor<T>(read: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const result = await read();
    if (result !== undefined) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for worker result');
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL) {
    databaseUrl = process.env.TEST_DATABASE_URL;
  } else {
    container = await new PostgreSqlContainer('postgres:18').start();
    databaseUrl = container.getConnectionUri();
  }
  sysUrl = roleUrl(databaseUrl, 'kitbase_sys');
  const migrationOptions = {
    adminUrl: databaseUrl,
    appUrl: roleUrl(databaseUrl, 'kitbase_app'),
    sysUrl,
  };
  await migrateDatabase(migrationOptions);
  expect(await migrateDatabase(migrationOptions)).toEqual([]);
  system = await createSystemTenancy(sysUrl, { info: () => undefined });
});

afterAll(async () => {
  await system.close();
  await container?.stop();
  logStream.end();
});

describe('worker retry runtime', () => {
  it('uses ADR retry budgets and retries a transient failure until one success', async () => {
    expect(retryPolicies.internal).toEqual({
      retryLimit: 5,
      retryDelay: 5,
      retryBackoff: true,
      retryDelayMax: 600,
    });
    expect(retryPolicies.external).toEqual({
      retryLimit: 10,
      retryDelay: 10,
      retryBackoff: true,
      retryDelayMax: 3600,
    });
    const queues = await system.withSystem('job.queue', (tx) =>
      sql<{
        name: string;
        retry_limit: number;
        retry_delay: number;
        retry_backoff: boolean;
        retry_delay_max: number;
      }>`select name, retry_limit, retry_delay, retry_backoff, retry_delay_max from pgboss.queue where name in ('internal', 'external') order by name`.execute(
        tx,
      ),
    );
    expect(queues.rows).toEqual([
      {
        name: 'external',
        retry_limit: 10,
        retry_delay: 10,
        retry_backoff: true,
        retry_delay_max: 3600,
      },
      {
        name: 'internal',
        retry_limit: 5,
        retry_delay: 5,
        retry_backoff: true,
        retry_delay_max: 600,
      },
    ]);
    let calls = 0;
    const runtime = await startWorkerRuntime({
      databaseUrl: sysUrl,
      handlers: [
        {
          queue: 'internal',
          handler: () => {
            calls += 1;
            if (calls === 1)
              return Promise.reject(
                Object.assign(new Error('temporary'), {
                  code: 'job.temporary',
                }),
              );
            return Promise.resolve();
          },
        },
      ],
      logger,
      shutdownTimeoutMs: 1000,
    });
    const jobId = await runtime.boss.send('internal', {
      jobType: 'test.transient',
      workspaceId: 'a51fb77e-dc1e-4f82-9120-27d75a63fc19',
    });
    if (!jobId) throw new Error('Worker did not create a job');
    const result = await waitFor(async () => {
      const response = await system.withSystem('job.queue', (tx) =>
        sql<{
          state: string;
        }>`select state::text as state from pgboss.job_common where name = 'internal' and id = ${jobId}`.execute(
          tx,
        ),
      );
      return response.rows[0]?.state === 'completed'
        ? response.rows[0]
        : undefined;
    });
    expect(result.state).toBe('completed');
    expect(calls).toBe(2);
    await runtime.close();
  }, 40_000);

  it('moves non-retryable failures to the dead-letter queue and records safe metadata', async () => {
    const pii = 'KitbaseFixturePerson kitbase.fixture@example.com +84901234567';
    const runtime = await startWorkerRuntime({
      databaseUrl: sysUrl,
      handlers: [
        {
          queue: 'internal',
          handler: () => {
            return Promise.reject(new PermanentJobError('input.invalid'));
          },
        },
      ],
      logger,
      shutdownTimeoutMs: 1000,
    });
    const jobId = await runtime.boss.send('internal', {
      jobType: 'test.invalid',
      workspaceId: 'e1bd6a8f-6708-4513-8488-c4b7dbd0ffb7',
      note: pii,
    });
    if (!jobId) throw new Error('Worker did not create a job');
    const failure = await waitFor(async () => {
      const response = await system.withSystem('ops.jobs', (tx) =>
        sql<{
          queue: string;
          job_type: string;
          job_id: string;
          related_workspace_id: string;
          error_code: string;
          attempts: number;
        }>`select queue, job_type, job_id, related_workspace_id, error_code, attempts from platform.job_failure where job_id = ${jobId}`.execute(
          tx,
        ),
      );
      return response.rows[0];
    });
    expect(failure).toMatchObject({
      queue: 'internal',
      job_type: 'test.invalid',
      job_id: jobId,
      related_workspace_id: 'e1bd6a8f-6708-4513-8488-c4b7dbd0ffb7',
      error_code: 'input.invalid',
      attempts: 1,
    });
    expect(logOutput).not.toContain(pii);
    expect(JSON.stringify(failure)).not.toContain(pii);
    const deadLetter = await system.withSystem('job.queue', (tx) =>
      sql<{
        count: string;
      }>`select count(*)::text as count from pgboss.job_common where name = 'dlq.internal' and data->>'jobType' = 'test.invalid'`.execute(
        tx,
      ),
    );
    expect(Number(deadLetter.rows[0]?.count)).toBe(1);
    await runtime.close();
  }, 20_000);

  it('records a transient failure only after the queue exhausts its retry budget', async () => {
    const runtime = await startWorkerRuntime({
      databaseUrl: sysUrl,
      handlers: [
        {
          queue: 'external',
          handler: () => {
            return Promise.reject(
              Object.assign(new Error('temporary fixture'), {
                code: 'smtp.unavailable',
              }),
            );
          },
        },
      ],
      logger,
      shutdownTimeoutMs: 1000,
    });
    await runtime.boss.updateQueue('external', {
      retryLimit: 1,
      retryDelay: 1,
      retryBackoff: false,
    });
    const jobId = await runtime.boss.send('external', {
      jobType: 'test.exhausted',
    });
    if (!jobId) throw new Error('Worker did not create a job');
    const failure = await waitFor(async () => {
      const response = await system.withSystem('ops.jobs', (tx) =>
        sql<{
          attempts: number;
          error_code: string;
        }>`select attempts, error_code from platform.job_failure where job_id = ${jobId}`.execute(
          tx,
        ),
      );
      return response.rows[0];
    });
    expect(failure).toEqual({ attempts: 2, error_code: 'smtp.unavailable' });
    await runtime.close();
  }, 20_000);

  it('stops fetching and drains a running job before exiting', async () => {
    let markStarted: (() => void) | undefined;
    let releaseJob: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const blocker = new Promise<void>((resolve) => {
      releaseJob = resolve;
    });
    const runtime = await startWorkerRuntime({
      databaseUrl: sysUrl,
      handlers: [
        {
          queue: 'internal',
          handler: async () => {
            markStarted?.();
            await blocker;
          },
        },
      ],
      logger,
      shutdownTimeoutMs: 25_000,
    });
    const publisher = new PgBoss({
      connectionString: sysUrl,
      schema: 'pgboss',
      migrate: false,
      createSchema: false,
      schedule: false,
      supervise: false,
    });
    await publisher.start();
    const jobId = await publisher.send('internal', {
      jobType: 'test.shutdown',
    });
    if (!jobId) throw new Error('Publisher did not create a job');
    await started;
    const shutdown = runtime.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    releaseJob?.();
    await shutdown;
    const drained = await system.withSystem('job.queue', (tx) =>
      sql<{
        state: string;
      }>`select state::text as state from pgboss.job_common where name = 'internal' and id = ${jobId}`.execute(
        tx,
      ),
    );
    expect(drained.rows[0]?.state).toBe('completed');
    expect(runtime.isReady()).toBe(false);
    const laterJob = await publisher.send('internal', {
      jobType: 'test.after_shutdown',
    });
    if (!laterJob) throw new Error('Publisher did not create a later job');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const pending = await system.withSystem('job.queue', (tx) =>
      sql<{
        state: string;
      }>`select state::text as state from pgboss.job_common where name = 'internal' and id = ${laterJob}`.execute(
        tx,
      ),
    );
    expect(pending.rows[0]?.state).toBe('created');
    await publisher.stop({ graceful: false });
  }, 30_000);
});
