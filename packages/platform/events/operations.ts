import { sql } from 'kysely';
import { z } from 'zod';
import type { Tenancy } from '../tenancy/index.js';
import { lockConsumerCursor, subscriberJobSchema } from './consumer.js';

// Fixed codes keep free-form incident details and personal data out of the audit.
export const resolutionInput = z.object({
  failureId: z.uuid(),
  operation: z.enum(['retry', 'skip']),
  actor: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9_.:@-]+$/),
  reason: z.enum(['transient_failure', 'dependency_restored', 'approved_skip']),
});

export async function listJobFailures(
  tenancy: Pick<Tenancy<unknown>, 'withSystem'>,
  unresolved: boolean,
) {
  return tenancy.withSystem(
    'ops.jobs',
    async (tx) =>
      (
        await sql`select id,failed_at,queue,subscriber,job_id,related_workspace_id,event_id,aggregate_type,aggregate_id,ordered,error_code,attempts,resolution,resolved_by,resolved_at,resolution_reason from platform.job_failure ${unresolved ? sql`where resolved_at is null` : sql``} order by failed_at desc limit 100`.execute(
          tx,
        )
      ).rows,
  );
}

/** Lock the failure across both phases; a crash after workspace commit is resumable. */
export async function resolveJobFailure(
  tenancy: Tenancy<unknown>,
  raw: unknown,
): Promise<void> {
  const input = resolutionInput.parse(raw);
  await tenancy.withSystem('ops.jobs', async (tx) => {
    const failure = (
      await sql<{
        queue: string;
        job_id: string;
        subscriber: string | null;
        related_workspace_id: string | null;
        event_id: string | null;
        ordered: boolean;
        expired: boolean;
        resolution: string | null;
      }>`select *,failed_at < now() - interval '29 days' as expired from platform.job_failure where id=${input.failureId} for update`.execute(
        tx,
      )
    ).rows[0];
    if (!failure) throw new Error('ops.failure_not_found');
    if (failure.resolution === 'skip') {
      if (input.operation === 'skip') return;
      throw new Error('ops.already_skipped');
    }
    const job = (
      await sql<{
        data: unknown;
        state: string;
        expired: boolean;
      }>`select data,state,created_on < now() - interval '29 days' as expired from pgboss.job where name=${failure.queue} and id=${failure.job_id}::uuid for update`.execute(
        tx,
      )
    ).rows[0];
    if (!job || job.state !== 'failed') throw new Error('ops.job_not_failed');
    if (input.operation === 'retry') {
      if (failure.expired || job.expired) throw new Error('ops.retry_expired');
      await sql`update pgboss.job set state='retry',retry_count=0,retry_limit=q.retry_limit,deletion_seconds=q.deletion_seconds,start_after=now(),started_on=null,completed_on=null,output=null from pgboss.queue q where pgboss.job.name=q.name and pgboss.job.name=${failure.queue} and pgboss.job.id=${failure.job_id}::uuid`.execute(
        tx,
      );
    } else {
      if (failure.subscriber) {
        const subscriber = failure.subscriber;
        const data = subscriberJobSchema.parse(job.data);
        if (
          data.workspaceId !== failure.related_workspace_id ||
          data.eventId !== failure.event_id
        )
          throw new Error('ops.job_mismatch');
        await tenancy.withWorkspace(
          data.workspaceId,
          { kind: 'system', name: `ops:${input.actor}` },
          async (db) => {
            await sql`select pg_advisory_xact_lock(hashtextextended(${`${data.workspaceId}:${subscriber}:${data.eventId}`},0))`.execute(
              db,
            );
            if (
              (
                await sql`select 1 from platform.processed_event where subscriber=${failure.subscriber} and event_id=${data.eventId}`.execute(
                  db,
                )
              ).rows.length
            )
              return;
            const event = (
              await sql<{
                aggregate_type: string;
                aggregate_id: string;
                aggregate_seq: string;
              }>`select aggregate_type,aggregate_id,aggregate_seq from platform.outbox_event where event_id=${data.eventId}`.execute(
                db,
              )
            ).rows[0];
            if (!event) throw new Error('ops.event_not_found');
            if (failure.ordered) {
              if (data.prevSeq === undefined)
                throw new Error('ordered.missing_predecessor');
              const last = await lockConsumerCursor(
                db,
                data.workspaceId,
                subscriber,
                event.aggregate_type,
                event.aggregate_id,
              );
              if (last !== BigInt(data.prevSeq))
                throw new Error('ops.cursor_mismatch');
              await sql`update platform.consumer_cursor set last_seq=${event.aggregate_seq} where workspace_id=${data.workspaceId} and subscriber=${failure.subscriber} and aggregate_type=${event.aggregate_type} and aggregate_id=${event.aggregate_id}`.execute(
                db,
              );
            }
            await sql`insert into platform.processed_event(workspace_id,subscriber,event_id,outcome) values (${data.workspaceId},${failure.subscriber},${data.eventId},'skipped_by_operator')`.execute(
              db,
            );
          },
        );
      }
      await sql`delete from pgboss.job where name=${failure.queue} and id=${failure.job_id}::uuid`.execute(
        tx,
      );
    }
    await sql`update platform.job_failure set resolution=${input.operation},resolved_by=${input.actor},resolved_at=now(),resolution_reason=${input.reason},resolution_history=resolution_history || jsonb_build_array(jsonb_build_object('resolution',${input.operation}::text,'resolved_by',${input.actor}::text,'resolved_at',now(),'resolution_reason',${input.reason}::text)) where id=${input.failureId}`.execute(
      tx,
    );
  });
}
