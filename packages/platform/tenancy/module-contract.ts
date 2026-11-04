import { sql, type Kysely } from 'kysely';
import type { ModuleManifest } from '../../sdk/src/module.js';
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
      if (!declared?.columns[column])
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
