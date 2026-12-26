// K01-S04-T04: the inventory subscriber keeps the variant copy on existing
// stock_level rows in sync with catalog (ADR-026 §2.5, ADR-017).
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
import { consumeEvent } from '../../packages/platform/events/consumer.js';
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
import {
  catalogEventNames,
  catalogPermissions,
} from '../../packages/modules/catalog/src/contract.js';
import {
  inventoryCommandNames,
  inventoryPermissions,
} from '../../packages/modules/inventory/src/contract.js';
import { inventoryManifest } from '../../packages/modules/inventory/src/manifest.js';
import {
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

const syncSubscriberId = 'inventory.sync_variant_copy';
const shopKit = defineKit({
  id: 'inventory_shop',
  version: '1.0.0',
  modules: { catalog: '^1.2.0', inventory: '^1.0.0' },
  roles: {
    staff: [catalogPermissions.view, inventoryPermissions.view],
  },
});
const registry = createModuleRegistry(
  [...platformModules, ...productModules],
  [shopKit],
);
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;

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
    deployment: { registry, build: 'inventory-sync-test', actor: 'test' },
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
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${ownerId},'Test',${`${ownerId}@example.test`},true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actor(workspaceId: string): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId: ownerId,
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
): Promise<ApplyResult> {
  return bus.applyDirect(
    batch(workspaceId, await actor(workspaceId), [{ name, input }]),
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
      version: shopKit.version,
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function createProduct(id: string) {
  const input = {
    name: 'Áo thun basic',
    price: 150_000,
    cost: 80_000,
    sku: `AT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    barcode: `893${crypto
      .randomUUID()
      .replace(/\D/g, '')
      .padEnd(10, '0')
      .slice(0, 10)}`,
  };
  const { runId, output } = await applied(
    run(id, 'catalog.create_product', input),
  );
  return {
    runId,
    input,
    output: output as { productId: string; variantId: string },
  };
}
async function undo(id: string, runId: string) {
  const who = await actor(id);
  const draft = await bus.undo(id, who, runId);
  if (!('id' in draft)) return draft;
  return bus.applyChangeSet(id, await actor(id), draft.id);
}
interface StockLevelRow {
  variant_id: string;
  product_id: string;
  display_name: string;
  sku: string | null;
  barcode: string | null;
  sale_status: string;
  track_stock: boolean;
  on_hand: number;
  reserved: number;
  available: number;
  search_text: string | null;
  revision: number;
  updated_at: Date;
}
async function stockLevel(workspaceId: string, variantId: string) {
  return (
    await sql<StockLevelRow>`select * from inventory.stock_level
      where workspace_id=${workspaceId} and variant_id=${variantId}`.execute(
      admin,
    )
  ).rows[0];
}
async function outboxEvents(workspaceId: string, runId: string) {
  return (
    await sql<{
      event_id: string;
      type: string;
    }>`select event_id, type from platform.outbox_event
      where workspace_id=${workspaceId} and command_run_id=${runId}
      order by occurred_at, event_id`.execute(admin)
  ).rows;
}
async function consume(workspaceId: string, eventId: string) {
  await consumeEvent({
    tenancy,
    bus,
    registry,
    subscriberId: syncSubscriberId,
    data: { workspaceId, eventId },
  });
}
async function consumeRunEvents(
  workspaceId: string,
  runId: string,
  types: readonly string[],
) {
  const events = (await outboxEvents(workspaceId, runId)).filter((event) =>
    types.includes(event.type),
  );
  expect(events.length).toBeGreaterThan(0);
  for (const event of events) await consume(workspaceId, event.event_id);
  return events;
}
async function insertVariantEvent(
  workspaceId: string,
  type: string,
  payload: unknown,
) {
  const eventId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,command_run_id,occurred_at)
    values (${eventId},${workspaceId},${type},1,'product',${productId},1,${JSON.stringify(payload)}::jsonb,'{}'::jsonb,${crypto.randomUUID()},now())`.execute(
    admin,
  );
  return eventId;
}

describe('inventory variant copy subscription', () => {
  it('lists the catalog variant events and syncs SKU, name and tracking idempotently (AC3)', async () => {
    expect(
      inventoryManifest.subscriptions.map((subscription) => subscription.on),
    ).toEqual([
      [
        catalogEventNames.variantCreated,
        catalogEventNames.variantUpdated,
        catalogEventNames.variantTrackingChanged,
      ],
    ]);
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const productId = product.output.productId;
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 6,
      }),
    );
    expect(await stockLevel(id, variantId)).toMatchObject({
      display_name: 'Áo thun basic',
      sku: product.input.sku,
      barcode: product.input.barcode,
      sale_status: 'active',
      track_stock: true,
      on_hand: 6,
      revision: 1,
    });

    const skuChanged = await applied(
      run(id, 'catalog.update_variant', {
        variantId,
        sku: 'AT-MOI-01',
        barcode: '8930000000017',
      }),
    );
    await consumeRunEvents(id, skuChanged.runId, [
      catalogEventNames.variantUpdated,
    ]);
    let level = await stockLevel(id, variantId);
    expect(level).toMatchObject({
      sku: 'AT-MOI-01',
      barcode: '8930000000017',
      revision: 2,
    });
    expect(level?.search_text).toContain('at-moi-01');
    expect(level?.search_text).toContain('8930000000017');

    const renamed = await applied(
      run(id, 'catalog.update_product', {
        productId,
        name: 'Áo khoác mới',
      }),
    );
    await consumeRunEvents(id, renamed.runId, [
      catalogEventNames.variantUpdated,
    ]);
    level = await stockLevel(id, variantId);
    expect(level).toMatchObject({
      display_name: 'Áo khoác mới',
      revision: 3,
    });
    expect(level?.search_text).toContain('ao khoac moi');

    const untracked = await applied(
      run(id, 'catalog.update_variant', { variantId, trackStock: false }),
    );
    await consumeRunEvents(id, untracked.runId, [
      catalogEventNames.variantTrackingChanged,
    ]);
    level = await stockLevel(id, variantId);
    expect(level).toMatchObject({
      track_stock: false,
      on_hand: 6,
      revision: 4,
    });
    if (!level) throw new Error('Missing stock level');
    const afterTracking = level;

    // The same change arrives as another event type (or is delivered again):
    // nothing else changes, including revision and updated_at.
    await consumeRunEvents(id, untracked.runId, [
      catalogEventNames.variantUpdated,
    ]);
    const duplicate = await insertVariantEvent(
      id,
      catalogEventNames.variantUpdated,
      { productId, variantId },
    );
    await consume(id, duplicate);
    await consume(id, duplicate);
    level = await stockLevel(id, variantId);
    expect(level).toMatchObject({
      track_stock: false,
      revision: afterTracking.revision,
    });
    expect(level?.updated_at.getTime()).toBe(
      afterTracking.updated_at.getTime(),
    );
  });

  it('never creates a stock row for a variant without movements (AC11)', async () => {
    const id = await workspace();
    const created = await createProduct(id);
    const variantId = created.output.variantId;
    await consumeRunEvents(id, created.runId, [
      catalogEventNames.variantCreated,
    ]);
    expect(await stockLevel(id, variantId)).toBeUndefined();

    // Removing the variant or undoing product creation is not blocked by a
    // stock row, because the subscriber did not create one.
    const fresh = await createProduct(id);
    await consumeRunEvents(id, fresh.runId, [catalogEventNames.variantCreated]);
    expect(await stockLevel(id, fresh.output.variantId)).toBeUndefined();
    expect(await undo(id, fresh.runId)).toMatchObject({ status: 'applied' });
    expect(await stockLevel(id, fresh.output.variantId)).toBeUndefined();

    const options = await applied(
      run(id, 'catalog.set_product_options', {
        productId: created.output.productId,
        options: [{ name: 'Màu', values: ['Trắng', 'Đen'] }],
      }),
    );
    const variantIds = (
      options.output as { productId: string; variantIds: string[] }
    ).variantIds;
    const removable = variantIds[variantIds.length - 1];
    if (!removable) throw new Error('Missing variant');
    await consumeRunEvents(id, options.runId, [
      catalogEventNames.variantCreated,
      catalogEventNames.variantUpdated,
    ]);
    expect(await stockLevel(id, removable)).toBeUndefined();
    await applied(run(id, 'catalog.remove_variant', { variantId: removable }));
    expect(await stockLevel(id, removable)).toBeUndefined();

    // A late event for a removed variant is ignored without an error.
    const stale = await insertVariantEvent(
      id,
      catalogEventNames.variantCreated,
      { productId: created.output.productId, variantId: removable },
    );
    await consume(id, stale);
    expect(await stockLevel(id, removable)).toBeUndefined();
  });
});
