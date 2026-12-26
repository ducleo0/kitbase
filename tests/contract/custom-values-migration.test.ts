// C16-S02 AC7 (ADR-021 §8.2, §8.3): turning `custom` on for tables that
// already hold data, and later upgrades, never touch stored values.
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';
import { productModuleMigrations } from '../../apps/api/src/composition.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';

const migrations = {
  contacts: new URL(
    '../../packages/modules/contacts/migrations/1006_contact_custom.sql',
    import.meta.url,
  ),
  tasks: new URL(
    '../../packages/modules/tasks/migrations/1007_task_custom.sql',
    import.meta.url,
  ),
};

/**
 * The same manifest before C16-S02: no table declares `custom`, nor the
 * later `relationTarget` (C16-S04).
 */
const withoutCustom = (manifest: ModuleManifest): ModuleManifest => ({
  ...manifest,
  tables: Object.fromEntries(
    Object.entries(manifest.tables).map(([name, table]) => [
      name,
      Object.fromEntries(
        Object.entries(table).filter(
          ([key]) => key !== 'custom' && key !== 'relationTarget',
        ),
      ) as typeof table,
    ]),
  ),
});

describe('closed migration grammar for the custom column', () => {
  it('accepts the approved form and refuses variants', async () => {
    for (const [manifest, file] of [
      [contactsManifest, migrations.contacts],
      [tasksManifest, migrations.tasks],
    ] as const) {
      const source = await readFile(file, 'utf8');
      expect(() => {
        validateModuleMigration(manifest, source);
      }).not.toThrow();
      const table = manifest.id === 'contacts' ? 'contact' : 'task';
      for (const variant of [
        source.replace('16384', '99999999'),
        source.replace("= 'object'", "= 'array'"),
        source.replace('jsonb_typeof(custom)', 'public.evil(custom)'),
        source.replace('USING gin (custom)', 'USING gin (public.evil(custom))'),
        source.replace(
          'USING gin (custom)',
          'USING gin (custom jsonb_path_ops)',
        ),
        source.replace(
          `CREATE INDEX ${table}_custom ON ${manifest.id}.${table}`,
          `CREATE INDEX ${table}_custom ON other.${table}`,
        ),
      ])
        expect(() => {
          validateModuleMigration(manifest, variant);
        }).toThrow();
      // Only a table declaring `custom` may carry the index and the check.
      expect(() => {
        validateModuleMigration(withoutCustom(manifest), source);
      }).toThrow(`custom column requires tables.${table}.custom`);
    }
  });
});

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let options: { adminUrl: string; appUrl: string; sysUrl: string };
const directories: string[] = [];

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  options = {
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  };
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
}, 180_000);

afterAll(async () => {
  await admin.destroy();
  await container.stop();
  for (const directory of directories)
    await rm(directory, { recursive: true, force: true });
});

/**
 * The release before C16-S02: the same migrations without its file and
 * without any later one (names sort in release order).
 */
async function previousRelease(directory: URL, skip: string) {
  const copy = await mkdtemp(join(tmpdir(), 'kitbase-c16-s02-'));
  directories.push(copy);
  for (const file of await readdir(directory))
    if (file.endsWith('.sql') && file < skip)
      await copyFile(new URL(file, directory), join(copy, file));
  return pathToFileURL(`${copy}/`);
}

it('adds an empty object to existing rows and later migrations keep values (AC7)', async () => {
  const old = await Promise.all(
    productModuleMigrations.map(async ({ manifest, directory }) => ({
      manifest: withoutCustom(manifest),
      directory: await previousRelease(
        directory,
        manifest.id === 'contacts'
          ? '1006_contact_custom.sql'
          : '1007_task_custom.sql',
      ),
    })),
  );
  await migrateDatabase({ ...options, moduleMigrations: old });
  const workspace = crypto.randomUUID();
  const contact = crypto.randomUUID();
  const task = crypto.randomUUID();
  const snapshot = crypto.randomUUID();
  // Seed rows as an older release left them (triggers off: owner fixture only).
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    const user = crypto.randomUUID();
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${user},'Owner','owner@example.test',true)`.execute(
      tx,
    );
    await sql`insert into identity.workspace(id,name,created_by) values (${workspace},'Shop',${user})`.execute(
      tx,
    );
    await sql`insert into contacts.contact(workspace_id,id,name,phone,revision,created_at,updated_at) values (${workspace},${contact},'Lân','0912345678',3,now(),now())`.execute(
      tx,
    );
    await sql`insert into contacts.contact_snapshot(workspace_id,id,contact_id,revision,name,contact_created_at,created_at) values (${workspace},${snapshot},${contact},2,'Lan',now(),now())`.execute(
      tx,
    );
    await sql`insert into tasks.task(workspace_id,id,title,status,contact_id,revision,created_at,updated_at) values (${workspace},${task},'Gọi lại','todo',${contact},1,now(),now())`.execute(
      tx,
    );
  });
  // Upgrade to this release.
  await migrateDatabase({
    ...options,
    moduleMigrations: productModuleMigrations,
  });
  const rows = async () => ({
    contact: (
      await sql`select name, phone, revision, custom from contacts.contact where id=${contact}`.execute(
        admin,
      )
    ).rows,
    snapshot: (
      await sql`select name, revision, custom from contacts.contact_snapshot where id=${snapshot}`.execute(
        admin,
      )
    ).rows,
    task: (
      await sql`select title, status, revision, custom from tasks.task where id=${task}`.execute(
        admin,
      )
    ).rows,
  });
  expect(await rows()).toEqual({
    contact: [{ name: 'Lân', phone: '0912345678', revision: 3, custom: {} }],
    snapshot: [{ name: 'Lan', revision: 2, custom: {} }],
    task: [{ title: 'Gọi lại', status: 'todo', revision: 1, custom: {} }],
  });
  // Values written later survive every following migrate run untouched.
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`update contacts.contact set custom='{"ngay_sinh":"1990-02-28","khong_con_kieu":{"x":1}}' where id=${contact}`.execute(
      tx,
    );
    await sql`update tasks.task set custom='{"danh_gia":4}' where id=${task}`.execute(
      tx,
    );
  });
  const before = await rows();
  await migrateDatabase({
    ...options,
    moduleMigrations: productModuleMigrations,
  });
  expect(await rows()).toEqual(before);
  expect(before.contact[0]).toMatchObject({
    custom: { ngay_sinh: '1990-02-28', khong_con_kieu: { x: 1 } },
  });
});
