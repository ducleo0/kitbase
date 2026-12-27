// #327 ý 5: daily `platform.custom_scale` alert on real Postgres with the
// production registry, migrations and modules (ADR-021 "Làm rõ" 27/12/2026).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import pino from '../../packages/platform/node_modules/pino/pino.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { checkCustomScale } from '../../packages/platform/events/maintenance.js';
import {
  createProductRegistry,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';

const registry = createProductRegistry();
const threshold = 200_000;
const secretName = 'Bí mật của Lân';
const secretEmail = 'lan.bimat@example.vn';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const logs: string[] = [];
const logger = pino(
  new Writable({
    write(chunk, _encoding, done) {
      logs.push(String(chunk));
      done();
    },
  }),
);
const accountId = randomUUID();

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const appUrl = roleUrl('kitbase_app');
  const sysUrl = roleUrl('kitbase_sys');
  await migrateDatabase({
    adminUrl,
    appUrl,
    sysUrl,
    moduleMigrations: productModuleMigrations,
    deployment: { registry, build: 'custom-scale-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    registrySnapshots: registry.snapshots(),
    logger: { info: () => undefined },
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${accountId},'Owner','owner@example.test',true)`.execute(
    admin,
  );
}, 180_000);

beforeEach(async () => {
  logs.length = 0;
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`delete from platform.ops_alert`.execute(tx);
    await sql`delete from contacts.contact`.execute(tx);
  });
});

afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function workspaceWithContacts() {
  const id = randomUUID();
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`insert into identity.workspace(id,name,created_by) values (${id},'Shop Lân',${accountId})`.execute(
      tx,
    );
    await sql`insert into platform.module_install(workspace_id,module_id,version,status) values (${id},${contactsManifest.id},${contactsManifest.version},'active')`.execute(
      tx,
    );
  });
  return id;
}

async function seedContacts(workspaceId: string, count: number) {
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`insert into contacts.contact(workspace_id,id,name,email,revision,created_at,updated_at)
      select ${workspaceId}, gen_random_uuid(), ${secretName}, ${secretEmail}, 1, now(), now()
      from generate_series(1, ${count})`.execute(tx);
  });
}

async function deleteOneContact(workspaceId: string) {
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`delete from contacts.contact where ctid = (select ctid from contacts.contact where workspace_id=${workspaceId} limit 1)`.execute(
      tx,
    );
  });
}

async function alerts() {
  return (
    await sql<{
      key: string;
      kind: string;
      opened_at: Date;
      resolved_at: Date | null;
      details: unknown;
    }>`select key,kind,opened_at,resolved_at,details from platform.ops_alert order by key`.execute(
      admin,
    )
  ).rows;
}

describe('platform.custom_scale (ADR-021 làm rõ 27/12/2026)', () => {
  it('leaves no alert while every installed workspace is below the threshold', async () => {
    const workspaceId = await workspaceWithContacts();
    await seedContacts(workspaceId, 5);
    await checkCustomScale(tenancy, registry, logger);
    expect(await alerts()).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('opens one alert at 200.001 rows, keeps it on rerun and closes it below the threshold', async () => {
    const atThreshold = await workspaceWithContacts();
    const overThreshold = await workspaceWithContacts();
    await seedContacts(atThreshold, threshold);
    await seedContacts(overThreshold, threshold + 1);
    await sql`analyze contacts.contact`.execute(admin);
    await checkCustomScale(tenancy, registry, logger);
    const rows = await alerts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 'custom.scale:contacts.contact',
      kind: 'custom.scale',
      details: { workspaces: 1, threshold },
      resolved_at: null,
    });
    expect(logs).toHaveLength(1);
    expect(JSON.parse(String(logs[0]))).toMatchObject({
      level: 40,
      alert: 'custom.scale',
      module: 'contacts',
      table: 'contact',
      workspaces: 1,
      threshold,
    });
    expect(logs[0]).not.toContain(secretName);
    expect(logs[0]).not.toContain(secretEmail);
    expect(logs[0]).not.toContain(overThreshold);
    expect(logs[0]).not.toContain(atThreshold);

    const openedAt = rows[0]?.opened_at;
    await checkCustomScale(tenancy, registry, logger);
    const kept = await alerts();
    expect(kept).toHaveLength(1);
    expect(kept[0]?.opened_at).toEqual(openedAt);
    expect(logs).toHaveLength(1);

    await deleteOneContact(overThreshold);
    await sql`analyze contacts.contact`.execute(admin);
    await checkCustomScale(tenancy, registry, logger);
    const closed = await alerts();
    expect(closed).toHaveLength(1);
    expect(closed[0]?.resolved_at).not.toBeNull();
    expect(closed[0]?.details).toEqual({ workspaces: 0, threshold });
    expect(logs).toHaveLength(2);
    expect(JSON.parse(String(logs[1]))).toMatchObject({
      level: 40,
      alert: 'custom.scale',
      module: 'contacts',
      table: 'contact',
      resolved: true,
      workspaces: 0,
      threshold,
    });

    const resolvedAt = closed[0]?.resolved_at;
    await checkCustomScale(tenancy, registry, logger);
    const after = await alerts();
    expect(after).toHaveLength(1);
    expect(after[0]?.resolved_at).toEqual(resolvedAt);
    expect(logs).toHaveLength(2);
  }, 120_000);
});
