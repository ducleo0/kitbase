// Public contract of the inventory module: names and schemas only (ADR-005 §6).
import { docRefSchema } from '@kitbase/sdk';
import { z } from 'zod';

export const inventoryPermissions = {
  view: 'inventory.view',
  adjust: 'inventory.adjust',
} as const;

export const inventoryCommandNames = {
  moveStock: 'inventory.move_stock',
  setOpeningStock: 'inventory.set_opening_stock',
  countStock: 'inventory.count_stock',
  adjustStock: 'inventory.adjust_stock',
  reverseMovements: 'inventory.reverse_movements',
  syncVariant: 'inventory.sync_variant',
} as const;

export const inventoryQueryNames = {
  searchStock: 'inventory.search_stock',
  listMovements: 'inventory.list_movements',
  getStock: 'inventory.get_stock',
} as const;

export const inventoryEventNames = {
  stockChanged: 'inventory.stock_changed',
} as const;

export const inventoryRejections = {
  insufficientStock: 'inventory.insufficient_stock',
  openingExists: 'inventory.opening_exists',
  untracked: 'inventory.untracked',
  laterMovementExists: 'inventory.later_movement_exists',
  variantNotFound: 'inventory.variant_not_found',
  noDiff: 'inventory.adjust.no_diff',
  errorDelta: 'inventory.adjust.error_delta',
} as const;

export const stockReasons = [
  'opening',
  'receipt',
  'receipt_cancel',
  'reserve',
  'release',
  'ship',
  'counter',
  'bounced',
  'customer_return',
  'stocktake',
  'damaged',
  'lost',
  'internal',
  'other',
] as const;
export type StockReason = (typeof stockReasons)[number];

export const stockLevelAggregateType = 'stock_level';

export const DEFAULT_LOW_THRESHOLD = 3;
export const inventoryConfigKeys = { lowThreshold: 'lowThreshold' } as const;

// ADR-026 §2.1, §10: ids, quantities and amounts only; no names, notes or PII.
export const stockChangedPayload = z.strictObject({
  variantId: z.uuid(),
  onHandDelta: z.number().int(),
  reservedDelta: z.number().int(),
  onHand: z.number().int(),
  reserved: z.number().int(),
  reason: z.enum(stockReasons),
  source: docRefSchema.nullable(),
});

export const movementLineInput = z.strictObject({
  variantId: z.uuid(),
  onHandDelta: z.number().int(),
  reservedDelta: z.number().int(),
});
export type MovementLineInput = z.output<typeof movementLineInput>;

export const moveStockInput = z.strictObject({
  reason: z.enum(stockReasons),
  source: docRefSchema.nullable(),
  check: z.enum(['available', 'none']),
  lines: z.array(movementLineInput).min(1).max(100),
});
export type MoveStockInput = z.output<typeof moveStockInput>;

export const stockMovementOutput = z.strictObject({
  variantId: z.uuid(),
  movementId: z.uuid(),
  onHand: z.number().int(),
  reserved: z.number().int(),
  available: z.number().int(),
});
export type StockMovementOutput = z.output<typeof stockMovementOutput>;

export const moveStockOutput = z.strictObject({
  movements: z.array(stockMovementOutput),
  skipped: z.array(z.uuid()),
  negative: z.array(z.uuid()),
});
export type MoveStockOutput = z.output<typeof moveStockOutput>;

export const setOpeningStockInput = z.strictObject({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(1_000_000),
});
export type SetOpeningStockInput = z.output<typeof setOpeningStockInput>;

export const setOpeningStockOutput = stockMovementOutput;
export type SetOpeningStockOutput = z.output<typeof setOpeningStockOutput>;

// ADR-026 §2.2: count and add/subtract stock are public, undoable commands.
export const countStockInput = z.strictObject({
  variantId: z.uuid(),
  counted: z.number().int().min(0).max(1_000_000),
  reason: z.enum(['stocktake', 'lost', 'damaged', 'internal', 'other']),
  note: z.string().max(500).optional(),
});
export type CountStockInput = z.output<typeof countStockInput>;

export const adjustStockInput = z.strictObject({
  variantId: z.uuid(),
  delta: z.number().int().min(-1_000_000).max(1_000_000),
  reason: z.enum(['lost', 'damaged', 'internal', 'other']),
  note: z.string().max(500).optional(),
});
export type AdjustStockInput = z.output<typeof adjustStockInput>;

export const stockAdjustOutput = stockMovementOutput.extend({
  change: z.number().int(),
  negative: z.boolean(),
});
export type StockAdjustOutput = z.output<typeof stockAdjustOutput>;
export const countStockOutput = stockAdjustOutput;
export type CountStockOutput = StockAdjustOutput;
export const adjustStockOutput = stockAdjustOutput;
export type AdjustStockOutput = StockAdjustOutput;

// ADR-026 §2.5: system copy sync; only identifiers, no display data on the wire.
export const syncVariantInput = z.strictObject({
  variantIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'inventory.sync_variant.duplicate_ids',
    }),
});
export type SyncVariantInput = z.output<typeof syncVariantInput>;

export const syncVariantOutput = z.strictObject({
  updated: z.number().int().min(0),
});
export type SyncVariantOutput = z.output<typeof syncVariantOutput>;

export const reverseMovementsInput = z.strictObject({
  movementIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'inventory.movement_ids_duplicate',
    }),
});
export type ReverseMovementsInput = z.output<typeof reverseMovementsInput>;

export const reverseMovementsOutput = z.strictObject({
  movements: z.array(stockMovementOutput),
});
export type ReverseMovementsOutput = z.output<typeof reverseMovementsOutput>;

// ADR-026 §2.5: agent read tool; three numbers and status, no cost or PII.
export const getStockInput = z
  .strictObject({
    variantIds: z.array(z.uuid()).min(1).max(100).optional(),
    q: z.string().min(2).max(100).optional(),
  })
  .refine((value) => value.variantIds !== undefined || value.q !== undefined, {
    message: 'inventory.get_stock.filter_required',
  });
export type GetStockInput = z.output<typeof getStockInput>;

export const getStockItem = z.strictObject({
  variantId: z.uuid(),
  displayName: z.string(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  onHand: z.number().int(),
  reserved: z.number().int(),
  available: z.number().int(),
  stockStatus: z.enum(['ok', 'low', 'out']),
});
export type GetStockItem = z.output<typeof getStockItem>;

export const getStockOutput = z.strictObject({
  items: z.array(getStockItem),
});
export type GetStockOutput = z.output<typeof getStockOutput>;
