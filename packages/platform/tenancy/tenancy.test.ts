import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from './pool.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTenancy, type Tenancy } from './index.js';
import { migrateDatabase } from './migrations/runner.js';

interface TestDatabase {
  'tenancy_test.probe': { id: string; workspace_id: string };
}
const workspaceA = '0a30da9e-6fc0-4c92-8f34-26d77808e091';
const workspaceB = 'af8e74d4-a001-4c58-a004-1f58d22441ce';
const actor = {
  kind: 'user' as const,
  role: 'owner' as const,
  accountId: '7f0bd02f-df35-41a5-bad0-8753d749d0d6',
};
const logger = { info: vi.fn() };
let container: StartedPostgreSqlContainer | undefined;
let admin: Kysely<TestDatabase>;
let tenancy: Tenancy<TestDatabase>;
const cleanup: {
  admin?: Kysely<TestDatabase>;
  tenancy?: Tenancy<TestDatabase>;
} = {};
let adminUrl: string;
let appUrl: string;
let sysUrl: string;
function roleUrl(url: string, role: string): string {
  const result = new URL(url);
  result.username = role;
  result.password = `${role}_test`;
  return result.toString();
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL) {
    adminUrl = process.env.TEST_DATABASE_URL;
  } else {
    container = await new PostgreSqlContainer('postgres:18').start();
    adminUrl = container.getConnectionUri();
  }
  appUrl = roleUrl(adminUrl, 'kitbase_app');
  sysUrl = roleUrl(adminUrl, 'kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely<TestDatabase>({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  cleanup.admin = admin;
  await sql`create schema tenancy_test authorization kitbase_owner`.execute(
    admin,
  );
  await sql`set role kitbase_owner`.execute(admin);
  await sql`create table tenancy_test.probe (id uuid not null, workspace_id uuid not null, primary key (workspace_id, id))`.execute(
    admin,
  );
  await sql`select platform.register_tenant_table('tenancy_test.probe'::regclass)`.execute(
    admin,
  );
  await sql`reset role`.execute(admin);
  tenancy = await createTenancy<TestDatabase>({
    appUrl,
    sysUrl,
    appPoolSize: 1,
    logger,
  });
  cleanup.tenancy = tenancy;
  for (const workspaceId of [workspaceA, workspaceB]) {
    await tenancy.withWorkspace(workspaceId, actor, async (tx) => {
      await tx
        .insertInto('tenancy_test.probe')
        .values({ id: workspaceId, workspace_id: workspaceId })
        .execute();
    });
  }
});
afterAll(async () => {
  await cleanup.tenancy?.close();
  if (cleanup.admin) {
    await sql`drop schema if exists tenancy_test cascade`.execute(
      cleanup.admin,
    );
    await cleanup.admin.destroy();
  }
  await container?.stop();
});

describe('foundation migrations', () => {
  it('does not apply any migration on the second run', async () => {
    const results = await migrateDatabase({ adminUrl, appUrl, sysUrl });
    expect(results).toEqual([]);
  });
  it('records every successful run in platform.ops_run with the release version (ADR-023 §8)', async () => {
    await migrateDatabase({
      adminUrl,
      appUrl,
      sysUrl,
      kitbaseVersion: '0.5.0',
    });
    const runs = await sql<{
      kind: string;
      outcome: string;
      code: string | null;
      kitbase_version: string | null;
      details: unknown;
      ordered: boolean;
    }>`select kind, outcome, code, kitbase_version, details, started_at <= finished_at as ordered
      from platform.ops_run order by finished_at desc limit 1`.execute(admin);
    expect(runs.rows).toEqual([
      {
        kind: 'migrate',
        outcome: 'ok',
        code: null,
        kitbase_version: '0.5.0',
        details: { applied: 0 },
        ordered: true,
      },
    ]);
    // Without a backup password the role exists only so grants resolve.
    const backup = await sql<{
      rolcanlogin: boolean;
      rolbypassrls: boolean;
    }>`select rolcanlogin, rolbypassrls from pg_roles where rolname = 'kitbase_backup'`.execute(
      admin,
    );
    expect(backup.rows).toEqual([{ rolcanlogin: false, rolbypassrls: true }]);
  });
  it('prunes platform.ops_run rows older than 400 days on every migrate (ADR-023 §8)', async () => {
    const inserted = await sql<{ id: string; age: number }>`
      insert into platform.ops_run (kind, started_at, finished_at, outcome)
      values
        ('backup', now() - interval '401 days', now() - interval '401 days', 'ok'),
        ('backup', now() - interval '399 days', now() - interval '399 days', 'ok')
      returning id, extract(day from now() - finished_at)::int as age`.execute(
      admin,
    );
    const ids = new Map(inserted.rows.map((row) => [row.age, row.id]));
    await migrateDatabase({
      adminUrl,
      appUrl,
      sysUrl,
      kitbaseVersion: '0.5.1',
    });
    const remaining = await sql<{
      id: string;
    }>`select id from platform.ops_run where id in (${ids.get(401)}, ${ids.get(399)})`.execute(
      admin,
    );
    expect(remaining.rows).toEqual([{ id: ids.get(399) }]);
    const latest = await sql<{
      kind: string;
      outcome: string;
      kitbase_version: string | null;
    }>`select kind, outcome, kitbase_version from platform.ops_run
      order by finished_at desc limit 1`.execute(admin);
    expect(latest.rows).toEqual([
      { kind: 'migrate', outcome: 'ok', kitbase_version: '0.5.1' },
    ]);
  });
  it('creates the base schemas and only invoker functions', async () => {
    const schemas = await sql<{
      nspname: string;
    }>`select nspname from pg_namespace where nspname in ('platform','identity','auth')`.execute(
      admin,
    );
    expect(schemas.rows.map((row) => row.nspname).sort()).toEqual([
      'auth',
      'identity',
      'platform',
    ]);
    const functions = await sql<{
      proname: string;
      prosecdef: boolean;
    }>`select proname, prosecdef from pg_proc join pg_namespace on pronamespace = pg_namespace.oid where nspname = 'platform'`.execute(
      admin,
    );
    expect(functions.rows.map((row) => row.proname).sort()).toEqual([
      'capture_change',
      'current_workspace_id',
      // C16-S04 (ADR-025 §3.3, §3.4): Relation integrity, all invoker.
      'guard_relation_target',
      'immutable_snapshot',
      'lock_relation_targets',
      'notify_outbox_event',
      'referencing_entities',
      'register_business_table',
      'register_relation_target',
      'register_tenant_table',
      // K01-S04 (ADR-026 §2.1): append-only ledger trigger, invoker.
      'reject_row_change',
      'relation_referencing_entities',
      'require_command',
      'vn_fold',
      'vn_phone',
      'vn_search',
    ]);
    expect(functions.rows.every((row) => !row.prosecdef)).toBe(true);
  });
});

describe('T2: roles cannot bypass tenant isolation', () => {
  it('uses safe runtime roles, no role memberships or owned tables, and enforces the timeout', async () => {
    const roles = await sql<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
      rolinherit: boolean;
    }>`select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit from pg_roles where rolname in ('kitbase_app','kitbase_sys','kitbase_owner')`.execute(
      admin,
    );
    expect(roles.rows).toHaveLength(3);
    for (const role of roles.rows) {
      expect(role).toMatchObject({
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolinherit: false,
      });
    }
    const owned =
      await sql`select 1 from pg_class c join pg_roles r on c.relowner = r.oid where r.rolname in ('kitbase_app','kitbase_sys')`.execute(
        admin,
      );
    expect(owned.rows).toHaveLength(0);
    const memberships =
      await sql`select 1 from pg_auth_members where member in (select oid from pg_roles where rolname in ('kitbase_app','kitbase_sys'))`.execute(
        admin,
      );
    expect(memberships.rows).toHaveLength(0);
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      const timeout = await sql<{
        idle_in_transaction_session_timeout: string;
      }>`show idle_in_transaction_session_timeout`.execute(tx);
      expect(timeout.rows[0]?.idle_in_transaction_session_timeout).toBe('10s');
      const privileges = await sql<{
        create_schema: boolean;
        temp: boolean;
      }>`select has_database_privilege(current_user, current_database(), 'CREATE') as create_schema, has_database_privilege(current_user, current_database(), 'TEMP') as temp`.execute(
        tx,
      );
      expect(privileges.rows[0]).toEqual({ create_schema: false, temp: false });
    });
  });
  it('denies system access to the module schema and records its purpose', async () => {
    await tenancy.withSystem('auth.session', async (tx) => {
      const privileges = await sql<{
        allowed: boolean;
      }>`select has_schema_privilege(current_user, 'tenancy_test', 'USAGE') as allowed`.execute(
        tx,
      );
      expect(privileges.rows[0]?.allowed).toBe(false);
    });
    expect(logger.info).toHaveBeenCalledWith(
      { purpose: 'auth.session' },
      'System transaction',
    );
    await expect(
      tenancy.withSystem('auth.session', async (tx) =>
        tx.selectFrom('tenancy_test.probe').selectAll().execute(),
      ),
    ).rejects.toThrow(/permission denied/);
  });
  it('rejects unsafe credentials before exposing a tenancy context', async () => {
    await expect(
      createTenancy({ appUrl: adminUrl, sysUrl, logger }),
    ).rejects.toThrow(/kitbase_app/);
  });
  it('forces RLS even on the table owner and denies runtime DDL', async () => {
    await admin.transaction().execute(async (tx) => {
      await sql`set local role kitbase_owner`.execute(tx);
      expect(
        await tx.selectFrom('tenancy_test.probe').selectAll().execute(),
      ).toEqual([]);
    });
    await expect(
      tenancy.withWorkspace(workspaceA, actor, async (tx) =>
        sql`create table identity.forbidden(id uuid)`.execute(tx),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('T4: one reused connection never retains workspace context', () => {
  it('alternates 100 transactions with unscoped reads on the exact same backend', async () => {
    let backendPid: number | undefined;
    for (let index = 0; index < 100; index++) {
      const workspaceId = index % 2 === 0 ? workspaceA : workspaceB;
      await tenancy.withWorkspace(workspaceId, actor, async (tx) => {
        const context = await sql<{
          pid: number;
          actor: string;
        }>`select pg_backend_pid() as pid, current_setting('app.actor') as actor`.execute(
          tx,
        );
        backendPid ??= context.rows[0]?.pid;
        expect(context.rows[0]?.pid).toBe(backendPid);
        expect(JSON.parse(context.rows[0]?.actor ?? '{}')).toEqual(actor);
        expect(
          await tx.selectFrom('tenancy_test.probe').selectAll().execute(),
        ).toEqual([{ id: workspaceId, workspace_id: workspaceId }]);
      });
      // White-box access only inside tenancy tests: production never exposes its pool.
      const { withUnscopedAppTransaction } =
        await import('./internal/testing.js');
      await withUnscopedAppTransaction(tenancy, async (tx) => {
        const context = await sql<{
          pid: number;
          workspace: string | null;
          actor: string | null;
        }>`select pg_backend_pid() as pid, platform.current_workspace_id()::text as workspace, nullif(current_setting('app.actor', true),'') as actor`.execute(
          tx,
        );
        expect(context.rows[0]).toEqual({
          pid: backendPid,
          workspace: null,
          actor: null,
        });
        expect(
          await tx.selectFrom('tenancy_test.probe').selectAll().execute(),
        ).toEqual([]);
      });
    }
  });
  it('rolls back data and clears context after a failing callback', async () => {
    await expect(
      tenancy.withWorkspace(workspaceA, actor, async (tx) => {
        await tx.deleteFrom('tenancy_test.probe').execute();
        throw new Error('rollback probe');
      }),
    ).rejects.toThrow('rollback probe');
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      expect(
        await tx.selectFrom('tenancy_test.probe').selectAll().execute(),
      ).toHaveLength(1);
    });
    const { withUnscopedAppTransaction } =
      await import('./internal/testing.js');
    await withUnscopedAppTransaction(tenancy, async (tx) => {
      expect(
        await tx.selectFrom('tenancy_test.probe').selectAll().execute(),
      ).toEqual([]);
    });
  });
  it('blocks cross-workspace INSERT, UPDATE and DELETE', async () => {
    await expect(
      tenancy.withWorkspace(workspaceA, actor, async (tx) =>
        tx
          .insertInto('tenancy_test.probe')
          .values({ id: actor.accountId, workspace_id: workspaceB })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/);
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      expect(
        (
          await tx
            .updateTable('tenancy_test.probe')
            .set({ id: actor.accountId })
            .where('workspace_id', '=', workspaceB)
            .executeTakeFirst()
        ).numUpdatedRows,
      ).toBe(0n);
      expect(
        (
          await tx
            .deleteFrom('tenancy_test.probe')
            .where('workspace_id', '=', workspaceB)
            .executeTakeFirst()
        ).numDeletedRows,
      ).toBe(0n);
    });
  });
  it('validates workspace and actor before opening a transaction', async () => {
    await expect(
      tenancy.withWorkspace('invalid', actor, () => Promise.resolve(undefined)),
    ).rejects.toThrow();
    await expect(
      tenancy.withWorkspace(workspaceA, { ...actor, accountId: '' }, () =>
        Promise.resolve(undefined),
      ),
    ).rejects.toThrow();
  });
});
