// K01-S06-T02 (ADR-026 §6.1, ADR-009): order list and its line list. The
// generated screens arrive in a later task; these collections exist now.
import { defineCollectionQuery } from '@kitbase/sdk';
import { ordersPermissions, ordersQueryNames } from './contract.js';

export const searchOrders = defineCollectionQuery({
  name: ordersQueryNames.searchOrders,
  entity: 'orders.sales_order',
  permission: ordersPermissions.view,
  fields: [
    'code',
    'buyer',
    'channel',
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
