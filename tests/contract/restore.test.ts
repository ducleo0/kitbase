import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  resolvePermissions,
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../packages/platform/registry/kit-install.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import type { UserActor } from '../../packages/sdk/src/command.js';
import {
  bootstrapDatabase,
  migrateDatabase,
  type MigrationOptions,
} from '../../packages/platform/tenancy/migrations/runner.js';
import { withDatabase } from '../../packages/platform/tenancy/migrations/cli.js';
import { inspectTenantCatalog } from './tenant-catalog.js';

// C14-S02 / ADR-023 §7 steps 6-7 with real Postgres and pg_dump/pg_restore:
// `migrate bootstrap` on an empty database, `pg_restore --single-transaction
// --exit-on-error`, then `migrate` with the startup check. The shell part
// (confirmation, swap, services) is covered by infra/selfhost/smoke.sh.
const registry = createProductRegistry();
const deployment = { registry, build: 'restore-test', actor: 'test' };
const access = createWorkspaceModuleAccess(() => registry);
const userId = crypto.randomUUID();
let workspaceA = '';
let workspaceB = '';
let tenancy: Tenancy<unknown> | undefined;
let source: StartedPostgreSqlContainer;
let fresh: StartedPostgreSqlContainer;
let sourceOptions: MigrationOptions;
let sourceAdmin: Kysely<unknown>;
let dumpBase64: string;
const opened: Kysely<unknown>[] = [];

function connect(url: string): Kysely<unknown> {
  const db = new Kysely<unknown>({
    dialect: new PostgresDialect({ pool: createPool(url) }),
  });
  opened.push(db);
  return db;
}

function roleUrl(adminUrl: string, role: string, password: string): string {
  const url = new URL(adminUrl);
  url.username = role;
  url.password = password;
  return url.toString();
}

function optionsFor(adminUrl: string, secret: string): MigrationOptions {
  return {
    adminUrl,
    appUrl: roleUrl(adminUrl, 'kitbase_app', `app-${secret}`),
    sysUrl: roleUrl(adminUrl, 'kitbase_sys', `sys-${secret}`),
    backupUrl: roleUrl(adminUrl, 'kitbase_backup', `backup-${secret}`),
    kitbaseVersion: '0.6.0',
    moduleMigrations: productModuleMigrations,
    deployment,
  };
}

function onDatabase(options: MigrationOptions, name: string): MigrationOptions {
  return {
    ...options,
    adminUrl: withDatabase(options.adminUrl, name),
    appUrl: withDatabase(options.appUrl, name),
    sysUrl: withDatabase(options.sysUrl, name),
    ...(options.backupUrl
      ? { backupUrl: withDatabase(options.backupUrl, name) }
      : {}),
  };
}

async function run(
  container: StartedPostgreSqlContainer,
  command: string,
): Promise<string> {
  const result = await container.exec(['sh', '-c', command]);
  if (result.exitCode !== 0)
    throw new Error(
      `${command}: exit ${String(result.exitCode)}: ${result.output}`,
    );
  return result.output;
}

/** Row count of every table outside pg-boss and ops_run (ADR-023 §8). */
async function rowCounts(db: Kysely<unknown>): Promise<string[]> {
  const tables = await sql<{ name: string }>`
    select format('%I.%I', n.nspname, c.relname) as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pgboss')
      and n.nspname not like 'pg_toast%' and (n.nspname, c.relname) <> ('platform', 'ops_run')
    order by 1`.execute(db);
  const counts: string[] = [];
  for (const { name } of tables.rows) {
    const result = await sql<{
      n: string;
    }>`select count(*)::text as n from ${sql.raw(name)}`.execute(db);
    counts.push(`${name}=${result.rows[0]?.n ?? 'none'}`);
  }
  return counts;
}

/** Empty database, bootstrap, pg_restore: ADR-023 §7 step 6. */
async function restoreInto(
  container: StartedPostgreSqlContainer,
  options: MigrationOptions,
  name: string,
): Promise<MigrationOptions> {
  const user = container.getUsername();
  await run(
    container,
    `psql -U ${user} -d postgres -c 'create database ${name}'`,
  );
  const target = onDatabase(options, name);
  await bootstrapDatabase(target);
  await run(
    container,
    `pg_restore -U ${user} -d ${name} --single-transaction --exit-on-error /tmp/kitbase.dump`,
  );
  return target;
}

beforeAll(async () => {
  [source, fresh] = await Promise.all([
    new PostgreSqlContainer('postgres:18').start(),
    new PostgreSqlContainer('postgres:18').start(),
  ]);
  sourceOptions = optionsFor(source.getConnectionUri(), 'source');
  await migrateDatabase({ ...sourceOptions, startupCheck: true });
  sourceAdmin = connect(sourceOptions.adminUrl);
  await sql`insert into auth."user"(id, name, email, "emailVerified") values (${userId}, 'Restore Probe', 'restore-probe@example.test', true)`.execute(
    sourceAdmin,
  );
  // Two workspaces with the starter kit and a contact each, through the real
  // commands (business tables accept writes from commands only).
  const seedTenancy = await createTenancy({
    appUrl: sourceOptions.appUrl,
    sysUrl: sourceOptions.sysUrl,
    registrySnapshots: registry.snapshots(),
    logger: { info: () => undefined },
  });
  tenancy = seedTenancy;
  const bus = new CommandBus({
    tenancy: seedTenancy,
    registry,
    queryAccess: access.queryGate,
    aggregates: workspaceAggregates,
    moduleAccess: access.commandGate,
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...createKitCommands(() => registry),
      ...productCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...kitLifecycleEvents,
      ...productEvents,
    ],
  });
  const seeded: string[] = [];
  for (const name of ['Restore A', 'Restore B']) {
    const workspaceId = crypto.randomUUID();
    const created = await bus.applyDirect({
      workspaceId,
      actor: {
        kind: 'account',
        accountId: userId,
        email: 'restore-probe@example.test',
      },
      source: { kind: 'admin' },
      commands: [{ name: 'identity.create_workspace', input: { name } }],
      idempotencyKey: crypto.randomUUID(),
    });
    expect(created).toMatchObject({ status: 'applied' });
    const probe: UserActor = {
      kind: 'user',
      accountId: userId,
      role: 'owner',
      permissions: new Set(),
    };
    // Permissions of installed modules exist only after the kit install.
    const owner = async (): Promise<UserActor> => ({
      ...probe,
      permissions: resolvePermissions({
        role: 'owner',
        ...(await access.permissionPolicy(seedTenancy, workspaceId, probe)),
      }),
    });
    for (const command of [
      {
        name: 'platform.install_kit',
        input: { kitId: 'starter', version: '1.0.0' },
      },
      { name: 'contacts.create_contact', input: { name: `${name} contact` } },
    ])
      expect(
        await bus.applyDirect({
          workspaceId,
          actor: await owner(),
          source: { kind: 'admin' },
          commands: [command],
          idempotencyKey: crypto.randomUUID(),
        }),
      ).toMatchObject({ status: 'applied' });
    seeded.push(workspaceId);
  }
  [workspaceA = '', workspaceB = ''] = seeded;
  await sql`insert into auth.session("expiresAt", token, "updatedAt", "userId") values (now() + interval '1 day', 'restore-session', now(), ${userId})`.execute(
    sourceAdmin,
  );
  const user = source.getUsername();
  const database = source.getDatabase();
  await run(
    source,
    `pg_dump -U ${user} -d ${database} -Fc -f /tmp/kitbase.dump`,
  );
  dumpBase64 = (await run(source, 'base64 -w 0 /tmp/kitbase.dump')).trim();
  await fresh.copyContentToContainer([
    {
      content: Buffer.from(dumpBase64, 'base64'),
      target: '/tmp/kitbase.dump',
    },
  ]);
}, 240_000);

afterAll(async () => {
  await tenancy?.close();
  await Promise.all(opened.map((db) => db.destroy()));
  await Promise.all([source.stop(), fresh.stop()]);
});

describe('restore into a new database (ADR-023 §7)', () => {
  it('on the same server: same rows, nothing left to migrate, startup check passes', async () => {
    const target = await restoreInto(source, sourceOptions, 'kitbase_restore');
    const results = await migrateDatabase({ ...target, startupCheck: true });
    expect(results).toEqual([]);
    const restored = connect(target.adminUrl);
    expect(await rowCounts(restored)).toEqual(await rowCounts(sourceAdmin));
  });

  it('on a fresh server with new passwords (AC1): roles created, grants given, logins work, workspaces isolated (AC6)', async () => {
    const options = optionsFor(fresh.getConnectionUri(), 'fresh');
    const target = await restoreInto(fresh, options, 'kitbase');
    expect(await migrateDatabase({ ...target, startupCheck: true })).toEqual(
      [],
    );
    const admin = connect(target.adminUrl);
    expect(await rowCounts(admin)).toEqual(await rowCounts(sourceAdmin));

    // Roles as ADR-003 T2 / ADR-023 §6 expect them, from the new kitbase.env.
    const roles = await sql<{
      rolname: string;
      rolbypassrls: boolean;
      rolsuper: boolean;
    }>`select rolname, rolbypassrls, rolsuper from pg_roles where rolname like 'kitbase\\_%' order by 1`.execute(
      admin,
    );
    expect(roles.rows).toEqual([
      { rolname: 'kitbase_app', rolbypassrls: false, rolsuper: false },
      { rolname: 'kitbase_backup', rolbypassrls: true, rolsuper: false },
      { rolname: 'kitbase_owner', rolbypassrls: false, rolsuper: false },
      { rolname: 'kitbase_sys', rolbypassrls: false, rolsuper: false },
    ]);
    // A database made by CREATE DATABASE has the default grants: bootstrap
    // gives them back (ADR-023 §2 "quay về", §7 step 6).
    const grants = await sql<{
      owner_create: boolean;
      public_create: boolean;
      public_temp: boolean;
    }>`select has_database_privilege('kitbase_owner', current_database(), 'CREATE') as owner_create,
        exists (select 1 from pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
          where d.datname = current_database() and a.grantee = 0 and a.privilege_type = 'CREATE') as public_create,
        exists (select 1 from pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
          where d.datname = current_database() and a.grantee = 0 and a.privilege_type = 'TEMPORARY') as public_temp`.execute(
      admin,
    );
    expect(grants.rows[0]).toEqual({
      owner_create: true,
      public_create: false,
      public_temp: false,
    });

    // RLS and FORCE travel with pg_dump; the runtime login (new password)
    // in workspace A sees none of B.
    const { tables, violations } = await inspectTenantCatalog(admin);
    expect(violations).toEqual([]);
    const app = connect(target.appUrl);
    let own = 0;
    for (const table of tables) {
      const counts = await app.transaction().execute(async (tx) => {
        await sql`select set_config('app.workspace_id', ${workspaceA}, true)`.execute(
          tx,
        );
        try {
          const result = await sql<{ own: string; foreign: string }>`
            select count(*) filter (where ${sql.ref(table.tenantColumn)} = ${workspaceA}) as own,
                   count(*) filter (where ${sql.ref(table.tenantColumn)} <> ${workspaceA}) as foreign
            from ${sql.table(table.name)}`.execute(tx);
          return result.rows[0];
        } catch (error) {
          if ((error as { code?: string }).code === '42501') return undefined;
          throw error;
        }
      });
      if (!counts) continue;
      expect({ table: table.name, foreign: Number(counts.foreign) }).toEqual({
        table: table.name,
        foreign: 0,
      });
      own += Number(counts.own);
    }
    expect(own).toBeGreaterThan(0);
  });

  it('refuses a restored copy whose installed module is newer than the code, before anything is recorded', async () => {
    const target = await restoreInto(source, sourceOptions, 'kitbase_newer');
    const admin = connect(target.adminUrl);
    const contacts = registry
      .snapshots()
      .find((s) => s.kind === 'module' && s.id === 'contacts');
    if (!contacts) throw new Error('contacts module missing');
    const [major = '0', minor = '0'] = contacts.version.split('.');
    const newer = `${major}.${String(Number(minor) + 1)}.0`;
    await sql`insert into platform.module_version (id, version, manifest_hash, contract_hash, manifest, build, registered_by)
      select id, ${newer}, manifest_hash, contract_hash, manifest, build, registered_by
      from platform.module_version where id = 'contacts' and version = ${contacts.version}`.execute(
      admin,
    );
    // Stands in for data written by a newer build (a forged or mislabelled
    // backup): the command guard trigger is bypassed for this one change.
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update platform.module_install set version = ${newer} where workspace_id = ${workspaceB} and module_id = 'contacts'`.execute(
        tx,
      );
    });
    const before = await sql<{
      n: string;
    }>`select count(*)::text as n from platform.ops_run`.execute(admin);
    await expect(
      migrateDatabase({ ...target, startupCheck: true }),
    ).rejects.toThrow(
      `Installed module not supported: contacts@${newer} in 1 workspace(s), code ${contacts.version}`,
    );
    const after = await sql<{
      n: string;
    }>`select count(*)::text as n from platform.ops_run`.execute(admin);
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });
});
