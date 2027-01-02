// Public contract of the orders module: names and schemas only (ADR-005 §6).
import { z } from 'zod';
import { normalizePhone } from '@kitbase/sdk';

export const ordersPermissions = {
  view: 'orders.view',
  edit: 'orders.edit',
} as const;

export const ordersCommandNames = {
  createOrder: 'orders.create_order',
  updateOrder: 'orders.update_order',
  restoreOrder: 'orders.restore_order',
  revertOrderCreation: 'orders.revert_order_creation',
} as const;

export const ordersQueryNames = {
  searchOrders: 'orders.search_orders',
  listLines: 'orders.list_lines',
  quoteOrder: 'orders.quote_order',
  pickVariants: 'orders.pick_variants',
} as const;

export const ordersEventNames = {
  orderCreated: 'orders.order_created',
} as const;

export const ordersRejections = {
  notFound: 'orders.order_not_found',
  lineInvalid: 'orders.line_invalid',
  stopped: 'orders.stopped',
  qty: 'orders.qty',
  price: 'orders.price',
  statusLocked: 'orders.status_locked',
  discountOver: 'orders.discount_over',
  percent: 'orders.percent',
  fee: 'orders.fee',
  addressLong: 'orders.address_long',
  contactDenied: 'orders.contact_denied',
  contactNotFound: 'contacts.contact_not_found',
  nameRequired: 'contacts.name_required',
  invalidPhone: 'contacts.invalid_phone',
  // vi.md has no orders.error.assignee_unavailable; reuse the existing
  // active-member rejection of tasks whose copy is approved.
  assigneeUnavailable: 'tasks.assignee_unavailable',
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

export const orderDiscounts = ['amount', 'percent'] as const;
export type OrderDiscount = (typeof orderDiscounts)[number];

export const salesOrderAggregateType = 'sales_order';

export const DEFAULT_CODE_PREFIX = 'DH';
export const ordersConfigKeys = { codePrefix: 'codePrefix' } as const;

export const ORDERS_LINES_INPUT = 'lines';
export const ORDERS_LINES_MAX = 100;
export const ORDER_QUANTITY_MAX = 1_000_000;
export const ORDERS_NOTE_MAX = 2000;
export const ORDER_ADDRESS_MAX = 500;
export const ORDER_RECIPIENT_MAX = 200;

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

// A note is personal data: trimmed, at most 2000 characters, blank is null.
// The database does not check the length (module DDL allows no function calls
// in CHECK constraints), so zod is the one guard.
const orderNote = z
  .string()
  .trim()
  .max(ORDERS_NOTE_MAX)
  .transform((value) => (value === '' ? null : value))
  .nullable();
export type OrderNote = z.output<typeof orderNote>;

// Customer, recipient and money fields of the order header (K01-S07).
const graphemes = new Intl.Segmenter('vi', { granularity: 'grapheme' });
const characterCount = (value: string) =>
  Array.from(graphemes.segment(value)).length;

const recipientName = z
  .string()
  .transform((raw) => raw.trim())
  .refine(
    (value) => characterCount(value) <= ORDER_RECIPIENT_MAX,
    'orders.error.recipient_name_long',
  )
  .transform((value) => (value === '' ? null : value))
  .nullable();

const recipientPhone = z
  .string()
  .transform((raw, ctx) => {
    const phone = normalizePhone(raw);
    if (phone === undefined) {
      ctx.addIssue({ code: 'custom', message: 'orders.error.invalid_phone' });
      return z.NEVER;
    }
    return phone;
  })
  .nullable();

const address = z
  .string()
  .transform((raw) => raw.trim())
  .refine(
    (value) => characterCount(value) <= ORDER_ADDRESS_MAX,
    'orders.error.address_long',
  )
  .transform((value) => (value === '' ? null : value))
  .nullable();

const channel = z.enum(orderChannels).nullable();
const discount = z.enum(orderDiscounts).nullable();
const discountValue = z
  .number({ error: 'admin.invalid_money' })
  .int('admin.invalid_money')
  .min(0, 'admin.invalid_money')
  .max(Number.MAX_SAFE_INTEGER, 'admin.invalid_money')
  .nullable();
const shippingFee = z
  .number({ error: 'orders.error.fee' })
  .int('orders.error.fee')
  .min(0, 'orders.error.fee')
  .max(Number.MAX_SAFE_INTEGER, 'orders.error.fee')
  .nullable();

const orderHeaderFields = {
  contactId: z.uuid().nullable(),
  recipientName,
  recipientPhone,
  address,
  channel,
  discount,
  discountValue,
  shippingFee,
  assigneeMemberId: z.uuid().nullable(),
};

const orderHeaderPatch = {
  contactId: orderHeaderFields.contactId.optional(),
  recipientName: orderHeaderFields.recipientName.optional(),
  recipientPhone: orderHeaderFields.recipientPhone.optional(),
  address: orderHeaderFields.address.optional(),
  channel: orderHeaderFields.channel.optional(),
  discount: orderHeaderFields.discount.optional(),
  discountValue: orderHeaderFields.discountValue.optional(),
  shippingFee: orderHeaderFields.shippingFee.optional(),
  assigneeMemberId: orderHeaderFields.assigneeMemberId.optional(),
};

export const orderLineInput = z.strictObject({
  lineId: z.uuid().optional(),
  variantId: z.uuid(),
  quantity: lineQuantity,
  unitPrice: linePrice.optional(),
});
export type OrderLineInput = z.output<typeof orderLineInput>;

export const createOrderInput = z.strictObject({
  note: orderNote.optional(),
  contactId: orderHeaderFields.contactId.optional(),
  recipientName: orderHeaderFields.recipientName.optional(),
  recipientPhone: orderHeaderFields.recipientPhone.optional(),
  address: orderHeaderFields.address.optional(),
  channel: orderHeaderFields.channel.optional(),
  discount: orderHeaderFields.discount.optional(),
  discountValue: orderHeaderFields.discountValue.optional(),
  shippingFee: orderHeaderFields.shippingFee.optional(),
  assigneeMemberId: orderHeaderFields.assigneeMemberId.optional(),
  saveContact: z.boolean().optional(),
  [ORDERS_LINES_INPUT]: z
    .array(orderLineInput)
    .min(1, 'orders.error.no_lines')
    .max(ORDERS_LINES_MAX),
});
export type CreateOrderInput = z.output<typeof createOrderInput>;

export const createOrderOutput = z.strictObject({
  orderId: z.uuid(),
  code: z.string(),
  createdContactId: z.uuid().nullable(),
});
export type CreateOrderOutput = z.output<typeof createOrderOutput>;

export const updateOrderInput = z.strictObject({
  orderId: z.uuid(),
  note: orderNote.optional(),
  ...orderHeaderPatch,
  // ADR-026 §6.1: sending lines replaces the whole list; absent keeps them.
  [ORDERS_LINES_INPUT]: z
    .array(orderLineInput)
    .min(1, 'orders.error.no_lines')
    .max(ORDERS_LINES_MAX)
    .optional(),
});
export type UpdateOrderInput = z.output<typeof updateOrderInput>;

export const updateOrderOutput = z.strictObject({
  orderId: z.uuid(),
  snapshotId: z.uuid().nullable(),
});
export type UpdateOrderOutput = z.output<typeof updateOrderOutput>;

// Internal undo-only command (ADR-002 §8): the lines an edit added, removed
// or changed, rebuilt by the command bus from the edit's journal entries.
export const restoreOrderInsertLine = z.strictObject({
  id: z.uuid(),
  variantId: z.uuid(),
  itemName: z.string(),
  sku: z.string().nullable(),
  quantity: z.number().int(),
  unitPrice: z.number().int(),
  amount: z.number().int(),
  position: z.number().int(),
});
export const restoreOrderChangedLine = z.strictObject({
  id: z.uuid(),
  variantId: z.uuid().optional(),
  itemName: z.string().optional(),
  sku: z.string().nullable().optional(),
  quantity: z.number().int().optional(),
  unitPrice: z.number().int().optional(),
  amount: z.number().int().optional(),
  position: z.number().int().optional(),
});
export const restoreOrderInput = z.strictObject({
  orderId: z.uuid(),
  snapshotId: z.uuid().nullable(),
  deleteLineIds: z.array(z.uuid()),
  insertLines: z.array(restoreOrderInsertLine),
  restoreLines: z.array(restoreOrderChangedLine),
});
export type RestoreOrderInput = z.output<typeof restoreOrderInput>;

export const restoreOrderOutput = z.strictObject({
  orderId: z.uuid(),
});
export type RestoreOrderOutput = z.output<typeof restoreOrderOutput>;

export const revertOrderCreationInput = z.strictObject({
  orderId: z.uuid(),
  createdContactId: z.uuid().nullable().optional(),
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

// ADR-026 §6.2: the quote takes the same shape as the commands but loose;
// semantic errors come back in `issues`, not as a rejected request.
export const quoteOrderLineInput = z.strictObject({
  lineId: z.uuid().optional(),
  variantId: z.uuid().optional(),
  quantity: z
    .number({ error: 'orders.error.qty' })
    .int('orders.error.qty')
    .optional(),
  unitPrice: z
    .number({ error: 'orders.error.price' })
    .int('orders.error.price')
    .optional(),
});
export const quoteOrderInput = z.strictObject({
  orderId: z.uuid().optional(),
  note: orderNote.optional(),
  contactId: z.uuid().nullable().optional(),
  recipientName: z.string().nullable().optional(),
  recipientPhone: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  channel: z.enum(orderChannels).nullable().optional(),
  discount: z.enum(orderDiscounts).nullable().optional(),
  discountValue: z.number().int().nullable().optional(),
  shippingFee: z.number().int().nullable().optional(),
  assigneeMemberId: z.uuid().nullable().optional(),
  [ORDERS_LINES_INPUT]: z
    .array(quoteOrderLineInput)
    .max(ORDERS_LINES_MAX)
    .optional(),
});
export type QuoteOrderInput = z.output<typeof quoteOrderInput>;

// ADR-026 §6.8 B: header defaults of a create form. Personal data stays
// marked `pii` so the LLM gate masks it unless a tool asks for it.
export const quoteOrderDefaults = z.strictObject({
  recipientName: z.string().optional().meta({ pii: true }),
  recipientPhone: z.string().optional().meta({ pii: true }),
  address: z.string().optional().meta({ pii: true }),
  channel: z.enum(orderChannels).optional(),
});
export type QuoteOrderDefaults = z.output<typeof quoteOrderDefaults>;

export const quoteOrderOutput = z.strictObject({
  values: z.strictObject({
    subtotal: z.number().int(),
    discount_amount: z.number().int(),
    total: z.number().int(),
  }),
  defaults: quoteOrderDefaults.optional(),
  lines: z.array(
    z.strictObject({
      values: z.strictObject({
        item_name: z.string().nullable(),
        sku: z.string().nullable(),
        amount: z.number().int(),
      }),
      defaults: z.strictObject({ unitPrice: z.number().int() }).optional(),
    }),
  ),
  issues: z.array(z.object({ code: z.string(), field: z.string() })),
});
export type QuoteOrderOutput = z.output<typeof quoteOrderOutput>;

// ADR-026 §6.8 A: the item picker of an order.
export const pickVariantsInput = z.strictObject({
  q: z.string().max(100).optional(),
  cursor: z.string().max(500).nullable().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
export type PickVariantsInput = z.output<typeof pickVariantsInput>;

export const pickVariantsOutput = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      title: z.string(),
      values: z.strictObject({
        sku: z.string().nullable(),
        price: z.number().int(),
        available: z.number().int().nullable(),
        stock: z.enum(['ok', 'low', 'out']).nullable(),
      }),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type PickVariantsOutput = z.output<typeof pickVariantsOutput>;

// Events carry identifiers only (ADR-026 §10).
export const orderCreatedPayload = z.strictObject({ orderId: z.uuid() });
