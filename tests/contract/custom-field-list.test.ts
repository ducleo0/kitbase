// C16-S05a: field ids in workspace metadata and `platform.list_custom_fields`
// (archived fields included) on real Postgres, as `kitbase_app` under RLS,
// with the production registry, migrations and modules (ADR-021 "Làm rõ"
// 25/12/2026, #269; §5, §6, §8.4).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  Kysely,
  PostgresDialect,
  sql,
  type CompiledQuery,
  type KyselyPlugin,
} from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import type { UserActor } from '../../packages/sdk/src/command.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createCustomFieldCommands,
  customFieldEvents,
} from '../../packages/platform/fields/commands.js';
import { listCustomFieldsQuery } from '../../packages/platform/fields/list.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { collectionLookup } from '../../packages/platform/query/collection.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import type { CustomFieldDefinition } from '../../packages/platform/fields/commands.js';
import { createHash } from 'node:crypto';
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
import type { CustomFieldListItem } from '../../packages/sdk/src/workspace-schema.js';

// A label is business data: it must never reach logs.
const SECRET_LABEL = 'Sở thích riêng của Lân';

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
    deployment: { registry, build: 'custom-field-list-test', actor: 'test' },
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
  const policy = await access.permissionPolicy(tenancy, workspaceId, probe);
  return {
    ...probe,
    permissions: resolvePermissions({
      role,
      ...policy,
      // Staff read contacts as a kit grant would allow (no kit installed here).
      kitStaffGrants: [...policy.kitStaffGrants, 'contacts.view_contacts'],
    }),
  };
}

async function applied<T>(
  workspaceId: string,
  name: string,
  input: unknown,
  accountId = ownerAccount,
): Promise<T> {
  const result = await bus.applyDirect({
    workspaceId,
    actor: await actorFor(workspaceId, 'owner', accountId),
    source: { kind: 'admin' },
    commands: [{ name, input }],
    idempotencyKey: crypto.randomUUID(),
  });
  if (result.status !== 'applied')
    throw new Error(`${name} failed: ${JSON.stringify(result)}`);
  return result.outputs[0] as T;
}

async function workspace(accountId = ownerAccount) {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email: 'owner@example.test' },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Shop Lân' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  for (const manifest of [contactsManifest, tasksManifest])
    await applied(
      id,
      'platform.install_module',
      { moduleId: manifest.id, version: manifest.version },
      accountId,
    );
  return id;
}

async function define(
  workspaceId: string,
  input: Record<string, unknown>,
  accountId = ownerAccount,
) {
  return applied<{ fieldId: string; key: string }>(
    workspaceId,
    'platform.define_custom_field',
    { entity: 'contacts.contact', pii: false, kind: 'text', ...input },
    accountId,
  );
}

type Result<T> =
  { ok: true; data: T } | { ok: false; code: string; paths?: string[] };
async function query<T>(
  workspaceId: string,
  name: string,
  input: unknown,
  actor: UserActor,
): Promise<Result<T>> {
  const { results } = await access.executeQueries(tenancy, workspaceId, actor, [
    { name, input },
  ]);
  return results[0] as Result<T>;
}
async function list(
  workspaceId: string,
  entity = 'contacts.contact',
  actor?: UserActor,
) {
  return query<{ fields: CustomFieldListItem[] }>(
    workspaceId,
    'platform.list_custom_fields',
    { entity },
    actor ?? (await actorFor(workspaceId)),
  );
}
interface Schema {
  schemaHash: string;
  modules: {
    id: string;
    customFields?: Record<string, { id: string; key: string }[]>;
  }[];
}
async function schema(workspaceId: string, actor: UserActor) {
  const result = await query<Schema>(
    workspaceId,
    'platform.get_workspace_schema',
    {},
    actor,
  );
  if (!result.ok) throw new Error(`schema failed: ${JSON.stringify(result)}`);
  return result.data;
}
const contactFields = (data: Schema) =>
  data.modules.find((module) => module.id === 'contacts')?.customFields?.[
    'contacts.contact'
  ];

let a: string;
let b: string;
const ids: Record<string, string> = {};

beforeAll(async () => {
  a = await workspace();
  b = await workspace(otherAccount);
  // Defined out of key order; positions follow creation (0, 1, 2, 3).
  for (const input of [
    { label: 'Mã khách' },
    { label: 'Hạng', kind: 'enum', enumValues: [{ label: 'VIP', color: 2 }] },
    { label: 'Cân nặng', kind: 'number', scale: 1 },
    { label: SECRET_LABEL, pii: true },
    { label: 'Ghi chú cũ', kind: 'longtext' },
    { label: 'Biệt danh' },
  ]) {
    const { fieldId, key } = await define(a, input);
    ids[key] = fieldId;
  }
  // Archived in a different order than their keys.
  for (const key of ['ghi_chu_cu', 'biet_danh'])
    await applied(a, 'platform.archive_custom_field', {
      fieldId: ids[key],
    });
  // Move "Cân nặng" first: active order follows position, then key.
  await applied(a, 'platform.update_custom_field', {
    fieldId: ids.can_nang,
    position: 0,
  });
  await applied(a, 'platform.update_custom_field', {
    fieldId: ids.ma_khach,
    position: 0,
  });
  // B owns fields under the same keys.
  await define(b, { label: 'Mã khách' }, otherAccount);
  await define(b, { label: 'Biệt danh' }, otherAccount);
}, 180_000);

describe('field id in metadata (AC1, AC4)', () => {
  it('publishes the id of every active field to owner and staff readers', async () => {
    const owner = await schema(a, await actorFor(a));
    const fields = contactFields(owner);
    expect(fields?.map((field) => [field.key, field.id])).toEqual([
      ['can_nang', ids.can_nang],
      ['ma_khach', ids.ma_khach],
      ['hang', ids.hang],
      ['so_thich_rieng_cua_lan', ids.so_thich_rieng_cua_lan],
    ]);
    const staff = await actorFor(a, 'staff');
    expect(staff.permissions.has('contacts.view_contacts')).toBe(true);
    expect(staff.permissions.has('platform.manage_custom_fields')).toBe(false);
    expect(contactFields(await schema(a, staff))).toEqual(fields);
    // Only readers of the entity list see its fields at all.
    const limited: UserActor = {
      ...staff,
      permissions: new Set(
        [...staff.permissions].filter(
          (permission) => permission !== 'contacts.view_contacts',
        ),
      ),
    };
    expect(contactFields(await schema(a, limited))).toBeUndefined();
  });

  it('moves schemaHash when a definition changes and back when it returns', async () => {
    const actor = await actorFor(a);
    const before = (await schema(a, actor)).schemaHash;
    expect((await schema(a, actor)).schemaHash).toBe(before);
    await applied(a, 'platform.update_custom_field', {
      fieldId: ids.hang,
      label: 'Hạng thẻ',
    });
    expect((await schema(a, actor)).schemaHash).not.toBe(before);
    await applied(a, 'platform.update_custom_field', {
      fieldId: ids.hang,
      label: 'Hạng',
    });
    expect((await schema(a, actor)).schemaHash).toBe(before);
  });
  it('hashes the id into schemaHash: same definition, other id, other hash', () => {
    const reader: UserActor = {
      kind: 'user',
      accountId: ownerAccount,
      role: 'staff',
      permissions: new Set(['contacts.view_contacts']),
    };
    const definition = (id: string): CustomFieldDefinition => ({
      id,
      key: 'ma_khach',
      kind: 'text',
      label: 'Mã khách',
      pii: false,
      position: 0,
    });
    const project = (id: string) =>
      workspaceSchema(
        [contactsManifest],
        reader,
        new Map(),
        new Map([['contacts.contact', [definition(id)]]]),
      );
    const first = project(ids.ma_khach ?? '');
    const other = project(crypto.randomUUID());
    // The hash covers exactly the published modules, `id` included.
    expect(first.schemaHash).toBe(
      createHash('sha256').update(JSON.stringify(first.modules)).digest('hex'),
    );
    expect(
      first.modules.find((module) => module.id === 'contacts')?.customFields?.[
        'contacts.contact'
      ]?.[0]?.id,
    ).toBe(ids.ma_khach);
    expect(JSON.stringify(first.modules)).toContain(ids.ma_khach);
    expect(other.schemaHash).not.toBe(first.schemaHash);
    expect(project(ids.ma_khach ?? '').schemaHash).toBe(first.schemaHash);
  });
});

describe('platform.list_custom_fields (AC2)', () => {
  it('returns active fields by position and key, then archived ones by key', async () => {
    const result = await list(a);
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(
      result.data.fields.map((field) => [field.key, field.status, field.id]),
    ).toEqual([
      ['can_nang', 'active', ids.can_nang],
      ['ma_khach', 'active', ids.ma_khach],
      ['hang', 'active', ids.hang],
      ['so_thich_rieng_cua_lan', 'active', ids.so_thich_rieng_cua_lan],
      ['biet_danh', 'archived', ids.biet_danh],
      ['ghi_chu_cu', 'archived', ids.ghi_chu_cu],
    ]);
    // Same shape as the metadata, plus `status`.
    const metadata = contactFields(await schema(a, await actorFor(a)));
    expect(
      result.data.fields
        .filter((field) => field.status === 'active')
        .map((field) => ({ ...field, status: undefined })),
    ).toEqual(metadata);
    expect(result.data.fields.find((f) => f.key === 'ghi_chu_cu')).toEqual({
      id: ids.ghi_chu_cu,
      key: 'ghi_chu_cu',
      kind: 'longtext',
      label: 'Ghi chú cũ',
      pii: false,
      position: 4,
      sortable: false,
      status: 'archived',
    });
  });

  it('runs one statement as kitbase_app with row security on', async () => {
    const owner = await actorFor(a);
    const captured: CompiledQuery[] = [];
    const probe = await tenancy.withWorkspace(a, owner, async (tx) => {
      const session = (
        await sql<{
          role: string;
          rls: string;
        }>`select current_user as role, current_setting('row_security') as rls`.execute(
          tx,
        )
      ).rows[0];
      const modules = await access.activeModules(tx, a);
      const executor = tx.getExecutor();
      const recorder: KyselyPlugin = {
        transformQuery: (args) => {
          captured.push(executor.compileQuery(args.node, args.queryId));
          return args.node;
        },
        transformResult: (args) => Promise.resolve(args.result),
      };
      const data = await listCustomFieldsQuery.execute(
        {
          actor: owner,
          db: tx.withPlugin(recorder),
          workspaceId: a,
          modules,
          collection: collectionLookup(tx, a, owner, modules),
        },
        { entity: 'contacts.contact' },
      );
      return { session, count: data.fields.length };
    });
    expect(probe.session).toEqual({ role: 'kitbase_app', rls: 'on' });
    expect(probe.count).toBe(6);
    expect(captured).toHaveLength(1);
    expect(captured[0]?.sql).toContain('from platform.custom_field');
  });

  it('is part of the platform manifest and needs the owner-only key', () => {
    const platform = platformModules.find((module) => module.id === 'platform');
    expect(platform?.queries).toContain(listCustomFieldsQuery);
    expect(listCustomFieldsQuery.permission).toBe(
      'platform.manage_custom_fields',
    );
  });

  it('lists an entity without fields as empty', async () => {
    expect(await list(a, 'tasks.task')).toEqual({
      ok: true,
      data: { fields: [] },
    });
  });
});

describe('refused entities (AC3)', () => {
  it('refuses a table without custom, an unknown entity and a malformed one', async () => {
    for (const entity of [
      'contacts.contact_snapshot',
      'contacts.nothing',
      'nothing.here',
    ])
      expect(await list(a, entity)).toEqual({
        ok: false,
        code: 'query.invalid_input',
        paths: ['entity'],
      });
    expect(await list(a, 'Contacts')).toEqual({
      ok: false,
      code: 'query.invalid_input',
      paths: ['entity'],
    });
    expect(
      await query(
        a,
        'platform.list_custom_fields',
        { entity: 'contacts.contact', extra: true },
        await actorFor(a),
      ),
    ).toMatchObject({ ok: false, code: 'query.invalid_input' });
  });

  it('refuses the entity of a disabled module, and lists it again once back', async () => {
    const id = await workspace();
    const { fieldId } = await define(id, {
      entity: 'tasks.task',
      label: 'Ưu tiên',
    });
    await applied(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect(await list(id, 'tasks.task')).toEqual({
      ok: false,
      code: 'query.invalid_input',
      paths: ['entity'],
    });
    await applied(id, 'platform.install_module', {
      moduleId: 'tasks',
      version: tasksManifest.version,
    });
    expect(await list(id, 'tasks.task')).toMatchObject({
      ok: true,
      data: { fields: [{ id: fieldId, status: 'active' }] },
    });
  });
});

describe('access (AC4)', () => {
  it('refuses staff and readers without platform.manage_custom_fields', async () => {
    const staff = await actorFor(a, 'staff');
    expect(await list(a, 'contacts.contact', staff)).toEqual({
      ok: false,
      code: 'workspace.forbidden',
    });
    const owner = await actorFor(a);
    const reader: UserActor = {
      ...owner,
      permissions: new Set(
        [...owner.permissions].filter(
          (permission) => permission !== 'platform.manage_custom_fields',
        ),
      ),
    };
    expect(await list(a, 'contacts.contact', reader)).toEqual({
      ok: false,
      code: 'workspace.forbidden',
    });
  });
});

describe('isolation and logs (AC5)', () => {
  it('A and B each see only their own fields under the same keys', async () => {
    const fromA = await list(a);
    const fromB = await list(
      b,
      'contacts.contact',
      await actorFor(b, 'owner', otherAccount),
    );
    if (!fromA.ok || !fromB.ok) throw new Error('list failed');
    const idsA = new Set(fromA.data.fields.map((field) => field.id));
    expect(fromB.data.fields.map((field) => field.key)).toEqual([
      'ma_khach',
      'biet_danh',
    ]);
    expect(fromB.data.fields.some((field) => idsA.has(field.id))).toBe(false);
    expect(fromA.data.fields.map((field) => field.id).sort()).toEqual(
      Object.values(ids).sort(),
    );
    // B's metadata never carries A's ids either.
    const metadataB = contactFields(
      await schema(b, await actorFor(b, 'owner', otherAccount)),
    );
    expect(metadataB?.some((field) => idsA.has(field.id))).toBe(false);
  });

  it('logs no field label', () => {
    const text = JSON.stringify(logged);
    expect(text).toContain('platform.list_custom_fields');
    for (const label of [SECRET_LABEL, 'Ghi chú cũ', 'Cân nặng'])
      expect(text).not.toContain(label);
  });
});

describe('unknown kinds (AC2, ADR-021 §8.4)', () => {
  it('skips a kind this release does not know', async () => {
    const id = await workspace();
    const known = await define(id, { label: 'Mã khách' });
    const future = await define(id, { label: 'Tương lai' });
    await applied(id, 'platform.archive_custom_field', {
      fieldId: future.fieldId,
    });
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
    expect(await list(id)).toEqual({
      ok: true,
      data: {
        fields: [
          expect.objectContaining({ id: known.fieldId, status: 'active' }),
        ],
      },
    });
  });
});
