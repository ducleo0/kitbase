// K01-S01: products and product groups through the command layer on real
// Postgres, with the production composition (registry, migrations, commands).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { readFile } from 'node:fs/promises';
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
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import { assertModuleTypes } from '../../packages/platform/tenancy/module-types.js';
import {
  resolvePermissions,
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { vi } from '../../packages/platform/i18n/vi.js';
import { catalogManifest } from '../../packages/modules/catalog/src/manifest.js';
import { catalogPermissions } from '../../packages/modules/catalog/src/contract.js';
import {
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import {
  workspaceSchemaOutput,
  type WorkspaceSchema,
} from '../../packages/sdk/src/workspace-schema.js';

// Staff may look at products, never edit them or see cost (brief K01 roles).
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
    deployment: { registry, build: 'catalog-test', actor: 'test' },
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
  const { runId, output } = await applied(
    run(id, 'catalog.create_product', input),
  );
  return { runId, output: output as { productId: string; variantId: string } };
}
async function createCategory(id: string, name: string) {
  const { runId, output } = await applied(
    run(id, 'catalog.create_category', { name }),
  );
  return { runId, output: output as { categoryId: string } };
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
async function items(
  id: string,
  input: unknown,
  name = 'catalog.search_products_with_cost',
  who?: UserActor,
) {
  const result = await read(id, name, input, who);
  if (!result?.ok) throw new Error(`query failed: ${JSON.stringify(result)}`);
  return (result.data as { items: Record<string, unknown>[] }).items;
}
interface Row {
  id: string;
  name: string;
  category_id: string | null;
  status: string;
  sku: string | null;
  sku_key?: string | null;
  barcode: string | null;
  price: string;
  cost: string | null;
  track_stock: boolean;
  allow_backorder: boolean;
  revision: number;
}
async function rows(table: 'product' | 'variant', workspaceId: string) {
  return (
    await sql<
      Row & { product_id?: string }
    >`select * from ${sql.table(`catalog.${table}`)} where workspace_id=${workspaceId} order by created_at, id`.execute(
      admin,
    )
  ).rows;
}
/** Every write the command layer can leave behind for a workspace. */
async function footprint(workspaceId: string) {
  const count = async (table: string) =>
    Number(
      (
        await sql<{
          n: string;
        }>`select count(*) as n from ${sql.table(table)} where workspace_id=${workspaceId}`.execute(
          admin,
        )
      ).rows[0]?.n,
    );
  return {
    products: await rows('product', workspaceId),
    variants: await rows('variant', workspaceId),
    categories: await count('catalog.category'),
    snapshots: await count('catalog.product_snapshot'),
    outbox: await count('platform.outbox_event'),
    audit: await count('platform.audit_change'),
  };
}
async function events(workspaceId: string, runId: string) {
  return (
    await sql<{
      type: string;
      payload: unknown;
    }>`select type, payload from platform.outbox_event where workspace_id=${workspaceId} and command_run_id=${runId} order by type`.execute(
      admin,
    )
  ).rows;
}
async function schema(id: string, who: UserActor): Promise<WorkspaceSchema> {
  const result = await read(id, 'platform.get_workspace_schema', {}, who);
  if (!result?.ok) throw new Error('schema failed');
  return workspaceSchemaOutput.parse(result.data);
}
async function undo(id: string, runId: string) {
  const draft = await bus.undo(id, await actor(id), runId);
  if (!('id' in draft)) return draft;
  return bus.applyChangeSet(id, await actor(id), draft.id);
}

describe('manifest', () => {
  it('matches the database, declares three keys and agent drafts/reads', async () => {
    expect(registry.get('catalog', catalogManifest.version)?.id).toBe(
      'catalog',
    );
    expect(await inspectModuleContract(admin, catalogManifest)).toEqual([]);
    await assertModuleTypes(
      admin,
      'catalog',
      await readFile(
        new URL(
          '../../packages/modules/catalog/src/database.ts',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    expect(catalogManifest.permissions.map((p) => p.key)).toEqual([
      'catalog.view_products',
      'catalog.view_cost',
      'catalog.edit_products',
    ]);
    for (const command of catalogManifest.commands)
      expect(command.agent).toBe(
        command.visibility === 'public' ? 'propose' : 'forbidden',
      );
    expect(registry.tools('catalog')).toEqual([
      { use: 'catalog.create_product', risk: 'write' },
      { use: 'catalog.update_product', risk: 'write' },
      { use: 'catalog.create_category', risk: 'write' },
      { use: 'catalog.update_category', risk: 'write' },
      { use: 'catalog.search_products', risk: 'read' },
      { use: 'catalog.search_products_with_cost', risk: 'read' },
      { use: 'catalog.search_categories', risk: 'read' },
    ]);
    // Every label the manifest names is approved copy.
    const copy = vi as Readonly<Partial<Record<string, string>>>;
    const manifest: ModuleManifest = catalogManifest;
    const keys = [
      manifest.labelKey,
      ...manifest.permissions.map((p) => p.labelKey),
      ...Object.values(manifest.tables).flatMap((table) => [
        table.labelKey,
        ...Object.values(table.columns).flatMap((column) =>
          column.labelKey ? [column.labelKey] : [],
        ),
      ]),
    ];
    expect(keys.filter((key) => copy[key] === undefined)).toEqual([]);
  });
});

describe('K01-S01 products', () => {
  it('creates a selling product with one hidden tracked variant, a journal and events (AC1)', async () => {
    const id = await workspace();
    const { categoryId } = (await createCategory(id, 'Áo')).output;
    const { runId, output } = await createProduct(id, { ...SHIRT, categoryId });
    const [product] = await rows('product', id);
    const variants = await rows('variant', id);
    expect(product).toMatchObject({
      id: output.productId,
      name: 'Áo thun basic',
      category_id: categoryId,
      status: 'selling',
      price: '150000',
      cost: '80000',
    });
    expect(variants).toHaveLength(1);
    expect(variants[0]).toMatchObject({
      id: output.variantId,
      product_id: output.productId,
      sku: 'AT-01',
      barcode: '8934567890123',
      price: '150000',
      cost: '80000',
      track_stock: true,
      allow_backorder: false,
    });
    expect(await events(id, runId)).toEqual([
      {
        type: 'catalog.product_created',
        payload: { productId: output.productId },
      },
      {
        type: 'catalog.variant_created',
        payload: { productId: output.productId, variantId: output.variantId },
      },
    ]);
    // Journal: the run and its row changes, without prices or names.
    const journal = (
      await sql<{
        table_name: string;
        after: unknown;
      }>`select table_name, after from platform.audit_change where workspace_id=${id} and command_run_id=${runId} order by table_name`.execute(
        admin,
      )
    ).rows;
    expect(journal.map((row) => row.table_name)).toEqual([
      'catalog.product',
      'catalog.variant',
    ]);
    expect(JSON.stringify(journal)).not.toMatch(/150000|80000|Áo thun/);
  });

  it('rejects a group name taken in the workspace regardless of case and diacritics (AC2)', async () => {
    const a = await workspace();
    const b = await workspace();
    const ao = (await createCategory(a, 'Áo')).output.categoryId;
    const quan = (await createCategory(a, 'Quần')).output.categoryId;
    const before = await footprint(a);
    for (const name of ['Ao', 'ÁO', ' áo ', 'Áo'.normalize('NFD')])
      expect(await run(a, 'catalog.create_category', { name })).toEqual({
        status: 'rejected',
        code: 'catalog.category_taken',
        details: {
          field: 'name',
          reference: { entity: 'catalog.category', id: ao },
        },
      });
    expect(
      await run(a, 'catalog.update_category', { categoryId: quan, name: 'ao' }),
    ).toMatchObject({
      status: 'rejected',
      code: 'catalog.category_taken',
      details: { reference: { id: ao } },
    });
    expect(await footprint(a)).toEqual(before);
    // Renaming to itself in another case is fine; B has its own names.
    expect(
      await run(a, 'catalog.update_category', { categoryId: ao, name: 'ÁO' }),
    ).toMatchObject({ status: 'applied' });
    expect(
      await run(b, 'catalog.create_category', { name: 'Áo' }),
    ).toMatchObject({ status: 'applied' });
    expect(await run(a, 'catalog.create_category', { name: '' })).toMatchObject(
      {
        status: 'rejected',
        code: 'command.invalid_input',
        details: { fieldCodes: { name: 'catalog.category_required' } },
      },
    );
  });

  it('keeps SKU and barcode unique per workspace while blanks repeat (AC3)', async () => {
    const a = await workspace();
    const b = await workspace();
    const first = (await createProduct(a)).output;
    const before = await footprint(a);
    for (const [field, code] of [
      ['sku', 'catalog.sku_taken'],
      ['barcode', 'catalog.barcode_taken'],
    ] as const)
      expect(
        await run(a, 'catalog.create_product', {
          name: 'Áo khác',
          price: 1,
          [field]: SHIRT[field],
        }),
      ).toEqual({
        status: 'rejected',
        code,
        details: {
          field,
          reference: { entity: 'catalog.product', id: first.productId },
        },
      });
    expect(await footprint(a)).toEqual(before);
    const blank1 = (await createProduct(a, { name: 'Gói quà', price: 0 }))
      .output;
    const blank2 = (
      await createProduct(a, { name: 'Túi giấy', price: 0, sku: ' ' })
    ).output;
    expect(
      await run(a, 'catalog.update_product', {
        productId: blank2.productId,
        sku: 'AT-01',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'catalog.sku_taken',
      details: { field: 'sku' },
    });
    expect(
      await run(a, 'catalog.update_product', {
        productId: blank1.productId,
        barcode: SHIRT.barcode,
      }),
    ).toMatchObject({ status: 'rejected', code: 'catalog.barcode_taken' });
    // Keeping its own code is not a clash; other workspaces are separate.
    expect(
      await run(a, 'catalog.update_product', {
        productId: first.productId,
        sku: 'AT-01',
        price: 160_000,
      }),
    ).toMatchObject({ status: 'applied' });
    await createProduct(b);
  });

  it('treats SKUs differing only by case as the same SKU, keeping the typed case (#240)', async () => {
    const id = await workspace();
    const lower = (
      await createProduct(id, { name: 'Áo thun basic', price: 1, sku: 'at-01' })
    ).output;
    const before = await footprint(id);
    const taken = {
      status: 'rejected',
      code: 'catalog.sku_taken',
      details: {
        field: 'sku',
        reference: { entity: 'catalog.product', id: lower.productId },
      },
    };
    expect(
      await run(id, 'catalog.create_product', {
        name: 'Áo khác',
        price: 1,
        sku: 'AT-01',
      }),
    ).toEqual(taken);
    expect(await footprint(id)).toEqual(before);
    const other = (
      await createProduct(id, { name: 'Quần jean', price: 1, sku: 'QJ-02' })
    ).output;
    const withOther = await footprint(id);
    expect(
      await run(id, 'catalog.update_product', {
        productId: other.productId,
        sku: 'At-01',
      }),
    ).toEqual(taken);
    expect(await footprint(id)).toEqual(withOther);
    // Searching in another case finds the one product, written as typed.
    expect(
      (await items(id, { q: 'AT-01' })).map((row) => [row.id, row.sku]),
    ).toEqual([[lower.productId, 'at-01']]);
    // Re-casing its own SKU is not a clash and stores the new spelling.
    await applied(
      run(id, 'catalog.update_product', {
        productId: lower.productId,
        sku: 'AT-01',
      }),
    );
    expect((await rows('variant', id)).map((row) => row.sku).sort()).toEqual([
      'AT-01',
      'QJ-02',
    ]);
    // The database refuses a second spelling even past the command check
    // (triggers off so the write guard does not answer first).
    await expect(
      admin.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await sql`update catalog.variant set sku = 'at-01', sku_key = 'at-01' where workspace_id = ${id} and product_id = ${other.productId}`.execute(
          tx,
        );
      }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'variant_workspace_id_sku_key_key',
    });
    expect(
      (await rows('variant', id)).map((row) => [row.sku, row.sku_key]).sort(),
    ).toEqual([
      ['AT-01', 'at-01'],
      ['QJ-02', 'qj-02'],
    ]);
  });

  it('lets only one of two concurrent spellings of a SKU be created (#240)', async () => {
    const id = await workspace();
    const results = await Promise.all(
      ['VH-09', 'vh-09'].map((sku) =>
        run(id, 'catalog.create_product', {
          name: `Váy ${sku}`,
          price: 1,
          sku,
        }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([
      'applied',
      'rejected',
    ]);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ code: 'catalog.sku_taken', details: { field: 'sku' } });
    expect(await rows('variant', id)).toHaveLength(1);
    expect(await rows('product', id)).toHaveLength(1);
  });

  it('rejects invalid names and prices by field without writing anything (AC4)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    const before = await footprint(id);
    const cases: [unknown, string, string | undefined][] = [
      [{ name: '', price: 1 }, 'name', 'catalog.name_required'],
      [{ name: 'a'.repeat(201), price: 1 }, 'name', 'catalog.name_too_long'],
      [{ name: 'Áo' }, 'price', 'catalog.price_required'],
      [{ name: 'Áo', price: -1 }, 'price', 'catalog.price_negative'],
      [{ name: 'Áo', price: 1, cost: -5 }, 'cost', 'catalog.cost_negative'],
      [{ name: 'Áo', price: 1.5 }, 'price', undefined],
      [{ name: 'Áo', price: 1, cost: 0.5 }, 'cost', undefined],
    ];
    for (const [input, field, code] of cases) {
      const result = await run(id, 'catalog.create_product', input);
      expect(result).toMatchObject({
        status: 'rejected',
        code: 'command.invalid_input',
      });
      if (result.status !== 'rejected') continue;
      expect(result.details?.paths).toContain(field);
      expect(result.details?.fieldCodes?.[field]).toBe(code);
    }
    expect(
      await run(id, 'catalog.update_product', { productId, price: null }),
    ).toMatchObject({
      status: 'rejected',
      details: { fieldCodes: { price: 'catalog.price_required' } },
    });
    expect(await footprint(id)).toEqual(before);
  });

  it('finds products by folded name, SKU or barcode and filters by group and status (AC5, AC6)', async () => {
    const id = await workspace();
    const ao = (await createCategory(id, 'Áo')).output.categoryId;
    const quan = (await createCategory(id, 'Quần')).output.categoryId;
    const shirt = (await createProduct(id, { ...SHIRT, categoryId: ao }))
      .output;
    const jeans = (
      await createProduct(id, {
        name: 'Quần jean ống suông',
        price: 320_000,
        sku: 'QJ-02',
        categoryId: quan,
      })
    ).output;
    for (const q of ['ao thun', 'ÁO THUN', 'AT-01', 'at-01', '8934567890123'])
      expect((await items(id, { q })).map((row) => row.id)).toEqual([
        shirt.productId,
      ]);
    expect(
      (await items(id, { filter: { category_id: { eq: quan } } })).map(
        (row) => row.id,
      ),
    ).toEqual([jeans.productId]);
    await applied(
      run(id, 'catalog.update_product', {
        productId: shirt.productId,
        status: 'stopped',
      }),
    );
    expect(
      (await items(id, { filter: { status: { eq: 'stopped' } } })).map(
        (row) => row.id,
      ),
    ).toEqual([shirt.productId]);
    expect(
      (await items(id, { filter: { status: { eq: 'selling' } } })).map(
        (row) => row.id,
      ),
    ).toEqual([jeans.productId]);
    // A stopped product stays readable (AC6).
    expect(await items(id, { ids: [shirt.productId] })).toEqual([
      expect.objectContaining({
        id: shirt.productId,
        status: 'stopped',
        price: 150_000,
        cost: 80_000,
        sku: 'AT-01',
      }),
    ]);
    expect(
      (await items(id, { sort: { field: 'price', dir: 'desc' } })).map(
        (row) => row.id,
      ),
    ).toEqual([jeans.productId, shirt.productId]);
  });

  it('shows staff prices without cost and refuses their price edits (AC7)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    const hoa = await staff(id);
    expect(hoa.permissions.has(catalogPermissions.view)).toBe(true);
    expect(hoa.permissions.has(catalogPermissions.viewCost)).toBe(false);
    const listed = await items(id, {}, 'catalog.search_products', hoa);
    expect(listed).toEqual([
      expect.objectContaining({ id: productId, price: 150_000 }),
    ]);
    expect(listed[0]).not.toHaveProperty('cost');
    const byId = await items(
      id,
      { ids: [productId] },
      'catalog.search_products',
      hoa,
    );
    expect(byId).toHaveLength(1);
    expect(byId[0]).not.toHaveProperty('cost');
    expect(
      await read(id, 'catalog.search_products_with_cost', {}, hoa),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
    // The admin metadata staff receive has no cost column anywhere.
    const staffSchema = await schema(id, hoa);
    const staffViews =
      staffSchema.modules.find((m) => m.id === 'catalog')?.views ?? [];
    expect(staffViews.map((v) => `${v.entity}:${v.kind}`)).toEqual([
      'catalog.product:list',
      'catalog.product:detail',
      'catalog.category:list',
      'catalog.category:detail',
    ]);
    expect(JSON.stringify(staffViews)).not.toContain('"cost"');
    expect(JSON.stringify(staffViews)).not.toContain('with_cost');
    // The owner gets the cost views first, then the forms.
    const ownerViews =
      (await schema(id, await actor(id))).modules.find(
        (m) => m.id === 'catalog',
      )?.views ?? [];
    expect(ownerViews[0]).toMatchObject({
      entity: 'catalog.product',
      kind: 'list',
      query: 'catalog.search_products_with_cost',
    });
    expect(ownerViews[0]?.columns?.map((column) => column.field)).toContain(
      'cost',
    );
    const status = ownerViews[0]?.columns?.find((c) => c.field === 'status');
    expect(status?.enumLabels).toEqual({
      selling: 'catalog.status.selling',
      stopped: 'catalog.status.stopped',
    });
    const before = await footprint(id);
    for (const input of [
      { productId, price: 1 },
      { productId, cost: 1 },
      { productId, name: 'Đổi tên' },
    ])
      expect(await run(id, 'catalog.update_product', input, hoa)).toMatchObject(
        { status: 'rejected', code: 'workspace.forbidden' },
      );
    expect(await run(id, 'catalog.create_product', SHIRT, hoa)).toMatchObject({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
    expect(await footprint(id)).toEqual(before);
  });

  it('undoes a price change until edited again, and a creation until referenced (AC8)', async () => {
    const id = await workspace();
    const { productId, variantId } = (await createProduct(id)).output;
    const priced = await applied(
      run(id, 'catalog.update_product', {
        productId,
        price: 120_000,
        cost: 70_000,
      }),
    );
    expect(await events(id, priced.runId)).toEqual([
      { type: 'catalog.product_updated', payload: { productId } },
      { type: 'catalog.variant_updated', payload: { productId, variantId } },
    ]);
    expect(await undo(id, priced.runId)).toMatchObject({ status: 'applied' });
    expect((await rows('product', id))[0]).toMatchObject({
      price: '150000',
      cost: '80000',
    });
    expect((await rows('variant', id))[0]).toMatchObject({
      price: '150000',
      cost: '80000',
    });
    // Edited after the change: undo is a conflict and nothing moves.
    const second = await applied(
      run(id, 'catalog.update_product', { productId, price: 130_000 }),
    );
    await applied(
      run(id, 'catalog.update_product', { productId, price: 140_000 }),
    );
    const before = await footprint(id);
    expect(await bus.undo(id, await actor(id), second.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
    });
    expect(await footprint(id)).toEqual(before);

    // Creation: undone, then brought back with the same IDs.
    const fresh = await createProduct(id, {
      name: 'Váy hoa',
      price: 250_000,
      sku: 'VH-01',
    });
    const removed = await undo(id, fresh.runId);
    if (removed.status !== 'applied') throw new Error('undo failed');
    expect((await rows('product', id)).map((row) => row.id)).not.toContain(
      fresh.output.productId,
    );
    expect((await rows('variant', id)).map((row) => row.id)).not.toContain(
      fresh.output.variantId,
    );
    expect(await undo(id, removed.runId)).toMatchObject({ status: 'applied' });
    expect(
      (await rows('variant', id)).find(
        (row) => row.id === fresh.output.variantId,
      ),
    ).toMatchObject({ sku: 'VH-01', price: '250000' });

    // A later module's row pointing at the variant blocks undoing creation.
    const kept = await createProduct(id, { name: 'Khăn lụa', price: 90_000 });
    await sql`create schema if not exists qa_ref;
      create table if not exists qa_ref.line (workspace_id uuid not null, id uuid not null, variant_id uuid not null,
        primary key (workspace_id, id),
        foreign key (workspace_id, variant_id) references catalog.variant (workspace_id, id));
      grant usage on schema qa_ref to kitbase_app; grant select on qa_ref.line to kitbase_app`.execute(
      admin,
    );
    await sql`insert into qa_ref.line values (${id}, ${crypto.randomUUID()}, ${kept.output.variantId})`.execute(
      admin,
    );
    expect(await bus.undo(id, await actor(id), kept.runId)).toMatchObject({
      status: 'rejected',
      code: 'catalog.product_in_use',
      details: { referencedBy: ['qa_ref.line'] },
    });
    await sql`delete from qa_ref.line where workspace_id=${id}`.execute(admin);
  });

  it('undoes group creation and rename, refusing while products use the group', async () => {
    const id = await workspace();
    const created = await createCategory(id, 'Phụ kiện');
    const renamed = await applied(
      run(id, 'catalog.update_category', {
        categoryId: created.output.categoryId,
        name: 'Phụ kiện tóc',
      }),
    );
    expect(await undo(id, renamed.runId)).toMatchObject({ status: 'applied' });
    expect(await items(id, {}, 'catalog.search_categories')).toEqual([
      expect.objectContaining({ name: 'Phụ kiện' }),
    ]);
    await createProduct(id, {
      name: 'Kẹp tóc',
      price: 20_000,
      categoryId: created.output.categoryId,
    });
    expect(await bus.undo(id, await actor(id), created.runId)).toMatchObject({
      status: 'rejected',
    });
    const empty = await createCategory(id, 'Giày');
    expect(await undo(id, empty.runId)).toMatchObject({ status: 'applied' });
    expect(
      (await items(id, {}, 'catalog.search_categories')).map((c) => c.name),
    ).toEqual(['Phụ kiện']);
  });

  it('isolates workspaces: B neither reads nor writes A products (RLS)', async () => {
    const a = await workspace();
    const b = await workspace();
    const { productId } = (await createProduct(a)).output;
    const ao = (await createCategory(a, 'Áo')).output.categoryId;
    const before = await footprint(a);
    expect(await items(b, { ids: [productId] })).toEqual([]);
    expect(await items(b, { q: 'ao thun' })).toEqual([]);
    expect(
      await run(b, 'catalog.update_product', { productId, price: 1 }),
    ).toMatchObject({ status: 'rejected', code: 'catalog.product_not_found' });
    expect(
      await run(b, 'catalog.create_product', {
        name: 'Áo',
        price: 1,
        categoryId: ao,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'catalog.category_not_found',
      details: { field: 'categoryId' },
    });
    const visible = await tenancy.withWorkspace(b, await actor(b), async (tx) =>
      Promise.all(
        ['product', 'variant', 'category', 'product_snapshot'].map(
          async (table) =>
            (
              await sql<{
                n: string;
              }>`select count(*) as n from ${sql.table(`catalog.${table}`)}`.execute(
                tx,
              )
            ).rows[0]?.n,
        ),
      ),
    );
    expect(visible).toEqual(['0', '0', '0', '0']);
    expect(await footprint(a)).toEqual(before);
    // Undo-only operations cannot be called directly.
    expect(
      await run(a, 'catalog.revert_product_creation', { productId }),
    ).toMatchObject({ status: 'rejected', code: 'command.not_available' });
  });
});
