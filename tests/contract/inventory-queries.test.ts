// K01-S04-T05: stock list, ledger and agent read queries on real Postgres
// (ADR-026 §2.5, §5, §7, §6.3; ADR-009; AC3, AC4, AC5, AC10, AC11).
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
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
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
import { vi } from '../../packages/platform/i18n/vi.js';
import { rejectionText } from '../../apps/admin/src/cell-edit.js';
import {
  catalogEventNames,
  catalogPermissions,
} from '../../packages/modules/catalog/src/contract.js';
import {
  inventoryCommandNames,
  inventoryPermissions,
  inventoryQueryNames,
  inventoryRejections,
  moveStockInput,
  moveStockOutput,
  type MoveStockInput,
  type MoveStockOutput,
} from '../../packages/modules/inventory/src/contract.js';
import { inventoryManifest } from '../../packages/modules/inventory/src/manifest.js';
import type { DB as InventoryDB } from '../../packages/modules/inventory/src/database.js';
import {
  defineCommand,
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

// Staff of this kit may read stock (inventory.view) but not adjust it.
const shopKit = defineKit({
  id: 'inventory_shop',
  version: '1.0.0',
  modules: { catalog: '^1.2.0', inventory: '^1.0.0' },
  roles: {
    staff: [catalogPermissions.view, inventoryPermissions.view],
  },
});
// Staff of this kit may read products but has no inventory.view.
const viewOnlyKit = defineKit({
  id: 'inventory_view',
  version: '1.0.0',
  modules: { catalog: '^1.2.0', inventory: '^1.0.0' },
  roles: {
    staff: [catalogPermissions.view],
  },
});

// ADR-026 §2.2: move_stock is internal; this fixture is its legitimate caller.
const callMoveStock = defineCommand<
  MoveStockInput,
  MoveStockOutput,
  InventoryDB
>({
  name: 'inventory_test.call_move_stock',
  permission: inventoryPermissions.adjust,
  input: moveStockInput,
  output: moveStockOutput,
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  audit: { input: ['reason', 'check'] },
  inverse: { kind: 'none', reason: 'test fixture' },
  async handler(ctx, input) {
    return (await ctx.execute({
      name: inventoryCommandNames.moveStock,
      input,
    })) as MoveStockOutput;
  },
});

const registry = createModuleRegistry(
  [...platformModules, ...productModules],
  [shopKit, viewOnlyKit],
);
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
const staffId = crypto.randomUUID();
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
let fixtureBus: CommandBus<unknown>;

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
    deployment: { registry, build: 'inventory-queries-test', actor: 'test' },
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
  fixtureBus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    aggregates: workspaceAggregates,
    commands: () => [...productCommands, callMoveStock],
    events: productEvents,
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
async function runMoveStock(
  workspaceId: string,
  input: MoveStockInput,
  who?: UserActor,
): Promise<ApplyResult> {
  return fixtureBus.applyDirect(
    batch(workspaceId, who ?? (await actor(workspaceId)), [
      { name: callMoveStock.name, input },
    ]),
  );
}
async function applied(result: Promise<ApplyResult>) {
  const done = await result;
  if (done.status !== 'applied')
    throw new Error(`not applied: ${JSON.stringify(done)}`);
  return { runId: done.runId, output: done.outputs[0] };
}
async function workspace(kit: typeof shopKit | typeof viewOnlyKit = shopKit) {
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
      kitId: kit.id,
      version: kit.version,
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
async function createProduct(
  id: string,
  values: {
    name: string;
    sku: string;
    barcode: string;
    price?: number;
  },
) {
  const input = {
    name: values.name,
    price: values.price ?? 100_000,
    sku: values.sku,
    barcode: values.barcode,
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
async function openStock(id: string, variantId: string, quantity: number) {
  return applied(
    run(id, inventoryCommandNames.setOpeningStock, { variantId, quantity }),
  );
}
async function ownerMemberId(workspaceId: string) {
  const row = (
    await sql<{
      id: string;
    }>`select id from identity.member where workspace_id=${workspaceId} and account_id=${ownerId}`.execute(
      admin,
    )
  ).rows[0];
  if (!row) throw new Error('Missing owner member');
  return row.id;
}
async function syncRunEvents(workspaceId: string, runId: string) {
  const events = (
    await sql<{
      event_id: string;
    }>`select event_id from platform.outbox_event
      where workspace_id=${workspaceId} and command_run_id=${runId}
        and type in (${sql.join([
          catalogEventNames.variantCreated,
          catalogEventNames.variantUpdated,
          catalogEventNames.variantTrackingChanged,
        ])})
      order by occurred_at, event_id`.execute(admin)
  ).rows;
  for (const event of events)
    await consumeEvent({
      tenancy,
      bus,
      registry,
      subscriberId: 'inventory.sync_variant_copy',
      data: { workspaceId, eventId: event.event_id },
    });
}
async function read(
  workspaceId: string,
  name: string,
  input: unknown = {},
  who?: UserActor,
) {
  const { results } = await access.executeQueries(
    tenancy,
    workspaceId,
    who ?? (await actor(workspaceId)),
    [{ name, input }],
  );
  const result = results[0];
  return result?.ok
    ? { ok: true as const, data: result.data }
    : { ok: false as const, code: result?.code };
}
interface StockItem {
  id: string;
  display_name: string;
  sku: string | null;
  barcode: string | null;
  on_hand: number;
  reserved: number;
  available: number;
  low_threshold: number;
  stock_status: 'ok' | 'low' | 'out';
}
interface StockPage {
  items: StockItem[];
  nextCursor: string | null;
}
async function stockList(
  workspaceId: string,
  input: unknown = {},
  who?: UserActor,
) {
  const result = await read(
    workspaceId,
    inventoryQueryNames.searchStock,
    input,
    who,
  );
  if (!result.ok)
    throw new Error(`search_stock failed: ${String(result.code)}`);
  return result.data as StockPage;
}
async function insertLedgerRow(
  workspaceId: string,
  row: {
    id: string;
    stockLevelId: string;
    variantId: string;
    onHandDelta: number;
    onHandAfter: number;
    sourceEntity: string | null;
    sourceId: string | null;
    actorMemberId: string | null;
    createdAt: Date;
  },
) {
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`insert into inventory.stock_movement(workspace_id,id,stock_level_id,variant_id,on_hand_delta,reserved_delta,on_hand_after,reserved_after,reason,source_entity,source_id,actor_member_id,created_at)
      values (${workspaceId},${row.id},${row.stockLevelId},${row.variantId},${row.onHandDelta},0,${row.onHandAfter},0,'receipt',${row.sourceEntity},${row.sourceId},${row.actorMemberId},${row.createdAt})`.execute(
      tx,
    );
    await sql`update inventory.stock_level set on_hand=${row.onHandAfter}, updated_at=${row.createdAt}
      where workspace_id=${workspaceId} and id=${row.stockLevelId}`.execute(tx);
  });
}

describe('inventory stock list (AC3, AC4, AC11)', () => {
  it('lists only tracked variants with movements and filters low, out and search', async () => {
    const id = await workspace();
    const ok = await createProduct(id, {
      name: 'Áo thun basic',
      sku: 'AT-001',
      barcode: '8934567890123',
    });
    const low = await createProduct(id, {
      name: 'Áo khoác gió',
      sku: 'AK-002',
      barcode: '8934567890456',
    });
    const out = await createProduct(id, {
      name: 'Mũ lưỡi trai',
      sku: 'ML-003',
      barcode: '8934567890789',
    });
    const noMovement = await createProduct(id, {
      name: 'Quần short',
      sku: 'QS-004',
      barcode: '8934567890111',
    });
    const untracked = await createProduct(id, {
      name: 'Đồ theo dõi tắt',
      sku: 'TD-005',
      barcode: '8934567890222',
    });
    const boundary = await createProduct(id, {
      name: 'Khăn len',
      sku: 'KL-006',
      barcode: '8934567890333',
    });
    await openStock(id, ok.output.variantId, 10);
    // available = threshold (3) -> low
    await openStock(id, low.output.variantId, 3);
    // available = 0 -> out
    await openStock(id, out.output.variantId, 2);
    await applied(
      runMoveStock(id, {
        reason: 'reserve',
        source: null,
        check: 'none',
        lines: [
          { variantId: out.output.variantId, onHandDelta: 0, reservedDelta: 2 },
        ],
      }),
    );
    await openStock(id, untracked.output.variantId, 5);
    // available = threshold + 1 (4) -> ok
    await openStock(id, boundary.output.variantId, 4);
    const off = await applied(
      run(id, 'catalog.update_variant', {
        variantId: untracked.output.variantId,
        trackStock: false,
      }),
    );
    await syncRunEvents(id, off.runId);

    const all = await stockList(id);
    expect(
      all.items
        .map((item) => ({
          sku: item.sku,
          onHand: item.on_hand,
          reserved: item.reserved,
          available: item.available,
          status: item.stock_status,
        }))
        .sort((a, b) => String(a.sku).localeCompare(String(b.sku))),
    ).toEqual([
      {
        sku: 'AK-002',
        onHand: 3,
        reserved: 0,
        available: 3,
        status: 'low',
      },
      {
        sku: 'AT-001',
        onHand: 10,
        reserved: 0,
        available: 10,
        status: 'ok',
      },
      {
        sku: 'KL-006',
        onHand: 4,
        reserved: 0,
        available: 4,
        status: 'ok',
      },
      {
        sku: 'ML-003',
        onHand: 2,
        reserved: 2,
        available: 0,
        status: 'out',
      },
    ]);
    expect(all.items.map((item) => item.id)).not.toContain(
      noMovement.output.variantId,
    );
    expect(all.items.map((item) => item.id)).not.toContain(
      untracked.output.variantId,
    );
    expect(all.items[0]).not.toHaveProperty('search_text');

    const lowView = await stockList(id, { namedFilter: 'low' });
    expect(lowView.items.map((item) => item.sku)).toEqual(['AK-002']);
    const outView = await stockList(id, { namedFilter: 'out' });
    expect(outView.items.map((item) => item.sku)).toEqual(['ML-003']);
    expect((await stockList(id, { namedFilter: 'low' })).items).toHaveLength(1);

    // Search covers display name, SKU and barcode (folded, case-insensitive).
    expect(
      (await stockList(id, { q: 'AT-001' })).items.map((i) => i.sku),
    ).toEqual(['AT-001']);
    expect((await stockList(id, { q: '8934567890789' })).items).toMatchObject([
      { sku: 'ML-003' },
    ]);
    expect((await stockList(id, { q: 'khoac' })).items).toMatchObject([
      { sku: 'AK-002' },
    ]);
  });
});

describe('inventory ledger (AC5)', () => {
  it('lists movements newest first, paginates by cursor and resolves docref via refs', async () => {
    const id = await workspace();
    const product = await createProduct(id, {
      name: 'Áo thun basic',
      sku: 'AT-LEDGER',
      barcode: '8934567890999',
    });
    const variantId = product.output.variantId;
    const memberId = await ownerMemberId(id);
    await openStock(id, variantId, 10);
    const receiptId = crypto.randomUUID();
    await insertLedgerRow(id, {
      id: receiptId,
      stockLevelId: variantId,
      variantId,
      onHandDelta: 2,
      onHandAfter: 12,
      sourceEntity: 'catalog.variant',
      sourceId: variantId,
      actorMemberId: memberId,
      createdAt: new Date(Date.now() + 60_000),
    });

    const listed = await read(id, inventoryQueryNames.listMovements, {
      filter: { variant_id: { eq: variantId } },
      include: { refs: true },
    });
    if (!listed.ok)
      throw new Error(`list_movements failed: ${String(listed.code)}`);
    const items = (
      listed.data as {
        items: Array<{
          id: string;
          reason: string;
          on_hand_delta: number;
          on_hand_after: number;
          source_entity: string | null;
          source_id: string | null;
          actor_member_id: string | null;
          created_at: string;
          refs?: Record<string, unknown>;
        }>;
      }
    ).items;
    expect(items.map((item) => item.reason)).toEqual(['receipt', 'opening']);
    expect(items[0]).toMatchObject({
      id: receiptId,
      reason: 'receipt',
      on_hand_delta: 2,
      on_hand_after: 12,
      source_entity: 'catalog.variant',
      source_id: variantId,
      actor_member_id: memberId,
    });
    const [newest, oldest] = items;
    if (!newest || !oldest) throw new Error('expected two movements');
    expect(new Date(newest.created_at).getTime()).toBeGreaterThan(
      new Date(oldest.created_at).getTime(),
    );
    // ADR-026 §5: the docref is resolved through include.refs, not copied.
    expect(newest.refs?.source_id).toEqual({
      entity: 'catalog.variant',
      id: variantId,
      title: 'Áo thun basic',
      hidden: false,
    });
    expect(newest.refs?.actor_member_id).toMatchObject({
      id: memberId,
      hidden: false,
    });
    expect(oldest.refs?.source_id).toBeUndefined();
    expect(oldest.refs?.actor_member_id).toMatchObject({ id: memberId });

    // Related block filter (stock_level_id = stock_level.id = variant_id).
    const related = await read(id, inventoryQueryNames.listMovements, {
      filter: { stock_level_id: { eq: variantId } },
      limit: 25,
      include: { refs: true },
    });
    expect(related).toMatchObject({ ok: true });
    if (related.ok)
      expect(
        (related.data as { items: unknown[] }).items.length,
      ).toBeGreaterThanOrEqual(2);

    // Cursor pagination (ADR-009 §4): newest first across pages.
    const page1 = await read(id, inventoryQueryNames.listMovements, {
      filter: { variant_id: { eq: variantId } },
      limit: 1,
    });
    if (!page1.ok) throw new Error('page 1 failed');
    const first = page1.data as {
      items: Array<{ reason: string }>;
      nextCursor: string | null;
    };
    expect(first.items.map((item) => item.reason)).toEqual(['receipt']);
    expect(first.nextCursor).toEqual(expect.any(String));
    const page2 = await read(id, inventoryQueryNames.listMovements, {
      filter: { variant_id: { eq: variantId } },
      limit: 1,
      cursor: first.nextCursor,
    });
    if (!page2.ok) throw new Error('page 2 failed');
    const second = page2.data as {
      items: Array<{ reason: string }>;
      nextCursor: string | null;
    };
    expect(second.items.map((item) => item.reason)).toEqual(['opening']);
    expect(second.nextCursor).toBeNull();
  });
});

describe('inventory read permissions and tenant isolation (AC10)', () => {
  it('lets staff with inventory.view read list, detail numbers and ledger; hides the opening form', async () => {
    const id = await workspace();
    const product = await createProduct(id, {
      name: 'Áo thun basic',
      sku: 'AT-STAFF',
      barcode: '8934567890001',
    });
    const variantId = product.output.variantId;
    await openStock(id, variantId, 7);
    const clerk = await staff(id);
    expect(clerk.permissions.has(inventoryPermissions.view)).toBe(true);
    expect(clerk.permissions.has(inventoryPermissions.adjust)).toBe(false);

    expect((await stockList(id, {}, clerk)).items).toMatchObject([
      { id: variantId, on_hand: 7, reserved: 0, available: 7 },
    ]);
    const ledger = await read(
      id,
      inventoryQueryNames.listMovements,
      { filter: { variant_id: { eq: variantId } } },
      clerk,
    );
    expect(ledger).toMatchObject({ ok: true });
    if (ledger.ok)
      expect((ledger.data as { items: unknown[] }).items).toHaveLength(1);

    const byId = await read(
      id,
      inventoryQueryNames.getStock,
      { variantIds: [variantId] },
      clerk,
    );
    expect(byId).toMatchObject({
      ok: true,
      data: {
        items: [
          {
            variantId,
            displayName: 'Áo thun basic',
            sku: 'AT-STAFF',
            barcode: '8934567890001',
            onHand: 7,
            reserved: 0,
            available: 7,
            stockStatus: 'ok',
          },
        ],
      },
    });
    const bySearch = await read(
      id,
      inventoryQueryNames.getStock,
      { q: 'AT-STAFF' },
      clerk,
    );
    expect(bySearch).toMatchObject({
      ok: true,
      data: { items: [{ variantId, available: 7 }] },
    });

    // AC5, AC11: the three numbers on the catalog variant page via include.ext.
    const extended = await read(
      id,
      'catalog.search_variants',
      { ids: [variantId], include: { ext: true } },
      clerk,
    );
    expect(extended).toMatchObject({
      ok: true,
      data: {
        items: [
          {
            id: variantId,
            ext: {
              inventory: {
                on_hand: 7,
                reserved: 0,
                available: 7,
                stock_status: 'ok',
              },
            },
          },
        ],
      },
    });

    // AC10: the generated admin shows the opening form only with adjust.
    const clerkSchema = workspaceSchema(productModules, clerk);
    const ownerSchema = workspaceSchema(productModules, await actor(id));
    const inventoryViews = (value: ReturnType<typeof workspaceSchema>) =>
      value.modules.find((module) => module.id === 'inventory')?.views ?? [];
    expect(
      inventoryViews(clerkSchema)
        .filter((view) => view.entity === 'inventory.stock_level')
        .map(
          (view) => `${view.kind}${view.formMode ? `:${view.formMode}` : ''}`,
        ),
    ).toEqual(['list', 'detail']);
    expect(
      inventoryViews(clerkSchema).some((view) => view.kind === 'form'),
    ).toBe(false);
    const opening = inventoryViews(ownerSchema).find(
      (view) =>
        view.kind === 'form' &&
        view.formMode === 'create' &&
        view.form?.key === 'opening',
    );
    // The opening form creates the ledger row itself (K01-S04-T05b), not a
    // stock_level column; quantity binds to the movement's on_hand_delta.
    expect(opening?.entity).toBe('inventory.stock_movement');
    expect(opening?.form).toMatchObject({
      key: 'opening',
      labelKey: 'inventory.opening',
      titleKey: 'inventory.opening.title',
      bodyKey: 'inventory.opening.hint',
      doneKey: 'inventory.opening.done_saved',
      parent: { input: 'variantId', entity: 'catalog.variant' },
      idOutput: 'movementId',
      fields: [
        {
          input: 'quantity',
          field: 'on_hand_delta',
          kind: 'int',
          labelKey: 'inventory.opening.field',
        },
      ],
    });
    // The ledger has no edit form or edit command (append-only), so no cell
    // on the movement list or detail becomes editable.
    expect(
      inventoryViews(ownerSchema).filter(
        (view) => view.entity === 'inventory.stock_movement',
      ),
    ).toMatchObject([
      { kind: 'list' },
      { kind: 'detail' },
      { kind: 'form', formMode: 'create', form: { key: 'opening' } },
      { kind: 'form', formMode: 'create', form: { key: 'count' } },
      { kind: 'form', formMode: 'create', form: { key: 'adjust' } },
    ]);
    const countForm = inventoryViews(ownerSchema).find(
      (view) => view.kind === 'form' && view.form?.key === 'count',
    );
    expect(countForm?.form).toMatchObject({
      labelKey: 'inventory.count',
      titleKey: 'inventory.count.title',
      doneKey: 'inventory.count.done',
      parent: { input: 'variantId', entity: 'inventory.stock_level' },
      idOutput: 'movementId',
      fields: [
        {
          input: 'counted',
          field: 'on_hand_delta',
          kind: 'int',
          labelKey: 'inventory.adjust.counted',
          required: true,
        },
        {
          input: 'reason',
          field: 'reason',
          kind: 'enum',
          labelKey: 'inventory.adjust.reason',
          required: true,
        },
        {
          input: 'note',
          field: 'note',
          kind: 'longtext',
          labelKey: 'inventory.adjust.note',
          required: false,
        },
      ],
    });
    const adjustForm = inventoryViews(ownerSchema).find(
      (view) => view.kind === 'form' && view.form?.key === 'adjust',
    );
    expect(adjustForm?.form).toMatchObject({
      labelKey: 'inventory.adjust.delta',
      titleKey: 'inventory.delta.title',
      doneKey: 'inventory.delta.done',
      parent: { input: 'variantId', entity: 'inventory.stock_level' },
      idOutput: 'movementId',
      fields: [
        {
          input: 'delta',
          field: 'on_hand_delta',
          kind: 'int',
          labelKey: 'inventory.adjust.delta_field',
          required: true,
          signed: true,
        },
        {
          input: 'reason',
          field: 'reason',
          kind: 'enum',
          labelKey: 'inventory.adjust.reason',
          required: true,
        },
        {
          input: 'note',
          field: 'note',
          kind: 'longtext',
          labelKey: 'inventory.adjust.note',
          required: false,
        },
      ],
    });
    expect(
      inventoryViews(ownerSchema).some((view) => view.formMode === 'edit'),
    ).toBe(false);
    expect(
      inventoryManifest.commands.some((command) =>
        command.name.includes('stock_movement'),
      ),
    ).toBe(false);

    // AC10: the API refuses the opening from staff without inventory.adjust.
    expect(
      await run(
        id,
        inventoryCommandNames.setOpeningStock,
        { variantId, quantity: 1 },
        clerk,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  });

  it('refuses readers without inventory.view and isolates workspaces (RLS)', async () => {
    const a = await workspace();
    const b = await workspace();
    const productA = await createProduct(a, {
      name: 'Áo thun A',
      sku: 'AT-A',
      barcode: '8934567890101',
    });
    const productB = await createProduct(b, {
      name: 'Áo thun B',
      sku: 'AT-B',
      barcode: '8934567890202',
    });
    await openStock(a, productA.output.variantId, 5);
    await openStock(b, productB.output.variantId, 9);

    // Workspace A never sees B's stock rows or ledger.
    expect((await stockList(a)).items.map((item) => item.sku)).toEqual([
      'AT-A',
    ]);
    const crossByVariant = await read(a, inventoryQueryNames.getStock, {
      variantIds: [productB.output.variantId],
    });
    expect(crossByVariant).toEqual({ ok: true, data: { items: [] } });
    const crossLedger = await read(a, inventoryQueryNames.listMovements, {
      filter: { variant_id: { eq: productB.output.variantId } },
    });
    expect(crossLedger).toEqual({
      ok: true,
      data: { items: [], nextCursor: null },
    });
    const allLedgerA = await read(a, inventoryQueryNames.listMovements, {});
    expect(allLedgerA).toMatchObject({ ok: true });
    if (allLedgerA.ok)
      for (const item of (
        allLedgerA.data as { items: Array<{ variant_id: string }> }
      ).items)
        expect(item.variant_id).toBe(productA.output.variantId);

    // A staff member of a kit without inventory.view is refused every read.
    const locked = await workspace(viewOnlyKit);
    await createProduct(locked, {
      name: 'Áo thun C',
      sku: 'AT-C',
      barcode: '8934567890303',
    });
    const noView = await staff(locked);
    expect(noView.permissions.has(inventoryPermissions.view)).toBe(false);
    expect(
      await read(locked, inventoryQueryNames.searchStock, {}, noView),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
    expect(
      await read(locked, inventoryQueryNames.listMovements, {}, noView),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
    expect(
      await read(locked, inventoryQueryNames.getStock, { q: 'AT-C' }, noView),
    ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
  });
});

describe('inventory rejection copy (requirement 6)', () => {
  it('maps the four inventory rejection codes to inventory.error.* copy', () => {
    for (const key of [
      'opening_exists',
      'untracked',
      'insufficient_stock',
      'later_movement_exists',
    ] as const) {
      const code =
        inventoryRejections[
          key === 'opening_exists'
            ? 'openingExists'
            : key === 'untracked'
              ? 'untracked'
              : key === 'insufficient_stock'
                ? 'insufficientStock'
                : 'laterMovementExists'
        ];
      expect(rejectionText(code)).toBe(vi[`inventory.error.${key}`]);
      expect(rejectionText(code)).toEqual(expect.any(String));
    }
    expect(inventoryManifest.agent.tools.map((tool) => tool.use)).toEqual([
      inventoryCommandNames.setOpeningStock,
      inventoryCommandNames.countStock,
      inventoryCommandNames.adjustStock,
      inventoryQueryNames.searchStock,
      inventoryQueryNames.getStock,
      inventoryQueryNames.listMovements,
    ]);
  });
});
