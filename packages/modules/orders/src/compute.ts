// K01-S06-T02 (ADR-026 §6.2): the one order calculation shared by the create
// command now and the quote query later, so preview and saved order agree.
import {
  ORDER_QUANTITY_MAX,
  ORDERS_LINES_INPUT,
  ordersRejections,
  type OrderDiscount,
} from './contract.js';

export interface OrderVariant {
  id: string;
  status: 'active' | 'stopped';
  displayName: string;
  // Optional in the catalog contract; a missing price fails the price check.
  price?: number | undefined;
  sku: string | null;
}

export interface OrderLineDraft {
  lineId?: string | undefined;
  variantId?: string | undefined;
  quantity?: number | null | undefined;
  unitPrice?: number | null | undefined;
}

export interface OrderDraft {
  lines?: readonly OrderLineDraft[] | undefined;
  discount?: OrderDiscount | null | undefined;
  discountValue?: number | null | undefined;
  shippingFee?: number | null | undefined;
}

export interface OrderMoneyDraft {
  discount?: OrderDiscount | null | undefined;
  discountValue?: number | null | undefined;
  shippingFee?: number | null | undefined;
}

export interface StoredOrderLine {
  id: string;
  variant_id: string;
  item_name: string;
  sku: string | null;
  quantity: number;
  unit_price: number;
}

export interface ComputedOrderLine {
  amount: number;
  itemName: string | null;
  sku: string | null;
  unitPrice: number;
  defaultUnitPrice?: number;
}

export interface OrderIssue {
  code: string;
  field: string;
}

export interface OrderComputation {
  subtotal: number;
  discountAmount: number;
  total: number;
  lines: ComputedOrderLine[];
  issues: OrderIssue[];
}

export interface OrderAmounts {
  discountAmount: number;
  total: number;
  issues: OrderIssue[];
}

const fieldAt = (index: number, name: string) =>
  `${ORDERS_LINES_INPUT}.${String(index)}.${name}`;

const validQuantity = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 1 &&
  value <= ORDER_QUANTITY_MAX;

const validPrice = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * K01-S07: the one money calculation of an order header (ADR-026 §13.2, AC5,
 * AC6). Percent discounts are floored to the đồng using BigInt so a large
 * subtotal cannot overflow before dividing. Shared by create, update, restore
 * and quote.
 */
export function computeOrderAmounts(
  subtotal: number,
  draft: OrderMoneyDraft = {},
): OrderAmounts {
  const issues: OrderIssue[] = [];
  const shippingFee = draft.shippingFee ?? 0;
  const feeOk = Number.isSafeInteger(shippingFee) && shippingFee >= 0;
  if (!feeOk) issues.push({ code: ordersRejections.fee, field: 'shippingFee' });
  const discount = draft.discount ?? null;
  const value = draft.discountValue ?? 0;
  let discountAmount = 0;
  if (discount === 'percent') {
    if (!Number.isSafeInteger(value) || value < 0 || value > 100)
      issues.push({ code: ordersRejections.percent, field: 'discountValue' });
    else
      discountAmount = Number((BigInt(subtotal) * BigInt(value)) / BigInt(100));
  } else if (!Number.isSafeInteger(value) || value < 0 || value > subtotal)
    issues.push({
      code: ordersRejections.discountOver,
      field: 'discountValue',
    });
  else discountAmount = value;

  const total = subtotal - discountAmount + (feeOk ? shippingFee : 0);
  if (!Number.isSafeInteger(total))
    issues.push({ code: ordersRejections.price, field: 'total' });
  return { discountAmount, total, issues };
}

/**
 * Computes every line, subtotal, discount and total (ADR-026 §13.2).
 * `stored` are the order's current lines when editing; an empty list when
 * creating. Draft fields may be missing: an existing line then keeps its
 * variant, quantity, price and captured name/SKU.
 */
export function computeOrder(
  input: OrderDraft,
  variants: ReadonlyMap<string, OrderVariant>,
  stored: readonly StoredOrderLine[] = [],
): OrderComputation {
  const issues: OrderIssue[] = [];
  const storedById = new Map(stored.map((line) => [line.id, line]));
  const lines: ComputedOrderLine[] = [];
  let subtotal = 0;

  (input.lines ?? []).forEach((entry, index) => {
    const old = entry.lineId ? storedById.get(entry.lineId) : undefined;
    if (entry.lineId && !old) {
      issues.push({
        code: ordersRejections.lineInvalid,
        field: fieldAt(index, 'lineId'),
      });
      lines.push({ amount: 0, itemName: null, sku: null, unitPrice: 0 });
      return;
    }
    const variantId = entry.variantId ?? old?.variant_id;
    const variant = variantId ? variants.get(variantId) : undefined;
    if (!variantId || !variant) {
      issues.push({
        code: ordersRejections.lineInvalid,
        field: fieldAt(index, 'variantId'),
      });
      lines.push({ amount: 0, itemName: null, sku: null, unitPrice: 0 });
      return;
    }
    const sameVariant = old !== undefined && old.variant_id === variantId;
    const quantityInput = entry.quantity ?? old?.quantity;
    const quantityOk = validQuantity(quantityInput);
    const quantity = quantityOk ? quantityInput : 0;
    if (!quantityOk)
      issues.push({
        code: ordersRejections.qty,
        field: fieldAt(index, 'quantity'),
      });

    // An existing line of a stopped variant stays while its quantity does not
    // grow; a new line or a changed variant cannot pick a stopped variant.
    if (
      variant.status === 'stopped' &&
      !(sameVariant && quantityOk && quantity <= old.quantity)
    )
      issues.push({
        code: ordersRejections.stopped,
        field: fieldAt(index, 'variantId'),
      });

    const explicitPrice =
      entry.unitPrice === undefined || entry.unitPrice === null
        ? undefined
        : entry.unitPrice;
    const fallbackPrice = sameVariant ? old.unit_price : variant.price;
    const priceInput = explicitPrice ?? fallbackPrice;
    const priceOk = validPrice(priceInput);
    if (!priceOk)
      issues.push({
        code: ordersRejections.price,
        field: fieldAt(index, 'unitPrice'),
      });
    const unitPrice = priceOk ? priceInput : 0;

    const itemName = sameVariant ? old.item_name : variant.displayName;
    const sku = sameVariant ? old.sku : variant.sku;
    let amount = quantity * unitPrice;
    if (quantityOk && priceOk && !Number.isSafeInteger(amount)) {
      issues.push({
        code: ordersRejections.price,
        field: fieldAt(index, 'unitPrice'),
      });
      amount = 0;
    }
    subtotal += amount;
    lines.push({
      amount,
      itemName,
      sku,
      unitPrice,
      ...(explicitPrice === undefined && priceOk
        ? { defaultUnitPrice: unitPrice }
        : {}),
    });
  });

  if (!Number.isSafeInteger(subtotal))
    issues.push({ code: ordersRejections.price, field: 'total' });

  const amounts = computeOrderAmounts(subtotal, input);
  issues.push(...amounts.issues);
  return {
    subtotal,
    discountAmount: amounts.discountAmount,
    total: amounts.total,
    lines,
    issues,
  };
}
