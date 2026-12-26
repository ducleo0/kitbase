import {
  defineCollectionQuery,
  defineQuery,
  type CommandContext,
} from '@kitbase/sdk';
import { sql } from 'kysely';
import {
  catalogPermissions,
  catalogQueryNames,
  getProductOptionsInput,
  getProductOptionsOutput,
  quoteProductOptionsInput,
  quoteProductOptionsOutput,
  resolveVariantsInput,
  resolveVariantsOutput,
} from './contract.js';
import type { DB } from './database.js';
import { characterCount, NAME_MAX, normalizeText } from './fields.js';
import { currentOptions, quoteOptions } from './options.js';

const productFields = [
  'name',
  'category_id',
  'status',
  // ADR-026 §6.7: picks "Thêm thuộc tính" or "Sửa thuộc tính".
  'option_mode',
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

type ReadContext = Pick<CommandContext<DB>, 'actor' | 'db' | 'workspaceId'>;

/** A product with its options and variants as they are now; no lock. */
async function readOptions(ctx: ReadContext, productId: string) {
  const product = await ctx.db
    .selectFrom('catalog.product')
    .select(['name', 'option1_name', 'option2_name'])
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', productId)
    .executeTakeFirst();
  if (!product) return undefined;
  const variants = (
    await ctx.db
      .selectFrom('catalog.variant')
      .select(['id', 'option1', 'option2', 'position'])
      .where('workspace_id', '=', ctx.workspaceId)
      .where('product_id', '=', productId)
      .orderBy('position')
      .orderBy('created_at')
      .orderBy('id')
      .execute()
  ).map((variant) => ({
    id: variant.id,
    values: [variant.option1, variant.option2] as const,
    position: variant.position,
  }));
  return {
    name: product.name,
    variants,
    options: currentOptions(
      [product.option1_name, product.option2_name],
      variants,
    ),
  };
}

/**
 * ADR-026 §6.7: the options of a product in the shape the command takes; the
 * Thuộc tính form reads it first. Same key as the form (edit products).
 */
export const getProductOptions = defineQuery({
  name: catalogQueryNames.getProductOptions,
  permission: catalogPermissions.edit,
  input: getProductOptionsInput,
  output: getProductOptionsOutput,
  async handler(ctx: ReadContext, input) {
    const found = await readOptions(ctx, input.productId);
    return { options: found?.options ?? [] };
  },
});

/**
 * ADR-026 §6.2, §6.7: the preview of `set_product_options`, from the same
 * `planOptions` the command runs. Reads only; no cost, no lock.
 */
export const quoteProductOptions = defineQuery({
  name: catalogQueryNames.quoteProductOptions,
  permission: catalogPermissions.edit,
  input: quoteProductOptionsInput,
  output: quoteProductOptionsOutput,
  async handler(ctx: ReadContext, input) {
    const found = await readOptions(ctx, input.productId);
    const { issues, notices } = found
      ? quoteOptions(found.name, found.options, found.variants, input.options, {
          clean: normalizeText,
          tooLong: (value) => characterCount(value) > NAME_MAX,
        })
      : {
          issues: [{ code: 'catalog.product_not_found', field: 'productId' }],
          notices: [],
        };
    return { values: {}, lines: [], issues, notices };
  },
});

/**
 * ADR-026 §2.6: the read contract of `inventory` for a variant: sale status of
 * the product and variant together, stock flags, and the copied display name,
 * SKU and barcode. No price or cost; missing, foreign or removed ids are
 * simply not returned. One statement for the whole batch, under RLS.
 */
export const resolveVariants = defineQuery({
  name: catalogQueryNames.resolveVariants,
  permission: catalogPermissions.view,
  input: resolveVariantsInput,
  output: resolveVariantsOutput,
  async handler(ctx: ReadContext, input) {
    const result = await sql<{
      id: string;
      productId: string;
      status: 'active' | 'stopped';
      trackStock: boolean;
      allowBackorder: boolean;
      displayName: string;
      sku: string | null;
      barcode: string | null;
    }>`
      select
        v.id,
        v.product_id as "productId",
        case
          when p.status = 'selling' and v.status = 'selling' then 'active'
          else 'stopped'
        end as status,
        v.track_stock as "trackStock",
        v.allow_backorder as "allowBackorder",
        -- Rows created before K01-S02 have no name yet; the product name.
        coalesce(v.name, p.name) as "displayName",
        v.sku,
        v.barcode
      from catalog.variant v
      join catalog.product p
        on p.workspace_id = v.workspace_id and p.id = v.product_id
      where v.workspace_id = ${ctx.workspaceId}
        and v.id in (${sql.join(input.ids)})
      order by v.id
    `.execute(ctx.db);
    return { items: result.rows };
  },
});
