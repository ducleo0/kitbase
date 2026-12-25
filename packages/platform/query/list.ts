import { createHash } from 'node:crypto';
import { sql, type RawBuilder, type Transaction } from 'kysely';
import { z } from 'zod';
import { searchConditions } from './search.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { textSortCollation } from '../../sdk/src/collection-schema.js';
import {
  customFieldKey,
  planCustomFilter,
  planCustomSort,
  type CustomCondition,
  type QueryField,
} from '../fields/query.js';
import type {
  CollectionDefinition,
  CollectionListInput,
  CollectionOutput,
} from '../../sdk/src/query.js';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

const cursorSchema = z.strictObject({
  v: z.literal(1),
  after: z.uuid(),
  h: z.string().regex(/^[a-f0-9]{64}$/),
});
const invalidCursor = () => new Error('query.cursor_expired');
/**
 * `query.invalid_input` naming the refused input path, so admin can drop a
 * condition on an archived or unknown custom field (C16-S03 AC5).
 */
export const invalidQueryInput = (paths: string[]) =>
  Object.assign(new Error('query.invalid_input'), { paths });

/** One planned custom field condition as bound SQL on `r.custom`. */
function customCondition(condition: CustomCondition): RawBuilder<unknown> {
  const column = sql.ref('r.custom');
  switch (condition.op) {
    case 'contains':
      return sql`(${sql.join(
        condition.documents.map(
          (document) => sql`${column} @> ${JSON.stringify(document)}::jsonb`,
        ),
        sql` or `,
      )})`;
    case 'excludes':
      return sql`not (${column} @> ${JSON.stringify(condition.document)}::jsonb)`;
    case 'hasKey':
      return condition.present
        ? sql`${column} ? ${condition.key}`
        : sql`not (${column} ? ${condition.key})`;
  }
}

/** Only validated manifest identifiers become SQL identifiers; all values are bound. */
export async function collectionList<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  definition: CollectionDefinition,
  table: ModuleManifest['tables'][string],
  input: CollectionListInput,
  namedFilters: Readonly<
    Record<string, Record<string, Record<string, unknown>>>
  > = {},
  // Active custom fields by key, read by collectionLookup when the input
  // names any (ADR-021 §5); absent keys are archived or unknown.
  customFields: ReadonlyMap<string, QueryField> = new Map(),
): Promise<CollectionOutput> {
  // Expansion and contextual member/date values are handled by collectionLookup.
  if (input.include?.ext || input.include?.refs)
    throw new Error('query.invalid_input');
  if (input.include?.custom && !table.custom)
    throw new Error('query.invalid_input');
  const sort = input.sort ?? definition.defaultSort;
  const field = sort?.field ?? 'id';
  const dir = sort?.dir ?? 'asc';
  // ADR-025 §7.1: one custom field may order the page, keyed by `id` as well.
  const sortKey = customFieldKey(field);
  const sortField =
    sortKey === undefined ? undefined : customFields.get(sortKey);
  const customSort =
    sortField && table.custom ? planCustomSort(sortField) : undefined;
  // A field archived between two pages expires the cursor (ADR-025 §7.2);
  // from the first page on it is refused by name (C16-S03 AC5).
  if (sortKey !== undefined && !customSort)
    throw input.cursor ? invalidCursor() : invalidQueryInput(['sort.field']);
  // ORDER BY and the keyset comparison share one expression, so text pages
  // follow the Vietnamese ICU order the sort index uses (ADR-024 §3).
  const expression = (alias: string): RawBuilder<unknown> => {
    if (customSort && sortKey !== undefined) {
      const custom = sql.ref(`${alias}.custom`);
      switch (customSort.kind) {
        case 'text':
          return sql`(${custom} ->> ${sortKey}) collate ${sql.id(textSortCollation)}`;
        case 'numeric':
          return sql`(${custom} -> ${sortKey})::numeric`;
        case 'time':
          // Fixed-width UTC text: text order is time order (ADR-025 §7.1).
          return sql`(${custom} ->> ${sortKey}) collate "C"`;
        case 'option':
          return sql`array_position(${customSort.options}::text[], ${custom} ->> ${sortKey})`;
        case 'flag':
          return sql`(${custom} ? ${sortKey})`;
      }
    }
    const column = sql.ref(`${alias}.${field}`);
    const kind = table.columns[field]?.kind;
    const values = table.columns[field]?.enumValues;
    if (kind === 'enum' && values)
      return sql`array_position(${[...values]}::text[], ${column}::text)`;
    if (kind === 'text')
      return sql`${column} collate ${sql.id(textSortCollation)}`;
    return column;
  };
  const order = expression('r');
  const conditions: RawBuilder<unknown>[] = [
    sql`r.workspace_id = ${workspaceId}`,
  ];
  if (input.ids) conditions.push(sql`r.id in (${sql.join(input.ids)})`);
  if (input.q !== undefined) {
    if (!definition.search || typeof input.q !== 'string')
      throw new Error('query.invalid_input');
    conditions.push(...searchConditions(table, input.q));
  }
  const filterConditions = (filter: Record<string, unknown>) => {
    const conditions: RawBuilder<unknown>[] = [];
    for (const [name, operators] of Object.entries(filter)) {
      const key = customFieldKey(name);
      if (key !== undefined) {
        const customField = table.custom ? customFields.get(key) : undefined;
        const planned =
          customField &&
          planCustomFilter(customField, operators as Record<string, unknown>);
        if (!planned) throw invalidQueryInput([`filter.${name}`]);
        conditions.push(...planned.map(customCondition));
        continue;
      }
      const column = sql.ref(`r.${name}`);
      for (const [operator, value] of Object.entries(
        operators as Record<string, unknown>,
      )) {
        const docref = table.columns[name]?.docref;
        if (docref) {
          // ADR-026 §5: index (workspace_id, <entity column>, <docref column>).
          const target = value as { entity: string; id: string };
          if (operator !== 'eq') throw new Error('query.invalid_input');
          conditions.push(
            sql`${sql.ref(`r.${docref.entityColumn}`)} = ${target.entity} and ${column} = ${target.id}`,
          );
          continue;
        }
        switch (operator) {
          case 'eq':
          case 'me':
            conditions.push(sql`${column} = ${value}`);
            break;
          case 'in':
            conditions.push(
              sql`${column} in (${sql.join(value as unknown[])})`,
            );
            break;
          case 'isNull':
            conditions.push(
              value ? sql`${column} is null` : sql`${column} is not null`,
            );
            break;
          case 'gt':
            conditions.push(sql`${column} > ${value}`);
            break;
          case 'gte':
            conditions.push(sql`${column} >= ${value}`);
            break;
          case 'lt':
            conditions.push(sql`${column} < ${value}`);
            break;
          case 'lte':
            conditions.push(sql`${column} <= ${value}`);
            break;
          default:
            throw new Error('query.invalid_input');
        }
      }
    }
    return conditions;
  };
  conditions.push(...filterConditions(input.filter ?? {}));
  if (input.namedFilter) {
    const selected = namedFilters[input.namedFilter];
    if (!selected) throw new Error('query.invalid_input');
    conditions.push(...filterConditions(selected));
  }
  const where = sql.join(conditions, sql` and `);
  const hash = createHash('sha256')
    .update(
      canonical({
        name: definition.name,
        workspaceId,
        ids: input.ids,
        filter: input.filter,
        namedFilter: input.namedFilter,
        namedDefinition: input.namedFilter
          ? definition.namedFilters?.[input.namedFilter]
          : undefined,
        namedCondition: input.namedFilter
          ? namedFilters[input.namedFilter]
          : undefined,
        q: input.q,
        sort: { field, dir },
        // ADR-025 §7.2: editing the sorted field's definition between pages
        // (option order, scale, archive) expires the cursor.
        ...(sortField ? { sortRevision: sortField.revision } : {}),
      }),
    )
    .digest('hex');
  let after: string | undefined;
  if (input.cursor) {
    try {
      const cursor = cursorSchema.parse(
        JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8')),
      );
      if (cursor.h !== hash) throw invalidCursor();
      after = cursor.after;
    } catch {
      throw invalidCursor();
    }
  }
  const fields = [...new Set(['id', ...(input.select ?? definition.fields)])];
  // Read in the same statement as the row (ADR-021 §5).
  const customValues = input.include?.custom
    ? sql`, ${sql.ref('r.custom')} as custom`
    : sql``;
  const matches = input.include?.matches
    ? sql`, array_remove(array[${sql.join(
        Object.entries(namedFilters)
          .filter(([key]) => definition.namedFilters?.[key]?.markRows)
          .map(
            ([key, filter]) =>
              sql`case when ${sql.join(filterConditions(filter), sql` and `)} then ${key}::text else null end`,
          ),
      )}]::text[], null) as matches`
    : sql``;
  const limit = input.limit;
  const comparison = dir === 'asc' ? sql`>` : sql`<`;
  const anchor = expression('a');
  const pageCondition = after
    ? sql`exists (select 1 from anchor a where
        (${anchor} is not null and (${order} ${comparison} ${anchor} or ${order} is null))
        or (${order} is not distinct from ${anchor} and r.id ${comparison} a.id))`
    : sql`true`;
  // The anchor and page share one SQL snapshot. An empty page still reports anchor validity.
  const result = await sql<{
    items: Record<string, unknown>[];
    valid: boolean;
  }>`
    with anchor as (select * from ${sql.table(definition.entity)} a where a.workspace_id=${workspaceId} and a.id=${after ?? null}),
    page as (select ${sql.join(fields.map((name) => (table.columns[name]?.kind === 'datetime' ? sql`to_char(${sql.ref(`r.${name}`)} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ${sql.ref(name)}` : sql.ref(`r.${name}`))))}${customValues}${matches}
      from ${sql.table(definition.entity)} r where ${where} and ${pageCondition}
      order by ${order} ${sql.raw(dir)} nulls last, r.id ${sql.raw(dir)} limit ${limit + 1})
    select coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]'::jsonb) as items,
      (${after === undefined} or exists (select 1 from anchor)) as valid`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row) throw new Error('query.failed');
  if (!row.valid) throw invalidCursor();
  const more = row.items.length > limit;
  const items = row.items.slice(0, limit);
  // Only keys of active fields: values of archived ones stay stored, unread.
  if (input.include?.custom)
    for (const item of items) {
      const stored = item.custom;
      item.custom = Object.fromEntries(
        Object.entries(
          stored !== null && typeof stored === 'object' ? stored : {},
        ).filter(([key]) => customFields.has(key)),
      );
    }
  const output: CollectionOutput = {
    items,
    nextCursor: more
      ? Buffer.from(
          JSON.stringify({ v: 1, after: items.at(-1)?.id, h: hash }),
        ).toString('base64url')
      : null,
  };
  if (input.include?.total || input.include?.countsBy) {
    const group = input.include.countsBy;
    const result = await sql<{
      total: number;
      counts: { value: string | null; count: number; capped: boolean }[];
    }>`
      with bounded as (select 1 from ${sql.table(definition.entity)} r where ${where} limit 10001)
      select (select count(*)::int from bounded) as total,
        ${group ? sql`coalesce((select jsonb_agg(g) from (select groups.value::text, least(c.n,10000)::int as count, c.n>10000 as capped from (select distinct ${sql.ref(`r.${group}`)} as value from ${sql.table(definition.entity)} r where ${where} order by value nulls last limit 50) groups cross join lateral (select count(*) as n from (select 1 from ${sql.table(definition.entity)} r where ${where} and ${sql.ref(`r.${group}`)} is not distinct from groups.value limit 10001) counted) c) g), '[]'::jsonb)` : sql`'[]'::jsonb`} as counts`.execute(
      db,
    );
    const count = result.rows[0];
    if (!count) throw new Error('query.failed');
    if (input.include.total)
      output.total = {
        value: Math.min(count.total, 10000),
        capped: count.total > 10000,
      };
    if (group) output.counts = count.counts;
  }
  return output;
}
