// C14-S04 / ADR-023 §2 step 1, §3.2, §1: read-only `migrate plan`, `migrate
// list` for release.json, and the core migration transaction check.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createProductRegistry,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import {
  assertCoreMigrationSafe,
  bootstrapDatabase,
  listRelease,
  migrateDatabase,
  migrationNames,
  planDatabase,
  type MigrationOptions,
} from '../../packages/platform/tenancy/migrations/runner.js';
import {
  parseMigrationArguments,
  runMigrationCli,
  withDatabase,
} from '../../packages/platform/tenancy/migrations/cli.js';

const registry = createProductRegistry();
const deployment = { registry, build: 'plan-test', actor: 'test' };
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let options: MigrationOptions;

function roleUrl(adminUrl: string, role: string, password: string): string {
  const url = new URL(adminUrl);
  url.username = role;
  url.password = password;
  return url.toString();
}

function optionsFor(adminUrl: string, secret = 'plan'): MigrationOptions {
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

function onDatabase(base: MigrationOptions, name: string): MigrationOptions {
  return {
    ...base,
    adminUrl: withDatabase(base.adminUrl, name),
    appUrl: withDatabase(base.appUrl, name),
    sysUrl: withDatabase(base.sysUrl, name),
    ...(base.backupUrl
      ? { backupUrl: withDatabase(base.backupUrl, name) }
      : {}),
  };
}

async function count(table: string): Promise<number> {
  const result = await sql<{
    n: string;
  }>`select count(*)::text as n from ${sql.raw(table)}`.execute(admin);
  return Number(result.rows[0]?.n ?? '0');
}

async function captureLog(run: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const spy = vi.spyOn(console, 'log').mockImplementation((...args) => {
    lines.push(args.map(String).join(' '));
  });
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return lines;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  options = optionsFor(container.getConnectionUri());
  await migrateDatabase({ ...options, startupCheck: true });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(options.adminUrl) }),
  });
}, 240_000);

afterAll(async () => {
  await admin.destroy();
  await container.stop();
});

describe('migration arguments', () => {
  it('accepts plan with --database and list without options', () => {
    expect(parseMigrationArguments(['plan'])).toEqual({
      operation: 'plan',
      confirmLocalReset: false,
    });
    expect(
      parseMigrationArguments(['plan', '--database', 'kitbase_restore']),
    ).toEqual({
      operation: 'plan',
      database: 'kitbase_restore',
      confirmLocalReset: false,
    });
    expect(parseMigrationArguments(['list'])).toEqual({
      operation: 'list',
      confirmLocalReset: false,
    });
  });

  it('refuses options on list and unknown operations', () => {
    expect(() =>
      parseMigrationArguments(['list', '--database', 'kitbase_restore']),
    ).toThrow('Unknown migration option');
    expect(() => parseMigrationArguments(['list', '--force'])).toThrow(
      'Unknown migration option',
    );
    expect(() =>
      parseMigrationArguments(['plan', '--confirm-local-reset']),
    ).toThrow('Unknown migration option');
    expect(() => parseMigrationArguments(['status'])).toThrow(
      'Unknown migration operation',
    );
  });
});

describe('core migration transaction check (ADR-023 §3.2)', () => {
  it('rejects commands that cannot run inside a transaction', () => {
    for (const source of [
      'CREATE INDEX CONCURRENTLY ix ON platform.ops_run(kind)',
      'create index   concurrently ix on platform.ops_run(kind)',
      'VACUUM platform.ops_run',
      'ALTER SYSTEM SET work_mem = 1',
      'CREATE DATABASE another',
      'drop database another',
    ])
      expect(() => {
        assertCoreMigrationSafe('0001_probe.sql', source);
      }).toThrow('Core migration not allowed in a transaction: 0001_probe.sql');
  });

  it('ignores comments and accepts ordinary statements', () => {
    expect(() => {
      assertCoreMigrationSafe(
        '0002_probe.sql',
        '-- vacuum and create index concurrently in a comment\nCREATE TABLE platform.probe (id uuid);',
      );
    }).not.toThrow();
    expect(() => {
      assertCoreMigrationSafe(
        '0003_probe.sql',
        'CREATE INDEX probe_idx ON platform.probe(id);',
      );
    }).not.toThrow();
  });
});

describe('plan and release listing', () => {
  it('lists migrations, modules and kits for release.json', async () => {
    const names = await migrationNames({
      moduleMigrations: productModuleMigrations,
    });
    const listing = await listRelease({
      moduleMigrations: productModuleMigrations,
      deployment: { registry },
    });
    expect(listing.migrations).toEqual(names);
    const snapshots = registry.snapshots();
    expect(listing.modules).toEqual(
      snapshots
        .filter((snapshot) => snapshot.kind === 'module')
        .map(({ id, version }) => ({ id, version })),
    );
    expect(listing.kits).toEqual(
      snapshots
        .filter((snapshot) => snapshot.kind === 'kit')
        .map(({ id, version }) => ({ id, version })),
    );
    expect(listing.modules.length).toBeGreaterThan(0);
    expect(listing.kits.length).toBeGreaterThan(0);
  });

  it('reports a fully migrated database as up to date', async () => {
    const names = await migrationNames({
      moduleMigrations: productModuleMigrations,
    });
    expect(names.length).toBeGreaterThan(0);
    const plan = await planDatabase(options);
    expect(plan).toEqual({
      ok: true,
      applied: names.length,
      appliedNames: names,
      pending: 0,
      pendingNames: [],
    });
  });

  it('reports every migration as pending on a bootstrapped database', async () => {
    await sql`create database kitbase_plan_fresh`.execute(admin);
    const fresh = onDatabase(options, 'kitbase_plan_fresh');
    await bootstrapDatabase(fresh);
    const names = await migrationNames({
      moduleMigrations: productModuleMigrations,
    });
    const plan = await planDatabase(fresh);
    expect(plan).toEqual({
      ok: true,
      applied: 0,
      appliedNames: [],
      pending: names.length,
      pendingNames: names,
    });
    // The plan did not create the Kysely migration table.
    const freshAdmin = new Kysely({
      dialect: new PostgresDialect({ pool: createPool(fresh.adminUrl) }),
    });
    try {
      const table = await sql<{
        present: string | null;
      }>`select to_regclass('platform.kysely_migration')::text as present`.execute(
        freshAdmin,
      );
      expect(table.rows[0]?.present).toBeNull();
    } finally {
      await freshAdmin.destroy();
    }
  });

  it('reports nothing written by plan', async () => {
    const before = {
      opsRun: await count('platform.ops_run'),
      migrations: await count('platform.kysely_migration'),
    };
    const plan = await planDatabase(options);
    expect(plan.ok).toBe(true);
    expect({
      opsRun: await count('platform.ops_run'),
      migrations: await count('platform.kysely_migration'),
    }).toEqual(before);
  });

  it('reports upgrade.data_newer when a migration is unknown to this build', async () => {
    await sql`insert into platform.kysely_migration(name, timestamp) values ('9999_from_the_future', now())`.execute(
      admin,
    );
    try {
      expect(await planDatabase(options)).toEqual({
        ok: false,
        code: 'upgrade.data_newer',
      });
    } finally {
      await sql`delete from platform.kysely_migration where name = '9999_from_the_future'`.execute(
        admin,
      );
    }
  });

  it('reports module.major_change_unsupported with the module id', async () => {
    const userId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const email = `plan-probe-${userId}@example.test`;
    // Seed rows directly: business tables require an active command, so the
    // fixture runs with triggers off (test-only, superuser connection).
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`insert into auth."user"(id, name, email, "emailVerified") values (${userId}, 'Plan Probe', ${email}, true)`.execute(
        tx,
      );
      await sql`insert into identity.workspace(id, name, created_by) values (${workspaceId}, 'Plan Probe', ${userId})`.execute(
        tx,
      );
      await sql`insert into identity.member(workspace_id, id, account_id, email, role) values (${workspaceId}, ${crypto.randomUUID()}, ${userId}, ${email}, 'owner')`.execute(
        tx,
      );
      await sql`insert into platform.module_version(id, version, manifest_hash, contract_hash, manifest, build, registered_by) values ('retired', '1.0.0', 'h', 'h', '{}'::jsonb, 'test', 'test')`.execute(
        tx,
      );
      await sql`insert into platform.module_install(workspace_id, module_id, version, status) values (${workspaceId}, 'retired', '1.0.0', 'active')`.execute(
        tx,
      );
    });
    try {
      expect(await planDatabase(options)).toEqual({
        ok: false,
        code: 'module.major_change_unsupported',
        module: 'retired',
      });
    } finally {
      await admin.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await sql`delete from platform.module_install where workspace_id = ${workspaceId}`.execute(
          tx,
        );
      });
    }
  });
});

describe('migration CLI', () => {
  it('prints one JSON line for list without database configuration', async () => {
    const lines = await captureLog(() =>
      runMigrationCli({
        registry,
        moduleMigrations: productModuleMigrations,
        argv: ['list'],
        env: {},
      }),
    );
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual(
      await listRelease({
        moduleMigrations: productModuleMigrations,
        deployment: { registry },
      }),
    );
  });

  it('prints the plan and exits 0 when ok, 3 when the database is newer', async () => {
    const names = await migrationNames({
      moduleMigrations: productModuleMigrations,
    });
    const env = {
      MIGRATION_DATABASE_URL: options.adminUrl,
      DATABASE_APP_URL: options.appUrl,
      DATABASE_SYS_URL: options.sysUrl,
      DATABASE_BACKUP_URL: options.backupUrl,
      BUILD_SHA: 'plan-test',
      DEPLOY_ACTOR: 'test',
      KITBASE_VERSION: '0.6.0',
    };
    const previousExit = process.exitCode;
    try {
      process.exitCode = undefined;
      const okLines = await captureLog(() =>
        runMigrationCli({
          registry,
          moduleMigrations: productModuleMigrations,
          argv: ['plan'],
          env,
        }),
      );
      expect(okLines).toHaveLength(1);
      expect(JSON.parse(okLines[0] ?? '')).toEqual({
        ok: true,
        applied: names.length,
        appliedNames: names,
        pending: 0,
        pendingNames: [],
      });
      expect(process.exitCode).toBe(0);

      await sql`insert into platform.kysely_migration(name, timestamp) values ('9999_from_the_future', now())`.execute(
        admin,
      );
      try {
        const failedLines = await captureLog(() =>
          runMigrationCli({
            registry,
            moduleMigrations: productModuleMigrations,
            argv: ['plan'],
            env,
          }),
        );
        expect(failedLines).toHaveLength(1);
        expect(JSON.parse(failedLines[0] ?? '')).toEqual({
          ok: false,
          code: 'upgrade.data_newer',
        });
        expect(process.exitCode).toBe(3);
      } finally {
        await sql`delete from platform.kysely_migration where name = '9999_from_the_future'`.execute(
          admin,
        );
      }
    } finally {
      process.exitCode = previousExit;
    }
  });
});
