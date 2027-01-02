import { defineModule } from '@kitbase/sdk';
import type { z } from 'zod';
import {
  DEFAULT_CODE_PREFIX,
  orderBuyers,
  orderChannels,
  orderCreatedPayload,
  orderDiscounts,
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

// K01-S06-T04: shared lines block of the create and edit forms; the picker
// reads the module's own pick query under the form permission (§6.8 A).
const ordersLines = {
  input: 'lines',
  entity: 'orders.order_line',
  parentColumn: 'order_id',
  query: ordersQueryNames.listLines,
  lineIdInput: 'lineId',
  fields: ['variantId', 'quantity', 'unitPrice'],
  bindings: {
    variantId: 'variant_id',
    quantity: 'quantity',
    unitPrice: 'unit_price',
  },
  min: 1,
  max: 100,
  picker: {
    input: 'variantId',
    quantityInput: 'quantity',
    query: ordersQueryNames.pickVariants,
    columns: [
      { field: 'sku', kind: 'code' },
      { field: 'price', kind: 'money' },
      {
        field: 'available',
        kind: 'int',
        labelKey: 'inventory.available_short',
      },
    ],
    status: {
      field: 'stock',
      values: {
        low: { key: 'inventory.low', tone: 'warning' },
        out: { key: 'inventory.out', tone: 'danger' },
      },
    },
    keys: {
      title: 'orders.pick_items',
      hint: 'orders.pick_none',
      picked: 'orders.picked',
      submit: 'orders.pick_submit',
      empty: 'catalog.empty',
      emptyBody: 'catalog.empty_body',
    },
  },
};

/** K01-S06: order create/edit/undo, quote and item picker queries. */
export const ordersCommands = [
  createOrder,
  updateOrder,
  revertOrderCreation,
  restoreOrder,
];

export const ordersManifest = defineModule({
  id: 'orders',
  version: '2.0.0',
  labelKey: 'orders.module.label',
  dependsOn: {
    catalog: '^1.3.0',
    contacts: '^1.10.0',
    inventory: '^1.0.0',
  },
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
        contact_id: {
          kind: 'ref',
          labelKey: 'orders.field.customer',
          ref: 'contacts.contact',
        },
        channel: {
          kind: 'enum',
          labelKey: 'orders.field.channel',
          enumValues: [...orderChannels],
        },
        recipient_name: {
          kind: 'text',
          labelKey: 'orders.field.recipient',
          pii: true,
        },
        recipient_phone: {
          kind: 'phone',
          labelKey: 'orders.field.recipient_phone',
          pii: true,
        },
        address: {
          kind: 'longtext',
          labelKey: 'orders.field.address',
          pii: true,
        },
        save_contact: {
          kind: 'bool',
          labelKey: 'orders.create_contact',
        },
        discount: {
          kind: 'enum',
          labelKey: 'orders.discount_unit',
          enumValues: [...orderDiscounts],
        },
        discount_value: {
          kind: 'int',
          labelKey: 'orders.field.discount',
        },
        discount_amount: {
          kind: 'money',
          labelKey: 'orders.field.discount',
          derived: true,
        },
        shipping_fee: {
          kind: 'money',
          labelKey: 'orders.field.shipping_fee',
        },
        assignee_member_id: {
          kind: 'member',
          labelKey: 'orders.field.assignee',
        },
        created_by_member_id: {
          kind: 'member',
          readOnly: true,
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
        header: { kind: 'bool', readOnly: true },
        contact_id: { kind: 'id', readOnly: true },
        channel: {
          kind: 'enum',
          labelKey: 'orders.field.channel',
          enumValues: [...orderChannels],
          readOnly: true,
        },
        recipient_name: {
          kind: 'text',
          labelKey: 'orders.field.recipient',
          pii: true,
          readOnly: true,
        },
        recipient_phone: {
          kind: 'text',
          labelKey: 'orders.field.recipient_phone',
          pii: true,
          readOnly: true,
        },
        address: {
          kind: 'longtext',
          labelKey: 'orders.field.address',
          pii: true,
          readOnly: true,
        },
        discount: {
          kind: 'enum',
          labelKey: 'orders.field.discount',
          enumValues: [...orderDiscounts],
          readOnly: true,
        },
        discount_value: {
          kind: 'money',
          labelKey: 'orders.field.discount',
          readOnly: true,
        },
        discount_amount: {
          kind: 'money',
          labelKey: 'orders.field.discount',
          readOnly: true,
        },
        shipping_fee: {
          kind: 'money',
          labelKey: 'orders.field.shipping_fee',
          readOnly: true,
        },
        assignee_member_id: {
          kind: 'member',
          labelKey: 'orders.field.assignee',
          readOnly: true,
        },
        buyer: {
          kind: 'enum',
          labelKey: 'orders.field.customer',
          enumValues: [...orderBuyers],
          readOnly: true,
        },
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
      {
        use: ordersCommandNames.createOrder,
        needsPii: ['recipient_name', 'recipient_phone', 'address'],
      },
      {
        use: ordersCommandNames.updateOrder,
        needsPii: ['recipient_name', 'recipient_phone', 'address'],
      },
      {
        use: ordersQueryNames.quoteOrder,
        needsPii: ['recipient_name', 'recipient_phone', 'address'],
      },
      { use: ordersQueryNames.searchOrders },
    ],
  },
  admin: {
    icon: 'receipt',
    // ADR-019, ADR-026 §6: generated screens — the order list and detail,
    // the line list and detail, and the create/edit forms with the item picker
    // and quote. K01-S07 adds customer, recipient, channel, discount and fee.
    views: [
      {
        entity: 'orders.sales_order',
        kind: 'list',
        permission: ordersPermissions.view,
        query: ordersQueryNames.searchOrders,
        columns: [
          'code',
          'recipient_name',
          'buyer',
          'total',
          'status',
          'payment',
          'channel',
          'placed_at',
        ],
        filters: ['status', 'payment', 'code', 'channel'],
        defaultSort: { placed_at: 'desc' },
      },
      {
        entity: 'orders.sales_order',
        kind: 'detail',
        permission: ordersPermissions.view,
        query: ordersQueryNames.searchOrders,
        columns: [
          'code',
          'status',
          'payment',
          'channel',
          'contact_id',
          'recipient_name',
          'recipient_phone',
          'address',
          'subtotal',
          'discount_amount',
          'shipping_fee',
          'total',
          'assignee_member_id',
          'placed_at',
          'note',
        ],
        related: ['order_line'],
      },
      {
        entity: 'orders.order_line',
        kind: 'list',
        permission: ordersPermissions.view,
        query: ordersQueryNames.listLines,
        columns: ['item_name', 'sku', 'quantity', 'unit_price', 'amount'],
        filters: ['order_id'],
      },
      {
        entity: 'orders.order_line',
        kind: 'detail',
        permission: ordersPermissions.view,
        query: ordersQueryNames.listLines,
        columns: ['item_name', 'sku', 'quantity', 'unit_price', 'amount'],
      },
      {
        entity: 'orders.sales_order',
        kind: 'form',
        permission: ordersPermissions.edit,
        command: ordersCommandNames.createOrder,
        fields: [
          'channel',
          'contactId',
          'recipientName',
          'recipientPhone',
          'saveContact',
          'address',
          'discount',
          'discountValue',
          'shippingFee',
          'assigneeMemberId',
          'note',
        ],
        form: {
          mode: 'create',
          bindings: {
            channel: 'channel',
            contactId: 'contact_id',
            recipientName: 'recipient_name',
            recipientPhone: 'recipient_phone',
            saveContact: 'save_contact',
            address: 'address',
            discount: 'discount',
            discountValue: 'discount_value',
            shippingFee: 'shipping_fee',
            assigneeMemberId: 'assignee_member_id',
            note: 'note',
          },
          hints: {
            address: 'orders.address_hint',
            saveContact: 'orders.create_contact_hint',
          },
          idOutput: 'orderId',
          labelKey: 'orders.create',
          doneKey: 'orders.done.created',
          quote: ordersQueryNames.quoteOrder,
          lines: ordersLines,
        },
      },
      {
        entity: 'orders.sales_order',
        kind: 'form',
        permission: ordersPermissions.edit,
        command: ordersCommandNames.updateOrder,
        query: ordersQueryNames.searchOrders,
        fields: [
          'channel',
          'contactId',
          'recipientName',
          'recipientPhone',
          'address',
          'discount',
          'discountValue',
          'shippingFee',
          'assigneeMemberId',
          'note',
        ],
        form: {
          mode: 'edit',
          bindings: {
            channel: 'channel',
            contactId: 'contact_id',
            recipientName: 'recipient_name',
            recipientPhone: 'recipient_phone',
            address: 'address',
            discount: 'discount',
            discountValue: 'discount_value',
            shippingFee: 'shipping_fee',
            assigneeMemberId: 'assignee_member_id',
            note: 'note',
          },
          idInput: 'orderId',
          idOutput: 'orderId',
          labelKey: 'orders.cmd.edit',
          doneKey: 'orders.done.saved',
          quote: ordersQueryNames.quoteOrder,
          lines: ordersLines,
          availableWhen: { field: 'status', in: ['new'] },
        },
      },
    ],
    referenceQueries: {
      'orders.sales_order': ordersQueryNames.searchOrders,
    },
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const ordersMigrations = new URL('../migrations/', import.meta.url);
export const ordersEvents = ordersManifest.events;
