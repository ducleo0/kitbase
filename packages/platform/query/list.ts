import { createHash } from 'node:crypto';
import { sql, type RawBuilder, type Transaction } from 'kysely';
import { z } from 'zod';
import { searchConditions } from './search.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { textSortCollation } from '../../sdk/src/collection-schema.js';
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
): Promise<CollectionOutput> {
  // Expansion and contextual member/date values are handled by collectionLookup.
  if (input.include?.ext || input.include?.refs)
    throw new Error('query.invalid_input');
  const sort = input.sort ?? definition.defaultSort;
  const field = sort?.field ?? 'id';
  const dir = sort?.dir ?? 'asc';
  // ORDER BY and the keyset comparison share one expression, so text pages
  // follow the Vietnamese ICU order the sort index uses (ADR-024 §3).
  const expression = (alias: string): RawBuilder<unknown> => {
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
    page as (select ${sql.join(fields.map((name) => (table.columns[name]?.kind === 'datetime' ? sql`to_char(${sql.ref(`r.${name}`)} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ${sql.ref(name)}` : sql.ref(`r.${name}`))))}${matches}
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
