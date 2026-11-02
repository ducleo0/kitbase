import { sql } from 'kysely';
import type pino from 'pino';
import type { Tenancy } from '../tenancy/index.js';

type System = Pick<Tenancy<unknown>, 'withSystem'>;

/** Each transaction releases its locks after at most 5,000 infrastructure rows. */
export async function cleanupInfrastructure(system: System): Promise<void> {
  const targets = [
    ['outbox_event', sql`dispatched_at < now() - interval '90 days'`],
    ['processed_event', sql`processed_at < now() - interval '30 days'`],
    ['idempotency_key', sql`created_at < now() - interval '30 days'`],
    ['job_failure', sql`resolved_at < now() - interval '90 days'`],
    ['ops_alert', sql`resolved_at < now() - interval '90 days'`],
  ] as const;
  for (const [name, expired] of targets) {
    let count: bigint;
    do {
      count = await system.withSystem('maintenance', async (tx) => {
        const table = sql.table(`platform.${name}`);
        const result =
          await sql`delete from ${table} where ctid in (select ctid from ${table} where ${expired} limit 5000)`.execute(
            tx,
          );
        return result.numAffectedRows ?? 0n;
      });
    } while (count === 5000n);
  }
}

/** Serializes the incident state across scheduler workers and startup checks. */
export async function checkOutboxLag(
  system: System,
  logger: pino.Logger,
): Promise<void> {
  const notification = await system.withSystem('maintenance', async (tx) => {
    await sql`select pg_advisory_xact_lock(18404, 5)`.execute(tx);
    const stats = (
      await sql<{
        pending: string;
        oldest_seconds: number;
      }>`select count(*)::text as pending, coalesce(extract(epoch from now() - min(occurred_at)),0)::float8 as oldest_seconds from platform.outbox_event where dispatched_at is null`.execute(
        tx,
      )
    ).rows[0];
    if (!stats) throw new Error('outbox.stats_missing');
    const alert = (
      await sql<{
        resolved_at: Date | null;
        remind: boolean;
      }>`select resolved_at, last_notified_at <= now() - interval '60 minutes' as remind from platform.ops_alert where key='outbox.lag' for update`.execute(
        tx,
      )
    ).rows[0];
    const details = {
      pending: Number(stats.pending),
      oldestSeconds: Math.max(0, stats.oldest_seconds),
    };
    if (details.oldestSeconds > 60) {
      const notify = !alert || alert.resolved_at !== null || alert.remind;
      await sql`insert into platform.ops_alert(key,kind,details) values ('outbox.lag','outbox.lag',${JSON.stringify(details)}::jsonb)
        on conflict(key) do update set details=excluded.details, opened_at=case when ops_alert.resolved_at is not null then now() else ops_alert.opened_at end, resolved_at=null, last_notified_at=case when ${notify} then now() else ops_alert.last_notified_at end`.execute(
        tx,
      );
      return notify ? { alert: 'outbox.lag', ...details } : undefined;
    }
    if (alert && alert.resolved_at === null) {
      await sql`update platform.ops_alert set resolved_at=now(),details=${JSON.stringify(details)}::jsonb where key='outbox.lag'`.execute(
        tx,
      );
      return { alert: 'outbox.lag', resolved: true, ...details };
    }
    return undefined;
  });
  if (notification) logger.error(notification, 'Outbox lag status');
}
