// C05-S18: editing one cell = the edit form with one input (ADR-024 §1, §7).
// Metadata conditions on the shipped Liên hệ/Công việc manifests, then what a
// cell save does through the HTTP command route and the real command layer
// on Postgres: one input, one run per key, undo, undo after a later edit,
// last writer wins, the one-row re-read, and workspace isolation.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommandBus } from '../../packages/platform/command/index.js';
import type { UserActor } from '../../packages/sdk/src/command.js';
import { defineCommand } from '../../packages/sdk/src/command.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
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
import { cellEditing } from '../../apps/admin/src/cell-edit.js';

describe('cell editing metadata (ADR-024 §1 conditions 2–5)', () => {
  const owner = {
    kind: 'user' as const,
    accountId: crypto.randomUUID(),
    role: 'owner' as const,
    permissions: new Set(
      [contactsManifest, tasksManifest].flatMap((manifest) =>
        manifest.permissions.map((permission) => permission.key),
      ),
    ),
  };
  const project = (actor: typeof owner) =>
    workspaceSchemaOutput.parse(
      workspaceSchema([contactsManifest, tasksManifest], actor),
    );

  it('marks the Liên hệ and Công việc edit forms undoable, on the list query', () => {
    for (const module of project(owner).modules) {
      const list = module.views.find((view) => view.kind === 'list');
      const edit = module.views.find((view) => view.formMode === 'edit');
      const create = module.views.find((view) => view.formMode === 'create');
      expect(edit?.form?.undoable).toBe(true);
      expect(create?.form?.undoable).toBeUndefined();
      if (!list) throw new Error('list view');
      const editing = cellEditing(list, list.columns ?? [], edit, true);
      expect(editing).toBeDefined();
      // Status of a task is not in the edit form: read-only on the grid.
      expect([...(editing?.fields.keys() ?? [])]).toEqual(
        module.id === 'contacts'
          ? ['name', 'phone', 'email']
          : ['title', 'due_date', 'assignee_member_id', 'contact_id'],
      );
    }
  });

  it('drops the edit form, and so every editable cell, without the edit key', () => {
    const viewer = {
      ...owner,
      permissions: new Set(
        [...owner.permissions].filter((key) => !key.includes('edit')),
      ),
    };
    for (const module of project(viewer).modules) {
      const list = module.views.find((view) => view.kind === 'list');
      const edit = module.views.find((view) => view.formMode === 'edit');
      expect(edit).toBeUndefined();
      if (list)
        expect(
          cellEditing(list, list.columns ?? [], edit, true),
        ).toBeUndefined();
    }
  });

  it('leaves out undoable when the command has no command inverse', () => {
    const command = defineCommand({
      name: 'sample.update_record',
      permission: 'sample.edit',
      input: z.strictObject({
        recordId: z.uuid(),
        name: z.string().optional(),
      }),
      output: z.object({ recordId: z.uuid() }),
      sources: ['admin'],
      visibility: 'public',
      agent: 'propose',
      risk: 'write',
      emits: [],
      inverse: { kind: 'none', reason: 'fixture' },
      handler: () => Promise.resolve({ recordId: crypto.randomUUID() }),
    });
    const module = defineModule({
      id: 'sample',
      version: '1.0.0',
      labelKey: 'admin.list',
      dependsOn: {},
      permissions: ['view', 'edit'].map((key) => ({
        key: `sample.${key}`,
        labelKey: 'admin.list',
      })),
      tables: {
        record: {
          labelKey: 'admin.demo.records',
          titleField: 'name',
          columns: {
            id: { kind: 'id' },
            name: { kind: 'text', labelKey: 'admin.demo.name' },
          },
        },
      },
      queries: [
        defineCollectionQuery({
          name: 'sample.records',
          entity: 'sample.record',
          permission: 'sample.view',
          fields: ['name'],
          filters: [],
        }),
      ],
      commands: [command],
      events: [],
      migrations: './migrations',
      admin: {
        views: [
          {
            entity: 'sample.record',
            kind: 'list',
            permission: 'sample.view',
            query: 'sample.records',
            columns: ['name'],
          },
          {
            entity: 'sample.record',
            kind: 'form',
            permission: 'sample.view',
            command: 'sample.update_record',
            query: 'sample.records',
            fields: ['name'],
            form: {
              mode: 'edit',
              bindings: { name: 'name' },
              idInput: 'recordId',
              idOutput: 'recordId',
            },
          },
        ],
      },
    });
    const views =
      workspaceSchemaOutput.parse(
        workspaceSchema([module], {
          ...owner,
          permissions: new Set(['sample.view', 'sample.edit']),
        }),
      ).modules[0]?.views ?? [];
    const edit = views.find((view) => view.formMode === 'edit');
    const list = views.find((view) => view.kind === 'list');
    expect(edit?.form).toBeDefined();
    expect(edit?.form?.undoable).toBeUndefined();
    if (!list) throw new Error('list view');
    expect(cellEditing(list, list.columns ?? [], edit, true)).toBeUndefined();
  });
});

const PII = ['Nguyễn Thị Ô', '0912345670', 'o.cell@example.test'];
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
const staffAccount = crypto.randomUUID();
const actors = new Map<string, UserActor>();

describe('cell saves through the command layer (Postgres)', () => {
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
      deployment: { registry, build: 'cell-edit-test', actor: 'test' },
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
      [ownerAccount, 'owner.cell@example.test'],
      [otherAccount, 'other.cell@example.test'],
      [staffAccount, 'staff.cell@example.test'],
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
    role: 'owner' | 'staff',
    accountId: string,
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
        actor: { kind: 'account', accountId, email: 'owner.cell@example.test' },
        source: { kind: 'admin' },
        commands: [
          { name: 'identity.create_workspace', input: { name: 'Shop ô' } },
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

  /** A second person with the edit key (member row added as in tasks.test). */
  async function staffWithEdit(workspaceId: string): Promise<UserActor> {
    await admin.transaction().execute(async (db) => {
      await sql`alter table identity.member disable trigger require_command`.execute(
        db,
      );
      await sql`alter table identity.member disable trigger capture_change`.execute(
        db,
      );
      await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${workspaceId},${crypto.randomUUID()},${staffAccount},'staff.cell@example.test','staff')`.execute(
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
    return {
      ...(await actorFor(workspaceId, 'staff', staffAccount)),
      permissions: new Set([
        'contacts.view_contacts',
        'contacts.edit_contacts',
      ]),
    };
  }

  function routes(actor: (workspaceId: string) => UserActor | null) {
    return workspaceCommandRoutes({
      bus: {
        applyDirect: (input) => bus.applyDirect(input),
        undo: (...args) => bus.undo(...args),
        applyChangeSet: (...args) => bus.applyChangeSet(...args),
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
    return (await response.json()) as Record<string, unknown> & {
      status: string;
      runId?: string;
      code?: string;
      outputs?: { contactId?: string; taskId?: string }[];
    };
  }
  /** What the toast does: undo, then apply the inverse draft. */
  async function undo(workspaceId: string, runId: string, route = owner) {
    const first = (await (
      await route.request(`/api/w/${workspaceId}/runs/${runId}/undo`, {
        method: 'POST',
      })
    ).json()) as { status: string; id?: string; code?: string };
    if (first.status !== 'draft' || !first.id) return first;
    return (await (
      await route.request(
        `/api/w/${workspaceId}/changesets/${first.id}/apply`,
        { method: 'POST' },
      )
    ).json()) as { status: string; code?: string };
  }
  async function contact(workspaceId: string, id: string) {
    return (
      await sql<{
        name: string;
        phone: string | null;
        email: string | null;
        note: string | null;
      }>`select name, phone, email, note from contacts.contact where workspace_id=${workspaceId} and id=${id}`.execute(
        admin,
      )
    ).rows[0];
  }
  async function runs(workspaceId: string, name: string) {
    return (
      await sql<{
        id: string;
        source: { kind: string };
      }>`select r.id, r.source from platform.command_run r join platform.command_run_item i on i.workspace_id=r.workspace_id and i.command_run_id=r.id and i.depth=0 where r.workspace_id=${workspaceId} and i.name=${name} and r.status='applied' order by r.started_at, r.id`.execute(
        admin,
      )
    ).rows;
  }

  it('saves one input per cell, once per key, and undoes it (AC3)', async () => {
    const ws = await workspace();
    const created = await post(ws, 'contacts.create_contact', {
      name: PII[0],
      phone: PII[1],
      note: 'Giữ nguyên',
    });
    const contactId = created.outputs?.[0]?.contactId ?? '';
    const before = await contact(ws, contactId);
    // Exactly the id and the one input, as the cell sends it.
    const key = crypto.randomUUID();
    const input = { contactId, email: PII[2] };
    const saved = await post(ws, 'contacts.update_contact', input, key);
    expect(saved).toMatchObject({ status: 'applied' });
    // The same key after an unknown outcome is the same run, not a second one.
    expect(await post(ws, 'contacts.update_contact', input, key)).toMatchObject(
      { status: 'applied', runId: saved.runId },
    );
    const edits = await runs(ws, 'contacts.update_contact');
    expect(edits).toEqual([{ id: saved.runId, source: { kind: 'admin' } }]);
    expect(await contact(ws, contactId)).toEqual({ ...before, email: PII[2] });

    expect(await undo(ws, saved.runId ?? '')).toMatchObject({
      status: 'applied',
    });
    expect(await contact(ws, contactId)).toEqual(before);
  });

  it('refuses the undo after the record was edited again, without overwriting (AC6)', async () => {
    const ws = await workspace();
    const created = await post(ws, 'tasks.create_task', { title: 'Gọi lại' });
    const taskId = created.outputs?.[0]?.taskId ?? '';
    const first = await post(ws, 'tasks.update_task', {
      taskId,
      dueDate: '2030-01-02',
    });
    expect(first.status).toBe('applied');
    // Another cell of the same record.
    expect(
      (await post(ws, 'tasks.update_task', { taskId, title: 'Gọi lại sau' }))
        .status,
    ).toBe('applied');
    expect(await undo(ws, first.runId ?? '')).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
    });
    const row = (
      await sql<{
        title: string;
        due_date: string;
      }>`select title, due_date::text as due_date from tasks.task where workspace_id=${ws} and id=${taskId}`.execute(
        admin,
      )
    ).rows[0];
    expect(row).toEqual({ title: 'Gọi lại sau', due_date: '2030-01-02' });
  });

  it('lets the later save of the same cell win; both runs stay in the log (AC7, N48)', async () => {
    const ws = await workspace();
    const second = await staffWithEdit(ws);
    const other = routes(() => second);
    const created = await post(ws, 'contacts.create_contact', {
      name: PII[0],
    });
    const contactId = created.outputs?.[0]?.contactId ?? '';
    const a = await post(ws, 'contacts.update_contact', {
      contactId,
      phone: '0912000001',
    });
    const b = await post(
      ws,
      'contacts.update_contact',
      { contactId, phone: '0912000002' },
      crypto.randomUUID(),
      other,
    );
    expect([a.status, b.status]).toEqual(['applied', 'applied']);
    expect((await contact(ws, contactId))?.phone).toBe('0912000002');
    expect(
      (await runs(ws, 'contacts.update_contact')).map((run) => run.id),
    ).toEqual([a.runId, b.runId]);
    // The later run undoes back to the earlier person's value.
    expect(await undo(ws, b.runId ?? '', other)).toMatchObject({
      status: 'applied',
    });
    expect((await contact(ws, contactId))?.phone).toBe('0912000001');
  });

  it('re-reads only the saved row and tells whether it left the conditions (AC4, AC9)', async () => {
    const ws = await workspace();
    const reader = actors.get(ws);
    if (!reader) throw new Error('actor');
    const id =
      (await post(ws, 'contacts.create_contact', { name: 'Lan Anh' }))
        .outputs?.[0]?.contactId ?? '';
    await post(ws, 'contacts.create_contact', { name: 'Lan Chi' });
    const read = async (q: string) =>
      access.executeQueries(tenancy, ws, reader, [
        {
          name: 'contacts.search_contacts',
          input: { ids: [id], include: { refs: true } },
        },
        {
          name: 'contacts.search_contacts',
          input: { ids: [id], select: ['id'], q },
        },
      ]);
    const inside = await read('lan');
    expect(inside).toMatchObject({
      results: [
        { ok: true, data: { items: [{ id, name: 'Lan Anh' }] } },
        { ok: true, data: { items: [{ id }] } },
      ],
    });
    await post(ws, 'contacts.update_contact', { contactId: id, name: 'Mai' });
    const outside = await read('lan');
    expect(outside).toMatchObject({
      results: [
        { ok: true, data: { items: [{ id, name: 'Mai' }] } },
        { ok: true, data: { items: [] } },
      ],
    });
  });

  it('never saves a cell of another workspace (RLS)', async () => {
    const a = await workspace();
    const b = await workspace(otherAccount);
    const taskId =
      (await post(a, 'tasks.create_task', { title: 'Riêng A' })).outputs?.[0]
        ?.taskId ?? '';
    expect(
      await post(b, 'tasks.update_task', { taskId, title: 'Từ B' }),
    ).toMatchObject({ status: 'rejected' });
    const reader = actors.get(b);
    if (!reader) throw new Error('actor');
    expect(
      await access.executeQueries(tenancy, b, reader, [
        { name: 'tasks.list_tasks', input: { ids: [taskId] } },
      ]),
    ).toMatchObject({ results: [{ ok: true, data: { items: [] } }] });
    const title = (
      await sql<{
        title: string;
      }>`select title from tasks.task where workspace_id=${a} and id=${taskId}`.execute(
        admin,
      )
    ).rows[0]?.title;
    expect(title).toBe('Riêng A');
    for (const value of PII)
      expect(JSON.stringify(logged)).not.toContain(value);
  });
});
