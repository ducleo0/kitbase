import { sql, type Selectable } from 'kysely';
import type { CommandContext } from '@kitbase/sdk';
import type {
  DB,
  CatalogCategory,
  CatalogProduct,
  CatalogVariant,
} from '../database.js';
import {
  catalogEventNames,
  catalogRejections,
  categoryAggregateType,
  productAggregateType,
} from '../contract.js';
import { skuKey } from '../fields.js';
import { optionKey, variantName, type OptionValues } from '../options.js';

export type CatalogContext = CommandContext<DB>;
export type CategoryRow = Selectable<CatalogCategory>;
export type ProductRow = Selectable<CatalogProduct>;
export type VariantRow = Selectable<CatalogVariant>;

export const categoryRef = (id: string) => ({
  type: categoryAggregateType,
  id,
});
export const productRef = (id: string) => ({
  type: productAggregateType,
  id,
});

/** bigint columns arrive as strings from pg; money stays a safe integer. */
export function money(value: string | number | bigint): number;
export function money(value: string | number | bigint | null): number | null;
export function money(value: string | number | bigint | null) {
  if (value === null) return null;
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new Error('Unsafe money value');
  return amount;
}

/** Serializes writers of one key in this workspace for the transaction. */
export async function lockKey(ctx: CatalogContext, key: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`${key}:${ctx.workspaceId}`}, 0))`.execute(
    ctx.db,
  );
}

export async function lockCategory(
  ctx: CatalogContext,
  categoryId: string,
): Promise<CategoryRow | undefined> {
  return ctx.db
    .selectFrom('catalog.category')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', categoryId)
    .forUpdate()
    .executeTakeFirst();
}

/**
 * Rejects when another group of this workspace has the same folded name. The
 * lock makes a concurrent writer of the same name wait and then get the
 * rejection instead of a unique-constraint failure.
 */
export async function assertCategoryNameAvailable(
  ctx: CatalogContext,
  nameKey: string,
  categoryId: string,
): Promise<void> {
  await lockKey(ctx, `catalog.category:${nameKey}`);
  const holder = await ctx.db
    .selectFrom('catalog.category')
    .select('id')
    .where('workspace_id', '=', ctx.workspaceId)
    .where('name_key', '=', nameKey)
    .where('id', '<>', categoryId)
    .executeTakeFirst();
  if (holder)
    ctx.reject(catalogRejections.categoryTaken, undefined, {
      field: 'name',
      reference: { entity: 'catalog.category', id: holder.id },
    });
}

/** A product may only point at a group of its own workspace. */
export async function assertCategoryExists(
  ctx: CatalogContext,
  categoryId: string | null,
): Promise<void> {
  if (!categoryId) return;
  const found = await ctx.db
    .selectFrom('catalog.category')
    .select('id')
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', categoryId)
    // Key share: the group cannot be removed until this transaction ends.
    .forKeyShare()
    .executeTakeFirst();
  if (!found)
    ctx.reject(catalogRejections.categoryNotFound, undefined, {
      field: 'categoryId',
    });
}

/**
 * SKU and barcode are unique across the variants of a workspace, SKU without
 * case (decision on issue #240). The holder
 * is named through its product, the record the admin can open.
 */
export async function assertCodeAvailable(
  ctx: CatalogContext,
  field: 'sku' | 'barcode',
  code: string,
  variantId: string,
): Promise<void> {
  // SKUs compare through their key, like the unique constraint; barcodes as is.
  const column = field === 'sku' ? 'sku_key' : 'barcode';
  const value = field === 'sku' ? skuKey(code) : code;
  await lockKey(ctx, `catalog.${field}:${value}`);
  const holder = await ctx.db
    .selectFrom('catalog.variant')
    .select('product_id')
    .where('workspace_id', '=', ctx.workspaceId)
    .where(column, '=', value)
    .where('id', '<>', variantId)
    .executeTakeFirst();
  if (holder)
    ctx.reject(
      field === 'sku'
        ? catalogRejections.skuTaken
        : catalogRejections.barcodeTaken,
      undefined,
      {
        field,
        reference: { entity: 'catalog.product', id: holder.product_id },
      },
    );
}

export async function lockProduct(
  ctx: CatalogContext,
  productId: string,
): Promise<{ product: ProductRow; variant: VariantRow } | undefined> {
  const product = await ctx.db
    .selectFrom('catalog.product')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', productId)
    .forUpdate()
    .executeTakeFirst();
  if (!product) return undefined;
  // The first variant (by position) is the one the product row copies.
  const variant = await ctx.db
    .selectFrom('catalog.variant')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('product_id', '=', productId)
    .orderBy('position')
    .orderBy('created_at')
    .orderBy('id')
    .forUpdate()
    .executeTakeFirst();
  if (!variant) throw new Error('Product without variant');
  return { product, variant };
}

/** Every variant of a locked product, in position order, locked too. */
export async function lockVariants(
  ctx: CatalogContext,
  productId: string,
): Promise<VariantRow[]> {
  return ctx.db
    .selectFrom('catalog.variant')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('product_id', '=', productId)
    .orderBy('position')
    .orderBy('created_at')
    .orderBy('id')
    .forUpdate()
    .execute();
}

export const variantValues = (variant: VariantRow): OptionValues => [
  variant.option1,
  variant.option2,
];

/** Option columns of a variant for its values, with their comparison keys. */
export function optionColumns(values: OptionValues) {
  const [option1, option2] = values;
  return {
    option1,
    option1_key: option1 === null ? null : optionKey(option1),
    option2,
    option2_key: option2 === null ? null : optionKey(option2),
  };
}

/**
 * Writes the display name of every variant of a product after its name or
 * options changed, and announces each variant whose name moved.
 */
export async function renameVariants(
  ctx: CatalogContext,
  productId: string,
  productName: string,
  now: Date,
): Promise<void> {
  for (const variant of await lockVariants(ctx, productId)) {
    const name = variantName(productName, variantValues(variant));
    if (name === variant.name) continue;
    await ctx.db
      .updateTable('catalog.variant')
      .set({ name, revision: variant.revision + 1, updated_at: now })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', variant.id)
      .execute();
    ctx.emit(
      catalogEventNames.variantUpdated,
      { productId, variantId: variant.id },
      productRef(productId),
    );
  }
}

/**
 * Keeps the product row a copy of its first variant and its variant count
 * (ADR-026 §1, K01-S02). Returns whether the product row changed; the caller
 * announces `product_updated` once.
 */
export async function syncProduct(
  ctx: CatalogContext,
  productId: string,
  now: Date,
): Promise<boolean> {
  const product = await ctx.db
    .selectFrom('catalog.product')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', productId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const variants = await lockVariants(ctx, productId);
  const first = variants[0];
  if (!first) throw new Error('Product without variant');
  const copy = {
    sku: first.sku,
    barcode: first.barcode,
    price: money(first.price),
    cost: money(first.cost),
    track_stock: first.track_stock,
    allow_backorder: first.allow_backorder,
    variant_count: variants.length,
  };
  if (
    product.sku === copy.sku &&
    product.barcode === copy.barcode &&
    money(product.price) === copy.price &&
    money(product.cost) === copy.cost &&
    product.track_stock === copy.track_stock &&
    product.allow_backorder === copy.allow_backorder &&
    product.variant_count === copy.variant_count
  )
    return false;
  await ctx.db
    .updateTable('catalog.product')
    .set({ ...copy, revision: product.revision + 1, updated_at: now })
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', productId)
    .execute();
  return true;
}

/**
 * ADR-018 §4: a variant that orders, receipts or stock rows (S04 on) point at
 * is never removed; the owner stops selling it instead (K01-S02 AC4).
 */
export async function assertVariantUnused(
  ctx: CatalogContext,
  variantId: string,
  field?: string,
): Promise<void> {
  const referencedBy = [
    ...new Set(
      await ctx.references({ table: 'catalog.variant', id: variantId }),
    ),
  ].sort();
  if (referencedBy.length)
    ctx.reject(catalogRejections.variantInUse, undefined, {
      ...(field ? { field } : {}),
      referencedBy,
    });
}

/** Keeps the values of variants under one snapshot ID so undo needs only IDs. */
export async function saveVariantSnapshots(
  ctx: CatalogContext,
  snapshotId: string,
  variants: readonly VariantRow[],
): Promise<void> {
  if (!variants.length) return;
  const now = ctx.now();
  await ctx.db
    .insertInto('catalog.variant_snapshot')
    .values(
      variants.map((variant) => ({
        workspace_id: ctx.workspaceId,
        id: ctx.newId(),
        snapshot_id: snapshotId,
        variant_id: variant.id,
        product_id: variant.product_id,
        revision: variant.revision,
        name: variant.name,
        option1: variant.option1,
        option2: variant.option2,
        position: variant.position,
        status: variant.status,
        sku: variant.sku,
        barcode: variant.barcode,
        price: money(variant.price),
        cost: money(variant.cost),
        track_stock: variant.track_stock,
        allow_backorder: variant.allow_backorder,
        variant_created_at: variant.created_at,
        created_at: now,
      })),
    )
    .execute();
}

/** Keeps the values of a product and its variant so undo needs only IDs. */
export async function saveSnapshot(
  ctx: CatalogContext,
  product: ProductRow,
  variant: VariantRow,
): Promise<string> {
  const id = ctx.newId();
  await ctx.db
    .insertInto('catalog.product_snapshot')
    .values({
      workspace_id: ctx.workspaceId,
      id,
      product_id: product.id,
      revision: product.revision,
      name: product.name,
      category_id: product.category_id,
      status: product.status,
      sku: variant.sku,
      barcode: variant.barcode,
      price: money(variant.price),
      cost: money(variant.cost),
      track_stock: variant.track_stock,
      allow_backorder: variant.allow_backorder,
      product_created_at: product.created_at,
      option1_name: product.option1_name,
      option2_name: product.option2_name,
      variant_id: variant.id,
      variant_revision: variant.revision,
      variant_created_at: variant.created_at,
      created_at: ctx.now(),
    })
    .execute();
  return id;
}

/** The values a product's single variant carries, copied onto the product row. */
export interface VariantValues {
  sku: string | null;
  barcode: string | null;
  price: number;
  cost: number | null;
  track_stock: boolean;
  allow_backorder: boolean;
}

/** The variant columns for `values`, with the SKU comparison key. */
export function variantColumns(values: VariantValues) {
  return {
    ...values,
    sku_key: values.sku === null ? null : skuKey(values.sku),
  };
}

export function variantChanged(before: VariantRow, after: VariantValues) {
  return (
    before.sku !== after.sku ||
    before.barcode !== after.barcode ||
    money(before.price) !== after.price ||
    money(before.cost) !== after.cost ||
    before.track_stock !== after.track_stock ||
    before.allow_backorder !== after.allow_backorder
  );
}
