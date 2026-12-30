// 347-T02 / ADR-023 §3.8, §3.9: upgrading a database created from the v0.4.0
// migration set to the current build keeps the data and matches a fresh
// install, and released migration files stay unchanged and numbered in order.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  CompiledQuery,
  Kysely,
  PostgresDialect,
  sql,
  type DatabaseConnection,
} from 'kysely';
// Same module as `kysely/migration`; tests resolve platform dependencies
// through the platform package so the root vitest config can find them.
import {
  Migrator,
  type Migration,
} from '../../packages/platform/node_modules/kysely/dist/migration/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProductRegistry,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import {
  bootstrapDatabase,
  migrateDatabase,
  migrationNames,
  planDatabase,
  type MigrationOptions,
} from '../../packages/platform/tenancy/migrations/runner.js';
import { withDatabase } from '../../packages/platform/tenancy/migrations/cli.js';

const registry = createProductRegistry();
const deployment = { registry, build: 'upgrade-test', actor: 'test' };

const coreDirectory = new URL(
  '../../packages/platform/tenancy/migrations/sql/',
  import.meta.url,
);
const releasesDirectory = new URL('./fixtures/releases/', import.meta.url);
const baselinesDirectory = new URL(
  './fixtures/upgrade-baselines/',
  import.meta.url,
);
const moduleDirectories = new Map<string, URL>(
  productModuleMigrations.map(({ manifest, directory }) => [
    manifest.id,
    directory,
  ]),
);

interface ReleaseEntry {
  source: string;
  file: string;
  sha256: string;
}

interface ReleaseFixture {
  version: string;
  migrations: ReleaseEntry[];
}

interface BaselineFixture {
  commit: string;
  migrations: { source: string; file: string }[];
}

const numberingSources = [
  { id: 'core', directory: coreDirectory, min: 1, max: 999 },
  ...productModuleMigrations.map(({ manifest, directory }) => ({
    id: manifest.id,
    directory,
    min: 1001,
    max: 9999,
  })),
];

function directoryFor(source: string): URL {
  if (source === 'core') return coreDirectory;
  const directory = moduleDirectories.get(source);
  if (!directory) throw new Error(`Unknown migration source: ${source}`);
  return directory;
}

function migrationName(entry: { source: string; file: string }): string {
  const base = entry.file.replace(/\.sql$/, '');
  return entry.source === 'core' ? base : `${base}_${entry.source}`;
}

async function readFixture(name: string): Promise<ReleaseFixture> {
  return JSON.parse(
    await readFile(new URL(name, releasesDirectory), 'utf8'),
  ) as ReleaseFixture;
}

async function readBaseline(name: string): Promise<BaselineFixture> {
  return JSON.parse(
    await readFile(new URL(name, baselinesDirectory), 'utf8'),
  ) as BaselineFixture;
}

async function releaseFixtures(): Promise<ReleaseFixture[]> {
  const names = (await readdir(releasesDirectory))
    .filter((name) => name.endsWith('.json'))
    .sort();
  return Promise.all(names.map(readFixture));
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function roleUrl(adminUrl: string, role: string, password: string): string {
  const url = new URL(adminUrl);
  url.username = role;
  url.password = password;
  return url.toString();
}

function optionsFor(adminUrl: string, secret = 'upgrade'): MigrationOptions {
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

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let options: MigrationOptions;

/** Same connection shape as `database(url, owner)` in the runner. */
function connection(url: string, owner = false): Kysely<unknown> {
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

async function withConnection<T>(
  url: string,
  run: (db: Kysely<unknown>) => Promise<T>,
): Promise<T> {
  const db = connection(url);
  try {
    return await run(db);
  } finally {
    await db.destroy();
  }
}

async function createDatabase(
  base: MigrationOptions,
  name: string,
): Promise<MigrationOptions> {
  await sql`create database ${sql.id(name)}`.execute(admin);
  return onDatabase(base, name);
}

/**
 * Builds a database at an explicit migration list (not the current runner
 * migrations) by applying those files with the Migrator.
 */
async function buildMigrationDatabase(
  base: MigrationOptions,
  name: string,
  entries: { source: string; file: string }[],
): Promise<MigrationOptions> {
  const target = await createDatabase(base, name);
  await bootstrapDatabase(target);
  const owner = connection(target.adminUrl, true);
  try {
    await sql`create schema if not exists platform authorization kitbase_owner`.execute(
      owner,
    );
    const migrations: Record<string, Migration> = {};
    for (const entry of entries) {
      const source = await readFile(
        new URL(entry.file, directoryFor(entry.source)),
        'utf8',
      );
      migrations[migrationName(entry)] = {
        async up(db: Kysely<unknown>) {
          await sql.raw(source).execute(db);
        },
      };
    }
    const migrator = new Migrator({
      db: owner,
      migrationTableSchema: 'platform',
      provider: { getMigrations: () => Promise.resolve(migrations) },
    });
    const { error } = await migrator.migrateToLatest();
    if (error)
      throw error instanceof Error
        ? error
        : new Error(`migration failed for ${name}`, { cause: error });
  } finally {
    await owner.destroy();
  }
  return target;
}

/**
 * Builds a database at the released v0.4.0 migration set (not the current
 * runner migrations) and loads the release data fixture into it.
 */
async function buildOldDatabase(
  base: MigrationOptions,
  name: string,
): Promise<MigrationOptions> {
  const release = await readFixture('v0.4.0.json');
  const target = await buildMigrationDatabase(base, name, release.migrations);
  const data = await readFile(
    new URL('v0.4.0-data.sql', releasesDirectory),
    'utf8',
  );
  await withConnection(target.adminUrl, async (db) => {
    await sql.raw(data).execute(db);
  });
  return target;
}

const snapshotTables = [
  { schema: 'auth', name: 'user', order: ['id'] },
  { schema: 'identity', name: 'workspace', order: ['id'] },
  { schema: 'identity', name: 'member', order: ['workspace_id', 'id'] },
  { schema: 'contacts', name: 'contact', order: ['workspace_id', 'id'] },
  { schema: 'tasks', name: 'task', order: ['workspace_id', 'id'] },
  {
    schema: 'platform',
    name: 'module_install',
    order: ['workspace_id', 'id'],
  },
  { schema: 'platform', name: 'kit_install', order: ['workspace_id', 'id'] },
  { schema: 'platform', name: 'module_version', order: ['id', 'version'] },
  { schema: 'platform', name: 'kit_version', order: ['id', 'version'] },
  { schema: 'pgboss', name: 'job', order: ['name', 'id'] },
] as const;

interface TableSnapshot {
  schema: string;
  name: string;
  table: string;
  order: readonly string[];
  columns: string[];
  rows: Record<string, unknown>[];
}

async function columnNames(
  db: Kysely<unknown>,
  schema: string,
  table: string,
): Promise<string[]> {
  const result = await sql<{
    name: string;
  }>`select a.attname as name
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = ${schema} and c.relname = ${table}
      and a.attnum > 0 and not a.attisdropped
    order by a.attnum`.execute(db);
  return result.rows.map((row) => row.name);
}

async function selectRows(
  db: Kysely<unknown>,
  schema: string,
  table: string,
  columns: readonly string[],
  order: readonly string[],
): Promise<Record<string, unknown>[]> {
  const result = await sql<Record<string, unknown>>`
    select ${sql.join(columns.map((column) => sql.id(column)))}
    from ${sql.id(schema, table)}
    order by ${sql.join(order.map((column) => sql.id(column)))}`.execute(db);
  return result.rows;
}

async function snapshotTablesIn(db: Kysely<unknown>): Promise<TableSnapshot[]> {
  const snapshots: TableSnapshot[] = [];
  for (const { schema, name, order } of snapshotTables) {
    const columns = await columnNames(db, schema, name);
    const rows = await selectRows(db, schema, name, columns, order);
    snapshots.push({
      schema,
      name,
      table: `${schema}.${name}`,
      order,
      columns,
      rows,
    });
  }
  return snapshots;
}

async function snapshot(url: string): Promise<TableSnapshot[]> {
  return withConnection(url, snapshotTablesIn);
}

async function snapshotOldColumns(
  url: string,
  before: TableSnapshot[],
): Promise<TableSnapshot[]> {
  return withConnection(url, async (db) => {
    const snapshots: TableSnapshot[] = [];
    for (const table of before) {
      const rows = await selectRows(
        db,
        table.schema,
        table.name,
        table.columns,
        table.order,
      );
      snapshots.push({ ...table, rows });
    }
    return snapshots;
  });
}

function expectDataPreserved(
  before: TableSnapshot[],
  after: TableSnapshot[],
): void {
  expect(after.map((table) => table.table)).toEqual(
    before.map((table) => table.table),
  );
  for (const [index, old] of before.entries()) {
    const current = after[index];
    if (!current) throw new Error(`Missing snapshot: ${old.table}`);
    if (old.name === 'module_version' || old.name === 'kit_version') {
      const key = (row: Record<string, unknown>) =>
        `${String(row.id)}|${String(row.version)}`;
      const currentRows = new Map(current.rows.map((row) => [key(row), row]));
      for (const row of old.rows)
        expect(currentRows.get(key(row)), old.table).toEqual(row);
      expect(current.rows.length, old.table).toBeGreaterThanOrEqual(
        old.rows.length,
      );
    } else {
      expect(current.rows, old.table).toEqual(old.rows);
    }
  }
}

async function migrationCount(db: Kysely<unknown>): Promise<number> {
  const result = await sql<{
    n: string;
  }>`select count(*)::text as n from platform.kysely_migration`.execute(db);
  return Number(result.rows[0]?.n ?? '0');
}

async function schemaDump(databaseName: string): Promise<string> {
  const user = container.getUsername();
  const result = await container.exec([
    'sh',
    '-c',
    `pg_dump -U ${user} -d ${databaseName} --schema-only`,
  ]);
  if (result.exitCode !== 0)
    throw new Error(`pg_dump ${databaseName}: ${result.output}`);
  return result.output
    .split('\n')
    .filter(
      (line) =>
        !line.startsWith('\\restrict') && !line.startsWith('\\unrestrict'),
    )
    .join('\n');
}

/** pgboss.queue rows without columns that change per install (times, counters). */
async function queueDefinitions(
  db: Kysely<unknown>,
): Promise<Record<string, unknown>[]> {
  const columns = await sql<{
    name: string;
  }>`select column_name as name
    from information_schema.columns
    where table_schema = 'pgboss' and table_name = 'queue'
      and data_type not in ('timestamp with time zone', 'timestamp without time zone', 'date')
      and right(column_name, 6) <> '_count'
      and right(column_name, 6) <> '_delta'
      and column_name not in ('delta_seconds', 'ready_oldest_seconds')
    order by ordinal_position`.execute(db);
  const names = columns.rows.map((row) => row.name);
  expect(names.length).toBeGreaterThan(0);
  const rows = await sql<Record<string, unknown>>`
    select ${sql.join(names.map((name) => sql.id(name)))}
    from pgboss.queue
    order by name`.execute(db);
  return rows.rows;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  options = optionsFor(container.getConnectionUri());
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(options.adminUrl) }),
  });
}, 240_000);

afterAll(async () => {
  await admin.destroy();
  await container.stop();
});

describe('upgrade from v0.4.0', () => {
  it('plans every pending migration on a v0.4.0 database', async () => {
    const target = await buildOldDatabase(options, 'kitbase_upgrade_plan');
    const release = await readFixture('v0.4.0.json');
    const appliedNames = release.migrations.map(migrationName).sort(byName);
    expect(appliedNames).toHaveLength(27);
    const names = await migrationNames({
      moduleMigrations: productModuleMigrations,
    });
    const applied = new Set(appliedNames);
    const pendingNames = names.filter((name) => !applied.has(name));
    expect(await planDatabase(target)).toEqual({
      ok: true,
      applied: 27,
      appliedNames,
      pending: pendingNames.length,
      pendingNames,
    });
    expect(pendingNames).toContain('0022_ops_run');
    expect(pendingNames).toContain('1003_contact_name_sort_contacts');
  }, 120_000);

  it('migrates a v0.4.0 database and keeps every row and old column value', async () => {
    const target = await buildOldDatabase(options, 'kitbase_upgrade_data');
    const before = await snapshot(target.adminUrl);
    for (const table of before)
      expect(table.rows.length, table.table).toBeGreaterThan(0);
    expect(
      before.find((table) => table.name === 'workspace')?.rows,
    ).toHaveLength(2);
    const results = await migrateDatabase({ ...target, startupCheck: true });
    expect(results.length).toBeGreaterThan(0);
    const after = await snapshotOldColumns(target.adminUrl, before);
    expectDataPreserved(before, after);
    const names = await migrationNames({
      moduleMigrations: productModuleMigrations,
    });
    expect(await withConnection(target.adminUrl, migrationCount)).toBe(
      names.length,
    );
  }, 120_000);

  it('runs no migrations the second time and leaves the schema unchanged', async () => {
    const target = await buildOldDatabase(
      options,
      'kitbase_upgrade_idempotent',
    );
    const first = await migrateDatabase({ ...target, startupCheck: true });
    expect(first.length).toBeGreaterThan(0);
    const afterFirst = await schemaDump('kitbase_upgrade_idempotent');
    const second = await migrateDatabase({ ...target, startupCheck: true });
    expect(second).toEqual([]);
    expect(await schemaDump('kitbase_upgrade_idempotent')).toEqual(afterFirst);
  }, 120_000);

  it('matches a fresh install schema and pgboss.queue definitions', async () => {
    const oldName = 'kitbase_upgrade_schema_old';
    const freshName = 'kitbase_upgrade_schema_fresh';
    const oldDatabase = await buildOldDatabase(options, oldName);
    await migrateDatabase({ ...oldDatabase, startupCheck: true });
    const freshDatabase = await createDatabase(options, freshName);
    await migrateDatabase({ ...freshDatabase, startupCheck: true });
    expect(await schemaDump(freshName)).toEqual(await schemaDump(oldName));
    const oldQueues = await withConnection(
      oldDatabase.adminUrl,
      queueDefinitions,
    );
    const freshQueues = await withConnection(
      freshDatabase.adminUrl,
      queueDefinitions,
    );
    expect(oldQueues.length).toBeGreaterThan(0);
    expect(oldQueues).toEqual(freshQueues);
  }, 120_000);

  it('matches a fresh install after upgrading from the main baseline with relation targets', async () => {
    // Core migrations added after this point run while relation targets
    // already exist, unlike a fresh install; this is a test baseline, not a
    // release.
    const baselineName = 'kitbase_upgrade_main_baseline';
    const freshName = 'kitbase_upgrade_main_baseline_fresh';
    const baseline = await readBaseline('main-b046bdd.json');
    const baselineDatabase = await buildMigrationDatabase(
      options,
      baselineName,
      baseline.migrations,
    );
    await migrateDatabase({ ...baselineDatabase, startupCheck: true });
    const freshDatabase = await createDatabase(options, freshName);
    await migrateDatabase({ ...freshDatabase, startupCheck: true });
    expect(await schemaDump(freshName)).toEqual(await schemaDump(baselineName));
  }, 120_000);

  it('refuses a database that has a migration unknown to this build', async () => {
    const name = 'kitbase_upgrade_newer';
    const target = await buildOldDatabase(options, name);
    await withConnection(target.adminUrl, async (db) => {
      await sql`insert into platform.kysely_migration (name, timestamp) values ('0999_future', now())`.execute(
        db,
      );
      const beforeCount = await migrationCount(db);
      expect(beforeCount).toBe(28);
      const beforeDump = await schemaDump(name);
      expect(await planDatabase(target)).toEqual({
        ok: false,
        code: 'upgrade.data_newer',
      });
      await expect(
        migrateDatabase({ ...target, startupCheck: true }),
      ).rejects.toThrow('corrupted migrations');
      expect(await migrationCount(db)).toBe(beforeCount);
      expect(await schemaDump(name)).toEqual(beforeDump);
    });
  }, 120_000);

  it('rolls back every pending migration when one fails in the middle', async () => {
    const name = 'kitbase_upgrade_failure';
    const target = await buildOldDatabase(options, name);
    await withConnection(target.adminUrl, async (db) => {
      // 0024_custom_field.sql creates platform.custom_field; 0022 and 0023
      // come before it in the pending order.
      await sql`create table platform.custom_field (probe integer)`.execute(db);
      await expect(
        migrateDatabase({ ...target, startupCheck: true }),
      ).rejects.toThrow(/custom_field.*already exists/);
      expect(await migrationCount(db)).toBe(27);
      const tables = await sql<{
        ops: string | null;
        sequence: string | null;
      }>`select to_regclass('platform.ops_run')::text as ops,
               to_regclass('platform.document_sequence')::text as sequence`.execute(
        db,
      );
      expect(tables.rows[0]).toEqual({ ops: null, sequence: null });
    });
  }, 120_000);

  it('upgrades a database restored from a v0.4.0 backup', async () => {
    const sourceName = 'kitbase_upgrade_backup_source';
    const restoredName = 'kitbase_upgrade_backup_restored';
    const source = await buildOldDatabase(options, sourceName);
    const before = await snapshot(source.adminUrl);
    const user = container.getUsername();
    const dump = await container.exec([
      'sh',
      '-c',
      `pg_dump -U ${user} -d ${sourceName} -Fc -f /tmp/kitbase-upgrade-v040.dump`,
    ]);
    expect(dump.exitCode, dump.output).toBe(0);
    const target = await createDatabase(options, restoredName);
    await bootstrapDatabase(target);
    const restore = await container.exec([
      'sh',
      '-c',
      `pg_restore -U ${user} -d ${restoredName} --single-transaction --exit-on-error /tmp/kitbase-upgrade-v040.dump`,
    ]);
    expect(restore.exitCode, restore.output).toBe(0);
    const results = await migrateDatabase({ ...target, startupCheck: true });
    expect(results.length).toBeGreaterThan(0);
    const after = await snapshotOldColumns(target.adminUrl, before);
    expectDataPreserved(before, after);
  }, 120_000);
});

describe('migration file rules', () => {
  it('keeps every released migration file with its recorded SHA-256', async () => {
    const releases = await releaseFixtures();
    const entries = releases.flatMap((release) => release.migrations);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const content = await readFile(
        new URL(entry.file, directoryFor(entry.source)),
      );
      const sha256 = createHash('sha256').update(content).digest('hex');
      expect(
        { source: entry.source, file: entry.file, sha256 },
        `released migration ${entry.source}/${entry.file} changed`,
      ).toEqual({
        source: entry.source,
        file: entry.file,
        sha256: entry.sha256,
      });
    }
  });

  it('numbers core 0001-0999 and module 1001-9999 migrations without duplicates, new files after released ones', async () => {
    const releases = await releaseFixtures();
    const released = new Map<string, { files: Set<string>; max: number }>();
    for (const source of numberingSources)
      released.set(source.id, { files: new Set(), max: 0 });
    for (const entry of releases.flatMap((release) => release.migrations)) {
      const bucket = released.get(entry.source);
      if (!bucket) continue;
      const match = /^(\d{4})(?!\d)/.exec(entry.file);
      if (!match)
        throw new Error(`Released migration without number: ${entry.file}`);
      bucket.files.add(entry.file);
      bucket.max = Math.max(bucket.max, Number(match[1] ?? '0'));
    }
    for (const source of numberingSources) {
      const bucket = released.get(source.id);
      if (!bucket) throw new Error(`No released set: ${source.id}`);
      const files = (await readdir(source.directory))
        .filter((file) => file.endsWith('.sql'))
        .sort();
      expect(files.length, `${source.id} has migrations`).toBeGreaterThan(0);
      const numbers = new Map<number, string>();
      for (const file of files) {
        const match = /^(\d{4})(?!\d)/.exec(file);
        expect(
          match,
          `${source.id}/${file} must start with four digits`,
        ).not.toBeNull();
        const number = Number(match?.[1] ?? '0');
        expect(
          number,
          `${source.id}/${file} must be at least ${String(source.min)}`,
        ).toBeGreaterThanOrEqual(source.min);
        expect(
          number,
          `${source.id}/${file} must be at most ${String(source.max)}`,
        ).toBeLessThanOrEqual(source.max);
        const previous = numbers.get(number);
        expect(
          previous,
          `${source.id}/${file} repeats number ${String(number)}`,
        ).toBeUndefined();
        numbers.set(number, file);
        if (!bucket.files.has(file))
          expect(
            number,
            `${source.id}/${file} must be after every released migration`,
          ).toBeGreaterThan(bucket.max);
      }
    }
  });
});
