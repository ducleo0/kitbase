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
  registerDeployment,
  type Deployment,
} from '../../registry/deployment.js';

export interface MigrationOptions {
  adminUrl: string;
  appUrl: string;
  sysUrl: string;
  deployment?: Deployment;
  moduleMigrations?: readonly {
    manifest: ModuleManifest;
    directory: URL;
  }[];
}

// Add each approved package migration directory here; names must sort globally.
const migrationDirectories = [new URL('./sql/', import.meta.url)];
async function collectMigrations(
  options: MigrationOptions,
): Promise<Record<string, Migration>> {
  const migrations: Record<string, Migration> = {};
  const sources = [
    ...migrationDirectories.map((directory) => ({
      directory,
      manifest: undefined,
    })),
    ...(options.moduleMigrations ?? []),
  ];
  for (const { directory, manifest } of sources) {
    for (const file of (await readdir(directory))
      .filter((entry) => entry.endsWith('.sql'))
      .sort()) {
      const name = `${file.replace(/\.sql$/, '')}${manifest ? `_${manifest.id}` : ''}`;
      if (migrations[name]) throw new Error(`Duplicate migration: ${name}`);
      const source = await readFile(new URL(file, directory), 'utf8');
      if (manifest) validateModuleMigration(manifest, source);
      migrations[name] = {
        async up(db: Kysely<unknown>) {
          await sql.raw(source).execute(db);
        },
      };
    }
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

async function bootstrap(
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
    const password = url
      ? decodeURIComponent(new URL(z.url().parse(url)).password)
      : undefined;
    if (url && !password) throw new Error(`Missing password for ${role}`);
    await sql`create role ${sql.id(role)} nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit ${sql.raw(password ? 'login' : 'nologin')} ${password ? sql`password ${sql.lit(password)}` : sql``}`.execute(
      db,
    );
    if (role === 'kitbase_app')
      await sql`alter role kitbase_app set idle_in_transaction_session_timeout = '10s'`.execute(
        db,
      );
  }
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
  await sql`create schema if not exists platform authorization kitbase_owner`.execute(
    db,
  );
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
  const owner = database(options.adminUrl, true);
  try {
    const migrator = new Migrator({
      db: owner,
      migrationTableSchema: 'platform',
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
    }
    return results ?? [];
  } finally {
    await owner.destroy();
  }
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
