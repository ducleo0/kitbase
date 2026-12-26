import { sql, type Kysely } from 'kysely';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { textSortCollation } from '../../sdk/src/collection-schema.js';
import { inspectBusinessTables } from './business-catalog.js';

/** Compare public metadata with the deployed catalog, independent of installs. */
export async function inspectModuleContract(
  db: Kysely<unknown>,
  manifest: ModuleManifest,
  publicModules: readonly ModuleManifest[] = [],
): Promise<string[]> {
  const errors: string[] = [];
  const schema =
    await sql`select 1 from pg_namespace where nspname=${manifest.id}`.execute(
      db,
    );
  if (!schema.rows.length)
    errors.push(`${manifest.id}: missing database schema`);
  const columns = await sql<{ table_name: string; column_name: string }>`
    select c.relname as table_name, a.attname as column_name
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    join pg_attribute a on a.attrelid=c.oid
    where n.nspname=${manifest.id} and c.relkind in ('r','p')
      and a.attnum>0 and not a.attisdropped
    order by c.relname, a.attnum
  `.execute(db);
  const actual = new Map<string, Set<string>>();
  for (const column of columns.rows) {
    if (!actual.has(column.table_name))
      actual.set(column.table_name, new Set());
    actual.get(column.table_name)?.add(column.column_name);
  }
  const customModule = Object.values(manifest.tables).some(
    (table) => table.custom,
  );
  for (const table of new Set([
    ...actual.keys(),
    ...Object.keys(manifest.tables),
  ])) {
    const declared = manifest.tables[table];
    const deployed = actual.get(table);
    if (!declared)
      errors.push(`${manifest.id}.${table}: missing table metadata`);
    if (!deployed)
      errors.push(`${manifest.id}.${table}: missing database table`);
    for (const column of new Set([
      ...(deployed ?? []),
      ...Object.keys(declared?.columns ?? {}),
    ])) {
      // ADR-021 §3: `custom` is never a declared column; its snapshot keeps it too.
      if (
        !declared?.columns[column] &&
        column !== 'search_text' &&
        !(column === 'custom' && customModule)
      )
        errors.push(
          `${manifest.id}.${table}.${column}: missing column metadata`,
        );
      if (!deployed?.has(column))
        errors.push(
          `${manifest.id}.${table}.${column}: missing database column`,
        );
    }
  }
  for (const violation of await inspectBusinessTables(db))
    if (violation.table.startsWith(`${manifest.id}.`))
      errors.push(`${violation.table}: ${violation.condition}`);

  const indexes = await sql<{
    table_name: string;
    method: string;
    unique: boolean;
    columns: string[];
    collations: string[];
    opclasses: string[];
  }>`select t.relname as table_name, am.amname as method, i.indisunique as unique,
    array(select a.attname::text from unnest(i.indkey) with ordinality k(num,pos)
      left join pg_attribute a on a.attrelid=t.oid and a.attnum=k.num
      where k.pos<=i.indnkeyatts order by k.pos) as columns,
    array(select coalesce(c.collname::text, '') from unnest(i.indcollation) with ordinality k(oid,pos)
      left join pg_collation c on c.oid=k.oid order by k.pos) as collations,
    array(select o.opcname::text from unnest(i.indclass) with ordinality k(num,pos)
      join pg_opclass o on o.oid=k.num order by k.pos) as opclasses
    from pg_index i join pg_class t on t.oid=i.indrelid
    join pg_namespace n on n.oid=t.relnamespace
    join pg_class ix on ix.oid=i.indexrelid join pg_am am on am.oid=ix.relam
    where n.nspname=${manifest.id} and i.indisvalid and i.indisready and i.indpred is null
  `.execute(db);
  // ADR-021 §3: a table declaring `custom` has the jsonb object column, its
  // validated size check and a GIN index with the default jsonb_ops.
  for (const [table, declared] of Object.entries(manifest.tables)) {
    if (!declared.custom) continue;
    const column = await sql<{ type: string; not_null: boolean }>`
      select format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as not_null
      from pg_attribute a join pg_class c on c.oid=a.attrelid
      join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=${manifest.id} and c.relname=${table} and a.attname='custom' and not a.attisdropped
    `.execute(db);
    const checks = await sql<{ definition: string }>`
      select pg_get_constraintdef(k.oid) as definition from pg_constraint k
      join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=${manifest.id} and c.relname=${table} and k.contype='c' and k.convalidated
    `.execute(db);
    const entity = `${manifest.id}.${table}`;
    if (column.rows[0]?.type !== 'jsonb' || !column.rows[0].not_null)
      errors.push(`${entity}.custom: requires jsonb NOT NULL column`);
    if (
      !checks.rows.some(
        ({ definition }) =>
          definition.includes("jsonb_typeof(custom) = 'object'::text") &&
          definition.includes('octet_length((custom)::text) <= 16384'),
      )
    )
      errors.push(`${entity}.custom: requires validated object size check`);
    if (
      !indexes.rows.some(
        (index) =>
          index.table_name === table &&
          index.method === 'gin' &&
          index.columns.length === 1 &&
          index.columns[0] === 'custom' &&
          index.opclasses[0] === 'jsonb_ops',
      )
    )
      errors.push(`${entity}.custom: requires GIN index (custom jsonb_ops)`);
  }
  // ADR-025 §3.1: `relationTarget` and the core delete guard come together,
  // both ways; the guard calls the core function, before each deleted row.
  const guarded = new Set(
    (
      await sql<{ table_name: string }>`
        select c.relname as table_name from pg_trigger t
        join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
        where n.nspname=${manifest.id} and t.tgname='relation_target_guard' and not t.tgisinternal
          and t.tgfoid=to_regprocedure('platform.guard_relation_target()')
          and t.tgtype=11 and t.tgenabled in ('O','A')
      `.execute(db)
    ).rows.map((row) => row.table_name),
  );
  for (const table of new Set([
    ...guarded,
    ...Object.entries(manifest.tables)
      .filter(([, declared]) => declared.relationTarget)
      .map(([name]) => name),
  ]))
    if (!guarded.has(table))
      errors.push(
        `${manifest.id}.${table}: relationTarget requires platform.register_relation_target`,
      );
    else if (!manifest.tables[table]?.relationTarget)
      errors.push(
        `${manifest.id}.${table}: relation guard requires tables.${table}.relationTarget`,
      );
  for (const query of manifest.queries) {
    const collection = query.collection;
    if (!collection) continue;
    const table = collection.entity.split('.')[1] ?? '';
    const metadata = manifest.tables[table];
    for (const field of new Set([
      ...(collection.sorts ?? []),
      ...(collection.filters ?? []).filter(
        (field) => metadata?.columns[field]?.kind === 'ref',
      ),
    ])) {
      // A sorted text column is ordered with the Vietnamese ICU collation, so
      // only an index built with that collation serves it (ADR-024 §3).
      const collation =
        metadata?.columns[field]?.kind === 'text' &&
        collection.sorts?.includes(field)
          ? textSortCollation
          : undefined;
      if (
        !indexes.rows.some(
          (index) =>
            index.table_name === table &&
            index.method === 'btree' &&
            index.columns[0] === 'workspace_id' &&
            index.columns[1] === field &&
            (!collation || index.collations[1] === collation),
        )
      )
        errors.push(
          `${collection.entity}.${field}: requires btree index (workspace_id, ${field}${collation ? ` COLLATE "${collation}"` : ''})`,
        );
    }
    if (!collection.search) continue;
    const search = await sql<{
      generated: string;
      expression: string;
      sources: string[];
    }>`
      select a.attgenerated as generated, pg_get_expr(d.adbin,d.adrelid) as expression,
        array(select distinct src.attname::text from pg_depend dep
          join pg_attribute src on src.attrelid=dep.refobjid and src.attnum=dep.refobjsubid
          where dep.classid='pg_attrdef'::regclass and dep.objid=d.oid
            and dep.refobjid=t.oid and dep.refobjsubid>0 and dep.refobjsubid<>a.attnum order by src.attname::text) as sources
      from pg_class t join pg_namespace n on n.oid=t.relnamespace
      join pg_attribute a on a.attrelid=t.oid and a.attname='search_text'
      join pg_attrdef d on d.adrelid=t.oid and d.adnum=a.attnum
      where n.nspname=${manifest.id} and t.relname=${table}
    `.execute(db);
    const expected = Object.entries(metadata?.columns ?? {})
      .filter(([, column]) => column.searchable)
      .map(([field]) => field)
      .sort();
    const actual = search.rows[0];
    const phoneFields = Object.entries(metadata?.columns ?? {})
      .filter(([, column]) => column.searchable && column.kind === 'phone')
      .map(([field]) => field)
      .sort();
    const document = actual?.expression.match(
      /^platform\.vn_search\((ARRAY\[[a-z_0-9, ]+\]|NULL::text\[\]), (ARRAY\[[a-z_0-9, ]+\]|NULL::text\[\])\)$/,
    );
    const documentPhones = document?.[2]?.startsWith('ARRAY[')
      ? document[2]
          .slice(6, -1)
          .split(',')
          .map((value) => value.trim())
          .sort()
      : [];
    const validBuilder = document
      ? documentPhones.join(',') === phoneFields.join(',')
      : phoneFields.length === 0 && actual?.expression.includes('vn_fold(');
    if (
      !actual ||
      actual.generated !== 's' ||
      !validBuilder ||
      actual.sources.join(',') !== expected.join(',')
    )
      errors.push(
        `${collection.entity}.search_text: stored search sources must match searchable (${expected.join(',')})`,
      );
    if (
      !indexes.rows.some(
        (index) =>
          index.table_name === table &&
          index.method === 'gin' &&
          index.columns.length === 1 &&
          index.columns[0] === 'search_text' &&
          index.opclasses[0] === 'gin_trgm_ops',
      )
    )
      errors.push(
        `${collection.entity}.search_text: requires GIN trigram index`,
      );
  }

  const keys = await sql<{
    source: string;
    target: string;
    source_columns: string[];
    target_columns: string[];
    primary_columns: string[];
    delete_action: string;
    indexed: boolean;
  }>`
    select s.relname as source, tn.nspname||'.'||t.relname as target, f.confdeltype as delete_action,
      exists(select 1 from pg_index i where i.indrelid=s.oid and i.indisvalid and i.indpred is null and
        array(select k.num from unnest(i.indkey) with ordinality k(num,pos) where k.pos<=cardinality(f.conkey) order by k.pos)=f.conkey) as indexed,
      array(select a.attname::text from unnest(f.conkey) with ordinality k(num,pos)
        join pg_attribute a on a.attrelid=s.oid and a.attnum=k.num order by k.pos) as source_columns,
      array(select a.attname::text from unnest(f.confkey) with ordinality k(num,pos)
        join pg_attribute a on a.attrelid=t.oid and a.attnum=k.num order by k.pos) as target_columns,
      array(select a.attname::text from pg_constraint p, unnest(p.conkey) with ordinality k(num,pos)
        join pg_attribute a on a.attrelid=s.oid and a.attnum=k.num
        where p.conrelid=s.oid and p.contype='p' order by k.pos) as primary_columns
    from pg_constraint f join pg_class s on s.oid=f.conrelid
    join pg_namespace sn on sn.oid=s.relnamespace
    join pg_class t on t.oid=f.confrelid join pg_namespace tn on tn.oid=t.relnamespace
    where f.contype='f' and sn.nspname=${manifest.id}
  `.execute(db);
  for (const key of keys.rows) {
    const targetModule = key.target.split('.')[0] ?? '';
    if (
      targetModule !== manifest.id &&
      key.target !== 'identity.workspace' &&
      key.target !== 'identity.member' &&
      !Object.hasOwn(manifest.dependsOn, targetModule)
    )
      errors.push(
        `${manifest.id}.${key.source}: undeclared dependency ${key.target}`,
      );
    if (
      key.target !== 'identity.workspace' &&
      (!key.source_columns.includes('workspace_id') ||
        key.target_columns[key.source_columns.indexOf('workspace_id')] !==
          'workspace_id')
    )
      errors.push(
        `${manifest.id}.${key.source}: foreign key omits workspace pair to ${key.target}`,
      );
  }
  // ADR-026 §4, §5: issued numbers are unique per workspace; docref links are
  // looked up by (entity, id) within the workspace.
  for (const [table, metadata] of Object.entries(manifest.tables))
    for (const [field, column] of Object.entries(metadata.columns)) {
      const expected = column.autoNumber
        ? ['workspace_id', field]
        : column.docref
          ? ['workspace_id', column.docref.entityColumn, field]
          : undefined;
      if (
        expected &&
        !indexes.rows.some(
          (index) =>
            index.table_name === table &&
            index.method === 'btree' &&
            (!column.autoNumber ||
              (index.unique && index.columns.length === 2)) &&
            expected.every((name, at) => index.columns[at] === name),
        )
      )
        errors.push(
          `${manifest.id}.${table}.${field}: requires ${column.autoNumber ? 'unique ' : ''}btree index (${expected.join(', ')})`,
        );
    }
  for (const [table, metadata] of Object.entries(manifest.tables))
    for (const [field, column] of Object.entries(metadata.columns)) {
      if (column.kind !== 'ref') continue;
      if (
        !keys.rows.some(
          (key) =>
            key.source === table &&
            key.target === column.ref &&
            key.source_columns.join(',') === `workspace_id,${field}` &&
            key.target_columns.join(',') === 'workspace_id,id' &&
            key.delete_action === 'r' &&
            key.indexed,
        )
      )
        errors.push(
          `${manifest.id}.${table}.${field}: ref requires indexed workspace/id RESTRICT foreign key`,
        );
    }
  for (const extension of manifest.extends ?? []) {
    if (
      !indexes.rows.some(
        (index) =>
          index.table_name === extension.table &&
          index.method === 'btree' &&
          index.columns[0] === 'workspace_id' &&
          index.columns[1] === extension.key,
      )
    )
      errors.push(
        `${manifest.id}.${extension.table}.${extension.key}: requires btree index (workspace_id, ${extension.key})`,
      );
    const [owner, table] = extension.entity.split('.');
    const target = publicModules.find((module) => module.id === owner)?.tables[
      table ?? ''
    ];
    const label = `${manifest.id}.${extension.table}`;
    if (!target || !owner || !Object.hasOwn(manifest.dependsOn, owner))
      errors.push(
        `${label}: extension requires public entity and dependency ${extension.entity}`,
      );
    if (
      extension.namespace !== manifest.id ||
      !manifest.tables[extension.table]
    )
      errors.push(`${label}: extension table must belong to ${manifest.id}`);
    if (
      !keys.rows.some(
        (key) =>
          key.source === extension.table &&
          key.target === extension.entity &&
          key.source_columns.length === 2 &&
          key.source_columns.includes(extension.key) &&
          key.target_columns[key.source_columns.indexOf(extension.key)] ===
            'id' &&
          key.source_columns.includes('workspace_id') &&
          key.target_columns[key.source_columns.indexOf('workspace_id')] ===
            'workspace_id' &&
          key.primary_columns.length === key.source_columns.length &&
          key.primary_columns.every((column) =>
            key.source_columns.includes(column),
          ),
      )
    )
      errors.push(
        `${label}: extension requires one-to-one workspace foreign key to ${extension.entity}`,
      );
  }
  return errors;
}
