// K01-S06-T02 (ADR-026 §3.3, §4, §6.1): create an order with its lines and
// undo that creation. No stock is touched in this story.
import { sql } from 'kysely';
import { defineCommand, type CommandContext } from '@kitbase/sdk';
import {
  createOrderInput,
  createOrderOutput,
  DEFAULT_CODE_PREFIX,
  orderCreatedPayload,
  ordersCommandNames,
  ordersConfigKeys,
  ordersEventNames,
  ordersPermissions,
  ordersRejections,
  revertOrderCreationInput,
  revertOrderCreationOutput,
  salesOrderAggregateType,
  type CreateOrderInput,
  type CreateOrderOutput,
  type RevertOrderCreationInput,
  type RevertOrderCreationOutput,
} from './contract.js';
import { computeOrder, type OrderVariant } from './compute.js';
import type { DB } from './database.js';

export type OrdersContext = CommandContext<DB>;

const codePrefixFrom = (config: Readonly<Record<string, unknown>>): string => {
  const value = config[ordersConfigKeys.codePrefix];
  return typeof value === 'string' && /^[A-Z]{1,5}$/.test(value)
    ? value
    : DEFAULT_CODE_PREFIX;
};

interface ResolvedVariants {
  items: OrderVariant[];
}

export const createOrder = defineCommand<
  CreateOrderInput,
  CreateOrderOutput,
  DB
>({
  name: ordersCommandNames.createOrder,
  permission: ordersPermissions.edit,
  input: createOrderInput,
  output: createOrderOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [ordersEventNames.orderCreated],
  audit: { output: ['orderId', 'code'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: ordersCommandNames.revertOrderCreation,
        input: { orderId: output.orderId },
      },
    ],
  },
  async handler(ctx: OrdersContext, input: CreateOrderInput) {
    // A new document never carries line ids; edit sends them (ADR-026 §6.1).
    for (const [index, line] of input.lines.entries())
      if (line.lineId !== undefined)
        ctx.reject('command.invalid_input', [`lines.${String(index)}.lineId`]);

    // One resolve read for the whole order (ADR-026 §2.6).
    const ids = [...new Set(input.lines.map((line) => line.variantId))];
    const resolved = (await ctx.query('catalog.resolve_variants', {
      ids,
    })) as ResolvedVariants;
    const variants = new Map(resolved.items.map((item) => [item.id, item]));
    const computed = computeOrder({ lines: input.lines }, variants);
    const issue = computed.issues[0];
    if (issue)
      return ctx.reject(issue.code, [issue.field], { field: issue.field });

    const config = await ctx.config();
    const code = await ctx.nextNumber('orders.sales_order', {
      prefix: codePrefixFrom(config),
    });
    const orderId = ctx.newId();
    const now = ctx.now();
    await ctx.db
      .insertInto('orders.sales_order')
      .values({
        workspace_id: ctx.workspaceId,
        id: orderId,
        code,
        status: 'new',
        payment: 'unpaid',
        buyer: 'walk_in',
        channel: input.channel ?? null,
        subtotal: computed.subtotal,
        total: computed.total,
        placed_at: now,
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    await ctx.db
      .insertInto('orders.order_line')
      .values(
        computed.lines.map((line, position) => {
          const entry = input.lines[position];
          if (!entry) throw new Error('Order line missing');
          return {
            workspace_id: ctx.workspaceId,
            id: ctx.newId(),
            order_id: orderId,
            variant_id: entry.variantId,
            item_name: line.itemName ?? '',
            sku: line.sku,
            quantity: entry.quantity,
            unit_price: line.unitPrice,
            amount: line.amount,
            position,
            created_at: now,
            updated_at: now,
          };
        }),
      )
      .execute();
    ctx.emit(
      ordersEventNames.orderCreated,
      orderCreatedPayload.parse({ orderId }),
      { type: salesOrderAggregateType, id: orderId },
    );
    return { orderId, code };
  },
});

// ADR-026 §3.3: undoing the creation removes the document; the issued number
// stays unused. Redo is not offered in this story.
export const revertOrderCreation = defineCommand<
  RevertOrderCreationInput,
  RevertOrderCreationOutput,
  DB
>({
  name: ordersCommandNames.revertOrderCreation,
  permission: ordersPermissions.edit,
  input: revertOrderCreationInput,
  output: revertOrderCreationOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [],
  audit: { input: ['orderId'], output: ['orderId'] },
  inverse: { kind: 'none', reason: 'orders.revert_order_creation' },
  async handler(ctx: OrdersContext, input: RevertOrderCreationInput) {
    const locked = await sql<{ id: string }>`
      select id from orders.sales_order
      where workspace_id = ${ctx.workspaceId} and id = ${input.orderId}
      for update`.execute(ctx.db);
    if (!locked.rows.length)
      return ctx.reject(ordersRejections.notFound, ['orderId']);
    await ctx.db
      .deleteFrom('orders.order_line')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('order_id', '=', input.orderId)
      .execute();
    await ctx.db
      .deleteFrom('orders.sales_order')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.orderId)
      .execute();
    return { orderId: input.orderId };
  },
});
