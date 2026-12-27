import { defineModule } from '@kitbase/sdk';
import type { z } from 'zod';
import {
  getProductOptions,
  pickVariants,
  quoteProductOptions,
  resolveVariants,
  searchCategories,
  searchProducts,
  searchProductsWithCost,
  searchVariants,
  searchVariantsWithCost,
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
import {
  removeVariant,
  restoreProductOptions,
  restoreVariant,
  setProductOptions,
  updateVariant,
} from './commands/variant.js';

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
const listColumns = ['name', 'category_id', 'sku', 'price', 'variant_count'];
const detailColumns = [
  'name',
  'category_id',
  'status',
  'sku',
  'barcode',
  'price',
  'track_stock',
  'allow_backorder',
  'variant_count',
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
// K01-S02: variants open from the product page (C05 related block).
const variantWithCost = {
  entity: 'catalog.variant',
  permission: catalogPermissions.viewCost,
  query: searchVariantsWithCost.name,
} as const;
const variantWithoutCost = {
  entity: 'catalog.variant',
  permission: catalogPermissions.view,
  query: searchVariants.name,
} as const;
const variantListColumns = ['name', 'sku', 'price'];
const variantDetailColumns = [
  'name',
  'product_id',
  'status',
  'sku',
  'barcode',
  'price',
  'track_stock',
  'allow_backorder',
  'updated_at',
];
const variantBindings = {
  status: 'status',
  price: 'price',
  cost: 'cost',
  sku: 'sku',
  barcode: 'barcode',
  trackStock: 'track_stock',
  allowBackorder: 'allow_backorder',
};
// K01-S02 (ADR-026 §6.7, module-manifest.md §3.8): the Thuộc tính form, as
// "Thêm thuộc tính" on a single product and "Sửa thuộc tính" once it has
// options; both in the "…" menu so Sửa stays the main action (Luồng 10).
const optionsForm = (key: string, labelKey: string, mode: string) => ({
  ...editableProduct,
  kind: 'form' as const,
  command: catalogCommandNames.setProductOptions,
  fields: [],
  form: {
    mode: 'action' as const,
    key,
    labelKey,
    placement: 'menu' as const,
    availableWhen: { field: 'option_mode', in: [mode] },
    bindings: {},
    idInput: 'productId',
    idOutput: 'productId',
    lines: {
      input: 'options',
      fields: ['name', 'values'],
      min: 0,
      max: 2,
      labels: { name: 'catalog.option.name', values: 'catalog.option.values' },
      hints: {
        name: 'catalog.option.name_hint',
        values: 'catalog.option.values_hint',
      },
      keys: {
        line: 'catalog.option.legend',
        add: 'catalog.option.add',
        remove: 'catalog.option.remove',
        value: 'catalog.option.value_label',
        addValue: 'catalog.option.add_value',
        removeValue: 'catalog.option.remove_value',
        savedHint: 'catalog.option.saved_hint',
      },
      query: getProductOptions.name,
    },
    quote: quoteProductOptions.name,
  },
});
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
  setProductOptions,
  restoreProductOptions,
  updateVariant,
  removeVariant,
  restoreVariant,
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
  version: '1.3.0',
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
        // K01-S02: option names; values live on the variants.
        option1_name: { kind: 'text', readOnly: true },
        option2_name: { kind: 'text', readOnly: true },
        // Kept with option1_name by the commands (ADR-026 §6.7).
        option_mode: {
          kind: 'enum',
          enumValues: ['single', 'options'],
          readOnly: true,
          derived: true,
        },
        variant_count: {
          kind: 'int',
          labelKey: 'catalog.field.variant_count',
          readOnly: true,
          derived: true,
        },
        ...stamps,
      },
    },
    variant: {
      titleField: 'name',
      labelKey: 'catalog.variant',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        product_id: {
          kind: 'ref',
          labelKey: 'catalog.product',
          ref: 'catalog.product',
        },
        // "Product (Value 1 / Value 2)", written by the commands (AC6).
        name: {
          kind: 'text',
          labelKey: 'catalog.variant',
          searchable: true,
          readOnly: true,
        },
        option1: { kind: 'text', readOnly: true },
        option1_key: { kind: 'text', readOnly: true },
        option2: { kind: 'text', readOnly: true },
        option2_key: { kind: 'text', readOnly: true },
        position: { kind: 'int', readOnly: true },
        status: {
          kind: 'enum',
          labelKey: 'catalog.field.status',
          enumValues: [...productStatuses],
        },
        ...variantColumns,
        sku_key: { kind: 'text', readOnly: true },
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
        option1_name: { kind: 'text', readOnly: true },
        option2_name: { kind: 'text', readOnly: true },
        variant_id: { kind: 'id', readOnly: true },
        variant_revision: { kind: 'int', readOnly: true },
        variant_created_at: { kind: 'datetime', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
    variant_snapshot: {
      labelKey: 'catalog.variant',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        snapshot_id: { kind: 'id', readOnly: true },
        variant_id: { kind: 'id', readOnly: true },
        product_id: { kind: 'id', readOnly: true },
        revision: { kind: 'int', readOnly: true },
        name: { kind: 'text', readOnly: true },
        option1: { kind: 'text', readOnly: true },
        option2: { kind: 'text', readOnly: true },
        position: { kind: 'int', readOnly: true },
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
        variant_created_at: { kind: 'datetime', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
  },
  commands: [...catalogCommands],
  queries: [
    searchProductsWithCost,
    searchProducts,
    searchCategories,
    searchVariantsWithCost,
    searchVariants,
    getProductOptions,
    quoteProductOptions,
    resolveVariants,
    pickVariants,
  ],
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
        related: ['variant'],
      },
      {
        ...withoutCost,
        kind: 'detail',
        columns: detailColumns,
        related: ['variant'],
      },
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
      optionsForm('add_options', 'catalog.option.add', 'single'),
      optionsForm('options', 'catalog.option.edit', 'options'),
      {
        ...variantWithCost,
        kind: 'list',
        columns: [...variantListColumns, 'cost', 'status'],
        filters: ['product_id', 'status'],
      },
      {
        ...variantWithoutCost,
        kind: 'list',
        columns: [...variantListColumns, 'status'],
        filters: ['product_id', 'status'],
      },
      {
        ...variantWithCost,
        kind: 'detail',
        columns: [
          ...variantDetailColumns.slice(0, 6),
          'cost',
          ...variantDetailColumns.slice(6),
        ],
      },
      { ...variantWithoutCost, kind: 'detail', columns: variantDetailColumns },
      {
        entity: 'catalog.variant',
        permission: catalogPermissions.edit,
        query: searchVariantsWithCost.name,
        kind: 'form',
        command: catalogCommandNames.updateVariant,
        fields: Object.keys(variantBindings),
        form: {
          mode: 'edit',
          bindings: variantBindings,
          idInput: 'variantId',
          idOutput: 'variantId',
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
      'catalog.variant': searchVariants.name,
    },
  },
  agent: {
    tools: [
      { use: catalogCommandNames.createProduct },
      { use: catalogCommandNames.updateProduct },
      { use: catalogCommandNames.createCategory },
      { use: catalogCommandNames.updateCategory },
      { use: catalogCommandNames.setProductOptions },
      { use: catalogCommandNames.updateVariant },
      { use: catalogCommandNames.removeVariant },
      { use: searchProducts.name },
      { use: searchProductsWithCost.name },
      { use: searchCategories.name },
      { use: searchVariants.name },
      { use: searchVariantsWithCost.name },
      { use: getProductOptions.name },
      { use: quoteProductOptions.name },
    ],
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const catalogMigrations = new URL('../migrations/', import.meta.url);
export const catalogEvents = catalogManifest.events;
