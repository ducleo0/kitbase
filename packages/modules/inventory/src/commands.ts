// K01-S04-T03 (ADR-026 §2.2, §3.2, §3.3): stock commands. move_stock is the
// internal shared write command; set_opening_stock and reverse_movements are
// the public opening and its inverse.
import { sql } from 'kysely';
import { checkDocRefSource, defineCommand, type DocRef } from '@kitbase/sdk';
import {
  adjustStockInput,
  adjustStockOutput,
  countStockInput,
  countStockOutput,
  inventoryCommandNames,
  inventoryEventNames,
  inventoryPermissions,
  inventoryRejections,
  reverseMovementsInput,
  reverseMovementsOutput,
  moveStockInput,
  moveStockOutput,
  setOpeningStockInput,
  setOpeningStockOutput,
  syncVariantInput,
  syncVariantOutput,
  type AdjustStockInput,
  type AdjustStockOutput,
  type CountStockInput,
  type CountStockOutput,
  type ReverseMovementsInput,
  type ReverseMovementsOutput,
  type MoveStockInput,
  type MoveStockOutput,
  type SetOpeningStockInput,
  type SetOpeningStockOutput,
  type StockMovementOutput,
  type SyncVariantInput,
  type SyncVariantOutput,
  type StockReason,
} from './contract.js';
import type { DB } from './database.js';
import {
  applyMovements,
  ensureStockLevels,
  lockStockLevels,
  lowThresholdFrom,
  resolveStockVariants,
  type InventoryContext,
} from './stock.js';
import { syncVariantCopy } from './sync.js';

export const moveStock = defineCommand<MoveStockInput, MoveStockOutput, DB>({
  name: inventoryCommandNames.moveStock,
  permission: inventoryPermissions.adjust,
  input: moveStockInput,
  output: moveStockOutput,
  sources: ['admin', 'agent', 'undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'propose',
  emits: [inventoryEventNames.stockChanged],
  audit: { input: ['reason', 'check'] },
  // ADR-026 §3.2: the calling command builds its inverse (reverse_movements).
  inverse: { kind: 'caller' },
  async handler(ctx: InventoryContext, input: MoveStockInput) {
    checkDocRefSource(ctx, input.source);
    return applyMovements(ctx, {
      reason: input.reason,
      source: input.source,
      check: input.check,
      lines: input.lines,
    });
  },
});

export const setOpeningStock = defineCommand<
  SetOpeningStockInput,
  SetOpeningStockOutput,
  DB
>({
  name: inventoryCommandNames.setOpeningStock,
  permission: inventoryPermissions.adjust,
  input: setOpeningStockInput,
  output: setOpeningStockOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [inventoryEventNames.stockChanged],
  audit: {
    input: ['variantId', 'quantity'],
    output: ['variantId', 'movementId', 'onHand', 'reserved', 'available'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: inventoryCommandNames.reverseMovements,
        input: { movementIds: [output.movementId] },
      },
    ],
  },
  async handler(ctx: InventoryContext, input: SetOpeningStockInput) {
    const items = await resolveStockVariants(ctx, [input.variantId]);
    const item = items.find((candidate) => candidate.id === input.variantId);
    if (!item)
      return ctx.reject(inventoryRejections.variantNotFound, ['variantId']);
    if (!item.trackStock)
      return ctx.reject(inventoryRejections.untracked, ['variantId']);
    const now = ctx.now();
    const config = await ctx.config();
    await ensureStockLevels(ctx, [item], lowThresholdFrom(config), now);
    // ADR-026 §2.2 step 2: the opening check runs after this row is locked, so
    // two concurrent openings cannot both pass.
    await lockStockLevels(ctx, [input.variantId]);
    const effective = await sql<{ id: string }>`
      select m.id from inventory.stock_movement m
      where m.workspace_id = ${ctx.workspaceId}
        and m.variant_id = ${input.variantId}
        and m.reverses_movement_id is null
        and not exists (
          select 1 from inventory.stock_movement r
          where r.workspace_id = m.workspace_id
            and r.reverses_movement_id = m.id
        )
      limit 1`.execute(ctx.db);
    if (effective.rows.length)
      return ctx.reject(inventoryRejections.openingExists, ['quantity']);
    const result = await applyMovements(ctx, {
      reason: 'opening',
      source: null,
      check: 'none',
      lines: [
        {
          variantId: input.variantId,
          onHandDelta: input.quantity,
          reservedDelta: 0,
        },
      ],
    });
    const movement = result.movements[0];
    if (!movement)
      return ctx.reject(inventoryRejections.untracked, ['variantId']);
    return {
      variantId: input.variantId,
      movementId: movement.movementId,
      onHand: movement.onHand,
      reserved: movement.reserved,
      available: movement.available,
    };
  },
});

export const countStock = defineCommand<CountStockInput, CountStockOutput, DB>({
  name: inventoryCommandNames.countStock,
  permission: inventoryPermissions.adjust,
  input: countStockInput,
  output: countStockOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [inventoryEventNames.stockChanged],
  audit: {
    input: ['variantId', 'counted', 'reason'],
    output: [
      'variantId',
      'movementId',
      'onHand',
      'reserved',
      'available',
      'change',
    ],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: inventoryCommandNames.reverseMovements,
        input: { movementIds: [output.movementId] },
      },
    ],
  },
  async handler(ctx: InventoryContext, input: CountStockInput) {
    const note = input.note?.trim();
    if (input.reason === 'other' && !note)
      return ctx.reject('orders.error.reason_note', ['note']);
    const items = await resolveStockVariants(ctx, [input.variantId]);
    const item = items.find((candidate) => candidate.id === input.variantId);
    if (!item)
      return ctx.reject(inventoryRejections.variantNotFound, ['variantId']);
    if (!item.trackStock)
      return ctx.reject(inventoryRejections.untracked, ['variantId']);
    const now = ctx.now();
    const config = await ctx.config();
    await ensureStockLevels(ctx, [item], lowThresholdFrom(config), now);
    const levels = await lockStockLevels(ctx, [input.variantId]);
    const level = levels.get(input.variantId);
    if (!level)
      return ctx.reject(inventoryRejections.variantNotFound, ['variantId']);
    const change = input.counted - level.on_hand;
    if (change === 0)
      return ctx.reject(inventoryRejections.noDiff, ['counted']);
    const result = await applyMovements(ctx, {
      reason: input.reason,
      source: null,
      check: 'none',
      ...(note ? { note } : {}),
      lines: [
        {
          variantId: input.variantId,
          onHandDelta: change,
          reservedDelta: 0,
        },
      ],
    });
    const movement = result.movements[0];
    if (!movement)
      return ctx.reject(inventoryRejections.untracked, ['variantId']);
    return {
      variantId: input.variantId,
      movementId: movement.movementId,
      onHand: movement.onHand,
      reserved: movement.reserved,
      available: movement.available,
      change,
      negative: movement.available < 0,
    };
  },
});

export const adjustStock = defineCommand<
  AdjustStockInput,
  AdjustStockOutput,
  DB
>({
  name: inventoryCommandNames.adjustStock,
  permission: inventoryPermissions.adjust,
  input: adjustStockInput,
  output: adjustStockOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [inventoryEventNames.stockChanged],
  audit: {
    input: ['variantId', 'delta', 'reason'],
    output: [
      'variantId',
      'movementId',
      'onHand',
      'reserved',
      'available',
      'change',
    ],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: inventoryCommandNames.reverseMovements,
        input: { movementIds: [output.movementId] },
      },
    ],
  },
  async handler(ctx: InventoryContext, input: AdjustStockInput) {
    const note = input.note?.trim();
    if (input.reason === 'other' && !note)
      return ctx.reject('orders.error.reason_note', ['note']);
    if (input.delta === 0)
      return ctx.reject(inventoryRejections.errorDelta, ['delta']);
    const items = await resolveStockVariants(ctx, [input.variantId]);
    const item = items.find((candidate) => candidate.id === input.variantId);
    if (!item)
      return ctx.reject(inventoryRejections.variantNotFound, ['variantId']);
    if (!item.trackStock)
      return ctx.reject(inventoryRejections.untracked, ['variantId']);
    const now = ctx.now();
    const config = await ctx.config();
    await ensureStockLevels(ctx, [item], lowThresholdFrom(config), now);
    await lockStockLevels(ctx, [input.variantId]);
    const result = await applyMovements(ctx, {
      reason: input.reason,
      source: null,
      check: 'none',
      ...(note ? { note } : {}),
      lines: [
        {
          variantId: input.variantId,
          onHandDelta: input.delta,
          reservedDelta: 0,
        },
      ],
    });
    const movement = result.movements[0];
    if (!movement)
      return ctx.reject(inventoryRejections.untracked, ['variantId']);
    return {
      variantId: input.variantId,
      movementId: movement.movementId,
      onHand: movement.onHand,
      reserved: movement.reserved,
      available: movement.available,
      change: input.delta,
      negative: movement.available < 0,
    };
  },
});

// ADR-026 §2.5: subscription-driven copy sync (system source only). The
// command never creates a stock row; a variant with no movement has none.
export const syncVariant = defineCommand<
  SyncVariantInput,
  SyncVariantOutput,
  DB
>({
  name: inventoryCommandNames.syncVariant,
  permission: inventoryPermissions.adjust,
  input: syncVariantInput,
  output: syncVariantOutput,
  sources: ['system'],
  // Subscriber commands run as top-level system batches (ADR-017); sources
  // keeps it unreachable from admin, agent and other modules.
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  audit: { input: ['variantIds'] },
  inverse: { kind: 'none', reason: 'inventory.sync_variant' },
  async handler(ctx: InventoryContext, input: SyncVariantInput) {
    return syncVariantCopy(ctx, input.variantIds);
  },
});

interface OriginMovement {
  id: string;
  variant_id: string;
  on_hand_delta: number;
  reserved_delta: number;
  reason: string;
  source_entity: string | null;
  source_id: string | null;
  created_at: Date | string;
}

export const reverseMovements = defineCommand<
  ReverseMovementsInput,
  ReverseMovementsOutput,
  DB
>({
  name: inventoryCommandNames.reverseMovements,
  permission: inventoryPermissions.adjust,
  input: reverseMovementsInput,
  output: reverseMovementsOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [inventoryEventNames.stockChanged],
  audit: { input: ['movementIds'] },
  // Symmetric inverse: reversing the reversal restores the original numbers.
  // The movement ids come from this run's ledger inserts in the journal.
  inverse: {
    kind: 'command',
    build: ({ changes }) => {
      const movementIds = changes
        .filter(
          (change) =>
            change.table === 'inventory.stock_movement' &&
            change.op === 'insert',
        )
        .map((change) => change.rowId);
      return movementIds.length
        ? [
            {
              name: inventoryCommandNames.reverseMovements,
              input: { movementIds },
            },
          ]
        : [];
    },
  },
  async handler(ctx: InventoryContext, input: ReverseMovementsInput) {
    const ids = input.movementIds;
    const result = await sql<OriginMovement>`
      select id, variant_id, on_hand_delta, reserved_delta, reason,
        source_entity, source_id, created_at
      from inventory.stock_movement
      where workspace_id = ${ctx.workspaceId}
        and id in (${sql.join(ids)})`.execute(ctx.db);
    const originById = new Map(result.rows.map((row) => [row.id, row]));
    const origins: OriginMovement[] = [];
    for (const id of ids) {
      const origin = originById.get(id);
      if (!origin)
        return ctx.reject('command.invalid_reference', ['movementIds']);
      origins.push(origin);
    }

    // ADR-026 §2.2 step 2 / §2.4: lock every stock row in ascending order.
    const variantIds = [
      ...new Set(origins.map((row) => row.variant_id)),
    ].sort();
    const locked = await lockStockLevels(ctx, variantIds);
    for (const variantId of variantIds)
      if (!locked.has(variantId))
        return ctx.reject(inventoryRejections.variantNotFound);

    // A ledger row already reversed (unique reverses_movement_id) or any later
    // movement on the same variant blocks the reversal. Both checks run after
    // the stock rows are locked and have no upper time bound: a command that
    // started earlier but committed while this one waited for the lock still
    // counts as a later movement. Rows written by the current transaction
    // (other commands of the same batch, including an open ChangeSet savepoint
    // whose xmin is a subtransaction id) are excluded by transaction id, not by
    // timestamp; the input ids are excluded too.
    const reversed = await sql<{ id: string }>`
      select id from inventory.stock_movement
      where workspace_id = ${ctx.workspaceId}
        and reverses_movement_id in (${sql.join(ids)})
      limit 1`.execute(ctx.db);
    if (reversed.rows.length)
      return ctx.reject(inventoryRejections.laterMovementExists);
    const later = await sql<{ origin_id: string }>`
      select o.id as origin_id
      from (values ${sql.join(
        origins.map(
          (origin) =>
            sql`(${origin.id}::uuid, ${origin.variant_id}::uuid, ${
              origin.created_at instanceof Date
                ? origin.created_at
                : new Date(origin.created_at)
            }::timestamptz)`,
        ),
      )}) as o(id, variant_id, created_at)
      join inventory.stock_movement m
        on m.workspace_id = ${ctx.workspaceId}
       and m.variant_id = o.variant_id
       and m.created_at > o.created_at
       and m.id <> o.id
       and not (m.id in (${sql.join(ids)}))
       and m.xmin <> pg_current_xact_id()::xid
       and pg_xact_status(m.xmin::text::xid8) is distinct from 'in progress'
      limit 1`.execute(ctx.db);
    if (later.rows.length)
      return ctx.reject(inventoryRejections.laterMovementExists);

    const groups = new Map<
      string,
      { reason: StockReason; source: DocRef | null; rows: OriginMovement[] }
    >();
    for (const origin of origins) {
      const key = `${origin.reason}\u0000${origin.source_entity ?? ''}\u0000${
        origin.source_id ?? ''
      }`;
      let group = groups.get(key);
      if (!group) {
        group = {
          reason: origin.reason as StockReason,
          source:
            origin.source_entity && origin.source_id
              ? { entity: origin.source_entity, id: origin.source_id }
              : null,
          rows: [],
        };
        groups.set(key, group);
      }
      group.rows.push(origin);
    }
    const movements: StockMovementOutput[] = [];
    for (const group of groups.values()) {
      const reversedMovements = await applyMovements(ctx, {
        reason: group.reason,
        source: group.source,
        check: 'none',
        lines: group.rows.map((row) => ({
          variantId: row.variant_id,
          onHandDelta: -row.on_hand_delta,
          reservedDelta: -row.reserved_delta,
        })),
        reversesMovementIds: group.rows.map((row) => row.id),
      });
      movements.push(...reversedMovements.movements);
    }
    return { movements };
  },
});
