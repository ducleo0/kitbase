// C06-S09: Liên hệ and Công việc on the generated admin. The modules only
// declare screens (C05 contract, ADR-019); this suite checks the metadata the
// real platform projects from them, and the server-side guards behind it.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  productCommands,
  productEvents,
  productModuleMigrations,
  productModules,
} from '../../apps/api/src/composition.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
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
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { vi } from '../../packages/platform/i18n/vi.js';
import { formCopyProblems } from '../../packages/platform/i18n/form-copy.js';
import { starterKit } from '../../packages/kits/starter/manifest.js';
import { contactsPermissions } from '../../packages/modules/contacts/src/contract.js';
import { tasksPermissions } from '../../packages/modules/tasks/src/contract.js';
import { taskStatusMachine } from '../../packages/modules/tasks/src/fields.js';
import {
  defineKit,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';
import {
  workspaceSchemaOutput,
  type WorkspaceSchema,
} from '../../packages/sdk/src/workspace-schema.js';

// AC5 fixture: the same modules, but staff may only read them.
const viewOnlyKit = defineKit({
  id: 'starter_view',
  version: '1.0.0',
  modules: { contacts: '^1.0.0', tasks: '^4.0.0' },
  roles: { staff: [contactsPermissions.view, tasksPermissions.view] },
});
const registry = createModuleRegistry(
  [...platformModules, ...productModules],
  [starterKit, viewOnlyKit],
);
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
const staffId = crypto.randomUUID();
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
    deployment: { registry, build: 'c06-admin-test', actor: 'test' },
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
  for (const id of [ownerId, staffId])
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
  commands: CommandBatch['commands'],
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
  return bus.applyDirect(
    batch(workspaceId, who ?? (await actor(workspaceId)), [{ name, input }]),
  );
}
async function workspace(kitId = 'starter') {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: {
        kind: 'account',
        accountId: ownerId,
        email: `${ownerId}@example.test`,
      },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Admin C06' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'platform.install_kit', { kitId, version: '1.0.0' }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function staff(id: string) {
  const invited = await run(id, 'identity.invite_member', {
    email: `${staffId}@example.test`,
    role: 'staff',
  });
  if (invited.status !== 'applied') throw new Error('Invitation failed');
  const { invitationId } = invited.outputs[0] as { invitationId: string };
  expect(
    await bus.applyDirect({
      ...batch(id, await actor(id), [
        {
          name: 'identity.accept_invitation',
          input: { invitationId, sendSeq: 1 },
        },
      ]),
      actor: {
        kind: 'account',
        accountId: staffId,
        email: `${staffId}@example.test`,
      },
    }),
  ).toMatchObject({ status: 'applied' });
  return actor(id, staffId, 'staff');
}
async function read(id: string, who: UserActor, name: string, input = {}) {
  const { results } = await access.executeQueries(tenancy, id, who, [
    { name, input },
  ]);
  const result = results[0];
  return result?.ok
    ? { ok: true as const, data: result.data }
    : { ok: false as const, data: undefined, code: result?.code };
}
async function schema(id: string, who: UserActor): Promise<WorkspaceSchema> {
  const result = await read(id, who, 'platform.get_workspace_schema');
  expect(result.ok).toBe(true);
  return workspaceSchemaOutput.parse(result.data);
}
const product = (value: WorkspaceSchema) =>
  value.modules.filter((m) => m.id === 'contacts' || m.id === 'tasks');
const kinds = (value: WorkspaceSchema, id: string) =>
  value.modules
    .find((m) => m.id === id)
    ?.views.map((v) => `${v.kind}${v.formMode ? `:${v.formMode}` : ''}`);
function labelKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(labelKeys);
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>).flatMap(
    ([key, item]): string[] =>
      key === 'labelKey' && typeof item === 'string'
        ? [item]
        : key === 'enumLabels' && item && typeof item === 'object'
          ? Object.values(item as Record<string, unknown>).filter(
              (v): v is string => typeof v === 'string',
            )
          : labelKeys(item),
  );
}

describe('C06-S09 generated screens', () => {
  it('declares list, detail, create/edit forms and a status board without screen code (AC1)', async () => {
    const id = await workspace();
    const owner = await schema(id, await actor(id));
    expect(kinds(owner, 'contacts')).toEqual([
      'list',
      'detail',
      'form:create',
      'form:edit',
    ]);
    expect(kinds(owner, 'tasks')).toEqual([
      'list',
      'detail',
      'form:create',
      'form:edit',
      'kanban',
    ]);
    const tasks = owner.modules.find((m) => m.id === 'tasks');
    const board = tasks?.views.find((v) => v.kind === 'kanban')?.board;
    expect(board?.columns.map((c) => c.value)).toEqual([
      'todo',
      'doing',
      'done',
      'cancelled',
    ]);
    // The board offers exactly the module's own state machine.
    expect(board?.transitions.map((t) => `${t.from}>${t.to}`).sort()).toEqual(
      taskStatusMachine.transitions.map((t) => `${t.from}>${t.to}`).sort(),
    );
    // The picker and the duplicate-phone link resolve titles through these.
    expect(owner.modules.find((m) => m.id === 'contacts')?.references).toEqual({
      'contacts.contact': {
        query: 'contacts.search_contacts',
        titleField: 'name',
      },
    });
    const list = tasks?.views.find((v) => v.kind === 'list');
    expect(Object.keys(list?.namedFilters ?? {})).toEqual(['mine', 'overdue']);
  });

  it('labels every module, screen, field, status and filter with an approved copy key (AC8)', async () => {
    const id = await workspace();
    const keys = labelKeys(product(await schema(id, await actor(id))));
    expect(keys).toEqual(
      expect.arrayContaining([
        'contacts.module.label',
        'tasks.module.label',
        'contacts.field.phone',
        'tasks.field.status',
        'tasks.due.overdue',
      ]),
    );
    const copy = vi as Readonly<Record<string, string>>;
    expect([...new Set(keys.filter((key) => !copy[key]))]).toEqual([]);
    // K01-P5: dialog titles and sentences of the forms, same approved copy.
    expect(
      productModules.flatMap((module) => formCopyProblems(module, copy)),
    ).toEqual([]);
  });

  it('shows staff with view-only grants no edit route, and refuses their direct writes (AC5)', async () => {
    const id = await workspace('starter_view');
    const owner = await actor(id);
    const created = await run(id, 'contacts.create_contact', { name: 'Minh' });
    if (created.status !== 'applied') throw new Error('Contact failed');
    const task = await run(id, 'tasks.create_task', { title: 'Gọi lại' });
    if (task.status !== 'applied') throw new Error('Task failed');
    const { taskId } = task.outputs[0] as { taskId: string };
    const reader = await staff(id);
    const view = await schema(id, reader);
    expect(kinds(view, 'contacts')).toEqual(['list', 'detail']);
    expect(kinds(view, 'tasks')).toEqual(['list', 'detail', 'kanban']);
    expect(
      view.modules
        .find((m) => m.id === 'tasks')
        ?.views.find((v) => v.kind === 'kanban')?.board?.transitions,
    ).toEqual([]);
    expect(await read(id, reader, 'tasks.list_tasks')).toMatchObject({
      ok: true,
    });
    const { contactId } = created.outputs[0] as { contactId: string };
    for (const [name, input] of [
      ['contacts.create_contact', { name: 'Lan' }],
      ['contacts.update_contact', { contactId, name: 'Lan' }],
      ['tasks.create_task', { title: 'Việc' }],
      ['tasks.update_task', { taskId, title: 'Việc' }],
      [
        'tasks.change_task_status',
        { taskId, status: 'doing', expectedStatus: 'todo' },
      ],
    ] as const)
      expect(await run(id, name, input, reader)).toMatchObject({
        status: 'rejected',
        code: 'workspace.forbidden',
      });
    expect(
      await read(id, owner, 'tasks.list_tasks', { ids: [taskId] }),
    ).toMatchObject({
      ok: true,
      data: { items: [{ id: taskId, status: 'todo' }] },
    });
  });

  it('hides Công việc when the module is off and keeps Liên hệ working (AC6)', async () => {
    const id = await workspace();
    expect(
      await run(id, 'platform.uninstall_module', { moduleId: 'tasks' }),
    ).toMatchObject({ status: 'applied' });
    const owner = await actor(id);
    expect(product(await schema(id, owner)).map((m) => m.id)).toEqual([
      'contacts',
    ]);
    expect(
      await run(id, 'contacts.create_contact', { name: 'Vẫn dùng được' }),
    ).toMatchObject({ status: 'applied' });
    expect(await read(id, owner, 'contacts.search_contacts')).toMatchObject({
      ok: true,
      data: { items: [{ name: 'Vẫn dùng được' }] },
    });
  });

  it('marks overdue rows on the task list without opening them (AC7)', async () => {
    const id = await workspace();
    const owner = await actor(id);
    const ids: Record<string, string> = {};
    for (const [title, dueDate] of [
      ['late', '2000-01-01'],
      ['later', '2999-01-01'],
      ['undated', null],
      ['late but done', '2000-01-01'],
    ] as const) {
      const created = await run(id, 'tasks.create_task', { title, dueDate });
      if (created.status !== 'applied') throw new Error('Task failed');
      ids[title] = (created.outputs[0] as { taskId: string }).taskId;
    }
    expect(
      await run(id, 'tasks.change_task_status', {
        taskId: ids['late but done'],
        status: 'done',
        expectedStatus: 'todo',
      }),
    ).toMatchObject({ status: 'applied' });
    const result = await read(id, owner, 'tasks.list_tasks', {
      select: ['title'],
      include: { matches: true },
    });
    const items = (
      result.data as { items: { id: string; matches: string[] }[] }
    ).items;
    expect(
      Object.fromEntries(items.map((item) => [item.id, item.matches])),
    ).toEqual({
      [ids.late ?? '']: ['overdue'],
      [ids.later ?? '']: [],
      [ids.undated ?? '']: [],
      [ids['late but done'] ?? '']: [],
    });
    const overdue = await read(id, owner, 'tasks.list_tasks', {
      namedFilter: 'overdue',
    });
    expect(
      (overdue.data as { items: { id: string }[] }).items.map((i) => i.id),
    ).toEqual([ids.late]);
  });

  it('names the contact already using a phone number in the rejection (AC3)', async () => {
    const id = await workspace();
    const first = await run(id, 'contacts.create_contact', {
      name: 'Anh Minh',
      phone: '0901 234 567',
    });
    if (first.status !== 'applied') throw new Error('Contact failed');
    const { contactId } = first.outputs[0] as { contactId: string };
    const duplicate = await run(id, 'contacts.create_contact', {
      name: 'Người khác',
      phone: '0901234567',
    });
    expect(duplicate).toMatchObject({
      status: 'rejected',
      code: 'contacts.phone_taken',
      details: {
        field: 'phone',
        reference: { entity: 'contacts.contact', id: contactId },
      },
    });
    expect(JSON.stringify(duplicate)).not.toContain('Anh Minh');
  });
});

describe('C06-S09 status moves from the board (ADR-019 §2)', () => {
  async function task(id: string) {
    const created = await run(id, 'tasks.create_task', { title: 'Báo giá' });
    if (created.status !== 'applied') throw new Error('Task failed');
    return (created.outputs[0] as { taskId: string }).taskId;
  }
  const status = async (id: string, taskId: string) =>
    (
      (await read(id, await actor(id), 'tasks.list_tasks', { ids: [taskId] }))
        .data as { items: { status: string }[] }
    ).items[0]?.status;

  it('applies the input the board sends and keeps older callers working', async () => {
    const id = await workspace();
    const taskId = await task(id);
    expect(
      await run(id, 'tasks.change_task_status', {
        taskId,
        status: 'doing',
        expectedStatus: 'todo',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(id, 'tasks.change_task_status', { taskId, status: 'done' }),
    ).toMatchObject({ status: 'applied' });
    expect(await status(id, taskId)).toBe('done');
  });

  it('refuses a stale source even when the newer status has the same edge', async () => {
    const id = await workspace();
    const taskId = await task(id);
    await run(id, 'tasks.change_task_status', { taskId, status: 'doing' });
    // todo→done and doing→done are both allowed; the card was seen as todo.
    expect(
      await run(id, 'tasks.change_task_status', {
        taskId,
        status: 'done',
        expectedStatus: 'todo',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'tasks.transition_not_allowed',
    });
    expect(await status(id, taskId)).toBe('doing');
  });

  it('refuses an edge the machine does not declare, called directly', async () => {
    const id = await workspace();
    const taskId = await task(id);
    await run(id, 'tasks.change_task_status', { taskId, status: 'done' });
    expect(
      await run(id, 'tasks.change_task_status', {
        taskId,
        status: 'doing',
        expectedStatus: 'done',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'tasks.transition_not_allowed',
    });
    expect(await status(id, taskId)).toBe('done');
  });
});
