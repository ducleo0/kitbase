import { defineModule, type SubscriberContext } from '@kitbase/sdk';
import type { z } from 'zod';
import { catalogEventNames } from '../../catalog/src/contract.js';
import {
  DEFAULT_LOW_THRESHOLD,
  inventoryCommandNames,
  inventoryEventNames,
  inventoryPermissions,
  inventoryQueryNames,
  stockChangedPayload,
  stockLevelAggregateType,
  stockReasons,
} from './contract.js';
import {
  adjustStock,
  countStock,
  moveStock,
  reverseMovements,
  setOpeningStock,
  syncVariant,
} from './commands.js';
import { getStock, listMovements, searchStock } from './queries.js';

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

/** K01-S04-T03/T04, K01-S05: stock write commands and the system copy sync. */
export const inventoryCommands = [
  moveStock,
  setOpeningStock,
  countStock,
  adjustStock,
  reverseMovements,
  syncVariant,
];

export const inventoryManifest = defineModule({
  id: 'inventory',
  version: '1.1.0',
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
      labelKey: 'inventory.module.label',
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
        display_name: {
          kind: 'text',
          labelKey: 'inventory.field.variant',
          searchable: true,
          readOnly: true,
        },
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
        low_threshold: {
          kind: 'int',
          labelKey: 'inventory.field.low_threshold',
        },
        stock_status: {
          kind: 'enum',
          labelKey: 'inventory.field.stock_status',
          enumValues: ['ok', 'low', 'out'],
          derived: true,
          readOnly: true,
        },
        ...stamps,
      },
    },
    stock_movement: {
      labelKey: 'inventory.ledger',
      titleField: 'reason',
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
        // Target of the opening form (ADR-019 §3); rows stay append-only by trigger.
        on_hand_delta: { kind: 'int', labelKey: 'inventory.ledger.change' },
        reserved_delta: {
          kind: 'int',
          labelKey: 'inventory.ledger.reserved_change',
          readOnly: true,
        },
        on_hand_after: {
          kind: 'int',
          labelKey: 'inventory.ledger.on_hand_after',
          readOnly: true,
        },
        reserved_after: {
          kind: 'int',
          labelKey: 'inventory.ledger.reserved_after',
          readOnly: true,
        },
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
  queries: [searchStock, getStock, listMovements],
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
    // Generated screens only (ADR-019, ADR-026 §2.5, §5, §6.3): the stock
    // list with the named low/out views, the stock detail with its ledger,
    // and the opening form opened from the catalog variant page.
    views: [
      {
        entity: 'inventory.stock_level',
        kind: 'list',
        permission: inventoryPermissions.view,
        query: inventoryQueryNames.searchStock,
        columns: [
          'display_name',
          'sku',
          'on_hand',
          'reserved',
          'available',
          'stock_status',
        ],
        filters: ['stock_status', 'available'],
        namedFilters: ['low', 'out'],
        defaultSort: { display_name: 'asc' },
      },
      {
        entity: 'inventory.stock_level',
        kind: 'detail',
        permission: inventoryPermissions.view,
        query: inventoryQueryNames.searchStock,
        columns: [
          'display_name',
          'sku',
          'on_hand',
          'reserved',
          'available',
          'low_threshold',
          'stock_status',
        ],
        related: ['stock_movement'],
      },
      {
        entity: 'inventory.stock_movement',
        kind: 'list',
        permission: inventoryPermissions.view,
        query: inventoryQueryNames.listMovements,
        columns: [
          'created_at',
          'reason',
          'on_hand_delta',
          'reserved_delta',
          'on_hand_after',
          'reserved_after',
          'source_id',
          'actor_member_id',
        ],
        filters: ['stock_level_id', 'variant_id'],
      },
      {
        entity: 'inventory.stock_movement',
        kind: 'detail',
        permission: inventoryPermissions.view,
        query: inventoryQueryNames.listMovements,
        columns: [
          'created_at',
          'reason',
          'on_hand_delta',
          'reserved_delta',
          'on_hand_after',
          'reserved_after',
          'source_id',
          'actor_member_id',
        ],
      },
      {
        entity: 'inventory.stock_movement',
        kind: 'form',
        permission: inventoryPermissions.adjust,
        command: inventoryCommandNames.setOpeningStock,
        fields: ['quantity'],
        form: {
          mode: 'create',
          key: 'opening',
          labelKey: 'inventory.opening',
          titleKey: 'inventory.opening.title',
          bodyKey: 'inventory.opening.hint',
          doneKey: 'inventory.opening.done_saved',
          parent: { input: 'variantId', entity: 'catalog.variant' },
          bindings: { quantity: 'on_hand_delta' },
          labels: { quantity: 'inventory.opening.field' },
          idOutput: 'movementId',
        },
      },
      {
        entity: 'inventory.stock_movement',
        kind: 'form',
        permission: inventoryPermissions.adjust,
        command: inventoryCommandNames.countStock,
        fields: ['counted', 'reason', 'note'],
        form: {
          mode: 'create',
          key: 'count',
          labelKey: 'inventory.count',
          titleKey: 'inventory.count.title',
          doneKey: 'inventory.count.done',
          parent: { input: 'variantId', entity: 'inventory.stock_level' },
          bindings: {
            counted: 'on_hand_delta',
            reason: 'reason',
            note: 'note',
          },
          labels: {
            counted: 'inventory.adjust.counted',
            reason: 'inventory.adjust.reason',
          },
          idOutput: 'movementId',
        },
      },
      {
        entity: 'inventory.stock_movement',
        kind: 'form',
        permission: inventoryPermissions.adjust,
        command: inventoryCommandNames.adjustStock,
        fields: ['delta', 'reason', 'note'],
        form: {
          mode: 'create',
          key: 'adjust',
          labelKey: 'inventory.adjust.delta',
          titleKey: 'inventory.delta.title',
          doneKey: 'inventory.delta.done',
          parent: { input: 'variantId', entity: 'inventory.stock_level' },
          bindings: {
            delta: 'on_hand_delta',
            reason: 'reason',
            note: 'note',
          },
          labels: {
            delta: 'inventory.adjust.delta_field',
            reason: 'inventory.adjust.reason',
          },
          idOutput: 'movementId',
        },
      },
    ],
  },
  agent: {
    tools: [
      { use: inventoryCommandNames.setOpeningStock },
      { use: inventoryCommandNames.countStock },
      { use: inventoryCommandNames.adjustStock },
      { use: inventoryQueryNames.searchStock },
      { use: inventoryQueryNames.getStock },
      { use: inventoryQueryNames.listMovements },
    ],
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const inventoryMigrations = new URL('../migrations/', import.meta.url);
export const inventoryEvents = inventoryManifest.events;
