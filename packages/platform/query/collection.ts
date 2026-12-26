import { sql, type Transaction } from 'kysely';
import type { CommandActor } from '../../sdk/src/command.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import type {
  CollectionDefinition,
  CollectionListInput,
  CollectionLookupInput,
  CollectionOutput,
} from '../../sdk/src/query.js';
import { collectionLookupInput } from '../../sdk/src/query.js';
import { isListCollection } from '../../sdk/src/collection-schema.js';
import { collectionList } from './list.js';
import { memberDisplayName } from '../identity/member-names.js';
import { readQueryCustomFields } from '../fields/commands.js';
import { customFieldKey, type QueryField } from '../fields/query.js';
import { relationTargetOf, visibleCustomFields } from '../fields/relation.js';
import { relationIds } from '../fields/values.js';

/** Identifiers come exclusively from validated, active module metadata. */
export function collectionLookup<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  actor: CommandActor,
  modules: readonly ModuleManifest[],
  now: () => Date = () => new Date(),
  sources: readonly ModuleManifest[] = modules,
) {
  const allowed = (permission: string) =>
    actor.kind === 'system' ||
    (actor.kind === 'user' && actor.permissions.has(permission));
  /**
   * ADR-025 §3.5: `refs['custom.<key>']` of each active Relation field, one
   * read of the title per target table for the whole page, under RLS. The
   * reader's permission follows the target's list query; a target module that
   * is off or a list the reader may not see gives `hidden: true` and no title.
   * An id not found despite the permission is `missing: true` (defensive).
   */
  const customRelationRefs = async (
    items: Record<string, unknown>[],
    fields: readonly { key: string; target: string }[],
  ) => {
    const values = (item: Record<string, unknown>) =>
      item.custom !== null && typeof item.custom === 'object'
        ? (item.custom as Record<string, unknown>)
        : {};
    const titles = new Map<string, Map<string, unknown>>();
    for (const target of new Set(fields.map((field) => field.target))) {
      const found = relationTargetOf(modules, target);
      const readable =
        found &&
        found.module.queries.some(
          (query) =>
            query.collection !== undefined &&
            query.collection.entity === target &&
            isListCollection(query.collection) &&
            query.collection.fields.includes(found.titleField) &&
            allowed(query.permission),
        );
      if (!found || !readable) continue;
      const ids = [
        ...new Set(
          items.flatMap((item) =>
            fields
              .filter((field) => field.target === target)
              .flatMap((field) => relationIds(values(item)[field.key])),
          ),
        ),
      ];
      const byId = new Map<string, unknown>();
      titles.set(target, byId);
      for (let start = 0; start < ids.length; start += 1000) {
        const rows = await sql<{
          id: string;
          title: unknown;
        }>`select id, ${sql.ref(found.titleField)} as title from ${sql.table(target)} where workspace_id=${workspaceId} and id = any(${ids.slice(start, start + 1000)}::uuid[])`.execute(
          db,
        );
        for (const row of rows.rows) byId.set(row.id, row.title);
      }
    }
    for (const item of items) {
      const stored = values(item);
      for (const field of fields) {
        const value = stored[field.key];
        if (typeof value !== 'string' && !Array.isArray(value)) continue;
        const byId = titles.get(field.target);
        const ref = (id: string) =>
          !byId
            ? { id, title: null, hidden: true }
            : byId.has(id)
              ? { id, title: byId.get(id) ?? null, hidden: false }
              : { id, title: null, hidden: false, missing: true };
        const refs = (item.refs ??= {}) as Record<string, unknown>;
        refs[`custom.${field.key}`] = Array.isArray(value)
          ? relationIds(value).map(ref)
          : ref(value);
      }
    }
  };
  return async (
    definition: CollectionDefinition,
    request: CollectionLookupInput | CollectionListInput,
  ): Promise<CollectionOutput> => {
    const [owner, entity] = definition.entity.split('.');
    const module = sources.find((module) => module.id === owner);
    const table = module?.tables[entity ?? ''];
    if (
      !table ||
      !module.queries.some((query) => query.collection === definition)
    )
      throw new Error('platform.module_unavailable');
    if (!allowed(definition.permission)) throw new Error('workspace.forbidden');
    const input = isListCollection(definition)
      ? (request as CollectionListInput)
      : collectionLookupInput.parse(request);
    // ADR-026 §5: a docref title needs its entity column, read even when the
    // caller did not select it and removed again before returning.
    const requested = input.select ?? definition.fields;
    const companions = input.include?.refs
      ? [
          ...new Set(
            requested.flatMap((field) => {
              const entity = table.columns[field]?.docref?.entityColumn;
              return entity && !requested.includes(entity) ? [entity] : [];
            }),
          ),
        ]
      : [];
    let result: CollectionOutput;
    const relationFields: { key: string; target: string }[] = [];
    if (isListCollection(definition)) {
      const listInput = input as CollectionListInput;
      const filter: Record<string, Record<string, unknown>> = {};
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now());
      let memberId: string | undefined;
      const resolve = async (source: Readonly<Record<string, unknown>>) => {
        const filter: Record<string, Record<string, unknown>> = {};
        for (const [field, operators] of Object.entries(source)) {
          const normalized = { ...(operators as Record<string, unknown>) };
          if (table.columns[field]?.kind === 'date')
            for (const [op, value] of Object.entries(normalized))
              if (value === 'today') normalized[op] = today;
          if (
            table.columns[field]?.kind === 'member' &&
            normalized.me === true
          ) {
            if (actor.kind !== 'user') throw new Error('query.invalid_input');
            if (!memberId) {
              const member = await sql<{
                id: string;
              }>`select id from identity.member where workspace_id=${workspaceId} and account_id=${actor.accountId} and status='active'`.execute(
                db,
              );
              const id = member.rows[0]?.id;
              if (!id) throw new Error('query.invalid_input');
              memberId = id;
            }
            normalized.me = memberId;
          }
          filter[field] = normalized;
        }
        return filter;
      };
      Object.assign(filter, await resolve(listInput.filter ?? {}));
      const namedFilters: Record<
        string,
        Record<string, Record<string, unknown>>
      > = {};
      for (const [key, named] of Object.entries(definition.namedFilters ?? {}))
        if (
          key === listInput.namedFilter ||
          (listInput.include?.matches && named.markRows)
        )
          namedFilters[key] = await resolve(named.filter);
      // ADR-021 §5: definitions are read once, only when the input names a
      // custom field, under the same RLS transaction as the rows.
      // ADR-025 §3.2: a Relation field whose target module is off is hidden
      // like an archived one. §3.5: `include.refs` reads the values of the
      // active Relation fields to name their targets.
      const customFields = new Map<string, QueryField>();
      if (
        table.custom &&
        (listInput.include?.custom ||
          listInput.include?.refs ||
          customFieldKey(listInput.sort?.field ?? '') !== undefined ||
          Object.keys(filter).some((key) => customFieldKey(key) !== undefined))
      )
        for (const field of visibleCustomFields(
          await readQueryCustomFields(db, workspaceId, definition.entity),
          modules,
        )) {
          customFields.set(field.key, field);
          if (field.kind === 'relation' && field.target)
            relationFields.push({ key: field.key, target: field.target });
        }
      result = await collectionList(
        db,
        workspaceId,
        definition,
        table,
        {
          ...listInput,
          ...(listInput.select && companions.length
            ? { select: [...listInput.select, ...companions] }
            : {}),
          filter,
          include: listInput.include
            ? {
                ...listInput.include,
                // Relation titles need the stored ids even when the caller
                // did not ask for `custom`; dropped again below.
                ...(listInput.include.refs && relationFields.length
                  ? { custom: true }
                  : {}),
                refs: undefined,
                ext: undefined,
              }
            : undefined,
        },
        namedFilters,
        customFields,
      );
    } else {
      result = { items: [], nextCursor: null };
    }
    const fields = [...new Set(['id', ...requested, ...companions])];
    if (
      fields.some(
        (field) => field !== 'id' && !definition.fields.includes(field),
      )
    )
      throw new Error('query.invalid_input');
    const items = isListCollection(definition)
      ? result.items
      : (
          await sql<
            Record<string, unknown>
          >`select ${sql.join(fields.map((field) => (table.columns[field]?.kind === 'date' ? sql`${sql.ref(field)}::text as ${sql.ref(field)}` : sql.ref(field))))} from ${sql.table(definition.entity)} where workspace_id=${workspaceId} and id in (${sql.join(input.ids ?? [])}) order by id`.execute(
            db,
          )
        ).rows;
    if (input.include?.refs) {
      for (const field of fields) {
        const column = table.columns[field];
        if (column?.kind === 'member' && isListCollection(definition)) {
          const ids = [
            ...new Set(
              items
                .map((item) => item[field])
                .filter((id): id is string => typeof id === 'string'),
            ),
          ];
          if (!ids.length) continue;
          const members = await sql<{
            id: string;
            email: string;
            status: string;
          }>`select id,email,status from identity.member where workspace_id=${workspaceId} and id in (${sql.join(ids)})`.execute(
            db,
          );
          const byId = new Map(
            members.rows.map((member) => [member.id, member]),
          );
          for (const item of items) {
            const id = item[field];
            if (typeof id !== 'string') continue;
            const member = byId.get(id);
            const refs = (item.refs ??= {}) as Record<string, unknown>;
            refs[field] = {
              id,
              title: member ? memberDisplayName(member.email) : null,
              hidden: !member,
              ...(member?.status === 'removed' ? { inactive: true } : {}),
            };
          }
          continue;
        }
        if (column?.kind === 'docref' && column.docref) {
          // ADR-026 §5: one read per target entity on the page (no N+1), with
          // the reader's permission on the owner's admin reference query.
          const entityColumn = column.docref.entityColumn;
          const groups = new Map<string, Set<string>>();
          for (const item of items) {
            const id = item[field];
            const entity = item[entityColumn];
            if (typeof id !== 'string' || typeof entity !== 'string') continue;
            if (!groups.has(entity)) groups.set(entity, new Set());
            groups.get(entity)?.add(id);
          }
          const titles = new Map<string, unknown>();
          for (const [entity, ids] of groups) {
            const [targetOwner, targetEntity] = entity.split('.');
            const target = modules.find((module) => module.id === targetOwner);
            const targetTable = target?.tables[targetEntity ?? ''];
            const titleField = targetTable?.titleField;
            const queryName = target?.admin?.referenceQueries?.[entity];
            const query = target?.queries.find(
              (query) =>
                query.name === queryName && query.collection?.entity === entity,
            );
            if (
              !target ||
              !targetEntity ||
              !titleField ||
              !query?.collection?.fields.includes(titleField) ||
              !allowed(query.permission)
            )
              continue;
            const rows = await sql<{
              id: string;
              title: string;
            }>`select id, ${sql.ref(titleField)} as title from ${sql.table(`${target.id}.${targetEntity}`)} where workspace_id=${workspaceId} and id in (${sql.join([...ids])})`.execute(
              db,
            );
            for (const row of rows.rows)
              titles.set(`${entity}/${row.id}`, row.title);
          }
          for (const item of items) {
            const id = item[field];
            const entity = item[entityColumn];
            if (typeof id !== 'string' || typeof entity !== 'string') continue;
            const key = `${entity}/${id}`;
            const refs = (item.refs ??= {}) as Record<string, unknown>;
            refs[field] = {
              entity,
              id,
              title: titles.get(key) ?? null,
              hidden: !titles.has(key),
            };
          }
          continue;
        }
        if (column?.kind !== 'ref' || !column.ref) continue;
        const [targetOwner, targetEntity] = column.ref.split('.');
        const target = modules.find((module) => module.id === targetOwner);
        const targetTable = target?.tables[targetEntity ?? ''];
        const query = target?.queries.find(
          (query) =>
            query.collection !== undefined &&
            query.collection.entity === column.ref &&
            isListCollection(query.collection) &&
            targetTable?.titleField &&
            query.collection.fields.includes(targetTable.titleField) &&
            allowed(query.permission),
        );
        const ids = [
          ...new Set(
            items
              .map((item) => item[field])
              .filter((id): id is string => typeof id === 'string'),
          ),
        ];
        const titles = new Map<string, unknown>();
        if (query && targetTable?.titleField && ids.length) {
          const rows = await sql<{
            id: string;
            title: string;
          }>`select id, ${sql.ref(targetTable.titleField)} as title from ${sql.table(column.ref)} where workspace_id=${workspaceId} and id in (${sql.join(ids)})`.execute(
            db,
          );
          for (const row of rows.rows) titles.set(row.id, row.title);
        }
        for (const item of items) {
          const id = item[field];
          if (typeof id !== 'string') continue;
          const refs = (item.refs ??= {}) as Record<string, unknown>;
          refs[field] = {
            id,
            title: titles.get(id) ?? null,
            hidden: !titles.has(id),
          };
        }
      }
    }
    if (input.include?.refs && relationFields.length)
      await customRelationRefs(items, relationFields);
    if (
      relationFields.length &&
      input.include?.refs &&
      !(input.include as { custom?: boolean }).custom
    )
      for (const item of items) Reflect.deleteProperty(item, 'custom');
    if (
      isListCollection(definition) &&
      input.include &&
      'ext' in input.include &&
      input.include.ext &&
      items.length
    ) {
      const ids = items.map((item) => item.id);
      for (const owner of modules)
        for (const extension of owner.extends ?? []) {
          if (
            extension.entity !== definition.entity ||
            !allowed(extension.permission)
          )
            continue;
          const columns = owner.tables[extension.table]?.columns ?? {};
          const selected = [...new Set([extension.key, ...extension.fields])];
          const rows = await sql<
            Record<string, unknown>
          >`select ${sql.join(selected.map((field) => (columns[field]?.kind === 'date' ? sql`${sql.ref(field)}::text as ${sql.ref(field)}` : columns[field]?.kind === 'datetime' ? sql`to_char(${sql.ref(field)} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ${sql.ref(field)}` : sql.ref(field))))} from ${sql.table(`${owner.id}.${extension.table}`)} where workspace_id=${workspaceId} and ${sql.ref(extension.key)} in (${sql.join(ids)})`.execute(
            db,
          );
          const byId = new Map(
            rows.rows.map((row) => [row[extension.key], row]),
          );
          for (const item of items) {
            const row = byId.get(item.id);
            if (!row) continue;
            const ext = (item.ext ??= {}) as Record<string, unknown>;
            ext[extension.namespace] = Object.fromEntries(
              extension.fields.map((field) => [field, row[field]]),
            );
          }
        }
    }
    for (const item of items)
      for (const field of companions) Reflect.deleteProperty(item, field);
    return { ...result, items };
  };
}
