import { defineCollectionQuery } from '@kitbase/sdk';
import { catalogPermissions, catalogQueryNames } from './contract.js';

const productFields = [
  'name',
  'category_id',
  'status',
  'sku',
  'barcode',
  'price',
  'track_stock',
  'allow_backorder',
  'variant_count',
  'created_at',
  'updated_at',
] as const;
const productList = {
  entity: 'catalog.product',
  filters: ['category_id', 'status'],
  // Text sorts use the Vietnamese ICU collation (ADR-024 §3).
  sorts: ['name', 'price', 'updated_at'],
  defaultSort: { field: 'updated_at', dir: 'desc' },
  search: true,
} as const;

/** Products without cost: anyone who may view products (ADR-026 §1). */
export const searchProducts = defineCollectionQuery({
  ...productList,
  name: catalogQueryNames.searchProducts,
  permission: catalogPermissions.view,
  fields: productFields,
});

/** The same collection plus cost, for members who may see cost. */
export const searchProductsWithCost = defineCollectionQuery({
  ...productList,
  name: catalogQueryNames.searchProductsWithCost,
  permission: catalogPermissions.viewCost,
  fields: [...productFields, 'cost'],
});

export const searchCategories = defineCollectionQuery({
  name: catalogQueryNames.searchCategories,
  entity: 'catalog.category',
  permission: catalogPermissions.view,
  fields: ['name', 'created_at', 'updated_at'],
  sorts: ['name', 'updated_at'],
  defaultSort: { field: 'name', dir: 'asc' },
  search: true,
});

// K01-S02: variants, read with and without cost like products (ADR-026 §1).
const variantFields = [
  'product_id',
  'name',
  'option1',
  'option2',
  'position',
  'status',
  'sku',
  'barcode',
  'price',
  'track_stock',
  'allow_backorder',
  'created_at',
  'updated_at',
] as const;
const variantList = {
  entity: 'catalog.variant',
  filters: ['product_id', 'status'],
  sorts: ['name', 'price', 'updated_at'],
  defaultSort: { field: 'name', dir: 'asc' },
  // The display name holds product name and option values (AC6).
  search: true,
} as const;

export const searchVariants = defineCollectionQuery({
  ...variantList,
  name: catalogQueryNames.searchVariants,
  permission: catalogPermissions.view,
  fields: variantFields,
});

export const searchVariantsWithCost = defineCollectionQuery({
  ...variantList,
  name: catalogQueryNames.searchVariantsWithCost,
  permission: catalogPermissions.viewCost,
  fields: [...variantFields, 'cost'],
});
