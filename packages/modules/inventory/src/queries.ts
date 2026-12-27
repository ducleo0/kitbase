// K01-S04-T05: stock list, ledger and the agent read tool. The list queries
// are collections wrapped with a fixed condition: rows whose stock tracking is
// off never show on the stock screen (ADR-026 §2.5, §7, AC3, AC4, AC5, AC10).
import {
  defineQuery,
  type CollectionContext,
  type CollectionDefinition,
  type CollectionListInput,
} from '@kitbase/sdk';
import { z } from 'zod';
import {
  getStockInput,
  getStockOutput,
  inventoryPermissions,
  inventoryQueryNames,
  stockReasons,
  type GetStockInput,
  type GetStockOutput,
} from './contract.js';

const stockStatus = z.enum(['ok', 'low', 'out']);

// ADR-009 §3: filters of the columns declared in the collection definition.
const enumFilter = z.strictObject({
  eq: stockStatus.optional(),
  in: z.array(stockStatus).min(1).max(50).optional(),
});
const intFilter = z.strictObject({
  eq: z.number().int().optional(),
  gt: z.number().int().optional(),
  gte: z.number().int().optional(),
  lt: z.number().int().optional(),
  lte: z.number().int().optional(),
  isNull: z.boolean().optional(),
});
const refFilter = z.strictObject({
  eq: z.uuid().optional(),
  in: z.array(z.uuid()).min(1).max(50).optional(),
  isNull: z.boolean().optional(),
});
const includeOutput = z.strictObject({
  total: z.literal(true).optional(),
  ext: z.literal(true).optional(),
  refs: z.literal(true).optional(),
});
const refTarget = z.strictObject({
  id: z.uuid(),
  entity: z.string().optional(),
  title: z.string().nullable().meta({ pii: true }),
  hidden: z.boolean(),
  inactive: z.boolean().optional(),
});
const refsOutput = z
  .record(z.string(), refTarget)
  .meta({ pii: true })
  .optional();
const totalOutput = z.strictObject({
  value: z.number().int().min(0),
  capped: z.boolean(),
});
const countsOutput = z.array(
  z.strictObject({
    value: z.string().nullable(),
    count: z.number().int().min(0),
    capped: z.boolean(),
  }),
);

// The stock screen shows tracked variants that have at least one movement
// (a stock_level row exists only after the first movement). Requiring
// `track_stock = true` here keeps variants that were switched off hidden
// while their numbers stay intact (AC3, AC11).
const stockFields = [
  'display_name',
  'sku',
  'barcode',
  'on_hand',
  'reserved',
  'available',
  'low_threshold',
  'stock_status',
  'updated_at',
] as const;

export const stockCollection: CollectionDefinition = {
  name: inventoryQueryNames.searchStock,
  entity: 'inventory.stock_level',
  permission: inventoryPermissions.view,
  fields: [...stockFields],
  filters: ['stock_status', 'available'],
  sorts: ['display_name', 'available', 'updated_at'],
  defaultSort: { field: 'display_name', dir: 'asc' },
  search: true,
  namedFilters: {
    low: {
      labelKey: 'inventory.view.low',
      filter: { stock_status: { eq: 'low' } },
      markRows: true,
    },
    out: {
      labelKey: 'inventory.view.out',
      filter: { stock_status: { eq: 'out' } },
      markRows: true,
    },
  },
};

const stockQueryInput = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100).optional(),
  filter: z
    .strictObject({
      stock_status: enumFilter.optional(),
      available: intFilter.optional(),
    })
    .optional(),
  namedFilter: z.enum(['low', 'out']).optional(),
  q: z.string().min(2).max(100).optional(),
  sort: z
    .strictObject({
      field: z.enum(['display_name', 'available', 'updated_at']),
      dir: z.enum(['asc', 'desc']),
    })
    .optional(),
  select: z
    .array(z.enum(['id', ...stockFields]))
    .max(100)
    .optional(),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().optional(),
  include: includeOutput
    .extend({ matches: z.literal(true).optional() })
    .optional(),
});
type StockListInput = z.infer<typeof stockQueryInput>;

const stockItemOutput = z.strictObject({
  id: z.uuid(),
  display_name: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
  barcode: z.string().nullable().optional(),
  on_hand: z.number().int().nullable().optional(),
  reserved: z.number().int().nullable().optional(),
  available: z.number().int().nullable().optional(),
  low_threshold: z.number().int().nullable().optional(),
  stock_status: stockStatus.nullable().optional(),
  updated_at: z.string().nullable().optional(),
  refs: refsOutput,
  matches: z.array(z.enum(['low', 'out'])).optional(),
});
const stockQueryOutput = z.strictObject({
  items: z.array(stockItemOutput),
  nextCursor: z.string().nullable(),
  total: totalOutput.optional(),
  counts: countsOutput.optional(),
});

/**
 * Stock list (AC4, AC11): the fixed `track_stock = true` condition cannot be
 * declared in a collection, so the handler adds it to every read. Named
 * filters "Sắp hết" and "Hết hàng" compare the stored `stock_status` column
 * (`available <= threshold` and `available <= 0`).
 */
export const searchStock = defineQuery<
  StockListInput,
  z.output<typeof stockQueryOutput>,
  CollectionContext
>({
  name: inventoryQueryNames.searchStock,
  permission: inventoryPermissions.view,
  input: stockQueryInput,
  output: stockQueryOutput,
  collection: stockCollection,
  async handler(ctx, input) {
    const listInput = {
      ...input,
      limit: input.limit ?? 25,
      filter: {
        ...(input.filter ?? {}),
        track_stock: { eq: true },
      },
    } as unknown as CollectionListInput;
    const result = await ctx.collection(stockCollection, listInput);
    return result as unknown as z.output<typeof stockQueryOutput>;
  },
});

// Ledger rows (AC5): newest first, filtered by variant_id (or stock_level_id
// for the related block). The collection declares no `sorts` because the
// deployed index is (workspace_id, stock_level_id, created_at DESC, id DESC);
// the handler orders by created_at DESC, id DESC, the ADR-009 keyset order.
const movementFields = [
  'stock_level_id',
  'variant_id',
  'reason',
  'on_hand_delta',
  'reserved_delta',
  'on_hand_after',
  'reserved_after',
  'source_entity',
  'source_id',
  'actor_member_id',
  'created_at',
] as const;

export const movementCollection: CollectionDefinition = {
  name: inventoryQueryNames.listMovements,
  entity: 'inventory.stock_movement',
  permission: inventoryPermissions.view,
  fields: [...movementFields],
  filters: ['stock_level_id', 'variant_id'],
};

const movementQueryInput = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100).optional(),
  filter: z
    .strictObject({
      stock_level_id: refFilter.optional(),
      variant_id: refFilter.optional(),
    })
    .optional(),
  select: z
    .array(z.enum(['id', ...movementFields]))
    .max(100)
    .optional(),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().optional(),
  include: includeOutput.optional(),
});
type MovementListInput = z.infer<typeof movementQueryInput>;

const movementItemOutput = z.strictObject({
  id: z.uuid(),
  stock_level_id: z.uuid().nullable().optional(),
  variant_id: z.uuid().nullable().optional(),
  reason: z.enum(stockReasons).nullable().optional(),
  on_hand_delta: z.number().int().nullable().optional(),
  reserved_delta: z.number().int().nullable().optional(),
  on_hand_after: z.number().int().nullable().optional(),
  reserved_after: z.number().int().nullable().optional(),
  source_entity: z.string().nullable().optional(),
  source_id: z.uuid().nullable().optional(),
  actor_member_id: z.uuid().nullable().optional(),
  created_at: z.string().nullable().optional(),
  refs: refsOutput,
});
const movementQueryOutput = z.strictObject({
  items: z.array(movementItemOutput),
  nextCursor: z.string().nullable(),
  total: totalOutput.optional(),
  counts: countsOutput.optional(),
});

export const listMovements = defineQuery<
  MovementListInput,
  z.output<typeof movementQueryOutput>,
  CollectionContext
>({
  name: inventoryQueryNames.listMovements,
  permission: inventoryPermissions.view,
  input: movementQueryInput,
  output: movementQueryOutput,
  collection: movementCollection,
  async handler(ctx, input) {
    const listInput = {
      ...input,
      limit: input.limit ?? 25,
      sort: { field: 'created_at', dir: 'desc' },
    } as unknown as CollectionListInput;
    const result = await ctx.collection(movementCollection, listInput);
    return result as unknown as z.output<typeof movementQueryOutput>;
  },
});

/**
 * Agent read tool (AC4, AC5, AC10): the three numbers and stock status by
 * variant ids or a search term. No cost, no personal data. Reads come from
 * the same collection as the stock list, so untracked variants are excluded
 * and variants with no movement are absent (their available count is 0).
 */
export const getStock = defineQuery<
  GetStockInput,
  GetStockOutput,
  CollectionContext
>({
  name: inventoryQueryNames.getStock,
  permission: inventoryPermissions.view,
  input: getStockInput,
  output: getStockOutput,
  async handler(ctx, input) {
    const select = [
      'display_name',
      'sku',
      'barcode',
      'on_hand',
      'reserved',
      'available',
      'stock_status',
    ];
    const request = {
      ...(input.variantIds
        ? { ids: input.variantIds, limit: 100 }
        : { q: input.q, limit: 25 }),
      filter: { track_stock: { eq: true } },
      select,
      sort: { field: 'display_name', dir: 'asc' },
    } as unknown as CollectionListInput;
    const result = await ctx.collection(stockCollection, request);
    return {
      items: result.items.map((item) => ({
        variantId: item.id as string,
        displayName: item.display_name as string,
        sku: typeof item.sku === 'string' ? item.sku : null,
        barcode: typeof item.barcode === 'string' ? item.barcode : null,
        onHand: item.on_hand as number,
        reserved: item.reserved as number,
        available: item.available as number,
        stockStatus: item.stock_status as 'ok' | 'low' | 'out',
      })),
    };
  },
});
