// Public contract of the orders module: names and schemas only (ADR-005 §6).
import { z } from 'zod';

export const ordersPermissions = {
  view: 'orders.view',
  edit: 'orders.edit',
} as const;

export const ordersCommandNames = {
  createOrder: 'orders.create_order',
  revertOrderCreation: 'orders.revert_order_creation',
} as const;

export const ordersQueryNames = {
  searchOrders: 'orders.search_orders',
  listLines: 'orders.list_lines',
} as const;

export const ordersEventNames = {
  orderCreated: 'orders.order_created',
} as const;

export const ordersRejections = {
  notFound: 'orders.not_found',
  lineInvalid: 'orders.line_invalid',
  stopped: 'orders.stopped',
  qty: 'orders.qty',
  price: 'orders.price',
} as const;

export const orderStatuses = [
  'new',
  'confirmed',
  'shipping',
  'completed',
  'bounced',
  'cancelled',
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const orderPaymentStatuses = [
  'unpaid',
  'partial',
  'paid',
  'refunded',
] as const;
export type OrderPaymentStatus = (typeof orderPaymentStatuses)[number];

export const orderBuyers = ['walk_in'] as const;
export type OrderBuyer = (typeof orderBuyers)[number];

export const orderChannels = [
  'counter',
  'facebook',
  'zalo',
  'shopee',
  'tiktok',
  'website',
  'phone',
  'other',
] as const;
export type OrderChannel = (typeof orderChannels)[number];

export const salesOrderAggregateType = 'sales_order';

export const DEFAULT_CODE_PREFIX = 'DH';
export const ordersConfigKeys = { codePrefix: 'codePrefix' } as const;

export const ORDERS_LINES_INPUT = 'lines';
export const ORDERS_LINES_MAX = 100;
export const ORDER_QUANTITY_MAX = 1_000_000;

// Each validation message is a copy key of this module so admin shows the
// same sentence (ADR-019 §4).
const lineQuantity = z
  .number({ error: 'orders.error.qty' })
  .int('orders.error.qty')
  .min(1, 'orders.error.qty')
  .max(ORDER_QUANTITY_MAX, 'orders.error.qty');

const linePrice = z
  .number({ error: 'orders.error.price' })
  .int('orders.error.price')
  .min(0, 'orders.error.price')
  .max(Number.MAX_SAFE_INTEGER, 'orders.error.price');

export const orderLineInput = z.strictObject({
  lineId: z.uuid().optional(),
  variantId: z.uuid(),
  quantity: lineQuantity,
  unitPrice: linePrice.optional(),
});
export type OrderLineInput = z.output<typeof orderLineInput>;

export const createOrderInput = z.strictObject({
  channel: z.enum(orderChannels).nullable().optional(),
  [ORDERS_LINES_INPUT]: z
    .array(orderLineInput)
    .min(1, 'orders.error.no_lines')
    .max(ORDERS_LINES_MAX),
});
export type CreateOrderInput = z.output<typeof createOrderInput>;

export const createOrderOutput = z.strictObject({
  orderId: z.uuid(),
  code: z.string(),
});
export type CreateOrderOutput = z.output<typeof createOrderOutput>;

export const revertOrderCreationInput = z.strictObject({
  orderId: z.uuid(),
});
export type RevertOrderCreationInput = z.output<
  typeof revertOrderCreationInput
>;

export const revertOrderCreationOutput = z.strictObject({
  orderId: z.uuid(),
});
export type RevertOrderCreationOutput = z.output<
  typeof revertOrderCreationOutput
>;

// Events carry identifiers only (ADR-026 §10).
export const orderCreatedPayload = z.strictObject({ orderId: z.uuid() });
