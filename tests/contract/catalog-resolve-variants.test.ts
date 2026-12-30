// K01-S04: catalog.resolve_variants (ADR-026 §2.6), tested on real Postgres
// with the production composition (registry, migrations, commands).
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
      build: 'catalog-resolve-variants-test',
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
  const { runId, output } = await applied(
    run(id, 'catalog.create_product', input),
  );
  return { runId, output: output as { productId: string; variantId: string } };
}
async function setOptions(
  workspaceId: string,
  productId: string,
  options: { name: string; values: string[] }[],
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
async function resolved(id: string, ids: string[], who?: UserActor) {
  const result = await read(id, 'catalog.resolve_variants', { ids }, who);
  if (!result?.ok) throw new Error(`resolve failed: ${JSON.stringify(result)}`);
  return (result.data as { items: Record<string, unknown>[] }).items;
}

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`missing ${what}`);
  return value;
}

describe('K01-S04 catalog.resolve_variants (ADR-026 §2.6)', () => {
  it('returns the copied fields of a single variant and of option variants', async () => {
    const id = await workspace();
    const single = await createProduct(id, SHIRT);
    const plain = await createProduct(id, { name: 'Khăn len', price: 50_000 });
    const options = await setOptions(id, plain.output.productId, [
      { name: 'Màu', values: ['Trắng', 'Đen'] },
      { name: 'Size', values: ['M', 'L'] },
    ]);
    expect(options.output.variantIds).toHaveLength(4);
    const items = await resolved(id, [
      single.output.variantId,
      ...options.output.variantIds,
    ]);
    expect(items).toHaveLength(5);
    const byId = new Map(items.map((item) => [item.id, item]));
    expect(byId.get(single.output.variantId)).toEqual({
      id: single.output.variantId,
      productId: single.output.productId,
      status: 'active',
      trackStock: true,
      allowBackorder: false,
      displayName: 'Áo thun basic',
      price: 150_000,
      sku: 'AT-01',
      barcode: '8934567890123',
    });
    expect(items.map((item) => item.displayName).sort()).toEqual(
      [
        'Áo thun basic',
        'Khăn len (Trắng / M)',
        'Khăn len (Trắng / L)',
        'Khăn len (Đen / M)',
        'Khăn len (Đen / L)',
      ].sort(),
    );
    for (const variantId of options.output.variantIds) {
      expect(byId.get(variantId)).toMatchObject({
        id: variantId,
        productId: plain.output.productId,
        status: 'active',
        trackStock: true,
        allowBackorder: false,
        price: 50_000,
        sku: null,
        barcode: null,
      });
    }
  });

  it('copies the stock flags of the variant', async () => {
    const id = await workspace();
    const untracked = await createProduct(id, {
      name: 'Hàng đặt trước',
      price: 20_000,
      trackStock: false,
      allowBackorder: true,
    });
    const item = must(
      (await resolved(id, [untracked.output.variantId]))[0],
      'resolved variant',
    );
    expect(item).toMatchObject({ trackStock: false, allowBackorder: true });
  });

  it('is stopped when the product or the variant is stopped', async () => {
    const id = await workspace();
    const stoppedProduct = await createProduct(id, {
      name: 'Ngừng bán',
      price: 10_000,
    });
    const active = await createProduct(id, { name: 'Còn bán', price: 20_000 });
    const options = await setOptions(id, active.output.productId, [
      { name: 'Size', values: ['S', 'M'] },
    ]);
    const [firstRaw, secondRaw] = options.output.variantIds;
    const first = must(firstRaw, 'first variant');
    const second = must(secondRaw, 'second variant');
    const status = async (...ids: string[]) => {
      const items = await resolved(id, ids);
      return Object.fromEntries(
        items.map((item) => [String(item.id), String(item.status)]),
      ) as Record<string, string>;
    };
    // Both selling: active.
    expect(await status(first, second)).toEqual({
      [first]: 'active',
      [second]: 'active',
    });
    // One stopped variant of a selling product stays stopped, the other active.
    await applied(
      run(id, 'catalog.update_variant', {
        variantId: first,
        status: 'stopped',
      }),
    );
    expect(await status(first, second)).toEqual({
      [first]: 'stopped',
      [second]: 'active',
    });
    // A stopped product makes every variant stopped.
    await applied(
      run(id, 'catalog.update_product', {
        productId: stoppedProduct.output.productId,
        status: 'stopped',
      }),
    );
    expect(await status(stoppedProduct.output.variantId)).toEqual({
      [stoppedProduct.output.variantId]: 'stopped',
    });
    await applied(
      run(id, 'catalog.update_product', {
        productId: active.output.productId,
        status: 'stopped',
      }),
    );
    expect(await status(first, second)).toEqual({
      [first]: 'stopped',
      [second]: 'stopped',
    });
  });

  it('omits unknown, foreign and removed variants and keeps workspace isolation', async () => {
    const a = await workspace();
    const b = await workspace();
    const product = await createProduct(a, { name: 'Áo', price: 100_000 });
    const options = await setOptions(a, product.output.productId, [
      { name: 'Size', values: ['S', 'M'] },
    ]);
    const [keptRaw, removedRaw] = options.output.variantIds;
    const kept = must(keptRaw, 'kept variant');
    const removed = must(removedRaw, 'removed variant');
    await applied(run(a, 'catalog.remove_variant', { variantId: removed }));
    const foreign = await createProduct(b, { name: 'Kho khác', price: 10_000 });
    const items = await resolved(a, [
      kept,
      removed,
      foreign.output.variantId,
      crypto.randomUUID(),
    ]);
    expect(items.map((item) => item.id)).toEqual([kept]);
    // Workspace b sees its own variant only; a's id is not visible there.
    const fromB = await resolved(b, [kept, foreign.output.variantId]);
    expect(fromB.map((item) => item.id)).toEqual([foreign.output.variantId]);
  });

  it('returns the sale price and never the cost', async () => {
    const id = await workspace();
    const product = await createProduct(id, SHIRT);
    const item = must(
      (await resolved(id, [product.output.variantId]))[0],
      'resolved variant',
    );
    expect(item.price).toBe(150_000);
    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'productId',
        'status',
        'trackStock',
        'allowBackorder',
        'displayName',
        'price',
        'sku',
        'barcode',
      ].sort(),
    );
    expect(item).not.toHaveProperty('cost');
    expect(JSON.stringify(item)).not.toMatch(/80000|cost/);
  });

  it('rejects empty, oversized and duplicate id lists', async () => {
    const id = await workspace();
    const { variantId } = (await createProduct(id)).output;
    const tooMany = Array.from({ length: 101 }, () => crypto.randomUUID());
    for (const input of [
      { ids: [] },
      { ids: tooMany },
      { ids: [variantId, variantId] },
      { ids: ['not-a-uuid'] },
    ])
      expect(
        await read(id, 'catalog.resolve_variants', input),
        JSON.stringify(input),
      ).toMatchObject({ ok: false, code: 'query.invalid_input' });
    // Exactly 100 distinct ids are accepted, even when none exist.
    const hundred = Array.from({ length: 100 }, () => crypto.randomUUID());
    expect(
      await read(id, 'catalog.resolve_variants', { ids: hundred }),
    ).toEqual({ ok: true, data: { items: [] } });
  });

  it('is refused without catalog.view_products and allowed for viewing staff', async () => {
    const id = await workspace();
    const { variantId } = (await createProduct(id)).output;
    const nobody: UserActor = {
      kind: 'user',
      accountId: staffId,
      role: 'staff',
      permissions: new Set(),
    };
    expect(
      await read(id, 'catalog.resolve_variants', { ids: [variantId] }, nobody),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
    const hoa = await staff(id);
    expect((await resolved(id, [variantId], hoa)).map((i) => i.id)).toEqual([
      variantId,
    ]);
  });
});
