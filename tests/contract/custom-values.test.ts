// C16-S02: values of workspace custom fields written by the contacts and
// tasks commands, on real Postgres with the production registry, migrations
// and modules (ADR-021 §3, §4, §8; ADR-025 §2).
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
} from '../../packages/platform/fields/commands.js';
import { jsonbTextBytes } from '../../packages/platform/fields/values.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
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

// Personal values: they must never reach logs, journal, events or rejections.
const SECRET = 'Bí mật của Lân';
const SECRET_PHONE = '0987654321';
const SECRET_EMAIL = 'lan.bimat@example.vn';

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
    deployment: { registry, build: 'custom-values-test', actor: 'test' },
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
  accountId = ownerAccount,
): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId,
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

async function applied(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
) {
  const result = await run(workspaceId, name, input, actor);
  if (result.status !== 'applied')
    throw new Error(`${name} failed: ${JSON.stringify(result)}`);
  return { runId: result.runId, output: result.outputs[0] as never };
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
  const owner = await actorFor(id, accountId);
  for (const manifest of [contactsManifest, tasksManifest])
    await applied(
      id,
      'platform.install_module',
      { moduleId: manifest.id, version: manifest.version },
      owner,
    );
  return id;
}

const options = [{ label: 'VIP', color: 1 }, { label: 'Mới' }, { label: 'Cũ' }];
/** The 13 writable kinds of ADR-025 §2 (Relation arrives with S04). */
const kinds = [
  { label: 'Mã nội bộ', kind: 'text' },
  { label: 'Ghi chú riêng', kind: 'longtext' },
  { label: 'Cân nặng', kind: 'number', scale: 2 },
  { label: 'Công nợ', kind: 'money' },
  { label: 'Đã gọi', kind: 'bool' },
  { label: 'Ngày sinh', kind: 'date' },
  { label: 'Hẹn lúc', kind: 'datetime' },
  { label: 'Hạng', kind: 'enum', enumValues: options },
  { label: 'Nhóm', kind: 'multi_select', enumValues: options },
  { label: 'Số phụ', kind: 'phone' },
  { label: 'Email phụ', kind: 'email' },
  { label: 'Trang web', kind: 'url' },
  { label: 'Đánh giá', kind: 'rating' },
] as const;
const input = {
  ma_noi_bo: `  ${SECRET} `,
  ghi_chu_rieng: `${SECRET}\ndòng 2`,
  can_nang: '62.5',
  cong_no: -1_500_000,
  da_goi: true,
  ngay_sinh: '1990-02-28',
  hen_luc: '2026-12-25T08:30:00+07:00',
  hang: 'vip',
  nhom: ['moi', 'vip'],
  so_phu: `+84 ${SECRET_PHONE.slice(1)}`,
  email_phu: SECRET_EMAIL.toUpperCase(),
  trang_web: 'https://mocan.vn/lan',
  danh_gia: 4,
};
const stored = {
  ma_noi_bo: SECRET,
  ghi_chu_rieng: `${SECRET}\ndòng 2`,
  can_nang: 62.5,
  cong_no: -1_500_000,
  da_goi: true,
  ngay_sinh: '1990-02-28',
  hen_luc: '2026-12-25T01:30:00.000Z',
  hang: 'vip',
  nhom: ['vip', 'moi'],
  so_phu: SECRET_PHONE,
  email_phu: SECRET_EMAIL,
  trang_web: 'https://mocan.vn/lan',
  danh_gia: 4,
};

const without = (values: Record<string, unknown>, ...keys: string[]) =>
  Object.fromEntries(
    Object.entries(values).filter(([key]) => !keys.includes(key)),
  );

async function defineAll(workspaceId: string, entity: string) {
  const ids: Record<string, string> = {};
  for (const field of kinds) {
    const { output } = await applied(
      workspaceId,
      'platform.define_custom_field',
      { entity, pii: true, ...field },
    );
    const { fieldId, key } = output as { fieldId: string; key: string };
    ids[key] = fieldId;
  }
  expect(Object.keys(ids).sort()).toEqual(Object.keys(input).sort());
  return ids;
}

interface Stored {
  custom: Record<string, unknown>;
  revision: number;
}
async function contact(workspaceId: string, id: string) {
  return (
    await sql<Stored>`select custom, revision from contacts.contact where workspace_id=${workspaceId} and id=${id}`.execute(
      admin,
    )
  ).rows[0];
}
async function task(workspaceId: string, id: string) {
  return (
    await sql<Stored>`select custom, revision from tasks.task where workspace_id=${workspaceId} and id=${id}`.execute(
      admin,
    )
  ).rows[0];
}
async function createContact(workspaceId: string, custom?: unknown) {
  const { runId, output } = await applied(
    workspaceId,
    'contacts.create_contact',
    { name: 'Lân', ...(custom === undefined ? {} : { custom }) },
  );
  return { runId, id: (output as { contactId: string }).contactId };
}
async function createTask(workspaceId: string, custom?: unknown) {
  const { runId, output } = await applied(workspaceId, 'tasks.create_task', {
    title: 'Gọi lại',
    ...(custom === undefined ? {} : { custom }),
  });
  return { runId, id: (output as { taskId: string }).taskId };
}
async function undo(workspaceId: string, runId: string) {
  const owner = await actorFor(workspaceId);
  const draft = await bus.undo(workspaceId, owner, runId);
  if (draft.status !== 'draft')
    return draft as Exclude<typeof draft, ChangeSet>;
  return bus.applyChangeSet(workspaceId, owner, draft.id);
}

describe('stored form of the 13 kinds (AC1)', () => {
  it('contacts create and update store ADR-025 §2 values; unsent keys stay', async () => {
    const id = await workspace();
    await defineAll(id, 'contacts.contact');
    const created = await createContact(id, input);
    expect(await contact(id, created.id)).toEqual({
      custom: stored,
      revision: 1,
    });
    await applied(id, 'contacts.update_contact', {
      contactId: created.id,
      custom: { danh_gia: '5', can_nang: 70 },
    });
    expect(await contact(id, created.id)).toEqual({
      custom: { ...stored, danh_gia: 5, can_nang: 70 },
      revision: 2,
    });
    // Other inputs alone leave custom untouched.
    await applied(id, 'contacts.update_contact', {
      contactId: created.id,
      note: 'ghi chú',
    });
    expect((await contact(id, created.id))?.custom).toEqual({
      ...stored,
      danh_gia: 5,
      can_nang: 70,
    });
    // Without custom, a new contact stores the empty object.
    expect((await contact(id, (await createContact(id)).id))?.custom).toEqual(
      {},
    );
  });

  it('tasks create and update store the same forms', async () => {
    const id = await workspace();
    await defineAll(id, 'tasks.task');
    const created = await createTask(id, input);
    expect(await task(id, created.id)).toEqual({ custom: stored, revision: 1 });
    await applied(id, 'tasks.update_task', {
      taskId: created.id,
      custom: { hang: 'moi' },
    });
    expect((await task(id, created.id))?.custom).toEqual({
      ...stored,
      hang: 'moi',
    });
    // Status and assignment keep custom values (snapshot carries them).
    await applied(id, 'tasks.change_task_status', {
      taskId: created.id,
      status: 'doing',
    });
    expect((await task(id, created.id))?.custom).toEqual({
      ...stored,
      hang: 'moi',
    });
  });

  it('measures the stored object like PostgreSQL does', async () => {
    const id = await workspace();
    await defineAll(id, 'contacts.contact');
    const created = await createContact(id, input);
    const bytes = (
      await sql<{
        bytes: number;
      }>`select octet_length(custom::text) as bytes from contacts.contact where workspace_id=${id} and id=${created.id}`.execute(
        admin,
      )
    ).rows[0]?.bytes;
    expect(bytes).toBe(jsonbTextBytes(stored));
  });

  it('lets staff with the edit permission write values without managing fields', async () => {
    const id = await workspace();
    await defineAll(id, 'tasks.task');
    const staff: UserActor = {
      kind: 'user',
      accountId: ownerAccount,
      role: 'staff',
      permissions: new Set(['tasks.view_tasks', 'tasks.edit_tasks']),
    };
    const result = await run(
      id,
      'tasks.create_task',
      { title: 'Việc', custom: { danh_gia: 3 } },
      staff,
    );
    expect(result).toMatchObject({ status: 'applied' });
  });

  it('agent drafts carry custom values and apply them (propose)', async () => {
    const id = await workspace();
    await defineAll(id, 'contacts.contact');
    const owner = await actorFor(id);
    const draft = await bus.dryRun(
      batch(
        id,
        owner,
        [
          {
            name: 'contacts.create_contact',
            input: { name: 'Lân', custom: { danh_gia: 2 } },
          },
        ],
        { kind: 'agent' },
      ),
    );
    if (draft.status !== 'draft') throw new Error('dry run failed');
    const result = await bus.applyChangeSet(id, owner, draft.id);
    if (result.status !== 'applied') throw new Error('apply failed');
    const { contactId } = result.outputs[0] as { contactId: string };
    expect((await contact(id, contactId))?.custom).toEqual({ danh_gia: 2 });
  });
});

describe('wrong values (AC2)', () => {
  it.each([
    ['can_nang', '62.555', 'number'],
    ['cong_no', 1000.5, 'money'],
    ['hen_luc', '2026-12-25T08:30:00', 'datetime'],
    ['trang_web', 'ftp://mocan.vn', 'url'],
    ['trang_web', `https://lan:${SECRET}@mocan.vn`, 'url'],
    ['danh_gia', 6, 'rating'],
    ['nhom', Array.from({ length: 21 }, () => 'vip'), 'multi_select'],
    ['ngay_sinh', '1990-02-30', 'date'],
    ['so_phu', SECRET, 'phone'],
    ['email_phu', SECRET, 'email'],
    ['ma_noi_bo', `${SECRET}\n2`, 'text'],
    ['da_goi', 'true', 'bool'],
    ['hang', 'khong_co', 'enum'],
  ] as const)(
    'refuses %s = %o with invalid_%s and writes nothing',
    async (key, value, kind) => {
      const id = await workspace();
      await defineAll(id, 'contacts.contact');
      const created = await createContact(id, input);
      const before = await contact(id, created.id);
      const expected = {
        status: 'rejected',
        code: 'command.invalid_input',
        details: {
          paths: [`custom.${key}`],
          fieldCodes: {
            [`custom.${key}`]: `platform.custom_field.invalid_${kind}`,
          },
        },
      };
      const update = await run(id, 'contacts.update_contact', {
        contactId: created.id,
        custom: { [key]: value },
      });
      expect(update).toEqual(expected);
      expect(JSON.stringify(update)).not.toContain(SECRET);
      expect(await contact(id, created.id)).toEqual(before);
      const count = async () =>
        (
          await sql<{
            n: string;
          }>`select count(*) as n from contacts.contact where workspace_id=${id}`.execute(
            admin,
          )
        ).rows[0]?.n;
      const contacts = await count();
      expect(
        await run(id, 'contacts.create_contact', {
          name: 'Khác',
          custom: { [key]: value },
        }),
      ).toEqual(expected);
      expect(await count()).toBe(contacts);
    },
  );

  it('refuses an option hidden since, unless the record already has it', async () => {
    const id = await workspace();
    const { nhom } = await defineAll(id, 'tasks.task');
    const created = await createTask(id, { nhom: ['cu'], hang: 'cu' });
    await applied(id, 'platform.update_custom_field', {
      fieldId: nhom,
      enumValues: [
        { value: 'vip', label: 'VIP' },
        { value: 'moi', label: 'Mới' },
        { value: 'cu', label: 'Cũ', archived: true },
      ],
    });
    // Newly adding the hidden option is refused, on create and update.
    expect(
      await run(id, 'tasks.create_task', {
        title: 'Khác',
        custom: { nhom: ['cu'] },
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        fieldCodes: {
          'custom.nhom': 'platform.custom_field.invalid_multi_select',
        },
      },
    });
    // Keeping it on the record that already has it is accepted.
    await applied(id, 'tasks.update_task', {
      taskId: created.id,
      custom: { nhom: ['vip', 'cu'] },
    });
    expect((await task(id, created.id))?.custom).toEqual({
      nhom: ['vip', 'cu'],
      hang: 'cu',
    });
  });

  it('refuses Relation values until C16-S04', async () => {
    const id = await workspace();
    const { output } = await applied(id, 'platform.define_custom_field', {
      entity: 'contacts.contact',
      label: 'Người giới thiệu',
      kind: 'relation',
      pii: false,
      target: 'contacts.contact',
      multiple: false,
    });
    const { key } = output as { key: string };
    expect(
      await run(id, 'contacts.create_contact', {
        name: 'Lân',
        custom: { [key]: crypto.randomUUID() },
      }),
    ).toEqual({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: [`custom.${key}`],
        fieldCodes: {
          [`custom.${key}`]: 'platform.custom_field.relation_unavailable',
        },
      },
    });
  });
});

describe('oversized values report invalid_<kind> (#307)', () => {
  it.each([
    ['nhom', Array.from({ length: 101 }, () => 'vip'), 'multi_select', 'vip'],
    ['ghi_chu_rieng', `Bí mật ${'x'.repeat(19_994)}`, 'longtext', 'Bí mật'],
    ['ma_noi_bo', `Bí mật ${'x'.repeat(19_994)}`, 'text', 'Bí mật'],
  ] as const)(
    'refuses %s beyond its kind limit with invalid_%s and echoes no value',
    async (key, value, kind, secret) => {
      const id = await workspace();
      await defineAll(id, 'contacts.contact');
      const created = await createContact(id, input);
      const before = await contact(id, created.id);
      const expected = {
        status: 'rejected',
        code: 'command.invalid_input',
        details: {
          paths: [`custom.${key}`],
          fieldCodes: {
            [`custom.${key}`]: `platform.custom_field.invalid_${kind}`,
          },
        },
      };
      const update = await run(id, 'contacts.update_contact', {
        contactId: created.id,
        custom: { [key]: value },
      });
      expect(update).toEqual(expected);
      expect(JSON.stringify(update)).not.toContain(secret);
      expect(await contact(id, created.id)).toEqual(before);
      const create = await run(id, 'contacts.create_contact', {
        name: 'Khác',
        custom: { [key]: value },
      });
      expect(create).toEqual(expected);
      expect(JSON.stringify(create)).not.toContain(secret);
      const n = (
        await sql<{
          n: string;
        }>`select count(*) as n from contacts.contact where workspace_id=${id}`.execute(
          admin,
        )
      ).rows[0]?.n;
      expect(n).toBe('1');
    },
  );
});

describe('clearing (AC3)', () => {
  it('removes keys for empty, null, empty array and Boolean false', async () => {
    const id = await workspace();
    await defineAll(id, 'contacts.contact');
    const created = await createContact(id, input);
    await applied(id, 'contacts.update_contact', {
      contactId: created.id,
      custom: {
        ma_noi_bo: '   ',
        ghi_chu_rieng: null,
        nhom: [],
        da_goi: false,
        can_nang: '',
        cong_no: null,
      },
    });
    expect((await contact(id, created.id))?.custom).toEqual(
      without(
        stored,
        'ma_noi_bo',
        'ghi_chu_rieng',
        'nhom',
        'da_goi',
        'can_nang',
        'cong_no',
      ),
    );
    // Creating with only cleared values stores the empty object.
    const empty = await createContact(id, { da_goi: false, hang: '' });
    expect((await contact(id, empty.id))?.custom).toEqual({});
  });
});

describe('archived and unknown keys (AC4)', () => {
  it('refuses them and keeps the stored value of an archived field', async () => {
    const id = await workspace();
    const ids = await defineAll(id, 'contacts.contact');
    const created = await createContact(id, input);
    await applied(id, 'platform.archive_custom_field', {
      fieldId: ids.ngay_sinh,
    });
    const before = await contact(id, created.id);
    for (const custom of [
      { ngay_sinh: '2000-01-01' },
      { ngay_sinh: null },
      { khong_ton_tai: SECRET },
    ]) {
      const result = await run(id, 'contacts.update_contact', {
        contactId: created.id,
        custom,
      });
      expect(result).toEqual({
        status: 'rejected',
        code: 'command.invalid_input',
        details: { paths: [`custom.${Object.keys(custom)[0] ?? ''}`] },
      });
      expect(JSON.stringify(result)).not.toContain(SECRET);
    }
    expect(await contact(id, created.id)).toEqual(before);
    // Writing another key keeps the archived value in the record.
    await applied(id, 'contacts.update_contact', {
      contactId: created.id,
      custom: { danh_gia: 1 },
    });
    expect((await contact(id, created.id))?.custom).toMatchObject({
      ngay_sinh: '1990-02-28',
      danh_gia: 1,
    });
    // Restoring the field makes it writable again, value intact.
    await applied(id, 'platform.restore_custom_field', {
      fieldId: ids.ngay_sinh,
    });
    await applied(id, 'contacts.update_contact', {
      contactId: created.id,
      custom: { ngay_sinh: null },
    });
    expect((await contact(id, created.id))?.custom).not.toHaveProperty(
      'ngay_sinh',
    );
  });

  it('refuses keys of fields defined for the other entity', async () => {
    const id = await workspace();
    const { output } = await applied(id, 'platform.define_custom_field', {
      entity: 'tasks.task',
      label: 'Ưu tiên',
      kind: 'rating',
      pii: false,
    });
    expect(
      await run(id, 'contacts.create_contact', {
        name: 'Lân',
        custom: { [(output as { key: string }).key]: 3 },
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: { paths: ['custom.uu_tien'] },
    });
  });
});

describe('undo (AC5)', () => {
  it('undoing a contact update brings back the previous values, redo reapplies', async () => {
    const id = await workspace();
    await defineAll(id, 'contacts.contact');
    const created = await createContact(id, input);
    const edit = await applied(id, 'contacts.update_contact', {
      contactId: created.id,
      custom: { hang: 'moi', da_goi: false, ma_noi_bo: 'Khác' },
    });
    const undone = await undo(id, edit.runId);
    expect(undone).toMatchObject({ status: 'applied' });
    expect((await contact(id, created.id))?.custom).toEqual(stored);
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await undo(id, undone.runId)).toMatchObject({ status: 'applied' });
    expect((await contact(id, created.id))?.custom).toEqual({
      ...without(stored, 'da_goi'),
      hang: 'moi',
      ma_noi_bo: 'Khác',
    });
  });

  it('undoing a task creation then redoing keeps the values', async () => {
    const id = await workspace();
    await defineAll(id, 'tasks.task');
    const created = await createTask(id, input);
    const undone = await undo(id, created.runId);
    expect(undone).toMatchObject({ status: 'applied' });
    expect(await task(id, created.id)).toBeUndefined();
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await undo(id, undone.runId)).toMatchObject({ status: 'applied' });
    expect((await task(id, created.id))?.custom).toEqual(stored);
  });

  it('undoing a task update restores the custom values', async () => {
    const id = await workspace();
    await defineAll(id, 'tasks.task');
    const created = await createTask(id, input);
    const edit = await applied(id, 'tasks.update_task', {
      taskId: created.id,
      custom: { danh_gia: null, nhom: ['moi'] },
    });
    expect(await undo(id, edit.runId)).toMatchObject({ status: 'applied' });
    expect((await task(id, created.id))?.custom).toEqual(stored);
  });
});

describe('personal data (AC6)', () => {
  it('keeps values out of logs, journal, changes and event payloads', async () => {
    logged.length = 0;
    const id = await workspace();
    await defineAll(id, 'contacts.contact');
    await defineAll(id, 'tasks.task');
    const person = await createContact(id, input);
    const edit = await applied(id, 'contacts.update_contact', {
      contactId: person.id,
      custom: { ma_noi_bo: `${SECRET} 2`, so_phu: '0912000111' },
    });
    await run(id, 'contacts.update_contact', {
      contactId: person.id,
      custom: { email_phu: SECRET },
    });
    await undo(id, edit.runId);
    const job = await createTask(id, input);
    await applied(id, 'tasks.update_task', {
      taskId: job.id,
      custom: { ma_noi_bo: null },
    });
    const dump = async (query: ReturnType<typeof sql>) =>
      JSON.stringify((await query.execute(admin)).rows);
    const stores = [
      await dump(
        sql`select payload from platform.outbox_event where workspace_id=${id}`,
      ),
      await dump(
        sql`select input, output from platform.command_run_item where workspace_id=${id}`,
      ),
      await dump(
        sql`select * from platform.audit_change where workspace_id=${id}`,
      ),
      JSON.stringify(logged),
    ];
    for (const text of stores)
      for (const secret of [
        SECRET,
        SECRET_PHONE,
        SECRET_EMAIL,
        'Bí mật',
        '0912000111',
      ])
        expect(text).not.toContain(secret);
  });
});

describe('workspace isolation (RLS)', () => {
  it('B neither reads A values nor writes with A definitions', async () => {
    const a = await workspace();
    const b = await workspace(otherAccount);
    await defineAll(a, 'contacts.contact');
    const created = await createContact(a, input);
    const ownerB = await actorFor(b, otherAccount);
    const visible = await tenancy.withWorkspace(b, ownerB, (db) =>
      sql<{
        custom: unknown;
      }>`select custom from contacts.contact`.execute(db),
    );
    expect(visible.rows).toEqual([]);
    // B has no definition for A's keys: refused, A unchanged.
    expect(
      await run(
        b,
        'contacts.create_contact',
        { name: 'B', custom: { danh_gia: 3 } },
        ownerB,
      ),
    ).toMatchObject({
      status: 'rejected',
      details: { paths: ['custom.danh_gia'] },
    });
    expect(
      await run(
        b,
        'contacts.update_contact',
        { contactId: created.id, custom: { danh_gia: 1 } },
        ownerB,
      ),
    ).toMatchObject({ status: 'rejected' });
    expect((await contact(a, created.id))?.custom).toEqual(stored);
  });
});

describe('table contract (ADR-021 §3)', () => {
  it('requires the jsonb column, its check and the GIN index', async () => {
    for (const manifest of [contactsManifest, tasksManifest])
      expect(await inspectModuleContract(admin, manifest)).toEqual([]);
    await admin
      .transaction()
      .execute(async (tx) => {
        await sql`drop index contacts.contact_custom`.execute(tx);
        await sql`alter table contacts.contact drop constraint contact_custom_object`.execute(
          tx,
        );
        expect(await inspectModuleContract(tx, contactsManifest)).toEqual([
          'contacts.contact.custom: requires validated object size check',
          'contacts.contact.custom: requires GIN index (custom jsonb_ops)',
        ]);
        throw new Error('rollback');
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== 'rollback')
          throw error;
      });
    // The size limit holds even for a write that bypasses the validator.
    await expect(
      admin.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await sql`update contacts.contact set custom=jsonb_build_object('x', repeat('a', 20000))`.execute(
          tx,
        );
      }),
    ).rejects.toThrow(/contact_custom_object/);
  });
});
