import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { readFile } from 'node:fs/promises';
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
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import { assertModuleTypes } from '../../packages/platform/tenancy/module-types.js';
import {
  resolvePermissions,
  workspaceCommands,
  workspaceEvents,
  workspaceAggregates,
  createWorkspaceAccess,
} from '../../packages/platform/identity/workspaces.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { resolveMembers } from '../../packages/platform/identity/resolve-members.js';

const registry = createProductRegistry();
const access = createWorkspaceModuleAccess(() => registry);
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const accountId = crypto.randomUUID();
const otherId = crypto.randomUUID();
const logged: unknown[] = [];
const personal = {
  title: 'Gọi Nguyễn Văn An 0912345678',
  note: 'Khách ở 12 Trần Phú',
  dueDate: '2024-02-29',
};

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const u = new URL(adminUrl);
    u.username = role;
    u.password = `${role}_test`;
    return u.toString();
  };
  const options = {
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  };
  await migrateDatabase({
    ...options,
    moduleMigrations: productModuleMigrations,
    deployment: { registry, build: 'tasks-test', actor: 'test' },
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
  for (const id of [accountId, otherId])
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${id},'Owner',${`${id}@example.test`},true)`.execute(
      admin,
    );
}, 180_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

describe('C06-S06 task collection', () => {
  async function task(
    id: string,
    input: Record<string, unknown> = {},
    status = 'todo',
  ) {
    const result = await run(id, 'tasks.create_task', {
      title: 'Queue fixture',
      ...input,
    });
    if (result.status !== 'applied') throw new Error('task fixture failed');
    const taskId = (result.outputs[0] as { taskId: string }).taskId;
    if (status !== 'todo')
      expect(
        await run(id, 'tasks.change_task_status', { taskId, status }),
      ).toMatchObject({ status: 'applied' });
    return taskId;
  }
  async function read(
    id: string,
    input: unknown = {},
    who?: UserActor,
    clock?: () => Date,
  ) {
    const reader = createWorkspaceModuleAccess(
      () => registry,
      {
        info: (fields) => {
          logged.push(fields);
        },
      },
      clock,
    );
    const result = await reader.executeQueries(
      tenancy,
      id,
      who ?? (await actorFor(id)),
      [{ name: 'tasks.list_tasks', input }],
    );
    const entry = result.results[0];
    if (!entry?.ok) throw new Error(JSON.stringify(entry));
    return entry.data as {
      items: { id: string; due_date?: string | null }[];
      nextCursor: string | null;
      total?: { value: number };
      counts?: { value: string; count: number }[];
    };
  }
  it('ANDs status, member and contact filters, supports me, and isolates foreign identifiers (AC1,2,5)', async () => {
    const id = await workspace();
    const other = await workspace(true, otherId);
    const owner = await actorFor(id);
    const member = (
      await sql<{
        id: string;
      }>`select id from identity.member where workspace_id=${id} and account_id=${accountId}`.execute(
        admin,
      )
    ).rows[0]?.id;
    if (!member) throw new Error('member fixture failed');
    const contact = await run(id, 'contacts.create_contact', {
      name: 'Filter fixture',
    });
    if (contact.status !== 'applied') throw new Error('contact fixture failed');
    const contactId = (contact.outputs[0] as { contactId: string }).contactId;
    const matching = await task(id, { assigneeMemberId: member, contactId });
    const doing = await task(
      id,
      { assigneeMemberId: member, contactId },
      'doing',
    );
    const unlinked = await task(id, { assigneeMemberId: member });
    await task(id, { contactId });
    const foreign = await task(other);
    const ids = (data: Awaited<ReturnType<typeof read>>) =>
      data.items.map((item) => item.id).sort();
    expect(
      ids(
        await read(id, {
          filter: {
            status: { eq: 'todo' },
            assignee_member_id: { eq: member },
            contact_id: { eq: contactId },
          },
        }),
      ),
    ).toEqual([matching]);
    expect(
      ids(
        await read(id, { filter: { assignee_member_id: { me: true } } }, owner),
      ),
    ).toEqual([matching, doing, unlinked].sort());
    expect(
      ids(await read(id, { filter: { contact_id: { eq: contactId } } })),
    ).toHaveLength(3);
    expect(ids(await read(id, { ids: [foreign] }))).toEqual([]);
    expect(
      ids(
        await read(
          other,
          { filter: { assignee_member_id: { me: true } } },
          await actorFor(other, 'owner', otherId),
        ),
      ),
    ).toEqual([]);
    const request = [{ name: 'tasks.list_tasks', input: {} }];
    expect(
      await access.executeQueries(
        tenancy,
        id,
        { ...owner, permissions: new Set() },
        request,
      ),
    ).toEqual({ results: [{ ok: false, code: 'workspace.forbidden' }] });
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect(await access.executeQueries(tenancy, id, owner, request)).toEqual({
      results: [{ ok: false, code: 'query.unavailable' }],
    });
  });
  it('computes overdue across Vietnamese midnight, excluding terminal and undated tasks (AC3)', async () => {
    const id = await workspace();
    const todo = await task(id, { dueDate: '2026-11-05' });
    const doing = await task(id, { dueDate: '2026-11-05' }, 'doing');
    await task(id, { dueDate: '2026-11-05' }, 'done');
    await task(id, { dueDate: '2026-11-05' }, 'cancelled');
    await task(id);
    const input = {
      filter: { status: { in: ['todo', 'doing'] }, due_date: { lt: 'today' } },
    };
    expect(
      (await read(id, input, undefined, () => new Date('2026-11-05T16:30:00Z')))
        .items,
    ).toEqual([]);
    expect(
      (
        await read(id, input, undefined, () => new Date('2026-11-05T17:10:00Z'))
      ).items
        .map((item) => item.id)
        .sort(),
    ).toEqual([todo, doing].sort());
  });
  it('paginates the default open-first queue, keeps null dates last, and counts kanban groups (AC1,4,6)', async () => {
    const id = await workspace();
    const done = await task(id, { dueDate: '2020-01-01' }, 'done');
    const noDate = await task(id);
    const later = await task(id, { dueDate: '9999-12-31' }, 'doing');
    const first = await task(id, { dueDate: '2026-11-05' });
    const tied = await task(id, { dueDate: '2026-11-05' });
    const expected = [...[first, tied].sort(), later, noDate, done];
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await read(id, {
        limit: 2,
        ...(cursor ? { cursor } : {}),
        include: { total: true, countsBy: 'status' },
      });
      seen.push(...page.items.map((item) => item.id));
      expect(page.total?.value).toBe(5);
      expect(page.counts).toEqual(
        expect.arrayContaining([
          { value: 'todo', count: 3, capped: false },
          { value: 'doing', count: 1, capped: false },
        ]),
      );
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(expected);
    expect(
      (await read(id, { sort: { field: 'due_date', dir: 'desc' } })).items.at(
        -1,
      )?.id,
    ).toBe(noDate);
    const page = await read(id, { limit: 1 });
    expect(
      await access.executeQueries(tenancy, id, await actorFor(id), [
        {
          name: 'tasks.list_tasks',
          input: {
            cursor: page.nextCursor,
            filter: { status: { eq: 'doing' } },
          },
        },
      ]),
    ).toEqual({ results: [{ ok: false, code: 'query.cursor_expired' }] });
    expect(
      await run(id, 'tasks.change_task_status', {
        taskId: first,
        status: 'done',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(id, 'tasks.update_task', {
        taskId: noDate,
        dueDate: '2020-01-01',
      }),
    ).toMatchObject({ status: 'applied' });
    expect((await read(id)).items.map((item) => item.id)).toEqual([
      noDate,
      tied,
      later,
      done,
      first,
    ]);
  });
  it('C05-S16 sorts titles in Vietnamese order and by last update, and rejects undeclared sorts (AC1,2,4,6)', async () => {
    const id = await workspace();
    const ids = new Map<string, string>();
    for (const title of ['Đặng', 'Ấn', 'Duy', 'Anh', 'Dũng', 'Ánh'])
      ids.set(title, await task(id, { title }));
    const titles = async (input: unknown) =>
      (
        (await read(id, input)) as unknown as {
          items: { title: string }[];
        }
      ).items.map((item) => item.title);
    expect(await titles({ sort: { field: 'title', dir: 'asc' } })).toEqual([
      'Anh',
      'Ánh',
      'Ấn',
      'Dũng',
      'Duy',
      'Đặng',
    ]);
    expect(await titles({ sort: { field: 'title', dir: 'desc' } })).toEqual([
      'Đặng',
      'Duy',
      'Dũng',
      'Ấn',
      'Ánh',
      'Anh',
    ]);
    expect(
      await run(id, 'tasks.update_task', {
        taskId: ids.get('Duy'),
        note: 'touched',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(
      (await titles({ sort: { field: 'updated_at', dir: 'desc' } }))[0],
    ).toBe('Duy');
    for (const sort of [
      { field: 'note', dir: 'asc' },
      { field: 'contact_id', dir: 'asc' },
      { field: 'assignee_member_id', dir: 'desc' },
    ])
      expect(
        await access.executeQueries(tenancy, id, await actorFor(id), [
          { name: 'tasks.list_tasks', input: { sort } },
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
    const collection = tasksManifest.queries.find(
      (query) => query.name === 'tasks.list_tasks',
    )?.collection;
    expect(collection?.sorts).toEqual([
      'queue_rank',
      'due_date',
      'title',
      'updated_at',
    ]);
  });
});

describe('C06-S04 contact links', () => {
  it('C06-S05 applies reference in and isNull filters within the workspace', async () => {
    const id = await workspace();
    const other = await workspace();
    const owner = await actorFor(id);
    const local = await contact(id);
    const another = await contact(id);
    const foreign = await contact(other);
    const create = async (workspaceId: string, contactId?: string) => {
      const made = await run(workspaceId, 'tasks.create_task', {
        title: 'Reference filter fixture',
        ...(contactId ? { contactId } : {}),
      });
      if (made.status !== 'applied') throw new Error('task fixture failed');
      return (made.outputs[0] as { taskId: string }).taskId;
    };
    const linked = await create(id, local.contactId);
    const alsoLinked = await create(id, another.contactId);
    const unlinked = await create(id);
    await create(other, foreign.contactId);
    await create(other);
    const read = async (filter: { in: string[] } | { isNull: boolean }) => {
      const result = await access.executeQueries(tenancy, id, owner, [
        {
          name: 'tasks.list_contact_tasks',
          input: { filter: { contact_id: filter } },
        },
      ]);
      const entry = result.results[0];
      expect(entry?.ok).toBe(true);
      if (!entry?.ok) throw new Error('reference filter query failed');
      return (entry.data as { items: { id: string }[] }).items
        .map((item) => item.id)
        .sort();
    };
    expect(await read({ in: [local.contactId, foreign.contactId] })).toEqual([
      linked,
    ]);
    expect(await read({ in: [foreign.contactId] })).toEqual([]);
    expect(
      await read({
        in: [local.contactId, another.contactId, foreign.contactId],
      }),
    ).toEqual([linked, alsoLinked].sort());
    expect(await read({ isNull: true })).toEqual([unlinked]);
    expect(await read({ isNull: false })).toEqual([linked, alsoLinked].sort());
  });

  it('C06-S05 reads only open contact tasks through the shared collection and preserves lookup refs', async () => {
    const id = await workspace();
    const other = await workspace();
    const owner = await actorFor(id);
    const local = await contact(id);
    const foreign = await contact(other);
    const expected: string[] = [];
    for (const status of ['todo', 'doing', 'done', 'cancelled'] as const) {
      const made = await run(id, 'tasks.create_task', {
        title: `Related ${status}`,
        contactId: local.contactId,
      });
      if (made.status !== 'applied') throw new Error('task fixture failed');
      const taskId = (made.outputs[0] as { taskId: string }).taskId;
      if (status !== 'todo')
        expect(
          await run(id, 'tasks.change_task_status', { taskId, status }),
        ).toMatchObject({ status: 'applied' });
      if (status === 'todo' || status === 'doing') expected.push(taskId);
    }
    await run(id, 'tasks.create_task', { title: 'Unrelated' });
    await run(other, 'tasks.create_task', {
      title: 'Foreign',
      contactId: foreign.contactId,
    });
    const input = {
      filter: {
        contact_id: { eq: local.contactId },
        status: { in: ['todo', 'doing'] },
      },
    };
    const read = (actor = owner, contactId = local.contactId) =>
      access.executeQueries(tenancy, id, actor, [
        { name: 'contacts.search_contacts', input: { ids: [contactId] } },
        {
          name: 'tasks.list_contact_tasks',
          input: {
            ...input,
            filter: { ...input.filter, contact_id: { eq: contactId } },
          },
        },
      ]);
    const result = await read();
    expect(result.results[0]).toMatchObject({
      ok: true,
      data: { items: [{ id: local.contactId }] },
    });
    const tasks = result.results[1];
    if (!tasks?.ok) throw new Error('related query failed');
    expect(
      (tasks.data as { items: { id: string }[] }).items
        .map((item) => item.id)
        .sort(),
    ).toEqual(expected.sort());
    expect(await read(owner, foreign.contactId)).toMatchObject({
      results: [
        { ok: true, data: { items: [] } },
        { ok: true, data: { items: [] } },
      ],
    });
    const hidden = await read({
      ...owner,
      permissions: new Set(['contacts.view_contacts']),
    });
    expect(hidden.results[1]).toEqual({
      ok: false,
      code: 'workspace.forbidden',
    });
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect((await read()).results[1]).toEqual({
      ok: false,
      code: 'query.unavailable',
    });
  });

  it('resolves a contact created earlier in the same batch, including dry-run replay', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const draft = await bus.dryRun(
      batch(id, owner, [
        {
          name: 'contacts.create_contact',
          ref: 'contact',
          input: { name: 'Same batch' },
        },
        {
          name: 'tasks.create_task',
          input: {
            title: 'Follow up',
            dueDate: '2024-02-29',
            contactId: { $ref: 'contact.contactId' },
          },
        },
      ]),
    );
    expect(draft.status).toBe('draft');
    if (draft.status !== 'draft') throw new Error('batch draft failed');
    expect(await rows(id)).toEqual([]);
    const applied = await bus.applyChangeSet(id, owner, draft.id);
    expect(applied.status).toBe('applied');
    if (applied.status !== 'applied') throw new Error('batch apply failed');
    const contactId = (applied.outputs[0] as { contactId: string }).contactId;
    const taskId = (applied.outputs[1] as { taskId: string }).taskId;
    expect((await linked(id, taskId))?.contact_id).toBe(contactId);
    expect(
      await access.executeQueries(tenancy, id, owner, [
        {
          name: 'tasks.list_tasks',
          input: { ids: [taskId] },
        },
      ]),
    ).toMatchObject({
      results: [{ ok: true, data: { items: [{ due_date: '2024-02-29' }] } }],
    });
  });

  it('keeps references valid when contact deletion and linking run concurrently', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const c = await contact(id);
    const made = await run(id, 'tasks.create_task', {
      title: 'Concurrent link',
    });
    if (made.status !== 'applied') throw new Error('task fixture failed');
    const taskId = (made.outputs[0] as { taskId: string }).taskId;
    const undo = await bus.undo(id, owner, c.runId);
    if (undo.status !== 'draft') throw new Error('undo draft failed');
    const outcomes = await Promise.all([
      bus.applyChangeSet(id, owner, undo.id),
      run(id, 'tasks.update_task', { taskId, contactId: c.contactId }),
    ]);
    expect(outcomes.some((result) => result.status === 'applied')).toBe(true);
    expect(outcomes.some((result) => result.status === 'rejected')).toBe(true);
    const dangling = await sql<{
      count: string;
    }>`select count(*) from tasks.task t left join contacts.contact c on c.workspace_id=t.workspace_id and c.id=t.contact_id where t.workspace_id=${id} and t.contact_id is not null and c.id is null`.execute(
      admin,
    );
    expect(dangling.rows[0]?.count).toBe('0');
  });

  async function contact(id: string) {
    const result = await run(id, 'contacts.create_contact', {
      name: 'Khách liên quan',
    });
    if (result.status !== 'applied') throw new Error('contact fixture failed');
    return {
      contactId: (result.outputs[0] as { contactId: string }).contactId,
      runId: result.runId,
    };
  }
  async function linked(id: string, taskId: string) {
    return (
      await sql<{
        contact_id: string | null;
        assignee_member_id: string | null;
      }>`select contact_id,assignee_member_id from tasks.task where workspace_id=${id} and id=${taskId}`.execute(
        admin,
      )
    ).rows[0];
  }
  it('reads reference titles only with the target permission; filters foreign/missing ids and rejects undeclared fields (AC1,2,3,7)', async () => {
    const id = await workspace();
    const other = await workspace();
    const owner = await actorFor(id);
    const local = await contact(id);
    const foreign = await contact(other);
    const created = await run(id, 'tasks.create_task', {
      title: 'Lookup task',
      contactId: local.contactId,
    });
    if (created.status !== 'applied') throw new Error('task fixture failed');
    const taskId = (created.outputs[0] as { taskId: string }).taskId;
    const input = {
      ids: [taskId],
      select: ['title', 'contact_id'],
      include: { refs: true },
    };
    const read = (
      actor: UserActor,
      requests: { name: string; input: unknown }[],
    ) => access.executeQueries(tenancy, id, actor, requests);
    expect(
      await read(owner, [{ name: 'tasks.list_tasks', input }]),
    ).toMatchObject({
      results: [
        {
          ok: true,
          data: {
            items: [
              {
                id: taskId,
                refs: {
                  contact_id: {
                    id: local.contactId,
                    title: 'Khách liên quan',
                    hidden: false,
                  },
                },
              },
            ],
          },
        },
      ],
    });
    const noContacts = {
      ...owner,
      permissions: new Set(
        [...owner.permissions].filter(
          (permission) => permission !== 'contacts.view_contacts',
        ),
      ),
    };
    const hidden = await read(noContacts, [
      { name: 'tasks.list_tasks', input },
      {
        name: 'contacts.list_contacts',
        input: { ids: [local.contactId, foreign.contactId] },
      },
      { name: 'contacts.resolve_contacts', input: { ids: [local.contactId] } },
    ]);
    expect(hidden).toMatchObject({
      results: [
        {
          ok: true,
          data: {
            items: [
              {
                refs: {
                  contact_id: {
                    id: local.contactId,
                    title: null,
                    hidden: true,
                  },
                },
              },
            ],
          },
        },
        { ok: false, code: 'workspace.forbidden' },
        { ok: false, code: 'workspace.forbidden' },
      ],
    });
    expect(JSON.stringify(hidden)).not.toContain('Khách liên quan');
    expect(JSON.stringify(hidden)).not.toContain(foreign.contactId);
    expect(
      await read(owner, [
        {
          name: 'contacts.list_contacts',
          input: { ids: [foreign.contactId, crypto.randomUUID()] },
        },
        {
          name: 'tasks.list_tasks',
          input: { ...input, select: ['workspace_id'] },
        },
        { name: 'tasks.list_tasks', input: { ids: [] } },
      ]),
    ).toEqual({
      results: [
        { ok: true, data: { items: [], nextCursor: null } },
        // C05-S02 AC7: expose only invalid field paths, never input values.
        { ok: false, code: 'query.invalid_input', paths: ['select.0'] },
        { ok: false, code: 'query.invalid_input', paths: ['ids'] },
      ],
    });
    expect(
      await read({ ...owner, permissions: new Set() }, [
        { name: 'tasks.list_tasks', input },
      ]),
    ).toEqual({ results: [{ ok: false, code: 'workspace.forbidden' }] });
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect(await read(owner, [{ name: 'tasks.list_tasks', input }])).toEqual({
      results: [{ ok: false, code: 'query.unavailable' }],
    });
  });
  it('creates, changes and clears one contact through drafts, journals links and retains them across disable/enable (AC1,4,6)', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const a = await contact(id);
    const b = await contact(id);
    const assignee = (
      await sql<{
        id: string;
      }>`select id from identity.member where workspace_id=${id} and account_id=${accountId}`.execute(
        admin,
      )
    ).rows[0]?.id;
    if (!assignee) throw new Error('member fixture failed');
    const proposed = await bus.dryRun(
      batch(id, owner, [
        {
          name: 'tasks.create_task',
          input: {
            title: 'Gọi lại',
            contactId: a.contactId,
            assigneeMemberId: assignee,
          },
        },
      ]),
    );
    expect(proposed.status).toBe('draft');
    expect(await rows(id)).toEqual([]);
    const created = await bus.applyChangeSet(
      id,
      owner,
      (proposed as ChangeSet).id,
    );
    if (created.status !== 'applied') throw new Error('create failed');
    const taskId = (created.outputs[0] as { taskId: string }).taskId;
    expect(await linked(id, taskId)).toEqual({
      contact_id: a.contactId,
      assignee_member_id: assignee,
    });
    const changed = await run(id, 'tasks.update_task', {
      taskId,
      contactId: b.contactId,
    });
    if (changed.status !== 'applied') throw new Error('update failed');
    const history = await sql<{
      before: unknown;
      after: unknown;
    }>`select before,after from platform.audit_change where workspace_id=${id} and table_name='tasks.task' and command_run_id=${changed.runId}`.execute(
      admin,
    );
    expect(JSON.stringify(history.rows)).toContain(b.contactId);
    expect(
      await run(id, 'platform.uninstall_module', { moduleId: 'tasks' }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(id, 'platform.install_module', {
        moduleId: 'tasks',
        version: tasksManifest.version,
      }),
    ).toMatchObject({ status: 'applied' });
    expect(await linked(id, taskId)).toEqual({
      contact_id: b.contactId,
      assignee_member_id: assignee,
    });
    expect(
      await run(id, 'tasks.update_task', { taskId, contactId: null }),
    ).toMatchObject({ status: 'applied' });
    expect((await linked(id, taskId))?.contact_id).toBeNull();
  });
  it('rejects missing and foreign contacts identically and requires view permission only when attaching (AC2,3,7)', async () => {
    const a = await workspace();
    const b = await workspace();
    const local = await contact(a);
    const foreign = await contact(b);
    const { taskId } = await create(a);
    for (const contactId of [crypto.randomUUID(), foreign.contactId]) {
      const before = await footprint(a);
      for (const name of ['tasks.create_task', 'tasks.update_task'])
        expect(
          await run(
            a,
            name,
            name.endsWith('create_task')
              ? { title: 'Gọi', contactId }
              : { taskId, contactId },
          ),
        ).toMatchObject({
          status: 'rejected',
          code: 'tasks.contact_unavailable',
          details: { paths: ['contactId'] },
        });
      expect(await footprint(a)).toEqual(before);
    }
    const owner = await actorFor(a);
    const restricted = {
      ...owner,
      permissions: new Set(
        [...owner.permissions].filter((p) => p !== 'contacts.view_contacts'),
      ),
    };
    expect(
      await run(
        a,
        'tasks.update_task',
        { taskId, contactId: local.contactId },
        restricted,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(
      await run(a, 'tasks.update_task', { taskId, contactId: local.contactId }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(
        a,
        'tasks.update_task',
        { taskId, title: 'Đổi tiêu đề' },
        restricted,
      ),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(
        a,
        'tasks.update_task',
        { taskId, contactId: null },
        restricted,
      ),
    ).toMatchObject({ status: 'applied' });
  });
  it('blocks contact creation undo while tasks are linked even when disabled, permits it after unlinking and revalidates stale drafts and undo (AC4,5)', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const c = await contact(id);
    const made = await run(id, 'tasks.create_task', {
      title: 'Gọi',
      contactId: c.contactId,
    });
    if (made.status !== 'applied') throw new Error('task fixture failed');
    const taskId = (made.outputs[0] as { taskId: string }).taskId;
    for (const disabled of [false, true]) {
      if (disabled)
        await run(id, 'platform.uninstall_module', { moduleId: 'tasks' });
      expect(await bus.undo(id, owner, c.runId)).toMatchObject({
        status: 'rejected',
        code: 'contacts.contact_in_use',
        details: { referencedBy: ['tasks.task'] },
      });
    }
    await run(id, 'platform.install_module', {
      moduleId: 'tasks',
      version: tasksManifest.version,
    });
    const cleared = await run(id, 'tasks.update_task', {
      taskId,
      contactId: null,
    });
    if (cleared.status !== 'applied') throw new Error('clear failed');
    const stale = (await bus.dryRun(
      batch(id, owner, [
        {
          name: 'tasks.update_task',
          input: { taskId, contactId: c.contactId },
        },
      ]),
    )) as ChangeSet;
    const undo = (await bus.undo(id, owner, c.runId)) as ChangeSet;
    expect(await bus.applyChangeSet(id, owner, undo.id)).toMatchObject({
      status: 'applied',
    });
    expect(await bus.applyChangeSet(id, owner, stale.id)).toMatchObject({
      status: 'rejected',
      code: 'tasks.contact_unavailable',
    });
    expect(await bus.undo(id, owner, cleared.runId)).toMatchObject({
      status: 'rejected',
      code: 'tasks.contact_unavailable',
    });
    expect((await linked(id, taskId))?.contact_id).toBeNull();
  });
});

describe('C06-S03 assignments', () => {
  async function member(id: string, account = accountId) {
    const result = await sql<{
      id: string;
    }>`select id from identity.member where workspace_id=${id} and account_id=${account}`.execute(
      admin,
    );
    const found = result.rows[0];
    if (!found) throw new Error('member fixture missing');
    return found.id;
  }
  async function staff(id: string) {
    const memberId = crypto.randomUUID();
    await admin.transaction().execute(async (db) => {
      await sql`alter table identity.member disable trigger require_command`.execute(
        db,
      );
      await sql`alter table identity.member disable trigger capture_change`.execute(
        db,
      );
      await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${id},${memberId},${otherId},'staff@example.test','staff')`.execute(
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
    return memberId;
  }
  async function assigned(id: string, taskId: string) {
    return (
      await sql<{
        assignee_member_id: string | null;
        status: string;
      }>`select assignee_member_id,status from tasks.task where workspace_id=${id} and id=${taskId}`.execute(
        admin,
      )
    ).rows[0];
  }
  it('validates create/update/assign, previews without writes and emits only identifiers (AC1,4,6,7)', async () => {
    const id = await workspace();
    const owner = await member(id);
    const employee = await staff(id);
    const actor = {
      ...(await actorFor(id, 'staff', otherId)),
      permissions: new Set(['tasks.edit_tasks', 'identity.view_members']),
    };
    const draft = await bus.dryRun(
      batch(id, actor, [
        {
          name: 'tasks.create_task',
          input: { title: 'Private title', assigneeMemberId: owner },
        },
      ]),
    );
    expect(draft.status).toBe('draft');
    expect(await rows(id)).toEqual([]);
    const created = await bus.applyChangeSet(
      id,
      actor,
      (draft as ChangeSet).id,
    );
    expect(created.status).toBe('applied');
    if (created.status !== 'applied') throw new Error('create failed');
    const taskId = (created.outputs[0] as { taskId: string }).taskId;
    expect(await assigned(id, taskId)).toEqual({
      assignee_member_id: owner,
      status: 'todo',
    });
    expect(
      await run(
        id,
        'tasks.update_task',
        { taskId, assigneeMemberId: employee },
        actor,
      ),
    ).toMatchObject({ status: 'applied' });
    const removed = await run(
      id,
      'tasks.assign_task',
      { taskId, assigneeMemberId: null },
      actor,
    );
    expect(removed.status).toBe('applied');
    expect((await assigned(id, taskId))?.assignee_member_id).toBeNull();
    const events = await sql<{
      payload: unknown;
    }>`select payload from platform.outbox_event where workspace_id=${id} and type='tasks.task_assigned'`.execute(
      admin,
    );
    expect(events.rows.map((r) => r.payload)).toEqual([
      { taskId, oldAssigneeMemberId: null, assigneeMemberId: owner },
      { taskId, oldAssigneeMemberId: owner, assigneeMemberId: employee },
      { taskId, oldAssigneeMemberId: employee, assigneeMemberId: null },
    ]);
    const changes = await sql<{
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>`select before,after from platform.audit_change where workspace_id=${id} and table_name='tasks.task' order by sequence`.execute(
      admin,
    );
    expect(changes.rows.at(-1)?.before.assignee_member_id).toBe(employee);
    expect(changes.rows.at(-1)?.after.assignee_member_id).toBeNull();
    expect(JSON.stringify(changes.rows)).not.toContain('Private title');
  });
  it('uses one rejection for absent, foreign, invited and removed members without writes (AC2,6)', async () => {
    const id = await workspace();
    const foreign = await workspace(true, otherId);
    const removed = await staff(id);
    expect(
      await run(id, 'identity.remove_member', { memberId: removed }),
    ).toMatchObject({ status: 'applied' });
    const { taskId } = await create(id);
    const invitation = await run(id, 'identity.invite_member', {
      email: 'pending@example.test',
      role: 'staff',
    });
    if (invitation.status !== 'applied') throw new Error('invite failed');
    const invitationId = (invitation.outputs[0] as { invitationId: string })
      .invitationId;
    const before = await footprint(id);
    for (const assigneeMemberId of [
      crypto.randomUUID(),
      await member(foreign, otherId),
      removed,
      invitationId,
    ]) {
      for (const [name, input] of [
        ['tasks.create_task', { title: 'X', assigneeMemberId }],
        ['tasks.update_task', { taskId, assigneeMemberId }],
        ['tasks.assign_task', { taskId, assigneeMemberId }],
      ] as const)
        expect(await run(id, name, input)).toMatchObject({
          status: 'rejected',
          code: 'tasks.assignee_unavailable',
          details: { paths: ['assigneeMemberId'] },
        });
    }
    expect(await footprint(id)).toEqual(before);
    const actor = await actorFor(id);
    const ids = [
      await member(id),
      removed,
      await member(foreign, otherId),
      invitationId,
    ];
    const resolved = await tenancy.withWorkspace(id, actor, (db) =>
      resolveMembers.execute({ actor, db, workspaceId: id }, { ids }),
    );
    expect(resolved.items).toEqual(
      expect.arrayContaining([
        { id: removed, active: false },
        { id: ids[0], active: true },
      ]),
    );
    expect(resolved.items).toHaveLength(2);
    await expect(
      tenancy.withWorkspace(id, actor, (db) =>
        resolveMembers.execute({ actor, db, workspaceId: id }, { ids: [] }),
      ),
    ).rejects.toThrow();
    expect(
      await run(
        id,
        'tasks.assign_task',
        { taskId, assigneeMemberId: await member(id) },
        { ...actor, permissions: new Set(['tasks.edit_tasks']) },
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  });
  it('retains removed assignee, allows unrelated edits and reassignment, revalidates undo and stale drafts (AC3,5)', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const employee = await staff(id);
    const { taskId } = await create(id);
    await run(id, 'tasks.assign_task', { taskId, assigneeMemberId: employee });
    const clear = await run(id, 'tasks.assign_task', {
      taskId,
      assigneeMemberId: null,
    });
    if (clear.status !== 'applied') throw new Error('clear failed');
    const undo = (await bus.undo(id, owner, clear.runId)) as ChangeSet;
    expect(undo.status).toBe('draft');
    expect(await bus.applyChangeSet(id, owner, undo.id)).toMatchObject({
      status: 'applied',
    });
    const stale = (await bus.dryRun(
      batch(id, owner, [
        {
          name: 'tasks.create_task',
          input: { title: 'X', assigneeMemberId: employee },
        },
      ]),
    )) as ChangeSet;
    await run(id, 'identity.remove_member', { memberId: employee });
    expect(await assigned(id, taskId)).toEqual({
      assignee_member_id: employee,
      status: 'todo',
    });
    expect(
      await tenancy.withWorkspace(id, owner, (db) =>
        resolveMembers.execute(
          { actor: owner, db, workspaceId: id },
          { ids: [employee] },
        ),
      ),
    ).toEqual({ items: [{ id: employee, active: false }] });
    expect(
      await run(id, 'tasks.update_task', { taskId, title: 'Renamed' }),
    ).toMatchObject({ status: 'applied' });
    expect(await bus.applyChangeSet(id, owner, stale.id)).toMatchObject({
      status: 'rejected',
      code: 'tasks.assignee_unavailable',
    });
    const reassigned = await run(id, 'tasks.assign_task', {
      taskId,
      assigneeMemberId: await member(id),
    });
    if (reassigned.status !== 'applied') throw new Error('assign failed');
    expect(await bus.undo(id, owner, reassigned.runId)).toMatchObject({
      status: 'rejected',
      code: 'tasks.assignee_unavailable',
    });
    const clearAgain = await run(id, 'tasks.assign_task', {
      taskId,
      assigneeMemberId: null,
    });
    if (clearAgain.status !== 'applied') throw new Error('clear failed');
    await run(id, 'tasks.update_task', { taskId, note: 'Later' });
    expect(await bus.undo(id, owner, clearAgain.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
    });
  });
});

async function actorFor(
  workspaceId: string,
  role: 'owner' | 'staff' = 'owner',
  userId = accountId,
): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId: userId,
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
): CommandBatch {
  return {
    workspaceId,
    actor,
    source: { kind: 'admin' },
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
async function workspace(install = true, userId = accountId) {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: {
        kind: 'account',
        accountId: userId,
        email: 'owner@example.test',
      },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Shop' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  if (install)
    expect(
      await run(
        id,
        'platform.install_module',
        { moduleId: 'tasks', version: tasksManifest.version },
        await actorFor(id, 'owner', userId),
      ),
    ).toMatchObject({ status: 'applied' });
  return id;
}
async function create(id: string) {
  const result = await run(id, 'tasks.create_task', personal);
  if (result.status !== 'applied') throw new Error(`create: ${result.status}`);
  return {
    taskId: (result.outputs[0] as { taskId: string }).taskId,
    runId: result.runId,
  };
}
async function rows(id: string) {
  return (
    await sql<{
      id: string;
      title: string;
      note: string | null;
      due_date: string | null;
      status: string;
      revision: number;
    }>`select id,title,note,due_date::text,status,revision from tasks.task where workspace_id=${id} order by id`.execute(
      admin,
    )
  ).rows;
}
async function footprint(id: string) {
  const counts: Record<string, number> = {};
  for (const table of [
    'tasks.task_snapshot',
    'platform.audit_change',
    'platform.outbox_event',
  ])
    counts[table] = Number(
      (
        await sql<{
          n: string;
        }>`select count(*) as n from ${sql.table(table)} where workspace_id=${id}`.execute(
          admin,
        )
      ).rows[0]?.n,
    );
  return { rows: await rows(id), counts };
}

describe('C06-S02 task commands on Postgres', () => {
  it('deploys matching RLS metadata, date types and draft-only agent tools', async () => {
    expect(await inspectModuleContract(admin, tasksManifest)).toEqual([]);
    await assertModuleTypes(
      admin,
      'tasks',
      await readFile(
        new URL(
          '../../packages/modules/tasks/src/database.ts',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    expect(tasksManifest.dependsOn).toEqual({ contacts: '^1.0.0' });
    for (const field of ['title', 'note'] as const) {
      expect(tasksManifest.tables.task.columns[field].pii).toBe(true);
      expect(tasksManifest.tables.task_snapshot.columns[field].pii).toBe(true);
    }
    expect(registry.tools('tasks')).toEqual(
      [
        'tasks.create_task',
        'tasks.update_task',
        'tasks.change_task_status',
        'tasks.assign_task',
      ]
        .map((use) => ({ use, risk: 'write' }))
        .concat([
          { use: 'tasks.list_tasks', risk: 'read' },
          { use: 'tasks.list_contact_tasks', risk: 'read' },
        ]),
    );
    expect(
      tasksManifest.commands
        .filter((c) => c.visibility === 'public')
        .every((c) => c.agent === 'propose'),
    ).toBe(true);
    expect(tasksManifest.tables.task.columns.due_date.kind).toBe('date');
    const type = await sql<{
      t: string;
    }>`select data_type as t from information_schema.columns where table_schema='tasks' and table_name='task' and column_name='due_date'`.execute(
      admin,
    );
    expect(type.rows[0]?.t).toBe('date');
  });
  it('previews dependency install, blocks disabling contacts, and previews creation without writes (AC1,7)', async () => {
    const id = await workspace(false);
    const actor = await actorFor(id);
    const draft = await bus.dryRun(
      batch(id, actor, [
        {
          name: 'platform.install_module',
          input: { moduleId: 'tasks', version: tasksManifest.version },
        },
      ]),
    );
    expect(draft.status).toBe('draft');
    expect(JSON.stringify(draft)).toContain('contacts');
    expect(JSON.stringify(draft)).toContain('tasks');
    expect(
      await bus.applyChangeSet(id, actor, (draft as ChangeSet).id),
    ).toMatchObject({ status: 'applied' });
    const owner = await actorFor(id);
    const disabled = await bus.dryRun(
      batch(id, owner, [
        { name: 'platform.uninstall_module', input: { moduleId: 'contacts' } },
      ]),
    );
    expect(disabled).toMatchObject({
      status: 'draft',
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
    const before = await footprint(id);
    const createDraft = await bus.dryRun(
      batch(id, owner, [{ name: 'tasks.create_task', input: personal }]),
    );
    expect(createDraft.status).toBe('draft');
    expect(await footprint(id)).toEqual(before);
    expect(
      await bus.applyChangeSet(id, owner, (createDraft as ChangeSet).id),
    ).toMatchObject({ status: 'applied' });
    expect(await rows(id)).toEqual([
      expect.objectContaining({
        title: personal.title,
        note: personal.note,
        due_date: personal.dueDate,
        status: 'todo',
        revision: 1,
      }),
    ]);
    const optional = await run(id, 'tasks.create_task', { title: 'Không hạn' });
    expect(optional.status).toBe('applied');
    expect(await rows(id)).toContainEqual(
      expect.objectContaining({
        title: 'Không hạn',
        due_date: null,
        note: null,
      }),
    );
  });
  it('applies each allowed transition and rejects all other transitions without writes (AC2,3)', async () => {
    const allowed: Record<string, readonly string[]> = {
      todo: ['doing', 'done', 'cancelled'],
      doing: ['done', 'cancelled'],
      done: ['todo'],
      cancelled: ['todo'],
    };
    for (const from of Object.keys(allowed))
      for (const to of Object.keys(allowed)) {
        const id = await workspace();
        const { taskId } = await create(id);
        if (from !== 'todo')
          expect(
            await run(id, 'tasks.change_task_status', { taskId, status: from }),
          ).toMatchObject({ status: 'applied' });
        const before = await footprint(id);
        const result = await run(id, 'tasks.change_task_status', {
          taskId,
          status: to,
        });
        if (!allowed[from]?.includes(to)) {
          expect(result).toMatchObject({
            status: 'rejected',
            code: 'tasks.transition_not_allowed',
          });
          expect(await footprint(id)).toEqual(before);
        } else {
          expect(result.status).toBe('applied');
          if (result.status !== 'applied') throw new Error('transition failed');
          const events = await sql<{
            type: string;
            payload: unknown;
          }>`select type,payload from platform.outbox_event where workspace_id=${id} and command_run_id=${result.runId}`.execute(
            admin,
          );
          expect(events.rows).toEqual([
            {
              type: 'tasks.task_status_changed',
              payload: { taskId, oldStatus: from, newStatus: to },
            },
          ]);
          expect((await rows(id))[0]?.status).toBe(to);
        }
      }
  });
  it('rejects invalid fields with paths and no writes, accepts past/leap dates and clears optional values (AC4,5)', async () => {
    const id = await workspace();
    const { taskId } = await create(id);
    for (const fields of [
      { title: '' },
      { title: '   ' },
      { title: 'x'.repeat(201) },
      { note: 'x'.repeat(5001) },
      { dueDate: '2026-02-31' },
      { dueDate: '2026-02-29' },
    ]) {
      for (const name of ['tasks.create_task', 'tasks.update_task']) {
        const before = await footprint(id);
        const input =
          name === 'tasks.create_task'
            ? { title: 'Việc', ...fields }
            : { taskId, ...fields };
        expect(await run(id, name, input)).toMatchObject({
          status: 'rejected',
          details: { paths: [Object.keys(fields)[0]] },
        });
        expect(await footprint(id)).toEqual(before);
      }
    }
    expect(
      await run(id, 'tasks.update_task', {
        taskId,
        title: 'Đã gọi',
        note: null,
        dueDate: '1999-01-01',
      }),
    ).toMatchObject({ status: 'applied' });
    expect((await rows(id))[0]).toMatchObject({
      title: 'Đã gọi',
      due_date: '1999-01-01',
      note: null,
    });
    expect(
      await run(id, 'tasks.update_task', { taskId, dueDate: null }),
    ).toMatchObject({ status: 'applied' });
    expect((await rows(id))[0]?.due_date).toBeNull();
  });
  it('undoes create/edit/status and refuses an undo after a later change (AC6)', async () => {
    for (const name of ['create', 'update', 'status']) {
      const id = await workspace();
      const owner = await actorFor(id);
      const initial = await create(id);
      let result: ApplyResult | { status: 'applied'; runId: string } = {
        status: 'applied',
        runId: initial.runId,
      };
      if (name === 'update')
        result = await run(id, 'tasks.update_task', {
          taskId: initial.taskId,
          title: 'Đổi',
          note: null,
          dueDate: null,
        });
      if (name === 'status')
        result = await run(id, 'tasks.change_task_status', {
          taskId: initial.taskId,
          status: 'done',
        });
      if (result.status !== 'applied') throw new Error('mutation failed');
      const undo = (await bus.undo(id, owner, result.runId)) as ChangeSet;
      expect(undo.status).toBe('draft');
      const undone = await bus.applyChangeSet(id, owner, undo.id);
      expect(undone.status).toBe('applied');
      if (name === 'create') expect(await rows(id)).toEqual([]);
      else
        expect((await rows(id))[0]).toMatchObject({
          title: personal.title,
          note: personal.note,
          due_date: personal.dueDate,
          status: 'todo',
          revision: 3,
        });
      if (undone.status !== 'applied') throw new Error('undo failed');
      const redo = (await bus.undo(id, owner, undone.runId)) as ChangeSet;
      expect(await bus.applyChangeSet(id, owner, redo.id)).toMatchObject({
        status: 'applied',
      });
      const fresh = await create(id);
      const mutation =
        name === 'create'
          ? { status: 'applied', runId: fresh.runId }
          : await run(
              id,
              name === 'update'
                ? 'tasks.update_task'
                : 'tasks.change_task_status',
              name === 'update'
                ? { taskId: fresh.taskId, note: 'Đổi' }
                : { taskId: fresh.taskId, status: 'done' },
            );
      if (mutation.status !== 'applied' || !('runId' in mutation))
        throw new Error('mutation failed');
      await run(id, 'tasks.update_task', {
        taskId: fresh.taskId,
        title: 'Đổi tiếp',
      });
      const before = await footprint(id);
      expect(await bus.undo(id, owner, mutation.runId)).toMatchObject({
        status: 'rejected',
        code: 'command.undo_conflict',
      });
      expect(await footprint(id)).toEqual(before);
    }
  });
  it('enforces permissions, membership, workspace RLS and module gates for every public write (AC8)', async () => {
    const a = await workspace();
    const b = await workspace(true, otherId);
    const { taskId } = await create(a);
    await run(a, 'tasks.update_task', { taskId, note: 'Sửa' });
    const commands = [
      { name: 'tasks.create_task', input: personal },
      { name: 'tasks.update_task', input: { taskId, note: 'X' } },
      { name: 'tasks.change_task_status', input: { taskId, status: 'done' } },
    ];
    const owner = await actorFor(a);
    const before = await footprint(a);
    for (const c of commands)
      expect(
        await run(a, c.name, c.input, { ...owner, permissions: new Set() }),
      ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    const ownerB = await actorFor(b, 'owner', otherId);
    for (const c of commands.slice(1))
      expect(await run(b, c.name, c.input, ownerB)).toMatchObject({
        status: 'rejected',
        code: 'tasks.task_not_found',
      });
    const visible = await tenancy.withWorkspace(b, ownerB, async (tx) => ({
      tasks: (await sql`select * from tasks.task`.execute(tx)).rows,
      snapshots: (await sql`select * from tasks.task_snapshot`.execute(tx))
        .rows,
    }));
    expect(visible).toEqual({ tasks: [], snapshots: [] });
    const membership = createWorkspaceAccess(tenancy);
    const routes = workspaceCommandRoutes({
      bus,
      resolveActor: async (_req, id) => {
        const member = await membership.membership(otherId, id);
        return member?.status === 'active' ? member.actor : null;
      },
    });
    for (const path of ['commands', 'commands/dry-run'])
      for (const c of commands)
        expect(
          (
            await routes.request(`/api/w/${a}/${path}`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                commands: [c],
                idempotencyKey: crypto.randomUUID(),
              }),
            })
          ).status,
        ).toBe(404);
    expect(await footprint(a)).toEqual(before);
    expect(
      await run(a, 'tasks.revert_task_creation', { taskId }),
    ).toMatchObject({ status: 'rejected', code: 'command.not_available' });
    const missing = await workspace(false);
    const staleOwner = {
      ...(await actorFor(missing)),
      permissions: owner.permissions,
    };
    for (const c of commands)
      expect(await run(missing, c.name, c.input, staleOwner)).toMatchObject({
        status: 'rejected',
        code: 'platform.module_unavailable',
      });
    expect(
      await run(a, 'platform.uninstall_module', { moduleId: 'tasks' }),
    ).toMatchObject({ status: 'applied' });
    const disabled = await footprint(a);
    for (const c of commands)
      expect(await run(a, c.name, c.input, owner)).toMatchObject({
        status: 'rejected',
        code: 'platform.module_unavailable',
      });
    expect(await footprint(a)).toEqual(disabled);
    expect(
      await run(a, 'platform.install_module', {
        moduleId: 'tasks',
        version: tasksManifest.version,
      }),
    ).toMatchObject({ status: 'applied' });
    expect((await rows(a))[0]?.id).toBe(taskId);
  });
  it('lets agents propose every public write but prevents direct application', async () => {
    const id = await workspace();
    const { taskId } = await create(id);
    const owner = await actorFor(id);
    const agent: UserActor = {
      ...owner,
      via: {
        kind: 'agent',
        agentRunId: crypto.randomUUID(),
        conversationId: crypto.randomUUID(),
      },
    };
    const before = await footprint(id);
    for (const command of [
      { name: 'tasks.create_task', input: personal },
      { name: 'tasks.update_task', input: { taskId, note: 'Đổi' } },
      { name: 'tasks.change_task_status', input: { taskId, status: 'done' } },
    ]) {
      const request = {
        ...batch(id, agent, [command]),
        source: { kind: 'agent' as const },
      };
      expect(await bus.forAgent().dryRun(request)).toMatchObject({
        status: 'draft',
        preview: { results: [{ ok: true }] },
      });
      expect(await bus.applyDirect(request)).toMatchObject({
        status: 'rejected',
        code: 'command.agent_cannot_apply',
      });
    }
    expect(await footprint(id)).toEqual(before);
  });
  it('journals and emits only safe fields, never personal text in logs (AC1,8)', async () => {
    const id = await workspace();
    const { taskId, runId } = await create(id);
    await run(id, 'tasks.update_task', { taskId, note: personal.note });
    const events = await sql<{
      type: string;
      payload: unknown;
    }>`select type,payload from platform.outbox_event where workspace_id=${id} and command_run_id=${runId}`.execute(
      admin,
    );
    expect(events.rows).toEqual([
      { type: 'tasks.task_created', payload: { taskId } },
    ]);
    const journal =
      await sql`select input,output from platform.command_run_item where workspace_id=${id}`.execute(
        admin,
      );
    const audit =
      await sql`select before,after from platform.audit_change where workspace_id=${id}`.execute(
        admin,
      );
    const allEvents =
      await sql`select payload from platform.outbox_event where workspace_id=${id}`.execute(
        admin,
      );
    const serialized = JSON.stringify([
      journal.rows,
      audit.rows,
      allEvents.rows,
      logged,
    ]);
    for (const value of [personal.title, personal.note, '0912345678'])
      expect(serialized).not.toContain(value);
    expect(audit.rows.length).toBeGreaterThan(0);
  });
});
