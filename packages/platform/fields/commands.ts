// Commands that manage workspace custom field definitions (ADR-021 §6, §7;
// ADR-025 §1, §3.2). Values are written by each module's own commands later.
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { defineCommand, type CommandContext } from '../../sdk/src/command.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import {
  createOptions,
  CUSTOM_FIELD_KINDS,
  CUSTOM_FIELD_LIMIT,
  customFieldCodes,
  defineInputSchema,
  keyBase,
  OPTION_KINDS,
  reorderInputSchema,
  restoreOptions,
  revertOrderInputSchema,
  storedOptionsSchema,
  uniqueKey,
  updateInputSchema,
  updateOptions,
  type StoredOption,
} from './definition.js';
import { relationTargetOf } from './relation.js';

export const customFieldPermission = 'platform.manage_custom_fields';
export const customFieldAggregateType = 'custom_field';
const knownKinds: ReadonlySet<string> = new Set(CUSTOM_FIELD_KINDS);
export const customFieldCommandNames = {
  define: 'platform.define_custom_field',
  update: 'platform.update_custom_field',
  archive: 'platform.archive_custom_field',
  restore: 'platform.restore_custom_field',
  revertUpdate: 'platform.revert_custom_field_update',
  reorder: 'platform.reorder_custom_fields',
  revertOrder: 'platform.revert_custom_field_order',
} as const;
export const customFieldEventNames = {
  defined: 'platform.custom_field_defined',
  updated: 'platform.custom_field_updated',
  archived: 'platform.custom_field_archived',
  restored: 'platform.custom_field_restored',
} as const;

// ADR-021 §7, ADR-025 §3.2: never the label (business information).
const eventPayload = z.strictObject({
  fieldId: z.uuid(),
  entity: z.string(),
  key: z.string(),
  kind: z.string(),
  pii: z.boolean(),
  scale: z.number().int().optional(),
  target: z.string().optional(),
  multiple: z.boolean().optional(),
});
export const customFieldEvents = Object.values(customFieldEventNames).map(
  (type) => ({
    type,
    version: 1,
    aggregateType: customFieldAggregateType,
    payload: eventPayload,
  }),
);

/** Modules active for the workspace, read under the lifecycle lock. */
export type ActiveModules = <Database>(
  db: Transaction<Database>,
  workspaceId: string,
) => Promise<readonly ModuleManifest[]>;

type Context = CommandContext<unknown>;
interface FieldRow {
  id: string;
  entity: string;
  key: string;
  kind: string;
  label: string;
  pii: boolean;
  enum_values: StoredOption[] | null;
  scale: number | null;
  target: string | null;
  multiple: boolean | null;
  position: number;
  status: 'active' | 'archived';
  revision: number;
}

const fieldId = z.strictObject({ fieldId: z.uuid() });

/** ADR-021 §6: snapshots saved by one reorder run are referenced by id. */
function snapshotIdsFrom(
  changes: readonly {
    table: string;
    rowId: string;
    op: 'insert' | 'update' | 'delete';
  }[],
): string[] {
  return changes
    .filter(
      (change) =>
        change.table === 'platform.custom_field_snapshot' &&
        change.op === 'insert',
    )
    .map((change) => change.rowId);
}
const snapshotRef = z.strictObject({
  fieldId: z.uuid(),
  snapshotId: z.uuid(),
});
const base = {
  permission: customFieldPermission,
  visibility: 'public' as const,
  risk: 'write' as const,
};

/** Owner-only (ADR-021 §6): recheck the live membership under the command. */
async function authorize(ctx: Context) {
  if (
    ctx.actor.kind !== 'user' ||
    !ctx.actor.permissions.has(customFieldPermission)
  )
    ctx.reject('workspace.forbidden');
  const owner =
    await sql`select 1 from identity.member where workspace_id=${ctx.workspaceId} and account_id=${ctx.actor.accountId} and role='owner' and status='active'`.execute(
      ctx.db,
    );
  if (!owner.rows.length) ctx.reject('workspace.forbidden');
}

function table(modules: readonly ModuleManifest[], entity: string) {
  const [moduleId, name] = entity.split('.');
  return modules.find((module) => module.id === moduleId)?.tables[name ?? ''];
}

/** The entity must be a table declaring `custom` of a module active now. */
async function assertEntity(
  ctx: Context,
  activeModules: ActiveModules,
  entity: string,
  path: string,
) {
  const modules = await activeModules(ctx.db, ctx.workspaceId);
  if (!table(modules, entity)?.custom)
    ctx.reject(customFieldCodes.entityUnavailable, [path]);
  return modules;
}

/** Serializes the limit check and key generation of one entity. */
async function lockEntity(ctx: Context, entity: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`platform.custom_field:${ctx.workspaceId}:${entity}`}, 0))`.execute(
    ctx.db,
  );
}

async function activeCount(ctx: Context, entity: string) {
  const result = await sql<{
    count: string;
  }>`select count(*) as count from platform.custom_field where workspace_id=${ctx.workspaceId} and entity=${entity} and status='active'`.execute(
    ctx.db,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function lockField(ctx: Context, id: string): Promise<FieldRow> {
  const result =
    await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${ctx.workspaceId} and id=${id} for update`.execute(
      ctx.db,
    );
  const row = result.rows[0];
  if (!row) return ctx.reject(customFieldCodes.notFound, ['fieldId']);
  return row;
}

async function saveSnapshot(ctx: Context, row: FieldRow): Promise<string> {
  const id = ctx.newId();
  await sql`insert into platform.custom_field_snapshot(workspace_id,id,field_id,revision,label,pii,enum_values,position,created_at) values (${ctx.workspaceId},${id},${row.id},${row.revision},${row.label},${row.pii},${row.enum_values === null ? null : JSON.stringify(row.enum_values)}::jsonb,${row.position},${ctx.now()})`.execute(
    ctx.db,
  );
  return id;
}

function emit(ctx: Context, type: string, row: FieldRow) {
  ctx.emit(
    type,
    {
      fieldId: row.id,
      entity: row.entity,
      key: row.key,
      kind: row.kind,
      pii: row.pii,
      ...(row.scale === null ? {} : { scale: row.scale }),
      ...(row.target === null ? {} : { target: row.target }),
      ...(row.multiple === null ? {} : { multiple: row.multiple }),
    },
    { type: customFieldAggregateType, id: row.id },
  );
}

async function setStatus(
  ctx: Context,
  row: FieldRow,
  status: FieldRow['status'],
) {
  await sql`update platform.custom_field set status=${status},revision=${row.revision + 1},updated_at=${ctx.now()} where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(
    ctx.db,
  );
}

async function writeEditable(
  ctx: Context,
  row: FieldRow,
  values: Pick<FieldRow, 'label' | 'pii' | 'position' | 'enum_values'>,
) {
  await sql`update platform.custom_field set label=${values.label},pii=${values.pii},position=${values.position},enum_values=${values.enum_values === null ? null : JSON.stringify(values.enum_values)}::jsonb,revision=${row.revision + 1},updated_at=${ctx.now()} where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(
    ctx.db,
  );
}

/**
 * Commands are built by the composition root, which supplies the module
 * activity reader (registry access); the manifest declares them with a
 * placeholder, like the module lifecycle commands.
 */
export function createCustomFieldCommands(activeModules: ActiveModules) {
  const define = defineCommand({
    ...base,
    name: customFieldCommandNames.define,
    input: defineInputSchema,
    output: z.strictObject({ fieldId: z.uuid(), key: z.string() }),
    sources: ['admin', 'agent'],
    agent: 'propose',
    // Labels and option names are workspace data: never in the journal.
    audit: {
      input: ['entity', 'kind', 'pii', 'scale', 'target', 'multiple'],
      output: ['fieldId', 'key'],
    },
    emits: [customFieldEventNames.defined],
    inverse: {
      kind: 'command',
      build: ({ output }) => [
        {
          name: customFieldCommandNames.archive,
          input: { fieldId: output.fieldId },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      const modules = await assertEntity(
        ctx,
        activeModules,
        input.entity,
        'entity',
      );
      // ADR-025 §3.2: a table declaring `relationTarget` of a module active now.
      if (input.kind === 'relation' && !relationTargetOf(modules, input.target))
        ctx.reject(customFieldCodes.targetUnavailable, ['target']);
      await lockEntity(ctx, input.entity);
      const existing = await sql<{
        key: string;
        status: string;
        position: number;
      }>`select key,status,position from platform.custom_field where workspace_id=${ctx.workspaceId} and entity=${input.entity}`.execute(
        ctx.db,
      );
      if (
        existing.rows.filter((row) => row.status === 'active').length >=
        CUSTOM_FIELD_LIMIT
      )
        ctx.reject(customFieldCodes.limitReached, ['entity']);
      const key = uniqueKey(
        keyBase(input.label),
        new Set(existing.rows.map((row) => row.key)),
      );
      const row: FieldRow = {
        id: ctx.newId(),
        entity: input.entity,
        key,
        kind: input.kind,
        label: input.label,
        pii: input.pii,
        enum_values: OPTION_KINDS.has(input.kind)
          ? createOptions(input.enumValues ?? [])
          : null,
        scale: input.kind === 'number' ? (input.scale ?? null) : null,
        target: input.kind === 'relation' ? (input.target ?? null) : null,
        multiple: input.kind === 'relation' ? (input.multiple ?? null) : null,
        position: Math.max(-1, ...existing.rows.map((r) => r.position)) + 1,
        status: 'active',
        revision: 1,
      };
      const now = ctx.now();
      await sql`insert into platform.custom_field(workspace_id,id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision,created_at,updated_at) values (${ctx.workspaceId},${row.id},${row.entity},${row.key},${row.kind},${row.label},${row.pii},${row.enum_values === null ? null : JSON.stringify(row.enum_values)}::jsonb,${row.scale},${row.target},${row.multiple},${row.position},'active',1,${now},${now})`.execute(
        ctx.db,
      );
      emit(ctx, customFieldEventNames.defined, row);
      return { fieldId: row.id, key: row.key };
    },
  });

  const update = defineCommand({
    ...base,
    name: customFieldCommandNames.update,
    input: updateInputSchema,
    output: z.strictObject({ fieldId: z.uuid(), snapshotId: z.uuid() }),
    sources: ['admin', 'agent'],
    agent: 'propose',
    audit: {
      input: ['fieldId', 'pii', 'position'],
      output: ['fieldId', 'snapshotId'],
    },
    emits: [customFieldEventNames.updated],
    inverse: {
      kind: 'command',
      build: ({ output }) => [
        {
          name: customFieldCommandNames.revertUpdate,
          input: { fieldId: output.fieldId, snapshotId: output.snapshotId },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      const row = await lockField(ctx, input.fieldId);
      await assertEntity(ctx, activeModules, row.entity, 'fieldId');
      if (row.status !== 'active')
        ctx.reject(customFieldCodes.archived, ['fieldId']);
      let options = row.enum_values;
      if (input.enumValues) {
        if (!OPTION_KINDS.has(row.kind) || !row.enum_values)
          return ctx.reject(customFieldCodes.optionsNotAllowed, ['enumValues']);
        const result = updateOptions(
          storedOptionsSchema.parse(row.enum_values),
          input.enumValues,
        );
        if (!result.ok) return ctx.reject(result.code, ['enumValues']);
        options = result.options;
      }
      const snapshotId = await saveSnapshot(ctx, row);
      const next = {
        label: input.label ?? row.label,
        pii: input.pii ?? row.pii,
        position: input.position ?? row.position,
        enum_values: options,
      };
      await writeEditable(ctx, row, next);
      emit(ctx, customFieldEventNames.updated, { ...row, ...next });
      return { fieldId: row.id, snapshotId };
    },
  });

  // ADR-021 §6 "Chính nó với giá trị từ snapshot": the inverse of an update
  // reapplies the editable values saved before it. Internal, undo only, so
  // labels never travel through the journal.
  const revertUpdate = defineCommand({
    ...base,
    name: customFieldCommandNames.revertUpdate,
    visibility: 'internal',
    input: snapshotRef,
    output: z.strictObject({ fieldId: z.uuid(), snapshotId: z.uuid() }),
    sources: ['undo'],
    agent: 'forbidden',
    audit: {
      input: ['fieldId', 'snapshotId'],
      output: ['fieldId', 'snapshotId'],
    },
    emits: [customFieldEventNames.updated],
    inverse: {
      kind: 'command',
      build: ({ output }) => [
        {
          name: customFieldCommandNames.revertUpdate,
          input: { fieldId: output.fieldId, snapshotId: output.snapshotId },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      const snapshot = (
        await sql<
          Pick<FieldRow, 'label' | 'pii' | 'position' | 'enum_values'>
        >`select label,pii,position,enum_values from platform.custom_field_snapshot where workspace_id=${ctx.workspaceId} and id=${input.snapshotId} and field_id=${input.fieldId}`.execute(
          ctx.db,
        )
      ).rows[0];
      if (!snapshot)
        return ctx.reject(customFieldCodes.snapshotNotFound, ['snapshotId']);
      const row = await lockField(ctx, input.fieldId);
      await assertEntity(ctx, activeModules, row.entity, 'fieldId');
      const snapshotId = await saveSnapshot(ctx, row);
      const next = {
        label: snapshot.label,
        pii: snapshot.pii,
        position: snapshot.position,
        enum_values:
          snapshot.enum_values && row.enum_values
            ? restoreOptions(
                storedOptionsSchema.parse(snapshot.enum_values),
                storedOptionsSchema.parse(row.enum_values),
              )
            : row.enum_values,
      };
      await writeEditable(ctx, row, next);
      emit(ctx, customFieldEventNames.updated, { ...row, ...next });
      return { fieldId: row.id, snapshotId };
    },
  });

  const archive = defineCommand({
    ...base,
    name: customFieldCommandNames.archive,
    input: fieldId,
    output: fieldId,
    sources: ['admin', 'agent', 'undo'],
    agent: 'propose',
    audit: { input: ['fieldId'], output: ['fieldId'] },
    emits: [customFieldEventNames.archived],
    inverse: {
      kind: 'command',
      build: ({ output }) => [
        {
          name: customFieldCommandNames.restore,
          input: { fieldId: output.fieldId },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      const row = await lockField(ctx, input.fieldId);
      await assertEntity(ctx, activeModules, row.entity, 'fieldId');
      if (row.status !== 'active')
        ctx.reject(customFieldCodes.archived, ['fieldId']);
      await setStatus(ctx, row, 'archived');
      emit(ctx, customFieldEventNames.archived, row);
      return { fieldId: row.id };
    },
  });

  const restore = defineCommand({
    ...base,
    name: customFieldCommandNames.restore,
    input: fieldId,
    output: fieldId,
    sources: ['admin', 'agent', 'undo'],
    agent: 'propose',
    audit: { input: ['fieldId'], output: ['fieldId'] },
    emits: [customFieldEventNames.restored],
    inverse: {
      kind: 'command',
      build: ({ output }) => [
        {
          name: customFieldCommandNames.archive,
          input: { fieldId: output.fieldId },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      const row = await lockField(ctx, input.fieldId);
      await assertEntity(ctx, activeModules, row.entity, 'fieldId');
      if (row.status !== 'archived')
        ctx.reject(customFieldCodes.notArchived, ['fieldId']);
      await lockEntity(ctx, row.entity);
      if ((await activeCount(ctx, row.entity)) >= CUSTOM_FIELD_LIMIT)
        ctx.reject(customFieldCodes.limitReached, ['fieldId']);
      await setStatus(ctx, row, 'active');
      emit(ctx, customFieldEventNames.restored, row);
      return { fieldId: row.id };
    },
  });

  // ADR-021 §6 "Đổi thứ tự trường": reorder the whole active list of one
  // entity in one run, checking the caller's expected list under the locks.
  const reorder = defineCommand({
    ...base,
    name: customFieldCommandNames.reorder,
    input: reorderInputSchema,
    output: z.strictObject({ entity: z.string() }),
    sources: ['admin', 'agent'],
    agent: 'propose',
    audit: { input: ['entity'], output: ['entity'] },
    emits: [customFieldEventNames.updated],
    inverse: {
      kind: 'command',
      build: ({ changes }) => [
        {
          name: customFieldCommandNames.revertOrder,
          input: { snapshotIds: snapshotIdsFrom(changes) },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      // Lock order (ADR-021 §6): active rows by id, then the module lifecycle
      // and entity locks, and only then re-read the list.
      await sql`select id from platform.custom_field where workspace_id=${ctx.workspaceId} and entity=${input.entity} and status='active' order by id for update`.execute(
        ctx.db,
      );
      await assertEntity(ctx, activeModules, input.entity, 'entity');
      await lockEntity(ctx, input.entity);
      const rows = (
        await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${ctx.workspaceId} and entity=${input.entity} and status='active' order by position, key`.execute(
          ctx.db,
        )
      ).rows.filter((row) => knownKinds.has(row.kind));
      if (
        rows.length !== input.expectedFieldIds.length ||
        rows.some((row, index) => row.id !== input.expectedFieldIds[index])
      )
        return ctx.reject(customFieldCodes.orderChanged, ['expectedFieldIds']);
      // Swap places without renumbering from 0: q0 = p0, qi = max(pi, q(i-1)+1).
      const targets: number[] = [];
      for (const [index, row] of rows.entries()) {
        const previous = targets[index - 1];
        targets.push(
          previous === undefined
            ? row.position
            : Math.max(row.position, previous + 1),
        );
      }
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const [index, id] of input.fieldIds.entries()) {
        const row = byId.get(id);
        const position = targets[index];
        if (!row || position === undefined || position === row.position)
          continue;
        await saveSnapshot(ctx, row);
        await sql`update platform.custom_field set position=${position}, revision=${row.revision + 1}, updated_at=${ctx.now()} where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(
          ctx.db,
        );
        emit(ctx, customFieldEventNames.updated, { ...row, position });
      }
      return { entity: input.entity };
    },
  });

  // Inverse of a reorder: internal, undo only. Puts back the saved positions
  // of the moved rows, saving new snapshots so it is its own inverse.
  const revertOrder = defineCommand({
    ...base,
    name: customFieldCommandNames.revertOrder,
    visibility: 'internal',
    input: revertOrderInputSchema,
    output: z.strictObject({ entity: z.string() }),
    sources: ['undo'],
    agent: 'forbidden',
    audit: { input: ['snapshotIds'], output: ['entity'] },
    emits: [customFieldEventNames.updated],
    inverse: {
      kind: 'command',
      build: ({ changes }) => [
        {
          name: customFieldCommandNames.revertOrder,
          input: { snapshotIds: snapshotIdsFrom(changes) },
        },
      ],
    },
    async handler(ctx: Context, input) {
      await authorize(ctx);
      const snapshotIds = [...new Set(input.snapshotIds)];
      const snapshots = (
        await sql<{
          id: string;
          field_id: string;
          position: number;
          entity: string;
        }>`select s.id, s.field_id, s.position, f.entity from platform.custom_field_snapshot s join platform.custom_field f on f.workspace_id = s.workspace_id and f.id = s.field_id where s.workspace_id=${ctx.workspaceId} and s.id in (${sql.join(snapshotIds)}) order by s.id`.execute(
          ctx.db,
        )
      ).rows;
      if (snapshots.length !== snapshotIds.length)
        return ctx.reject(customFieldCodes.snapshotNotFound, ['snapshotIds']);
      const entity = snapshots[0]?.entity;
      if (!entity || snapshots.some((row) => row.entity !== entity))
        return ctx.reject(customFieldCodes.snapshotNotFound, ['snapshotIds']);
      const restored = new Map<string, number>();
      for (const snapshot of snapshots)
        if (!restored.has(snapshot.field_id))
          restored.set(snapshot.field_id, snapshot.position);
      const rows = (
        await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${ctx.workspaceId} and id in (${sql.join([...restored.keys()])}) order by id for update`.execute(
          ctx.db,
        )
      ).rows;
      await assertEntity(ctx, activeModules, entity, 'snapshotIds');
      await lockEntity(ctx, entity);
      for (const row of rows) {
        const position = restored.get(row.id);
        if (position === undefined || position === row.position) continue;
        await saveSnapshot(ctx, row);
        await sql`update platform.custom_field set position=${position}, revision=${row.revision + 1}, updated_at=${ctx.now()} where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(
          ctx.db,
        );
        emit(ctx, customFieldEventNames.updated, { ...row, position });
      }
      return { entity };
    },
  });

  return [define, update, archive, restore, revertUpdate, reorder, revertOrder];
}

export interface CustomFieldDefinition {
  id: string;
  key: string;
  kind: (typeof CUSTOM_FIELD_KINDS)[number];
  label: string;
  pii: boolean;
  position: number;
  enumValues?: StoredOption[];
  scale?: number;
  target?: string;
  multiple?: boolean;
}
const toDefinition = (row: FieldRow): CustomFieldDefinition => ({
  id: row.id,
  key: row.key,
  kind: row.kind as CustomFieldDefinition['kind'],
  label: row.label,
  pii: row.pii,
  position: row.position,
  ...(row.enum_values
    ? { enumValues: storedOptionsSchema.parse(row.enum_values) }
    : {}),
  ...(row.scale === null ? {} : { scale: row.scale }),
  ...(row.target === null ? {} : { target: row.target }),
  ...(row.multiple === null ? {} : { multiple: row.multiple }),
});

/**
 * Active definitions of one entity in display order: the single source for
 * metadata, reads and writes (S02, S03). Archived fields are absent; a kind
 * this release does not know is skipped (ADR-021 §8.4). RLS applies.
 */
export async function readActiveCustomFields<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  entity: string,
): Promise<CustomFieldDefinition[]> {
  const rows =
    await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${workspaceId} and entity=${entity} and status='active' order by position, key`.execute(
      db,
    );
  return rows.rows.filter((row) => knownKinds.has(row.kind)).map(toDefinition);
}

/**
 * Active definitions of one entity with their `revision`, for list reads
 * (C16-S03): a sort cursor is bound to the revision of its field (ADR-025 §7.2).
 */
export async function readQueryCustomFields<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  entity: string,
): Promise<(CustomFieldDefinition & { revision: number })[]> {
  const rows =
    await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${workspaceId} and entity=${entity} and status='active' order by position, key`.execute(
      db,
    );
  return rows.rows
    .filter((row) => knownKinds.has(row.kind))
    .map((row) => ({ ...toDefinition(row), revision: row.revision }));
}

/**
 * Active definitions of several entities in one statement, keyed by entity,
 * for `platform.get_workspace_schema` (ADR-021 §5). RLS applies.
 */
export async function readCustomFieldsByEntity<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  entities: readonly string[],
): Promise<Map<string, CustomFieldDefinition[]>> {
  const result = new Map<string, CustomFieldDefinition[]>(
    entities.map((entity) => [entity, []]),
  );
  if (!entities.length) return result;
  const rows =
    await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${workspaceId} and entity in (${sql.join(entities)}) and status='active' order by entity, position, key`.execute(
      db,
    );
  for (const row of rows.rows)
    if (knownKinds.has(row.kind))
      result.get(row.entity)?.push(toDefinition(row));
  return result;
}

/**
 * Relation fields of one entity in every status (ADR-025 §3.6): an undo
 * restores the values of archived fields too, so their ids are checked again.
 */
export async function readRelationCustomFields<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  entity: string,
): Promise<{ key: string; kind: 'relation'; target: string }[]> {
  const rows = await sql<{
    key: string;
    target: string;
  }>`select key,target from platform.custom_field where workspace_id=${workspaceId} and entity=${entity} and kind='relation' order by key`.execute(
    db,
  );
  return rows.rows.map((row) => ({
    key: row.key,
    kind: 'relation' as const,
    target: row.target,
  }));
}

/**
 * Every definition of one entity, active ones (by `position`, `key`) then
 * archived ones (by `key`), in one statement, for
 * `platform.list_custom_fields` (ADR-021 "Làm rõ" 25/12/2026, #269). A kind
 * this release does not know is skipped (§8.4). RLS applies.
 */
export async function readAllCustomFields<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  entity: string,
): Promise<(CustomFieldDefinition & { status: FieldRow['status'] })[]> {
  const rows =
    await sql<FieldRow>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${workspaceId} and entity=${entity} order by status='archived', case when status='active' then position end, key`.execute(
      db,
    );
  return rows.rows
    .filter((row) => knownKinds.has(row.kind))
    .map((row) => ({ ...toDefinition(row), status: row.status }));
}
