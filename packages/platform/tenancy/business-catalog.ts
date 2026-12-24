import { sql, type Kysely } from 'kysely';
import { globalTables } from './global-tables.js';

export interface BusinessTableViolation {
  table: string;
  condition: string;
}
// Runs against the migrated catalog in pnpm test/CI, including every module schema.
// Global identity.workspace is deliberately included: its tenant column is id.
export async function inspectBusinessTables(
  db: Kysely<unknown>,
): Promise<BusinessTableViolation[]> {
  const tables = await sql<{
    table_name: string;
    rls: boolean;
    forced: boolean;
    tenant_column: boolean;
    row_id: boolean;
    policy: boolean;
    guard: boolean;
    audit: boolean;
  }>`
    select n.nspname || '.' || c.relname as table_name,
      c.relrowsecurity as rls, c.relforcerowsecurity as forced,
      exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attname=case when n.nspname='identity' and c.relname='workspace' then 'id' else 'workspace_id' end and a.atttypid='uuid'::regtype and a.attnotnull and not a.attisdropped) as tenant_column,
      exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='id' and a.atttypid='uuid'::regtype and a.attnotnull and not a.attisdropped) as row_id,
      exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polname='tenant_isolation' and p.polqual is not null and p.polwithcheck is not null and p.polroles=array[(select oid from pg_roles where rolname='kitbase_app')] and pg_get_expr(p.polqual,p.polrelid) like '%current_workspace_id%' and pg_get_expr(p.polwithcheck,p.polrelid) like '%current_workspace_id%') as policy,
      exists(select 1 from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal and t.tgfoid='platform.require_command()'::regprocedure and t.tgtype=31 and t.tgenabled in ('O','A')) as guard,
      exists(select 1 from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal and t.tgfoid='platform.capture_change()'::regprocedure and t.tgtype=29 and t.tgenabled in ('O','A') and t.tgnargs=3) as audit
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and (n.nspname not in ('platform','auth','public','information_schema') or (n.nspname='platform' and c.relname in ('module_install','kit_install','workspace_overlay','custom_field','custom_field_snapshot'))) and n.nspname not like 'pg_%'
    order by table_name
  `.execute(db);
  const violations: BusinessTableViolation[] = [];
  for (const row of tables.rows) {
    if (
      row.table_name !== 'identity.workspace' &&
      globalTables.some((pattern) =>
        pattern.endsWith('.*')
          ? row.table_name.startsWith(pattern.slice(0, -1))
          : row.table_name === pattern,
      )
    )
      continue;
    if (!row.guard && !row.audit)
      violations.push({
        table: row.table_name,
        condition: 'business table not registered',
      });
    for (const [key, condition] of [
      ['rls', 'RLS disabled'],
      ['forced', 'RLS not forced'],
      ['tenant_column', 'missing tenant uuid NOT NULL column'],
      ['row_id', 'missing id uuid NOT NULL'],
      ['policy', 'missing tenant isolation read/write policy'],
      ['guard', 'missing or disabled require_command trigger'],
      ['audit', 'missing or disabled capture_change trigger'],
    ] as const) {
      if (!row[key]) violations.push({ table: row.table_name, condition });
    }
  }
  return violations;
}
