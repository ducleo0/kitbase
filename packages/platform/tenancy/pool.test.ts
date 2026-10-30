import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPool } from './pool.js';

let container: StartedPostgreSqlContainer | undefined;
let url: string;

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL) {
    url = process.env.TEST_DATABASE_URL;
  } else {
    container = await new PostgreSqlContainer('postgres:18').start();
    url = container.getConnectionUri();
  }
});
afterAll(async () => {
  await container?.stop();
});

function terminated(): Error & { code: string } {
  return Object.assign(
    new Error('terminating connection due to administrator command'),
    { code: '57P01' },
  );
}

describe('createPool idle client errors (#59)', () => {
  it('logs only the SQLSTATE when the server terminates an idle client and keeps the pool usable', async () => {
    const warn = vi.fn();
    const pool = createPool(url, { max: 1, logger: { warn } });
    const killer = createPool(url, { max: 1, logger: { warn: vi.fn() } });
    try {
      const pid = (
        await pool.query<{ pid: number }>('select pg_backend_pid() as pid')
      ).rows[0]?.pid;
      expect(pid).toBeTypeOf('number');
      expect(pool.idleCount).toBe(1);
      await killer.query('select pg_terminate_backend($1)', [pid]);
      await vi.waitFor(() => {
        expect(warn).toHaveBeenCalledWith(
          { code: '57P01' },
          'Idle database client error',
        );
      });
      expect(warn).toHaveBeenCalledTimes(1);
      const next = await pool.query<{ pid: number }>(
        'select pg_backend_pid() as pid',
      );
      expect(next.rows[0]?.pid).not.toBe(pid);
    } finally {
      await Promise.all([pool.end(), killer.end()]);
    }
  });

  it('absorbs errors from clients still closing after end() resolved, without logging', async () => {
    const warn = vi.fn();
    const pool = createPool(url, { max: 1, logger: { warn } });
    await pool.query('select 1');
    await pool.end();
    // pg-pool re-emits a closing client's error on the pool; with no listener
    // this throws and Vitest reports an unhandled 57P01 from the teardown.
    expect(() => pool.emit('error', terminated())).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it('logs no message text from an idle client error', () => {
    const warn = vi.fn();
    const pool = createPool(url, { logger: { warn } });
    pool.emit('error', terminated());
    pool.emit('error', new Error('no sqlstate here'));
    expect(warn.mock.calls).toEqual([
      [{ code: '57P01' }, 'Idle database client error'],
      [{ code: undefined }, 'Idle database client error'],
    ]);
    return pool.end();
  });
});
