import { sql, type Kysely } from 'kysely';
import {
  inspectBusinessTables,
  type BusinessTableViolation,
} from '../../packages/platform/tenancy/business-catalog.js';
import { globalTables } from '../../packages/platform/tenancy/global-tables.js';

export interface TenantTable {
  name: string;
  tenantColumn: string;
  columns: string[];
}
const isGlobal = (name: string) =>
  globalTables.some((pattern) =>
    pattern.endsWith('.*')
      ? name.startsWith(pattern.slice(0, -1))
      : name === pattern,
  );

// These are migration metadata, not product tables. No schema-wide exemption:
// a new platform table must be tenant-scoped or explicitly approved as global.
const migrationTables = new Set([
  'platform.kysely_migration',
  'platform.kysely_migration_lock',
]);

export async function inspectTenantCatalog(db: Kysely<unknown>): Promise<{
  tables: TenantTable[];
  violations: BusinessTableViolation[];
}> {
  const violations = await inspectBusinessTables(db);
  const catalog = await sql<{
    name: string;
    oid: number;
    rls: boolean;
    forced: boolean;
    columns: string[];
    has_workspace_id: boolean;
    tenant_not_null: boolean;
    policy: boolean;
  }>`
    select n.nspname || '.' || c.relname as name, c.oid,
      c.relrowsecurity as rls, c.relforcerowsecurity as forced,
      array(select a.attname::text from pg_attribute a where a.attrelid=c.oid
        and a.attnum>0 and not a.attisdropped and a.attidentity='' and a.attgenerated=''
        order by a.attnum) as columns,
      exists(select 1 from pg_attribute a where a.attrelid=c.oid
        and a.attname='workspace_id' and a.attnum>0 and not a.attisdropped) as has_workspace_id,
      exists(select 1 from pg_attribute a where a.attrelid=c.oid
        and a.attname=case when n.nspname='identity' and c.relname='workspace' then 'id' else 'workspace_id' end
        and a.atttypid='uuid'::regtype and a.attnotnull and not a.attisdropped) as tenant_not_null,
      exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polname='tenant_isolation'
        and p.polqual is not null and p.polwithcheck is not null and p.polpermissive
        and p.polcmd='*' and p.polroles=array[(select oid from pg_roles where rolname='kitbase_app')]
        and pg_get_expr(p.polqual,p.polrelid) like '%current_workspace_id%'
        and pg_get_expr(p.polwithcheck,p.polrelid) like '%current_workspace_id%') as policy
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and n.nspname<>'information_schema'
      and n.nspname not like 'pg_%' order by name
  `.execute(db);
  const tables: TenantTable[] = [];
  for (const row of catalog.rows) {
    if (migrationTables.has(row.name)) continue;
    // AC1 includes a workspace_id table even if its schema is global (auth.*).
    if (
      row.name !== 'identity.workspace' &&
      !row.has_workspace_id &&
      isGlobal(row.name)
    )
      continue;
    const tenantColumn =
      row.name === 'identity.workspace' ? 'id' : 'workspace_id';
    tables.push({ name: row.name, tenantColumn, columns: row.columns });
    for (const [condition, valid] of [
      ['missing tenant uuid NOT NULL column', row.tenant_not_null],
      ['RLS disabled', row.rls],
      ['RLS not forced', row.forced],
      ['missing tenant isolation read/write policy', row.policy],
    ] as const) {
      if (!valid) violations.push({ table: row.name, condition });
    }
    const uniqueIndexes = await sql<{
      name: string;
      columns: string[];
    }>`select ci.relname as name,
      array(select a.attname::text from unnest(i.indkey::smallint[]) with ordinality k(num,position)
        join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.num
        where k.position<=i.indnkeyatts order by k.position) as columns
      from pg_index i join pg_class ci on ci.oid=i.indexrelid
      where i.indrelid=${row.oid}::oid and i.indisunique`.execute(db);
    for (const index of uniqueIndexes.rows) {
      // C03's outbox uses a global delivery cursor and globally unique event ID;
      // its aggregate business key is still scoped by workspace_id. Match exact
      // index + columns so this cannot exempt a new business uniqueness rule.
      const deliveryIdentity =
        row.name === 'platform.outbox_event' &&
        ((index.name === 'outbox_event_pkey' &&
          index.columns.join(',') === 'id') ||
          (index.name === 'outbox_event_event_id_key' &&
            index.columns.join(',') === 'event_id'));
      if (!index.columns.includes(tenantColumn) && !deliveryIdentity)
        violations.push({
          table: row.name,
          condition: `unique index ${index.name} omits ${tenantColumn}`,
        });
    }
  }
  const foreignKeys = await sql<{
    source: string;
    target: string;
    name: string;
    source_columns: string[];
    target_columns: string[];
  }>`select sn.nspname||'.'||s.relname as source, tn.nspname||'.'||t.relname as target,
    f.conname as name,
    array(select a.attname::text from unnest(f.conkey) with ordinality k(num,position)
      join pg_attribute a on a.attrelid=f.conrelid and a.attnum=k.num order by k.position) as source_columns,
    array(select a.attname::text from unnest(f.confkey) with ordinality k(num,position)
      join pg_attribute a on a.attrelid=f.confrelid and a.attnum=k.num order by k.position) as target_columns
    from pg_constraint f join pg_class s on s.oid=f.conrelid join pg_namespace sn on sn.oid=s.relnamespace
    join pg_class t on t.oid=f.confrelid join pg_namespace tn on tn.oid=t.relnamespace
    where f.contype='f' and sn.nspname not like 'pg_%'`.execute(db);
  for (const key of foreignKeys.rows) {
    const source = tables.find((table) => table.name === key.source);
    const target = tables.find((table) => table.name === key.target);
    if (!source || !target) continue;
    const tenantPosition = key.source_columns.indexOf(source.tenantColumn);
    if (
      tenantPosition === -1 ||
      key.target_columns[tenantPosition] !== target.tenantColumn
    )
      violations.push({
        table: key.source,
        condition: `foreign key ${key.name} omits tenant pair to ${key.target}`,
      });
  }
  const unsafeObjects = await sql<{ name: string; condition: string }>`
    select n.nspname||'.'||c.relname as name, 'view lacks security_invoker' as condition
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='v' and not coalesce(c.reloptions @> array['security_invoker=true'],false)
      and n.nspname<>'information_schema' and n.nspname not like 'pg_%'
    union all
    select n.nspname||'.'||c.relname, 'materialized view cannot enforce RLS'
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='m' and n.nspname not like 'pg_%'
    union all
    select n.nspname||'.'||p.proname, 'SECURITY DEFINER function'
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where p.prosecdef and n.nspname<>'information_schema' and n.nspname not like 'pg_%'
  `.execute(db);
  violations.push(
    ...unsafeObjects.rows.map(({ name, condition }) => ({
      table: name,
      condition,
    })),
  );
  return { tables, violations };
}

export function missingTenantFixtures(
  tables: TenantTable[],
  fixtures: ReadonlySet<string>,
): string[] {
  return tables
    .filter((table) => !fixtures.has(table.name))
    .map((table) => `Missing tenant fixture: ${table.name}`);
}
