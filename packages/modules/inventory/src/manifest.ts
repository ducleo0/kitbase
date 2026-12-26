import { defineModule, type SubscriberContext } from '@kitbase/sdk';
import type { z } from 'zod';
import { catalogEventNames } from '../../catalog/src/contract.js';
import {
  DEFAULT_LOW_THRESHOLD,
  inventoryCommandNames,
  inventoryEventNames,
  inventoryPermissions,
  stockChangedPayload,
  stockLevelAggregateType,
  stockReasons,
} from './contract.js';
import {
  moveStock,
  reverseMovements,
  setOpeningStock,
  syncVariant,
} from './commands.js';

const stamps = {
  revision: { kind: 'int', readOnly: true },
  created_at: { kind: 'datetime', readOnly: true },
  updated_at: {
    kind: 'datetime',
    labelKey: 'admin.updated_at',
    readOnly: true,
  },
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

/** K01-S04-T03/T04: stock write commands and the system copy sync. */
export const inventoryCommands = [
  moveStock,
  setOpeningStock,
  reverseMovements,
  syncVariant,
];

export const inventoryManifest = defineModule({
  id: 'inventory',
  version: '1.0.0',
  labelKey: 'inventory.module.label',
  dependsOn: { catalog: '^1.2.0' },
  configDefaults: { lowThreshold: DEFAULT_LOW_THRESHOLD },
  permissions: [
    { key: inventoryPermissions.view, labelKey: 'permissions.inventory.view' },
    {
      key: inventoryPermissions.adjust,
      labelKey: 'permissions.inventory.adjust',
    },
  ],
  tables: {
    stock_level: {
      labelKey: 'inventory.field.variant',
      titleField: 'display_name',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        variant_id: {
          kind: 'ref',
          ref: 'catalog.variant',
          labelKey: 'inventory.field.variant',
        },
        product_id: { kind: 'id', readOnly: true },
        display_name: { kind: 'text', searchable: true, readOnly: true },
        sku: {
          kind: 'text',
          labelKey: 'catalog.field.sku',
          searchable: true,
          readOnly: true,
        },
        barcode: {
          kind: 'text',
          labelKey: 'catalog.field.barcode',
          searchable: true,
          readOnly: true,
        },
        sale_status: {
          kind: 'enum',
          enumValues: ['active', 'stopped'],
          readOnly: true,
        },
        track_stock: {
          kind: 'bool',
          labelKey: 'catalog.field.track_stock',
          readOnly: true,
        },
        on_hand: {
          kind: 'int',
          labelKey: 'inventory.field.on_hand',
          derived: true,
          readOnly: true,
        },
        reserved: {
          kind: 'int',
          labelKey: 'inventory.field.reserved',
          derived: true,
          readOnly: true,
        },
        available: {
          kind: 'int',
          labelKey: 'inventory.field.available',
          derived: true,
          readOnly: true,
        },
        low_threshold: { kind: 'int' },
        stock_status: {
          kind: 'enum',
          enumValues: ['ok', 'low', 'out'],
          derived: true,
          readOnly: true,
        },
        ...stamps,
      },
    },
    stock_movement: {
      labelKey: 'inventory.ledger',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        stock_level_id: {
          kind: 'ref',
          ref: 'inventory.stock_level',
        },
        variant_id: {
          kind: 'ref',
          ref: 'catalog.variant',
          labelKey: 'inventory.field.variant',
        },
        on_hand_delta: { kind: 'int', readOnly: true },
        reserved_delta: { kind: 'int', readOnly: true },
        on_hand_after: { kind: 'int', readOnly: true },
        reserved_after: { kind: 'int', readOnly: true },
        reason: {
          kind: 'enum',
          labelKey: 'inventory.ledger.reason',
          enumValues: [...stockReasons],
        },
        source_entity: { kind: 'text', readOnly: true },
        source_id: {
          kind: 'docref',
          docref: { entityColumn: 'source_entity' },
          labelKey: 'inventory.ledger.doc',
          readOnly: true,
        },
        reverses_movement_id: {
          kind: 'ref',
          ref: 'inventory.stock_movement',
        },
        note: {
          kind: 'longtext',
          labelKey: 'inventory.adjust.note',
          pii: true,
        },
        actor_member_id: {
          kind: 'member',
          labelKey: 'inventory.ledger.actor',
          readOnly: true,
        },
        created_at: {
          kind: 'datetime',
          labelKey: 'inventory.ledger.when',
          readOnly: true,
        },
      },
    },
  },
  commands: [...inventoryCommands],
  queries: [],
  events: aggregateEvents(stockLevelAggregateType, [
    [inventoryEventNames.stockChanged, stockChangedPayload],
  ]),
  subscriptions: [
    {
      id: 'inventory.sync_variant_copy',
      on: [
        catalogEventNames.variantCreated,
        catalogEventNames.variantUpdated,
        catalogEventNames.variantTrackingChanged,
      ],
      kind: 'internal',
      ordered: false,
      retry: 'internal',
      async handler(ctx: SubscriberContext) {
        const { variantId } = ctx.event.payload as { variantId: string };
        await ctx.execute([
          {
            name: inventoryCommandNames.syncVariant,
            input: { variantIds: [variantId] },
          },
        ]);
      },
    },
  ],
  extends: [
    {
      entity: 'catalog.variant',
      table: 'stock_level',
      namespace: 'inventory',
      key: 'variant_id',
      permission: inventoryPermissions.view,
      fields: ['on_hand', 'reserved', 'available', 'stock_status'],
    },
  ],
  migrations: '../migrations',
  admin: {
    icon: 'warehouse',
    views: [],
  },
  agent: {
    tools: [{ use: inventoryCommandNames.setOpeningStock }],
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const inventoryMigrations = new URL('../migrations/', import.meta.url);
export const inventoryEvents = inventoryManifest.events;
