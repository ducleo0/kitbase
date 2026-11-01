import pg from 'pg';
import pino from 'pino';
import { z } from 'zod';

export interface PoolErrorLogger {
  warn: (fields: { code: string | undefined }, message: string) => void;
}

const errorCodeSchema = z.object({ code: z.string() });

// pg-pool emits `error` when an idle client loses its connection (database
// restart, failover, pg_terminate_backend). Without a listener Node turns that
// into an uncaught exception and stops the process. `pool.end()` resolves
// before the clients it ends have closed their sockets, so a server shutdown
// can still reach them; those errors are expected and not logged.
export function createPool(
  connectionString: string,
  options: { max?: number; logger?: PoolErrorLogger; direct?: boolean } = {},
): pg.Pool {
  const pool = new pg.Pool({
    connectionString: z.url().parse(connectionString),
    ...(options.max === undefined ? {} : { max: options.max }),
    ...(options.direct
      ? {
          keepAlive: true,
          keepAliveInitialDelayMillis: 10_000,
          options:
            '-c tcp_keepalives_idle=10 -c tcp_keepalives_interval=5 -c tcp_keepalives_count=3',
        }
      : {}),
  });
  const logger = options.logger ?? pino();
  pool.on('error', (error) => {
    if (pool.ending) return;
    // Only the SQLSTATE code: messages can echo values from the connection.
    const parsed = errorCodeSchema.safeParse(error);
    logger.warn(
      { code: parsed.success ? parsed.data.code : undefined },
      'Idle database client error',
    );
  });
  return pool;
}
