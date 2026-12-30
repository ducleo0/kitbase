import { defineModule } from '@kitbase/sdk';
import type { z } from 'zod';
import {
  DEFAULT_CODE_PREFIX,
  orderBuyers,
  orderCreatedPayload,
  orderPaymentStatuses,
  ordersCommandNames,
  ordersEventNames,
  ordersPermissions,
  ordersQueryNames,
  orderStatuses,
  salesOrderAggregateType,
} from './contract.js';
import {
  createOrder,
  restoreOrder,
  revertOrderCreation,
  updateOrder,
} from './commands.js';
import {
  listLines,
  pickVariants,
  quoteOrder,
  searchOrders,
} from './queries.js';

const timestamps = {
  created_at: { kind: 'datetime', readOnly: true },
  updated_at: {
    kind: 'datetime',
    labelKey: 'admin.updated_at',
    readOnly: true,
  },
} as const;

const stamps = {
  revision: { kind: 'int', readOnly: true },
  ...timestamps,
} as const;

const aggregateEvents = (
  aggregateType: string,
  entries: readonly (readonly [string, z.ZodType])[],
) =>
  entries.map(([type, payload]) => ({
    type,
    version: 1,
    aggregateType,
    payload,
  }));

/** K01-S06: order create/edit/undo, quote and item picker queries. */
export const ordersCommands = [
  createOrder,
  updateOrder,
  revertOrderCreation,
  restoreOrder,
];

export const ordersManifest = defineModule({
  id: 'orders',
  version: '1.0.0',
  labelKey: 'orders.module.label',
  dependsOn: { catalog: '^1.3.0', inventory: '^1.0.0' },
  configDefaults: { codePrefix: DEFAULT_CODE_PREFIX },
  permissions: [
    { key: ordersPermissions.view, labelKey: 'permissions.orders.view' },
    { key: ordersPermissions.edit, labelKey: 'permissions.orders.edit' },
  ],
  tables: {
    sales_order: {
      labelKey: 'orders.module.label',
      titleField: 'code',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        code: {
          kind: 'text',
          labelKey: 'orders.field.code',
          autoNumber: true,
          searchable: true,
        },
        status: {
          kind: 'enum',
          labelKey: 'orders.field.status',
          enumValues: [...orderStatuses],
          readOnly: true,
        },
        payment: {
          kind: 'enum',
          labelKey: 'orders.field.payment',
          enumValues: [...orderPaymentStatuses],
          derived: true,
        },
        buyer: {
          kind: 'enum',
          labelKey: 'orders.field.customer',
          enumValues: [...orderBuyers],
          derived: true,
        },
        note: {
          kind: 'longtext',
          labelKey: 'orders.field.note',
          pii: true,
        },
        subtotal: {
          kind: 'money',
          labelKey: 'orders.field.subtotal',
          derived: true,
        },
        total: {
          kind: 'money',
          labelKey: 'orders.field.total',
          derived: true,
        },
        placed_at: {
          kind: 'datetime',
          labelKey: 'orders.field.placed_at',
          readOnly: true,
        },
        ...stamps,
      },
    },
    order_snapshot: {
      labelKey: 'orders.module.label',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        order_id: { kind: 'id', readOnly: true },
        note: {
          kind: 'longtext',
          labelKey: 'orders.field.note',
          pii: true,
          readOnly: true,
        },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
    order_line: {
      labelKey: 'orders.block.lines',
      titleField: 'item_name',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        order_id: { kind: 'ref', ref: 'orders.sales_order' },
        variant_id: {
          kind: 'ref',
          ref: 'catalog.variant',
          labelKey: 'catalog.variant',
        },
        item_name: {
          kind: 'text',
          labelKey: 'catalog.variant',
          readOnly: true,
        },
        sku: {
          kind: 'text',
          labelKey: 'catalog.field.sku',
          readOnly: true,
        },
        quantity: { kind: 'int', labelKey: 'orders.line.qty' },
        unit_price: { kind: 'money', labelKey: 'orders.line.price' },
        amount: {
          kind: 'money',
          labelKey: 'orders.line.amount',
          derived: true,
        },
        position: { kind: 'int', readOnly: true },
        ...timestamps,
      },
    },
  },
  commands: [...ordersCommands],
  queries: [searchOrders, listLines, quoteOrder, pickVariants],
  events: aggregateEvents(salesOrderAggregateType, [
    [ordersEventNames.orderCreated, orderCreatedPayload],
  ]),
  migrations: '../migrations',
  agent: {
    tools: [
      { use: ordersCommandNames.createOrder },
      { use: ordersCommandNames.updateOrder },
      { use: ordersQueryNames.quoteOrder },
      { use: ordersQueryNames.searchOrders },
    ],
  },
  admin: {
    icon: 'receipt',
    // Generated screens come in the next story (K01-S06-T04).
    views: [],
    referenceQueries: {
      'orders.sales_order': ordersQueryNames.searchOrders,
    },
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const ordersMigrations = new URL('../migrations/', import.meta.url);
export const ordersEvents = ordersManifest.events;
