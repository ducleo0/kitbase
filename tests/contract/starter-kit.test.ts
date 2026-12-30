import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { registryArtifact } from '../../packages/platform/registry/artifact.js';
import { createApplicationsReader } from '../../packages/platform/registry/applications.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productApplicationLabels,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { workspaceRoutes } from '../../apps/api/src/workspaces.js';
import type { Auth } from '../../packages/platform/auth/index.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../packages/platform/registry/kit-install.js';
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
  workspaceCommands,
  workspaceEvents,
  workspaceAggregates,
  createWorkspaceAccess,
} from '../../packages/platform/identity/workspaces.js';
import type {
  CommandBatch,
  UserActor,
} from '../../packages/sdk/src/command.js';

const registry = createProductRegistry();
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
const staffId = crypto.randomUUID();
const otherId = crypto.randomUUID();
const install = {
  name: 'platform.install_kit',
  input: { kitId: 'starter', version: '1.0.0' },
};
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;

beforeAll(async () => {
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
    deployment: { registry, build: 'starter-kit-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: { info: () => undefined },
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
      ...createKitCommands(() => registry),
      ...productCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...kitLifecycleEvents,
      ...productEvents,
    ],
  });
  for (const id of [ownerId, staffId, otherId])
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${id},'Test',${`${id}@example.test`},true)`.execute(
      admin,
    );
}, 180_000);
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actor(
  workspaceId: string,
  accountId = ownerId,
  role: 'owner' | 'staff' = 'owner',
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
  who: UserActor,
  commands = [install],
): CommandBatch {
  return {
    workspaceId,
    actor: who,
    source: { kind: 'admin' },
    commands,
    idempotencyKey: crypto.randomUUID(),
  };
}
async function run(
  workspaceId: string,
  name: string,
  input: unknown,
  who?: UserActor,
) {
  return bus.applyDirect({
    ...batch(workspaceId, who ?? (await actor(workspaceId))),
    commands: [{ name, input }],
  });
}
async function workspace(accountId = ownerId) {
  const workspaceId = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId,
      actor: { kind: 'account', accountId, email: `${accountId}@example.test` },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Starter test' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  return workspaceId;
}
async function state(id: string) {
  return (
    await sql`select
    (select count(*)::int from platform.module_install where workspace_id=${id}) as modules,
    (select count(*)::int from platform.kit_install where workspace_id=${id}) as kits,
    (select count(*)::int from platform.outbox_event where workspace_id=${id} and type like 'platform.%') as events,
    (select count(*)::int from platform.audit_change where workspace_id=${id} and table_name='platform.kit_install') as audits`.execute(
      admin,
    )
  ).rows[0];
}
async function installed(accountId = ownerId) {
  const id = await workspace(accountId);
  expect(
    await bus.applyDirect(batch(id, await actor(id, accountId))),
  ).toMatchObject({ status: 'applied' });
  return id;
}
function api(accountId: string) {
  // Only the authenticated session is supplied by the fixture. Membership and
  // permission resolution use the same database-backed boundary as production.
  const auth = {
    api: { getSession: () => Promise.resolve({ user: { id: accountId } }) },
  } as unknown as Auth;
  return workspaceRoutes(auth, {
    bus,
    applications: createApplicationsReader(
      tenancy,
      registry,
      productApplicationLabels,
    ),
    access: createWorkspaceAccess(tenancy, async (id, who) =>
      resolvePermissions({
        role: who.role,
        ...(await access.permissionPolicy(tenancy, id, who)),
      }),
    ),
    queries: (id, who, requests) =>
      access.executeQueries(tenancy, id, who, requests),
  });
}
async function records(id: string, who?: UserActor) {
  const contact = await run(
    id,
    'contacts.create_contact',
    { name: 'Contact' },
    who,
  );
  if (contact.status !== 'applied') throw new Error('Contact creation failed');
  const contactId = (contact.outputs[0] as { contactId: string }).contactId;
  const task = await run(
    id,
    'tasks.create_task',
    { title: 'Follow up', contactId },
    who,
  );
  if (task.status !== 'applied') throw new Error('Task creation failed');
  return { contactId, taskId: (task.outputs[0] as { taskId: string }).taskId };
}

it('production catalog contains only real kits and real product modules (AC8,10)', async () => {
  const artifact = await registryArtifact(
    fileURLToPath(new URL('../../', import.meta.url)),
  );
  expect(artifact.errors).toEqual([]);
  expect(artifact.snapshots.filter((s) => s.kind === 'kit')).toEqual(
    registry.snapshots().filter((s) => s.kind === 'kit'),
  );
  expect(
    registry
      .snapshots()
      .filter((s) => s.kind === 'kit')
      .map((s) => s.id),
    // K01-S03 adds the sales kit next to the starter kit.
  ).toEqual(['sales', 'starter']);
  expect(
    registry
      .list()
      .filter((m) => !m.core)
      .map((m) => m.id)
      .sort(),
    // K01-S01 adds the catalog module, K01-S04-T02 adds inventory and
    // K01-S06-T02 adds orders; the starter kit still installs only contacts
    // and tasks (checked below).
  ).toEqual(['catalog', 'contacts', 'inventory', 'orders', 'tasks']);
  expect(registry.getKit('starter')).toEqual({
    id: 'starter',
    version: '1.0.0',
    modules: { contacts: '^1.0.0', tasks: '^4.0.0' },
    roles: {
      staff: [
        'contacts.view_contacts',
        'contacts.edit_contacts',
        'tasks.view_tasks',
        'tasks.edit_tasks',
      ],
    },
  });
});

it('C06-S08 projects production catalog and current module states without exposing configuration, and denies other workspaces', async () => {
  const id = await workspace();
  const app = api(ownerId);
  const before = await app.request(`/api/w/${id}/applications`);
  expect(before.status).toBe(200);
  // K01-S03: the sales kit is offered too (sorted by id); its projection is
  // checked in sales-kit.test.ts.
  expect(await before.json()).toEqual({
    kits: [
      expect.objectContaining({ id: 'sales', installed: false }),
      {
        id: 'starter',
        version: '1.0.0',
        labelKey: 'kits.starter.name',
        summaryKey: 'kits.starter.summary',
        installed: false,
        installedAt: null,
        modules: [
          {
            id: 'contacts',
            labelKey: 'contacts.module.label',
            summaryKey: 'contacts.module.summary',
            status: 'not_installed',
            staffPermissionKeys: [
              'permissions.contacts.view',
              'permissions.contacts.edit',
            ],
          },
          {
            id: 'tasks',
            labelKey: 'tasks.module.label',
            summaryKey: 'tasks.module.summary',
            status: 'not_installed',
            staffPermissionKeys: [
              'permissions.tasks.view',
              'permissions.tasks.edit',
            ],
          },
        ],
      },
    ],
  });
  expect(await run(id, install.name, install.input)).toMatchObject({
    status: 'applied',
  });
  expect(
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' }),
  ).toMatchObject({ status: 'applied' });
  const after = await app.request(`/api/w/${id}/applications`);
  const result = (await after.json()) as {
    kits: {
      installedAt: string;
      installed: boolean;
      modules: { id: string; status: string }[];
    }[];
  };
  expect(result.kits[0]).toMatchObject({
    installed: true,
    modules: [
      { id: 'contacts', status: 'active' },
      { id: 'tasks', status: 'disabled' },
    ],
  });
  const kit = result.kits[0];
  if (!kit) throw new Error('Missing installed kit');
  expect(Date.parse(kit.installedAt)).toBeGreaterThan(0);
  const other = await workspace(otherId);
  expect((await app.request(`/api/w/${other}/applications`)).status).toBe(404);
  await expect(
    createApplicationsReader(tenancy, registry)(other, await actor(id)),
  ).rejects.toThrow('workspace.forbidden');
});

it('previews the dependency order and four staff grants, then applies only with owner approval (AC1,2,7)', async () => {
  const id = await workspace();
  const who = await actor(id);
  const before = await state(id);
  const draft = await bus.dryRun({
    ...batch(id, who),
    source: { kind: 'agent' },
  });
  expect(draft).toMatchObject({
    status: 'draft',
    preview: {
      results: [
        {
          ok: true,
          output: {
            modules: [
              {
                moduleId: 'contacts',
                version: contactsManifest.version,
                changed: true,
              },
              {
                moduleId: 'tasks',
                version: tasksManifest.version,
                changed: true,
              },
            ],
            staffGrants: [
              'contacts.edit_contacts',
              'contacts.view_contacts',
              'tasks.edit_tasks',
              'tasks.view_tasks',
            ],
            presets: { executed: false, metadata: {} },
          },
        },
      ],
    },
  });
  expect(await state(id)).toEqual(before);
  expect(
    await bus.applyDirect({ ...batch(id, who), source: { kind: 'agent' } }),
  ).toMatchObject({ status: 'rejected', code: 'command.agent_cannot_apply' });
  expect(await state(id)).toEqual(before);
  if (draft.status !== 'draft') throw new Error('Missing draft');
  expect(await bus.applyChangeSet(id, who, draft.id)).toMatchObject({
    status: 'applied',
  });
  expect(await state(id)).toEqual({
    modules: 2,
    kits: 1,
    events: 3,
    audits: 1,
  });
  await records(id);
});

it('accepted staff can create and edit both entities but cannot manage installation (AC3)', async () => {
  const id = await installed();
  const invited = await run(id, 'identity.invite_member', {
    email: `${staffId}@example.test`,
    role: 'staff',
  });
  if (invited.status !== 'applied') throw new Error('Invitation failed');
  const invitationId = (invited.outputs[0] as { invitationId: string })
    .invitationId;
  expect(
    await bus.applyDirect({
      ...batch(id, await actor(id)),
      actor: {
        kind: 'account',
        accountId: staffId,
        email: `${staffId}@example.test`,
      },
      commands: [
        {
          name: 'identity.accept_invitation',
          input: { invitationId, sendSeq: 1 },
        },
      ],
    }),
  ).toMatchObject({ status: 'applied' });
  const staff = await actor(id, staffId, 'staff');
  const catalog = await api(staffId).request(`/api/w/${id}/applications`);
  expect(catalog.status).toBe(200);
  expect(await catalog.json()).toMatchObject({ kits: [{ installed: true }] });
  const { contactId, taskId } = await records(id, staff);
  for (const [name, input] of [
    ['contacts.update_contact', { contactId, name: 'Changed' }],
    ['tasks.update_task', { taskId, title: 'Changed' }],
  ] as const)
    expect(await run(id, name, input, staff)).toMatchObject({
      status: 'applied',
    });
  expect(await bus.dryRun(batch(id, staff))).toMatchObject({
    status: 'draft',
    preview: { results: [{ ok: false, code: 'workspace.forbidden' }] },
  });
  expect(
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' }, staff),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
});

it('disables and reactivates tasks through the API without losing records, blocking dependent removal (AC4,5)', async () => {
  const id = await installed();
  const { taskId } = await records(id);
  const who = await actor(id);
  const blocked = await bus.dryRun({
    ...batch(id, who),
    commands: [
      { name: 'platform.uninstall_module', input: { moduleId: 'contacts' } },
    ],
  });
  expect(blocked).toMatchObject({
    preview: {
      results: [
        {
          ok: false,
          code: 'platform.module_has_dependents',
          details: { paths: ['tasks'] },
        },
      ],
    },
  });
  const routes = api(ownerId);
  const response = await routes.request(`/api/w/${id}/commands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      commands: [
        { name: 'platform.uninstall_module', input: { moduleId: 'tasks' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'tasks.update_task', { taskId, title: 'Blocked' }),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(
    await access.executeQueries(tenancy, id, who, [
      { name: 'tasks.list_tasks', input: {} },
    ]),
  ).toEqual({ results: [{ ok: false, code: 'query.unavailable' }] });
  expect(
    await run(id, 'contacts.create_contact', { name: 'Still active' }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'platform.install_module', {
      moduleId: 'tasks',
      version: tasksManifest.version,
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await access.executeQueries(tenancy, id, await actor(id), [
      { name: 'tasks.list_tasks', input: {} },
    ]),
  ).toMatchObject({
    results: [
      {
        ok: true,
        data: {
          items: [expect.objectContaining({ id: taskId, title: 'Follow up' })],
        },
      },
    ],
  });
});

it('reinstall is a no-op and another kit is rejected (AC6)', async () => {
  const id = await installed();
  const before = await state(id);
  expect(await bus.applyDirect(batch(id, await actor(id)))).toMatchObject({
    status: 'applied',
    outputs: [{ changed: false }],
  });
  expect(await state(id)).toEqual(before);
  expect(
    await run(id, 'platform.install_kit', { kitId: 'other', version: '1.0.0' }),
  ).toMatchObject({
    status: 'rejected',
    code: 'platform.kit_change_unsupported',
  });
  expect(await state(id)).toEqual(before);
});

it('isolates two installed workspaces for commands, queries and guessed IDs under RLS (AC9)', async () => {
  const a = await installed();
  const b = await installed(otherId);
  const { contactId, taskId } = await records(a);
  const who = await actor(b, otherId);
  for (const [name, input, code] of [
    [
      'contacts.update_contact',
      { contactId, name: 'Foreign' },
      'contacts.contact_not_found',
    ],
    ['tasks.update_task', { taskId, title: 'Foreign' }, 'tasks.task_not_found'],
    [
      'tasks.create_task',
      { title: 'Foreign', contactId },
      'tasks.contact_unavailable',
    ],
  ] as const)
    expect(await run(b, name, input, who)).toMatchObject({
      status: 'rejected',
      code,
    });
  expect(
    await access.executeQueries(tenancy, b, who, [
      { name: 'contacts.resolve_contacts', input: { ids: [contactId] } },
      {
        name: 'tasks.list_contact_tasks',
        input: { filter: { contact_id: { eq: contactId } } },
      },
    ]),
  ).toMatchObject({
    results: [
      { ok: true, data: { items: [] } },
      { ok: true, data: { items: [] } },
    ],
  });
  await tenancy.withWorkspace(b, who, async (db) => {
    expect(
      (
        await sql`select id from contacts.contact where id=${contactId}`.execute(
          db,
        )
      ).rows,
    ).toEqual([]);
    expect(
      (await sql`select id from tasks.task where id=${taskId}`.execute(db))
        .rows,
    ).toEqual([]);
    expect(
      (
        await sql`update contacts.contact set name='Foreign' where id=${contactId} returning id`.execute(
          db,
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await sql`update tasks.task set title='Foreign' where id=${taskId} returning id`.execute(
          db,
        )
      ).rows,
    ).toEqual([]);
  });
  for (const [path, body] of [
    [
      'queries',
      {
        queries: [
          { name: 'contacts.resolve_contacts', input: { ids: [contactId] } },
          { name: 'tasks.list_tasks', input: {} },
        ],
      },
    ],
    [
      'commands',
      {
        commands: [
          { name: 'tasks.update_task', input: { taskId, title: 'Foreign' } },
        ],
        idempotencyKey: crypto.randomUUID(),
      },
    ],
  ] as const) {
    const response = await api(otherId).request(`/api/w/${a}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'NOT_FOUND' });
  }
});
