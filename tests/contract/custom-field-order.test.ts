// C16-S09: reorder workspace custom fields through the command layer on real
// Postgres, as kitbase_app under RLS, with the production registry, migrations
// and modules (ADR-021 §6 "Đổi thứ tự trường", làm rõ 29/12/2026, #273).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import type {
  ApplyResult,
  ChangeSet,
  CommandBatch,
  UserActor,
} from '../../packages/sdk/src/command.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createCustomFieldCommands,
  customFieldEvents,
  readActiveCustomFields,
} from '../../packages/platform/fields/commands.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  resolvePermissions,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';

const registry = createProductRegistry();
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const ownerAccount = crypto.randomUUID();
const otherAccount = crypto.randomUUID();

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const options = {
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  };
  await migrateDatabase({
    ...options,
    moduleMigrations: productModuleMigrations,
    deployment: { registry, build: 'custom-field-order-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: {
      info: (fields, message) => {
        logged.push([fields, message]);
      },
    },
  });
  bus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    moduleAccess: access.commandGate,
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...createCustomFieldCommands(access.activeModules),
      ...productCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...customFieldEvents,
      ...productEvents,
    ],
  });
  for (const [id, email] of [
    [ownerAccount, 'owner@example.test'],
    [otherAccount, 'other@example.test'],
  ] as const)
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${id},'Owner',${email},true)`.execute(
      admin,
    );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actorFor(
  workspaceId: string,
  role: 'owner' | 'staff' = 'owner',
  accountId = ownerAccount,
): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId,
    role,
    permissions: new Set(),
  };
  return {
    ...probe,
    permissions: resolvePermissions({
      role,
      ...(await access.permissionPolicy(tenancy, workspaceId, probe)),
    }),
  };
}

function batch(
  workspaceId: string,
  actor: UserActor,
  commands: CommandBatch['commands'],
  source: CommandBatch['source'] = { kind: 'admin' },
): CommandBatch {
  return {
    workspaceId,
    actor,
    source,
    commands,
    idempotencyKey: crypto.randomUUID(),
  };
}

async function run(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
): Promise<ApplyResult> {
  return bus.applyDirect(
    batch(workspaceId, actor ?? (await actorFor(workspaceId)), [
      { name, input },
    ]),
  );
}

async function workspace(accountId = ownerAccount) {
  const id = crypto.randomUUID();
  const email =
    accountId === ownerAccount ? 'owner@example.test' : 'other@example.test';
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Shop Lân' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(
      id,
      'platform.install_module',
      { moduleId: 'contacts', version: contactsManifest.version },
      await actorFor(id, 'owner', accountId),
    ),
  ).toMatchObject({ status: 'applied' });
  return id;
}

async function addMember(
  workspaceId: string,
  accountId: string,
  role: 'owner' | 'staff',
) {
  // Fixture only: every product mutation below goes through the CommandBus.
  await admin.transaction().execute(async (db) => {
    await sql`alter table identity.member disable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member disable trigger capture_change`.execute(
      db,
    );
    await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${workspaceId},${crypto.randomUUID()},${accountId},${role === 'owner' ? 'other@example.test' : 'staff@example.test'},${role})`.execute(
      db,
    );
    await sql`set constraints all immediate`.execute(db);
    await sql`alter table identity.member enable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member enable trigger capture_change`.execute(
      db,
    );
  });
}

async function define(workspaceId: string, label: string, actor?: UserActor) {
  const result = await run(
    workspaceId,
    'platform.define_custom_field',
    { entity: 'contacts.contact', label, kind: 'text', pii: false },
    actor,
  );
  if (result.status !== 'applied')
    throw new Error(`define failed: ${JSON.stringify(result)}`);
  return {
    runId: result.runId,
    ...(result.outputs[0] as { fieldId: string; key: string }),
  };
}

async function reorder(
  workspaceId: string,
  expectedFieldIds: string[],
  fieldIds: string[],
  actor?: UserActor,
) {
  return run(
    workspaceId,
    'platform.reorder_custom_fields',
    { entity: 'contacts.contact', expectedFieldIds, fieldIds },
    actor,
  );
}

interface Row {
  id: string;
  entity: string;
  key: string;
  kind: string;
  label: string;
  pii: boolean;
  enum_values: unknown;
  scale: number | null;
  target: string | null;
  multiple: boolean | null;
  position: number;
  status: string;
  revision: number;
}
async function row(workspaceId: string, id: string) {
  return (
    await sql<Row>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${workspaceId} and id=${id}`.execute(
      admin,
    )
  ).rows[0];
}
async function activeRows(workspaceId: string) {
  return (
    await sql<{
      id: string;
      position: number;
      revision: number;
    }>`select id,position,revision from platform.custom_field where workspace_id=${workspaceId} and entity='contacts.contact' and status='active' order by position, key`.execute(
      admin,
    )
  ).rows;
}
function expectUniquePositions(
  rows: readonly { id: string; position: number }[],
  count: number,
) {
  expect(rows).toHaveLength(count);
  expect(new Set(rows.map((item) => item.position)).size).toBe(count);
}
function rejectedWith(result: { status: string; code?: string }, code: string) {
  return result.status === 'rejected' && result.code === code;
}
async function ordered(workspaceId: string, actor?: UserActor) {
  return tenancy.withWorkspace(
    workspaceId,
    actor ?? (await actorFor(workspaceId)),
    (db) => readActiveCustomFields(db, workspaceId, 'contacts.contact'),
    { readOnly: true },
  );
}
async function footprint(workspaceId: string) {
  const count = async (table: string) =>
    Number(
      (
        await sql<{
          n: string;
        }>`select count(*) as n from ${sql.table(table)} where workspace_id=${workspaceId}`.execute(
          admin,
        )
      ).rows[0]?.n,
    );
  return {
    fields: (
      await sql<Row>`select * from platform.custom_field where workspace_id=${workspaceId} order by id`.execute(
        admin,
      )
    ).rows,
    snapshots: await count('platform.custom_field_snapshot'),
    outbox: await count('platform.outbox_event'),
    audit: await count('platform.audit_change'),
  };
}
async function undo(workspaceId: string, runId: string) {
  const owner = await actorFor(workspaceId);
  const draft = await bus.undo(workspaceId, owner, runId);
  if (draft.status !== 'draft')
    return draft as Exclude<typeof draft, ChangeSet>;
  return bus.applyChangeSet(workspaceId, owner, draft.id);
}

type Result<T> =
  { ok: true; data: T } | { ok: false; code: string; paths?: string[] };
async function query<T>(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
): Promise<T> {
  const { results } = await access.executeQueries(
    tenancy,
    workspaceId,
    actor ?? (await actorFor(workspaceId)),
    [{ name, input }],
  );
  const result = results[0] as Result<T>;
  if (!result.ok) throw new Error(`${name} failed: ${JSON.stringify(result)}`);
  return result.data;
}
interface Schema {
  modules: {
    id: string;
    customFields?: Record<string, { id: string; key: string }[]>;
  }[];
}
async function metadataKeys(workspaceId: string, actor?: UserActor) {
  const data = await query<Schema>(
    workspaceId,
    'platform.get_workspace_schema',
    {},
    actor,
  );
  return (
    data.modules.find((module) => module.id === 'contacts')?.customFields?.[
      'contacts.contact'
    ] ?? []
  ).map((field) => field.key);
}
async function listKeys(workspaceId: string, actor?: UserActor) {
  const data = await query<{ fields: { id: string; key: string }[] }>(
    workspaceId,
    'platform.list_custom_fields',
    { entity: 'contacts.contact' },
    actor,
  );
  return data.fields.map((field) => field.key);
}

describe('reorder custom fields (ADR-021 §6)', () => {
  it('1. swaps two fields: two rows written in one run, two events, metadata and list show the new order; undo restores and redo reapplies', async () => {
    const id = await workspace();
    const a = await define(id, 'A');
    const b = await define(id, 'B');
    const beforeA = await row(id, a.fieldId);
    const beforeB = await row(id, b.fieldId);
    expect(beforeA).toMatchObject({ position: 0, revision: 1 });
    expect(beforeB).toMatchObject({ position: 1, revision: 1 });

    const result = await reorder(
      id,
      [a.fieldId, b.fieldId],
      [b.fieldId, a.fieldId],
    );
    expect(result).toMatchObject({ status: 'applied' });
    if (result.status !== 'applied') throw new Error('reorder failed');
    expect(result.outputs[0]).toEqual({ entity: 'contacts.contact' });

    expect(await row(id, b.fieldId)).toMatchObject({
      position: beforeA?.position,
      revision: 2,
    });
    expect(await row(id, a.fieldId)).toMatchObject({
      position: beforeB?.position,
      revision: 2,
    });

    // One run, one item; exactly the two field rows updated and two snapshots.
    const items = await sql<{
      n: string;
    }>`select count(*) as n from platform.command_run_item where workspace_id=${id} and command_run_id=${result.runId}`.execute(
      admin,
    );
    expect(Number(items.rows[0]?.n)).toBe(1);
    const journal = await sql<{
      table_name: string;
      op: string;
      row_id: string;
    }>`select table_name,op,row_id from platform.audit_change where workspace_id=${id} and command_run_id=${result.runId}`.execute(
      admin,
    );
    const fieldChanges = journal.rows.filter(
      (change) => change.table_name === 'platform.custom_field',
    );
    expect(fieldChanges).toHaveLength(2);
    expect(fieldChanges.every((change) => change.op === 'update')).toBe(true);
    expect(new Set(fieldChanges.map((change) => change.row_id))).toEqual(
      new Set([a.fieldId, b.fieldId]),
    );
    expect(
      journal.rows.filter(
        (change) =>
          change.table_name === 'platform.custom_field_snapshot' &&
          change.op === 'insert',
      ),
    ).toHaveLength(2);
    const events = await sql<{
      type: string;
      aggregate_id: string;
      payload: unknown;
    }>`select type,aggregate_id,payload from platform.outbox_event where workspace_id=${id} and command_run_id=${result.runId}`.execute(
      admin,
    );
    expect(events.rows).toHaveLength(2);
    expect(
      events.rows.every(
        (event) => event.type === 'platform.custom_field_updated',
      ),
    ).toBe(true);
    expect(new Set(events.rows.map((event) => event.aggregate_id))).toEqual(
      new Set([a.fieldId, b.fieldId]),
    );

    expect((await ordered(id)).map((field) => field.id)).toEqual([
      b.fieldId,
      a.fieldId,
    ]);
    expect(await metadataKeys(id)).toEqual([b.key, a.key]);
    expect(await listKeys(id)).toEqual([b.key, a.key]);

    const undone = await undo(id, result.runId);
    expect(undone).toMatchObject({ status: 'applied' });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      a.fieldId,
      b.fieldId,
    ]);
    expect(await row(id, a.fieldId)).toMatchObject({
      position: beforeA?.position,
      revision: 3,
    });
    expect(await row(id, b.fieldId)).toMatchObject({
      position: beforeB?.position,
      revision: 3,
    });

    if (undone.status !== 'applied') throw new Error('undo failed');
    const redone = await undo(id, undone.runId);
    expect(redone).toMatchObject({ status: 'applied' });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      b.fieldId,
      a.fieldId,
    ]);
  });

  it('2. stale expectedFieldIds after another owner reorders, adds, archives or restores; a label edit keeps it valid', async () => {
    const staleRejected = async (
      id: string,
      expected: string[],
      wanted: string[],
    ) => {
      const before = await footprint(id);
      expect(await reorder(id, expected, wanted)).toMatchObject({
        status: 'rejected',
        code: 'platform.custom_field.order_changed',
        details: { paths: ['expectedFieldIds'] },
      });
      expect(await footprint(id)).toEqual(before);
    };

    {
      // Another owner reorders.
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      await addMember(id, otherAccount, 'owner');
      const other = await actorFor(id, 'owner', otherAccount);
      expect(
        await reorder(
          id,
          [a.fieldId, b.fieldId, c.fieldId],
          [b.fieldId, a.fieldId, c.fieldId],
          other,
        ),
      ).toMatchObject({ status: 'applied' });
      await staleRejected(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [c.fieldId, b.fieldId, a.fieldId],
      );
    }
    {
      // A field is added.
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      await define(id, 'C');
      await staleRejected(id, [a.fieldId, b.fieldId], [b.fieldId, a.fieldId]);
    }
    {
      // A field is archived.
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      await run(id, 'platform.archive_custom_field', { fieldId: c.fieldId });
      await staleRejected(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [c.fieldId, b.fieldId, a.fieldId],
      );
    }
    {
      // A field is restored.
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      await run(id, 'platform.archive_custom_field', { fieldId: c.fieldId });
      await run(id, 'platform.restore_custom_field', { fieldId: c.fieldId });
      await staleRejected(id, [a.fieldId, b.fieldId], [b.fieldId, a.fieldId]);
    }
    {
      // Editing a label does not make the list old.
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      expect(
        await run(id, 'platform.update_custom_field', {
          fieldId: a.fieldId,
          label: 'A mới',
        }),
      ).toMatchObject({ status: 'applied' });
      expect(
        await reorder(id, [a.fieldId, b.fieldId], [b.fieldId, a.fieldId]),
      ).toMatchObject({ status: 'applied' });
      expect((await ordered(id)).map((field) => field.id)).toEqual([
        b.fieldId,
        a.fieldId,
      ]);
    }
  });

  it('3. on two real connections: reorders race one winner; reorder with create and with restore keeps every field and unique positions; reorder with another undo does not hang', async () => {
    {
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      const expected = [a.fieldId, b.fieldId, c.fieldId];
      const [first, second] = await Promise.all([
        reorder(id, expected, [b.fieldId, a.fieldId, c.fieldId]),
        reorder(id, expected, [c.fieldId, b.fieldId, a.fieldId]),
      ]);
      expect(
        [first.status, second.status].sort((x, y) => x.localeCompare(y)),
      ).toEqual(['applied', 'rejected']);
      const rejected = first.status === 'rejected' ? first : second;
      expect(rejected).toMatchObject({
        status: 'rejected',
        code: 'platform.custom_field.order_changed',
        details: { paths: ['expectedFieldIds'] },
      });
      const wanted =
        first.status === 'applied'
          ? [b.fieldId, a.fieldId, c.fieldId]
          : [c.fieldId, b.fieldId, a.fieldId];
      expect((await ordered(id)).map((field) => field.id)).toEqual(wanted);
      expectUniquePositions(await activeRows(id), 3);
    }
    {
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const [reorderResult, created] = await Promise.all([
        reorder(id, [a.fieldId, b.fieldId], [b.fieldId, a.fieldId]),
        define(id, 'C'),
      ]);
      const rows = await activeRows(id);
      expectUniquePositions(rows, 3);
      expect(new Set(rows.map((item) => item.id))).toEqual(
        new Set([a.fieldId, b.fieldId, created.fieldId]),
      );
      expect(
        reorderResult.status === 'applied' ||
          rejectedWith(reorderResult, 'platform.custom_field.order_changed'),
      ).toBe(true);
      expect((await ordered(id)).map((field) => field.id)).toEqual(
        reorderResult.status === 'applied'
          ? [b.fieldId, a.fieldId, created.fieldId]
          : [a.fieldId, b.fieldId, created.fieldId],
      );
    }
    {
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      await run(id, 'platform.archive_custom_field', { fieldId: c.fieldId });
      const [reorderResult, restored] = await Promise.all([
        reorder(id, [a.fieldId, b.fieldId], [b.fieldId, a.fieldId]),
        run(id, 'platform.restore_custom_field', { fieldId: c.fieldId }),
      ]);
      expect(restored).toMatchObject({ status: 'applied' });
      const rows = await activeRows(id);
      expectUniquePositions(rows, 3);
      expect(new Set(rows.map((item) => item.id))).toEqual(
        new Set([a.fieldId, b.fieldId, c.fieldId]),
      );
      expect(
        reorderResult.status === 'applied' ||
          rejectedWith(reorderResult, 'platform.custom_field.order_changed'),
      ).toBe(true);
      expect((await ordered(id)).map((field) => field.id)).toEqual(
        reorderResult.status === 'applied'
          ? [b.fieldId, a.fieldId, c.fieldId]
          : [a.fieldId, b.fieldId, c.fieldId],
      );
    }
    {
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      const first = await reorder(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [b.fieldId, a.fieldId, c.fieldId],
      );
      if (first.status !== 'applied') throw new Error('first reorder failed');
      const [second, undoResult] = await Promise.all([
        reorder(
          id,
          [b.fieldId, a.fieldId, c.fieldId],
          [c.fieldId, a.fieldId, b.fieldId],
        ),
        undo(id, first.runId),
      ]);
      const outcomes = [second, undoResult];
      expect(
        outcomes.filter((result) => result.status === 'applied'),
      ).toHaveLength(1);
      const rejected = outcomes.find((result) => result.status === 'rejected');
      expect(
        second.status === 'applied' ||
          rejectedWith(second, 'platform.custom_field.order_changed'),
      ).toBe(true);
      expect(
        undoResult.status === 'applied' ||
          rejectedWith(undoResult, 'command.undo_conflict'),
      ).toBe(true);
      expect(rejected).toBeDefined();
      const rows = await activeRows(id);
      expectUniquePositions(rows, 3);
      expect((await ordered(id)).map((field) => field.id)).toEqual(
        second.status === 'applied'
          ? [c.fieldId, a.fieldId, b.fieldId]
          : [a.fieldId, b.fieldId, c.fieldId],
      );
    }
  });

  it('4. splits pre-existing duplicate positions into the wanted order; undo restores the old order', async () => {
    const id = await workspace();
    const a = await define(id, 'A');
    const b = await define(id, 'B');
    const c = await define(id, 'C');
    expect(
      await run(id, 'platform.update_custom_field', {
        fieldId: a.fieldId,
        position: 1,
      }),
    ).toMatchObject({ status: 'applied' });
    expect((await row(id, a.fieldId))?.position).toBe(1);
    expect((await row(id, b.fieldId))?.position).toBe(1);
    expect((await row(id, c.fieldId))?.position).toBe(2);
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      a.fieldId,
      b.fieldId,
      c.fieldId,
    ]);

    const result = await reorder(
      id,
      [a.fieldId, b.fieldId, c.fieldId],
      [c.fieldId, b.fieldId, a.fieldId],
    );
    expect(result).toMatchObject({ status: 'applied' });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      c.fieldId,
      b.fieldId,
      a.fieldId,
    ]);
    expect((await activeRows(id)).map((item) => item.position)).toEqual([
      1, 2, 3,
    ]);

    if (result.status !== 'applied') throw new Error('reorder failed');
    expect(await undo(id, result.runId)).toMatchObject({ status: 'applied' });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      a.fieldId,
      b.fieldId,
      c.fieldId,
    ]);
    expect((await row(id, a.fieldId))?.position).toBe(1);
    expect((await row(id, b.fieldId))?.position).toBe(1);
    expect((await row(id, c.fieldId))?.position).toBe(2);
  });

  it('5. an archived middle field keeps its gap; reorder the rest, create, then restore puts it back in place', async () => {
    const id = await workspace();
    const a = await define(id, 'A');
    const b = await define(id, 'B');
    const c = await define(id, 'C');
    await run(id, 'platform.archive_custom_field', { fieldId: b.fieldId });
    expect(
      await reorder(id, [a.fieldId, c.fieldId], [c.fieldId, a.fieldId]),
    ).toMatchObject({ status: 'applied' });

    const d = await define(id, 'D');
    expect((await row(id, d.fieldId))?.position).toBe(3);
    expect(
      await run(id, 'platform.restore_custom_field', { fieldId: b.fieldId }),
    ).toMatchObject({ status: 'applied' });

    expect((await ordered(id)).map((field) => field.id)).toEqual([
      c.fieldId,
      b.fieldId,
      a.fieldId,
      d.fieldId,
    ]);
    expect((await activeRows(id)).map((item) => item.position)).toEqual([
      0, 1, 2, 3,
    ]);
  });

  it('6. undo conflicts after a moved field is edited; undo applies when only another field is added', async () => {
    {
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const c = await define(id, 'C');
      const moved = await reorder(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [b.fieldId, a.fieldId, c.fieldId],
      );
      if (moved.status !== 'applied') throw new Error('reorder failed');
      expect(
        await run(id, 'platform.update_custom_field', {
          fieldId: b.fieldId,
          label: 'B mới',
        }),
      ).toMatchObject({ status: 'applied' });
      const before = await footprint(id);
      expect(await bus.undo(id, await actorFor(id), moved.runId)).toMatchObject(
        { status: 'rejected', code: 'command.undo_conflict' },
      );
      expect(await footprint(id)).toEqual(before);
      expect((await ordered(id)).map((field) => field.id)).toEqual([
        b.fieldId,
        a.fieldId,
        c.fieldId,
      ]);
    }
    {
      const id = await workspace();
      const a = await define(id, 'A');
      const b = await define(id, 'B');
      const moved = await reorder(
        id,
        [a.fieldId, b.fieldId],
        [b.fieldId, a.fieldId],
      );
      if (moved.status !== 'applied') throw new Error('reorder failed');
      const c = await define(id, 'C');
      expect(await undo(id, moved.runId)).toMatchObject({ status: 'applied' });
      expect((await ordered(id)).map((field) => field.id)).toEqual([
        a.fieldId,
        b.fieldId,
        c.fieldId,
      ]);
      expect((await row(id, c.fieldId))?.position).toBe(2);
    }
  });

  it('7. rejects malformed input, unavailable entity or module, staff, and ids of another workspace without touching it', async () => {
    const id = await workspace();
    const a = await define(id, 'A');
    const b = await define(id, 'B');
    const c = await define(id, 'C');
    const before = await footprint(id);

    expect(
      await reorder(id, [a.fieldId, b.fieldId], [a.fieldId, a.fieldId]),
    ).toEqual({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['fieldIds'],
        fieldCodes: { fieldIds: 'platform.custom_field.invalid_order' },
      },
    });
    expect(
      await reorder(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [a.fieldId, b.fieldId],
      ),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['fieldIds'],
        fieldCodes: { fieldIds: 'platform.custom_field.invalid_order' },
      },
    });
    expect(
      await reorder(
        id,
        [a.fieldId, b.fieldId],
        [a.fieldId, b.fieldId, c.fieldId],
      ),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['fieldIds'],
        fieldCodes: { fieldIds: 'platform.custom_field.invalid_order' },
      },
    });
    expect(
      await reorder(id, [a.fieldId, b.fieldId], [a.fieldId, b.fieldId]),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['fieldIds'],
        fieldCodes: { fieldIds: 'platform.custom_field.nothing_to_update' },
      },
    });
    const single = await reorder(id, [a.fieldId], [a.fieldId]);
    expect(single).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
    });
    if (single.status === 'rejected')
      expect(single.details?.paths).toEqual(
        expect.arrayContaining(['expectedFieldIds', 'fieldIds']),
      );
    expect(
      await reorder(id, [a.fieldId, a.fieldId], [a.fieldId, b.fieldId]),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['fieldIds'],
        fieldCodes: { fieldIds: 'platform.custom_field.invalid_order' },
      },
    });
    expect(await footprint(id)).toEqual(before);

    // An entity of an active module that does not declare `custom`.
    expect(
      await run(id, 'platform.install_module', {
        moduleId: 'tasks',
        version: tasksManifest.version,
      }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(id, 'platform.reorder_custom_fields', {
        entity: 'tasks.task_snapshot',
        expectedFieldIds: [a.fieldId, b.fieldId],
        fieldIds: [b.fieldId, a.fieldId],
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.custom_field.entity_unavailable',
      details: { paths: ['entity'] },
    });
    // An entity of a module that is not active.
    const off = await workspace();
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    expect(
      await run(off, 'platform.reorder_custom_fields', {
        entity: 'tasks.task',
        expectedFieldIds: [first, second],
        fieldIds: [second, first],
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.custom_field.entity_unavailable',
      details: { paths: ['entity'] },
    });
    // Staff is forbidden.
    await addMember(id, otherAccount, 'staff');
    expect(
      await reorder(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [b.fieldId, a.fieldId, c.fieldId],
        await actorFor(id, 'staff', otherAccount),
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });

    // A field id of another workspace is an order mismatch; that workspace is untouched.
    const otherId = await workspace(otherAccount);
    const otherActor = await actorFor(otherId, 'owner', otherAccount);
    const x = await define(otherId, 'X', otherActor);
    const y = await define(otherId, 'Y', otherActor);
    const beforeOther = await footprint(otherId);
    expect(
      await reorder(id, [a.fieldId, x.fieldId], [x.fieldId, a.fieldId]),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.custom_field.order_changed',
      details: { paths: ['expectedFieldIds'] },
    });
    expect(await footprint(otherId)).toEqual(beforeOther);
    expect(
      (await ordered(otherId, otherActor)).map((field) => field.id),
    ).toEqual([x.fieldId, y.fieldId]);
  });

  it('8. an agent proposal only creates a draft; a list changed before approval rejects it with order_changed', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const a = await define(id, 'A');
    const b = await define(id, 'B');
    const c = await define(id, 'C');
    const input = {
      entity: 'contacts.contact',
      expectedFieldIds: [a.fieldId, b.fieldId, c.fieldId],
      fieldIds: [b.fieldId, a.fieldId, c.fieldId],
    };
    const before = await footprint(id);
    const draft = (await bus
      .forAgent()
      .dryRun(
        batch(id, owner, [{ name: 'platform.reorder_custom_fields', input }]),
      )) as ChangeSet;
    expect(draft.status).toBe('draft');
    expect(draft.preview.results).toMatchObject([
      { name: 'platform.reorder_custom_fields', ok: true },
    ]);
    expect(await footprint(id)).toEqual(before);

    expect(
      await reorder(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [c.fieldId, b.fieldId, a.fieldId],
      ),
    ).toMatchObject({ status: 'applied' });
    expect(await bus.applyChangeSet(id, owner, draft.id)).toMatchObject({
      status: 'rejected',
      code: 'platform.custom_field.order_changed',
    });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      c.fieldId,
      b.fieldId,
      a.fieldId,
    ]);
  });

  it('9. a field with an unknown kind is not in the list, does not block the command and keeps its position', async () => {
    const id = await workspace();
    const a = await define(id, 'A');
    const b = await define(id, 'B');
    const c = await define(id, 'C');
    const future = await define(id, 'Tương lai');
    // Simulate a row written by a newer release (fixture only, owner role).
    await admin.transaction().execute(async (tx) => {
      await sql`alter table platform.custom_field disable trigger user`.execute(
        tx,
      );
      await sql`alter table platform.custom_field drop constraint custom_field_kind_check`.execute(
        tx,
      );
      await sql`update platform.custom_field set kind='future_kind' where workspace_id=${id} and id=${future.fieldId}`.execute(
        tx,
      );
      await sql`alter table platform.custom_field enable trigger user`.execute(
        tx,
      );
    });
    const futureBefore = await row(id, future.fieldId);
    expect(futureBefore).toMatchObject({
      kind: 'future_kind',
      position: 3,
      revision: 1,
    });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      a.fieldId,
      b.fieldId,
      c.fieldId,
    ]);
    expect(await metadataKeys(id)).toEqual(['a', 'b', 'c']);
    expect(await listKeys(id)).toEqual(['a', 'b', 'c']);

    expect(
      await reorder(
        id,
        [a.fieldId, b.fieldId, c.fieldId],
        [c.fieldId, b.fieldId, a.fieldId],
      ),
    ).toMatchObject({ status: 'applied' });
    expect((await ordered(id)).map((field) => field.id)).toEqual([
      c.fieldId,
      b.fieldId,
      a.fieldId,
    ]);
    expect(await row(id, future.fieldId)).toEqual(futureBefore);
  });
});
