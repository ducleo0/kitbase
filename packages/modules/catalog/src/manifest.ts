import { defineModule } from '@kitbase/sdk';
import type { z } from 'zod';
import {
  searchCategories,
  searchProducts,
  searchProductsWithCost,
} from './queries.js';
import {
  catalogCommandNames,
  catalogEventNames,
  catalogPermissions,
  categoryAggregateType,
  categoryEventPayload,
  productAggregateType,
  productEventPayload,
  variantEventPayload,
  variantTrackingEventPayload,
} from './contract.js';
import { productStatuses } from './fields.js';
import {
  createCategory,
  restoreCategory,
  revertCategoryCreation,
  updateCategory,
} from './commands/category.js';
import { createProduct, updateProduct } from './commands/product.js';
import { restoreProduct, revertProductCreation } from './commands/undo.js';

// Columns a product and its single variant share (brief K01 §3).
const variantColumns = {
  sku: { kind: 'text', labelKey: 'catalog.field.sku', searchable: true },
  barcode: {
    kind: 'text',
    labelKey: 'catalog.field.barcode',
    searchable: true,
  },
  price: { kind: 'money', labelKey: 'catalog.field.price' },
  cost: { kind: 'money', labelKey: 'catalog.field.cost' },
  track_stock: { kind: 'bool', labelKey: 'catalog.field.track_stock' },
  allow_backorder: { kind: 'bool', labelKey: 'catalog.field.backorder' },
} as const;
const stamps = {
  revision: { kind: 'int', readOnly: true },
  created_at: { kind: 'datetime', readOnly: true },
  updated_at: {
    kind: 'datetime',
    labelKey: 'admin.updated_at',
    readOnly: true,
  },
} as const;

// Generated admin screens (C05 contract, ADR-019); no screen code in the module.
const productBindings = {
  name: 'name',
  categoryId: 'category_id',
  price: 'price',
  cost: 'cost',
  sku: 'sku',
  barcode: 'barcode',
  trackStock: 'track_stock',
  allowBackorder: 'allow_backorder',
};
const productEditBindings = {
  name: 'name',
  categoryId: 'category_id',
  status: 'status',
  price: 'price',
  cost: 'cost',
  sku: 'sku',
  barcode: 'barcode',
  trackStock: 'track_stock',
  allowBackorder: 'allow_backorder',
};
const listColumns = ['name', 'category_id', 'sku', 'price'];
const detailColumns = [
  'name',
  'category_id',
  'status',
  'sku',
  'barcode',
  'price',
  'track_stock',
  'allow_backorder',
  'updated_at',
];
const productFilters = ['category_id', 'status'];
// ADR-026 §1: cost is never a column of a view staff can open. Views on the
// cost query come first, so a member holding both keys gets them; members
// without the cost key only receive the views on the query without cost.
const withCost = {
  entity: 'catalog.product',
  permission: catalogPermissions.viewCost,
  query: searchProductsWithCost.name,
} as const;
const withoutCost = {
  entity: 'catalog.product',
  permission: catalogPermissions.view,
  query: searchProducts.name,
} as const;
const editableProduct = {
  entity: 'catalog.product',
  permission: catalogPermissions.edit,
} as const;
const categoryView = {
  entity: 'catalog.category',
  permission: catalogPermissions.view,
  query: searchCategories.name,
} as const;
const editableCategory = {
  entity: 'catalog.category',
  permission: catalogPermissions.edit,
} as const;

export const catalogCommands = [
  createCategory,
  updateCategory,
  restoreCategory,
  revertCategoryCreation,
  createProduct,
  updateProduct,
  restoreProduct,
  revertProductCreation,
] as const;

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

export const catalogManifest = defineModule({
  id: 'catalog',
  version: '1.0.0',
  labelKey: 'catalog.module.label',
  dependsOn: {},
  permissions: [
    { key: catalogPermissions.view, labelKey: 'permissions.catalog.view' },
    {
      key: catalogPermissions.viewCost,
      labelKey: 'permissions.catalog.view_cost',
    },
    { key: catalogPermissions.edit, labelKey: 'permissions.catalog.edit' },
  ],
  tables: {
    category: {
      titleField: 'name',
      labelKey: 'catalog.category',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        name: {
          kind: 'text',
          labelKey: 'catalog.category.name',
          searchable: true,
        },
        // Folded name (case and diacritics removed) kept unique per workspace.
        name_key: { kind: 'text', readOnly: true },
        ...stamps,
      },
    },
    product: {
      titleField: 'name',
      labelKey: 'catalog.product',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        name: {
          kind: 'text',
          labelKey: 'catalog.field.name',
          searchable: true,
        },
        category_id: {
          kind: 'ref',
          labelKey: 'catalog.field.category',
          ref: 'catalog.category',
        },
        status: {
          kind: 'enum',
          labelKey: 'catalog.field.status',
          enumValues: [...productStatuses],
        },
        ...variantColumns,
        ...stamps,
      },
    },
    variant: {
      labelKey: 'catalog.variant',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        product_id: {
          kind: 'ref',
          labelKey: 'catalog.product',
          ref: 'catalog.product',
        },
        ...variantColumns,
        // Searched through the product row; the variant has no search document.
        sku: { kind: 'text', labelKey: 'catalog.field.sku' },
        sku_key: { kind: 'text', readOnly: true },
        barcode: { kind: 'text', labelKey: 'catalog.field.barcode' },
        ...stamps,
      },
    },
    product_snapshot: {
      labelKey: 'catalog.product',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        product_id: { kind: 'id', readOnly: true },
        revision: { kind: 'int', readOnly: true },
        name: { kind: 'text', readOnly: true },
        category_id: { kind: 'id', readOnly: true },
        status: {
          kind: 'enum',
          readOnly: true,
          enumValues: [...productStatuses],
        },
        sku: { kind: 'text', readOnly: true },
        barcode: { kind: 'text', readOnly: true },
        price: { kind: 'money', readOnly: true },
        cost: { kind: 'money', readOnly: true },
        track_stock: { kind: 'bool', readOnly: true },
        allow_backorder: { kind: 'bool', readOnly: true },
        product_created_at: { kind: 'datetime', readOnly: true },
        variant_id: { kind: 'id', readOnly: true },
        variant_revision: { kind: 'int', readOnly: true },
        variant_created_at: { kind: 'datetime', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
  },
  commands: [...catalogCommands],
  queries: [searchProductsWithCost, searchProducts, searchCategories],
  events: [
    ...aggregateEvents(categoryAggregateType, [
      [catalogEventNames.categoryCreated, categoryEventPayload],
      [catalogEventNames.categoryUpdated, categoryEventPayload],
      [catalogEventNames.categoryRemoved, categoryEventPayload],
    ]),
    ...aggregateEvents(productAggregateType, [
      [catalogEventNames.productCreated, productEventPayload],
      [catalogEventNames.productUpdated, productEventPayload],
      [catalogEventNames.productRemoved, productEventPayload],
      [catalogEventNames.variantCreated, variantEventPayload],
      [catalogEventNames.variantUpdated, variantEventPayload],
      [catalogEventNames.variantRemoved, variantEventPayload],
      [catalogEventNames.variantTrackingChanged, variantTrackingEventPayload],
    ]),
  ],
  migrations: '../migrations',
  admin: {
    icon: 'shopping-bag',
    views: [
      {
        ...withCost,
        kind: 'list',
        columns: [...listColumns, 'cost', 'status'],
        filters: productFilters,
      },
      {
        ...withoutCost,
        kind: 'list',
        columns: [...listColumns, 'status'],
        filters: productFilters,
      },
      {
        ...withCost,
        kind: 'detail',
        columns: [
          ...detailColumns.slice(0, 6),
          'cost',
          ...detailColumns.slice(6),
        ],
      },
      { ...withoutCost, kind: 'detail', columns: detailColumns },
      {
        ...editableProduct,
        kind: 'form',
        command: catalogCommandNames.createProduct,
        fields: Object.keys(productBindings),
        form: {
          mode: 'create',
          bindings: productBindings,
          idOutput: 'productId',
        },
      },
      {
        ...editableProduct,
        query: searchProductsWithCost.name,
        kind: 'form',
        command: catalogCommandNames.updateProduct,
        fields: Object.keys(productEditBindings),
        form: {
          mode: 'edit',
          bindings: productEditBindings,
          idInput: 'productId',
          idOutput: 'productId',
        },
      },
      { ...categoryView, kind: 'list', columns: ['name'] },
      {
        ...categoryView,
        kind: 'detail',
        columns: ['name', 'updated_at'],
        related: ['product'],
      },
      {
        ...editableCategory,
        kind: 'form',
        command: catalogCommandNames.createCategory,
        fields: ['name'],
        form: {
          mode: 'create',
          bindings: { name: 'name' },
          idOutput: 'categoryId',
        },
      },
      {
        ...editableCategory,
        query: searchCategories.name,
        kind: 'form',
        command: catalogCommandNames.updateCategory,
        fields: ['name'],
        form: {
          mode: 'edit',
          bindings: { name: 'name' },
          idInput: 'categoryId',
          idOutput: 'categoryId',
        },
      },
    ],
    // Resolves the record holding a duplicate name or code and feeds pickers.
    referenceQueries: {
      'catalog.category': searchCategories.name,
      'catalog.product': searchProducts.name,
    },
  },
  agent: {
    tools: [
      { use: catalogCommandNames.createProduct },
      { use: catalogCommandNames.updateProduct },
      { use: catalogCommandNames.createCategory },
      { use: catalogCommandNames.updateCategory },
      { use: searchProducts.name },
      { use: searchProductsWithCost.name },
      { use: searchCategories.name },
    ],
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const catalogMigrations = new URL('../migrations/', import.meta.url);
export const catalogEvents = catalogManifest.events;
