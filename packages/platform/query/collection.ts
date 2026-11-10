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

/** Identifiers come exclusively from validated, active module metadata. */
export function collectionLookup<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  actor: CommandActor,
  modules: readonly ModuleManifest[],
) {
  const allowed = (permission: string) =>
    actor.kind === 'system' ||
    (actor.kind === 'user' && actor.permissions.has(permission));
  return async (
    definition: CollectionDefinition,
    request: CollectionLookupInput | CollectionListInput,
  ): Promise<CollectionOutput> => {
    const [owner, entity] = definition.entity.split('.');
    const module = modules.find((module) => module.id === owner);
    const table = module?.tables[entity ?? ''];
    if (
      !table ||
      !module.queries.some((query) => query.collection === definition)
    )
      throw new Error('platform.module_unavailable');
    if (!allowed(definition.permission)) throw new Error('workspace.forbidden');
    if (isListCollection(definition))
      return collectionList(
        db,
        workspaceId,
        definition,
        table,
        request as CollectionListInput,
      );
    const input = collectionLookupInput.parse(request);
    const fields = [...new Set(['id', ...(input.select ?? definition.fields)])];
    if (
      fields.some(
        (field) => field !== 'id' && !definition.fields.includes(field),
      )
    )
      throw new Error('query.invalid_input');
    const items = (
      await sql<
        Record<string, unknown>
      >`select ${sql.join(fields.map((field) => (table.columns[field]?.kind === 'date' ? sql`${sql.ref(field)}::text as ${sql.ref(field)}` : sql.ref(field))))} from ${sql.table(definition.entity)} where workspace_id=${workspaceId} and id in (${sql.join(input.ids)}) order by id`.execute(
        db,
      )
    ).rows;
    if (input.include?.refs) {
      for (const field of fields) {
        const column = table.columns[field];
        if (column?.kind !== 'ref' || !column.ref) continue;
        const [targetOwner, targetEntity] = column.ref.split('.');
        const target = modules.find((module) => module.id === targetOwner);
        const targetTable = target?.tables[targetEntity ?? ''];
        const query = target?.queries.find(
          (query) =>
            query.collection?.entity === column.ref &&
            targetTable?.titleField &&
            query.collection?.fields.includes(targetTable.titleField) &&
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
    return { items, nextCursor: null };
  };
}
