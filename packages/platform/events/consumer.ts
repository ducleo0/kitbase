import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import type {
  ApplyResult,
  CommandActor,
  CommandBatch,
  RegisteredCommand,
} from '../../sdk/src/command.js';
import type { ModuleQuery } from '../../sdk/src/module.js';
import type { SubscriberContext } from '../../sdk/src/subscriber.js';
import { CommandBus } from '../command/index.js';
import { workspaceAggregates } from '../identity/workspaces.js';
import type { ModuleRegistry } from '../registry/index.js';
import { createWorkspaceModuleAccess } from '../registry/access.js';
import type { Tenancy } from '../tenancy/index.js';
import { PermanentJobError } from './errors.js';

export const subscriberJobSchema = z.object({
  workspaceId: z.uuid(),
  eventId: z.uuid(),
  prevSeq: z.number().int().nonnegative().optional(),
});

export function createSubscriberBus(
  tenancy: Tenancy<unknown>,
  registry: ModuleRegistry,
) {
  return new CommandBus({
    tenancy,
    registry,
    commands: () =>
      registry
        .list()
        .flatMap(
          (module) => module.commands,
        ) as unknown as RegisteredCommand<unknown>[],
    events: registry.list().flatMap((module) => module.events),
    aggregates: workspaceAggregates,
    moduleAccess: createWorkspaceModuleAccess(() => registry).commandGate,
  });
}

/** One event transaction owns the dedupe reservation and every handler effect. */
export async function consumeEvent(options: {
  tenancy: Tenancy<unknown>;
  bus: CommandBus<unknown>;
  registry: ModuleRegistry;
  subscriberId: string;
  data: unknown;
}): Promise<void> {
  const parsed = subscriberJobSchema.safeParse(options.data);
  if (!parsed.success) throw new PermanentJobError('subscriber.invalid_job');
  const { workspaceId, eventId } = parsed.data;
  const subscriber = options.registry
    .list()
    .flatMap((module) => module.subscriptions ?? [])
    .find((item) => item.id === options.subscriberId);
  if (!subscriber || subscriber.kind !== 'internal')
    throw new PermanentJobError('subscriber.not_available');
  const job = `subscriber:${subscriber.id}`;
  const actor = { kind: 'system' as const, name: job };
  await options.tenancy.withWorkspace(workspaceId, actor, async (tx) => {
    // A transaction lock also serializes handlers with no command batch.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`${workspaceId}:${subscriber.id}:${eventId}`},0))`.execute(
      tx,
    );
    const row = (
      await sql<{
        event_id: string;
        workspace_id: string;
        type: string;
        version: number;
        aggregate_type: string;
        aggregate_id: string;
        aggregate_seq: string;
        payload: unknown;
      }>`select event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload from platform.outbox_event where event_id=${eventId}`.execute(
        tx,
      )
    ).rows[0];
    if (!row) throw new PermanentJobError('event.not_found');
    if (!subscriber.on.includes(row.type))
      throw new PermanentJobError('event.type_forbidden');
    const definition = options.registry
      .list()
      .flatMap((module) => module.events)
      .find((event) => event.type === row.type);
    if (row.version !== 1 || row.version !== definition?.version)
      throw new PermanentJobError('event.unsupported_version');
    const payload = definition.payload.safeParse(row.payload);
    if (!payload.success) throw new PermanentJobError('event.invalid_payload');
    if (
      (
        await sql`select 1 from platform.processed_event where subscriber=${subscriber.id} and event_id=${eventId}`.execute(
          tx,
        )
      ).rows.length
    )
      return;
    const access = createWorkspaceModuleAccess(() => options.registry);
    const active = await access.subscriberGate(tx, workspaceId, subscriber.id);
    let stale = false;
    if (subscriber.ordered) {
      if (parsed.data.prevSeq === undefined)
        throw new PermanentJobError('ordered.missing_predecessor');
      const last = await lockConsumerCursor(
        tx,
        workspaceId,
        subscriber.id,
        row.aggregate_type,
        row.aggregate_id,
      );
      stale = BigInt(row.aggregate_seq) <= last;
      if (!stale && BigInt(parsed.data.prevSeq) !== last)
        throw Object.assign(new Error('ordered.waiting'), {
          code: 'ordered.waiting',
        });
    }
    if (active && !stale) {
      let executed = false;
      let finished = false;
      let failure: Error | undefined;
      let pending: Promise<ApplyResult> | undefined;
      const context: SubscriberContext = Object.freeze({
        event: Object.freeze({
          eventId,
          workspaceId,
          type: row.type,
          version: row.version,
          aggregateType: row.aggregate_type,
          aggregateId: row.aggregate_id,
          seq: row.aggregate_seq,
          payload: payload.data,
        }),
        query: async (name: string, input: unknown) => {
          if (finished)
            throw new PermanentJobError('subscriber.handler_finished');
          const query = options.registry
            .list()
            .flatMap((module) => module.queries)
            .find((item) => item.name === name) as
            | (ModuleQuery & {
                execute(
                  ctx: {
                    actor: CommandActor;
                    db: Transaction<unknown>;
                    workspaceId: string;
                  },
                  input: unknown,
                ): Promise<unknown>;
              })
            | undefined;
          if (!query || !(await access.queryGate(tx, workspaceId, query)))
            throw new PermanentJobError('query.not_available');
          return options.tenancy.withWorkspace(
            workspaceId,
            actor,
            async (db) => {
              return query.execute({ actor, db, workspaceId }, input);
            },
            { readOnly: true, independent: true },
          );
        },
        execute: (commands: CommandBatch['commands']) => {
          if (executed || finished) {
            const error = new PermanentJobError(
              executed
                ? 'subscriber.multiple_batches'
                : 'subscriber.handler_finished',
            );
            failure = error;
            const rejected = Promise.reject<ApplyResult>(error);
            void rejected.catch(() => undefined);
            return rejected;
          }
          executed = true;
          pending = options.bus
            .applyDirect(
              {
                workspaceId,
                actor,
                source: { kind: 'system', job },
                commands,
                idempotencyKey: `${subscriber.id}:${eventId}`,
              },
              { db: tx, workspaceId, subscriberId: subscriber.id },
            )
            .then((result) => {
              if (result.status === 'rejected')
                throw new PermanentJobError(result.code);
              if (result.status === 'failed')
                throw new Error('subscriber.command_failed');
              return result;
            })
            .catch((error: unknown) => {
              failure =
                error instanceof Error
                  ? error
                  : new Error('subscriber.command_failed');
              throw failure;
            });
          // Retain failure even if handler catches or neglects to await the capability.
          void pending.catch(() => undefined);
          return pending;
        },
      });
      try {
        await subscriber.handler(context);
      } finally {
        finished = true;
        if (pending) await pending;
      }
      if (failure) throw failure;
    }
    if (subscriber.ordered && !stale)
      await sql`update platform.consumer_cursor set last_seq=${row.aggregate_seq} where workspace_id=${workspaceId} and subscriber=${subscriber.id} and aggregate_type=${row.aggregate_type} and aggregate_id=${row.aggregate_id}`.execute(
        tx,
      );
    await sql`insert into platform.processed_event(workspace_id,subscriber,event_id,outcome) values (${workspaceId},${subscriber.id},${eventId},${stale ? 'skipped_stale' : active ? 'processed' : 'skipped_inactive'})`.execute(
      tx,
    );
  });
}

export async function lockConsumerCursor(
  tx: Transaction<unknown>,
  workspaceId: string,
  subscriber: string,
  aggregateType: string,
  aggregateId: string,
): Promise<bigint> {
  await sql`insert into platform.consumer_cursor(workspace_id,subscriber,aggregate_type,aggregate_id) values (${workspaceId},${subscriber},${aggregateType},${aggregateId}) on conflict do nothing`.execute(
    tx,
  );
  const result = await sql<{
    last_seq: string;
  }>`select last_seq from platform.consumer_cursor where workspace_id=${workspaceId} and subscriber=${subscriber} and aggregate_type=${aggregateType} and aggregate_id=${aggregateId} for update`.execute(
    tx,
  );
  const row = result.rows[0];
  if (!row) throw new Error('ordered.cursor_missing');
  return BigInt(row.last_seq);
}
