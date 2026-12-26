// K01-S02: options (Màu × Size) and the variants they make, with undo.
// Inverse commands take identifiers and read values from the snapshot tables,
// so prices and cost never enter the journal.
import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  catalogCommandNames,
  catalogEventNames,
  catalogPermissions,
  catalogRejections,
  removeVariantInput,
  removeVariantOutput,
  restoreProductOptionsInput,
  restoreProductOptionsOutput,
  restoreVariantInput,
  restoreVariantOutput,
  setProductOptionsInput,
  setProductOptionsOutput,
  updateVariantInput,
  updateVariantOutput,
  type RemoveVariantInput,
  type RemoveVariantOutput,
  type RestoreProductOptionsInput,
  type RestoreProductOptionsOutput,
  type RestoreVariantInput,
  type RestoreVariantOutput,
  type SetProductOptionsInput,
  type SetProductOptionsOutput,
  type UpdateVariantInput,
  type UpdateVariantOutput,
} from '../contract.js';
import {
  currentOptions,
  optionKey,
  planOptions,
  variantName,
  type OptionValues,
} from '../options.js';
import {
  assertCodeAvailable,
  assertVariantUnused,
  lockProduct,
  lockVariants,
  money,
  optionColumns,
  productRef,
  saveSnapshot,
  saveVariantSnapshots,
  syncProduct,
  variantColumns,
  variantValues,
  type CatalogContext,
  type VariantRow,
  type VariantValues,
} from './shared.js';

const emitVariant = (
  ctx: CatalogContext,
  type: string,
  productId: string,
  variantId: string,
) => {
  ctx.emit(type, { productId, variantId }, productRef(productId));
};
const emitProduct = (ctx: CatalogContext, productId: string) => {
  ctx.emit(
    catalogEventNames.productUpdated,
    { productId },
    productRef(productId),
  );
};

async function deleteVariant(
  ctx: CatalogContext,
  productId: string,
  variantId: string,
) {
  await ctx.db
    .deleteFrom('catalog.variant')
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', variantId)
    .execute();
  emitVariant(ctx, catalogEventNames.variantRemoved, productId, variantId);
}

/** Moves a variant to new option values and position, renaming it. */
async function placeVariant(
  ctx: CatalogContext,
  productName: string,
  variant: VariantRow,
  values: OptionValues,
  position: number,
  now: Date,
) {
  const name = variantName(productName, values);
  if (
    variant.option1 === values[0] &&
    variant.option2 === values[1] &&
    variant.position === position &&
    variant.name === name
  )
    return;
  await ctx.db
    .updateTable('catalog.variant')
    .set({
      ...optionColumns(values),
      name,
      position,
      revision: variant.revision + 1,
      updated_at: now,
    })
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', variant.id)
    .execute();
  emitVariant(
    ctx,
    catalogEventNames.variantUpdated,
    variant.product_id,
    variant.id,
  );
}

/** A variant and its product, locked product first like every catalog write. */
async function lockVariant(ctx: CatalogContext, variantId: string) {
  const found = await ctx.db
    .selectFrom('catalog.variant')
    .select('product_id')
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', variantId)
    .executeTakeFirst();
  if (!found) return undefined;
  const current = await lockProduct(ctx, found.product_id);
  const variant = await ctx.db
    .selectFrom('catalog.variant')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', variantId)
    .forUpdate()
    .executeTakeFirst();
  return current && variant ? { product: current.product, variant } : undefined;
}

export const setProductOptions = defineCommand<
  SetProductOptionsInput,
  SetProductOptionsOutput,
  DB
>({
  name: catalogCommandNames.setProductOptions,
  permission: catalogPermissions.edit,
  input: setProductOptionsInput,
  output: setProductOptionsOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  // Taking a value out removes the variants holding it.
  destructive: true,
  emits: [
    catalogEventNames.productUpdated,
    catalogEventNames.variantCreated,
    catalogEventNames.variantUpdated,
    catalogEventNames.variantRemoved,
  ],
  audit: { input: ['productId'], output: ['productId', 'snapshotId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreProductOptions,
        input: { productId: output.productId, snapshotId: output.snapshotId },
      },
    ],
  },
  async handler(ctx, input) {
    const current = await lockProduct(ctx, input.productId);
    if (!current)
      return ctx.reject(catalogRejections.productNotFound, ['productId']);
    const { product } = current;
    const variants = await lockVariants(ctx, product.id);
    const existing = variants.map((variant) => ({
      id: variant.id,
      values: variantValues(variant),
      position: variant.position,
    }));
    const plan = planOptions(
      currentOptions([product.option1_name, product.option2_name], existing),
      existing,
      input.options,
    );
    for (const id of plan.remove) await assertVariantUnused(ctx, id, 'options');
    const snapshotId = await saveSnapshot(ctx, product, current.variant);
    await saveVariantSnapshots(ctx, snapshotId, variants);
    const now = ctx.now();
    await ctx.db
      .updateTable('catalog.product')
      .set({
        option1_name: input.options[0]?.name ?? null,
        option2_name: input.options[1]?.name ?? null,
        option_mode: input.options.length ? 'options' : 'single',
        revision: product.revision + 1,
        updated_at: now,
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', product.id)
      .execute();
    for (const id of plan.remove) await deleteVariant(ctx, product.id, id);
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    const order: { id: string; position: number }[] = [];
    for (const keep of plan.keep) {
      const variant = byId.get(keep.id);
      if (!variant) throw new Error('Planned variant missing');
      await placeVariant(
        ctx,
        product.name,
        variant,
        keep.values,
        keep.position,
        now,
      );
      order.push(keep);
    }
    for (const create of plan.create) {
      const template = byId.get(create.template);
      if (!template) throw new Error('Template variant missing');
      const id = ctx.newId();
      // A new variant has its own codes (none yet) and the template's prices.
      await ctx.db
        .insertInto('catalog.variant')
        .values({
          workspace_id: ctx.workspaceId,
          id,
          product_id: product.id,
          name: variantName(product.name, create.values),
          ...optionColumns(create.values),
          position: create.position,
          status: 'selling',
          ...variantColumns({
            sku: null,
            barcode: null,
            price: money(template.price),
            cost: money(template.cost),
            track_stock: template.track_stock,
            allow_backorder: template.allow_backorder,
          }),
          revision: 1,
          created_at: now,
          updated_at: now,
        })
        .execute();
      emitVariant(ctx, catalogEventNames.variantCreated, product.id, id);
      order.push({ id, position: create.position });
    }
    await syncProduct(ctx, product.id, now);
    emitProduct(ctx, product.id);
    return {
      productId: product.id,
      snapshotId,
      variantIds: order
        .sort((a, b) => a.position - b.position)
        .map((entry) => entry.id),
    };
  },
});

export const restoreProductOptions = defineCommand<
  RestoreProductOptionsInput,
  RestoreProductOptionsOutput,
  DB
>({
  name: catalogCommandNames.restoreProductOptions,
  permission: catalogPermissions.edit,
  input: restoreProductOptionsInput,
  output: restoreProductOptionsOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [
    catalogEventNames.productUpdated,
    catalogEventNames.variantCreated,
    catalogEventNames.variantUpdated,
    catalogEventNames.variantRemoved,
  ],
  audit: {
    input: ['productId', 'snapshotId'],
    output: ['productId', 'snapshotId'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreProductOptions,
        input: { productId: output.productId, snapshotId: output.snapshotId },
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
    const saved = await ctx.db
      .selectFrom('catalog.variant_snapshot')
      .selectAll()
      .where('workspace_id', '=', ctx.workspaceId)
      .where('snapshot_id', '=', input.snapshotId)
      .orderBy('position')
      .execute();
    const current = await lockProduct(ctx, input.productId);
    if (!current)
      return ctx.reject(catalogRejections.productNotFound, ['productId']);
    const { product } = current;
    const variants = await lockVariants(ctx, product.id);
    const kept = new Set(saved.map((row) => row.variant_id));
    // AC7: a variant made by the change and used since blocks the undo.
    const extra = variants.filter((variant) => !kept.has(variant.id));
    for (const variant of extra) await assertVariantUnused(ctx, variant.id);
    const snapshotId = await saveSnapshot(ctx, product, current.variant);
    await saveVariantSnapshots(ctx, snapshotId, variants);
    const now = ctx.now();
    await ctx.db
      .updateTable('catalog.product')
      .set({
        option1_name: snapshot.option1_name,
        option2_name: snapshot.option2_name,
        option_mode: snapshot.option1_name === null ? 'single' : 'options',
        revision: product.revision + 1,
        updated_at: now,
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', product.id)
      .execute();
    for (const variant of extra)
      await deleteVariant(ctx, product.id, variant.id);
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    for (const row of saved) {
      const values: OptionValues = [row.option1, row.option2];
      const variant = byId.get(row.variant_id);
      if (variant) {
        await placeVariant(
          ctx,
          product.name,
          variant,
          values,
          row.position,
          now,
        );
        continue;
      }
      // Removed by the change: back under the same ID with its own values.
      if (row.sku)
        await assertCodeAvailable(ctx, 'sku', row.sku, row.variant_id);
      if (row.barcode)
        await assertCodeAvailable(ctx, 'barcode', row.barcode, row.variant_id);
      await ctx.db
        .insertInto('catalog.variant')
        .values({
          workspace_id: ctx.workspaceId,
          id: row.variant_id,
          product_id: product.id,
          name: variantName(product.name, values),
          ...optionColumns(values),
          position: row.position,
          status: row.status,
          ...variantColumns(savedValues(row)),
          revision: row.revision + 1,
          created_at: row.variant_created_at,
          updated_at: now,
        })
        .execute();
      emitVariant(
        ctx,
        catalogEventNames.variantCreated,
        product.id,
        row.variant_id,
      );
    }
    await syncProduct(ctx, product.id, now);
    emitProduct(ctx, product.id);
    return { productId: product.id, snapshotId };
  },
});

const savedValues = (row: {
  sku: string | null;
  barcode: string | null;
  price: string | number;
  cost: string | number | null;
  track_stock: boolean;
  allow_backorder: boolean;
}): VariantValues => ({
  sku: row.sku,
  barcode: row.barcode,
  price: money(row.price),
  cost: money(row.cost),
  track_stock: row.track_stock,
  allow_backorder: row.allow_backorder,
});

/** Writes the values of one variant and keeps the product row in step. */
async function writeVariant(
  ctx: CatalogContext,
  variant: VariantRow,
  values: VariantValues,
  status: string,
  now: Date,
) {
  await ctx.db
    .updateTable('catalog.variant')
    .set({
      ...variantColumns(values),
      status,
      revision: variant.revision + 1,
      updated_at: now,
    })
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', variant.id)
    .execute();
  emitVariant(
    ctx,
    catalogEventNames.variantUpdated,
    variant.product_id,
    variant.id,
  );
  if (values.track_stock !== variant.track_stock)
    ctx.emit(
      catalogEventNames.variantTrackingChanged,
      {
        productId: variant.product_id,
        variantId: variant.id,
        trackStock: values.track_stock,
      },
      productRef(variant.product_id),
    );
  if (await syncProduct(ctx, variant.product_id, now))
    emitProduct(ctx, variant.product_id);
}

export const updateVariant = defineCommand<
  UpdateVariantInput,
  UpdateVariantOutput,
  DB
>({
  name: catalogCommandNames.updateVariant,
  permission: catalogPermissions.edit,
  input: updateVariantInput,
  output: updateVariantOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [
    catalogEventNames.variantUpdated,
    catalogEventNames.variantTrackingChanged,
    catalogEventNames.productUpdated,
  ],
  audit: {
    input: ['variantId'],
    output: ['productId', 'variantId', 'snapshotId'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreVariant,
        input: { variantId: output.variantId, snapshotId: output.snapshotId },
      },
    ],
  },
  async handler(ctx, input) {
    const found = await lockVariant(ctx, input.variantId);
    if (!found)
      return ctx.reject(catalogRejections.variantNotFound, ['variantId']);
    const { variant } = found;
    const pick = <T>(next: T | undefined, previous: T): T =>
      next === undefined ? previous : next;
    const values: VariantValues = {
      sku: pick(input.sku, variant.sku),
      barcode: pick(input.barcode, variant.barcode),
      price: pick(input.price, money(variant.price)),
      cost: pick(input.cost, money(variant.cost)),
      track_stock: pick(input.trackStock, variant.track_stock),
      allow_backorder: pick(input.allowBackorder, variant.allow_backorder),
    };
    // AC2: codes stay unique in the workspace, SKU without case (#240).
    if (values.sku && values.sku !== variant.sku)
      await assertCodeAvailable(ctx, 'sku', values.sku, variant.id);
    if (values.barcode && values.barcode !== variant.barcode)
      await assertCodeAvailable(ctx, 'barcode', values.barcode, variant.id);
    const snapshotId = ctx.newId();
    await saveVariantSnapshots(ctx, snapshotId, [variant]);
    await writeVariant(
      ctx,
      variant,
      values,
      input.status ?? variant.status,
      ctx.now(),
    );
    return { productId: variant.product_id, variantId: variant.id, snapshotId };
  },
});

export const removeVariant = defineCommand<
  RemoveVariantInput,
  RemoveVariantOutput,
  DB
>({
  name: catalogCommandNames.removeVariant,
  permission: catalogPermissions.edit,
  input: removeVariantInput,
  output: removeVariantOutput,
  // Also the inverse of bringing a removed variant back.
  sources: ['admin', 'agent', 'undo'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  destructive: true,
  emits: [catalogEventNames.variantRemoved, catalogEventNames.productUpdated],
  audit: {
    input: ['variantId'],
    output: ['productId', 'variantId', 'snapshotId'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreVariant,
        input: { variantId: output.variantId, snapshotId: output.snapshotId },
      },
    ],
  },
  async handler(ctx, input) {
    const found = await lockVariant(ctx, input.variantId);
    if (!found)
      return ctx.reject(catalogRejections.variantNotFound, ['variantId']);
    const { variant } = found;
    // Orders, stock and receipts always point at a variant (ADR-026 §1).
    const variants = await lockVariants(ctx, variant.product_id);
    if (variants.length <= 1)
      return ctx.reject(catalogRejections.lastVariant, ['variantId']);
    await assertVariantUnused(ctx, variant.id);
    const snapshotId = ctx.newId();
    await saveVariantSnapshots(ctx, snapshotId, [variant]);
    await deleteVariant(ctx, variant.product_id, variant.id);
    await syncProduct(ctx, variant.product_id, ctx.now());
    emitProduct(ctx, variant.product_id);
    return { productId: variant.product_id, variantId: variant.id, snapshotId };
  },
});

export const restoreVariant = defineCommand<
  RestoreVariantInput,
  RestoreVariantOutput,
  DB
>({
  name: catalogCommandNames.restoreVariant,
  permission: catalogPermissions.edit,
  input: restoreVariantInput,
  output: restoreVariantOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [
    catalogEventNames.variantCreated,
    catalogEventNames.variantUpdated,
    catalogEventNames.variantTrackingChanged,
    catalogEventNames.productUpdated,
  ],
  audit: {
    input: ['variantId', 'snapshotId'],
    output: ['productId', 'variantId', 'snapshotId', 'recreated'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) =>
      output.recreated || !output.snapshotId
        ? [
            {
              name: catalogCommandNames.removeVariant,
              input: { variantId: output.variantId },
            },
          ]
        : [
            {
              name: catalogCommandNames.restoreVariant,
              input: {
                variantId: output.variantId,
                snapshotId: output.snapshotId,
              },
            },
          ],
  },
  async handler(ctx, input) {
    const row = await ctx.db
      .selectFrom('catalog.variant_snapshot')
      .selectAll()
      .where('workspace_id', '=', ctx.workspaceId)
      .where('snapshot_id', '=', input.snapshotId)
      .where('variant_id', '=', input.variantId)
      .executeTakeFirst();
    if (!row)
      return ctx.reject(catalogRejections.snapshotNotFound, ['snapshotId']);
    const current = await lockProduct(ctx, row.product_id);
    if (!current)
      return ctx.reject(catalogRejections.productNotFound, ['productId']);
    const variant = await ctx.db
      .selectFrom('catalog.variant')
      .selectAll()
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.variantId)
      .forUpdate()
      .executeTakeFirst();
    const values = savedValues(row);
    if (values.sku && values.sku !== variant?.sku)
      await assertCodeAvailable(ctx, 'sku', values.sku, input.variantId);
    if (values.barcode && values.barcode !== variant?.barcode)
      await assertCodeAvailable(
        ctx,
        'barcode',
        values.barcode,
        input.variantId,
      );
    const now = ctx.now();
    if (variant) {
      const snapshotId = ctx.newId();
      await saveVariantSnapshots(ctx, snapshotId, [variant]);
      await writeVariant(ctx, variant, values, row.status, now);
      return {
        productId: row.product_id,
        variantId: variant.id,
        snapshotId,
        recreated: false,
      };
    }
    // Bringing back a removed variant: its option values must still be free.
    const options: OptionValues = [row.option1, row.option2];
    const keys = options.map((value) =>
      value === null ? null : optionKey(value),
    );
    const taken = (await lockVariants(ctx, row.product_id)).some(
      (other) => other.option1_key === keys[0] && other.option2_key === keys[1],
    );
    if (taken) return ctx.reject('command.undo_conflict');
    await ctx.db
      .insertInto('catalog.variant')
      .values({
        workspace_id: ctx.workspaceId,
        id: input.variantId,
        product_id: row.product_id,
        name: variantName(current.product.name, options),
        ...optionColumns(options),
        position: row.position,
        status: row.status,
        ...variantColumns(values),
        revision: row.revision + 1,
        created_at: row.variant_created_at,
        updated_at: now,
      })
      .execute();
    emitVariant(
      ctx,
      catalogEventNames.variantCreated,
      row.product_id,
      input.variantId,
    );
    if (await syncProduct(ctx, row.product_id, now))
      emitProduct(ctx, row.product_id);
    return {
      productId: row.product_id,
      variantId: input.variantId,
      snapshotId: null,
      recreated: true,
    };
  },
});
