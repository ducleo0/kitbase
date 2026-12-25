// C16-S03: reading, filtering and sorting lists by workspace custom fields,
// on real Postgres with the production registry, migrations and modules
// (ADR-021 §5; ADR-025 §2, §7; ADR-009 §8).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  CompiledQuery,
  Kysely,
  PostgresDialect,
  sql,
  type KyselyPlugin,
} from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import type {
  ApplyResult,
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
import { collectionLookup } from '../../packages/platform/query/collection.js';

type Uuid = ReturnType<typeof crypto.randomUUID>;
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
    deployment: { registry, build: 'custom-query-test', actor: 'test' },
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
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actorFor(
  workspaceId: Uuid,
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

async function run(
  workspaceId: Uuid,
  name: string,
  input: unknown,
  accountId = ownerAccount,
): Promise<ApplyResult> {
  const batch: CommandBatch = {
    workspaceId,
    actor: await actorFor(workspaceId, accountId),
    source: { kind: 'admin' },
    commands: [{ name, input }],
    idempotencyKey: crypto.randomUUID(),
  };
  return bus.applyDirect(batch);
}
async function applied<T>(
  workspaceId: Uuid,
  name: string,
  input: unknown,
  accountId = ownerAccount,
): Promise<T> {
  const result = await run(workspaceId, name, input, accountId);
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

type Result =
  { ok: true; data: Page } | { ok: false; code: string; paths?: string[] };
interface Page {
  items: { id: string; name?: string; custom?: Record<string, unknown> }[];
  nextCursor: string | null;
}
async function query(
  workspaceId: Uuid,
  input: unknown,
  options: { name?: string; accountId?: Uuid; actor?: UserActor } = {},
): Promise<Result> {
  const actor =
    options.actor ?? (await actorFor(workspaceId, options.accountId));
  const { results } = await access.executeQueries(tenancy, workspaceId, actor, [
    { name: options.name ?? 'contacts.search_contacts', input },
  ]);
  return results[0] as Result;
}
async function page(workspaceId: Uuid, input: unknown, accountId?: Uuid) {
  const result = await query(workspaceId, input, {
    ...(accountId ? { accountId } : {}),
  });
  if (!result.ok) throw new Error(`query failed: ${JSON.stringify(result)}`);
  return result.data;
}
/** Every page through `nextCursor`, as ids. */
async function allIds(workspaceId: Uuid, input: Record<string, unknown>) {
  const ids: string[] = [];
  let cursor: string | null | undefined;
  for (let guard = 0; guard < 50; guard += 1) {
    const data = await page(workspaceId, {
      ...input,
      ...(cursor ? { cursor } : {}),
    });
    ids.push(...data.items.map((item) => item.id));
    cursor = data.nextCursor;
    if (!cursor) return ids;
  }
  throw new Error('too many pages');
}

const options = [
  { label: 'VIP', color: 1 },
  { label: 'Mới', color: 3 },
  { label: 'Cũ' },
];
const kinds = [
  { label: 'Mã', kind: 'text', pii: false },
  { label: 'Ghi chú', kind: 'longtext', pii: true },
  { label: 'Cân nặng', kind: 'number', scale: 2, pii: false },
  { label: 'Công nợ', kind: 'money', pii: false },
  { label: 'Đã gọi', kind: 'bool', pii: false },
  { label: 'Ngày sinh', kind: 'date', pii: true },
  { label: 'Hẹn lúc', kind: 'datetime', pii: false },
  { label: 'Hạng', kind: 'enum', enumValues: options, pii: false },
  { label: 'Nhóm', kind: 'multi_select', enumValues: options, pii: false },
  { label: 'Số phụ', kind: 'phone', pii: true },
  { label: 'Email phụ', kind: 'email', pii: true },
  { label: 'Trang web', kind: 'url', pii: false },
  { label: 'Đánh giá', kind: 'rating', pii: false },
] as const;

/** Values sent for rows r1..r8 (r7, r8 have no custom value at all). */
const rows: Record<string, unknown>[] = [
  {
    ma: 'Anh',
    ghi_chu: 'Gọi trước 9 giờ',
    can_nang: '-1.5',
    cong_no: 100,
    da_goi: true,
    ngay_sinh: '1990-01-02',
    hen_luc: '2026-12-25T08:30:00+07:00',
    hang: 'cu',
    nhom: ['vip'],
    so_phu: '0912345678',
    danh_gia: 3,
  },
  {
    ma: 'Ánh',
    can_nang: 2.25,
    cong_no: -500,
    ngay_sinh: '1985-06-30',
    hen_luc: '2026-12-25T02:00:00Z',
    hang: 'vip',
    nhom: ['moi', 'cu'],
    email_phu: 'lan@example.vn',
    danh_gia: 5,
  },
  {
    ma: 'Ấn',
    can_nang: 10,
    cong_no: 0,
    da_goi: true,
    ngay_sinh: '2001-12-31',
    hen_luc: '2026-12-24T23:00:00-01:00',
    hang: 'moi',
    nhom: ['vip', 'moi'],
    trang_web: 'https://mocan.vn',
    danh_gia: 1,
  },
  {
    ma: 'Dũng',
    can_nang: '0.5',
    cong_no: 999_999_999_999_999,
    ngay_sinh: '1990-01-02',
    hen_luc: '2026-12-25T07:00:00+07:00',
    hang: 'vip',
    danh_gia: 3,
  },
  {
    ma: 'Duy',
    can_nang: '-10.25',
    cong_no: -999_999_999_999_999,
    danh_gia: 2,
  },
  {
    ma: 'Đặng',
    da_goi: true,
    ngay_sinh: '2000-02-29',
    hen_luc: '2026-12-31T23:59:59.999Z',
    hang: 'cu',
  },
  {},
  {},
];
// Sort rank of every row per field (null = empty). Text ranks follow the
// Vietnamese order ADR-024 §3 fixes; Select ranks follow option order.
const ranks: Record<string, (number | null)[]> = {
  ma: [1, 2, 3, 4, 5, 6, null, null],
  can_nang: [-1.5, 2.25, 10, 0.5, -10.25, null, null, null],
  cong_no: [
    100,
    -500,
    0,
    999_999_999_999_999,
    -999_999_999_999_999,
    null,
    null,
    null,
  ],
  danh_gia: [3, 5, 1, 3, 2, null, null, null],
  ngay_sinh: [
    '1990-01-02',
    '1985-06-30',
    '2001-12-31',
    '1990-01-02',
    null,
    '2000-02-29',
    null,
    null,
  ].map((value) => (value ? Date.parse(value) : null)),
  hen_luc: [
    '2026-12-25T01:30:00Z',
    '2026-12-25T02:00:00Z',
    '2026-12-25T00:00:00Z',
    '2026-12-25T00:00:00Z',
    null,
    '2026-12-31T23:59:59.999Z',
    null,
    null,
  ].map((value) => (value ? Date.parse(value) : null)),
  // vip, moi, cu
  hang: [3, 1, 2, 1, null, 3, null, null],
  // Boolean has no empty: "no" (0) before "yes" (1) ascending.
  da_goi: [1, 0, 1, 0, 0, 1, 0, 0],
};
function expected(ids: string[], rank: (number | null)[], dir: 'asc' | 'desc') {
  const sign = dir === 'asc' ? 1 : -1;
  return ids
    .map((id, index) => ({ id, rank: rank[index] ?? null }))
    .sort((a, b) => {
      if (a.rank === null && b.rank !== null) return 1;
      if (b.rank === null && a.rank !== null) return -1;
      if (a.rank !== null && b.rank !== null && a.rank !== b.rank)
        return sign * (a.rank - b.rank);
      return sign * (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    })
    .map((row) => row.id);
}

let a: Uuid;
let b: Uuid;
let ids: string[];
const fieldIds: Record<string, string> = {};
const fieldIdsB: Record<string, string> = {};

beforeAll(async () => {
  a = await workspace();
  b = await workspace(otherAccount);
  for (const field of kinds) {
    const { fieldId, key } = await applied<{ fieldId: string; key: string }>(
      a,
      'platform.define_custom_field',
      { entity: 'contacts.contact', ...field },
    );
    fieldIds[key] = fieldId;
  }
  expect(Object.keys(fieldIds).sort()).toEqual(
    [...new Set(rows.flatMap((row) => Object.keys(row)))].sort(),
  );
  ids = [];
  for (const [index, custom] of rows.entries())
    ids.push(
      (
        await applied<{ contactId: string }>(a, 'contacts.create_contact', {
          name: `R${String(index + 1)}`,
          ...(Object.keys(custom).length ? { custom } : {}),
        })
      ).contactId,
    );
  // B uses the same keys for its own fields and data.
  for (const field of [kinds[0], kinds[7]]) {
    const { fieldId, key } = await applied<{ fieldId: string; key: string }>(
      b,
      'platform.define_custom_field',
      { entity: 'contacts.contact', ...field },
      otherAccount,
    );
    fieldIdsB[key] = fieldId;
  }
  await applied(
    b,
    'contacts.create_contact',
    { name: 'B1', custom: { ma: 'Anh', hang: 'vip' } },
    otherAccount,
  );
}, 180_000);

const row = (index: number) => ids[index] ?? '';
const sorted = (values: string[]) => [...values].sort();

describe('reading values and metadata (AC1)', () => {
  it('lists and details carry stored values only with include.custom', async () => {
    const list = await page(a, {
      include: { custom: true },
      sort: { field: 'name', dir: 'asc' },
      limit: 100,
    });
    expect(list.items.map((item) => item.id)).toEqual(ids);
    expect(list.items[0]?.custom).toEqual({
      ma: 'Anh',
      ghi_chu: 'Gọi trước 9 giờ',
      can_nang: -1.5,
      cong_no: 100,
      da_goi: true,
      ngay_sinh: '1990-01-02',
      hen_luc: '2026-12-25T01:30:00.000Z',
      hang: 'cu',
      nhom: ['vip'],
      so_phu: '0912345678',
      danh_gia: 3,
    });
    expect(list.items[6]?.custom).toEqual({});
    const plain = await page(a, { sort: { field: 'name', dir: 'asc' } });
    expect(plain.items.every((item) => !('custom' in item))).toBe(true);
    const detail = await page(a, { ids: [row(1)], include: { custom: true } });
    expect(detail.items).toHaveLength(1);
    expect(detail.items[0]?.custom).toMatchObject({
      ma: 'Ánh',
      can_nang: 2.25,
      email_phu: 'lan@example.vn',
      nhom: ['moi', 'cu'],
    });
  });

  it('publishes customFields per readable entity and changes schemaHash with definitions', async () => {
    const schema = async (actor?: UserActor) => {
      const result = (
        await access.executeQueries(tenancy, a, actor ?? (await actorFor(a)), [
          { name: 'platform.get_workspace_schema', input: {} },
        ])
      ).results[0] as {
        ok: true;
        data: {
          schemaHash: string;
          modules: { id: string; customFields?: Record<string, unknown[]> }[];
        };
      };
      expect(result.ok).toBe(true);
      return result.data;
    };
    const before = await schema();
    const contacts = before.modules.find((m) => m.id === 'contacts');
    const tasks = before.modules.find((m) => m.id === 'tasks');
    expect(tasks?.customFields).toEqual({ 'tasks.task': [] });
    const fields = contacts?.customFields?.['contacts.contact'] as {
      key: string;
      sortable: boolean;
    }[];
    expect(fields.map((field) => field.key)).toEqual(Object.keys(fieldIds));
    // C16-S05a AC1: each field carries the id its management commands take.
    expect(fields.find((field) => field.key === 'hang')).toEqual({
      id: fieldIds.hang,
      key: 'hang',
      kind: 'enum',
      label: 'Hạng',
      pii: false,
      position: expect.any(Number) as number,
      sortable: true,
      enumValues: [
        { value: 'vip', label: 'VIP', archived: false, color: 1 },
        { value: 'moi', label: 'Mới', archived: false, color: 3 },
        { value: 'cu', label: 'Cũ', archived: false, color: 0 },
      ],
    });
    expect(fields.find((field) => field.key === 'can_nang')).toMatchObject({
      kind: 'number',
      scale: 2,
      sortable: true,
    });
    expect(fields.find((field) => field.key === 'ngay_sinh')).toMatchObject({
      label: 'Ngày sinh',
      pii: true,
    });
    expect(
      Object.fromEntries(fields.map((field) => [field.key, field.sortable])),
    ).toEqual({
      ma: true,
      ghi_chu: false,
      can_nang: true,
      cong_no: true,
      da_goi: true,
      ngay_sinh: true,
      hen_luc: true,
      hang: true,
      nhom: false,
      so_phu: false,
      email_phu: false,
      trang_web: false,
      danh_gia: true,
    });
    // Same definitions, same hash; any definition change moves it.
    expect((await schema()).schemaHash).toBe(before.schemaHash);
    await applied(a, 'platform.update_custom_field', {
      fieldId: fieldIds.trang_web,
      label: 'Trang riêng',
    });
    const relabelled = await schema();
    expect(relabelled.schemaHash).not.toBe(before.schemaHash);
    await applied(a, 'platform.update_custom_field', {
      fieldId: fieldIds.trang_web,
      label: 'Trang web',
    });
    expect((await schema()).schemaHash).toBe(before.schemaHash);
    // Without the list permission the entity's fields are not published.
    const reader = await actorFor(a);
    const limited: UserActor = {
      ...reader,
      permissions: new Set(
        [...reader.permissions].filter(
          (permission) => permission !== 'contacts.view_contacts',
        ),
      ),
    };
    const hidden = await schema(limited);
    expect(
      hidden.modules.find((m) => m.id === 'contacts')?.customFields,
    ).toBeUndefined();
  });
});

describe('filters (AC2, ADR-025 §2)', () => {
  const match = async (filter: Record<string, unknown>) =>
    sorted(
      (await page(a, { filter, limit: 100 })).items.map((item) => item.id),
    );
  const of = (...indexes: number[]) => sorted(indexes.map(row));

  it('matches every kind with its operators', async () => {
    const cases: [Record<string, unknown>, number[]][] = [
      [{ 'custom.ma': { eq: 'Anh' } }, [0]],
      [{ 'custom.ma': { eq: '  Anh ' } }, [0]],
      [{ 'custom.ma': { in: ['Anh', 'Duy'] } }, [0, 4]],
      [{ 'custom.ma': { isNull: true } }, [6, 7]],
      [{ 'custom.ma': { isNull: false } }, [0, 1, 2, 3, 4, 5]],
      [{ 'custom.ghi_chu': { isNull: false } }, [0]],
      [{ 'custom.can_nang': { eq: '2.25' } }, [1]],
      [{ 'custom.can_nang': { eq: -10.25 } }, [4]],
      [{ 'custom.can_nang': { isNull: true } }, [5, 6, 7]],
      [{ 'custom.cong_no': { eq: -500 } }, [1]],
      [{ 'custom.cong_no': { eq: 0 } }, [2]],
      [{ 'custom.da_goi': { eq: true } }, [0, 2, 5]],
      [{ 'custom.da_goi': { eq: false } }, [1, 3, 4, 6, 7]],
      [{ 'custom.ngay_sinh': { isNull: false } }, [0, 1, 2, 3, 5]],
      [{ 'custom.hen_luc': { isNull: true } }, [4, 6, 7]],
      [{ 'custom.hang': { eq: 'vip' } }, [1, 3]],
      [{ 'custom.hang': { in: ['cu', 'moi'] } }, [0, 2, 5]],
      [{ 'custom.nhom': { in: ['moi'] } }, [1, 2]],
      [{ 'custom.nhom': { in: ['cu', 'vip'] } }, [0, 1, 2]],
      [{ 'custom.nhom': { isNull: true } }, [3, 4, 5, 6, 7]],
      [{ 'custom.so_phu': { eq: '+84 912 345 678' } }, [0]],
      [{ 'custom.email_phu': { in: ['LAN@example.vn'] } }, [1]],
      [{ 'custom.trang_web': { isNull: false } }, [2]],
      [{ 'custom.danh_gia': { in: [3, 5] } }, [0, 1, 3]],
      [{ 'custom.danh_gia': { eq: 1 } }, [2]],
      // Conditions AND together.
      [{ 'custom.hang': { eq: 'vip' }, 'custom.danh_gia': { eq: 3 } }, [3]],
    ];
    for (const [filter, indexes] of cases)
      expect(await match(filter), JSON.stringify(filter)).toEqual(
        of(...indexes),
      );
  });

  it('refuses operators and values that do not fit the kind, naming the path', async () => {
    for (const [key, operators] of [
      ['ghi_chu', { eq: 'x' }],
      ['can_nang', { in: [1] }],
      ['can_nang', { eq: '1.234' }],
      ['da_goi', { isNull: true }],
      ['ngay_sinh', { eq: '1990-01-02' }],
      ['hen_luc', { eq: '2026-12-25T01:30:00Z' }],
      ['nhom', { eq: 'vip' }],
      ['hang', { eq: 'khong_co' }],
      ['trang_web', { eq: 'https://mocan.vn' }],
      ['danh_gia', { eq: 6 }],
      ['khong_co', { isNull: true }],
    ] as const)
      expect(
        await query(a, { filter: { [`custom.${key}`]: operators } }),
        `${key} ${JSON.stringify(operators)}`,
      ).toEqual({
        ok: false,
        code: 'query.invalid_input',
        paths: [`filter.custom.${key}`],
      });
    // Malformed paths and more than 20 values fail the input schema.
    for (const filter of [
      { 'custom.Ma': { eq: 'x' } },
      { ma: { eq: 'x' } },
      { 'custom.ma': { in: Array.from({ length: 21 }, (_, i) => String(i)) } },
      { 'custom.ma': { gt: 'x' } },
    ])
      expect(await query(a, { filter })).toMatchObject({
        ok: false,
        code: 'query.invalid_input',
      });
  });

  it('logs neither values nor custom keys', async () => {
    logged.length = 0;
    await query(a, { filter: { 'custom.so_phu': { eq: '0912345678' } } });
    await query(a, { filter: { 'custom.khong_co': { eq: 'Bí mật' } } });
    const text = JSON.stringify(logged);
    expect(text).not.toContain('0912345678');
    expect(text).not.toContain('Bí mật');
    expect(text).not.toContain('so_phu');
    expect(text).not.toContain('khong_co');
  });
});

describe('sorting (AC3, ADR-025 §7)', () => {
  it('orders every sortable kind both ways with empties last, across pages without duplicates or gaps', async () => {
    for (const [key, rank] of Object.entries(ranks))
      for (const dir of ['asc', 'desc'] as const) {
        const want = expected(ids, rank, dir);
        for (const limit of [2, 3, 100])
          expect(
            await allIds(a, { sort: { field: `custom.${key}`, dir }, limit }),
            `${key} ${dir} ${String(limit)}`,
          ).toEqual(want);
      }
  });

  it('follows Vietnamese order for Text: Anh < Ánh < Ấn, Dũng < Duy < Đặng', async () => {
    const data = await page(a, {
      sort: { field: 'custom.ma', dir: 'asc' },
      include: { custom: true },
      limit: 6,
    });
    expect(data.items.map((item) => item.custom?.ma)).toEqual([
      'Anh',
      'Ánh',
      'Ấn',
      'Dũng',
      'Duy',
      'Đặng',
    ]);
  });

  it('combines a custom filter with a custom sort', async () => {
    expect(
      await allIds(a, {
        filter: { 'custom.hang': { in: ['vip', 'moi'] } },
        sort: { field: 'custom.can_nang', dir: 'desc' },
        limit: 1,
      }),
    ).toEqual([row(2), row(1), row(3)]);
  });

  it('refuses kinds that do not sort and unknown fields', async () => {
    for (const key of [
      'ghi_chu',
      'nhom',
      'so_phu',
      'email_phu',
      'trang_web',
      'khong_co',
    ])
      expect(
        await query(a, { sort: { field: `custom.${key}`, dir: 'asc' } }),
        key,
      ).toEqual({
        ok: false,
        code: 'query.invalid_input',
        paths: ['sort.field'],
      });
  });

  it('keeps an archived option in place; a definition change between pages expires the cursor', async () => {
    const reorder = (list: { value: string; archived?: boolean }[]) =>
      applied(a, 'platform.update_custom_field', {
        fieldId: fieldIds.hang,
        enumValues: list.map((option) => ({
          ...option,
          label: { vip: 'VIP', moi: 'Mới', cu: 'Cũ' }[option.value],
        })),
      });
    await reorder([
      { value: 'vip' },
      { value: 'moi' },
      { value: 'cu', archived: true },
    ]);
    expect(
      await allIds(a, { sort: { field: 'custom.hang', dir: 'asc' }, limit: 2 }),
    ).toEqual(expected(ids, ranks.hang ?? [], 'asc'));
    const first = await page(a, {
      sort: { field: 'custom.hang', dir: 'asc' },
      limit: 2,
    });
    await reorder([
      { value: 'cu', archived: false },
      { value: 'vip' },
      { value: 'moi' },
    ]);
    expect(
      await query(a, {
        sort: { field: 'custom.hang', dir: 'asc' },
        limit: 2,
        cursor: first.nextCursor,
      }),
    ).toEqual({ ok: false, code: 'query.cursor_expired' });
    // The new order applies from the start: Cũ, VIP, Mới.
    expect(
      await allIds(a, { sort: { field: 'custom.hang', dir: 'asc' }, limit: 3 }),
    ).toEqual(expected(ids, [1, 2, 3, 2, null, 1, null, null], 'asc'));
    await reorder([{ value: 'vip' }, { value: 'moi' }, { value: 'cu' }]);
  });

  it('a cursor never carries values', async () => {
    const data = await page(a, {
      sort: { field: 'custom.ma', dir: 'asc' },
      limit: 1,
    });
    const cursor = Buffer.from(data.nextCursor ?? '', 'base64url').toString(
      'utf8',
    );
    expect(cursor).not.toContain('Anh');
    expect(Object.keys(JSON.parse(cursor) as object).sort()).toEqual([
      'after',
      'h',
      'v',
    ]);
  });
});

describe('archived fields (AC5) and workspace isolation', () => {
  it('refuses filter and sort on an archived field; values come back on restore', async () => {
    const first = await page(a, {
      sort: { field: 'custom.ma', dir: 'asc' },
      limit: 2,
    });
    await applied(a, 'platform.archive_custom_field', { fieldId: fieldIds.ma });
    // Archived between two pages: the cursor expires (ADR-025 §7.2).
    expect(
      await query(a, {
        sort: { field: 'custom.ma', dir: 'asc' },
        limit: 2,
        cursor: first.nextCursor,
      }),
    ).toEqual({ ok: false, code: 'query.cursor_expired' });
    expect(await query(a, { filter: { 'custom.ma': { eq: 'Anh' } } })).toEqual({
      ok: false,
      code: 'query.invalid_input',
      paths: ['filter.custom.ma'],
    });
    expect(
      await query(a, { sort: { field: 'custom.ma', dir: 'asc' } }),
    ).toEqual({
      ok: false,
      code: 'query.invalid_input',
      paths: ['sort.field'],
    });
    const hidden = await page(a, { ids: [row(0)], include: { custom: true } });
    expect(hidden.items[0]?.custom).not.toHaveProperty('ma');
    await applied(a, 'platform.restore_custom_field', { fieldId: fieldIds.ma });
    const back = await page(a, { ids: [row(0)], include: { custom: true } });
    expect(back.items[0]?.custom).toMatchObject({ ma: 'Anh' });
  });

  it('B reads only its rows and fields under the same keys; A ids stay invisible', async () => {
    const own = await page(
      b,
      { filter: { 'custom.ma': { eq: 'Anh' } }, include: { custom: true } },
      otherAccount,
    );
    expect(own.items.map((item) => item.name)).toEqual(['B1']);
    expect(own.items[0]?.custom).toEqual({ ma: 'Anh', hang: 'vip' });
    expect(
      (
        await page(
          b,
          { sort: { field: 'custom.hang', dir: 'asc' }, limit: 100 },
          otherAccount,
        )
      ).items.map((item) => item.name),
    ).toEqual(['B1']);
    // A key only A defined is unknown in B.
    expect(
      await query(
        b,
        { filter: { 'custom.can_nang': { isNull: false } } },
        { accountId: otherAccount },
      ),
    ).toEqual({
      ok: false,
      code: 'query.invalid_input',
      paths: ['filter.custom.can_nang'],
    });
    expect(
      (await page(b, { ids: ids, include: { custom: true } }, otherAccount))
        .items,
    ).toEqual([]);
    // And A's reads never include B's row.
    expect(
      (await page(a, { filter: { 'custom.ma': { eq: 'Anh' } } })).items.map(
        (item) => item.id,
      ),
    ).toEqual([row(0)]);
  });

  it('tasks lists read, filter and sort their own fields', async () => {
    const { fieldId, key } = await applied<{ fieldId: string; key: string }>(
      a,
      'platform.define_custom_field',
      { entity: 'tasks.task', label: 'Ưu tiên', kind: 'rating', pii: false },
    );
    expect(fieldId).toBeTruthy();
    const created: string[] = [];
    for (const value of [2, null, 5])
      created.push(
        (
          await applied<{ taskId: string }>(a, 'tasks.create_task', {
            title: `Việc ${String(value)}`,
            ...(value === null ? {} : { custom: { [key]: value } }),
          })
        ).taskId,
      );
    const result = await query(
      a,
      {
        sort: { field: `custom.${key}`, dir: 'desc' },
        filter: { [`custom.${key}`]: { isNull: false } },
        include: { custom: true },
      },
      { name: 'tasks.list_tasks' },
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        items: [
          { id: created[2], custom: { [key]: 5 } },
          { id: created[0], custom: { [key]: 2 } },
        ],
      },
    });
    // A contacts key is not a tasks field.
    expect(
      await query(
        a,
        { filter: { 'custom.ma': { eq: 'Anh' } } },
        { name: 'tasks.list_tasks' },
      ),
    ).toMatchObject({ ok: false, paths: ['filter.custom.ma'] });
  });
});

describe('performance on the ADR-009 fixture (AC4, ADR-025 §7.3)', () => {
  // Under RLS the GIN index on `custom` is not used (ADR-021, clarified
  // 25/12/2026, #319): reads scan the workspace's rows through an index on
  // `workspace_id`, never the whole table.
  it('filters and sorts 50,000 rows a workspace with 20 custom fields under p95 300 ms, scanning only the workspace', async () => {
    const bench = await workspace();
    const keys: { text: string[]; number: string[] } = { text: [], number: [] };
    for (let index = 1; index <= 10; index += 1) {
      const suffix = String(index).padStart(2, '0');
      keys.text.push(
        (
          await applied<{ key: string }>(
            bench,
            'platform.define_custom_field',
            {
              entity: 'contacts.contact',
              label: `T${suffix}`,
              kind: 'text',
              pii: false,
            },
          )
        ).key,
      );
      keys.number.push(
        (
          await applied<{ key: string }>(
            bench,
            'platform.define_custom_field',
            {
              entity: 'contacts.contact',
              label: `N${suffix}`,
              kind: 'number',
              scale: 2,
              pii: false,
            },
          )
        ).key,
      );
    }
    expect(keys.text).toEqual(
      Array.from(
        { length: 10 },
        (_, i) => `t${String(i + 1).padStart(2, '0')}`,
      ),
    );
    // Bench rows go in as the owner role with triggers off (fixture only):
    // 50,000 rows in the bench workspace and in four other workspaces.
    const others = Array.from({ length: 4 }, () => crypto.randomUUID());
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      for (const ws of [bench, ...others])
        await sql`insert into contacts.contact(workspace_id,id,name,revision,created_at,updated_at,custom)
          select ${ws}::uuid, gen_random_uuid(), 'bench' || lpad(i::text,6,'0'), 1, now(), now(),
            (select jsonb_object_agg('t' || lpad(k::text,2,'0'),
                case when k = 1 then 'nhom' || (i % 10)::text
                  else (array['Anh','Ánh','Ấn','Dũng','Duy','Đặng'])[1 + (i * k) % 6] || ' ' || ((i::bigint * 7919 + k) % 9973)::text end)
              from generate_series(1,10) k)
            || (select jsonb_object_agg('n' || lpad(k::text,2,'0'), round(((i::bigint * 104729 + k * 13) % 2000000 - 1000000) / 100.0, 2))
              from generate_series(1,10) k)
          from generate_series(1,50000) i`.execute(tx);
    });
    await sql`analyze contacts.contact`.execute(admin);
    const owner = await actorFor(bench);
    // The plan of the exact page SQL the runner builds, as `kitbase_app`
    // with the workspace set (RLS on): captured by a plugin, then EXPLAINed.
    const search = contactsManifest.queries.find(
      (candidate) => candidate.name === 'contacts.search_contacts',
    );
    if (!search?.collection) throw new Error('search_contacts');
    const collection = search.collection;
    const rare = { 'custom.t02': { eq: 'Anh 1' } };
    const plan = await tenancy.withWorkspace(
      bench,
      owner,
      async (tx) => {
        const executor = tx.getExecutor();
        const captured: CompiledQuery[] = [];
        const recorder: KyselyPlugin = {
          transformQuery: (args) => {
            captured.push(executor.compileQuery(args.node, args.queryId));
            return args.node;
          },
          transformResult: (args) => Promise.resolve(args.result),
        };
        await collectionLookup(tx.withPlugin(recorder), bench, owner, [
          contactsManifest,
        ])(
          collection,
          search.input.parse({
            filter: rare,
            sort: { field: 'custom.t02', dir: 'asc' },
            limit: 25,
          }) as Parameters<ReturnType<typeof collectionLookup>>[1],
        );
        const page = captured.find((query) =>
          query.sql.includes('with anchor as'),
        );
        if (!page) throw new Error('page query not captured');
        const result = await tx.executeQuery<{ 'QUERY PLAN': string }>(
          CompiledQuery.raw(`explain ${page.sql}`, [...page.parameters]),
        );
        return result.rows.map((line) => line['QUERY PLAN']).join('\n');
      },
      { readOnly: true, isolationLevel: 'repeatable read' },
    );
    const workspaceIndexes = (
      await sql<{
        indexname: string;
      }>`select indexname from pg_indexes where schemaname='contacts' and tablename='contact' and indexdef like '%(workspace_id%'`.execute(
        admin,
      )
    ).rows.map((row) => row.indexname);
    expect(workspaceIndexes.length).toBeGreaterThan(0);
    expect(plan).not.toMatch(/Seq Scan on contact\b/);
    expect(
      workspaceIndexes.some(
        (name) =>
          plan.includes(`using ${name} on contact r`) ||
          plan.includes(`Bitmap Index Scan on ${name} `),
      ),
      plan,
    ).toBe(true);
    const measure = async (input: Record<string, unknown>, rows = 25) => {
      const times: number[] = [];
      for (let sample = 0; sample < 25; sample += 1) {
        const started = performance.now();
        const { results } = await access.executeQueries(tenancy, bench, owner, [
          { name: 'contacts.search_contacts', input },
        ]);
        times.push(performance.now() - started);
        const result = results[0] as Result;
        if (!result.ok) throw new Error(JSON.stringify(result));
        if (rows === 25) expect(result.data.items).toHaveLength(25);
        else expect(result.data.items.length).toBeLessThanOrEqual(rows);
      }
      times.sort((x, y) => x - y);
      return times[Math.ceil(times.length * 0.95) - 1] ?? Infinity;
    };
    // One custom filter (5,000 rows) and a sort by a custom field, 25 rows.
    const filter = { 'custom.t01': { eq: 'nhom3' } };
    const text = await measure({
      filter,
      sort: { field: 'custom.t02', dir: 'asc' },
      include: { custom: true },
      limit: 25,
    });
    const number = await measure({
      filter,
      sort: { field: 'custom.n01', dir: 'desc' },
      include: { custom: true },
      limit: 25,
    });
    // Hardest under a workspace scan: a filter matching very few rows, and
    // one matching none, so every row of the workspace is read.
    const few = await measure(
      { filter: rare, sort: { field: 'custom.t02', dir: 'asc' }, limit: 25 },
      5,
    );
    const none = await measure(
      {
        filter: { 'custom.t03': { isNull: true } },
        sort: { field: 'custom.t02', dir: 'asc' },
        limit: 25,
      },
      0,
    );
    // Reported, not gated: a filter matching every row of the workspace.
    const wide = await measure({
      filter: { 'custom.t03': { isNull: false } },
      sort: { field: 'custom.t02', dir: 'asc' },
      limit: 25,
    });
    console.info(
      `custom field benchmark: rows/workspace=50000 workspaces=5 fields=20 samples=25 p95 text=${text.toFixed(1)}ms number=${number.toFixed(1)}ms few-rows=${few.toFixed(1)}ms no-rows=${none.toFixed(1)}ms all-rows-text=${wide.toFixed(1)}ms`,
    );
    console.info(`custom field plan (kitbase_app, RLS):\n${plan}`);
    expect(text).toBeLessThan(300);
    expect(number).toBeLessThan(300);
    expect(few).toBeLessThan(300);
    expect(none).toBeLessThan(300);
  }, 600_000);
});
