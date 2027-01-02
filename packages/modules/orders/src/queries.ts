// K01-S06-T02/T03 (ADR-026 §6.1, §6.2, §6.8 A, ADR-009): order list, line
// list, the quote shared with the commands and the item picker of an order.
import {
  defineCollectionQuery,
  defineQuery,
  type CommandContext,
  type NestedQuery,
} from '@kitbase/sdk';
import {
  catalogQueryNames,
  pickVariantsOutput as catalogPickVariantsOutput,
} from '@kitbase/mod-catalog/contract';
import {
  getStockOutput as inventoryGetStockOutput,
  inventoryQueryNames,
} from '@kitbase/mod-inventory/contract';
import { sql } from 'kysely';
import {
  ordersPermissions,
  ordersQueryNames,
  ordersRejections,
  pickVariantsInput,
  pickVariantsOutput,
  quoteOrderInput,
  quoteOrderOutput,
  type OrderDiscount,
  type PickVariantsInput,
  type PickVariantsOutput,
  type QuoteOrderInput,
  type QuoteOrderOutput,
} from './contract.js';
import { computeOrder, type StoredOrderLine } from './compute.js';
import type { DB } from './database.js';
import { money, resolveVariants } from './shared.js';

export const searchOrders = defineCollectionQuery({
  name: ordersQueryNames.searchOrders,
  entity: 'orders.sales_order',
  permission: ordersPermissions.view,
  fields: [
    'code',
    'buyer',
    'note',
    'status',
    'payment',
    'subtotal',
    'total',
    'placed_at',
  ],
  filters: ['code', 'status', 'payment'],
  sorts: ['placed_at', 'total', 'code'],
  defaultSort: { field: 'placed_at', dir: 'desc' },
  search: true,
});

export const listLines = defineCollectionQuery({
  name: ordersQueryNames.listLines,
  entity: 'orders.order_line',
  permission: ordersPermissions.view,
  fields: [
    'order_id',
    'variant_id',
    'item_name',
    'sku',
    'quantity',
    'unit_price',
    'amount',
    'position',
  ],
  filters: ['order_id'],
  sorts: ['position'],
  defaultSort: { field: 'position', dir: 'asc' },
});

type QueryContext = Pick<CommandContext<DB>, 'actor' | 'db' | 'workspaceId'> & {
  query: NestedQuery;
};

async function readStoredLines(
  db: QueryContext['db'],
  workspaceId: string,
  orderId: string,
): Promise<StoredOrderLine[]> {
  const rows = (
    await sql<{
      id: string;
      variant_id: string;
      item_name: string;
      sku: string | null;
      quantity: number;
      unit_price: string | number;
    }>`
      select id, variant_id, item_name, sku, quantity, unit_price
      from orders.order_line
      where workspace_id = ${workspaceId} and order_id = ${orderId}
      order by position, id`.execute(db)
  ).rows;
  return rows.map((row) => ({
    id: row.id,
    variant_id: row.variant_id,
    item_name: row.item_name,
    sku: row.sku,
    quantity: row.quantity,
    unit_price: money(row.unit_price),
  }));
}

/**
 * ADR-026 §6.2: read-only preview from the same `computeOrder` the commands
 * store. Nothing is written; errors are reported per field in `issues` so a
 * half-typed form still sees totals. No cost and no note in the output.
 */
export const quoteOrder = defineQuery<
  QuoteOrderInput,
  QuoteOrderOutput,
  QueryContext
>({
  name: ordersQueryNames.quoteOrder,
  permission: ordersPermissions.edit,
  input: quoteOrderInput,
  output: quoteOrderOutput,
  async handler(ctx, input) {
    let stored: StoredOrderLine[] = [];
    let storedDiscount: OrderDiscount | null = null;
    let storedDiscountValue = 0;
    let storedShippingFee = 0;
    if (input.orderId !== undefined) {
      const order = await ctx.db
        .selectFrom('orders.sales_order')
        .select(['id', 'discount', 'discount_value', 'shipping_fee'])
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', '=', input.orderId)
        .executeTakeFirst();
      if (!order)
        return {
          values: { subtotal: 0, discount_amount: 0, total: 0 },
          lines: [],
          issues: [{ code: ordersRejections.notFound, field: 'orderId' }],
        };
      stored = await readStoredLines(ctx.db, ctx.workspaceId, input.orderId);
      storedDiscount = order.discount as OrderDiscount | null;
      storedDiscountValue = money(order.discount_value);
      storedShippingFee = money(order.shipping_fee);
    }

    const draft = input.lines ?? [];
    const storedById = new Map(stored.map((line) => [line.id, line]));
    const ids: string[] = [];
    for (const line of draft) {
      if (line.variantId) ids.push(line.variantId);
      else if (line.lineId) {
        const old = storedById.get(line.lineId);
        if (old) ids.push(old.variant_id);
      }
    }
    const variants = await resolveVariants(
      (name, value) => ctx.query(name, value),
      ids,
    );
    const computed = computeOrder(
      {
        lines: draft,
        discount:
          input.discount === undefined ? storedDiscount : input.discount,
        discountValue:
          input.discountValue === undefined
            ? storedDiscountValue
            : (input.discountValue ?? 0),
        shippingFee:
          input.shippingFee === undefined
            ? storedShippingFee
            : (input.shippingFee ?? 0),
      },
      variants,
      stored,
    );
    return {
      values: {
        subtotal: computed.subtotal,
        discount_amount: computed.discountAmount,
        total: computed.total,
      },
      lines: computed.lines.map((line) => ({
        values: {
          item_name: line.itemName,
          sku: line.sku,
          amount: line.amount,
        },
        ...(line.defaultUnitPrice !== undefined
          ? { defaults: { unitPrice: line.defaultUnitPrice } }
          : {}),
      })),
      issues: computed.issues.map((issue) => ({
        code: issue.code,
        field: issue.field,
      })),
    };
  },
});

/**
 * ADR-026 §6.8 A: the order line picker. Selling variants come from catalog;
 * the available count and stock status come from one inventory read for the
 * tracked ids. A viewer who may not read stock (or an inactive inventory
 * module) gets null there instead of a broken picker. Never cost.
 */
export const pickVariants = defineQuery<
  PickVariantsInput,
  PickVariantsOutput,
  QueryContext
>({
  name: ordersQueryNames.pickVariants,
  permission: ordersPermissions.edit,
  input: pickVariantsInput,
  output: pickVariantsOutput,
  async handler(ctx, input) {
    const picked = catalogPickVariantsOutput.parse(
      await ctx.query(catalogQueryNames.pickVariants, {
        ...(input.q !== undefined ? { q: input.q } : {}),
        ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
      }),
    );
    const trackedIds = picked.items
      .filter((item) => item.trackStock)
      .map((item) => item.id);
    let stock: Map<
      string,
      { available: number; stockStatus: 'ok' | 'low' | 'out' }
    > | null = null;
    if (trackedIds.length) {
      try {
        const result = inventoryGetStockOutput.parse(
          await ctx.query(inventoryQueryNames.getStock, {
            variantIds: trackedIds,
          }),
        );
        stock = new Map(
          result.items.map((item) => [
            item.variantId,
            { available: item.available, stockStatus: item.stockStatus },
          ]),
        );
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message === 'workspace.forbidden' ||
            error.message === 'query.unavailable')
        )
          stock = null;
        else throw error;
      }
    }
    return {
      items: picked.items.map((item) => {
        let available: number | null = null;
        let stockStatus: 'ok' | 'low' | 'out' | null = null;
        if (item.trackStock && stock !== null) {
          const level = stock.get(item.id);
          available = level ? level.available : 0;
          stockStatus = level ? level.stockStatus : 'out';
        }
        return {
          id: item.id,
          title: item.displayName,
          values: {
            sku: item.sku,
            price: item.price,
            available,
            stock: stockStatus,
          },
        };
      }),
      nextCursor: picked.nextCursor,
    };
  },
});
