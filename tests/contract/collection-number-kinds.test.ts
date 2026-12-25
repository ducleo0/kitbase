// K01-P1 AC5, AC6 on real Postgres: int, money (bigint đồng) and bool filters
// and sorts through the collection runner, a derived (generated) column used
// like any column, sort indexes enforced by the module contract, and
// workspace A never reading B under forced RLS.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import type { UserActor } from '../../packages/sdk/src/command.js';

const [workspaceA, workspaceB] = [crypto.randomUUID(), crypto.randomUUID()];
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(['stock_sample.view']),
};
const items = defineCollectionQuery({
  name: 'stock_sample.items',
  entity: 'stock_sample.item',
  permission: 'stock_sample.view',
  fields: ['name', 'price', 'stock', 'tracked', 'available'],
  filters: ['price', 'stock', 'tracked', 'available'],
  sorts: ['name', 'price', 'stock', 'available'],
  defaultSort: { field: 'name', dir: 'asc' },
  namedFilters: {
    out: {
      labelKey: 'inventory.out',
      filter: { available: { lte: 0 }, tracked: { eq: true } },
      markRows: true,
    },
  },
});
const module = defineModule({
  id: 'stock_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.retail.products',
  dependsOn: {},
  permissions: [{ key: 'stock_sample.view', labelKey: 'admin.list' }],
  commands: [],
  queries: [items],
  events: [],
  migrations: './migrations',
  tables: {
    item: {
      labelKey: 'admin.demo.retail.products',
      titleField: 'name',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        name: { kind: 'text' },
        price: { kind: 'money' },
        stock: { kind: 'int' },
        tracked: { kind: 'bool' },
        available: { kind: 'int', derived: true },
      },
    },
  },
});
const registry = createModuleRegistry([module]);
const access = createWorkspaceModuleAccess(() => registry, { info: vi.fn() });
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;

const page = z.object({
  results: z.array(
    z.object({
      ok: z.literal(true),
      data: z.object({
        items: z.array(
          z.object({
            id: z.string(),
            name: z.string().nullable().optional(),
            price: z.number().int().nullable().optional(),
            stock: z.number().int().nullable().optional(),
            tracked: z.boolean().nullable().optional(),
            available: z.number().int().nullable().optional(),
            matches: z.array(z.string()).optional(),
          }),
        ),
        nextCursor: z.string().nullable(),
      }),
    }),
  ),
});
const read = async (input: Record<string, unknown>, ws = workspaceA) => {
  const result = page.parse(
    await access.executeQueries(tenancy, ws, actor, [
      { name: items.name, input: { limit: 100, ...input } },
    ]),
  ).results[0];
  if (!result) throw new Error('missing result');
  return result.data;
};
const names = async (input: Record<string, unknown>, ws = workspaceA) =>
  (await read(input, ws)).items.map((item) => item.name);
// Name, price (đồng), stock (null = not counted), tracked.
const rows: [string, number, number | null, boolean][] = [
  ['A0 free', 0, 5, false],
  ['A1 small', 15_000, 0, true],
  ['A2 exact', 1_250_000, 1096, true],
  ['A3 big', 3_000_000_000, null, true],
  ['A4 mid', 1_250_001, -2, false],
];

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const url = container.getConnectionUri();
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(url) }),
  });
  await sql`create role kitbase_app login password 'kitbase_app_test' noinherit`.execute(
    admin,
  );
  await sql`create role kitbase_sys login password 'kitbase_sys_test' noinherit`.execute(
    admin,
  );
  // Money is bigint đồng (rule 7): 3 billion does not fit int4. `available`
  // is a stored generated column, the same-row case of ADR-026 §7.
  await sql`create schema stock_sample; create schema platform;
    create table stock_sample.item(workspace_id uuid not null, id uuid not null default gen_random_uuid(),
      name text not null, price bigint not null, stock integer, tracked boolean not null default false,
      available integer generated always as (coalesce(stock, 0)) stored,
      primary key(workspace_id, id));
    create table platform.module_install(workspace_id uuid, module_id text, version text, status text);
    create table platform.module_version(id text, version text, manifest jsonb);
    insert into platform.module_version values ('stock_sample','1.0.0','{"dependsOn":{}}');
    grant usage on schema stock_sample, platform to kitbase_app;
    grant select on all tables in schema stock_sample, platform to kitbase_app;
    alter table stock_sample.item enable row level security;
    alter table stock_sample.item force row level security;
    create policy tenant on stock_sample.item using (workspace_id=current_setting('app.workspace_id')::uuid);
    alter table platform.module_install enable row level security;
    create policy tenant on platform.module_install using (workspace_id=current_setting('app.workspace_id')::uuid)`.execute(
    admin,
  );
  for (const [ws, prefix] of [
    [workspaceA, 'A'],
    [workspaceB, 'B'],
  ] as const) {
    await sql`insert into platform.module_install values (${ws},'stock_sample','1.0.0','active')`.execute(
      admin,
    );
    for (const [name, price, stock, tracked] of rows)
      await sql`insert into stock_sample.item(workspace_id,name,price,stock,tracked)
        values (${ws}, ${name.replace('A', prefix)}, ${price}, ${stock}, ${tracked})`.execute(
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
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

describe('K01-P1 AC5 · filters on int, money and bool', () => {
  it('returns integers and booleans as JSON values, bigint money included', async () => {
    const { items: found } = await read({
      filter: { price: { eq: 3_000_000_000 } },
    });
    expect(found).toEqual([
      expect.objectContaining({
        name: 'A3 big',
        price: 3_000_000_000,
        stock: null,
        tracked: true,
        available: 0,
      }),
    ]);
  });

  it('applies eq, gt, gte, lt, lte and isNull on money and int', async () => {
    expect(await names({ filter: { price: { eq: 1_250_000 } } })).toEqual([
      'A2 exact',
    ]);
    expect(await names({ filter: { price: { gt: 1_250_000 } } })).toEqual([
      'A3 big',
      'A4 mid',
    ]);
    expect(await names({ filter: { price: { gte: 1_250_000 } } })).toEqual([
      'A2 exact',
      'A3 big',
      'A4 mid',
    ]);
    expect(await names({ filter: { price: { lt: 15_000 } } })).toEqual([
      'A0 free',
    ]);
    expect(
      await names({ filter: { price: { gte: 15_000, lte: 1_250_000 } } }),
    ).toEqual(['A1 small', 'A2 exact']);
    expect(await names({ filter: { stock: { lte: 0 } } })).toEqual([
      'A1 small',
      'A4 mid',
    ]);
    expect(await names({ filter: { stock: { isNull: true } } })).toEqual([
      'A3 big',
    ]);
    expect(await names({ filter: { stock: { isNull: false } } })).toEqual([
      'A0 free',
      'A1 small',
      'A2 exact',
      'A4 mid',
    ]);
  });

  it('applies eq on bool', async () => {
    expect(await names({ filter: { tracked: { eq: true } } })).toEqual([
      'A1 small',
      'A2 exact',
      'A3 big',
    ]);
    expect(await names({ filter: { tracked: { eq: false } } })).toEqual([
      'A0 free',
      'A4 mid',
    ]);
  });

  it('rejects decimals, text and range operators on bool before SQL', async () => {
    for (const filter of [
      { price: { eq: 12.5 } },
      { price: { eq: '1250000' } },
      { tracked: { gt: true } },
    ]) {
      const result = z
        .object({ results: z.array(z.object({ ok: z.boolean() })) })
        .parse(
          await access.executeQueries(tenancy, workspaceA, actor, [
            { name: items.name, input: { filter } },
          ]),
        );
      expect(result.results[0]?.ok).toBe(false);
    }
  });
});

describe('K01-P1 AC6 · derived column filters, sorts and named filter like any column', () => {
  it('filters on the derived column and uses it in a named filter with marks', async () => {
    expect(await names({ filter: { available: { gte: 5 } } })).toEqual([
      'A0 free',
      'A2 exact',
    ]);
    expect(await names({ namedFilter: 'out' })).toEqual(['A1 small', 'A3 big']);
    const marked = await read({ include: { matches: true } });
    expect(
      marked.items.filter((item) => item.matches?.includes('out')).length,
    ).toBe(2);
  });
});

describe('K01-P1 AC5 · sorts with cursor on int and money', () => {
  it.each(['asc', 'desc'] as const)(
    'sorts money %s across pages',
    async (dir) => {
      const seen: (number | null | undefined)[] = [];
      let cursor: string | null = null;
      do {
        const data: Awaited<ReturnType<typeof read>> = await read({
          sort: { field: 'price', dir },
          limit: 2,
          ...(cursor ? { cursor } : {}),
        });
        seen.push(...data.items.map((item) => item.price));
        cursor = data.nextCursor;
      } while (cursor);
      const expected = rows.map((row) => row[1]).sort((a, b) => a - b);
      expect(seen).toEqual(dir === 'asc' ? expected : expected.reverse());
    },
  );

  it('sorts int with empty values last both ways', async () => {
    expect(
      (await read({ sort: { field: 'stock', dir: 'asc' } })).items.map(
        (item) => item.stock,
      ),
    ).toEqual([-2, 0, 5, 1096, null]);
    expect(
      (await read({ sort: { field: 'stock', dir: 'desc' } })).items.map(
        (item) => item.stock,
      ),
    ).toEqual([1096, 5, 0, -2, null]);
    expect(
      (await read({ sort: { field: 'available', dir: 'desc' } })).items.map(
        (item) => item.available,
      ),
    ).toEqual([1096, 5, 0, 0, -2]);
  });

  it('requires a (workspace_id, column) btree index for every sorted int/money column', async () => {
    // The contract also inspects command/audit triggers; their functions
    // only need to exist for the catalog lookup in this reduced fixture.
    await sql`create or replace function platform.require_command() returns trigger
        language plpgsql as $$ begin return null; end $$;
      create or replace function platform.capture_change() returns trigger
        language plpgsql as $$ begin return null; end $$`.execute(admin);
    const missing = async () =>
      (await inspectModuleContract(admin, module)).filter((error) =>
        error.includes('requires btree index'),
      );
    expect(await missing()).toEqual(
      // Text sorts need the vi-x-icu collation since C05-S16 (ADR-024 §3).
      (
        [
          ['name', 'name COLLATE "vi-x-icu"'],
          ['price', 'price'],
          ['stock', 'stock'],
          ['available', 'available'],
        ] as const
      ).map(
        ([field, column]) =>
          `stock_sample.item.${field}: requires btree index (workspace_id, ${column})`,
      ),
    );
    await sql`create index on stock_sample.item(workspace_id, name collate "vi-x-icu", id);
      create index on stock_sample.item(workspace_id, price, id);
      create index on stock_sample.item(workspace_id, stock, id);
      create index on stock_sample.item(workspace_id, available, id)`.execute(
      admin,
    );
    expect(await missing()).toEqual([]);
  });
});

describe('K01-P1 · workspace isolation (RLS A↔B)', () => {
  it('reads only its own rows under the same filters, sort and ids', async () => {
    expect(
      await names({ filter: { tracked: { eq: true } } }, workspaceB),
    ).toEqual(['B1 small', 'B2 exact', 'B3 big']);
    const own = await read({ filter: { price: { eq: 1_250_000 } } });
    const id = own.items[0]?.id ?? '';
    expect(await names({ ids: [id] }, workspaceB)).toEqual([]);
    expect(await names({ ids: [id] }, workspaceA)).toEqual(['A2 exact']);
    const all = await read(
      { sort: { field: 'price', dir: 'desc' } },
      workspaceB,
    );
    expect(all.items.every((item) => item.name?.startsWith('B'))).toBe(true);
    expect(all.items).toHaveLength(rows.length);
  });
});
