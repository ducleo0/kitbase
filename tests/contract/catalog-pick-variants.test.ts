// K01-S06: catalog.pick_variants, tested on real Postgres with the production
// composition (registry, migrations, commands, queries).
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
import { catalogPermissions } from '../../packages/modules/catalog/src/contract.js';
import {
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

// Staff may look at products, never edit them or see cost.
const shopKit = defineKit({
  id: 'catalog_shop',
  version: '1.0.0',
  modules: { catalog: '^1.0.0' },
  roles: { staff: [catalogPermissions.view] },
});
const registry = createModuleRegistry(
  [...platformModules, ...productModules],
  [shopKit],
);
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
const staffId = crypto.randomUUID();
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;

const SHIRT = {
  name: 'Áo thun basic',
  price: 150_000,
  cost: 80_000,
  sku: 'AT-01',
  barcode: '8934567890123',
};

type PickItem = {
  id: string;
  displayName: string;
  sku: string | null;
  price: number;
  trackStock: boolean;
};
type PickPage = { items: PickItem[]; nextCursor: string | null };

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
    deployment: {
      registry,
      build: 'catalog-pick-variants-test',
      actor: 'test',
    },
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
const batch = (
  workspaceId: string,
  who: UserActor,
  commands: CommandBatch['commands'],
): CommandBatch => ({
  workspaceId,
  actor: who,
  source: { kind: 'admin' },
  commands,
  idempotencyKey: crypto.randomUUID(),
});
async function run(
  workspaceId: string,
  name: string,
  input: unknown,
  who?: UserActor,
): Promise<ApplyResult> {
  return bus.applyDirect(
    batch(workspaceId, who ?? (await actor(workspaceId)), [{ name, input }]),
  );
}
async function applied(result: Promise<ApplyResult>) {
  const done = await result;
  if (done.status !== 'applied')
    throw new Error(`not applied: ${JSON.stringify(done)}`);
  return { runId: done.runId, output: done.outputs[0] };
}
async function workspace() {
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
        { name: 'identity.create_workspace', input: { name: 'Tiệm Lan' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'platform.install_kit', {
      kitId: shopKit.id,
      version: '1.0.0',
    }),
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
async function createProduct(id: string, input: unknown = SHIRT) {
  const { output } = await applied(run(id, 'catalog.create_product', input));
  return output as { productId: string; variantId: string };
}
async function setOptions(
  workspaceId: string,
  productId: string,
  options: { name: string; values: string[] }[],
) {
  const { output } = await applied(
    run(workspaceId, 'catalog.set_product_options', { productId, options }),
  );
  return output as { variantIds: string[] };
}
async function read(
  id: string,
  name: string,
  input: unknown = {},
  who?: UserActor,
) {
  const { results } = await access.executeQueries(
    tenancy,
    id,
    who ?? (await actor(id)),
    [{ name, input }],
  );
  return results[0];
}
async function picked(
  id: string,
  input: unknown = {},
  who?: UserActor,
): Promise<PickPage> {
  const result = await read(id, 'catalog.pick_variants', input, who);
  if (!result?.ok) throw new Error(`pick failed: ${JSON.stringify(result)}`);
  return result.data as PickPage;
}
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`missing ${what}`);
  return value;
}
const names = (page: PickPage) =>
  page.items.map((item) => item.displayName).sort();

describe('K01-S06 catalog.pick_variants', () => {
  it('lists selling variants with sale price and flags, never cost', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, SHIRT);
    const plain = await createProduct(id, {
      name: 'Khăn len',
      price: 50_000,
      cost: 20_000,
    });
    const options = await setOptions(id, plain.productId, [
      { name: 'Màu', values: ['Đen', 'Trắng'] },
    ]);
    const page = await picked(id, { limit: 50 });
    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(3);
    const byName = new Map(page.items.map((item) => [item.displayName, item]));
    expect(byName.get('Áo thun basic')).toEqual({
      id: shirt.variantId,
      displayName: 'Áo thun basic',
      sku: 'AT-01',
      price: 150_000,
      trackStock: true,
    });
    expect(byName.get('Khăn len (Đen)')).toEqual({
      id: must(options.variantIds[0], 'den variant'),
      displayName: 'Khăn len (Đen)',
      sku: null,
      price: 50_000,
      trackStock: true,
    });
    expect(byName.get('Khăn len (Trắng)')).toEqual({
      id: must(options.variantIds[1], 'trang variant'),
      displayName: 'Khăn len (Trắng)',
      sku: null,
      price: 50_000,
      trackStock: true,
    });
    for (const item of page.items) {
      expect(Object.keys(item).sort()).toEqual(
        ['id', 'displayName', 'sku', 'price', 'trackStock'].sort(),
      );
      expect(typeof item.price).toBe('number');
      expect(item).not.toHaveProperty('cost');
    }
    expect(JSON.stringify(page)).not.toMatch(/cost|80000|20000/);
  });

  it('hides stopped variants and every variant of a stopped product', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, SHIRT);
    const plain = await createProduct(id, { name: 'Khăn len', price: 50_000 });
    const options = await setOptions(id, plain.productId, [
      { name: 'Màu', values: ['Đen', 'Trắng'] },
    ]);
    expect(options.variantIds).toHaveLength(2);
    const den = must(options.variantIds[0], 'den variant');
    expect(names(await picked(id))).toEqual(
      ['Áo thun basic', 'Khăn len (Đen)', 'Khăn len (Trắng)'].sort(),
    );
    // One stopped variant leaves its sibling on sale.
    expect(
      await run(id, 'catalog.update_variant', {
        variantId: den,
        status: 'stopped',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(names(await picked(id))).toEqual(
      ['Áo thun basic', 'Khăn len (Trắng)'].sort(),
    );
    // A stopped product hides all its variants.
    expect(
      await run(id, 'catalog.update_product', {
        productId: shirt.productId,
        status: 'stopped',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(names(await picked(id))).toEqual(['Khăn len (Trắng)']);
    expect(
      await run(id, 'catalog.update_product', {
        productId: plain.productId,
        status: 'stopped',
      }),
    ).toMatchObject({ status: 'applied' });
    const empty = await picked(id);
    expect(empty).toEqual({ items: [], nextCursor: null });
    // A stopped variant stays hidden even if the product sells again.
    expect(
      await run(id, 'catalog.update_variant', {
        variantId: den,
        status: 'selling',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(id, 'catalog.update_product', {
        productId: plain.productId,
        status: 'selling',
      }),
    ).toMatchObject({ status: 'applied' });
    expect(names(await picked(id))).toEqual(
      ['Khăn len (Đen)', 'Khăn len (Trắng)'].sort(),
    );
    expect(names(await picked(id, { q: 'den' }))).toEqual(['Khăn len (Đen)']);
  });

  it('searches without diacritics on name, SKU and barcode', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, {
      name: 'Áo thun basic',
      price: 120_000,
    });
    const options = await setOptions(id, shirt.productId, [
      { name: 'Màu', values: ['Đen', 'Trắng'] },
      { name: 'Size', values: ['M', 'L'] },
    ]);
    expect(options.variantIds).toHaveLength(4);
    const jeans = await createProduct(id, {
      name: 'Quần jean',
      price: 200_000,
      sku: 'QJ-02',
      barcode: '8930001112223',
    });
    expect(names(await picked(id, { q: 'den m' }))).toEqual([
      'Áo thun basic (Đen / M)',
    ]);
    expect(names(await picked(id, { q: 'ao thun' }))).toEqual(
      [
        'Áo thun basic (Đen / M)',
        'Áo thun basic (Đen / L)',
        'Áo thun basic (Trắng / M)',
        'Áo thun basic (Trắng / L)',
      ].sort(),
    );
    expect(names(await picked(id, { q: '  QUAN  ' }))).toEqual(['Quần jean']);
    expect(names(await picked(id, { q: 'qj-02' }))).toEqual(['Quần jean']);
    expect(names(await picked(id, { q: '8930001112223' }))).toEqual([
      'Quần jean',
    ]);
    // Every word must match; wildcard characters stay literal.
    expect((await picked(id, { q: 'den zzz' })).items).toEqual([]);
    expect((await picked(id, { q: 'qj_02' })).items).toEqual([]);
    expect((await picked(id, { q: 'qj%02' })).items).toEqual([]);
    // A query with no word of two characters or more is ignored.
    expect((await picked(id, { q: 'm' })).items).toHaveLength(5);
    expect((await picked(id, { q: '   ' })).items).toHaveLength(5);
    expect(jeans.variantId).toBeTruthy();
  });

  it('paginates with a keyset cursor without duplicates or gaps', async () => {
    const id = await workspace();
    for (const name of ['Bút bi', 'Cặp sách', 'Đèn học', 'Ghế nhựa', 'Hộp bút'])
      await createProduct(id, { name, price: 10_000 });
    const shirt = await createProduct(id, {
      name: 'Áo thun basic',
      price: 120_000,
    });
    await setOptions(id, shirt.productId, [
      { name: 'Màu', values: ['Đen', 'Trắng'] },
      { name: 'Size', values: ['M', 'L'] },
    ]);
    const all = await picked(id, { limit: 50 });
    expect(all.items).toHaveLength(9);
    const collected: PickItem[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await picked(
        id,
        cursor === null ? { limit: 2 } : { limit: 2, cursor },
      );
      pages += 1;
      expect(page.items.length).toBeLessThanOrEqual(2);
      collected.push(...page.items);
      cursor = page.nextCursor;
      if (cursor !== null) expect(page.items).toHaveLength(2);
    } while (cursor !== null && pages < 10);
    expect(cursor).toBeNull();
    expect(pages).toBe(5);
    expect(collected.map((item) => item.id)).toEqual(
      all.items.map((item) => item.id),
    );
    expect(new Set(collected.map((item) => item.id)).size).toBe(9);
    // A null cursor is the first page again.
    expect((await picked(id, { limit: 2, cursor: null })).items).toEqual(
      all.items.slice(0, 2),
    );
    const broken = [
      'not-a-cursor',
      Buffer.from('{"a":1}').toString('base64url'),
      Buffer.from(JSON.stringify(['only-name'])).toString('base64url'),
      Buffer.from(JSON.stringify(['Áo thun basic', 'not-a-uuid'])).toString(
        'base64url',
      ),
    ];
    for (const invalid of broken)
      expect(
        await read(id, 'catalog.pick_variants', { cursor: invalid }),
        invalid,
      ).toMatchObject({ ok: false, code: 'query.invalid_input' });
    for (const input of [
      { limit: 0 },
      { limit: 51 },
      { limit: 1.5 },
      { q: 'x'.repeat(101) },
      { cursor: 'x'.repeat(501) },
      { unknown: true },
    ])
      expect(
        await read(id, 'catalog.pick_variants', input),
        JSON.stringify(input),
      ).toMatchObject({ ok: false, code: 'query.invalid_input' });
  });

  it('keeps workspace isolation', async () => {
    const a = await workspace();
    const b = await workspace();
    const own = await createProduct(a, { name: 'Áo A', price: 10_000 });
    const foreign = await createProduct(b, { name: 'Áo B', price: 20_000 });
    const fromA = await picked(a);
    expect(fromA.items.map((item) => item.id)).toEqual([own.variantId]);
    const fromB = await picked(b);
    expect(fromB.items.map((item) => item.id)).toEqual([foreign.variantId]);
  });

  it('is refused without catalog.view_products and allowed for viewing staff', async () => {
    const id = await workspace();
    const product = await createProduct(id, SHIRT);
    const nobody: UserActor = {
      kind: 'user',
      accountId: staffId,
      role: 'staff',
      permissions: new Set(),
    };
    expect(await read(id, 'catalog.pick_variants', {}, nobody)).toMatchObject({
      ok: false,
      code: 'workspace.forbidden',
    });
    const hoa = await staff(id);
    expect((await picked(id, {}, hoa)).items.map((i) => i.id)).toEqual([
      product.variantId,
    ]);
  });
});
