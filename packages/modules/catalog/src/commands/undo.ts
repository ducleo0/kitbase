// Inverse commands for products (ADR-002 §8): internal, only reachable from an
// approved undo batch. They take identifiers and read the values from
// catalog.product_snapshot, so prices and cost never enter the journal.
import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  catalogCommandNames,
  catalogEventNames,
  catalogPermissions,
  catalogRejections,
  restoreProductInput,
  restoreProductOutput,
  revertProductCreationInput,
  revertProductCreationOutput,
  type RestoreProductInput,
  type RestoreProductOutput,
  type RevertProductCreationInput,
  type RevertProductCreationOutput,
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
import { variantName } from '../options.js';

export const restoreProduct = defineCommand<
  RestoreProductInput,
  RestoreProductOutput,
  DB
>({
  name: catalogCommandNames.restoreProduct,
  permission: catalogPermissions.edit,
  input: restoreProductInput,
  output: restoreProductOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [
    catalogEventNames.productCreated,
    catalogEventNames.productUpdated,
    catalogEventNames.variantCreated,
    catalogEventNames.variantUpdated,
    catalogEventNames.variantTrackingChanged,
  ],
  audit: {
    input: ['productId', 'snapshotId'],
    output: ['productId', 'snapshotId', 'recreated'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) =>
      output.recreated || !output.snapshotId
        ? [
            {
              name: catalogCommandNames.revertProductCreation,
              input: { productId: output.productId },
            },
          ]
        : [
            {
              name: catalogCommandNames.restoreProduct,
              input: {
                productId: output.productId,
                snapshotId: output.snapshotId,
              },
            },
          ],
  },
  async handler(ctx, input) {
    const snapshot = await ctx.db
      .selectFrom('catalog.product_snapshot')
      .selectAll()
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.snapshotId)
      .where('product_id', '=', input.productId)
      .executeTakeFirst();
    if (!snapshot)
      return ctx.reject(catalogRejections.snapshotNotFound, ['snapshotId']);
    const current = await lockProduct(ctx, input.productId);
    const variantId = current?.variant.id ?? snapshot.variant_id;
    const values: VariantValues = {
      sku: snapshot.sku,
      barcode: snapshot.barcode,
      price: money(snapshot.price),
      cost: money(snapshot.cost),
      track_stock: snapshot.track_stock,
      allow_backorder: snapshot.allow_backorder,
    };
    if (snapshot.category_id !== (current?.product.category_id ?? null))
      await assertCategoryExists(ctx, snapshot.category_id);
    if (values.sku && values.sku !== current?.variant.sku)
      await assertCodeAvailable(ctx, 'sku', values.sku, variantId);
    if (values.barcode && values.barcode !== current?.variant.barcode)
      await assertCodeAvailable(ctx, 'barcode', values.barcode, variantId);
    const product = {
      name: snapshot.name,
      category_id: snapshot.category_id,
      status: snapshot.status,
      ...values,
    };
    const now = ctx.now();
    const ids = { productId: input.productId, variantId };
    if (!current) {
      // Undoing an undone creation: bring both rows back under the same IDs.
      await ctx.db
        .insertInto('catalog.product')
        .values({
          workspace_id: ctx.workspaceId,
          id: input.productId,
          ...product,
          revision: snapshot.revision + 1,
          created_at: snapshot.product_created_at,
          updated_at: now,
        })
        .execute();
      await ctx.db
        .insertInto('catalog.variant')
        .values({
          workspace_id: ctx.workspaceId,
          id: snapshot.variant_id,
          product_id: input.productId,
          name: snapshot.name,
          ...variantColumns(values),
          revision: snapshot.variant_revision + 1,
          created_at: snapshot.variant_created_at,
          updated_at: now,
        })
        .execute();
      ctx.emit(
        catalogEventNames.productCreated,
        { productId: input.productId },
        productRef(input.productId),
      );
      ctx.emit(
        catalogEventNames.variantCreated,
        ids,
        productRef(input.productId),
      );
      return { productId: input.productId, snapshotId: null, recreated: true };
    }
    const snapshotId = await saveSnapshot(
      ctx,
      current.product,
      current.variant,
    );
    await ctx.db
      .updateTable('catalog.product')
      .set({
        ...product,
        revision: current.product.revision + 1,
        updated_at: now,
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.productId)
      .execute();
    ctx.emit(
      catalogEventNames.productUpdated,
      { productId: input.productId },
      productRef(input.productId),
    );
    const name = variantName(snapshot.name, variantValues(current.variant));
    if (
      variantChanged(current.variant, values) ||
      name !== current.variant.name
    ) {
      await ctx.db
        .updateTable('catalog.variant')
        .set({
          ...variantColumns(values),
          name,
          revision: current.variant.revision + 1,
          updated_at: now,
        })
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', '=', current.variant.id)
        .execute();
      ctx.emit(
        catalogEventNames.variantUpdated,
        ids,
        productRef(input.productId),
      );
      if (values.track_stock !== current.variant.track_stock)
        ctx.emit(
          catalogEventNames.variantTrackingChanged,
          { ...ids, trackStock: values.track_stock },
          productRef(input.productId),
        );
    }
    if (snapshot.name !== current.product.name)
      await renameVariants(ctx, input.productId, snapshot.name, now);
    return { productId: input.productId, snapshotId, recreated: false };
  },
});

export const revertProductCreation = defineCommand<
  RevertProductCreationInput,
  RevertProductCreationOutput,
  DB
>({
  name: catalogCommandNames.revertProductCreation,
  permission: catalogPermissions.edit,
  input: revertProductCreationInput,
  output: revertProductCreationOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [catalogEventNames.variantRemoved, catalogEventNames.productRemoved],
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
    // ADR-018 §4: orders, receipts or stock rows (S04 on) pointing at the
    // variant or product block the undo; the product's own variant does not.
    const referencedBy = [
      ...new Set([
        ...(await ctx.references({ table: 'catalog.variant', id: variant.id })),
        ...(
          await ctx.references({ table: 'catalog.product', id: product.id })
        ).filter((entity) => entity !== 'catalog.variant'),
      ]),
    ].sort();
    if (referencedBy.length)
      return ctx.reject(catalogRejections.productInUse, undefined, {
        referencedBy,
      });
    const snapshotId = await saveSnapshot(ctx, product, variant);
    await ctx.db
      .deleteFrom('catalog.variant')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', variant.id)
      .execute();
    await ctx.db
      .deleteFrom('catalog.product')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', product.id)
      .execute();
    ctx.emit(
      catalogEventNames.variantRemoved,
      { productId: product.id, variantId: variant.id },
      productRef(product.id),
    );
    ctx.emit(
      catalogEventNames.productRemoved,
      { productId: product.id },
      productRef(product.id),
    );
    return { productId: product.id, snapshotId };
  },
});
