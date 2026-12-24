import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createAuth } from '../../packages/platform/auth/index.js';
import {
  CommandBus,
  type UserActor,
} from '../../packages/platform/command/index.js';
import * as identity from '../../packages/platform/identity/workspaces.js';
import {
  createAuthDatabase,
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { withUnscopedAppTransaction } from '../../packages/platform/tenancy/internal/testing.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { systemTables } from '../../packages/platform/tenancy/system-tables.js';
import {
  inspectTenantCatalog,
  missingTenantFixtures,
} from './tenant-catalog.js';
import { registerDeployment } from '../../packages/platform/registry/deployment.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { createWorkspaceRegistryQuery } from '../../packages/platform/registry/workspace.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { collectionLookup } from '../../packages/platform/query/collection.js';

const origin = 'http://localhost:5173';
// C15-S02 AC7: with KITBASE_ISOLATION_SERVER_URL (superuser URL of a self-host
// install's Postgres, see infra/selfhost/smoke.sh) the suite runs in a scratch
// database on that server, logging in as the install's kitbase_app/kitbase_sys
// roles, instead of on a fresh testcontainer.
const installServer = process.env.KITBASE_ISOLATION_SERVER_URL;
const scratchDatabase = `kitbase_isolation_${crypto.randomUUID().replaceAll('-', '')}`;
let container: StartedPostgreSqlContainer | undefined;
let admin: Kysely<unknown>;
let authDb: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let app: ReturnType<typeof createApp>;
let access: ReturnType<typeof identity.createWorkspaceAccess>;
let a: string;
let b: string;
let actorA: UserActor;
let backupUrl: string;
const cookies: string[] = [];

// Each entry promises actual A/B rows seeded by the real create-workspace
// command, not just an empty-table probe. Adding a tenant table requires its
// fixture here and seed data below, otherwise T3 fails with that table's name.
const tenantFixtures = new Set([
  'identity.workspace',
  'identity.member',
  'identity.invitation',
  'platform.idempotency_key',
  'platform.aggregate_seq',
  'platform.outbox_event',
  'platform.command_run',
  'platform.command_run_item',
  'platform.audit_change',
  'platform.changeset',
  'platform.module_install',
  'platform.kit_install',
  'platform.workspace_overlay',
  'platform.custom_field',
  'platform.custom_field_snapshot',
  'platform.dispatch_cursor',
  'platform.processed_event',
  'platform.consumer_cursor',
  'platform.document_sequence',
]);

async function request(
  path: string,
  method = 'GET',
  body?: object,
  account = 0,
) {
  return app.request(path, {
    method,
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      Cookie: cookies[account] ?? '',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function snapshot(workspaceId: string) {
  const { tables } = await inspectTenantCatalog(admin);
  const rows: Record<string, unknown[]> = {};
  for (const table of tables) {
    const result = await sql<{
      row: unknown;
    }>`select to_jsonb(t) as row from ${sql.table(table.name)} t
      where ${sql.ref(table.tenantColumn)}=${workspaceId} order by to_jsonb(t)::text`.execute(
      admin,
    );
    rows[table.name] = result.rows.map(({ row }) => row);
  }
  return rows;
}
// Exercise the RLS WITH CHECK itself, rather than failing early at the business
// write guard. These journal rows belong to A and this exact transaction, just
// like the bus's own rows; all changes roll back on the expected INSERT error.
async function activeCommand(db: Transaction<unknown>, workspaceId = a) {
  const runId = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  await sql`insert into platform.command_run
    (workspace_id,id,source,actor,idempotency_key_hash,status,started_at)
    values (${workspaceId},${runId},'{"kind":"admin"}',${JSON.stringify(actorA)}::jsonb,'rls-probe','applied',now())`.execute(
    db,
  );
  await sql`insert into platform.command_run_item
    (workspace_id,id,command_run_id,ordinal,depth,name,status)
    values (${workspaceId},${itemId},${runId},0,0,'identity.rls_probe','applied')`.execute(
    db,
  );
  await sql`select set_config('app.command_run_id',${runId},true),
    set_config('app.command_run_item_id',${itemId},true)`.execute(db);
}

beforeAll(async () => {
  let adminUrl: string;
  let password = (role: string) => `${role}_test`;
  if (installServer) {
    const server = new Kysely<unknown>({
      dialect: new PostgresDialect({ pool: createPool(installServer) }),
    });
    await sql`create database ${sql.id(scratchDatabase)}`.execute(server);
    await server.destroy();
    const url = new URL(installServer);
    url.pathname = `/${scratchDatabase}`;
    adminUrl = url.toString();
    // Roles are cluster-wide: the install created them with its own passwords.
    password = (role: string) => {
      const value =
        process.env[
          `KITBASE_ISOLATION_${role.replace('kitbase_', '').toUpperCase()}_PASSWORD`
        ];
      if (!value) throw new Error(`Missing install password for ${role}`);
      return value;
    };
  } else {
    container = await new PostgreSqlContainer('postgres:18').start();
    adminUrl = container.getConnectionUri();
  }
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = password(role);
    return url.toString();
  };
  const appUrl = roleUrl('kitbase_app');
  const sysUrl = roleUrl('kitbase_sys');
  backupUrl = roleUrl('kitbase_backup');
  await migrateDatabase({ adminUrl, appUrl, sysUrl, backupUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    appPoolSize: 1,
    logger: { info: () => undefined },
  });
  authDb = await createAuthDatabase(sysUrl);
  access = identity.createWorkspaceAccess(tenancy);
  const bus = new CommandBus({
    tenancy,
    commands: () => identity.workspaceCommands,
    events: identity.workspaceEvents,
    aggregates: identity.workspaceAggregates,
  });
  let otp = '';
  const auth = createAuth({
    database: authDb,
    origin,
    secret: 'tenant-isolation-test-secret-32-characters',
    mailer: {
      send(message) {
        otp = /\d{6}/.exec(message.subject)?.[0] ?? '';
        return Promise.resolve();
      },
    },
  });
  app = createApp({
    auth,
    origin,
    secret: 'tenant-isolation-test-secret-32-characters',
    workspaces: { access, bus },
  });
  const workspaces: string[] = [];
  for (let index = 0; index < 2; index++) {
    const email = `tenant-${String(index)}@example.test`;
    expect(
      (await request('/api/auth/login/start', 'POST', { email })).status,
    ).toBe(200);
    const response = await request('/api/auth/sign-in/email-otp', 'POST', {
      email,
      otp,
    });
    expect(response.status).toBe(200);
    cookies.push(
      response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; '),
    );
    const created = await request(
      '/api/workspaces',
      'POST',
      { name: `Tenant ${String(index)}`, idempotencyKey: crypto.randomUUID() },
      index,
    );
    expect(created.status).toBe(200);
    workspaces.push(
      ((await created.json()) as { workspaceId: string }).workspaceId,
    );
  }
  const workspaceA = workspaces[0];
  const workspaceB = workspaces[1];
  if (!workspaceA || !workspaceB) throw new Error('Missing tenant workspaces');
  a = workspaceA;
  b = workspaceB;
  for (const [index, workspaceId] of [a, b].entries()) {
    const invitation = await request(
      `/api/w/${workspaceId}/commands`,
      'POST',
      {
        commands: [
          {
            name: 'identity.invite_member',
            input: {
              email: `tenant-invite-${String(index)}@example.test`,
              role: 'staff',
            },
          },
        ],
        idempotencyKey: crypto.randomUUID(),
      },
      index,
    );
    expect(invitation.status).toBe(200);
    const draft = await request(
      `/api/w/${workspaceId}/commands/dry-run`,
      'POST',
      {
        commands: [
          {
            name: 'identity.rename_workspace',
            input: { name: `Preview ${String(index)}` },
          },
        ],
        idempotencyKey: crypto.randomUUID(),
      },
      index,
    );
    expect(draft.status).toBe(200);
  }
  const overview = (await (await request('/api/me')).json()) as {
    email: string;
  };
  const account = await sql<{
    account_id: string;
  }>`select account_id from identity.member where workspace_id=${a} and email=${overview.email}`.execute(
    admin,
  );
  const membership = await access.membership(
    account.rows[0]?.account_id ?? '',
    a,
  );
  if (membership?.status !== 'active') throw new Error('Missing tenant actor');
  actorA = membership.actor;
  const registry = createModuleRegistry(
    [
      defineModule({
        id: 'tenant_probe',
        version: '1.0.0',
        labelKey: 'probe.label',
        dependsOn: {},
        permissions: [],
        tables: {},
        commands: [],
        queries: [],
        events: [],
        migrations: './migrations',
        configDefaults: { nested: { kept: true, value: 'default' } },
      }),
    ],
    [
      {
        id: 'tenant_kit',
        version: '1.0.0',
        modules: { tenant_probe: '*' },
        config: { tenant_probe: { nested: { value: 'kit', kit: true } } },
      },
    ],
  );
  await registerDeployment(admin, {
    registry,
    build: 'tenant-test',
    actor: 'test',
  });
  for (const workspaceId of [a, b])
    await admin.transaction().execute(async (db) => {
      // Fixture writes retain the real guard/audit path and journal references.
      await activeCommand(db, workspaceId);
      await sql`select set_config('app.workspace_id',${workspaceId},true)`.execute(
        db,
      );
      await sql`insert into platform.module_install(workspace_id,module_id,version,status) values (${workspaceId},'tenant_probe','1.0.0','active')`.execute(
        db,
      );
      await sql`insert into platform.kit_install(workspace_id,kit_id,version) values (${workspaceId},'tenant_kit','1.0.0')`.execute(
        db,
      );
      await sql`insert into platform.workspace_overlay(workspace_id,module_id,config) values (${workspaceId},'tenant_probe',${JSON.stringify({ nested: { value: workspaceId } })}::jsonb)`.execute(
        db,
      );
      await sql`insert into platform.dispatch_cursor(workspace_id,subscriber,aggregate_type,aggregate_id,last_seq)
        values (${workspaceId},'tenant_probe.fixture','record',${crypto.randomUUID()},1)`.execute(
        db,
      );
      // C16-S01: workspace custom field definition and its undo snapshot.
      const fieldId = crypto.randomUUID();
      await sql`insert into platform.custom_field(workspace_id,id,entity,key,kind,label,pii,position,status,revision,created_at,updated_at)
        values (${workspaceId},${fieldId},'tenant_probe.record','probe','text','Probe',false,0,'active',1,now(),now())`.execute(
        db,
      );
      await sql`insert into platform.custom_field_snapshot(workspace_id,id,field_id,revision,label,pii,position,created_at)
        values (${workspaceId},${crypto.randomUUID()},${fieldId},1,'Probe',false,0,now())`.execute(
        db,
      );
      await sql`insert into platform.processed_event(workspace_id,subscriber,event_id)
        values (${workspaceId},'tenant_probe.fixture',${crypto.randomUUID()})`.execute(
        db,
      );
      await sql`insert into platform.consumer_cursor(workspace_id,subscriber,aggregate_type,aggregate_id,last_seq)
        values (${workspaceId},'tenant_probe.fixture','record',${crypto.randomUUID()},1)`.execute(
        db,
      );
      // K01-P2 (ADR-026 §4): one document number series per workspace.
      await sql`insert into platform.document_sequence(workspace_id,series,last_value)
        values (${workspaceId},'tenant_probe.fixture',1)`.execute(db);
    });
});
afterAll(async () => {
  await tenancy.close();
  await authDb.destroy();
  await admin.destroy();
  await container?.stop();
  if (installServer) {
    const server = new Kysely<unknown>({
      dialect: new PostgresDialect({ pool: createPool(installServer) }),
    });
    await sql`drop database if exists ${sql.id(scratchDatabase)} with (force)`.execute(
      server,
    );
    await server.destroy();
  }
});

describe('C01-S09 / PostgreSQL 18 tenant isolation', () => {
  it('C02-S03 reads installed snapshots and private config with permission and membership', async () => {
    const code = defineModule({
      id: 'tenant_probe',
      version: '1.1.0',
      labelKey: 'probe.label',
      dependsOn: {},
      permissions: [],
      tables: {},
      commands: [],
      queries: [],
      events: [],
      migrations: './migrations',
      configDefaults: { replaced: true },
    });
    const query = createWorkspaceRegistryQuery(createModuleRegistry([code]));
    const result = await query.execute(
      { actor: actorA, tenancy },
      { workspaceId: a },
    );
    expect(result.modules[0]).toMatchObject({
      installedVersion: '1.0.0',
      codeVersion: '1.1.0',
      unavailableReason: null,
      config: { nested: { kept: true, kit: true, value: a } },
    });
    await expect(
      query.execute({ actor: actorA, tenancy }, { workspaceId: b }),
    ).rejects.toThrow('workspace.forbidden');
    await expect(
      query.execute(
        { actor: { ...actorA, permissions: new Set() }, tenancy },
        { workspaceId: a },
      ),
    ).rejects.toThrow('workspace.forbidden');
    const missing = await createWorkspaceRegistryQuery(
      createModuleRegistry([]),
    ).execute({ actor: actorA, tenancy }, { workspaceId: a });
    expect(missing.modules[0]?.unavailableReason).toBe('code_missing');
    for (const [version, reason] of [
      ['2.0.0', 'major_mismatch'],
      ['0.9.0', 'major_mismatch'],
      ['1.0.0-beta.1', 'code_older_than_installed'],
    ]) {
      const incompatible = createWorkspaceRegistryQuery(
        createModuleRegistry([{ ...code, version }]),
      );
      const read = await incompatible.execute(
        { actor: actorA, tenancy },
        { workspaceId: a },
      );
      expect(read.modules[0]?.unavailableReason).toBe(reason);
      expect(read.modules[0]?.installedVersion).toBe('1.0.0');
    }
    for (const table of ['module_install', 'kit_install', 'workspace_overlay'])
      await expect(
        tenancy.withWorkspace(a, actorA, (db) =>
          sql`update ${sql.table(`platform.${table}`)} set workspace_id=${a}`.execute(
            db,
          ),
        ),
      ).rejects.toThrow();
  });
  it('T1/AC1 scans every migrated tenant table and business guard, unique, FK, view and function', async () => {
    const { tables, violations } = await inspectTenantCatalog(admin);
    expect(tables.length).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  it('T1 counterexample reports the exact unprotected table, including a global schema', async () => {
    await admin.transaction().execute(async (db) => {
      await sql`create table platform.s09_missing_rls (workspace_id uuid not null,id uuid not null)`.execute(
        db,
      );
      await sql`create table auth.s09_missing_rls (workspace_id uuid not null,id uuid not null)`.execute(
        db,
      );
      await sql`create table auth.s09_generated_workspace (
        workspace_id uuid generated always as ('00000000-0000-4000-8000-000000000009'::uuid) stored not null,
        id uuid not null
      )`.execute(db);
      const { tables, violations } = await inspectTenantCatalog(db);
      for (const name of [
        'platform.s09_missing_rls',
        'auth.s09_missing_rls',
        'auth.s09_generated_workspace',
      ]) {
        expect(violations).toContainEqual({
          table: name,
          condition: 'RLS disabled',
        });
        expect(violations).toContainEqual({
          table: name,
          condition: 'RLS not forced',
        });
        expect(missingTenantFixtures(tables, tenantFixtures)).toContain(
          `Missing tenant fixture: ${name}`,
        );
      }
      await sql`drop table platform.s09_missing_rls,auth.s09_missing_rls,auth.s09_generated_workspace`.execute(
        db,
      );
    });
  });

  it('T1 counterexamples catch unsafe unique/FK, missing triggers, views and definer functions', async () => {
    await admin.transaction().execute(async (db) => {
      await sql`create schema s09_probe`.execute(db);
      await sql`create table s09_probe.parent(workspace_id uuid not null,id uuid not null unique,primary key(workspace_id,id))`.execute(
        db,
      );
      await sql`create table s09_probe.child(workspace_id uuid not null,id uuid not null,parent_id uuid references s09_probe.parent(id),primary key(workspace_id,id))`.execute(
        db,
      );
      await sql`select platform.register_tenant_table('s09_probe.parent'),platform.register_tenant_table('s09_probe.child')`.execute(
        db,
      );
      await sql`create view s09_probe.unsafe_view as select * from s09_probe.parent`.execute(
        db,
      );
      await sql`create function s09_probe.unsafe_function() returns integer language sql security definer as 'select 1'`.execute(
        db,
      );
      const { violations } = await inspectTenantCatalog(db);
      expect(violations).toEqual(
        expect.arrayContaining([
          {
            table: 's09_probe.parent',
            condition: 'unique index parent_id_key omits workspace_id',
          },
          {
            table: 's09_probe.child',
            condition:
              'foreign key child_parent_id_fkey omits tenant pair to s09_probe.parent',
          },
          {
            table: 's09_probe.child',
            condition: 'missing or disabled require_command trigger',
          },
          {
            table: 's09_probe.child',
            condition: 'missing or disabled capture_change trigger',
          },
          {
            table: 's09_probe.unsafe_view',
            condition: 'view lacks security_invoker',
          },
          {
            table: 's09_probe.unsafe_function',
            condition: 'SECURITY DEFINER function',
          },
        ]),
      );
      await sql`drop schema s09_probe cascade`.execute(db);
    });
  });

  it('T2/AC5 runtime roles are restricted and system grants match ADR-014 exactly', async () => {
    const unsafeRoles =
      await sql`select rolname from pg_roles r where rolname in ('kitbase_app','kitbase_sys')
      and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit
        or exists(select 1 from pg_auth_members where member=r.oid)
        or exists(select 1 from pg_class where relowner=r.oid))`.execute(admin);
    expect(unsafeRoles.rows).toEqual([]);
    const tables = await sql<{
      name: string;
      columns: string[];
    }>`select n.nspname||'.'||c.relname as name,
      array(select a.attname::text from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped) as columns
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where c.relkind in ('r','p') and n.nspname<>'information_schema' and n.nspname not like 'pg_%'`.execute(
      admin,
    );
    const grants = Object.entries(systemTables) as [
      string,
      readonly string[],
    ][];
    for (const table of tables.rows) {
      const allowed =
        grants.find(([pattern]) =>
          pattern.endsWith('.*')
            ? table.name.startsWith(pattern.slice(0, -1))
            : pattern === table.name,
        )?.[1] ?? [];
      for (const privilege of [
        'select',
        'insert',
        'update',
        'delete',
        'truncate',
        'references',
        'trigger',
        'maintain',
      ]) {
        const result = await sql<{
          allowed: boolean;
        }>`select has_table_privilege('kitbase_sys',${table.name},${privilege}) as allowed`.execute(
          admin,
        );
        expect(result.rows[0]?.allowed, `${table.name}: sys ${privilege}`).toBe(
          allowed.includes(privilege),
        );
      }
      for (const privilege of ['select', 'insert', 'update', 'references']) {
        for (const column of table.columns) {
          const expected =
            allowed.includes(privilege) ||
            allowed.some(
              (grant) =>
                grant.startsWith(`${privilege}:`) &&
                grant
                  .slice(privilege.length + 1)
                  .split(',')
                  .includes(column),
            );
          const result = await sql<{
            allowed: boolean;
          }>`select has_column_privilege('kitbase_sys',${table.name},${column},${privilege}) as allowed`.execute(
            admin,
          );
          expect(
            result.rows[0]?.allowed,
            `${table.name}.${column}: sys ${privilege}`,
          ).toBe(expected);
        }
      }
    }
    for (const name of [
      'identity.account_state',
      'identity.signup_allowlist',
      'auth.user',
    ]) {
      for (const privilege of [
        'select',
        'insert',
        'update',
        'delete',
        'truncate',
        'references',
        'trigger',
      ]) {
        const result = await sql<{
          allowed: boolean;
        }>`select has_any_column_privilege('kitbase_app',${name},'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('kitbase_app',${name},${privilege}) as allowed`.execute(
          admin,
        );
        expect(result.rows[0]?.allowed, `${name}: app ${privilege}`).toBe(
          false,
        );
      }
    }
    const moduleAccess =
      await sql`select nspname from pg_namespace where nspname not in ('platform','identity','auth','public','information_schema')
      and nspname not like 'pg_%' and has_schema_privilege('kitbase_sys',oid,'USAGE')`.execute(
        admin,
      );
    expect(moduleAccess.rows).toEqual([]);
    const sequenceAccess = await sql`select n.nspname||'.'||c.relname as name
      from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='S'
      and n.nspname not like 'pg_%'
      and case when c.relkind='S' then has_sequence_privilege('kitbase_sys',c.oid,'USAGE,SELECT,UPDATE') else false end`.execute(
      admin,
    );
    expect(sequenceAccess.rows).toEqual([]);
  });

  it('T2 ADR-023 §6 kitbase_backup reads every workspace but writes nothing except platform.ops_run', async () => {
    const role = await sql<{
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
      rolreplication: boolean;
      rolcanlogin: boolean;
      reads_all: boolean;
      other_roles: string[];
    }>`select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolcanlogin,
        pg_has_role(r.oid, 'pg_read_all_data', 'usage') as reads_all,
        array(select g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.roleid
          where m.member = r.oid and g.rolname <> 'pg_read_all_data') as other_roles
      from pg_roles r where rolname = 'kitbase_backup'`.execute(admin);
    expect(role.rows).toEqual([
      {
        rolsuper: false,
        rolbypassrls: true,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolcanlogin: true,
        reads_all: true,
        other_roles: [],
      },
    ]);
    // The other runtime roles keep "no role BYPASSRLS" (ADR-003).
    const bypass =
      await sql`select rolname from pg_roles where rolbypassrls and not rolsuper and rolname like 'kitbase%' and rolname <> 'kitbase_backup'`.execute(
        admin,
      );
    expect(bypass.rows).toEqual([]);
    const owned =
      await sql`select c.relname from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = 'kitbase_backup'
        union all select nspname from pg_namespace n join pg_roles r on r.oid = n.nspowner where r.rolname = 'kitbase_backup'`.execute(
        admin,
      );
    expect(owned.rows).toEqual([]);
    const writes = await sql<{ name: string; privilege: string }>`
      select n.nspname || '.' || c.relname as name, p.privilege
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) as p(privilege)
      where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not like 'pg\_%' and n.nspname <> 'information_schema'
        and has_table_privilege('kitbase_backup', c.oid, p.privilege)
      order by 1, 2`.execute(admin);
    expect(writes.rows).toEqual([
      { name: 'platform.ops_run', privilege: 'INSERT' },
    ]);
    const ddl = await sql<{ name: string }>`
      select nspname as name from pg_namespace
      where has_schema_privilege('kitbase_backup', oid, 'CREATE')
      union all select current_database() where has_database_privilege('kitbase_backup', current_database(), 'CREATE')
        or has_database_privilege('kitbase_backup', current_database(), 'TEMP')`.execute(
      admin,
    );
    expect(ddl.rows).toEqual([]);

    // Logged in as the role: rows of both workspaces, despite FORCE RLS.
    const backup = new Kysely<unknown>({
      dialect: new PostgresDialect({ pool: createPool(backupUrl, { max: 1 }) }),
    });
    try {
      const seen = await sql<{ id: string }>`
        select workspace_id as id from identity.member where workspace_id in (${a}, ${b})
        union select workspace_id from platform.outbox_event where workspace_id in (${a}, ${b})`.execute(
        backup,
      );
      expect(seen.rows.map(({ id }) => id).sort()).toEqual([a, b].sort());
      await expect(
        sql`update identity.workspace set name = name where id = ${a}`.execute(
          backup,
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        sql`delete from platform.outbox_event where workspace_id = ${b}`.execute(
          backup,
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        sql`create table platform.backup_probe (id int)`.execute(backup),
      ).rejects.toMatchObject({ code: '42501' });
      await sql`insert into platform.ops_run (kind, started_at, outcome, code, details)
        values ('backup', now(), 'failed', 'backup.disk_low', '{}'::jsonb)`.execute(
        backup,
      );
      await expect(
        sql`delete from platform.ops_run`.execute(backup),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await backup.destroy();
    }
    await sql`delete from platform.ops_run where code = 'backup.disk_low'`.execute(
      admin,
    );
  });

  it('T3/AC1/3/4 requires fixtures for every catalog table, rejects foreign inserts and hides foreign updates/deletes', async () => {
    const { tables } = await inspectTenantCatalog(admin);
    expect(missingTenantFixtures(tables, tenantFixtures)).toEqual([]);
    expect(
      missingTenantFixtures(
        [
          {
            name: 'future.new_table',
            tenantColumn: 'workspace_id',
            columns: [],
          },
        ],
        tenantFixtures,
      ),
    ).toEqual(['Missing tenant fixture: future.new_table']);
    const before = await snapshot(b);
    for (const table of tables) {
      const foreignRows = before[table.name];
      expect(
        foreignRows?.length,
        `${table.name}: fixture B is required`,
      ).toBeGreaterThan(0);
      if (table.name === 'platform.dispatch_cursor') {
        // ADR-017 §3: this infrastructure state is written only by the dispatcher.
        // Both workspaces are seeded above; app privileges must deny every operation.
        for (const workspaceId of [a, b]) {
          for (const query of [
            sql`select * from platform.dispatch_cursor`,
            sql`insert into platform.dispatch_cursor(workspace_id,subscriber,aggregate_type,aggregate_id,last_seq) values (${b},'tenant_probe.denied','record',${crypto.randomUUID()},1)`,
            sql`update platform.dispatch_cursor set last_seq=last_seq+1 where workspace_id=${b}`,
            sql`delete from platform.dispatch_cursor where workspace_id=${b}`,
          ])
            await expect(
              tenancy.withWorkspace(workspaceId, actorA, (db) =>
                query.execute(db),
              ),
            ).rejects.toMatchObject({ code: '42501' });
        }
        await expect(
          withUnscopedAppTransaction(tenancy, (db) =>
            sql`select * from platform.dispatch_cursor`.execute(db),
          ),
        ).rejects.toMatchObject({ code: '42501' });
        continue;
      }
      await tenancy.withWorkspace(a, actorA, async (db) => {
        const visible = await sql<{
          tenant: string;
        }>`select ${sql.ref(table.tenantColumn)} as tenant from ${sql.table(table.name)}`.execute(
          db,
        );
        expect(
          visible.rows.length,
          `${table.name}: fixture A is required`,
        ).toBeGreaterThan(0);
        expect(
          visible.rows.every((row) => row.tenant === a),
          `${table.name}: only A visible`,
        ).toBe(true);
        const count = await sql<{
          count: string;
        }>`select count(*) as count from ${sql.table(table.name)} where ${sql.ref(table.tenantColumn)}=${b}`.execute(
          db,
        );
        expect(count.rows[0]?.count, `${table.name}: B count`).toBe('0');
        const updated =
          await sql`update ${sql.table(table.name)} set ${sql.ref(table.tenantColumn)}=${b} where ${sql.ref(table.tenantColumn)}=${b}`.execute(
            db,
          );
        const deleted =
          await sql`delete from ${sql.table(table.name)} where ${sql.ref(table.tenantColumn)}=${b}`.execute(
            db,
          );
        expect(updated.numAffectedRows, `${table.name}: B UPDATE`).toBe(0n);
        expect(deleted.numAffectedRows, `${table.name}: B DELETE`).toBe(0n);
      });
      await withUnscopedAppTransaction(tenancy, async (db) => {
        const rows = await sql`select * from ${sql.table(table.name)}`.execute(
          db,
        );
        expect(rows.rows, `${table.name}: no workspace context`).toEqual([]);
      });
      await expect(
        tenancy.withWorkspace(a, actorA, async (db) => {
          await activeCommand(db);
          const columns = sql.join(
            table.columns.map((column) => sql.ref(column)),
          );
          await sql`insert into ${sql.table(table.name)} (${columns})
          select ${columns} from jsonb_populate_record(null::${sql.table(table.name)},${JSON.stringify(foreignRows?.[0])}::jsonb)`.execute(
            db,
          );
        }),
        `${table.name}: reject INSERT B by RLS`,
      ).rejects.toMatchObject({
        code: '42501',
        message: expect.stringContaining('row-level security') as unknown,
      });
    }
    expect(await snapshot(b)).toEqual(before);
  });

  it('T5/AC2 automatically checks every registered command and exported query against B', async () => {
    const before = await snapshot(b);
    const foreignMembers = await sql<{
      id: string;
    }>`select id from identity.member where workspace_id=${b} and status='active' limit 1`.execute(
      admin,
    );
    const foreignMemberId = foreignMembers.rows[0]?.id;
    if (!foreignMemberId) throw new Error('Missing tenant B member fixture');
    const commandCases: Record<string, object> = {
      'identity.create_workspace': { name: 'Foreign create' },
      'identity.rename_workspace': { name: 'Foreign rename' },
      'identity.invite_member': {
        email: 'foreign-invite@example.test',
        role: 'staff',
      },
      'identity.resend_invitation': { invitationId: crypto.randomUUID() },
      'identity.revoke_invitation': { invitationId: crypto.randomUUID() },
      'identity.change_member_role': {
        memberId: foreignMemberId,
        role: 'staff',
      },
      'identity.remove_member': { memberId: foreignMemberId },
      'identity.accept_invitation': {
        invitationId: crypto.randomUUID(),
        sendSeq: 1,
      },
    };
    expect(
      identity.workspaceCommands.map((command) => command.name).sort(),
    ).toEqual(Object.keys(commandCases).sort());
    for (const command of identity.workspaceCommands) {
      // The authenticated route binds the command bus to its workspace. Test
      // A's real session with B's ID, including account commands which must
      // never enter the workspace endpoint.
      const result = await request(`/api/w/${b}/commands`, 'POST', {
        idempotencyKey: crypto.randomUUID(),
        commands: [{ name: command.name, input: commandCases[command.name] }],
      });
      expect(result.status, command.name).toBe(404);
      expect(await result.json(), command.name).toEqual({ code: 'NOT_FOUND' });
    }
    const queryCases: Record<string, () => Promise<void>> = {
      'identity.list_members': async () => {
        await expect(
          identity.listMembers.execute(
            { actor: actorA, tenancy },
            { workspaceId: b },
          ),
        ).rejects.toThrow('NOT_FOUND');
      },
      'identity.get_workspace_context': async () => {
        await expect(
          identity.getWorkspaceContext.execute(
            { actor: actorA, tenancy },
            { workspaceId: b },
          ),
        ).rejects.toThrow('NOT_FOUND');
      },
      'identity.get_account_overview': async () => {
        const overview = await identity.getAccountOverview.execute(
          {
            actor: {
              kind: 'account',
              accountId: actorA.accountId,
              email: 'tenant-0@example.test',
            },
            tenancy,
          },
          {},
        );
        expect(overview.workspaces.map((workspace) => workspace.id)).toEqual([
          a,
        ]);
      },
    };
    const queries = Object.values(identity).filter(
      (
        value,
      ): value is
        | typeof identity.getWorkspaceContext
        | typeof identity.getAccountOverview =>
        typeof value === 'object' && 'execute' in value && 'name' in value,
    );
    expect(queries.map((query) => query.name).sort()).toEqual(
      Object.keys(queryCases).sort(),
    );
    for (const query of queries) await queryCases[query.name]?.();
    expect(await snapshot(b)).toEqual(before);
  });

  it('C05-S02/C06-S05 omits workspace B ids and filter matches from list reads in A', async () => {
    const query = defineCollectionQuery({
      name: 'identity.list_fixture',
      entity: 'identity.member',
      permission: 'identity.fixture',
      fields: ['email'],
      filters: ['email'],
      sorts: [],
    });
    const module = defineModule({
      id: 'identity',
      version: '1.0.0',
      labelKey: 'fixture',
      dependsOn: {},
      permissions: [{ key: 'identity.fixture', labelKey: 'fixture' }],
      commands: [],
      queries: [query],
      events: [],
      migrations: './migrations',
      tables: {
        member: { labelKey: 'fixture', columns: { email: { kind: 'email' } } },
      },
    });
    const actor = { ...actorA, permissions: new Set(['identity.fixture']) };
    const rows = (
      await sql<{
        id: string;
        workspace_id: string;
        email: string;
      }>`select id,workspace_id,email from identity.member where workspace_id in (${a},${b})`.execute(
        admin,
      )
    ).rows;
    const result = await tenancy.withWorkspace(
      a,
      actor,
      (db) =>
        query.execute(
          { actor, collection: collectionLookup(db, a, actor, [module]) },
          { ids: [...rows.map((row) => row.id), crypto.randomUUID()] },
        ),
      { readOnly: true, isolationLevel: 'repeatable read' },
    );
    expect(result.items.map((item) => item.id).sort()).toEqual(
      rows
        .filter((row) => row.workspace_id === a)
        .map((row) => row.id)
        .sort(),
    );
    const foreign = rows.find((row) => row.workspace_id === b);
    if (!foreign) throw new Error('workspace B fixture missing');
    const filtered = await tenancy.withWorkspace(
      a,
      actor,
      (db) =>
        query.execute(
          { actor, collection: collectionLookup(db, a, actor, [module]) },
          { filter: { email: { eq: foreign.email } } },
        ),
      { readOnly: true, isolationLevel: 'repeatable read' },
    );
    expect(filtered).toEqual({ items: [], nextCursor: null });
  });

  it('T5/AC2 enumerates every Hono workspace route with a real A session and B URL', async () => {
    const before = await snapshot(b);
    const routeCases: Record<string, object | undefined> = {
      'GET /api/w/:workspaceId/me': undefined,
      'GET /api/w/:workspaceId/applications': undefined,
      'GET /api/w/:workspaceId/members': undefined,
      'GET /api/w/:workspaceId/changesets/:id': undefined,
      'GET /api/w/:workspaceId/runs/:id': undefined,
      'GET /api/w/:workspaceId/history': undefined,
      'GET /api/w/:workspaceId/history/:id': undefined,
      'POST /api/w/:workspaceId/runs/:id/undo': undefined,
      'POST /api/w/:workspaceId/changesets/:id/preview': undefined,
      'POST /api/w/:workspaceId/changesets/:id/apply': undefined,
      'POST /api/w/:workspaceId/changesets/:id/discard': undefined,
      'POST /api/w/:workspaceId/queries': {
        queries: [
          {
            name: 'contacts.list_contacts',
            input: { ids: [crypto.randomUUID()] },
          },
        ],
      },
      'POST /api/w/:workspaceId/commands/dry-run': {
        commands: [
          {
            name: 'identity.rename_workspace',
            input: { name: 'Foreign preview' },
          },
        ],
        idempotencyKey: crypto.randomUUID(),
      },
      'POST /api/w/:workspaceId/commands': {
        commands: [
          {
            name: 'identity.rename_workspace',
            input: { name: 'Foreign rename' },
          },
        ],
        idempotencyKey: crypto.randomUUID(),
      },
    };
    const routes = app.routes.filter((route) =>
      route.path.startsWith('/api/w/:'),
    );
    expect(
      [
        ...new Set(routes.map((route) => `${route.method} ${route.path}`)),
      ].sort(),
    ).toEqual(Object.keys(routeCases).sort());
    for (const route of routes) {
      const key = `${route.method} ${route.path}`;
      const response = await request(
        route.path.replace(/:[^/]+/g, b),
        route.method,
        routeCases[key],
      );
      expect(response.status, key).toBe(404);
      expect(await response.json(), key).toEqual({ code: 'NOT_FOUND' });
    }
    expect(
      (await request('/api/me/last-workspace', 'PUT', { workspaceId: b }))
        .status,
    ).toBe(404);
    expect(await snapshot(b)).toEqual(before);
    expect((await request(`/api/w/${b}/me`, 'GET', undefined, 1)).status).toBe(
      200,
    );
  });
});
