import { sql, type Transaction } from 'kysely';
import { fromKysely, type JobInsert, type PgBoss } from 'pg-boss';
import type { ModuleRegistry } from '../registry/index.js';

export const outboxDispatchLock = 404_002;

interface OutboxRow {
  id: string;
  event_id: string;
  workspace_id: string;
  type: string;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_seq: string;
}

/** Caller owns the transaction: jobs, cursors and dispatch marks commit together. */
export async function dispatchOutboxBatch(
  tx: Transaction<unknown>,
  registry: ModuleRegistry,
  boss: Pick<PgBoss, 'insert'>,
): Promise<number> {
  await sql`select pg_advisory_xact_lock(${outboxDispatchLock})`.execute(tx);
  const events = await sql<OutboxRow>`select id, event_id, workspace_id, type,
      aggregate_type, aggregate_id, aggregate_seq
    from platform.outbox_event where dispatched_at is null order by id limit 100 for update`.execute(
    tx,
  );
  if (!events.rows.length) return 0;
  const workspaces = [
    ...new Set(events.rows.map((event) => event.workspace_id)),
  ];
  const installed = await sql<{
    workspace_id: string;
    module_id: string;
  }>`select workspace_id, module_id
    from platform.module_install where workspace_id in (${sql.join(workspaces)}) and status = 'active'`.execute(
    tx,
  );
  const active = new Set(
    installed.rows.map((row) => `${row.workspace_id}:${row.module_id}`),
  );
  for (const module of registry.list()) {
    for (const subscriber of module.subscriptions ?? []) {
      const jobs: JobInsert[] = [];
      for (const event of events.rows) {
        if (
          !subscriber.on.includes(event.type) ||
          (!module.core && !active.has(`${event.workspace_id}:${module.id}`))
        )
          continue;
        let prevSeq: number | undefined;
        if (subscriber.ordered) {
          const previous = await sql<{
            last_seq: string;
          }>`select last_seq from platform.dispatch_cursor
            where workspace_id=${event.workspace_id} and subscriber=${subscriber.id}
            and aggregate_type=${event.aggregate_type} and aggregate_id=${event.aggregate_id} for update`.execute(
            tx,
          );
          prevSeq = Number(previous.rows[0]?.last_seq ?? 0);
          if (!Number.isSafeInteger(prevSeq))
            throw new Error('dispatch.sequence_overflow');
          await sql`insert into platform.dispatch_cursor(workspace_id, subscriber, aggregate_type, aggregate_id, last_seq)
            values (${event.workspace_id}, ${subscriber.id}, ${event.aggregate_type}, ${event.aggregate_id}, ${event.aggregate_seq})
            on conflict (workspace_id, subscriber, aggregate_type, aggregate_id) do update set last_seq=excluded.last_seq`.execute(
            tx,
          );
        }
        jobs.push({
          data: {
            eventId: event.event_id,
            workspaceId: event.workspace_id,
            ...(prevSeq === undefined ? {} : { prevSeq }),
          },
          ...(subscriber.ordered
            ? { singletonKey: `${event.aggregate_type}:${event.aggregate_id}` }
            : {}),
        });
      }
      if (jobs.length) {
        const inserted = await boss.insert(subscriber.id, jobs, {
          db: fromKysely(tx),
          returnId: true,
        });
        if (inserted?.length !== jobs.length)
          throw new Error('dispatch.incomplete_batch');
      }
    }
  }
  await sql`update platform.outbox_event set dispatched_at=clock_timestamp()
    where id in (${sql.join(events.rows.map((event) => event.id))})`.execute(
    tx,
  );
  return events.rows.length;
}
