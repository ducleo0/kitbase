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
  reverseMovements: 'inventory.reverse_movements',
  syncVariant: 'inventory.sync_variant',
} as const;

export const inventoryQueryNames = {
  searchStock: 'inventory.search_stock',
  searchMovements: 'inventory.search_movements',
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
