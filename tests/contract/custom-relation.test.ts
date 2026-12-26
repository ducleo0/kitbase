// C16-S04: Relation custom fields on real Postgres with the production
// registry, migrations and modules (ADR-025 §3, §6; ADR-018 §2, §4).
import { readFile } from 'node:fs/promises';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  defineCommand,
  type ApplyResult,
  type ChangeSet,
  type CommandBatch,
  type CommandContext,
  type UserActor,
} from '../../packages/sdk/src/command.js';
import { validateModuleManifest } from '../../packages/sdk/src/module.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createCustomFieldCommands,
  customFieldEvents,
} from '../../packages/platform/fields/commands.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';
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

// Business data: names must never reach logs, rejections or events.
const SECRET_NAME = 'Người giới thiệu bí mật Lân';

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
// Test-only commands that hold their transaction open, or delete without
// asking `ctx.references`: the concurrent and direct paths of ADR-025 §6.
let raw: CommandBus<unknown>;
const ownerAccount = crypto.randomUUID();
const gates = new Map<
  string,
  { reached: () => void; release: Promise<void> }
>();

const contactRow = async (ctx: CommandContext<unknown>, id: string) =>
  (
    await sql<{
      custom: Record<string, unknown>;
    }>`select custom from contacts.contact where workspace_id=${ctx.workspaceId} and id=${id} for update`.execute(
      ctx.db,
    )
  ).rows[0];
const testAttach = defineCommand({
  name: 'contacts.test_attach_and_wait',
  input: z.object({
    contactId: z.uuid(),
    custom: z.record(z.string(), z.unknown()),
    gate: z.string(),
  }),
  output: z.object({}),
  permission: 'contacts.edit_contacts',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  inverse: { kind: 'none', reason: 'test.no_inverse' },
  emits: [],
  handler: async (ctx: CommandContext<unknown>, input) => {
    const row = await contactRow(ctx, input.contactId);
    const custom = await (
      await ctx.customFields('contacts.contact')
    ).write(row?.custom ?? {}, input.custom);
    await sql`update contacts.contact set custom=${JSON.stringify(custom)}::jsonb where workspace_id=${ctx.workspaceId} and id=${input.contactId}`.execute(
      ctx.db,
    );
    const gate = gates.get(input.gate);
    gate?.reached();
    await gate?.release;
    return {};
  },
});
const testDelete = defineCommand({
  ...testAttach,
  name: 'contacts.test_delete_and_wait',
  input: z.object({ contactId: z.uuid(), gate: z.string().optional() }),
  handler: async (ctx: CommandContext<unknown>, input) => {
    await contactRow(ctx, input.contactId);
    await sql`delete from contacts.contact where workspace_id=${ctx.workspaceId} and id=${input.contactId}`.execute(
      ctx.db,
    );
    const gate = input.gate ? gates.get(input.gate) : undefined;
    gate?.reached();
    await gate?.release;
    return {};
  },
});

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
    deployment: { registry, build: 'custom-relation-test', actor: 'test' },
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
  const commands = () => [
    ...workspaceCommands,
    ...createModuleCommands(() => registry),
    ...createCustomFieldCommands(access.activeModules),
    ...productCommands,
  ];
  const events = [
    ...workspaceEvents,
    ...moduleLifecycleEvents,
    ...customFieldEvents,
    ...productEvents,
  ];
  bus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    moduleAccess: access.commandGate,
    commands,
    events,
  });
  raw = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    commands: () => [...commands(), testAttach, testDelete],
    events,
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${ownerAccount},'Owner','owner@example.test',true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actorFor(workspaceId: string): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId: ownerAccount,
    role: 'owner',
    permissions: new Set(),
  };
  return {
    ...probe,
    permissions: resolvePermissions({
      role: 'owner',
      ...(await access.permissionPolicy(tenancy, workspaceId, probe)),
    }),
  };
}
/** Staff (ADR-006): edits tasks; sees contacts only when `contacts` is given. */
const staff = (...extra: string[]): UserActor => ({
  kind: 'user',
  accountId: ownerAccount,
  role: 'staff',
  permissions: new Set(['tasks.view_tasks', 'tasks.edit_tasks', ...extra]),
});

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
  via = bus,
): Promise<ApplyResult> {
  return via.applyDirect(
    batch(workspaceId, actor ?? (await actorFor(workspaceId)), [
      { name, input },
    ]),
  );
}
async function applied<T = Record<string, string>>(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
): Promise<{ runId: string; output: T; outputs: T[] }> {
  const result = await run(workspaceId, name, input, actor);
  if (result.status !== 'applied')
    throw new Error(`${name} failed: ${JSON.stringify(result)}`);
  const outputs = result.outputs as T[];
  return { runId: result.runId, output: outputs[0] as T, outputs };
}
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: {
        kind: 'account',
        accountId: ownerAccount,
        email: 'owner@example.test',
      },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Shop Lân' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  for (const manifest of [contactsManifest, tasksManifest])
    await applied(id, 'platform.install_module', {
      moduleId: manifest.id,
      version: manifest.version,
    });
  return id;
}
async function relation(
  workspaceId: string,
  entity: string,
  target: string,
  multiple: boolean,
  label = multiple ? 'Liên quan' : 'Người giới thiệu',
) {
  const { output } = await applied<{ key: string; fieldId: string }>(
    workspaceId,
    'platform.define_custom_field',
    { entity, label, kind: 'relation', pii: false, target, multiple },
  );
  return output;
}
async function contact(workspaceId: string, name = 'Lân', custom?: unknown) {
  const { runId, output } = await applied<{ contactId: string }>(
    workspaceId,
    'contacts.create_contact',
    { name, ...(custom === undefined ? {} : { custom }) },
  );
  return { runId, id: output.contactId };
}
async function task(workspaceId: string, custom?: unknown) {
  const { runId, output } = await applied<{ taskId: string }>(
    workspaceId,
    'tasks.create_task',
    { title: 'Gọi lại', ...(custom === undefined ? {} : { custom }) },
  );
  return { runId, id: output.taskId };
}
async function stored(workspaceId: string, table: string, id: string) {
  return (
    await sql<{
      custom: Record<string, unknown>;
    }>`select custom from ${sql.table(table)} where workspace_id=${workspaceId} and id=${id}`.execute(
      admin,
    )
  ).rows[0]?.custom;
}
async function exists(workspaceId: string, table: string, id: string) {
  return (
    (
      await sql`select 1 from ${sql.table(table)} where workspace_id=${workspaceId} and id=${id}`.execute(
        admin,
      )
    ).rows.length === 1
  );
}
async function undo(workspaceId: string, runId: string, actor?: UserActor) {
  const as = actor ?? (await actorFor(workspaceId));
  const draft = await bus.undo(workspaceId, as, runId);
  if (draft.status !== 'draft')
    return draft as Exclude<typeof draft, ChangeSet>;
  return bus.applyChangeSet(workspaceId, as, draft.id);
}
const unavailable = (key: string) => ({
  status: 'rejected',
  code: 'command.invalid_input',
  details: {
    paths: [`custom.${key}`],
    fieldCodes: {
      [`custom.${key}`]: 'platform.custom_field.relation_unavailable',
    },
  },
});
type Result =
  | {
      ok: true;
      data: {
        items: (Record<string, unknown> & {
          id: string;
          custom?: Record<string, unknown>;
          refs?: Record<string, unknown>;
        })[];
      };
    }
  | { ok: false; code: string; paths?: string[] };
async function read(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
) {
  const { results } = await access.executeQueries(
    tenancy,
    workspaceId,
    actor ?? (await actorFor(workspaceId)),
    [{ name, input }],
  );
  return results[0] as Result;
}
async function items(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
) {
  const result = await read(workspaceId, name, input, actor);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.data.items;
}
/** Waits until `count` backends of the database are blocked on a lock. */
async function blockedOnLock(count = 1) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const rows =
      await sql`select 1 from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`.execute(
        admin,
      );
    if (rows.rows.length >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('no backend waited on a lock');
}
function gate(name: string) {
  let reached!: () => void;
  let release!: () => void;
  const reachedPromise = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const releasePromise = new Promise<void>((resolve) => {
    release = resolve;
  });
  gates.set(name, { reached, release: releasePromise });
  return { reached: reachedPromise, release };
}

describe('manifest, migration and catalog (AC1, ADR-025 §3.1)', () => {
  const without = (manifest: typeof contactsManifest) => ({
    ...manifest,
    tables: Object.fromEntries(
      Object.entries(manifest.tables).map(([name, table]) => [
        name,
        Object.fromEntries(
          Object.entries(table).filter(([key]) => key !== 'relationTarget'),
        ),
      ]),
    ),
  });

  it('accepts the registration call only for an owned table declaring relationTarget', async () => {
    const source = await readFile(
      new URL(
        '../../packages/modules/contacts/migrations/1008_contact_relation_target.sql',
        import.meta.url,
      ),
      'utf8',
    );
    expect(() => {
      validateModuleMigration(contactsManifest, source);
    }).not.toThrow();
    for (const variant of [
      source.replace("'contacts.contact'", "'tasks.task'"),
      source.replace('::regclass)', '::regclass, true)'),
      source.replace('register_relation_target', 'evil_target'),
    ])
      expect(() => {
        validateModuleMigration(contactsManifest, variant);
      }).toThrow();
    expect(() => {
      validateModuleMigration(
        without(contactsManifest) as typeof contactsManifest,
        source,
      );
    }).toThrow('relation target requires tables.contact.relationTarget');
  });

  it('requires a title, a list showing it and a reference check of the module', () => {
    const contact = contactsManifest.tables.contact;
    const withTarget = (relationTarget: unknown, titleField?: string) => ({
      ...contactsManifest,
      tables: {
        ...contactsManifest.tables,
        contact: {
          ...contact,
          relationTarget,
          ...(titleField === undefined ? {} : { titleField }),
        },
      },
    });
    expect(() =>
      validateModuleManifest(
        withTarget({ resolve: 'contacts.resolve_contacts' }),
      ),
    ).not.toThrow();
    for (const resolve of [
      'contacts.search_contacts',
      'contacts.nothing',
      'tasks.resolve_tasks',
    ])
      expect(() => validateModuleManifest(withTarget({ resolve }))).toThrow(
        'relationTarget.resolve',
      );
    expect(() =>
      validateModuleManifest(
        withTarget({ resolve: 'contacts.resolve_contacts' }, 'revision'),
      ),
    ).toThrow('relationTarget');
  });

  it('guards exactly the declared tables, both ways', async () => {
    const guarded = await sql<{
      table: string;
    }>`select n.nspname || '.' || c.relname as table from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where t.tgname='relation_target_guard' order by 1`.execute(
      admin,
    );
    expect(guarded.rows.map((row) => row.table)).toEqual([
      'contacts.contact',
      'tasks.task',
    ]);
    const registered = registry
      .list()
      .flatMap((module) =>
        Object.entries(module.tables)
          .filter(([, table]) => table.relationTarget)
          .map(([name]) => `${module.id}.${name}`),
      )
      .sort();
    expect(registered).toEqual(['contacts.contact', 'tasks.task']);
    expect(await inspectModuleContract(admin, contactsManifest)).toEqual([]);
    expect(
      await inspectModuleContract(
        admin,
        without(contactsManifest) as typeof contactsManifest,
      ),
    ).toContain(
      'contacts.contact: relation guard requires tables.contact.relationTarget',
    );
  });
});

describe('defining a Relation field (AC1)', () => {
  it('accepts targets declaring relationTarget of active modules only', async () => {
    const id = await workspace();
    await relation(id, 'contacts.contact', 'contacts.contact', false);
    await relation(id, 'contacts.contact', 'tasks.task', true);
    await relation(id, 'tasks.task', 'contacts.contact', true);
    const refused = {
      status: 'rejected',
      code: 'platform.custom_field.target_unavailable',
      details: { paths: ['target'] },
    };
    const define = (target: string) =>
      run(id, 'platform.define_custom_field', {
        entity: 'contacts.contact',
        label: `Đích ${target}`,
        kind: 'relation',
        pii: false,
        target,
        multiple: false,
      });
    expect(await define('contacts.contact_snapshot')).toEqual(refused);
    expect(await define('identity.member')).toEqual(refused);
    await applied(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect(await define('tasks.task')).toEqual(refused);
  });
});

describe('attaching (AC2, ADR-025 §3.3)', () => {
  it('stores ids of usable targets, one or many', async () => {
    const id = await workspace();
    const one = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const many = await relation(id, 'contacts.contact', 'tasks.task', true);
    const referrer = await contact(id, 'Giới thiệu');
    const [first, second] = [await task(id), await task(id)];
    const created = await contact(id, 'Lân', {
      [one.key]: referrer.id.toUpperCase(),
      [many.key]: [second.id, first.id],
    });
    expect(await stored(id, 'contacts.contact', created.id)).toEqual({
      [one.key]: referrer.id,
      [many.key]: [second.id, first.id],
    });
    // Tasks may link to contacts too, and a dry run (agent proposal) checks
    // the same way before anything is written.
    const back = await relation(id, 'tasks.task', 'contacts.contact', true);
    await task(id, { [back.key]: [created.id, referrer.id] });
  });

  it('refuses ids of another workspace, deleted or not visible to the actor, revealing nothing', async () => {
    const a = await workspace();
    const b = await workspace();
    const field = await relation(a, 'tasks.task', 'contacts.contact', false);
    const other = await contact(b, SECRET_NAME);
    const gone = await contact(a, 'Sẽ xoá');
    expect(await undo(a, gone.runId)).toMatchObject({ status: 'applied' });
    const visible = await contact(a, SECRET_NAME);
    for (const target of [other.id, gone.id, crypto.randomUUID()]) {
      const result = await run(a, 'tasks.create_task', {
        title: 'Việc',
        custom: { [field.key]: target },
      });
      expect(result).toEqual(unavailable(field.key));
      expect(JSON.stringify(result)).not.toContain(target);
    }
    // Staff without `contacts.view_contacts` cannot attach a contact.
    const denied = await run(
      a,
      'tasks.create_task',
      { title: 'Việc', custom: { [field.key]: visible.id } },
      staff(),
    );
    expect(denied).toEqual(unavailable(field.key));
    expect(JSON.stringify(denied)).not.toContain(SECRET_NAME);
    expect(
      await run(
        a,
        'tasks.create_task',
        { title: 'Việc', custom: { [field.key]: visible.id } },
        staff('contacts.view_contacts'),
      ),
    ).toMatchObject({ status: 'applied' });
    // Malformed values are a different, shape error.
    expect(
      await run(a, 'tasks.create_task', {
        title: 'Việc',
        custom: { [field.key]: [visible.id] },
      }),
    ).toMatchObject({
      details: {
        fieldCodes: {
          [`custom.${field.key}`]: 'platform.custom_field.invalid_relation',
        },
      },
    });
    expect(JSON.stringify(logged)).not.toContain(SECRET_NAME);
  });

  it('checks only newly attached ids: keeping or unlinking needs no check', async () => {
    const id = await workspace();
    const field = await relation(id, 'tasks.task', 'contacts.contact', true);
    const [x, y] = [await contact(id), await contact(id)];
    const linked = await task(id, { [field.key]: [x.id] });
    // Staff who cannot see contacts may still keep or remove existing links.
    expect(
      await run(
        id,
        'tasks.update_task',
        { taskId: linked.id, custom: { [field.key]: [] } },
        staff(),
      ),
    ).toMatchObject({ status: 'applied' });
    await applied(id, 'tasks.update_task', {
      taskId: linked.id,
      custom: { [field.key]: [x.id, y.id] },
    });
    expect(
      await run(
        id,
        'tasks.update_task',
        { taskId: linked.id, custom: { [field.key]: [y.id] } },
        staff(),
      ),
    ).toMatchObject({ status: 'applied' });
  });
});

describe('deleting a linked target (AC3, ADR-025 §3.4)', () => {
  it('refuses undoing the creation of a linked contact or task, naming the source', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    await contact(id, 'Nguồn', { [field.key]: target.id });
    expect(await undo(id, target.runId)).toEqual({
      status: 'rejected',
      code: 'contacts.contact_in_use',
      details: { referencedBy: ['contacts.contact'] },
    });
    const toTask = await relation(id, 'contacts.contact', 'tasks.task', true);
    const linkedTask = await task(id);
    await contact(id, 'Nguồn 2', { [toTask.key]: [linkedTask.id] });
    expect(await undo(id, linkedTask.runId)).toEqual({
      status: 'rejected',
      code: 'tasks.task_in_use',
      details: { referencedBy: ['contacts.contact'] },
    });
    expect(await exists(id, 'tasks.task', linkedTask.id)).toBe(true);
  });

  it('counts archived fields and fields of a disabled source module', async () => {
    const id = await workspace();
    const archived = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    await contact(id, 'Nguồn', { [archived.key]: target.id });
    await applied(id, 'platform.archive_custom_field', {
      fieldId: archived.fieldId,
    });
    expect(await undo(id, target.runId)).toMatchObject({
      code: 'contacts.contact_in_use',
    });

    const fromTasks = await relation(
      id,
      'tasks.task',
      'contacts.contact',
      true,
    );
    const other = await contact(id, 'Đích 2');
    await task(id, { [fromTasks.key]: [other.id] });
    await applied(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect(await undo(id, other.runId)).toEqual({
      status: 'rejected',
      code: 'contacts.contact_in_use',
      details: { referencedBy: ['tasks.task'] },
    });
  });

  it('does not count a link to itself, and lets an unlinked target go', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const self = await contact(id, 'Tự trỏ');
    await applied(id, 'contacts.update_contact', {
      contactId: self.id,
      custom: { [field.key]: self.id },
    });
    const references = await tenancy.withWorkspace(
      id,
      await actorFor(id),
      async (tx) =>
        (
          await sql<{
            entities: string[];
          }>`select platform.referencing_entities('contacts.contact'::regclass, ${self.id}::uuid) as entities`.execute(
            tx,
          )
        ).rows[0]?.entities,
    );
    expect(references).toEqual([]);
    expect(
      await run(id, testDelete.name, { contactId: self.id }, undefined, raw),
    ).toMatchObject({ status: 'applied' });

    const target = await contact(id, 'Đích');
    const source = await contact(id, 'Nguồn', { [field.key]: target.id });
    await applied(id, 'contacts.update_contact', {
      contactId: source.id,
      custom: { [field.key]: null },
    });
    expect(await undo(id, target.runId)).toMatchObject({ status: 'applied' });
  });
});

describe('concurrent attach and delete, and the trigger (AC4, ADR-025 §6)', () => {
  it('turns a direct DELETE of a linked row into command.reference_conflict', async () => {
    const id = await workspace();
    const field = await relation(id, 'tasks.task', 'contacts.contact', false);
    const target = await contact(id);
    await task(id, { [field.key]: target.id });
    expect(
      await run(id, testDelete.name, { contactId: target.id }, undefined, raw),
    ).toEqual({ status: 'rejected', code: 'command.reference_conflict' });
    expect(await exists(id, 'contacts.contact', target.id)).toBe(true);
  });

  it('(a) attach holds the lock: the delete waits, then is refused', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    const source = await contact(id, 'Nguồn');
    const attach = gate('attach-a');
    const attaching = run(
      id,
      testAttach.name,
      {
        contactId: source.id,
        custom: { [field.key]: target.id },
        gate: 'attach-a',
      },
      undefined,
      raw,
    );
    await attach.reached;
    const deleting = run(
      id,
      testDelete.name,
      { contactId: target.id },
      undefined,
      raw,
    );
    await blockedOnLock();
    attach.release();
    expect(await attaching).toMatchObject({ status: 'applied' });
    expect(await deleting).toEqual({
      status: 'rejected',
      code: 'command.reference_conflict',
    });
    expect(await exists(id, 'contacts.contact', target.id)).toBe(true);
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({
      [field.key]: target.id,
    });
  });

  it('(b) delete holds the lock: the attach waits, then is refused', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    const source = await contact(id, 'Nguồn');
    const removal = gate('delete-b');
    const deleting = run(
      id,
      testDelete.name,
      { contactId: target.id, gate: 'delete-b' },
      undefined,
      raw,
    );
    await removal.reached;
    const attaching = run(id, 'contacts.update_contact', {
      contactId: source.id,
      custom: { [field.key]: target.id },
    });
    await blockedOnLock();
    removal.release();
    expect(await deleting).toMatchObject({ status: 'applied' });
    expect(await attaching).toEqual(unavailable(field.key));
    expect(await exists(id, 'contacts.contact', target.id)).toBe(false);
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({});
  });
  // ADR-002 §8, ADR-025 §3.4: the undo batch runs at READ COMMITTED, so a
  // link committed while it waits is seen by `ctx.references`.
  it('(c) attach commits first: undoing the creation of the target is refused', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    const source = await contact(id, 'Nguồn');
    const owner = await actorFor(id);
    const draft = await bus.undo(id, owner, target.runId);
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    const attach = gate('attach-c');
    const attaching = run(
      id,
      testAttach.name,
      {
        contactId: source.id,
        custom: { [field.key]: target.id },
        gate: 'attach-c',
      },
      undefined,
      raw,
    );
    await attach.reached;
    const undoing = bus.applyChangeSet(id, owner, draft.id);
    await blockedOnLock();
    attach.release();
    expect(await attaching).toMatchObject({ status: 'applied' });
    const result = await undoing;
    expect(result.status).toBe('rejected');
    expect(['contacts.contact_in_use', 'command.reference_conflict']).toContain(
      'code' in result ? result.code : undefined,
    );
    expect(await exists(id, 'contacts.contact', target.id)).toBe(true);
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({
      [field.key]: target.id,
    });
  });

  it('(d) undo holds the lock: the attach waits, then is refused', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    const source = await contact(id, 'Nguồn');
    const owner = await actorFor(id);
    const draft = await bus.undo(id, owner, target.runId);
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    // Pause the undo after it deleted the target: its event sequence row
    // (written after every command of the batch) is held by another session.
    let locked!: () => void;
    let unlock!: () => void;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const released = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const holder = admin.transaction().execute(async (tx) => {
      await sql`select 1 from platform.aggregate_seq where workspace_id=${id} and aggregate_id=${target.id} for update`.execute(
        tx,
      );
      locked();
      await released;
    });
    await isLocked;
    const undoing = bus.applyChangeSet(id, owner, draft.id);
    await blockedOnLock();
    const attaching = run(id, 'contacts.update_contact', {
      contactId: source.id,
      custom: { [field.key]: target.id },
    });
    await blockedOnLock(2);
    unlock();
    await holder;
    expect(await undoing).toMatchObject({ status: 'applied' });
    expect(await attaching).toEqual(unavailable(field.key));
    expect(await exists(id, 'contacts.contact', target.id)).toBe(false);
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({});
    const dangling = await sql<{
      count: number;
    }>`select count(*)::int as count from contacts.contact where workspace_id=${id} and strpos(custom::text, ${target.id}) > 0`.execute(
      admin,
    );
    expect(dangling.rows[0]?.count).toBe(0);
  });
});

describe('undoing an edit (AC5, ADR-025 §3.6)', () => {
  it('refuses linking again to a deleted target; undo that only unlinks passes', async () => {
    const id = await workspace();
    const field = await relation(
      id,
      'contacts.contact',
      'contacts.contact',
      false,
    );
    const target = await contact(id, 'Đích');
    const source = await contact(id, 'Nguồn');
    const link = await applied(id, 'contacts.update_contact', {
      contactId: source.id,
      custom: { [field.key]: target.id },
    });
    const unlink = await applied(id, 'contacts.update_contact', {
      contactId: source.id,
      custom: { [field.key]: null },
    });
    expect(await undo(id, target.runId)).toMatchObject({ status: 'applied' });
    expect(await undo(id, unlink.runId)).toEqual({
      status: 'rejected',
      code: 'platform.custom_field.relation_unavailable',
      details: { paths: [`custom.${field.key}`] },
    });
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({});
    // The first edit linked; undoing it only unlinks (nothing is checked).
    const other = await contact(id, 'Đích khác');
    const relink = await applied(id, 'contacts.update_contact', {
      contactId: source.id,
      custom: { [field.key]: other.id },
    });
    expect(await undo(id, relink.runId)).toMatchObject({ status: 'applied' });
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({});
    expect(link.runId).toBeTruthy();
  });

  it('refuses linking again when the actor can no longer see the target', async () => {
    const id = await workspace();
    const field = await relation(id, 'tasks.task', 'contacts.contact', false);
    const target = await contact(id, 'Đích');
    const linked = await task(id, { [field.key]: target.id });
    const unlink = await applied(id, 'tasks.update_task', {
      taskId: linked.id,
      custom: { [field.key]: null },
    });
    expect(await undo(id, unlink.runId, staff())).toEqual({
      status: 'rejected',
      code: 'platform.custom_field.relation_unavailable',
      details: { paths: [`custom.${field.key}`] },
    });
    expect(await undo(id, unlink.runId)).toMatchObject({ status: 'applied' });
    expect(await stored(id, 'tasks.task', linked.id)).toEqual({
      [field.key]: target.id,
    });
  });
});

describe('target module off (AC6, ADR-025 §3.2)', () => {
  it('lists valid targets of active modules for every metadata reader (làm rõ 25/12/2026)', async () => {
    const id = await workspace();
    const targets = async (actor?: UserActor) => {
      const result = await read(id, 'platform.get_workspace_schema', {}, actor);
      if (!result.ok) throw new Error(JSON.stringify(result));
      const data = result.data as unknown as {
        modules: {
          id: string;
          relationTargets?: { entity: string; labelKey: string }[];
        }[];
      };
      return Object.fromEntries(
        data.modules.map((module) => [module.id, module.relationTargets]),
      );
    };
    const expected = {
      contacts: [
        { entity: 'contacts.contact', labelKey: 'contacts.module.label' },
      ],
      tasks: [{ entity: 'tasks.task', labelKey: 'tasks.module.label' }],
    };
    expect(await targets()).toMatchObject(expected);
    // Staff who cannot read contacts still sees the structure, no data.
    expect(await targets(staff('identity.view_workspace'))).toMatchObject(
      expected,
    );
    await applied(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    const off = await targets();
    expect(off).not.toHaveProperty('tasks');
    expect(off.contacts).toEqual(expected.contacts);
  });

  it('hides the field and refuses writes; turning it back on shows the same value', async () => {
    const id = await workspace();
    const field = await relation(id, 'contacts.contact', 'tasks.task', true);
    const linked = await task(id);
    const source = await contact(id, 'Nguồn', { [field.key]: [linked.id] });
    const schemaFields = async () => {
      const result = await read(id, 'platform.get_workspace_schema', {});
      if (!result.ok) throw new Error(JSON.stringify(result));
      const data = result.data as unknown as {
        modules: {
          id: string;
          customFields?: Record<string, { key: string }[]>;
        }[];
      };
      return (
        data.modules
          .find((module) => module.id === 'contacts')
          ?.customFields?.['contacts.contact']?.map((f) => f.key) ?? []
      );
    };
    const values = async () =>
      (
        await items(id, 'contacts.search_contacts', {
          include: { custom: true },
          limit: 25,
        })
      ).find((item) => item.id === source.id)?.custom;
    await applied(id, 'platform.uninstall_module', { moduleId: 'tasks' });
    expect(await schemaFields()).not.toContain(field.key);
    expect(await values()).toEqual({});
    expect(
      await read(id, 'contacts.search_contacts', {
        filter: { [`custom.${field.key}`]: { isNull: true } },
        limit: 25,
      }),
    ).toMatchObject({ ok: false, paths: [`filter.custom.${field.key}`] });
    expect(
      await run(id, 'contacts.update_contact', {
        contactId: source.id,
        custom: { [field.key]: [] },
      }),
    ).toEqual({
      status: 'rejected',
      code: 'command.invalid_input',
      details: { paths: [`custom.${field.key}`] },
    });
    expect(await stored(id, 'contacts.contact', source.id)).toEqual({
      [field.key]: [linked.id],
    });
    await applied(id, 'platform.install_module', {
      moduleId: 'tasks',
      version: tasksManifest.version,
    });
    expect(await schemaFields()).toContain(field.key);
    expect(await values()).toEqual({ [field.key]: [linked.id] });
  });
});

describe('reading targets (AC7, ADR-025 §3.5)', () => {
  it('names visible targets and hides the rest without their title', async () => {
    const a = await workspace();
    const toContact = await relation(
      a,
      'tasks.task',
      'contacts.contact',
      false,
    );
    const toTasks = await relation(a, 'contacts.contact', 'tasks.task', true);
    const referrer = await contact(a, SECRET_NAME);
    const linkedTask = await task(a);
    const linked = await task(a, { [toContact.key]: referrer.id });
    const source = await contact(a, 'Nguồn', {
      [toTasks.key]: [linkedTask.id, linked.id],
    });
    const taskRow = async (actor?: UserActor, custom = true) =>
      (
        await items(
          a,
          'tasks.list_tasks',
          {
            include: { refs: true, ...(custom ? { custom: true } : {}) },
            limit: 25,
          },
          actor,
        )
      ).find((item) => item.id === linked.id);
    expect((await taskRow())?.refs?.[`custom.${toContact.key}`]).toEqual({
      id: referrer.id,
      title: SECRET_NAME,
      hidden: false,
    });
    // `refs` without `custom` still names the targets, values stay unread.
    const refsOnly = await taskRow(undefined, false);
    expect(refsOnly?.custom).toBeUndefined();
    expect(refsOnly?.refs?.[`custom.${toContact.key}`]).toMatchObject({
      title: SECRET_NAME,
    });
    // Staff without the contacts list: hidden, no title.
    const hidden = await taskRow(staff());
    expect(hidden?.refs?.[`custom.${toContact.key}`]).toEqual({
      id: referrer.id,
      title: null,
      hidden: true,
    });
    expect(JSON.stringify(hidden)).not.toContain(SECRET_NAME);
    const contactRow = (
      await items(a, 'contacts.search_contacts', {
        include: { refs: true, custom: true },
        limit: 25,
      })
    ).find((item) => item.id === source.id);
    expect(contactRow?.refs?.[`custom.${toTasks.key}`]).toEqual([
      { id: linkedTask.id, title: 'Gọi lại', hidden: false },
      { id: linked.id, title: 'Gọi lại', hidden: false },
    ]);

    // Defensive: an id that is gone (or of another workspace) is `missing`,
    // never named. Written here as the owner with triggers off (fixture).
    const b = await workspace();
    const foreign = await contact(b, SECRET_NAME);
    const ghost = crypto.randomUUID();
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update tasks.task set custom = jsonb_build_object(${toContact.key}::text, ${foreign.id}::text) where workspace_id=${a} and id=${linkedTask.id}`.execute(
        tx,
      );
      await sql`update contacts.contact set custom = jsonb_build_object(${toTasks.key}::text, jsonb_build_array(${ghost}::text)) where workspace_id=${a} and id=${source.id}`.execute(
        tx,
      );
    });
    const foreignRow = (
      await items(a, 'tasks.list_tasks', {
        include: { refs: true, custom: true },
        limit: 25,
      })
    ).find((item) => item.id === linkedTask.id);
    expect(foreignRow?.refs?.[`custom.${toContact.key}`]).toEqual({
      id: foreign.id,
      title: null,
      hidden: false,
      missing: true,
    });
    expect(JSON.stringify(foreignRow)).not.toContain(SECRET_NAME);
    const ghostRow = (
      await items(a, 'contacts.search_contacts', {
        include: { refs: true },
        limit: 25,
      })
    ).find((item) => item.id === source.id);
    expect(ghostRow?.refs?.[`custom.${toTasks.key}`]).toEqual([
      { id: ghost, title: null, hidden: false, missing: true },
    ]);
    expect(JSON.stringify(logged)).not.toContain(SECRET_NAME);
  });

  it('measures referencing_entities with 30 Relation fields on the ADR-009 fixture', async () => {
    const bench = await workspace();
    const keys: string[] = [];
    for (let index = 1; index <= 30; index += 1)
      keys.push(
        (
          await relation(
            bench,
            'contacts.contact',
            'contacts.contact',
            index % 2 === 0,
            `R${String(index).padStart(2, '0')}`,
          )
        ).key,
      );
    // 50,000 rows in the bench workspace and four others, written as the
    // owner role with triggers off (fixture only). A third of the rows link
    // two or three other ids; the measured target is linked by nobody, so
    // every row of the workspace is read (worst case).
    const others = Array.from({ length: 4 }, () => crypto.randomUUID());
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      for (const ws of [bench, ...others])
        await sql`insert into contacts.contact(workspace_id,id,name,revision,created_at,updated_at,custom)
          select ${ws}::uuid, gen_random_uuid(), 'bench' || lpad(i::text,6,'0'), 1, now(), now(),
            case when i % 3 = 0 then jsonb_build_object(
              ${keys[0]}::text, gen_random_uuid()::text,
              ${keys[1]}::text, jsonb_build_array(gen_random_uuid()::text, gen_random_uuid()::text),
              ${keys[28]}::text, gen_random_uuid()::text)
            else '{}'::jsonb end
          from generate_series(1,50000) i`.execute(tx);
    });
    await sql`analyze contacts.contact`.execute(admin);
    const target = await contact(bench, 'Đích');
    const owner = await actorFor(bench);
    const times: number[] = [];
    for (let sample = 0; sample < 25; sample += 1) {
      const started = performance.now();
      const entities = await tenancy.withWorkspace(
        bench,
        owner,
        async (tx) =>
          (
            await sql<{
              entities: string[];
            }>`select platform.referencing_entities('contacts.contact'::regclass, ${target.id}::uuid) as entities`.execute(
              tx,
            )
          ).rows[0]?.entities,
        { readOnly: true },
      );
      times.push(performance.now() - started);
      expect(entities).toEqual([]);
    }
    times.sort((x, y) => x - y);
    const all = times[Math.ceil(times.length * 0.95) - 1] ?? Infinity;
    const plan = await tenancy.withWorkspace(
      bench,
      owner,
      async (tx) =>
        (
          await sql<{
            'QUERY PLAN': string;
          }>`explain select 1 from contacts.contact r where r.workspace_id = ${bench}::uuid and ((r.custom -> ${keys[0]}::text) ? ${target.id}::text)`.execute(
            tx,
          )
        ).rows
          .map((row) => row['QUERY PLAN'])
          .join('\n'),
      { readOnly: true },
    );
    // Console is captured for the personal-data checks; report on stdout.
    process.stdout.write(
      `relation reverse lookup (kitbase_app, RLS): rows/workspace=50000 workspaces=5 relation fields=30 samples=25 p50=${(times[12] ?? Infinity).toFixed(1)}ms p95=${all.toFixed(1)}ms\n${plan}\n`,
    );
    // ADR-025 §6, AC7 (approved 26/12/2026): p95 < 150 ms.
    expect(all).toBeLessThan(150);
  }, 600_000);
});
