import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import {
  defineCollectionQuery,
  defineQuery,
} from '../../packages/sdk/src/query.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import type { UserActor } from '../../packages/sdk/src/command.js';
import { workspaceRoutes } from '../../apps/api/src/workspaces.js';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';
import { collectionLookup } from '../../packages/platform/query/collection.js';
import { collectionInputSchema } from '../../packages/sdk/src/collection-schema.js';

const workspaces = Array.from({ length: 5 }, () => crypto.randomUUID());
function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null)
    throw new Error('Missing fixture value');
  return value;
}
const workspace = required(workspaces[0]);
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(['sample.view']),
};
const query = defineCollectionQuery({
  name: 'sample.list',
  entity: 'sample.record',
  permission: 'sample.view',
  fields: ['title', 'stage', 'amount', 'created_at'],
  filters: ['stage', 'amount', 'created_at'],
  sorts: ['title', 'stage', 'amount'],
  defaultSort: { field: 'title', dir: 'asc' },
  countsBy: ['stage'],
  search: true,
  namedFilters: {
    pending: {
      labelKey: 'fixture',
      filter: { stage: { eq: 'todo' }, amount: { lt: 20 } },
      markRows: true,
    },
  },
});
const legacy = defineCollectionQuery({
  name: 'sample.lookup',
  entity: 'sample.record',
  permission: 'sample.view',
  fields: ['title'],
});
const contextual = defineCollectionQuery({
  name: 'sample.contextual',
  entity: 'sample.record',
  permission: 'sample.view',
  fields: ['title', 'stage', 'due_date', 'member_id'],
  filters: ['stage', 'due_date', 'member_id'],
  namedFilters: {
    overdue: {
      labelKey: 'fixture',
      filter: { stage: { in: ['todo'] }, due_date: { lt: 'today' } },
      markRows: true,
    },
    mine: { labelKey: 'fixture', filter: { member_id: { me: true } } },
  },
});
const forbidden = defineQuery({
  name: 'sample.secret',
  permission: 'sample.secret',
  input: z.object({}),
  output: z.object({}),
  handler: () => Promise.resolve({}),
});
const slow = defineQuery({
  name: 'sample.slow',
  permission: 'sample.view',
  input: z.object({}),
  output: z.object({}),
  handler: async (ctx: { actor: UserActor; db: Transaction<unknown> }) => {
    await sql`select pg_sleep(4)`.execute(ctx.db);
    return {};
  },
});
const module = defineModule({
  id: 'sample',
  version: '1.0.0',
  labelKey: 'fixture',
  dependsOn: {},
  permissions: [
    { key: 'sample.view', labelKey: 'fixture' },
    { key: 'sample.secret', labelKey: 'fixture' },
  ],
  commands: [],
  queries: [query, legacy, forbidden, slow, contextual],
  events: [],
  migrations: './migrations',
  tables: {
    record: {
      labelKey: 'fixture',
      columns: {
        title: { kind: 'text', pii: true, searchable: true },
        phone: { kind: 'phone', pii: true, searchable: true },
        email: { kind: 'email', pii: true, searchable: true },
        stage: { kind: 'enum', enumValues: ['todo', 'done'] },
        amount: { kind: 'int' },
        created_at: { kind: 'datetime' },
        due_date: { kind: 'date' },
        member_id: { kind: 'member' },
      },
    },
  },
});
const registry = createModuleRegistry([module]);
const logger = { info: vi.fn() };
const access = createWorkspaceModuleAccess(() => registry, logger);
const routes = workspaceRoutes(
  {
    api: {
      getSession: () => Promise.resolve({ user: { id: actor.accountId } }),
    },
  } as unknown as Parameters<typeof workspaceRoutes>[0],
  {
    access: {
      membership: (_account: string, ws: string) =>
        Promise.resolve(ws === workspace ? { status: 'active', actor } : null),
    },
    bus: {},
    queries: (
      ws: string,
      who: UserActor,
      requests: { name: string; input: unknown }[],
    ) => access.executeQueries(tenancy, ws, who, requests),
  } as unknown as Parameters<typeof workspaceRoutes>[1],
);
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const run = (
  input: unknown = {},
  name = query.name,
  who = actor,
  ws = workspace,
) => access.executeQueries(tenancy, ws, who, [{ name, input }]);
const dataSchema = z.object({
  results: z.array(
    z.object({
      ok: z.literal(true),
      data: z.object({
        items: z.array(
          z.object({
            id: z.string(),
            title: z.string().nullable().optional(),
            stage: z.string().optional(),
            amount: z.number().optional(),
            matches: z.array(z.string()).optional(),
          }),
        ),
        nextCursor: z.string().nullable(),
        total: z.object({ value: z.number(), capped: z.boolean() }).optional(),
        counts: z
          .array(
            z.object({
              value: z.string().nullable(),
              count: z.number(),
              capped: z.boolean(),
            }),
          )
          .optional(),
      }),
    }),
  ),
});
async function read(input: unknown = {}, ws = workspace) {
  return required(
    dataSchema.parse(await run(input, query.name, actor, ws)).results[0],
  ).data;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const url = container.getConnectionUri();
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(url) }),
  });
  // Isolated read fixture: real restricted application roles and forced tenant RLS.
  await sql`create role kitbase_app login password 'kitbase_app_test' noinherit`.execute(
    admin,
  );
  await sql`create role kitbase_sys login password 'kitbase_sys_test' noinherit`.execute(
    admin,
  );
  await sql`create schema sample; create schema platform;
    create table sample.record(workspace_id uuid not null, id uuid not null, title text, stage text, amount int, created_at timestamptz default '2026-01-01T00:00:00Z', primary key(workspace_id,id));
    create index on sample.record(workspace_id,title collate "vi-x-icu",id); create index on sample.record(workspace_id,amount,id); create index on sample.record(workspace_id,stage,id);
    create table platform.module_install(workspace_id uuid, module_id text, version text, status text);
    create table platform.module_version(id text, version text, manifest jsonb);
    insert into platform.module_version values ('sample','1.0.0','{"dependsOn":{}}');
    grant usage on schema sample,platform to kitbase_app;
    grant select on all tables in schema sample,platform to kitbase_app;
    alter table sample.record enable row level security; alter table sample.record force row level security;
    create policy tenant on sample.record using (workspace_id=current_setting('app.workspace_id')::uuid);
    alter table platform.module_install enable row level security;
    create policy tenant on platform.module_install using (workspace_id=current_setting('app.workspace_id')::uuid)`.execute(
    admin,
  );
  await sql
    .raw(
      await readFile(
        new URL(
          '../../packages/platform/tenancy/migrations/sql/0021_collection_search.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    .execute(admin);
  const documentMigration =
    'alter table sample.record add column search_text text generated always as (platform.vn_search(array[title,email], array[phone])) stored;';
  validateModuleMigration(module, documentMigration);
  await sql`alter table sample.record add column phone text, add column email text`.execute(
    admin,
  );
  await sql`alter table sample.record add column due_date date default '2026-11-20', add column member_id uuid;
    create schema identity;
    create table identity.member(id uuid, workspace_id uuid, account_id uuid, status text);
    grant usage on schema identity to kitbase_app;
    grant select on identity.member to kitbase_app;
    alter table identity.member enable row level security;
    alter table identity.member force row level security;
    create policy tenant on identity.member using(workspace_id=current_setting('app.workspace_id')::uuid)`.execute(
    admin,
  );
  await sql`insert into identity.member values (${actor.accountId}, ${workspace}, ${actor.accountId}, 'active')`.execute(
    admin,
  );
  await sql.raw(documentMigration).execute(admin);
  await sql`
    create index record_search on sample.record using gin(search_text public.gin_trgm_ops)`.execute(
    admin,
  );
  for (const ws of workspaces) {
    await sql`insert into platform.module_install values (${ws},'sample','1.0.0','active')`.execute(
      admin,
    );
    await sql`insert into sample.record(workspace_id,id,title,stage,amount) select ${ws}::uuid, gen_random_uuid(), case when i%7=0 then null else lpad((i%11)::text,3,'0') end, case when i%2=0 then 'todo' else 'done' end, i from generate_series(1,60) i`.execute(
      admin,
    );
    await sql`update sample.record set member_id=${actor.accountId} where workspace_id=${ws} and amount%2=0`.execute(
      admin,
    );
  }
  const roleUrl = (role: string) => {
    const next = new URL(url);
    next.username = role;
    next.password = `${role}_test`;
    return next.toString();
  };
  tenancy = await createTenancy({
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
    logger: { info: () => undefined },
  });
});
it('C05-S07 resolves Vietnam midnight and actor me, expires contextual cursors without selecting condition columns', async () => {
  const readAt = (date: string, input: unknown, who = actor) =>
    tenancy.withWorkspace(
      workspace,
      who,
      async (db) =>
        collectionLookup(
          db,
          workspace,
          who,
          [module],
          () => new Date(date),
        )(
          required(contextual.collection),
          collectionInputSchema(
            required(contextual.collection),
            module.tables.record.columns,
          ).parse(input),
        ),
      { readOnly: true },
    );
  const before = await readAt('2026-11-20T16:30:00Z', {
    include: { matches: true },
    select: ['id'],
  });
  expect(
    before.items.every((row) => JSON.stringify(row.matches) === '[]'),
  ).toBe(true);
  const after = await readAt('2026-11-20T17:10:00Z', {
    namedFilter: 'overdue',
    include: { matches: true, total: true },
    select: ['id'],
    limit: 2,
  });
  expect(after.total?.value).toBe(30);
  expect(
    after.items.every((row) => JSON.stringify(row.matches) === '["overdue"]'),
  ).toBe(true);
  expect(Object.keys(required(after.items[0])).sort()).toEqual([
    'id',
    'matches',
  ]);
  await expect(
    readAt('2026-11-21T17:10:00Z', {
      namedFilter: 'overdue',
      cursor: after.nextCursor,
    }),
  ).rejects.toThrow('query.cursor_expired');
  const mine = await readAt('2026-11-20T17:10:00Z', {
    namedFilter: 'mine',
    include: { total: true },
  });
  expect(mine.total?.value).toBe(30);
  await expect(
    tenancy.withWorkspace(
      workspace,
      { kind: 'system', name: 'test' },
      async (db) =>
        collectionLookup(db, workspace, { kind: 'system', name: 'test' }, [
          module,
        ])(
          required(contextual.collection),
          collectionInputSchema(
            required(contextual.collection),
            module.tables.record.columns,
          ).parse({ namedFilter: 'mine' }),
        ),
      { readOnly: true },
    ),
  ).rejects.toThrow('query.invalid_input');
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

it('pages all 60 rows, keeps nulls last in both directions and never exposes column values in cursors', async () => {
  for (const dir of ['asc', 'desc']) {
    for (const limit of [25, 3]) {
      const items: { id: string; title?: string | null | undefined }[] = [];
      let cursor: string | null = null;
      do {
        const page = await read({
          sort: { field: 'title', dir },
          ...(limit === 3 ? { limit } : {}),
          ...(cursor ? { cursor } : {}),
        });
        if (!cursor) expect(page.items).toHaveLength(limit);
        items.push(...page.items);
        cursor = page.nextCursor;
        if (cursor)
          expect(
            Object.keys(
              JSON.parse(Buffer.from(cursor, 'base64url').toString()) as object,
            ).sort(),
          ).toEqual(['after', 'h', 'v']);
      } while (cursor);
      expect(items).toHaveLength(60);
      expect(new Set(items.map((r) => r.id)).size).toBe(60);
      const firstNull = items.findIndex((r) => r.title === null);
      expect(items.slice(firstNull).every((r) => r.title === null)).toBe(true);
      const expected = [...items.slice(0, firstNull)].sort(
        (a, b) =>
          (required(a.title).localeCompare(required(b.title)) ||
            a.id.localeCompare(b.id)) * (dir === 'asc' ? 1 : -1),
      );
      expect(items.slice(0, firstNull)).toEqual(expected);
    }
  }
});
it('serves the same batch protocol over HTTP including limits, nonmember 404 and whole-batch timeout', async () => {
  const post = (ws: string, queries: unknown[]) =>
    routes.request(`/api/w/${ws}/queries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries }),
    });
  const response = await post(workspace, [
    { name: query.name, input: {} },
    { name: forbidden.name, input: {} },
  ]);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    results: [
      {
        ok: true,
      },
      { ok: false, code: 'workspace.forbidden' },
    ],
  });
  expect(
    (await post(crypto.randomUUID(), [{ name: query.name, input: {} }])).status,
  ).toBe(404);
  expect(
    (
      await post(
        workspace,
        Array.from({ length: 21 }, () => ({ name: query.name, input: {} })),
      )
    ).status,
  ).toBe(400);
  const timeout = await post(workspace, [
    { name: query.name, input: {} },
    { name: slow.name, input: {} },
  ]);
  expect(timeout.status).toBe(503);
  expect(await timeout.json()).toEqual({ code: 'query.timeout' });
});
it('AND filters, select, enum order and requested exact counts work', async () => {
  expect(
    (
      await read({
        filter: { created_at: { gte: '2026-01-01T00:00:00Z' } },
        include: { total: true },
      })
    ).total,
  ).toEqual({ value: 60, capped: false });
  const data = await read({
    filter: { stage: { eq: 'todo' }, amount: { gt: 20, lte: 40 } },
    include: { total: true, countsBy: 'stage' },
    select: ['amount'],
  });
  expect(data.items).toHaveLength(10);
  expect(data.total).toEqual({ value: 10, capped: false });
  expect(data.counts).toEqual([{ value: 'todo', count: 10, capped: false }]);
  expect(Object.keys(required(data.items[0])).sort()).toEqual(['amount', 'id']);
  expect(
    (await read({ sort: { field: 'stage', dir: 'asc' } })).items.every(
      (r) => r.stage === 'todo',
    ),
  ).toBe(true);
});
it('C05-S07 marks within page SQL, ANDs same-field filters, keeps totals and tenant isolation', async () => {
  const data = await read({
    select: ['amount'],
    limit: 100,
    include: { matches: true, total: true },
  });
  expect(data.items).toHaveLength(60);
  expect(data.total?.value).toBe(60);
  expect(data.items.filter((r) => r.matches?.includes('pending'))).toHaveLength(
    9,
  );
  expect(data.items.every((r) => !Object.hasOwn(r, 'stage'))).toBe(true);
  const empty = await read({
    namedFilter: 'pending',
    filter: { stage: { eq: 'done' } },
  });
  expect(empty.items).toEqual([]);
  const first = await read({
    namedFilter: 'pending',
    q: '00',
    limit: 2,
    include: { matches: true },
  });
  expect(first.items.every((r) => r.matches?.includes('pending'))).toBe(true);
  expect(first.nextCursor).toBeTruthy();
  const next = await read({
    namedFilter: 'pending',
    q: '00',
    limit: 2,
    cursor: first.nextCursor,
    include: { matches: true },
  });
  expect(next.items.every((r) => r.matches?.includes('pending'))).toBe(true);
  const changed = await run({ q: '00', cursor: first.nextCursor });
  expect(changed).toMatchObject({
    results: [{ ok: false, code: 'query.cursor_expired' }],
  });
  const other = await read(
    { namedFilter: 'pending', limit: 100 },
    required(workspaces[1]),
  );
  expect(other.items.some((r) => data.items.some((a) => a.id === r.id))).toBe(
    false,
  );
});
it('expires changed-filter, changed-ids/sort, malformed and deleted-anchor cursors', async () => {
  const { nextCursor } = await read({
    filter: { stage: { eq: 'todo' } },
    limit: 2,
  });
  for (const input of [
    { filter: { stage: { eq: 'done' } }, cursor: nextCursor },
    { ids: [crypto.randomUUID()], cursor: nextCursor },
    { sort: { field: 'amount', dir: 'desc' }, cursor: nextCursor },
    { cursor: 'malformed' },
  ])
    expect(await run(input)).toEqual({
      results: [{ ok: false, code: 'query.cursor_expired' }],
    });
  const anchor = z
    .object({ after: z.string() })
    .parse(
      JSON.parse(Buffer.from(required(nextCursor), 'base64url').toString()),
    ).after;
  await sql`delete from sample.record where workspace_id=${workspace} and id=${anchor}`.execute(
    admin,
  );
  expect(
    await run({ filter: { stage: { eq: 'todo' } }, cursor: nextCursor }),
  ).toEqual({ results: [{ ok: false, code: 'query.cursor_expired' }] });
});
it('isolates IDs across tenants and preserves bounded legacy lookup', async () => {
  const foreign = required(
    (await read({}, required(workspaces[1]))).items[0],
  ).id;
  expect((await read({ ids: [foreign] })).items).toEqual([]);
  expect(await run({ ids: [foreign] }, legacy.name)).toEqual({
    results: [{ ok: true, data: { items: [], nextCursor: null } }],
  });
  expect(await run({}, legacy.name)).toMatchObject({
    results: [{ ok: false, code: 'query.invalid_input' }],
  });
});
it('C05-S08 returns the same empty detail result for missing, deleted and foreign IDs', async () => {
  const deleted = crypto.randomUUID();
  await sql`insert into sample.record(workspace_id,id,title,stage,amount) values (${workspace},${deleted},'Detail fixture','todo',0)`.execute(
    admin,
  );
  expect((await read({ ids: [deleted] })).items).toHaveLength(1);
  await sql`delete from sample.record where workspace_id=${workspace} and id=${deleted}`.execute(
    admin,
  );
  const foreign = required(
    (await read({}, required(workspaces[1]))).items[0],
  ).id;
  const results = await Promise.all(
    [deleted, foreign, crypto.randomUUID()].map((id) => read({ ids: [id] })),
  );
  for (const result of results)
    expect(result).toEqual({ items: [], nextCursor: null });
});
it('returns per-query authorization/not-found/input errors and uniform unavailable gates', async () => {
  expect(
    await access.executeQueries(tenancy, workspace, actor, [
      { name: query.name, input: {} },
      { name: forbidden.name, input: {} },
      { name: 'sample.missing', input: {} },
    ]),
  ).toMatchObject({
    results: [
      { ok: true },
      { ok: false, code: 'workspace.forbidden' },
      { ok: false, code: 'query.not_found' },
    ],
  });
  for (const state of ['disabled', 'absent']) {
    if (state === 'disabled')
      await sql`update platform.module_install set status='disabled' where workspace_id=${workspaces[2]}`.execute(
        admin,
      );
    else
      await sql`delete from platform.module_install where workspace_id=${workspaces[2]}`.execute(
        admin,
      );
    expect(await run({}, query.name, actor, required(workspaces[2]))).toEqual({
      results: [{ ok: false, code: 'query.unavailable' }],
    });
  }
  for (const input of [
    { limit: 0 },
    { limit: 101 },
    { ids: Array(101).fill(crypto.randomUUID()) },
    { filter: { stage: { in: Array(51).fill('todo') } } },
    { filter: { stage: { eq: 'PRIVATE_VALUE' } } },
  ]) {
    const result = await run(input);
    expect(result).toMatchObject({
      results: [{ ok: false, code: 'query.invalid_input' }],
    });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_VALUE');
  }
  await expect(
    access.executeQueries(
      tenancy,
      workspace,
      actor,
      Array.from({ length: 21 }, () => ({ name: query.name, input: {} })),
    ),
  ).rejects.toThrow('query.invalid_input');
});
it('aborts the whole batch on the 3-second transaction timeout and logs only metadata', async () => {
  await run({ filter: { stage: { eq: 'PRIVATE_VALUE' } } });
  await run({}, 'PRIVATE_QUERY_NAME');
  await expect(
    access.executeQueries(tenancy, workspace, actor, [
      { name: query.name, input: {} },
      { name: slow.name, input: {} },
    ]),
  ).rejects.toMatchObject({ code: '57014' });
  expect(logger.info).toHaveBeenCalled();
  for (const [record] of logger.info.mock.calls as [{ query: string }][])
    expect(Object.keys(record).sort()).toEqual([
      'actor',
      'code',
      'duration',
      'query',
      'rows',
      'workspace_id',
    ]);
  expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(
    /PRIVATE_VALUE|PRIVATE_QUERY_NAME/,
  );
});
it('searches accents, unordered terms and normalized phones without leaking keys', async () => {
  for (const raw of ['0912 345 678', '+84 (912) 345-678', '84912345678']) {
    const result = await sql<{
      key: string;
    }>`select platform.vn_phone(${raw}) as key`.execute(admin);
    expect(result.rows[0]?.key).toBe('0912345678');
  }
  for (const expression of [
    'platform.vn_search(array[title,email], array[phone])',
    'platform.vn_search(array[title,email,phone], null)',
  ]) {
    const source = `alter table sample.record add column search_text text generated always as (${expression}) stored;`;
    validateModuleMigration(module, source);
  }
  for (const expression of [
    'platform.vn_search(array[title], evil.run())',
    'evil.vn_search(array[title], null)',
    'platform.vn_search(array[other.title], null)',
  ])
    expect(() => {
      validateModuleMigration(
        module,
        `alter table sample.record add column search_text text generated always as (${expression}) stored;`,
      );
    }).toThrow();
  const id = crypto.randomUUID();
  await sql`insert into sample.record(workspace_id,id,title,phone,email,stage,amount) values
    (${workspace},${id},'Nguyễn Thị Lân','0912345678','lan%_mail@example.test','todo',91),
    (${workspace},gen_random_uuid(),'Đặng Văn Ểnh','+1 (415) 555-2671',null,'done',92),
    (${workspace},gen_random_uuid(),'Nguyễn Thị Lân',null,null,'todo',93)`.execute(
    admin,
  );
  for (const q of [
    'lan',
    'LÂN',
    'thi lan',
    'nguyen lan',
    'lan nguyen',
    'Nguyễn Lân'.normalize('NFD'),
    '5678',
    '0912 345 678',
    '0912.345.678',
    '+84912345678',
    '84912345678',
    'lan%_mail',
  ]) {
    const page = await read({ q });
    expect(
      page.items.map((row) => row.id),
      q,
    ).toContain(id);
    expect(JSON.stringify(page)).not.toMatch(
      /search_text|0912345678|lan%_mail/,
    );
  }
  for (const q of ['nguyen hoa', '56', '567', '0912 ext 345678', '0912FLOWERS'])
    expect((await read({ q })).items).toEqual([]);
  expect((await read({ q: 'dang van enh' })).items).toHaveLength(1);
  expect((await read({ q: '+1 415 555 2671' })).items).toHaveLength(1);
  expect((await read({ q: '4155552671' })).items).toEqual([]);
  expect((await read({ q: '014155552671' })).items).toEqual([]);
  expect((await read({ q: '()' })).items).toEqual([]);
  expect((await read({ q: '%_' })).items.map((row) => row.id)).toEqual([id]);
  const response = await routes.request(`/api/w/${workspace}/queries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      queries: [{ name: query.name, input: { q: 'nguyen lan' } }],
    }),
  });
  expect(response.status).toBe(200);
  expect(
    dataSchema
      .parse(await response.json())
      .results[0]?.data.items.map((row) => row.id),
  ).toContain(id);
  await sql`update sample.record set title='Đổi tên', phone=null where id=${id}`.execute(
    admin,
  );
  expect((await read({ q: '5678' })).items).toEqual([]);
  await sql`update sample.record set title='Nguyễn Thị Lân', phone='0912345678' where id=${id}`.execute(
    admin,
  );
  expect(
    (await read({ q: 'lan', filter: { stage: { eq: 'done' } } })).items,
  ).toEqual([]);
  const first = await read({
    q: 'lan',
    limit: 1,
    sort: { field: 'amount', dir: 'desc' },
  });
  const second = await read({
    q: 'lan',
    limit: 1,
    sort: { field: 'amount', dir: 'desc' },
    cursor: first.nextCursor,
  });
  expect(first.items[0]?.amount).toBe(93);
  expect(second.items[0]?.amount).toBe(91);
  expect((await read({ q: 'lan' }, required(workspaces[1]))).items).toEqual([]);
  // ADR-009 §5 (#241): one-letter words need a longer word next to them.
  for (const q of ['x', '1', 'x'.repeat(101), 'a b'])
    expect(await run({ q })).toMatchObject({
      results: [{ ok: false, code: 'query.invalid_input' }],
    });
  expect(await run({ q: 'nguyen a' })).toMatchObject({
    results: [{ ok: true }],
  });
  for (const [record] of logger.info.mock.calls as [
    Record<string, unknown>,
  ][]) {
    expect(Object.keys(record).sort()).toEqual([
      'actor',
      'code',
      'duration',
      'query',
      'rows',
      'workspace_id',
    ]);
    const strings = Object.entries(record)
      .filter(
        ([key, value]) => key !== 'workspace_id' && typeof value === 'string',
      )
      .map(([, value]) => value);
    expect(JSON.stringify(strings)).not.toMatch(/nguyen|0912|5678|lan%/i);
  }
  await sql`delete from sample.record where workspace_id=${workspace} and amount>=91`.execute(
    admin,
  );
});

it('caps total and benchmarks filtered/sorted reads with 50k rows × 5 workspaces', async () => {
  await sql`truncate sample.record`.execute(admin);
  for (const ws of workspaces)
    await sql`insert into sample.record(workspace_id,id,title,stage,amount) select ${ws}::uuid, gen_random_uuid(), 'bench' || lpad(i::text,6,'0'), case when i%2=0 then 'todo' else 'done' end, i from generate_series(1,50000) i`.execute(
      admin,
    );
  await sql`analyze sample.record`.execute(admin);
  const counts = await read({ include: { total: true, countsBy: 'stage' } });
  expect(counts.total).toEqual({
    value: 10000,
    capped: true,
  });
  expect(counts.counts).toEqual([
    { value: 'done', count: 10000, capped: true },
    { value: 'todo', count: 10000, capped: true },
  ]);
  const indexes = (
    await sql<{
      indexdef: string;
    }>`select indexdef from pg_indexes where schemaname='sample' and tablename='record'`.execute(
      admin,
    )
  ).rows.map((row) => row.indexdef);
  // C05-S16: the text sort index carries the Vietnamese ICU collation.
  for (const field of ['title COLLATE "vi-x-icu"', 'stage', 'amount'])
    expect(
      indexes.some((index) => index.includes(`(workspace_id, ${field}, id)`)),
    ).toBe(true);
  const times: number[] = [];
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    const page = await read({
      filter: { stage: { eq: 'todo' }, amount: { gte: 100 } },
      sort: { field: 'amount', dir: 'asc' },
      limit: 25,
    });
    expect(page.items).toHaveLength(25);
    if (i >= 5) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const p95 = required(times[Math.ceil(times.length * 0.95) - 1]);
  console.info(
    `collection benchmark: rows/workspace=50000 workspaces=5 samples=${String(times.length)} p95=${p95.toFixed(2)}ms`,
  );
  expect(p95).toBeLessThan(300);
  const searchTimes: number[] = [];
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    expect(
      (
        await read({
          q: i % 2 ? 'bench 123' : '999',
          sort: { field: 'amount', dir: 'desc' },
        })
      ).items.length,
    ).toBeGreaterThan(0);
    if (i >= 5) searchTimes.push(performance.now() - start);
  }
  searchTimes.sort((a, b) => a - b);
  const searchP95 = required(
    searchTimes[Math.ceil(searchTimes.length * 0.95) - 1],
  );
  console.info(
    `search benchmark: rows/workspace=50000 workspaces=5 samples=${String(searchTimes.length)} p95=${searchP95.toFixed(2)}ms`,
  );
  expect(searchP95).toBeLessThan(300);
});
