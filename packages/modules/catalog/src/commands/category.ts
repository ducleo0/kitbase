import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  catalogCommandNames,
  catalogEventNames,
  catalogPermissions,
  catalogRejections,
  createCategoryInput,
  createCategoryOutput,
  restoreCategoryInput,
  restoreCategoryOutput,
  revertCategoryCreationInput,
  revertCategoryCreationOutput,
  updateCategoryInput,
  updateCategoryOutput,
  type CreateCategoryInput,
  type CreateCategoryOutput,
  type RestoreCategoryInput,
  type RestoreCategoryOutput,
  type RevertCategoryCreationInput,
  type RevertCategoryCreationOutput,
  type UpdateCategoryInput,
  type UpdateCategoryOutput,
} from '../contract.js';
import { foldKey } from '../fields.js';
import {
  assertCategoryNameAvailable,
  categoryRef,
  lockCategory,
  type CatalogContext,
} from './shared.js';

const iso = (value: Date | string) => new Date(value).toISOString();

export const createCategory = defineCommand<
  CreateCategoryInput,
  CreateCategoryOutput,
  DB
>({
  name: catalogCommandNames.createCategory,
  permission: catalogPermissions.edit,
  input: createCategoryInput,
  output: createCategoryOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [catalogEventNames.categoryCreated],
  audit: { output: ['categoryId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.revertCategoryCreation,
        input: { categoryId: output.categoryId },
      },
    ],
  },
  async handler(ctx, input) {
    const categoryId = ctx.newId();
    const nameKey = foldKey(input.name);
    await assertCategoryNameAvailable(ctx, nameKey, categoryId);
    const now = ctx.now();
    await ctx.db
      .insertInto('catalog.category')
      .values({
        workspace_id: ctx.workspaceId,
        id: categoryId,
        name: input.name,
        name_key: nameKey,
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    ctx.emit(
      catalogEventNames.categoryCreated,
      { categoryId },
      categoryRef(categoryId),
    );
    return { categoryId };
  },
});

async function rename(
  ctx: CatalogContext,
  categoryId: string,
  name: string,
): Promise<{ previousName: string; createdAt: string } | undefined> {
  const current = await lockCategory(ctx, categoryId);
  if (!current) return undefined;
  const nameKey = foldKey(name);
  if (nameKey !== current.name_key)
    await assertCategoryNameAvailable(ctx, nameKey, categoryId);
  await ctx.db
    .updateTable('catalog.category')
    .set({
      name,
      name_key: nameKey,
      revision: current.revision + 1,
      updated_at: ctx.now(),
    })
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', categoryId)
    .execute();
  ctx.emit(
    catalogEventNames.categoryUpdated,
    { categoryId },
    categoryRef(categoryId),
  );
  return { previousName: current.name, createdAt: iso(current.created_at) };
}

export const updateCategory = defineCommand<
  UpdateCategoryInput,
  UpdateCategoryOutput,
  DB
>({
  name: catalogCommandNames.updateCategory,
  permission: catalogPermissions.edit,
  input: updateCategoryInput,
  output: updateCategoryOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [catalogEventNames.categoryUpdated],
  audit: {
    input: ['categoryId'],
    output: ['categoryId', 'previousName', 'createdAt'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreCategory,
        input: {
          categoryId: output.categoryId,
          name: output.previousName,
          createdAt: output.createdAt,
        },
      },
    ],
  },
  async handler(ctx, input) {
    const current = await lockCategory(ctx, input.categoryId);
    const renamed = current
      ? await rename(ctx, input.categoryId, input.name ?? current.name)
      : undefined;
    if (!renamed)
      return ctx.reject(catalogRejections.categoryNotFound, ['categoryId']);
    return { categoryId: input.categoryId, ...renamed };
  },
});

// Inverse commands (ADR-002 §8): internal, only reachable from an undo batch.
export const restoreCategory = defineCommand<
  RestoreCategoryInput,
  RestoreCategoryOutput,
  DB
>({
  name: catalogCommandNames.restoreCategory,
  permission: catalogPermissions.edit,
  input: restoreCategoryInput,
  output: restoreCategoryOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [catalogEventNames.categoryCreated, catalogEventNames.categoryUpdated],
  audit: {
    input: ['categoryId', 'name', 'createdAt'],
    output: ['categoryId', 'previousName', 'createdAt', 'recreated'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) =>
      output.recreated || output.previousName === null
        ? [
            {
              name: catalogCommandNames.revertCategoryCreation,
              input: { categoryId: output.categoryId },
            },
          ]
        : [
            {
              name: catalogCommandNames.restoreCategory,
              input: {
                categoryId: output.categoryId,
                name: output.previousName,
                createdAt: output.createdAt,
              },
            },
          ],
  },
  async handler(ctx, input) {
    const renamed = await rename(ctx, input.categoryId, input.name);
    if (renamed)
      return { categoryId: input.categoryId, ...renamed, recreated: false };
    // Undoing an undone creation: bring the group back under the same ID.
    const nameKey = foldKey(input.name);
    await assertCategoryNameAvailable(ctx, nameKey, input.categoryId);
    await ctx.db
      .insertInto('catalog.category')
      .values({
        workspace_id: ctx.workspaceId,
        id: input.categoryId,
        name: input.name,
        name_key: nameKey,
        revision: 1,
        created_at: input.createdAt,
        updated_at: ctx.now(),
      })
      .execute();
    ctx.emit(
      catalogEventNames.categoryCreated,
      { categoryId: input.categoryId },
      categoryRef(input.categoryId),
    );
    return {
      categoryId: input.categoryId,
      previousName: null,
      createdAt: input.createdAt,
      recreated: true,
    };
  },
});

export const revertCategoryCreation = defineCommand<
  RevertCategoryCreationInput,
  RevertCategoryCreationOutput,
  DB
>({
  name: catalogCommandNames.revertCategoryCreation,
  permission: catalogPermissions.edit,
  input: revertCategoryCreationInput,
  output: revertCategoryCreationOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [catalogEventNames.categoryRemoved],
  audit: {
    input: ['categoryId'],
    output: ['categoryId', 'name', 'createdAt'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: catalogCommandNames.restoreCategory,
        input: {
          categoryId: output.categoryId,
          name: output.name,
          createdAt: output.createdAt,
        },
      },
    ],
  },
  async handler(ctx, input) {
    const current = await lockCategory(ctx, input.categoryId);
    if (!current)
      return ctx.reject(catalogRejections.categoryNotFound, ['categoryId']);
    // ADR-018 §4: products (or any later module) still pointing here block it.
    const referencedBy = await ctx.references({
      table: 'catalog.category',
      id: current.id,
    });
    if (referencedBy.length)
      return ctx.reject(catalogRejections.categoryInUse, undefined, {
        referencedBy,
      });
    await ctx.db
      .deleteFrom('catalog.category')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(
      catalogEventNames.categoryRemoved,
      { categoryId: current.id },
      categoryRef(current.id),
    );
    return {
      categoryId: current.id,
      name: current.name,
      createdAt: iso(current.created_at),
    };
  },
});
