import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { defineModule } from '../../packages/sdk/src/module.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import {
  registerDeployment,
  assertDeploymentReady,
} from '../../packages/platform/registry/deployment.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let options: { adminUrl: string; appUrl: string; sysUrl: string };
const module = (id = 'sample', labelKey = 'sample.label') =>
  defineModule({
    id,
    labelKey,
    version: '1.0.0',
    dependsOn: {},
    permissions: [],
    tables: {},
    commands: [],
    queries: [],
    events: [],
    migrations: './migrations',
  });
const registry = createModuleRegistry(
  [module()],
  [{ id: 'sample_kit', version: '1.0.0', modules: { sample: '*' } }],
);
const deployment = { registry, build: 'first-build', actor: 'test-migrator' };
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
  await migrateDatabase({ ...options, deployment });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
});
afterAll(async () => {
  await admin.destroy();
  await container.stop();
});

it('registers on migration rerun without changing the original build or hashes', async () => {
  await migrateDatabase({
    ...options,
    deployment: { ...deployment, build: 'second-build' },
  });
  const rows = await sql<{
    build: string;
  }>`select build from platform.module_version`.execute(admin);
  expect(rows.rows).toEqual([{ build: 'first-build' }]);
  await expect(
    assertDeploymentReady(admin, registry.snapshots()),
  ).resolves.toBeUndefined();
  await expect(
    assertDeploymentReady(
      admin,
      createModuleRegistry([module('sample', 'changed')]).snapshots(),
    ),
  ).rejects.toThrow('Registry not ready');
  await expect(assertDeploymentReady(admin, [])).rejects.toThrow(
    'missing compatible code',
  );
});
it('rolls back the whole conflicting batch and serializes competing registration', async () => {
  const changed = createModuleRegistry([
    module('aaa'),
    module('sample', 'changed'),
  ]);
  const write = (registry: ReturnType<typeof createModuleRegistry>) =>
    registerDeployment(admin, { ...deployment, registry });
  await expect(write(changed)).rejects.toThrow('Snapshot conflict');
  expect(
    (
      await sql`select 1 from platform.module_version where id='aaa'`.execute(
        admin,
      )
    ).rows,
  ).toEqual([]);
  const results = await Promise.allSettled([
    write(createModuleRegistry([module('race')])),
    write(createModuleRegistry([module('race', 'changed')])),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
});
it('enforces snapshot privileges and immutable UPDATE/DELETE/TRUNCATE for both kinds', async () => {
  for (const kind of ['module', 'kit']) {
    const table = sql.table(`platform.${kind}_version`);
    for (const role of ['kitbase_app', 'kitbase_sys', 'kitbase_owner']) {
      for (const operation of [
        sql`update ${table} set build='changed'`,
        sql`delete from ${table}`,
        sql`truncate ${table}`,
      ])
        await expect(
          admin.transaction().execute(async (db) => {
            await sql`set local role ${sql.id(role)}`.execute(db);
            await operation.execute(db);
          }),
        ).rejects.toThrow();
      if (role !== 'kitbase_owner')
        await expect(
          admin.transaction().execute(async (db) => {
            await sql`set local role ${sql.id(role)}`.execute(db);
            await sql`insert into ${table} select * from ${table}`.execute(db);
          }),
        ).rejects.toThrow();
    }
  }
});
