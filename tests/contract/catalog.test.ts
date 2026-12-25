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
    variantSnapshots: await count('catalog.variant_snapshot'),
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
      // K01-S02: options and variant edits are drafts for the owner.
      { use: 'catalog.set_product_options', risk: 'write' },
      { use: 'catalog.update_variant', risk: 'write' },
      { use: 'catalog.remove_variant', risk: 'write' },
      { use: 'catalog.search_products', risk: 'read' },
      { use: 'catalog.search_products_with_cost', risk: 'read' },
      { use: 'catalog.search_categories', risk: 'read' },
      { use: 'catalog.search_variants', risk: 'read' },
      { use: 'catalog.search_variants_with_cost', risk: 'read' },
      // ADR-026 §6.7: the Thuộc tính form data and preview are agent reads.
      { use: 'catalog.get_product_options', risk: 'read' },
      { use: 'catalog.quote_product_options', risk: 'read' },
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
      'catalog.variant:list',
      'catalog.variant:detail',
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

interface VariantDbRow {
  id: string;
  product_id: string;
  name: string | null;
  option1: string | null;
  option2: string | null;
  position: number;
  status: string;
  sku: string | null;
  barcode: string | null;
  price: string;
  cost: string | null;
  track_stock: boolean;
  allow_backorder: boolean;
  revision: number;
}
const COLOR_SIZE = [
  { name: 'Màu', values: ['Trắng', 'Đen'] },
  { name: 'Size', values: ['M', 'L'] },
];
async function variantsOf(workspaceId: string, productId: string) {
  return (
    await sql<VariantDbRow>`select * from catalog.variant where workspace_id=${workspaceId} and product_id=${productId} order by position, id`.execute(
      admin,
    )
  ).rows;
}
async function productOf(workspaceId: string, productId: string) {
  return (
    await sql<
      Row & {
        option1_name: string | null;
        option2_name: string | null;
        variant_count: number;
      }
    >`select * from catalog.product where workspace_id=${workspaceId} and id=${productId}`.execute(
      admin,
    )
  ).rows[0];
}
async function setOptions(
  workspaceId: string,
  productId: string,
  options: unknown = COLOR_SIZE,
) {
  const { runId, output } = await applied(
    run(workspaceId, 'catalog.set_product_options', { productId, options }),
  );
  return {
    runId,
    output: output as {
      productId: string;
      snapshotId: string;
      variantIds: string[];
    },
  };
}
/** A later module's line pointing at a variant (orders, stock from S04 on). */
async function referenceVariant(workspaceId: string, variantId: string) {
  await sql`create schema if not exists qa_ref;
    create table if not exists qa_ref.line (workspace_id uuid not null, id uuid not null, variant_id uuid not null,
      primary key (workspace_id, id),
      foreign key (workspace_id, variant_id) references catalog.variant (workspace_id, id));
    grant usage on schema qa_ref to kitbase_app; grant select on qa_ref.line to kitbase_app`.execute(
    admin,
  );
  await sql`insert into qa_ref.line values (${workspaceId}, ${crypto.randomUUID()}, ${variantId})`.execute(
    admin,
  );
}
async function clearReferences(workspaceId: string) {
  await sql`delete from qa_ref.line where workspace_id=${workspaceId}`.execute(
    admin,
  );
}

describe('K01-S02 variants', () => {
  it('turns the hidden variant into the first of four, each with its price and cost (AC1)', async () => {
    const id = await workspace();
    const { productId, variantId } = (await createProduct(id)).output;
    const { runId, output } = await setOptions(id, productId);
    const variants = await variantsOf(id, productId);
    expect(variants.map((v) => v.name)).toEqual([
      'Áo thun basic (Trắng / M)',
      'Áo thun basic (Trắng / L)',
      'Áo thun basic (Đen / M)',
      'Áo thun basic (Đen / L)',
    ]);
    expect(output.variantIds).toEqual(variants.map((v) => v.id));
    // The hidden variant keeps its ID and codes so old orders and stock stay right.
    expect(variants[0]).toMatchObject({
      id: variantId,
      option1: 'Trắng',
      option2: 'M',
      sku: 'AT-01',
      barcode: SHIRT.barcode,
    });
    for (const variant of variants)
      expect(variant).toMatchObject({
        price: '150000',
        cost: '80000',
        status: 'selling',
        track_stock: true,
        allow_backorder: false,
      });
    expect(variants.slice(1).map((v) => [v.sku, v.barcode])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(await productOf(id, productId)).toMatchObject({
      option1_name: 'Màu',
      option2_name: 'Size',
      variant_count: 4,
      sku: 'AT-01',
      price: '150000',
    });
    expect((await events(id, runId)).map((event) => event.type)).toEqual([
      'catalog.product_updated',
      'catalog.variant_created',
      'catalog.variant_created',
      'catalog.variant_created',
      'catalog.variant_updated',
    ]);
    // Journal without prices, cost or option values.
    const journal = (
      await sql<{
        after: unknown;
        before: unknown;
      }>`select after, before from platform.audit_change where workspace_id=${id} and command_run_id=${runId}`.execute(
        admin,
      )
    ).rows;
    expect(JSON.stringify(journal)).not.toMatch(/150000|80000|Trắng|Đen/);
    // Variants read with cost only through the cost query.
    const withCost = await items(
      id,
      { filter: { product_id: { eq: productId } } },
      'catalog.search_variants_with_cost',
    );
    expect(withCost).toHaveLength(4);
    expect(withCost[0]).toMatchObject({ cost: 80_000, price: 150_000 });
    const hoa = await staff(id);
    const staffRows = await items(
      id,
      { filter: { product_id: { eq: productId } } },
      'catalog.search_variants',
      hoa,
    );
    expect(staffRows).toHaveLength(4);
    for (const row of staffRows) expect(row).not.toHaveProperty('cost');
    expect(
      await read(id, 'catalog.search_variants_with_cost', {}, hoa),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
    // The product page lists its variants (C05 related block).
    for (const who of [await actor(id), hoa]) {
      const detail = (await schema(id, who)).modules
        .find((m) => m.id === 'catalog')
        ?.views.find(
          (v) => v.entity === 'catalog.product' && v.kind === 'detail',
        );
      expect(detail?.related).toEqual([
        expect.objectContaining({
          entity: 'catalog.variant',
          field: 'product_id',
          titleField: 'name',
        }),
      ]);
    }
  });

  it('changes only the edited variant and keeps codes unique (AC2)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    const other = (
      await createProduct(id, {
        name: 'Quần jean',
        price: 320_000,
        barcode: '8930000000001',
      })
    ).output;
    await setOptions(id, productId);
    const before = await variantsOf(id, productId);
    const target = before[2];
    if (!target) throw new Error('missing variant');
    const edited = await applied(
      run(id, 'catalog.update_variant', {
        variantId: target.id,
        price: 170_000,
        cost: 90_000,
        sku: 'AT-01-DEN-M',
        barcode: '8930000000002',
        allowBackorder: true,
        status: 'stopped',
      }),
    );
    const after = await variantsOf(id, productId);
    expect(after[2]).toMatchObject({
      price: '170000',
      cost: '90000',
      sku: 'AT-01-DEN-M',
      barcode: '8930000000002',
      allow_backorder: true,
      status: 'stopped',
    });
    expect(after.filter((_, index) => index !== 2)).toEqual(
      before.filter((_, index) => index !== 2),
    );
    // The product row copies its first variant, which did not change.
    expect(await productOf(id, productId)).toMatchObject({ price: '150000' });
    expect(await events(id, edited.runId)).toEqual([
      {
        type: 'catalog.variant_updated',
        payload: { productId, variantId: target.id },
      },
    ]);
    // SKU (without case) and barcode stay unique in the workspace.
    const free = after[3];
    if (!free) throw new Error('missing variant');
    const snapshot = await footprint(id);
    expect(
      await run(id, 'catalog.update_variant', {
        variantId: free.id,
        sku: 'at-01',
      }),
    ).toEqual({
      status: 'rejected',
      code: 'catalog.sku_taken',
      details: {
        field: 'sku',
        reference: { entity: 'catalog.product', id: productId },
      },
    });
    expect(
      await run(id, 'catalog.update_variant', {
        variantId: free.id,
        barcode: '8930000000001',
      }),
    ).toEqual({
      status: 'rejected',
      code: 'catalog.barcode_taken',
      details: {
        field: 'barcode',
        reference: { entity: 'catalog.product', id: other.productId },
      },
    });
    expect(
      await run(
        id,
        'catalog.update_variant',
        {
          variantId: free.id,
          price: 1,
        },
        await staff(id),
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await footprint(id)).toMatchObject({
      products: snapshot.products,
      variants: snapshot.variants,
    });
    // Editing the first variant moves the product row with it.
    await applied(
      run(id, 'catalog.update_variant', {
        variantId: after[0]?.id,
        price: 155_000,
      }),
    );
    expect(await productOf(id, productId)).toMatchObject({ price: '155000' });
    // Undo brings the edited variant back.
    expect(await undo(id, edited.runId)).toMatchObject({ status: 'applied' });
    expect((await variantsOf(id, productId))[2]).toMatchObject({
      price: '150000',
      cost: '80000',
      sku: null,
      status: 'selling',
    });
    // Renaming the product renames every variant.
    await applied(
      run(id, 'catalog.update_product', { productId, name: 'Áo phông' }),
    );
    expect((await variantsOf(id, productId)).map((v) => v.name)).toEqual([
      'Áo phông (Trắng / M)',
      'Áo phông (Trắng / L)',
      'Áo phông (Đen / M)',
      'Áo phông (Đen / L)',
    ]);
  });

  it('adds exactly the two variants of a new size and leaves the others alone (AC3)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    await setOptions(id, productId);
    const black = (await variantsOf(id, productId))[2];
    await applied(
      run(id, 'catalog.update_variant', {
        variantId: black?.id,
        price: 170_000,
      }),
    );
    const before = await variantsOf(id, productId);
    const { output } = await setOptions(id, productId, [
      { name: 'Màu', values: ['Trắng', 'Đen'] },
      { name: 'Size', values: ['M', 'L', 'XL'] },
    ]);
    const after = await variantsOf(id, productId);
    expect(after.slice(0, 4)).toEqual(before);
    expect(after.slice(4)).toEqual([
      expect.objectContaining({
        name: 'Áo thun basic (Trắng / XL)',
        price: '150000',
        cost: '80000',
        sku: null,
      }),
      // A new black size copies the black variant's price.
      expect.objectContaining({
        name: 'Áo thun basic (Đen / XL)',
        price: '170000',
      }),
    ]);
    expect(output.variantIds).toHaveLength(6);
    expect(await productOf(id, productId)).toMatchObject({ variant_count: 6 });
  });

  it('removes unused variants and refuses used ones, which can only stop selling (AC4)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    await setOptions(id, productId);
    const [whiteM, whiteL, blackM, blackL] = await variantsOf(id, productId);
    if (!whiteM || !whiteL || !blackM || !blackL)
      throw new Error('missing variants');
    // A used variant blocks taking its value out; nothing changes.
    await referenceVariant(id, blackL.id);
    const before = await footprint(id);
    const sizeM = [
      { name: 'Màu', values: ['Trắng', 'Đen'] },
      { name: 'Size', values: ['M'] },
    ];
    expect(
      await run(id, 'catalog.set_product_options', {
        productId,
        options: sizeM,
      }),
    ).toEqual({
      status: 'rejected',
      code: 'catalog.variant.in_use',
      details: { field: 'options', referencedBy: ['qa_ref.line'] },
    });
    expect(
      await run(id, 'catalog.remove_variant', { variantId: blackL.id }),
    ).toEqual({
      status: 'rejected',
      code: 'catalog.variant.in_use',
      details: { referencedBy: ['qa_ref.line'] },
    });
    expect(await footprint(id)).toEqual(before);
    // What the owner can do instead: stop selling it.
    await applied(
      run(id, 'catalog.update_variant', {
        variantId: blackL.id,
        status: 'stopped',
      }),
    );
    await clearReferences(id);
    // Unused: taking L out removes both L variants.
    const removed = await setOptions(id, productId, sizeM);
    expect((await variantsOf(id, productId)).map((v) => v.id)).toEqual([
      whiteM.id,
      blackM.id,
    ]);
    expect(
      (await events(id, removed.runId)).filter(
        (event) => event.type === 'catalog.variant_removed',
      ),
    ).toHaveLength(2);
    // One variant at a time, with undo bringing it back under its ID.
    const dropped = await applied(
      run(id, 'catalog.remove_variant', { variantId: blackM.id }),
    );
    expect((await variantsOf(id, productId)).map((v) => v.id)).toEqual([
      whiteM.id,
    ]);
    expect(await productOf(id, productId)).toMatchObject({ variant_count: 1 });
    expect(
      await run(id, 'catalog.remove_variant', { variantId: whiteM.id }),
    ).toMatchObject({ status: 'rejected', code: 'catalog.last_variant' });
    expect(await undo(id, dropped.runId)).toMatchObject({ status: 'applied' });
    expect((await variantsOf(id, productId)).map((v) => v.name)).toEqual([
      'Áo thun basic (Trắng / M)',
      'Áo thun basic (Đen / M)',
    ]);
  });

  it('rejects a third option, repeated values and more than 100 variants by field (AC5)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    const before = await footprint(id);
    const values = (n: number) =>
      Array.from({ length: n }, (_, index) => `V${String(index)}`);
    const cases: [unknown, Record<string, string>][] = [
      [
        [...COLOR_SIZE, { name: 'Chất liệu', values: ['Cotton'] }],
        { options: 'catalog.option_third' },
      ],
      [
        [
          { name: 'Màu', values: ['Trắng'] },
          { name: 'Size', values: ['M', 'm'] },
        ],
        {
          options: 'catalog.value_dup',
          'options.1.values': 'catalog.value_dup',
        },
      ],
      [
        [
          { name: 'Màu', values: values(11) },
          { name: 'Size', values: values(10) },
        ],
        { options: 'catalog.variants_max' },
      ],
      [
        [
          { name: 'Màu', values: ['Trắng'] },
          { name: 'màu', values: ['M'] },
        ],
        {
          options: 'catalog.option_dup',
          'options.1.name': 'catalog.option_dup',
        },
      ],
      [
        [{ name: 'Màu', values: [] }],
        {
          options: 'catalog.values_required',
          'options.0.values': 'catalog.values_required',
        },
      ],
      [
        [{ name: 'Màu', values: ['Trắng', ' '] }],
        {
          options: 'catalog.values_required',
          'options.0.values': 'catalog.values_required',
        },
      ],
      [
        [{ name: 'M'.repeat(201), values: ['M'] }],
        {
          options: 'catalog.option_name_too_long',
          'options.0.name': 'catalog.option_name_too_long',
        },
      ],
      [
        [{ name: 'Màu', values: ['M'.repeat(201)] }],
        {
          options: 'catalog.value_too_long',
          'options.0.values': 'catalog.value_too_long',
        },
      ],
      [
        [{ name: ' ', values: ['M'] }],
        {
          options: 'catalog.option_name',
          'options.0.name': 'catalog.option_name',
        },
      ],
    ];
    for (const [options, fieldCodes] of cases)
      expect(
        await run(id, 'catalog.set_product_options', { productId, options }),
      ).toMatchObject({
        status: 'rejected',
        code: 'command.invalid_input',
        details: { fieldCodes },
      });
    expect(await footprint(id)).toEqual(before);
    // Every code the admin turns into `catalog.error.<code>` has its sentence.
    const copy = vi as Readonly<Partial<Record<string, string>>>;
    for (const code of [
      'option_third',
      'option_name',
      'option_dup',
      'option_name_too_long',
      'values_required',
      'value_too_long',
      'value_dup',
      'variants_max',
      'last_variant',
    ]) {
      expect(copy[`catalog.error.${code}`], code).toBeDefined();
      expect(copy[`catalog.error.${code}`], code).not.toMatch(/\{/);
    }
    // The in-use rejection is itself a copy key, without placeholders.
    expect(copy['catalog.variant.in_use']).not.toMatch(/\{/);
    // Exactly 100 is fine.
    await setOptions(id, productId, [
      { name: 'Màu', values: values(10) },
      { name: 'Size', values: values(10) },
    ]);
    expect(await variantsOf(id, productId)).toHaveLength(100);
  });

  it('names variants "Product (Value 1 / Value 2)" and finds them by folded words (AC6)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    await setOptions(id, productId);
    const found = await items(id, { q: 'den thun' }, 'catalog.search_variants');
    expect(found.map((row) => row.name).sort()).toEqual([
      'Áo thun basic (Đen / L)',
      'Áo thun basic (Đen / M)',
    ]);
    for (const row of found) expect(String(row.name)).not.toContain('·');
    expect(
      (await items(id, { q: 'at-01' }, 'catalog.search_variants')).map(
        (row) => row.name,
      ),
    ).toEqual(['Áo thun basic (Trắng / M)']);

    // ADR-009 §5 (#241): a one-letter word starts a word, next to a longer one.
    const nam = (
      await createProduct(id, { name: 'Áo thun nam', price: 120_000 })
    ).output;
    await setOptions(id, nam.productId, [
      { name: 'Màu', values: ['Đen'] },
      { name: 'Size', values: ['L'] },
    ]);
    const odd = (
      await createProduct(id, {
        name: 'Khăn len 2.0 (mới) [x] a\\b',
        price: 50_000,
      })
    ).output;
    const names = async (q: string) =>
      (await items(id, { q }, 'catalog.search_variants'))
        .map((row) => row.name)
        .sort();
    // "m" inside "nam" does not count; "M" of the size does.
    expect(await names('den m')).toEqual(['Áo thun basic (Đen / M)']);
    expect(await names('Đen / M')).toEqual(['Áo thun basic (Đen / M)']);
    expect(await names('DEN M')).toEqual(['Áo thun basic (Đen / M)']);
    expect(await names('thun n')).toEqual(['Áo thun nam (Đen / L)']);
    // Regex characters are plain characters.
    for (const [q, expected] of [
      ['khan (', ['Khăn len 2.0 (mới) [x] a\\b']],
      ['khan [', ['Khăn len 2.0 (mới) [x] a\\b']],
      ['khan .', []],
      ['khan \\', []],
      ['thun .', []],
    ] as const)
      expect(await names(q), q).toEqual(expected);
    expect(odd.productId).toBeTruthy();
    // Every word of one letter, or a single letter, stays refused.
    for (const q of ['m', 'a b'])
      expect(await read(id, 'catalog.search_variants', { q }), q).toMatchObject(
        { ok: false, code: 'query.invalid_input' },
      );
  });

  it('undoes added options back to one variant until a new variant is used (AC7)', async () => {
    const id = await workspace();
    const { productId, variantId } = (await createProduct(id)).output;
    const before = await variantsOf(id, productId);
    const added = await setOptions(id, productId);
    const undone = await undo(id, added.runId);
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await variantsOf(id, productId)).toEqual([
      expect.objectContaining({
        id: variantId,
        name: 'Áo thun basic',
        option1: null,
        option2: null,
        sku: 'AT-01',
        price: before[0]?.price,
      }),
    ]);
    expect(await productOf(id, productId)).toMatchObject({
      option1_name: null,
      option2_name: null,
      variant_count: 1,
    });
    // Undoing the undo brings the same four variants back.
    expect(await undo(id, undone.runId)).toMatchObject({ status: 'applied' });
    expect((await variantsOf(id, productId)).map((v) => v.id)).toEqual(
      added.output.variantIds,
    );
    // A new variant used since: undo is refused and nothing moves.
    const again = await setOptions(id, productId, [
      { name: 'Màu', values: ['Trắng', 'Đen', 'Xanh'] },
      { name: 'Size', values: ['M', 'L'] },
    ]);
    const blue = again.output.variantIds.at(-1);
    if (!blue) throw new Error('missing variant');
    await referenceVariant(id, blue);
    const snapshot = await footprint(id);
    expect(await bus.undo(id, await actor(id), again.runId)).toMatchObject({
      status: 'rejected',
      code: 'catalog.variant.in_use',
      details: { referencedBy: ['qa_ref.line'] },
    });
    expect(await footprint(id)).toEqual(snapshot);
    await clearReferences(id);
    // A new variant edited since: undo is a conflict.
    await applied(
      run(id, 'catalog.update_variant', { variantId: blue, price: 1 }),
    );
    expect(await bus.undo(id, await actor(id), again.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
    });
  });

  it('isolates variants between workspaces (RLS)', async () => {
    const a = await workspace();
    const b = await workspace();
    const { productId, variantId } = (await createProduct(a)).output;
    await setOptions(a, productId);
    const before = await footprint(a);
    expect(
      await run(b, 'catalog.set_product_options', {
        productId,
        options: COLOR_SIZE,
      }),
    ).toMatchObject({ status: 'rejected', code: 'catalog.product_not_found' });
    for (const name of ['catalog.update_variant', 'catalog.remove_variant'])
      expect(
        await run(b, name, {
          variantId,
          ...(name === 'catalog.update_variant' ? { price: 1 } : {}),
        }),
      ).toMatchObject({
        status: 'rejected',
        code: 'catalog.variant_not_found',
      });
    expect(await items(b, {}, 'catalog.search_variants_with_cost')).toEqual([]);
    const visible = await tenancy.withWorkspace(b, await actor(b), async (tx) =>
      Promise.all(
        ['variant', 'variant_snapshot', 'product_snapshot'].map(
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
    expect(visible).toEqual(['0', '0', '0']);
    expect(await footprint(a)).toEqual(before);
    expect(
      await run(a, 'catalog.restore_variant', {
        variantId,
        snapshotId: crypto.randomUUID(),
      }),
    ).toMatchObject({ status: 'rejected', code: 'command.not_available' });
  });
});

async function quote(id: string, productId: string, options: unknown) {
  const result = await read(id, 'catalog.quote_product_options', {
    productId,
    options,
  });
  if (!result?.ok) throw new Error(`quote failed: ${JSON.stringify(result)}`);
  return result.data as {
    values: object;
    lines: unknown[];
    issues: { code: string; field: string }[];
    notices: { key: string; params?: Record<string, string | number> }[];
  };
}
async function optionsOf(id: string, productId: string, who?: UserActor) {
  return read(id, 'catalog.get_product_options', { productId }, who);
}

describe('K01-S02 Thuộc tính form (ADR-026 §6.7)', () => {
  it('reads the options the command takes and keeps option_mode with them', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    expect(await optionsOf(id, productId)).toEqual({
      ok: true,
      data: { options: [] },
    });
    const mode = async () =>
      (await items(id, { ids: [productId] }))[0]?.option_mode;
    expect(await mode()).toBe('single');
    const added = await setOptions(id, productId);
    expect(await optionsOf(id, productId)).toEqual({
      ok: true,
      data: { options: COLOR_SIZE },
    });
    expect(await mode()).toBe('options');
    const undone = await undo(id, added.runId);
    expect(undone.status).toBe('applied');
    expect(await mode()).toBe('single');
    // Same key as the form: staff neither read nor preview options.
    const hoa = await staff(id);
    expect(await optionsOf(id, productId, hoa)).toMatchObject({
      ok: false,
      code: 'workspace.forbidden',
    });
    expect(
      await read(
        id,
        'catalog.quote_product_options',
        { productId, options: [] },
        hoa,
      ),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
  });

  it('previews what the command then does, with the same plan', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    const footprintBefore = await footprint(id);
    const sizes = [{ name: 'Size', values: ['S', 'M', 'L'] }];
    // First options: the hidden variant becomes the first combination (AC1).
    expect(await quote(id, productId, sizes)).toEqual({
      values: {},
      lines: [],
      issues: [],
      notices: [
        {
          key: 'catalog.option.preview',
          params: { total: 3, added: 2, kept: 1 },
        },
        {
          key: 'catalog.option.first_variant',
          params: { name: 'Áo thun basic (S)' },
        },
      ],
    });
    // A quote writes nothing.
    expect(await footprint(id)).toEqual(footprintBefore);
    expect(
      (await setOptions(id, productId, sizes)).output.variantIds,
    ).toHaveLength(3);
    // A new value adds only its combinations (AC3).
    const more = [
      { name: 'Size', values: ['S', 'M', 'L'] },
      { name: 'Màu', values: ['Đen', 'Trắng'] },
    ];
    expect((await quote(id, productId, more)).notices).toEqual([
      {
        key: 'catalog.option.preview',
        params: { total: 6, added: 3, kept: 3 },
      },
    ]);
    await setOptions(id, productId, more);
    expect(await variantsOf(id, productId)).toHaveLength(6);
    // Taking a value out removes its variants.
    const fewer = [
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Màu', values: ['Đen', 'Trắng'] },
    ];
    expect((await quote(id, productId, fewer)).notices).toEqual([
      {
        key: 'catalog.option.preview_removed',
        params: { total: 4, added: 0, kept: 4, removed: 2 },
      },
    ]);
    await setOptions(id, productId, fewer);
    expect(await variantsOf(id, productId)).toHaveLength(4);
    // Dropping every option merges back to one variant.
    expect((await quote(id, productId, [])).notices).toEqual([
      { key: 'catalog.option.preview_single', params: { removed: 3 } },
    ]);
    await setOptions(id, productId, []);
    expect(await variantsOf(id, productId)).toHaveLength(1);
    // Nothing to say for a single product with nothing typed.
    expect((await quote(id, productId, [])).notices).toEqual([]);
  });

  it('reports what the command would refuse on the sent paths (AC5)', async () => {
    const id = await workspace();
    const { productId } = (await createProduct(id)).output;
    const long = 'x'.repeat(201);
    const result = await quote(id, productId, [
      { name: 'Size', values: ['M', 'L', 'm', long] },
      { name: 'size', values: ['Đen'] },
    ]);
    expect(result.issues).toEqual([
      { code: 'catalog.value_dup', field: 'options.0.values.2' },
      { code: 'catalog.value_too_long', field: 'options.0.values.3' },
      { code: 'catalog.option_dup', field: 'options.1.name' },
    ]);
    // The valid part still gets its sentence.
    expect(result.notices[0]).toEqual({
      key: 'catalog.option.preview',
      params: { total: 2, added: 1, kept: 1 },
    });
    expect(
      (await quote(id, productId, [{ name: ' ', values: ['A'] }])).issues,
    ).toEqual([{ code: 'catalog.option_name', field: 'options.0.name' }]);
    const many = Array.from({ length: 11 }, (_, n) => String(n));
    const tooMany = await quote(id, productId, [
      { name: 'A', values: many },
      { name: 'B', values: many },
    ]);
    expect(tooMany).toMatchObject({
      issues: [{ code: 'catalog.variants_max', field: 'options' }],
      notices: [],
    });
    expect(
      (
        await quote(id, productId, [
          { name: 'A', values: ['1'] },
          { name: 'B', values: ['1'] },
          { name: 'C', values: ['1'] },
        ])
      ).issues,
    ).toEqual([{ code: 'catalog.option_third', field: 'options' }]);
    // Every code and sentence the quote returns is approved copy.
    const copy = vi as Readonly<Partial<Record<string, string>>>;
    for (const key of [
      'catalog.option.preview',
      'catalog.option.preview_removed',
      'catalog.option.preview_single',
      'catalog.option.first_variant',
    ])
      expect(copy[key]).toBeDefined();
    for (const code of [
      'value_dup',
      'value_too_long',
      'option_dup',
      'option_name',
      'option_name_too_long',
      'variants_max',
      'option_third',
      'values_required',
    ])
      expect(copy[`catalog.error.${code}`]).toBeDefined();
  });

  it('offers Thêm or Sửa thuộc tính in the menu to the owner only', async () => {
    const id = await workspace();
    const forms = async (who: UserActor) =>
      (await schema(id, who)).modules
        .find((m) => m.id === 'catalog')
        ?.views.filter(
          (view) =>
            view.formMode === 'action' && view.entity === 'catalog.product',
        )
        .map((view) => ({
          key: view.form?.key,
          labelKey: view.form?.labelKey,
          placement: view.form?.placement,
          availableWhen: view.form?.availableWhen,
          fields: view.form?.valueLines?.fields.map((f) => [f.input, f.kind]),
          quote: view.form?.quote?.query,
        }));
    const shape = {
      placement: 'menu',
      fields: [
        ['name', 'text'],
        ['values', 'text_list'],
      ],
      quote: 'catalog.quote_product_options',
    };
    expect(await forms(await actor(id))).toEqual([
      {
        ...shape,
        key: 'add_options',
        labelKey: 'catalog.option.add',
        availableWhen: { field: 'option_mode', in: ['single'] },
      },
      {
        ...shape,
        key: 'options',
        labelKey: 'catalog.option.edit',
        availableWhen: { field: 'option_mode', in: ['options'] },
      },
    ]);
    expect(await forms(await staff(id))).toEqual([]);
  });

  it('isolates options between workspaces (RLS)', async () => {
    const a = await workspace();
    const b = await workspace();
    const { productId } = (await createProduct(a)).output;
    await setOptions(a, productId);
    expect(await optionsOf(b, productId)).toEqual({
      ok: true,
      data: { options: [] },
    });
    expect((await quote(b, productId, COLOR_SIZE)).issues).toEqual([
      { code: 'catalog.product_not_found', field: 'productId' },
    ]);
  });
});
