// C06-S01: save and edit contacts through the command layer on real Postgres,
// using the production composition (registry, migrations, commands, events).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  defineCommand,
  type ApplyResult,
  type ChangeSet,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/command.js';
import type { DB as ContactsDB } from '../../packages/modules/contacts/src/database.js';
import {
  contactsCommandNames,
  contactsPermissions,
  ensureContactInput,
  ensureContactOutput,
  type EnsureContactInput,
  type EnsureContactOutput,
} from '../../packages/modules/contacts/src/contract.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import { assertModuleTypes } from '../../packages/platform/tenancy/module-types.js';
import {
  createWorkspaceAccess,
  resolvePermissions,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';
import { workspaceRoutes } from '../../apps/api/src/workspaces.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';

// Fixture personal data: must never reach logs, journal, audit or event payloads.
const LAN = {
  name: 'Nguyễn Thị Lân',
  phone: '0912 345 678',
  email: 'lan.nguyen@example.test',
  note: 'Khách quen ở Hội An',
};
const PII = [
  LAN.name,
  '0912345678',
  '912345678',
  LAN.email,
  LAN.note,
  'Trần Văn Bình',
  'binh@example.test',
  '0987654321',
];

// K01-S07 (ADR-026 §3.4): ensure_contact is internal and only runs nested.
// This fixture command is its legitimate caller and asks for permission check.
const callEnsureContact = defineCommand<
  EnsureContactInput,
  EnsureContactOutput,
  ContactsDB
>({
  name: 'contacts_test.ensure_contact',
  permission: contactsPermissions.view,
  input: ensureContactInput,
  output: ensureContactOutput,
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  inverse: { kind: 'none', reason: 'test fixture' },
  async handler(ctx, input) {
    return (await ctx.execute(
      { name: contactsCommandNames.ensure, input },
      { checkPermission: true },
    )) as EnsureContactOutput;
  },
});

const registry = createProductRegistry();
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
let fixtureBus: CommandBus<unknown>;
const logged: unknown[] = [];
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
    deployment: { registry, build: 'contacts-test', actor: 'test' },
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
      ...productCommands,
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents, ...productEvents],
  });
  fixtureBus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    commands: () => [...productCommands, callEnsureContact],
    events: productEvents,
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

/** The permission set the API middleware computes for this role right now. */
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

async function workspace(install = true, accountId = ownerAccount) {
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
  if (install)
    expect(
      await bus.applyDirect(
        batch(id, await actorFor(id, 'owner', accountId), [
          {
            name: 'platform.install_module',
            input: { moduleId: 'contacts', version: contactsManifest.version },
          },
        ]),
      ),
    ).toMatchObject({ status: 'applied' });
  return id;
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

async function create(workspaceId: string, input: unknown = LAN) {
  const result = await run(workspaceId, 'contacts.create_contact', input);
  expect(result).toMatchObject({ status: 'applied' });
  if (result.status !== 'applied') throw new Error('not applied');
  return {
    runId: result.runId,
    contactId: (result.outputs[0] as { contactId: string }).contactId,
  };
}

interface ContactRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  revision: number;
}
async function contacts(workspaceId: string) {
  return (
    await sql<ContactRow>`select id,name,phone,email,note,revision from contacts.contact where workspace_id=${workspaceId} order by created_at, id`.execute(
      admin,
    )
  ).rows;
}
async function contact(workspaceId: string, id: string) {
  return (await contacts(workspaceId)).find((row) => row.id === id);
}
/** Every write the command layer can leave behind for a workspace. */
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
    contacts: await contacts(workspaceId),
    snapshots: await count('contacts.contact_snapshot'),
    outbox: await count('platform.outbox_event'),
    audit: await count('platform.audit_change'),
  };
}

describe('manifest (AC8)', () => {
  it('declares personal fields, view/edit keys and agent drafts, and matches the database', async () => {
    // The registry accepted the manifest (validator C02) under its declared version.
    expect(registry.get('contacts', contactsManifest.version)?.id).toBe(
      'contacts',
    );
    const columns = contactsManifest.tables.contact.columns;
    for (const field of ['name', 'phone', 'email', 'note'] as const)
      expect(columns[field]).toMatchObject({ pii: true });
    for (const field of ['name', 'phone', 'email', 'note'] as const)
      expect(
        contactsManifest.tables.contact_snapshot.columns[field],
      ).toMatchObject({ pii: true });
    expect(contactsManifest.permissions).toEqual([
      expect.objectContaining({ key: 'contacts.view_contacts' }),
      expect.objectContaining({ key: 'contacts.edit_contacts' }),
    ]);
    // Both keys are granted by a kit (ADR-015), never owner_only/all_members.
    expect(contactsManifest.permissions.every((p) => !('grant' in p))).toBe(
      true,
    );
    expect(registry.tools('contacts')).toEqual([
      { use: 'contacts.create_contact', risk: 'write' },
      { use: 'contacts.update_contact', risk: 'write' },
      { use: 'contacts.search_contacts', risk: 'read' },
    ]);
    for (const command of contactsManifest.commands)
      expect(command.agent).toBe(
        command.visibility === 'public' ? 'propose' : 'forbidden',
      );
    expect(await inspectModuleContract(admin, contactsManifest)).toEqual([]);
    await assertModuleTypes(
      admin,
      'contacts',
      await readFile(
        new URL(
          '../../packages/modules/contacts/src/database.ts',
          import.meta.url,
        ),
        'utf8',
      ),
    );
  });
});

describe('C06-S05 shared contact collection', () => {
  async function read(
    workspaceId: string,
    input: unknown = {},
    actor?: UserActor,
  ) {
    return access.executeQueries(
      tenancy,
      workspaceId,
      actor ?? (await actorFor(workspaceId)),
      [{ name: 'contacts.search_contacts', input }],
    );
  }

  it('shares the exact collection contract between admin HTTP and agent reads (AC6)', async () => {
    const id = await workspace();
    const foreign = await workspace(true, otherAccount);
    const local = await create(id);
    const actor = await actorFor(id);
    const membership = createWorkspaceAccess(
      tenancy,
      async (workspaceId, who) =>
        resolvePermissions({
          role: who.role,
          ...(await access.permissionPolicy(tenancy, workspaceId, who)),
        }),
    );
    const routes = workspaceRoutes(
      {
        api: {
          getSession: () => Promise.resolve({ user: { id: ownerAccount } }),
        },
      } as unknown as Parameters<typeof workspaceRoutes>[0],
      {
        access: membership,
        bus,
        queries: (ws, who, requests) =>
          access.executeQueries(tenancy, ws, who, requests),
      },
    );
    const requests = [
      { name: 'contacts.search_contacts', input: { q: 'thi lan' } },
      { name: 'contacts.search_contacts', input: { ids: [local.contactId] } },
    ];
    const response = await routes.request(`/api/w/${id}/queries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ queries: requests }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(
      await access.executeQueries(
        tenancy,
        id,
        {
          ...actor,
          via: {
            kind: 'agent',
            agentRunId: crypto.randomUUID(),
            conversationId: crypto.randomUUID(),
          },
        },
        requests,
      ),
    );
    const denied = await routes.request(`/api/w/${foreign}/queries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ queries: requests }),
    });
    expect(denied.status).toBe(404);
    expect(registry.tools('contacts')).toContainEqual({
      use: 'contacts.search_contacts',
      risk: 'read',
    });
  });

  it('finds folded names and normalized phones, excluding notes and short phone fragments (AC1,2)', async () => {
    const id = await workspace();
    const local = await create(id);
    for (const q of [
      'lan',
      'LÂN',
      'thi lan',
      'lan nguyen',
      'Lân'.normalize('NFD'),
      '+84912345678',
      '0912 345 678',
      '5678',
    ]) {
      expect(await read(id, { q })).toMatchObject({
        results: [
          {
            ok: true,
            data: {
              items: [
                { id: local.contactId, name: LAN.name, phone: '0912345678' },
              ],
            },
          },
        ],
      });
    }
    for (const q of ['09', '678', 'Hội An', LAN.email]) {
      expect(await read(id, { q })).toEqual({
        results: [{ ok: true, data: { items: [], nextCursor: null } }],
      });
    }
    expect(await read(id, { q: '9' })).toMatchObject({
      results: [{ ok: false, code: 'query.invalid_input' }],
    });
    expect(
      JSON.stringify(await read(id, { ids: [local.contactId] })),
    ).not.toContain('search_text');
  });

  it('orders by latest edit and paginates without duplicates, including empty workspaces (AC3)', async () => {
    const id = await workspace();
    expect(await read(id)).toEqual({
      results: [{ ok: true, data: { items: [], nextCursor: null } }],
    });
    const first = await create(id, { name: 'First' });
    const second = await create(id, { name: 'Second' });
    await run(id, 'contacts.update_contact', {
      contactId: first.contactId,
      name: 'Edited first',
    });
    const page = await read(id, { limit: 1 });
    expect(page).toMatchObject({
      results: [
        {
          ok: true,
          data: {
            items: [{ id: first.contactId }],
          },
        },
      ],
    });
    const result = page.results[0];
    if (!result?.ok) throw new Error('page failed');
    const cursor = (result.data as { nextCursor: string }).nextCursor;
    expect(typeof cursor).toBe('string');
    expect(await read(id, { limit: 1, cursor })).toMatchObject({
      results: [
        {
          ok: true,
          data: { items: [{ id: second.contactId }], nextCursor: null },
        },
      ],
    });
  });

  it('isolates search/detail and rejects missing permission and disabled modules (AC5)', async () => {
    const a = await workspace();
    const b = await workspace();
    const foreign = await create(b);
    for (const input of [{}, { q: 'lan' }, { ids: [foreign.contactId] }])
      expect(await read(a, input)).toEqual({
        results: [{ ok: true, data: { items: [], nextCursor: null } }],
      });
    const owner = await actorFor(a);
    expect(
      await read(a, {}, { ...owner, permissions: new Set() }),
    ).toMatchObject({ results: [{ ok: false, code: 'workspace.forbidden' }] });
    await run(a, 'platform.uninstall_module', { moduleId: 'contacts' });
    expect(await read(a, {}, owner)).toMatchObject({
      results: [{ ok: false, code: 'query.unavailable' }],
    });
  });
});

describe('C05-S16 Vietnamese name sort', () => {
  type Page = {
    items: { id: string; name: string }[];
    nextCursor: string | null;
  };
  async function page(workspaceId: string, input: unknown): Promise<Page> {
    const result = (
      await access.executeQueries(
        tenancy,
        workspaceId,
        await actorFor(workspaceId),
        [{ name: 'contacts.search_contacts', input }],
      )
    ).results[0];
    if (!result?.ok) throw new Error(`query failed: ${JSON.stringify(result)}`);
    return result.data as Page;
  }
  async function createMany(workspaceId: string, names: readonly string[]) {
    expect(
      await bus.applyDirect(
        batch(
          workspaceId,
          await actorFor(workspaceId),
          names.map((name) => ({
            name: 'contacts.create_contact',
            input: { name },
          })),
        ),
      ),
    ).toMatchObject({ status: 'applied' });
  }

  it('declares name and last update sorts backed by vi-x-icu indexes (AC4)', async () => {
    const query = contactsManifest.queries.find(
      (candidate) => candidate.name === 'contacts.search_contacts',
    );
    expect(query?.collection?.sorts).toEqual(['name', 'updated_at']);
    const indexes = await sql<{ definition: string }>`
      select pg_get_indexdef(i.indexrelid) as definition from pg_index i
      join pg_class t on t.oid=i.indrelid join pg_namespace n on n.oid=t.relnamespace
      where n.nspname='contacts' and t.relname='contact'`.execute(admin);
    expect(indexes.rows.map((row) => row.definition)).toContainEqual(
      expect.stringContaining('(workspace_id, name COLLATE "vi-x-icu", id)'),
    );
    expect(await inspectModuleContract(admin, contactsManifest)).toEqual([]);
  });

  it('orders accented names in Vietnamese alphabet order both ways (AC1,2)', async () => {
    const id = await workspace();
    const names = ['Đặng', 'Ấn', 'Duy', 'Anh', 'Dũng', 'Ánh'];
    await createMany(id, names);
    const asc = await page(id, { sort: { field: 'name', dir: 'asc' } });
    expect(asc.items.map((row) => row.name)).toEqual([
      'Anh',
      'Ánh',
      'Ấn',
      'Dũng',
      'Duy',
      'Đặng',
    ]);
    const desc = await page(id, { sort: { field: 'name', dir: 'desc' } });
    expect(desc.items.map((row) => row.name)).toEqual(
      asc.items.map((row) => row.name).reverse(),
    );
  });

  it('pages over accented boundaries without duplicates or gaps (AC3)', async () => {
    const id = await workspace();
    const stems = ['An', 'Ân', 'Ấn', 'Anh', 'Ánh', 'Dũng', 'Duy', 'Đặng'];
    // Equal names straddle page edges, so the id tie-break is exercised too.
    const names = Array.from(
      { length: 61 },
      (_, index) =>
        `${stems[index % stems.length] ?? 'An'} ${String(index % 3)}`,
    );
    await createMany(id, names);
    for (const dir of ['asc', 'desc'] as const) {
      const seen: Page['items'] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const next = await page(id, {
          sort: { field: 'name', dir },
          ...(cursor ? { cursor } : {}),
        });
        seen.push(...next.items);
        cursor = next.nextCursor;
        pages++;
      } while (cursor);
      expect(pages).toBe(3);
      expect(new Set(seen.map((row) => row.id)).size).toBe(61);
      const collator = new Intl.Collator('vi');
      const ordered = seen.map((row) => row.name);
      const expected = [...names].sort((a, b) =>
        dir === 'asc' ? collator.compare(a, b) : collator.compare(b, a),
      );
      expect(ordered).toEqual(expected);
    }
  });

  it('rejects sorts outside the declared list without returning rows (AC6)', async () => {
    const id = await workspace();
    await create(id);
    for (const sort of [
      { field: 'phone', dir: 'asc' },
      { field: 'note', dir: 'asc' },
      { field: 'search_text', dir: 'desc' },
      { field: 'name collate "C"', dir: 'asc' },
      { field: 'name', dir: 'sideways' },
    ])
      expect(
        await access.executeQueries(tenancy, id, await actorFor(id), [
          { name: 'contacts.search_contacts', input: { sort } },
        ]),
      ).toEqual({
        results: [
          {
            ok: false,
            code: 'query.invalid_input',
            paths: [expect.stringMatching(/^sort\./)],
          },
        ],
      });
  });

  it('keeps sorted pages inside the workspace (AC3)', async () => {
    const a = await workspace();
    const b = await workspace();
    await createMany(a, ['Ánh']);
    await createMany(b, ['Anh', 'Ấn']);
    const sorted = await page(a, { sort: { field: 'name', dir: 'asc' } });
    expect(sorted.items.map((row) => row.name)).toEqual(['Ánh']);
    expect(sorted.nextCursor).toBeNull();
  });
});

describe('create and edit', () => {
  it('saves a normalized contact with journal and an identifier-only event in the same transaction (AC1)', async () => {
    const id = await workspace();
    const { runId, contactId } = await create(id);
    expect(await contact(id, contactId)).toEqual({
      id: contactId,
      name: LAN.name,
      phone: '0912345678',
      email: LAN.email,
      note: LAN.note,
      revision: 1,
    });
    const journal = await sql<{
      status: string;
      name: string;
      input: unknown;
      output: unknown;
    }>`select r.status, i.name, i.input, i.output from platform.command_run r join platform.command_run_item i on i.workspace_id=r.workspace_id and i.command_run_id=r.id where r.workspace_id=${id} and r.id=${runId}`.execute(
      admin,
    );
    expect(journal.rows).toEqual([
      {
        status: 'applied',
        name: 'contacts.create_contact',
        input: {},
        output: { contactId },
      },
    ]);
    const audit = await sql<{
      table_name: string;
      op: string;
      after: unknown;
    }>`select table_name, op, after from platform.audit_change where workspace_id=${id} and command_run_id=${runId}`.execute(
      admin,
    );
    expect(audit.rows).toEqual([
      { table_name: 'contacts.contact', op: 'insert', after: { revision: 1 } },
    ]);
    const events = await sql<{
      type: string;
      version: number;
      aggregate_type: string;
      aggregate_id: string;
      payload: unknown;
      same_transaction: boolean;
    }>`select o.type, o.version, o.aggregate_type, o.aggregate_id, o.payload,
         o.xmin::text = (r.transaction_id::text::numeric % 4294967296)::text as same_transaction
       from platform.outbox_event o join platform.command_run r on r.workspace_id=o.workspace_id and r.id=o.command_run_id
       where o.workspace_id=${id} and o.command_run_id=${runId}`.execute(admin);
    expect(events.rows).toEqual([
      {
        type: 'contacts.contact_created',
        version: 1,
        aggregate_type: 'contact',
        aggregate_id: contactId,
        payload: { contactId },
        same_transaction: true,
      },
    ]);
  });

  it('understands every accepted phone spelling as the same number on create and update (AC2)', async () => {
    for (const spelling of ['+84 912 345 678', '84912345678', '0912.345.678']) {
      const id = await workspace();
      const first = await create(id, { name: LAN.name, phone: spelling });
      expect((await contact(id, first.contactId))?.phone).toBe('0912345678');
      const second = await create(id, { name: 'Trần Văn Bình' });
      expect(
        await run(id, 'contacts.update_contact', {
          contactId: second.contactId,
          phone: spelling,
        }),
      ).toEqual({
        status: 'rejected',
        code: 'contacts.phone_taken',
        details: {
          // ADR-019 §4: the legacy paths stay; field/reference are added.
          paths: ['phone', `contacts.contact/${first.contactId}`],
          field: 'phone',
          reference: { entity: 'contacts.contact', id: first.contactId },
        },
      });
      // Re-spelling the contact's own number is not a conflict.
      expect(
        await run(id, 'contacts.update_contact', {
          contactId: first.contactId,
          phone: '0912 345 678',
        }),
      ).toMatchObject({ status: 'applied' });
      expect((await contact(id, first.contactId))?.phone).toBe('0912345678');
    }
  });

  it('rejects a duplicate phone inside a workspace but not across workspaces (AC3)', async () => {
    const a = await workspace();
    const b = await workspace();
    const holder = await create(a);
    const other = await create(a, {
      name: 'Trần Văn Bình',
      phone: '0987654321',
    });
    const before = await footprint(a);
    expect(
      await run(a, 'contacts.create_contact', {
        name: 'Trần Văn Bình',
        phone: '0912345678',
      }),
    ).toEqual({
      status: 'rejected',
      code: 'contacts.phone_taken',
      details: {
        // ADR-019 §4: the legacy paths stay; field/reference are added.
        paths: ['phone', `contacts.contact/${holder.contactId}`],
        field: 'phone',
        reference: { entity: 'contacts.contact', id: holder.contactId },
      },
    });
    expect(
      await run(a, 'contacts.update_contact', {
        contactId: other.contactId,
        phone: '+84912345678',
      }),
    ).toEqual({
      status: 'rejected',
      code: 'contacts.phone_taken',
      details: {
        // ADR-019 §4: the legacy paths stay; field/reference are added.
        paths: ['phone', `contacts.contact/${holder.contactId}`],
        field: 'phone',
        reference: { entity: 'contacts.contact', id: holder.contactId },
      },
    });
    expect(await footprint(a)).toEqual(before);

    // B only knows its own data: same number succeeds and reveals nothing about A.
    const result = await run(b, 'contacts.create_contact', {
      name: 'Trần Văn Bình',
      phone: '0912 345 678',
    });
    if (result.status !== 'applied') throw new Error('not applied');
    expect(Object.keys(result).sort()).toEqual(['outputs', 'runId', 'status']);
    expect(result.outputs).toHaveLength(1);
    expect(Object.keys(result.outputs[0] as object)).toEqual(['contactId']);
    expect(JSON.stringify(result)).not.toContain(holder.contactId);
    expect((await contacts(b)).map((row) => row.phone)).toEqual(['0912345678']);
  });

  it('serializes concurrent writers of the same number into one success and one rejection', async () => {
    const id = await workspace();
    const results = await Promise.all(
      ['Trần Văn Bình', LAN.name].map((name) =>
        run(id, 'contacts.create_contact', { name, phone: '0987654321' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([
      'applied',
      'rejected',
    ]);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      code: 'contacts.phone_taken',
    });
    expect(await contacts(id)).toHaveLength(1);
  });

  it('rejects invalid fields one by one without writing, and keeps optional fields optional (AC4)', async () => {
    const id = await workspace();
    const existing = await create(id);
    const before = await footprint(id);
    // Each input also carries the module copy key of its failed check
    // (ADR-019 §4, C05-S09 AC4) so admin and agent say the same sentence.
    const invalid = async (
      name: string,
      input: unknown,
      fieldCodes: Record<string, string>,
    ) => {
      expect(await run(id, name, input)).toEqual({
        status: 'rejected',
        code: 'command.invalid_input',
        details: { paths: Object.keys(fieldCodes), fieldCodes },
      });
    };
    const required = 'contacts.name_required';
    const tooLong = 'contacts.name_too_long';
    const phone = 'contacts.invalid_phone';
    const email = 'contacts.invalid_email';
    const note = 'contacts.note_too_long';
    await invalid('contacts.create_contact', { name: '' }, { name: required });
    await invalid(
      'contacts.create_contact',
      { name: '   ' },
      { name: required },
    );
    await invalid(
      'contacts.create_contact',
      { name: 'a'.repeat(201) },
      { name: tooLong },
    );
    for (const value of ['0312 345 6789', '091234567', '+1 415 555 0100'])
      await invalid(
        'contacts.create_contact',
        { name: 'Bình', phone: value },
        { phone },
      );
    await invalid(
      'contacts.create_contact',
      { name: 'Bình', email: 'binh@' },
      { email },
    );
    await invalid(
      'contacts.create_contact',
      { name: 'Bình', note: 'x'.repeat(5001) },
      { note },
    );
    await invalid(
      'contacts.create_contact',
      {
        name: ' ',
        phone: '123',
        email: 'not-an-email',
        note: 'x'.repeat(5001),
      },
      { name: required, phone, email, note },
    );
    await invalid(
      'contacts.update_contact',
      { contactId: existing.contactId, name: '', phone: '0999', email: 'x' },
      { name: required, phone, email },
    );
    await invalid(
      'contacts.update_contact',
      { contactId: existing.contactId, note: 'x'.repeat(5001) },
      { note },
    );
    expect(await footprint(id)).toEqual(before);

    // Valid boundaries; several contacts may leave the phone empty.
    await create(id, { name: 'ễ'.repeat(200), note: 'x'.repeat(5000) });
    await create(id, { name: 'Trần Văn Bình' });
    await create(id, { name: 'Bình 2', phone: '', email: ' ', note: null });
    await create(id, { name: 'Cố định', phone: '024 3825 1234' });
    expect(
      (await contacts(id)).filter((row) => row.phone === null),
    ).toHaveLength(3);
    expect((await contacts(id)).map((row) => row.phone)).toContain(
      '02438251234',
    );
  });

  it('applies an approved draft exactly and asks for re-approval when the contact changed (AC5)', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const empty = await footprint(id);
    const draft = (await bus.dryRun(
      batch(id, owner, [{ name: 'contacts.create_contact', input: LAN }]),
    )) as ChangeSet;
    expect(draft.status).toBe('draft');
    expect(draft.preview.results).toMatchObject([
      { name: 'contacts.create_contact', ok: true },
    ]);
    const previewed = (
      draft.preview.results[0] as { output: { contactId: string } }
    ).output.contactId;
    expect(await footprint(id)).toEqual(empty);
    expect(await bus.applyChangeSet(id, owner, draft.id)).toMatchObject({
      status: 'applied',
    });
    expect(await contacts(id)).toEqual([
      expect.objectContaining({
        id: previewed,
        phone: '0912345678',
        revision: 1,
      }),
    ]);

    const edit = (await bus.dryRun(
      batch(id, owner, [
        {
          name: 'contacts.update_contact',
          input: { contactId: previewed, note: 'Đã chuyển sang Đà Nẵng' },
        },
      ]),
    )) as ChangeSet;
    expect(edit.status).toBe('draft');
    expect((await contact(id, previewed))?.note).toBe(LAN.note);
    // Someone edits the contact after the preview was shown.
    expect(
      await run(id, 'contacts.update_contact', {
        contactId: previewed,
        email: 'binh@example.test',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(await bus.applyChangeSet(id, owner, edit.id)).toMatchObject({
      status: 'needs_reapproval',
    });
    expect(await contact(id, previewed)).toMatchObject({
      note: LAN.note,
      email: 'binh@example.test',
      revision: 2,
    });
  });

  it('undoes an edit to the old values, links both runs, and refuses after a later edit (AC6)', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const { contactId } = await create(id);
    const original = await contact(id, contactId);
    const edited = await run(id, 'contacts.update_contact', {
      contactId,
      name: 'Trần Văn Bình',
      phone: '0987 654 321',
      email: null,
      note: '',
    });
    if (edited.status !== 'applied') throw new Error('edit failed');
    expect(await contact(id, contactId)).toMatchObject({
      name: 'Trần Văn Bình',
      phone: '0987654321',
      email: null,
      note: null,
      revision: 2,
    });
    const undo = (await bus.undo(id, owner, edited.runId)) as ChangeSet;
    expect(undo.status).toBe('draft');
    const undone = await bus.applyChangeSet(id, owner, undo.id);
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await contact(id, contactId)).toEqual({
      ...original,
      revision: 3,
    });
    const links = await sql<{
      id: string;
      undo_of_run_id: string | null;
      undone_by_run_id: string | null;
    }>`select id, undo_of_run_id, undone_by_run_id from platform.command_run where workspace_id=${id} and id in (${edited.runId}, ${undone.runId})`.execute(
      admin,
    );
    expect(links.rows).toEqual(
      expect.arrayContaining([
        {
          id: edited.runId,
          undo_of_run_id: null,
          undone_by_run_id: undone.runId,
        },
        {
          id: undone.runId,
          undo_of_run_id: edited.runId,
          undone_by_run_id: null,
        },
      ]),
    );
    const events = await sql<{
      type: string;
      payload: unknown;
    }>`select type, payload from platform.outbox_event where workspace_id=${id} and command_run_id=${undone.runId}`.execute(
      admin,
    );
    expect(events.rows).toEqual([
      { type: 'contacts.contact_updated', payload: { contactId } },
    ]);

    // Undo of the undo re-applies the edit.
    const redo = (await bus.undo(id, owner, undone.runId)) as ChangeSet;
    expect(await bus.applyChangeSet(id, owner, redo.id)).toMatchObject({
      status: 'applied',
    });
    expect(await contact(id, contactId)).toMatchObject({
      name: 'Trần Văn Bình',
      phone: '0987654321',
      revision: 4,
    });

    // An edit followed by another edit cannot be undone.
    const first = await run(id, 'contacts.update_contact', {
      contactId,
      note: 'Lần 1',
    });
    await run(id, 'contacts.update_contact', { contactId, note: 'Lần 2' });
    if (first.status !== 'applied') throw new Error('edit failed');
    const before = await footprint(id);
    expect(await bus.undo(id, owner, first.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
    });
    expect(await footprint(id)).toEqual(before);
  });

  it('undoes a creation until the contact is edited, and can bring it back (AC6)', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const created = await create(id);
    const undo = (await bus.undo(id, owner, created.runId)) as ChangeSet;
    expect(undo.status).toBe('draft');
    const undone = await bus.applyChangeSet(id, owner, undo.id);
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await contacts(id)).toEqual([]);
    expect(
      (
        await sql<{
          type: string;
        }>`select type from platform.outbox_event where workspace_id=${id} and command_run_id=${undone.runId}`.execute(
          admin,
        )
      ).rows,
    ).toEqual([{ type: 'contacts.contact_removed' }]);
    // The number is free again; undoing the undo would now collide.
    const reuse = await create(id, {
      name: 'Trần Văn Bình',
      phone: '0912345678',
    });
    expect(await bus.undo(id, owner, undone.runId)).toMatchObject({
      status: 'rejected',
      code: 'contacts.phone_taken',
    });
    const undoReuse = (await bus.undo(id, owner, reuse.runId)) as ChangeSet;
    await bus.applyChangeSet(id, owner, undoReuse.id);
    const redo = (await bus.undo(id, owner, undone.runId)) as ChangeSet;
    expect(await bus.applyChangeSet(id, owner, redo.id)).toMatchObject({
      status: 'applied',
    });
    expect(await contact(id, created.contactId)).toMatchObject({
      name: LAN.name,
      phone: '0912345678',
    });

    const edited = await create(id, { name: 'Trần Văn Bình' });
    await run(id, 'contacts.update_contact', {
      contactId: edited.contactId,
      note: 'Đã gọi',
    });
    expect(await bus.undo(id, owner, edited.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
    });
    expect(await contact(id, edited.contactId)).toBeDefined();
  });
});

describe('K01-S07 ensure_contact (ADR-026 §3.4, §13.7)', () => {
  async function ensure(
    workspaceId: string,
    input: { name: string; phone: string },
    actor?: UserActor,
  ): Promise<ApplyResult> {
    return fixtureBus.applyDirect(
      batch(workspaceId, actor ?? (await actorFor(workspaceId)), [
        { name: 'contacts_test.ensure_contact', input },
      ]),
    );
  }
  function outputOf(result: ApplyResult): EnsureContactOutput {
    expect(result).toMatchObject({ status: 'applied' });
    if (result.status !== 'applied') throw new Error('not applied');
    return result.outputs[0] as EnsureContactOutput;
  }

  it('creates a new contact through the internal caller command and emits one event', async () => {
    const id = await workspace();
    const result = await ensure(id, {
      name: '  Nguyễn Thị Lân ',
      phone: '+84 912 345 678',
    });
    const output = outputOf(result);
    expect(output.created).toBe(true);
    expect(typeof output.contactId).toBe('string');
    expect(await contacts(id)).toEqual([
      {
        id: output.contactId,
        name: 'Nguyễn Thị Lân',
        phone: '0912345678',
        email: null,
        note: null,
        revision: 1,
      },
    ]);
    const stored = await sql<{
      custom: Record<string, unknown>;
    }>`select custom from contacts.contact where workspace_id=${id} and id=${output.contactId}`.execute(
      admin,
    );
    expect(stored.rows).toEqual([{ custom: {} }]);
    if (result.status !== 'applied') throw new Error('not applied');
    const events = await sql<{
      type: string;
      payload: unknown;
    }>`select type, payload from platform.outbox_event where workspace_id=${id} and command_run_id=${result.runId}`.execute(
      admin,
    );
    expect(events.rows).toEqual([
      {
        type: 'contacts.contact_created',
        payload: { contactId: output.contactId },
      },
    ]);
    const item = await sql<{
      output: unknown;
    }>`select output from platform.command_run_item where workspace_id=${id} and command_run_id=${result.runId} and name=${contactsCommandNames.ensure}`.execute(
      admin,
    );
    expect(item.rows).toEqual([{ output: output }]);
  });

  it('returns the existing contact for the same normalized phone without writing or emitting', async () => {
    const id = await workspace();
    const existing = await create(id, {
      name: 'Nguyễn Thị Lân',
      phone: '0912 345 678',
    });
    const before = await footprint(id);
    const result = await ensure(id, {
      name: 'Tên Khác',
      phone: '+84 912 345 678',
    });
    expect(outputOf(result)).toEqual({
      contactId: existing.contactId,
      created: false,
    });
    expect(await footprint(id)).toEqual(before);
  });

  it('does not see a contact with the same phone in another workspace', async () => {
    const a = await workspace();
    const b = await workspace(true, otherAccount);
    const first = outputOf(
      await ensure(a, { name: 'Nguyễn Thị Lân', phone: '0912345678' }),
    );
    const second = outputOf(
      await ensure(
        b,
        { name: 'Nguyễn Thị Lân', phone: '0912345678' },
        await actorFor(b, 'owner', otherAccount),
      ),
    );
    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(second.contactId).not.toBe(first.contactId);
    expect(await contacts(a)).toHaveLength(1);
    expect(await contacts(b)).toHaveLength(1);
    expect(await contacts(b)).toEqual([
      expect.objectContaining({ id: second.contactId, phone: '0912345678' }),
    ]);
  });

  it('rejects a direct top-level call and the nested permission check when the actor cannot edit', async () => {
    const id = await workspace();
    const direct = await run(id, contactsCommandNames.ensure, {
      name: 'Nguyễn Thị Lân',
      phone: '0912345678',
    });
    expect(direct).toMatchObject({ status: 'rejected' });
    if (direct.status === 'rejected')
      expect([
        'command.not_available',
        'command.caller_at_top_level',
      ]).toContain(direct.code);
    const owner = await actorFor(id);
    const readOnly: UserActor = {
      ...owner,
      permissions: new Set([contactsPermissions.view]),
    };
    expect(
      await ensure(
        id,
        { name: 'Nguyễn Thị Lân', phone: '0912345678' },
        readOnly,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await contacts(id)).toEqual([]);
  });

  it('returns name and phone from resolve_contacts', async () => {
    const id = await workspace();
    const created = outputOf(
      await ensure(id, { name: 'Nguyễn Thị Lân', phone: '0912 345 678' }),
    );
    const resolved = await access.executeQueries(
      tenancy,
      id,
      await actorFor(id),
      [
        {
          name: 'contacts.resolve_contacts',
          input: { ids: [created.contactId] },
        },
      ],
    );
    expect(resolved).toEqual({
      results: [
        {
          ok: true,
          data: {
            items: [
              {
                id: created.contactId,
                name: 'Nguyễn Thị Lân',
                phone: '0912345678',
              },
            ],
          },
        },
      ],
    });
  });
});

describe('access (AC7)', () => {
  it('rejects staff without the edit key, outsiders, other workspaces and inactive modules without changing data', async () => {
    const a = await workspace();
    const b = await workspace(true, otherAccount);
    const { contactId } = await create(a);
    const before = await footprint(a);
    const staff = await actorFor(a, 'staff');
    expect(staff.permissions.has('contacts.edit_contacts')).toBe(false);
    expect(await run(a, 'contacts.create_contact', LAN, staff)).toMatchObject({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
    expect(
      await run(a, 'contacts.update_contact', { contactId, note: 'x' }, staff),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    // A preview is refused as well: the draft only records the rejection.
    expect(
      await bus.dryRun(
        batch(a, staff, [{ name: 'contacts.create_contact', input: LAN }]),
      ),
    ).toMatchObject({
      preview: {
        results: [{ ok: false, code: 'workspace.forbidden' }],
        changes: [],
        events: [],
      },
    });

    // Over HTTP the actor is resolved from membership of the addressed workspace
    // (ADR-015 §3), exactly as the API middleware does: B's owner is not in A.
    const membership = createWorkspaceAccess(
      tenancy,
      async (workspaceId, actor) =>
        resolvePermissions({
          role: actor.role,
          ...(await access.permissionPolicy(tenancy, workspaceId, actor)),
        }),
    );
    const routes = workspaceCommandRoutes({
      bus,
      resolveActor: async (_request, workspaceId) => {
        const member = await membership.membership(otherAccount, workspaceId);
        return member?.status === 'active' ? member.actor : null;
      },
    });
    const post = (workspaceId: string, path: string, commands: unknown[]) =>
      routes.request(`/api/w/${workspaceId}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ commands, idempotencyKey: crypto.randomUUID() }),
      });
    for (const path of ['commands', 'commands/dry-run'])
      for (const command of [
        { name: 'contacts.create_contact', input: LAN },
        { name: 'contacts.update_contact', input: { contactId, note: 'x' } },
      ]) {
        const response = await post(a, path, [command]);
        expect(response.status).toBe(404);
      }
    // The same route works for B's owner in B, so the 404 is about membership.
    const own = await post(b, 'commands', [
      { name: 'contacts.create_contact', input: { name: 'Trần Văn Bình' } },
    ]);
    expect(own.status).toBe(200);
    expect(await footprint(a)).toEqual(before);

    // RLS: B's runtime transaction cannot see A's contacts or snapshots.
    const ownerB = await actorFor(b, 'owner', otherAccount);
    await run(a, 'contacts.update_contact', { contactId, note: 'Đã gọi' });
    const visible = await tenancy.withWorkspace(b, ownerB, async (tx) => ({
      contacts: (
        await sql<{ id: string }>`select id from contacts.contact`.execute(tx)
      ).rows.map((row) => row.id),
      snapshots: (
        await sql<{
          contact_id: string;
        }>`select contact_id from contacts.contact_snapshot`.execute(tx)
      ).rows.map((row) => row.contact_id),
    }));
    expect(visible.contacts).toHaveLength(1);
    expect(visible.contacts).not.toContain(contactId);
    expect(visible.snapshots).not.toContain(contactId);
    const afterEdit = await footprint(a);
    // A guessed ID from another workspace is simply not found.
    expect(
      await run(b, 'contacts.update_contact', { contactId, note: 'x' }, ownerB),
    ).toMatchObject({ status: 'rejected', code: 'contacts.contact_not_found' });
    // Undo-only operations cannot be called directly.
    expect(
      await run(a, 'contacts.revert_contact_creation', { contactId }),
    ).toMatchObject({ status: 'rejected', code: 'command.not_available' });
    expect(await footprint(a)).toEqual(afterEdit);

    // Not installed: the owner has no contacts key at all, and even an actor
    // carrying the key (e.g. a stale permission set) is stopped by the gate.
    const missing = await workspace(false);
    const missingOwner = await actorFor(missing);
    expect(missingOwner.permissions.has('contacts.edit_contacts')).toBe(false);
    expect(
      await run(missing, 'contacts.create_contact', LAN, missingOwner),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(
      await run(missing, 'contacts.create_contact', LAN, {
        ...missingOwner,
        permissions: new Set([
          ...missingOwner.permissions,
          'contacts.edit_contacts',
        ]),
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.module_unavailable',
    });
    expect(await contacts(missing)).toEqual([]);

    const owner = await actorFor(a);
    expect(
      await bus.applyDirect(
        batch(a, owner, [
          {
            name: 'platform.uninstall_module',
            input: { moduleId: 'contacts' },
          },
        ]),
      ),
    ).toMatchObject({ status: 'applied' });
    for (const [name, input] of [
      ['contacts.create_contact', LAN],
      ['contacts.update_contact', { contactId, note: 'x' }],
    ] as const)
      expect(await run(a, name, input, owner)).toMatchObject({
        status: 'rejected',
        code: 'platform.module_unavailable',
      });
    expect((await footprint(a)).contacts).toEqual(afterEdit.contacts);
  });

  it('lets an agent draft but never apply contact changes', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const viaAgent: UserActor = {
      ...owner,
      via: {
        kind: 'agent',
        agentRunId: crypto.randomUUID(),
        conversationId: crypto.randomUUID(),
      },
    };
    const draft = await bus.forAgent().dryRun(
      batch(id, viaAgent, [{ name: 'contacts.create_contact', input: LAN }], {
        kind: 'agent',
      }),
    );
    expect(draft).toMatchObject({ status: 'draft' });
    expect(
      await bus.applyDirect(
        batch(id, viaAgent, [{ name: 'contacts.create_contact', input: LAN }]),
      ),
    ).toMatchObject({ status: 'rejected', code: 'command.agent_cannot_apply' });
    expect(await contacts(id)).toEqual([]);
  });
});

describe('personal data (AC8)', () => {
  it('keeps fixture personal data out of logs, journal, audit, outbox and change-set previews', async () => {
    const leaks = (value: unknown) => {
      const text = JSON.stringify(value);
      return PII.filter((secret) => text.includes(secret));
    };
    expect(leaks(logged)).toEqual([]);
    const stored = await sql<{
      source: string;
      value: unknown;
    }>`select 'item' as source, jsonb_build_array(input, output) as value from platform.command_run_item
       union all select 'audit', jsonb_build_array(before, after) from platform.audit_change
       union all select 'outbox', payload from platform.outbox_event
       union all select 'preview', preview from platform.changeset`.execute(
      admin,
    );
    expect(stored.rows.length).toBeGreaterThan(0);
    expect(stored.rows.filter((row) => leaks(row.value).length > 0)).toEqual(
      [],
    );
  });
});
