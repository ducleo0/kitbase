// K01-S04-T03 (ADR-026 §2.2, §3.1): the shared stock write core. Every
// inventory command writes stock levels and the append-only ledger through
// applyMovements, in the caller's transaction.
import { sql, type Selectable } from 'kysely';
import type { CommandContext, DocRef } from '@kitbase/sdk';
import {
  DEFAULT_LOW_THRESHOLD,
  inventoryConfigKeys,
  inventoryEventNames,
  inventoryRejections,
  stockLevelAggregateType,
  type MoveStockOutput,
  type StockReason,
} from './contract.js';
import type { DB, InventoryStockLevel } from './database.js';

export type InventoryContext = CommandContext<DB>;
export type StockLevelRow = Selectable<InventoryStockLevel>;

export interface ResolvedVariant {
  id: string;
  productId: string;
  status: 'active' | 'stopped';
  trackStock: boolean;
  allowBackorder: boolean;
  displayName: string;
  sku: string | null;
  barcode: string | null;
}

/** One line of the move core; raw lines are merged by variantId. */
export interface MovementLine {
  variantId: string;
  onHandDelta: number;
  reservedDelta: number;
}

export interface ApplyMovementsOptions {
  reason: StockReason;
  source: DocRef | null;
  check: 'available' | 'none';
  lines: readonly MovementLine[];
  note?: string;
  /**
   * Internal reversal mode: one id per line (same order). Reversal rows keep
   * the caller's reason/source, are never skipped because track_stock is off,
   * and each line becomes its own movement row.
   */
  reversesMovementIds?: readonly string[];
}

interface Entry {
  variantId: string;
  onHandDelta: number;
  reservedDelta: number;
  reversesMovementId: string | null;
  lineIndex: number;
}

/** ADR-026 §2.2 step 1: one resolve query for the whole batch. */
export async function resolveStockVariants(
  ctx: InventoryContext,
  ids: readonly string[],
): Promise<ResolvedVariant[]> {
  if (!ids.length) return [];
  const result = (await ctx.query('catalog.resolve_variants', {
    ids: [...ids],
  })) as { items: ResolvedVariant[] };
  return result.items;
}

export async function currentActorMemberId(
  ctx: InventoryContext,
): Promise<string | null> {
  if (ctx.actor.kind !== 'user') return null;
  const result = await sql<{ id: string }>`
    select id from identity.member
    where workspace_id = ${ctx.workspaceId}
      and account_id = ${ctx.actor.accountId}
      and status = 'active'
    limit 1`.execute(ctx.db);
  return result.rows[0]?.id ?? null;
}

export async function ensureStockLevels(
  ctx: InventoryContext,
  items: readonly ResolvedVariant[],
  lowThreshold: number,
  now: Date,
): Promise<void> {
  if (!items.length) return;
  await ctx.db
    .insertInto('inventory.stock_level')
    .values(
      items.map((item) => ({
        workspace_id: ctx.workspaceId,
        id: item.id,
        variant_id: item.id,
        product_id: item.productId,
        display_name: item.displayName,
        sku: item.sku,
        barcode: item.barcode,
        sale_status: item.status,
        track_stock: item.trackStock,
        low_threshold: lowThreshold,
        revision: 1,
        created_at: now,
        updated_at: now,
      })),
    )
    .onConflict((oc) => oc.columns(['workspace_id', 'variant_id']).doNothing())
    .execute();
}

/** ADR-026 §2.2 step 2 / §2.4: ascending lock order, one query per batch. */
export async function lockStockLevels(
  ctx: InventoryContext,
  variantIds: readonly string[],
): Promise<Map<string, StockLevelRow>> {
  if (!variantIds.length) return new Map();
  const rows = await ctx.db
    .selectFrom('inventory.stock_level')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('variant_id', 'in', [...variantIds].sort())
    .orderBy('variant_id', 'asc')
    .forUpdate()
    .execute();
  return new Map(rows.map((row) => [row.variant_id, row]));
}

export function lowThresholdFrom(config: Readonly<Record<string, unknown>>) {
  const value = config[inventoryConfigKeys.lowThreshold];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : DEFAULT_LOW_THRESHOLD;
}

/**
 * ADR-026 §2.2: inserts missing stock_level rows, locks every row of the batch
 * in ascending variant order, checks available stock, update balances by
 * difference (never resetting them or bumping revision), appends one ledger
 * row per variant movement and emits one inventory.stock_changed per row.
 */
export async function applyMovements(
  ctx: InventoryContext,
  options: ApplyMovementsOptions,
): Promise<MoveStockOutput> {
  const reversal = options.reversesMovementIds !== undefined;
  if (reversal && options.reversesMovementIds?.length !== options.lines.length)
    throw new Error('reversesMovementIds must align with lines');

  let entries: Entry[];
  if (reversal) {
    entries = [];
    options.lines.forEach((line, index) => {
      if (line.onHandDelta === 0 && line.reservedDelta === 0) return;
      entries.push({
        variantId: line.variantId,
        onHandDelta: line.onHandDelta,
        reservedDelta: line.reservedDelta,
        reversesMovementId: options.reversesMovementIds?.[index] ?? null,
        lineIndex: index,
      });
    });
  } else {
    const grouped = new Map<string, Entry>();
    options.lines.forEach((line, index) => {
      const existing = grouped.get(line.variantId);
      if (existing) {
        existing.onHandDelta += line.onHandDelta;
        existing.reservedDelta += line.reservedDelta;
        return;
      }
      grouped.set(line.variantId, {
        variantId: line.variantId,
        onHandDelta: line.onHandDelta,
        reservedDelta: line.reservedDelta,
        reversesMovementId: null,
        lineIndex: index,
      });
    });
    entries = [...grouped.values()].filter(
      (entry) => entry.onHandDelta !== 0 || entry.reservedDelta !== 0,
    );
  }
  if (!entries.length) return { movements: [], skipped: [], negative: [] };

  const allVariantIds = [
    ...new Set(entries.map((entry) => entry.variantId)),
  ].sort();
  const items = await resolveStockVariants(ctx, allVariantIds);
  const byId = new Map(items.map((item) => [item.id, item]));
  const skipped: string[] = [];
  const skippedSet = new Set<string>();
  const active: Entry[] = [];
  for (const entry of entries) {
    const item = byId.get(entry.variantId);
    if (!reversal) {
      if (!item)
        return ctx.reject(inventoryRejections.variantNotFound, [
          `lines.${String(entry.lineIndex)}.variantId`,
        ]);
      if (!item.trackStock) {
        if (!skippedSet.has(entry.variantId)) {
          skippedSet.add(entry.variantId);
          skipped.push(entry.variantId);
        }
        continue;
      }
    } else if (!item) {
      // The ledger FK keeps the variant; the stock row lock below still fails
      // clearly if it were missing.
      return ctx.reject(inventoryRejections.variantNotFound);
    }
    active.push(entry);
  }
  if (!active.length) return { movements: [], skipped, negative: [] };

  const activeVariantIds = [
    ...new Set(active.map((entry) => entry.variantId)),
  ].sort();
  const now = ctx.now();
  const config = await ctx.config();
  const lowThreshold = lowThresholdFrom(config);
  await ensureStockLevels(
    ctx,
    activeVariantIds
      .map((id) => byId.get(id))
      .filter((item): item is ResolvedVariant => item !== undefined),
    lowThreshold,
    now,
  );
  const levels = await lockStockLevels(ctx, activeVariantIds);
  for (const id of activeVariantIds)
    if (!levels.has(id)) return ctx.reject(inventoryRejections.variantNotFound);

  // The ledger order must follow the lock order, not the command start time:
  // a command that started earlier can take the stock locks after a later
  // command committed. Stamp rows from the database clock read while the
  // locks are held, strictly increasing per variant. Whole milliseconds, so
  // the stamp survives the JS Date round trip and the keyset cursor exactly.
  // Rows of the same batch
  // share the stamp and fall back to the uuid v7 id tiebreak, which only
  // orders rows inside that batch.
  const stampRows = await sql<{ variant_id: string; at: Date | string }>`
    select
      v.variant_id,
      greatest(
        date_trunc('milliseconds', clock_timestamp()),
        coalesce(
          (
            select max(m.created_at)
            from inventory.stock_movement m
            where m.workspace_id = ${ctx.workspaceId}
              and m.variant_id = v.variant_id
          ),
          '-infinity'::timestamptz
        ) + interval '1 millisecond'
      ) as at
    from unnest(array[${sql.join(
      activeVariantIds.map((id) => sql`${id}::uuid`),
    )}]) as v(variant_id)`.execute(ctx.db);
  const stampByVariant = new Map(
    stampRows.rows.map((row) => [row.variant_id, row.at]),
  );
  const ledgerStamp = (variantId: string): Date | string => {
    const at = stampByVariant.get(variantId);
    if (at === undefined) throw new Error('Missing ledger timestamp');
    return at;
  };

  const running = new Map<string, { onHand: number; reserved: number }>();
  for (const [id, row] of levels)
    running.set(id, { onHand: row.on_hand, reserved: row.reserved });

  interface Planned {
    entry: Entry;
    movementId: string;
    onHand: number;
    reserved: number;
    available: number;
  }
  const planned: Planned[] = [];
  for (const entry of active) {
    const item = byId.get(entry.variantId);
    const state = running.get(entry.variantId);
    if (!state) throw new Error('Missing locked stock level');
    const availableBefore = state.onHand - state.reserved;
    const availableDelta = entry.onHandDelta - entry.reservedDelta;
    if (
      !reversal &&
      options.check === 'available' &&
      availableDelta < 0 &&
      item &&
      !item.allowBackorder &&
      availableBefore + availableDelta < 0
    )
      return ctx.reject(inventoryRejections.insufficientStock, [
        `lines.${String(entry.lineIndex)}`,
      ]);
    const onHand = state.onHand + entry.onHandDelta;
    const reserved = state.reserved + entry.reservedDelta;
    state.onHand = onHand;
    state.reserved = reserved;
    planned.push({
      entry,
      movementId: ctx.newId(),
      onHand,
      reserved,
      available: onHand - reserved,
    });
  }

  // Totals per variant for the bulk balance update.
  const totals = new Map<string, { onHand: number; reserved: number }>();
  for (const entry of active) {
    const total = totals.get(entry.variantId) ?? { onHand: 0, reserved: 0 };
    total.onHand += entry.onHandDelta;
    total.reserved += entry.reservedDelta;
    totals.set(entry.variantId, total);
  }
  const changed = [...totals.entries()].filter(
    ([, total]) => total.onHand !== 0 || total.reserved !== 0,
  );
  if (changed.length)
    await sql`
      update inventory.stock_level as s
      set on_hand = s.on_hand + v.on_hand_delta,
          reserved = s.reserved + v.reserved_delta,
          updated_at = ${now}
      from (values ${sql.join(
        changed.map(
          ([variantId, total]) =>
            sql`(${variantId}::uuid, ${String(total.onHand)}::integer, ${String(total.reserved)}::integer)`,
        ),
      )}) as v(variant_id, on_hand_delta, reserved_delta)
      where s.workspace_id = ${ctx.workspaceId}
        and s.variant_id = v.variant_id`.execute(ctx.db);

  const memberId = await currentActorMemberId(ctx);
  await ctx.db
    .insertInto('inventory.stock_movement')
    .values(
      planned.map((entry) => ({
        workspace_id: ctx.workspaceId,
        id: entry.movementId,
        stock_level_id: entry.entry.variantId,
        variant_id: entry.entry.variantId,
        on_hand_delta: entry.entry.onHandDelta,
        reserved_delta: entry.entry.reservedDelta,
        on_hand_after: entry.onHand,
        reserved_after: entry.reserved,
        reason: options.reason,
        source_entity: options.source?.entity ?? null,
        source_id: options.source?.id ?? null,
        reverses_movement_id: entry.entry.reversesMovementId,
        note: options.note ?? null,
        actor_member_id: memberId,
        created_at: ledgerStamp(entry.entry.variantId),
      })),
    )
    .execute();

  for (const entry of planned)
    ctx.emit(
      inventoryEventNames.stockChanged,
      {
        variantId: entry.entry.variantId,
        onHandDelta: entry.entry.onHandDelta,
        reservedDelta: entry.entry.reservedDelta,
        onHand: entry.onHand,
        reserved: entry.reserved,
        reason: options.reason,
        source: options.source ?? null,
      },
      { type: stockLevelAggregateType, id: entry.entry.variantId },
    );

  const negative: string[] = [];
  if (options.check === 'none') {
    const seen = new Set<string>();
    for (const entry of planned) {
      const id = entry.entry.variantId;
      if (seen.has(id)) continue;
      const final = running.get(id);
      if (final && final.onHand - final.reserved < 0) {
        seen.add(id);
        negative.push(id);
      }
    }
  }

  return {
    movements: planned.map((entry) => ({
      variantId: entry.entry.variantId,
      movementId: entry.movementId,
      onHand: entry.onHand,
      reserved: entry.reserved,
      available: entry.available,
    })),
    skipped,
    negative,
  };
}
