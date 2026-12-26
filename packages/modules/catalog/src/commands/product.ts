import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  catalogCommandNames,
  catalogEventNames,
  catalogPermissions,
  catalogRejections,
  createProductInput,
  createProductOutput,
  updateProductInput,
  updateProductOutput,
  type CreateProductInput,
  type CreateProductOutput,
  type UpdateProductInput,
  type UpdateProductOutput,
} from '../contract.js';
import {
  assertCategoryExists,
  assertCodeAvailable,
  lockProduct,
  money,
  productRef,
  renameVariants,
  saveSnapshot,
  variantValues,
  variantChanged,
  variantColumns,
  type VariantValues,
} from './shared.js';
import { variantName as displayName } from '../options.js';

const nameOf = (
  productName: string,
  variant: Parameters<typeof variantValues>[0],
) => displayName(productName, variantValues(variant));

export const createProduct = defineCommand<
  CreateProductInput,
  CreateProductOutput,
  DB
>({
  name: catalogCommandNames.createProduct,
  permission: catalogPermissions.edit,
  input: createProductInput,
  output: createProductOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [catalogEventNames.productCreated, catalogEventNames.variantCreated],
  // Prices and codes stay out of the journal: undo needs only the IDs.
  audit: { output: ['productId', 'variantId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.revertProductCreation,
        input: { productId: output.productId },
      },
    ],
  },
  async handler(ctx, input) {
    const productId = ctx.newId();
    const variantId = ctx.newId();
    await assertCategoryExists(ctx, input.categoryId);
    if (input.sku) await assertCodeAvailable(ctx, 'sku', input.sku, variantId);
    if (input.barcode)
      await assertCodeAvailable(ctx, 'barcode', input.barcode, variantId);
    const now = ctx.now();
    const values: VariantValues = {
      sku: input.sku,
      barcode: input.barcode,
      price: input.price,
      cost: input.cost,
      track_stock: input.trackStock,
      allow_backorder: input.allowBackorder,
    };
    await ctx.db
      .insertInto('catalog.product')
      .values({
        workspace_id: ctx.workspaceId,
        id: productId,
        name: input.name,
        category_id: input.categoryId,
        status: 'selling',
        ...values,
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    await ctx.db
      .insertInto('catalog.variant')
      .values({
        workspace_id: ctx.workspaceId,
        id: variantId,
        product_id: productId,
        name: input.name,
        ...variantColumns(values),
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    ctx.emit(
      catalogEventNames.productCreated,
      { productId },
      productRef(productId),
    );
    ctx.emit(
      catalogEventNames.variantCreated,
      { productId, variantId },
      productRef(productId),
    );
    return { productId, variantId };
  },
});

export const updateProduct = defineCommand<
  UpdateProductInput,
  UpdateProductOutput,
  DB
>({
  name: catalogCommandNames.updateProduct,
  permission: catalogPermissions.edit,
  input: updateProductInput,
  output: updateProductOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [
    catalogEventNames.productUpdated,
    catalogEventNames.variantUpdated,
    catalogEventNames.variantTrackingChanged,
  ],
  audit: { input: ['productId'], output: ['productId', 'snapshotId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreProduct,
        input: { productId: output.productId, snapshotId: output.snapshotId },
      },
    ],
  },
  async handler(ctx, input) {
    const current = await lockProduct(ctx, input.productId);
    if (!current)
      return ctx.reject(catalogRejections.productNotFound, ['productId']);
    const { product, variant } = current;
    const pick = <T>(next: T | undefined, previous: T): T =>
      next === undefined ? previous : next;
    const categoryId = pick(input.categoryId, product.category_id);
    if (categoryId !== product.category_id)
      await assertCategoryExists(ctx, categoryId);
    const values: VariantValues = {
      sku: pick(input.sku, variant.sku),
      barcode: pick(input.barcode, variant.barcode),
      price: pick(input.price, money(variant.price)),
      cost: pick(input.cost, money(variant.cost)),
      track_stock: pick(input.trackStock, variant.track_stock),
      allow_backorder: pick(input.allowBackorder, variant.allow_backorder),
    };
    if (values.sku && values.sku !== variant.sku)
      await assertCodeAvailable(ctx, 'sku', values.sku, variant.id);
    if (values.barcode && values.barcode !== variant.barcode)
      await assertCodeAvailable(ctx, 'barcode', values.barcode, variant.id);
    const snapshotId = await saveSnapshot(ctx, product, variant);
    const now = ctx.now();
    await ctx.db
      .updateTable('catalog.product')
      .set({
        name: input.name ?? product.name,
        category_id: categoryId,
        status: input.status ?? product.status,
        ...values,
        revision: product.revision + 1,
        updated_at: now,
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', product.id)
      .execute();
    ctx.emit(
      catalogEventNames.productUpdated,
      { productId: product.id },
      productRef(product.id),
    );
    const name = input.name ?? product.name;
    const variantName = nameOf(name, variant);
    if (variantChanged(variant, values) || variantName !== variant.name) {
      await ctx.db
        .updateTable('catalog.variant')
        .set({
          ...variantColumns(values),
          name: variantName,
          revision: variant.revision + 1,
          updated_at: now,
        })
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', '=', variant.id)
        .execute();
      const ids = { productId: product.id, variantId: variant.id };
      ctx.emit(catalogEventNames.variantUpdated, ids, productRef(product.id));
      if (values.track_stock !== variant.track_stock)
        ctx.emit(
          catalogEventNames.variantTrackingChanged,
          { ...ids, trackStock: values.track_stock },
          productRef(product.id),
        );
    }
    // K01-S02: every variant shows the product name.
    if (name !== product.name) await renameVariants(ctx, product.id, name, now);
    return { productId: product.id, snapshotId };
  },
});
