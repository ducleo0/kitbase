import { readdir, readFile } from 'node:fs/promises';
import {
  Kysely,
  CompiledQuery,
  PostgresDialect,
  sql,
  type DatabaseConnection,
} from 'kysely';
import {
  Migrator,
  type Migration,
  type MigrationResult,
} from 'kysely/migration';
import { z } from 'zod';
import { createPool } from '../pool.js';
import type { ModuleManifest } from '../../../sdk/src/module.js';
import { inspectModuleContract } from '../module-contract.js';
import { validateModuleMigration } from '../module-migration.js';
import {
  assertDeploymentReady,
  assertInstalledModulesSupported,
  registerDeployment,
  unsupportedInstalledModules,
  type Deployment,
} from '../../registry/deployment.js';

export interface MigrationOptions {
  adminUrl: string;
  appUrl: string;
  sysUrl: string;
  /**
   * Login of `kitbase_backup` (ADR-023 §6). Without it the role is created
   * NOLOGIN so grants resolve; only the backup service ever logs in with it.
   */
  backupUrl?: string;
  /** Release version recorded on the `migrate` row of `platform.ops_run`. */
  kitbaseVersion?: string;
  /**
   * After registering the deployment, run the startup check and the
   * installed-module check (ADR-023 §5, §7 step 7) so a database that the
   * api would refuse fails here, before it is opened (or swapped in).
   */
  startupCheck?: boolean;
  deployment?: Deployment;
  moduleMigrations?: readonly {
    manifest: ModuleManifest;
    directory: URL;
  }[];
}

// Add each approved package migration directory here. Core migrations are
// 0001–0999 and module migrations 1001–9999; applied migrations are compared as
// a set, not by position (ADR-023 §3.8, §3.9).
const migrationDirectories = [new URL('./sql/', import.meta.url)];

// Code-unit order, matching Kysely's default `.sort()`.
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const coreTransactionBans = [
  'create index concurrently',
  'vacuum',
  'alter system',
  'create database',
  'drop database',
] as const;

/**
 * ADR-023 §3.2: every pending migration runs inside one transaction, so core
 * migrations may not contain commands PostgreSQL refuses there. Comments are
 * ignored; matching is case-insensitive over normalized whitespace.
 */
export function assertCoreMigrationSafe(name: string, source: string): void {
  const body = source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (coreTransactionBans.some((command) => body.includes(command)))
    throw new Error(`Core migration not allowed in a transaction: ${name}`);
}

interface MigrationSource {
  name: string;
  file: string;
  directory: URL;
  manifest: ModuleManifest | undefined;
}

type MigrationSourceOptions = {
  moduleMigrations?: NonNullable<MigrationOptions['moduleMigrations']>;
};

async function migrationSources(
  options: MigrationSourceOptions,
): Promise<MigrationSource[]> {
  const sources = [
    ...migrationDirectories.map((directory) => ({
      directory,
      manifest: undefined,
    })),
    ...(options.moduleMigrations ?? []),
  ];
  const seen = new Set<string>();
  const entries: MigrationSource[] = [];
  for (const { directory, manifest } of sources) {
    for (const file of (await readdir(directory))
      .filter((entry) => entry.endsWith('.sql'))
      .sort()) {
      const name = `${file.replace(/\.sql$/, '')}${manifest ? `_${manifest.id}` : ''}`;
      if (seen.has(name)) throw new Error(`Duplicate migration: ${name}`);
      seen.add(name);
      entries.push({ name, file, directory, manifest });
    }
  }
  // Alphabetical order by code unit, like Kysely's Migrator.
  return entries.sort((a, b) => byName(a.name, b.name));
}

/** Migration names in the order Kysely applies them (used by `plan`/`list`). */
export async function migrationNames(
  options: MigrationSourceOptions,
): Promise<string[]> {
  return (await migrationSources(options)).map(({ name }) => name);
}

async function collectMigrations(
  options: MigrationOptions,
): Promise<Record<string, Migration>> {
  const migrations: Record<string, Migration> = {};
  for (const { name, file, directory, manifest } of await migrationSources(
    options,
  )) {
    const source = await readFile(new URL(file, directory), 'utf8');
    if (manifest) validateModuleMigration(manifest, source);
    else assertCoreMigrationSafe(file, source);
    migrations[name] = {
      async up(db: Kysely<unknown>) {
        await sql.raw(source).execute(db);
      },
    };
  }
  return migrations;
}

function database(url: string, owner = false): Kysely<unknown> {
  return new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(url, { max: 1 }),
      ...(owner
        ? {
            onCreateConnection: async (connection: DatabaseConnection) => {
              await connection.executeQuery(
                CompiledQuery.raw('set role kitbase_owner'),
              );
            },
          }
        : {}),
    }),
  });
}

function passwordOf(role: string, url: string | undefined) {
  const password = url
    ? decodeURIComponent(new URL(z.url().parse(url)).password)
    : undefined;
  if (url && !password) throw new Error(`Missing password for ${role}`);
  return password;
}

/**
 * ADR-023 §6 (limited exception to ADR-003): BYPASSRLS so `pg_dump` reads every
 * workspace, reads through `pg_read_all_data`, and writes nothing but
 * `platform.ops_run` (granted by 0022). Never superuser, owner or DDL.
 */
async function bootstrapBackupRole(
  db: Kysely<unknown>,
  backupUrl: string | undefined,
): Promise<void> {
  const existing = await sql<{
    safe: boolean;
  }>`select not rolsuper and rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication as safe from pg_roles where rolname = 'kitbase_backup'`.execute(
    db,
  );
  if (existing.rows.length) {
    if (!existing.rows[0]?.safe)
      throw new Error('Unsafe existing role: kitbase_backup');
  } else {
    const password = passwordOf('kitbase_backup', backupUrl);
    await sql`create role kitbase_backup nosuperuser nocreatedb nocreaterole noreplication bypassrls inherit ${sql.raw(password ? 'login' : 'nologin')} ${password ? sql`password ${sql.lit(password)}` : sql``}`.execute(
      db,
    );
  }
  const member = await sql<{
    member: boolean;
  }>`select pg_has_role('kitbase_backup', 'pg_read_all_data', 'member') as member`.execute(
    db,
  );
  if (!member.rows[0]?.member)
    await sql`grant pg_read_all_data to kitbase_backup`.execute(db);
}

async function bootstrapRoles(
  db: Kysely<unknown>,
  options: MigrationOptions,
): Promise<void> {
  // Role provisioning needs CREATEROLE; runtime and table ownership stay restricted.
  for (const [role, url] of [
    ['kitbase_owner', undefined],
    ['kitbase_app', options.appUrl],
    ['kitbase_sys', options.sysUrl],
  ] as const) {
    const existing = await sql<{
      safe: boolean;
    }>`select not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolinherit as safe from pg_roles where rolname = ${role}`.execute(
      db,
    );
    if (existing.rows.length) {
      if (!existing.rows[0]?.safe)
        throw new Error(`Unsafe existing role: ${role}`);
      continue;
    }
    const password = passwordOf(role, url);
    await sql`create role ${sql.id(role)} nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit ${sql.raw(password ? 'login' : 'nologin')} ${password ? sql`password ${sql.lit(password)}` : sql``}`.execute(
      db,
    );
    if (role === 'kitbase_app')
      await sql`alter role kitbase_app set idle_in_transaction_session_timeout = '10s'`.execute(
        db,
      );
  }
  await bootstrapBackupRole(db, options.backupUrl);
  await sql`revoke create on schema public from public`.execute(db);
  const name = await sql<{
    name: string;
  }>`select current_database() as name`.execute(db);
  const databaseName = name.rows[0]?.name;
  if (!databaseName) throw new Error('Missing database name');
  await sql`revoke create, temporary on database ${sql.id(databaseName)} from public`.execute(
    db,
  );
  await sql`grant create on database ${sql.id(databaseName)} to kitbase_owner`.execute(
    db,
  );
}

async function bootstrap(
  db: Kysely<unknown>,
  options: MigrationOptions,
): Promise<void> {
  await bootstrapRoles(db, options);
  await sql`create schema if not exists platform authorization kitbase_owner`.execute(
    db,
  );
}

/**
 * `migrate bootstrap` (ADR-023 §7 step 6): roles (created only when missing,
 * passwords from the current kitbase.env) and database-level grants on an
 * empty database, before `pg_restore` loads a backup into it. Creates no
 * schema: the backup brings every schema, `platform` included. A database
 * made by `CREATE DATABASE` does not inherit the grants of `kitbase`.
 */
export async function bootstrapDatabase(
  options: MigrationOptions,
): Promise<void> {
  const admin = database(options.adminUrl);
  try {
    await bootstrapRoles(admin, options);
  } finally {
    await admin.destroy();
  }
}

export async function migrateDatabase(
  options: MigrationOptions,
): Promise<MigrationResult[]> {
  const admin = database(options.adminUrl);
  try {
    await bootstrap(admin, options);
  } finally {
    await admin.destroy();
  }
  const startedAt = new Date();
  const owner = database(options.adminUrl, true);
  try {
    const migrator = new Migrator({
      db: owner,
      migrationTableSchema: 'platform',
      // Core (0xxx) sorts before already-applied module (1xxx) migrations;
      // applied migrations are compared as a set. Never turn it off again
      // (ADR-023 §3.8).
      allowUnorderedMigrations: true,
      provider: { getMigrations: () => collectMigrations(options) },
    });
    const { error, results } = await migrator.migrateToLatest();
    if (error)
      throw error instanceof Error
        ? error
        : new Error('Migration failed', { cause: error });
    const modules =
      options.moduleMigrations?.map(({ manifest }) => manifest) ?? [];
    for (const manifest of modules) {
      const errors = await inspectModuleContract(owner, manifest, modules);
      if (errors.length)
        throw new Error(`Module contract rejected:\n${errors.join('\n')}`);
    }
    if (options.deployment) {
      const evidence = await registerDeployment(owner, options.deployment);
      console.info(JSON.stringify({ event: 'registry.deployed', ...evidence }));
      if (options.startupCheck) {
        // module_install forces RLS even on its owner: count it with the
        // migration login itself (ADR-023 §5), never through kitbase_owner.
        const checker = database(options.adminUrl);
        try {
          const snapshots = options.deployment.registry.snapshots();
          await assertDeploymentReady(checker, snapshots);
          await assertInstalledModulesSupported(checker, snapshots);
        } finally {
          await checker.destroy();
        }
      }
    }
    // ADR-023 §6, §8: the data version a backup records is the release of the
    // last successful migrate.
    await sql`insert into platform.ops_run (kind, started_at, outcome, kitbase_version, build, details)
      values ('migrate', ${startedAt}, 'ok', ${options.kitbaseVersion ?? null}, ${options.deployment?.build ?? null},
        ${JSON.stringify({ applied: results?.length ?? 0 })}::jsonb)`.execute(
      owner,
    );
    // ADR-023 §8: run history is kept 400 days. kitbase_sys stays SELECT-only,
    // so migrate prunes with the owner connection; after a restore the next
    // migrate prunes the old rows again.
    await sql`delete from platform.ops_run where finished_at < now() - interval '400 days'`.execute(
      owner,
    );
    return results ?? [];
  } finally {
    await owner.destroy();
  }
}

export type Plan =
  | {
      ok: true;
      applied: number;
      appliedNames: string[];
      pending: number;
      pendingNames: string[];
    }
  | { ok: false; code: 'upgrade.data_newer' }
  | { ok: false; code: 'module.major_change_unsupported'; module: string };

/**
 * ADR-023 §2 step 1: read-only check before an upgrade. Connects with the
 * migration login (never kitbase_owner), does not bootstrap and writes
 * nothing, not even the Kysely migration table, inside a read-only transaction.
 * Reports counts and migration names only, never a workspace or data.
 * Applied migrations are compared as a set (ADR-023 §3.8): any applied name
 * missing from this build is `upgrade.data_newer`; otherwise the pending set
 * is every build migration not yet applied.
 */
export async function planDatabase(options: MigrationOptions): Promise<Plan> {
  const names = await migrationNames(options);
  const db = database(options.adminUrl);
  try {
    return await db.transaction().execute(async (tx) => {
      await sql`set transaction read only`.execute(tx);
      const table = await sql<{
        present: string | null;
      }>`select to_regclass('platform.kysely_migration')::text as present`.execute(
        tx,
      );
      const applied = table.rows[0]?.present
        ? (
            await sql<{
              name: string;
            }>`select name from platform.kysely_migration`.execute(tx)
          ).rows
            .map((row) => row.name)
            // Same code-unit order as migrationNames, not the database
            // collation.
            .sort(byName)
        : [];
      const known = new Set(names);
      if (applied.some((name) => !known.has(name)))
        return { ok: false, code: 'upgrade.data_newer' };
      if (options.deployment) {
        const unsupported = await unsupportedInstalledModules(
          tx,
          options.deployment.registry.snapshots(),
        );
        const first = unsupported[0];
        if (first)
          return {
            ok: false,
            code: 'module.major_change_unsupported',
            module: first.moduleId,
          };
      }
      const appliedSet = new Set(applied);
      const pendingNames = names.filter((name) => !appliedSet.has(name));
      return {
        ok: true,
        applied: applied.length,
        appliedNames: applied,
        pending: pendingNames.length,
        pendingNames,
      };
    });
  } finally {
    await db.destroy();
  }
}

export interface ReleaseListing {
  migrations: string[];
  modules: { id: string; version: string }[];
  kits: { id: string; version: string }[];
}

/** `migrate list` (ADR-023 §1): names for `release.json`, no database needed. */
export async function listRelease(options: {
  moduleMigrations?: NonNullable<MigrationOptions['moduleMigrations']>;
  deployment?: Pick<Deployment, 'registry'>;
}): Promise<ReleaseListing> {
  const snapshots = options.deployment?.registry.snapshots() ?? [];
  return {
    migrations: await migrationNames(options),
    modules: snapshots
      .filter((snapshot) => snapshot.kind === 'module')
      .map(({ id, version }) => ({ id, version })),
    kits: snapshots
      .filter((snapshot) => snapshot.kind === 'kit')
      .map(({ id, version }) => ({ id, version })),
  };
}

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * True only when the URL can reach nothing but this machine. pg/libpq let
 * `host`/`hostaddr` query parameters override the URL host, so those are
 * rejected rather than interpreted.
 */
export function isLocalDatabaseUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    localHosts.has(url.hostname) &&
    !url.searchParams.has('host') &&
    !url.searchParams.has('hostaddr')
  );
}

export async function resetLocalDatabase(
  options: MigrationOptions,
  confirmed: boolean,
): Promise<void> {
  if (!confirmed || !isLocalDatabaseUrl(options.adminUrl)) {
    throw new Error(
      'Reset requires --confirm-local-reset and a localhost database',
    );
  }
  const admin = database(options.adminUrl);
  try {
    // Never reset the shared public schema. Module schemas come from the
    // composition root; their IDs are validated manifest IDs ([a-z][a-z0-9_]*).
    // `pgboss` holds queued background jobs: dropping `platform` (migration
    // history) without it would replay 0012 onto existing queue objects and
    // leave stale jobs for the next worker.
    const schemas = [
      'auth',
      'identity',
      'platform',
      'pgboss',
      ...(options.moduleMigrations ?? []).map(({ manifest }) => manifest.id),
    ];
    await sql`drop schema if exists ${sql.join(schemas.map((schema) => sql.id(schema)))} cascade`.execute(
      admin,
    );
  } finally {
    await admin.destroy();
  }
  await migrateDatabase(options);
}
