// C05-S09: what the generated form sends, through the production command layer
// on real Postgres (ADR-019 §3, §4). Uses Liên hệ/Công việc only as carriers of
// the shared contract; no admin views are declared for them here.
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CommandBus,
  rejectionFieldDetails,
  schemaFieldCodes,
} from '../../packages/platform/command/index.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import type { UserActor } from '../../packages/sdk/src/command.js';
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
import {
  resolvePermissions,
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';

const PII = ['Nguyễn Thị Lân', '0912345678', 'lan.form@example.test'];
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
const actors = new Map<string, UserActor>();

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
    deployment: { registry, build: 'admin-form-test', actor: 'test' },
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
    aggregates: workspaceAggregates,
    moduleAccess: access.commandGate,
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...productCommands,
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents, ...productEvents],
  });
  for (const [id, email] of [
    [ownerAccount, 'owner.form@example.test'],
    [otherAccount, 'other.form@example.test'],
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

async function workspace(accountId = ownerAccount) {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email: 'owner.form@example.test' },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Shop form' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: await actorFor(id, 'owner', accountId),
      source: { kind: 'admin' },
      commands: [
        {
          name: 'platform.install_module',
          input: { moduleId: 'tasks', version: tasksManifest.version },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  actors.set(id, await actorFor(id, 'owner', accountId));
  return id;
}

/** The HTTP route the admin form posts to; the actor is the addressed member. */
function routes(actor: (workspaceId: string) => UserActor | null) {
  return workspaceCommandRoutes({
    // The container starts in beforeAll; resolve the bus per request.
    bus: {
      applyDirect: (input) => bus.applyDirect(input),
      undo: (...args) => bus.undo(...args),
    },
    resolveActor: (_request, workspaceId) =>
      Promise.resolve(actor(workspaceId)),
  });
}
const owner = routes((workspaceId) => actors.get(workspaceId) ?? null);
async function post(
  workspaceId: string,
  name: string,
  input: unknown,
  idempotencyKey: string = crypto.randomUUID(),
  route = owner,
) {
  const response = await route.request(`/api/w/${workspaceId}/commands`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ commands: [{ name, input }], idempotencyKey }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown> & {
      runId?: string;
      outputs?: { contactId?: string; taskId?: string }[];
      details?: Record<string, unknown>;
    },
  };
}
async function row(workspaceId: string, id: string) {
  return (
    await sql<{
      name: string;
      phone: string | null;
      email: string | null;
      note: string | null;
      revision: number;
    }>`select name, phone, email, note, revision from contacts.contact where workspace_id=${workspaceId} and id=${id}`.execute(
      admin,
    )
  ).rows[0];
}
async function count(workspaceId: string, table: string) {
  return Number(
    (
      await sql<{
        n: string;
      }>`select count(*) as n from ${sql.table(table)} where workspace_id=${workspaceId}`.execute(
        admin,
      )
    ).rows[0]?.n,
  );
}

describe('form saves through the command layer (AC2, AC3, AC6, AC9)', () => {
  it('creates with source admin and a journal, edits only the sent field, and replays one key once', async () => {
    const ws = await workspace();
    const key = crypto.randomUUID();
    const created = await post(
      ws,
      'contacts.create_contact',
      { name: PII[0], phone: PII[1] },
      key,
    );
    expect(created.status).toBe(200);
    const contactId = created.body.outputs?.[0]?.contactId ?? '';
    // A retry after an unknown outcome reuses the key: same run, one row (C03).
    const retried = await post(
      ws,
      'contacts.create_contact',
      { name: PII[0], phone: PII[1] },
      key,
    );
    expect(retried.body).toMatchObject({
      status: 'applied',
      runId: created.body.runId,
    });
    expect(await count(ws, 'contacts.contact')).toBe(1);
    const journal = await sql<{
      source: { kind: string };
      status: string;
    }>`select source, status from platform.command_run where workspace_id=${ws} and id=${created.body.runId ?? ''}`.execute(
      admin,
    );
    expect(journal.rows).toEqual([
      { source: { kind: 'admin' }, status: 'applied' },
    ]);

    // The edit form sends idInput plus only the changed input.
    const before = await row(ws, contactId);
    const edited = await post(ws, 'contacts.update_contact', {
      contactId,
      email: PII[2],
    });
    expect(edited.status).toBe(200);
    expect(await row(ws, contactId)).toEqual({
      ...before,
      email: PII[2],
      revision: (before?.revision ?? 0) + 1,
    });
    // Clearing a nullable value sends null.
    await post(ws, 'contacts.update_contact', { contactId, email: null });
    expect((await row(ws, contactId))?.email).toBeNull();
    // Nothing changed means nothing to save; the form never sends this.
    expect(
      (await post(ws, 'contacts.update_contact', { contactId })).body,
    ).toMatchObject({ status: 'rejected', code: 'command.invalid_input' });
  });
});

describe('field errors and references (AC4, AC5)', () => {
  it('maps schema errors to input paths without writing anything', async () => {
    const ws = await workspace();
    const result = await post(ws, 'contacts.create_contact', {
      name: ' ',
      email: 'not-an-email',
    });
    expect(result.body).toEqual({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['name', 'email'],
        fieldCodes: {
          name: 'contacts.name_required',
          email: 'contacts.invalid_email',
        },
      },
    });
    expect(await count(ws, 'contacts.contact')).toBe(0);
  });

  it('names the copy key of each too-long or malformed input, for create and edit (AC4)', async () => {
    const ws = await workspace();
    const cases: [Record<string, unknown>, Record<string, string>][] = [
      [{ name: 'a'.repeat(201) }, { name: 'contacts.name_too_long' }],
      [{ name: 'Lan', phone: 'abc' }, { phone: 'contacts.invalid_phone' }],
      [
        { name: 'Lan', note: 'x'.repeat(5001) },
        { note: 'contacts.note_too_long' },
      ],
      [
        { name: 'a'.repeat(201), phone: 'abc', note: 'x'.repeat(5001) },
        {
          name: 'contacts.name_too_long',
          phone: 'contacts.invalid_phone',
          note: 'contacts.note_too_long',
        },
      ],
    ];
    for (const [input, fieldCodes] of cases) {
      const result = await post(ws, 'contacts.create_contact', input);
      expect(result.status).toBe(400);
      expect(result.body).toEqual({
        status: 'rejected',
        code: 'command.invalid_input',
        details: { paths: Object.keys(fieldCodes), fieldCodes },
      });
    }
    const created = await post(ws, 'contacts.create_contact', { name: PII[0] });
    const contactId = created.body.outputs?.[0]?.contactId;
    expect(
      (
        await post(ws, 'contacts.update_contact', {
          contactId,
          phone: 'abc',
        })
      ).body,
    ).toEqual({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['phone'],
        fieldCodes: { phone: 'contacts.invalid_phone' },
      },
    });
    expect(await count(ws, 'contacts.contact')).toBe(1);
    expect(JSON.stringify(logged)).not.toContain('a'.repeat(201));
  });

  it('normalizes the legacy duplicate rejection into field + reference and resolves the title only in the same workspace', async () => {
    const a = await workspace();
    const b = await workspace(otherAccount);
    const holder =
      (
        await post(a, 'contacts.create_contact', {
          name: PII[0],
          phone: PII[1],
        })
      ).body.outputs?.[0]?.contactId ?? '';
    const before = await count(a, 'contacts.contact');
    const duplicate = await post(a, 'contacts.create_contact', {
      name: 'Bình',
      phone: '0912 345 678',
    });
    expect(duplicate.body).toEqual({
      status: 'rejected',
      code: 'contacts.phone_taken',
      details: {
        paths: ['phone', `contacts.contact/${holder}`],
        field: 'phone',
        reference: { entity: 'contacts.contact', id: holder },
      },
    });
    expect(await count(a, 'contacts.contact')).toBe(before);
    // No value, name or phone in the rejection.
    for (const value of PII)
      expect(JSON.stringify(duplicate.body)).not.toContain(value);

    // Resolve: a batch read by ids with the title field, through the gate/RLS.
    const read = (ws: string, actor: UserActor) =>
      access.executeQueries(tenancy, ws, actor, [
        {
          name: 'contacts.search_contacts',
          input: { ids: [holder], select: ['name'] },
        },
      ]);
    expect(await read(a, await actorFor(a))).toMatchObject({
      results: [{ ok: true, data: { items: [{ id: holder, name: PII[0] }] } }],
    });
    // Workspace B cannot read A's record by guessing its id: no name, no hint.
    expect(
      await read(b, await actorFor(b, 'owner', otherAccount)),
    ).toMatchObject({ results: [{ ok: true, data: { items: [] } }] });
    // An actor without the view key gets no title either.
    const reader = await actorFor(a);
    expect(
      (
        await read(a, {
          ...reader,
          permissions: new Set(
            [...reader.permissions].filter(
              (key) => key !== 'contacts.view_contacts',
            ),
          ),
        })
      ).results[0],
    ).toMatchObject({ ok: false });
    // Nor can B write A's record.
    expect(
      (
        await post(b, 'contacts.update_contact', {
          contactId: holder,
          name: 'x',
        })
      ).body,
    ).toMatchObject({ status: 'rejected', code: 'contacts.contact_not_found' });
    expect((await row(a, holder))?.name).toBe(PII[0]);
    // Rejections are journaled by code only: no reference id, path or value.
    const journal = JSON.stringify(
      (
        await sql`select * from platform.command_run where workspace_id=${a}`.execute(
          admin,
        )
      ).rows,
    );
    for (const value of PII) expect(journal).not.toContain(value);
    for (const value of PII)
      expect(JSON.stringify(logged)).not.toContain(value);
  });
});

describe('permissions (AC8)', () => {
  it('rejects the command for an actor without its key even when called directly', async () => {
    const ws = await workspace();
    const staff = await actorFor(ws, 'staff');
    expect(staff.permissions.has('contacts.edit_contacts')).toBe(false);
    const result = await post(
      ws,
      'contacts.create_contact',
      { name: 'Bình' },
      crypto.randomUUID(),
      routes(() => staff),
    );
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
    expect(await count(ws, 'contacts.contact')).toBe(0);
  });
});

describe('undo from the toast (AC7)', () => {
  it('refuses to undo a creation still referenced and names only the entity', async () => {
    const ws = await workspace();
    const created = await post(ws, 'contacts.create_contact', {
      name: PII[0],
    });
    const contactId = created.body.outputs?.[0]?.contactId ?? '';
    expect(
      (await post(ws, 'tasks.create_task', { title: 'Gọi lại', contactId }))
        .status,
    ).toBe(200);
    const response = await owner.request(
      `/api/w/${ws}/runs/${created.body.runId ?? ''}/undo`,
      { method: 'POST' },
    );
    expect(response.status).toBe(409);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({
      status: 'rejected',
      code: 'contacts.contact_in_use',
      details: { referencedBy: ['tasks.task'] },
    });
    expect(await row(ws, contactId)).toBeDefined();
  });
});

describe('reference allowlist (ADR-019 §4)', () => {
  const module = (
    id: string,
    tables: string[],
    dependsOn: Record<string, string> = {},
  ) =>
    ({
      id,
      dependsOn,
      tables: Object.fromEntries(
        tables.map((table) => [table, { labelKey: 'x', columns: {} }]),
      ),
    }) as unknown as ModuleManifest;
  const modules = [
    module('sample', ['record'], { base: '^1.0.0' }),
    module('base', ['item']),
    module('other', ['secret']),
  ];
  const target = '00000000-0000-4000-8000-000000000001';

  it('keeps references to the own module or a declared dependency', () => {
    expect(
      rejectionFieldDetails('sample.save', modules, [
        'code',
        `sample.record/${target}`,
      ]),
    ).toEqual({
      field: 'code',
      reference: { entity: 'sample.record', id: target },
    });
    expect(
      rejectionFieldDetails('sample.save', modules, undefined, {
        field: 'code',
        reference: { entity: 'base.item', id: target },
      }),
    ).toEqual({
      field: 'code',
      reference: { entity: 'base.item', id: target },
    });
  });

  it('drops references outside the allowlist, malformed ids, nested fields and lone references', () => {
    expect(
      rejectionFieldDetails('sample.save', modules, [
        'code',
        `other.secret/${target}`,
      ]),
    ).toEqual({ field: 'code' });
    expect(
      rejectionFieldDetails('sample.save', modules, undefined, {
        field: 'code',
        reference: { entity: 'sample.missing', id: target },
      }),
    ).toEqual({ field: 'code' });
    expect(
      rejectionFieldDetails('sample.save', modules, undefined, {
        field: 'code',
        reference: { entity: 'sample.record', id: 'not-a-uuid' },
      }),
    ).toEqual({ field: 'code' });
    expect(
      rejectionFieldDetails('sample.save', modules, [
        'lines.0.code',
        `sample.record/${target}`,
      ]),
    ).toEqual({});
    expect(
      rejectionFieldDetails('sample.save', modules, [
        `sample.record/${target}`,
      ]),
    ).toEqual({});
  });
});

describe('schema field codes (ADR-019 §4)', () => {
  const issue = (path: (string | number)[], message: string) =>
    ({ code: 'custom', path, message, input: undefined }) as const;

  it('keeps the first copy key of the command module per top-level input', () => {
    expect(
      schemaFieldCodes('sample.save', [
        issue(['code'], 'Too big: expected string to have <=64 characters'),
        issue(['code'], 'sample.code_invalid'),
        issue(['code'], 'sample.code_too_long'),
        issue(['dueDate'], 'sample.due_date_invalid'),
      ]),
    ).toEqual({
      code: 'sample.code_invalid',
      dueDate: 'sample.due_date_invalid',
    });
  });

  it('drops zod defaults, other namespaces, values and nested or root paths', () => {
    expect(
      schemaFieldCodes('sample.save', [
        issue(['a'], 'Invalid input'),
        issue(['b'], 'other.code_invalid'),
        issue(['c'], 'sample.Nguyễn Thị Lân'),
        issue(['d'], 'sample.0912345678'),
        issue([], 'sample.root_invalid'),
        issue([0], 'sample.index_invalid'),
        issue(['lines.0'], 'sample.dotted_invalid'),
        issue(['sample'], 'sample'),
      ]),
    ).toBeUndefined();
  });
});
