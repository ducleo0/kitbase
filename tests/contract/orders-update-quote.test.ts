// K01-S06-T03: orders.update_order, restore_order, quote_order and
// pick_variants on real Postgres (ADR-026 §3.3, §6.1, §6.2, §6.8 A).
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
  inventoryCommandNames,
  inventoryPermissions,
} from '../../packages/modules/inventory/src/contract.js';
import {
  ordersCommandNames,
  ordersPermissions,
  ordersQueryNames,
} from '../../packages/modules/orders/src/contract.js';
import {
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

const shopKit = defineKit({
  id: 'orders_update_shop',
  version: '1.0.0',
  modules: {
    catalog: '^1.3.0',
    inventory: '^1.0.0',
    orders: '^1.0.0',
  },
  roles: {
    staff: [
      catalogPermissions.view,
      inventoryPermissions.view,
      ordersPermissions.view,
    ],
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
    deployment: { registry, build: 'orders-update-quote-test', actor: 'test' },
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
      version: shopKit.version,
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
function productInput(
  overrides: {
    name?: string;
    price?: number;
    cost?: number;
    trackStock?: boolean;
    sku?: string;
  } = {},
) {
  return {
    name: overrides.name ?? 'Áo thun basic',
    price: overrides.price ?? 150_000,
    cost: overrides.cost ?? 80_000,
    sku: overrides.sku ?? `AT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    barcode: `893${crypto
      .randomUUID()
      .replace(/\D/g, '')
      .padEnd(10, '0')
      .slice(0, 10)}`,
    ...(overrides.trackStock === undefined
      ? {}
      : { trackStock: overrides.trackStock }),
  };
}
async function createProduct(
  id: string,
  overrides: Parameters<typeof productInput>[0] = {},
) {
  const input = productInput(overrides);
  const { output } = await applied(run(id, 'catalog.create_product', input));
  return {
    input,
    output: output as { productId: string; variantId: string },
  };
}
async function undo(id: string, runId: string) {
  const draft = await bus.undo(id, await actor(id), runId);
  if (!('id' in draft)) return draft;
  return bus.applyChangeSet(id, await actor(id), draft.id);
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

interface OrderRow {
  id: string;
  code: string;
  status: string;
  payment: string;
  buyer: string;
  note: string | null;
  subtotal: string;
  total: string;
  placed_at: Date;
  revision: number;
}
interface LineRow {
  id: string;
  order_id: string;
  variant_id: string;
  item_name: string;
  sku: string | null;
  quantity: number;
  unit_price: string;
  amount: string;
  position: number;
}
async function orderRows(workspaceId: string) {
  return (
    await sql<OrderRow>`select id, code, status, payment, buyer, note,
      subtotal, total, placed_at, revision
      from orders.sales_order where workspace_id=${workspaceId}
      order by code`.execute(admin)
  ).rows;
}
async function lineRows(workspaceId: string, orderId?: string) {
  return (
    await sql<LineRow>`select id, order_id, variant_id, item_name, sku,
      quantity, unit_price, amount, position
      from orders.order_line where workspace_id=${workspaceId}
      ${orderId ? sql`and order_id=${orderId}` : sql``}
      order by order_id, position, id`.execute(admin)
  ).rows;
}
async function auditRows(workspaceId: string, runId: string) {
  return (
    await sql<{
      table_name: string;
      op: string;
      after: Record<string, unknown> | null;
      before: Record<string, unknown> | null;
    }>`select table_name, op, after, before from platform.audit_change
      where workspace_id=${workspaceId} and command_run_id=${runId}
      order by table_name, row_id`.execute(admin)
  ).rows;
}
async function noteOccurrences(workspaceId: string, note: string) {
  const rows = (
    await sql<{ audit: number; run: number; outbox: number }>`select
      (select count(*) from platform.audit_change
        where workspace_id=${workspaceId}
          and position(${note} in coalesce(before::text,'') || coalesce(after::text,'')) > 0)::int as audit,
      (select count(*) from platform.command_run_item
        where workspace_id=${workspaceId}
          and position(${note} in input::text || output::text) > 0)::int as run,
      (select count(*) from platform.outbox_event
        where workspace_id=${workspaceId}
          and position(${note} in payload::text) > 0)::int as outbox`.execute(
      admin,
    )
  ).rows[0];
  return rows ?? { audit: -1, run: -1, outbox: -1 };
}
async function writeCounts(workspaceId: string) {
  return (
    await sql<{
      orders: number;
      lines: number;
      audit: number;
      runs: number;
      outbox: number;
      levels: number;
      movements: number;
    }>`select
      (select count(*) from orders.sales_order where workspace_id=${workspaceId})::int as orders,
      (select count(*) from orders.order_line where workspace_id=${workspaceId})::int as lines,
      (select count(*) from platform.audit_change where workspace_id=${workspaceId})::int as audit,
      (select count(*) from platform.command_run where workspace_id=${workspaceId})::int as runs,
      (select count(*) from platform.outbox_event where workspace_id=${workspaceId})::int as outbox,
      (select count(*) from inventory.stock_level where workspace_id=${workspaceId})::int as levels,
      (select count(*) from inventory.stock_movement where workspace_id=${workspaceId})::int as movements`.execute(
      admin,
    )
  ).rows[0];
}
async function rejected(result: Promise<unknown>, code: string) {
  const done = await result;
  expect(done).toMatchObject({ status: 'rejected', code });
  return done;
}
/** Owner SQL for test setup: change a column the public commands guard. */
async function setOrderStatus(
  workspaceId: string,
  orderId: string,
  status: string,
) {
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql`update orders.sales_order set status=${status}
      where workspace_id=${workspaceId} and id=${orderId}`.execute(tx);
  });
}
interface QuoteResult {
  values: { subtotal: number; discount_amount: number; total: number };
  lines: {
    values: { item_name: string | null; sku: string | null; amount: number };
    defaults?: { unitPrice: number };
  }[];
  issues: { code: string; field: string }[];
}
async function quoted(
  workspaceId: string,
  input: unknown,
): Promise<QuoteResult> {
  const result = await read(workspaceId, ordersQueryNames.quoteOrder, input);
  if (!result.ok) throw new Error(`quote failed: ${JSON.stringify(result)}`);
  return result.data as QuoteResult;
}
interface PickResult {
  items: {
    id: string;
    title: string;
    values: {
      sku: string | null;
      price: number;
      available: number | null;
      stock: 'ok' | 'low' | 'out' | null;
    };
  }[];
  nextCursor: string | null;
}
async function picked(
  workspaceId: string,
  input: unknown = {},
  who?: UserActor,
): Promise<PickResult> {
  const result = await read(
    workspaceId,
    ordersQueryNames.pickVariants,
    input,
    who,
  );
  if (!result.ok) throw new Error(`pick failed: ${JSON.stringify(result)}`);
  return result.data as PickResult;
}

describe('orders edit, undo and note (K01-S06-T03)', () => {
  it('edits lines in one save, journals each line and undo restores them', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, { name: 'Áo thun basic' });
    const jeans = await createProduct(id, {
      name: 'Quần jean',
      price: 100_000,
    });
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 2 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [firstLine] = await lineRows(id, orderId);
    if (!firstLine) throw new Error('Missing order line');

    // Change the existing line and add a new one in the same save.
    const saved = await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: firstLine.id,
            variantId: shirt.output.variantId,
            quantity: 3,
          },
          { variantId: jeans.output.variantId, quantity: 1 },
        ],
      }),
    );
    expect(saved.output).toEqual({ orderId, snapshotId: null });
    const [afterSave] = await orderRows(id);
    expect(afterSave?.revision).toBe(2);
    expect(Number(afterSave?.subtotal)).toBe(550_000);
    expect(Number(afterSave?.total)).toBe(550_000);
    const linesAfterSave = await lineRows(id, orderId);
    expect(linesAfterSave).toHaveLength(2);
    expect(linesAfterSave[0]).toMatchObject({
      id: firstLine.id,
      quantity: 3,
      position: 0,
    });
    expect(Number(linesAfterSave[0]?.amount)).toBe(450_000);
    expect(linesAfterSave[1]).toMatchObject({
      variant_id: jeans.output.variantId,
      quantity: 1,
      position: 1,
    });
    expect(Number(linesAfterSave[1]?.amount)).toBe(100_000);

    const journal = await auditRows(id, saved.runId);
    expect(
      journal.filter((row) => row.table_name === 'orders.order_line'),
    ).toHaveLength(2);
    const updated = journal.find(
      (row) =>
        row.table_name === 'orders.order_line' &&
        row.op === 'update' &&
        row.before?.quantity === 2,
    );
    expect(updated?.op).toBe('update');
    expect(updated?.after).toMatchObject({
      quantity: 3,
      amount: 450_000,
    });
    const inserted = journal.find(
      (row) => row.table_name === 'orders.order_line' && row.op === 'insert',
    );
    expect(inserted?.after).toMatchObject({
      variant_id: jeans.output.variantId,
      quantity: 1,
      amount: 100_000,
    });
    expect(
      journal.filter((row) => row.table_name === 'orders.sales_order'),
    ).toHaveLength(1);

    // Remove the first line and change the second in one save.
    const secondLine = linesAfterSave[1];
    if (!secondLine) throw new Error('Missing second line');
    const second = await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: secondLine.id,
            variantId: jeans.output.variantId,
            quantity: 2,
          },
        ],
      }),
    );
    const [afterSecond] = await orderRows(id);
    expect(afterSecond?.revision).toBe(3);
    expect(Number(afterSecond?.total)).toBe(200_000);
    expect(await lineRows(id, orderId)).toHaveLength(1);
    const secondJournal = (await auditRows(id, second.runId)).filter(
      (row) => row.table_name === 'orders.order_line',
    );
    expect(secondJournal.map((row) => row.op)).toEqual(['delete', 'update']);

    // Undo brings the removed line back with its id and the changed line back.
    expect(await undo(id, second.runId)).toMatchObject({ status: 'applied' });
    const [afterUndo] = await orderRows(id);
    expect(afterUndo?.revision).toBe(4);
    expect(Number(afterUndo?.subtotal)).toBe(550_000);
    expect(Number(afterUndo?.total)).toBe(550_000);
    const restored = await lineRows(id, orderId);
    expect(restored).toHaveLength(2);
    expect(restored[0]).toMatchObject({
      id: firstLine.id,
      variant_id: shirt.output.variantId,
      quantity: 3,
      position: 0,
    });
    expect(Number(restored[0]?.amount)).toBe(450_000);
    expect(restored[1]).toMatchObject({
      id: secondLine.id,
      variant_id: jeans.output.variantId,
      quantity: 1,
      position: 1,
    });
    expect(Number(restored[1]?.amount)).toBe(100_000);
  });

  it('refuses undoing an edit after the order changed again', async () => {
    const id = await workspace();
    const shirt = await createProduct(id);
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 1 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, orderId);
    if (!line) throw new Error('Missing line');
    const first = await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 2,
          },
        ],
      }),
    );
    await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 3,
          },
        ],
      }),
    );
    await rejected(undo(id, first.runId), 'command.undo_conflict');
    const [row] = await orderRows(id);
    expect(row?.revision).toBe(3);
    expect((await lineRows(id, orderId))[0]?.quantity).toBe(3);
  });

  it('keeps a stopped variant line but blocks raising its quantity', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, { name: 'Áo thun basic' });
    const jeans = await createProduct(id, { name: 'Quần jean' });
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 2 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, orderId);
    if (!line) throw new Error('Missing line');
    expect(
      await run(id, 'catalog.update_variant', {
        variantId: shirt.output.variantId,
        status: 'stopped',
      }),
    ).toMatchObject({ status: 'applied' });

    // Keeping the stopped variant's line unchanged is fine while adding another.
    await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 2,
          },
          { variantId: jeans.output.variantId, quantity: 1 },
        ],
      }),
    );
    expect(await lineRows(id, orderId)).toHaveLength(2);
    expect(Number((await orderRows(id))[0]?.total)).toBe(450_000);

    const lines = await lineRows(id, orderId);
    const jeansLine = lines.find(
      (row) => row.variant_id === jeans.output.variantId,
    );
    if (!jeansLine) throw new Error('Missing jeans line');
    const increase = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 3,
          },
          {
            lineId: jeansLine.id,
            variantId: jeans.output.variantId,
            quantity: 1,
          },
        ],
      }),
      'orders.stopped',
    );
    expect(increase).toMatchObject({
      details: { field: 'lines.0.variantId' },
    });
    expect(
      (await lineRows(id, orderId)).find((row) => row.id === line.id)?.quantity,
    ).toBe(2);
  });

  it('rejects unknown line ids, duplicate ids, missing orders and locked status', async () => {
    const id = await workspace();
    const shirt = await createProduct(id);
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 1 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, orderId);
    if (!line) throw new Error('Missing line');

    const unknown = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: crypto.randomUUID(),
            variantId: shirt.output.variantId,
            quantity: 1,
          },
        ],
      }),
      'orders.line_invalid',
    );
    expect(unknown).toMatchObject({
      details: { paths: ['lines.0.lineId'] },
    });
    const duplicate = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 1,
          },
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 1,
          },
        ],
      }),
      'orders.line_invalid',
    );
    expect(duplicate).toMatchObject({
      details: { paths: ['lines.1.lineId'] },
    });
    await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId: crypto.randomUUID(),
        note: 'Không có',
      }),
      'orders.order_not_found',
    );

    await setOrderStatus(id, orderId, 'confirmed');
    await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 2,
          },
        ],
      }),
      'orders.status_locked',
    );
    const [row] = await orderRows(id);
    expect(row?.status).toBe('confirmed');
    expect(row?.revision).toBe(1);
    expect((await lineRows(id, orderId))[0]?.quantity).toBe(1);
  });

  it('writes nothing when the edit changes nothing', async () => {
    const id = await workspace();
    const shirt = await createProduct(id);
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 1 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, orderId);
    if (!line) throw new Error('Missing line');
    const same = await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 1,
          },
        ],
      }),
    );
    expect(same.output).toEqual({ orderId, snapshotId: null });
    expect(await auditRows(id, same.runId)).toEqual([]);
    const empty = await applied(
      run(id, ordersCommandNames.updateOrder, { orderId }),
    );
    expect(empty.output).toEqual({ orderId, snapshotId: null });
    expect(await auditRows(id, empty.runId)).toEqual([]);
    expect((await orderRows(id))[0]?.revision).toBe(1);
  });

  it('rejects a negative unitPrice per line without writing', async () => {
    const id = await workspace();
    const shirt = await createProduct(id);
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 1 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, orderId);
    if (!line) throw new Error('Missing line');
    const ordersBefore = await orderRows(id);
    const linesBefore = await lineRows(id, orderId);

    const result = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: shirt.output.variantId,
            quantity: 1,
            unitPrice: -1,
          },
        ],
      }),
      'command.invalid_input',
    );
    expect(result).toMatchObject({
      details: {
        paths: ['lines.0.unitPrice'],
        fieldCodes: {
          lines: 'orders.error.price',
          'lines.0.unitPrice': 'orders.error.price',
        },
      },
    });
    expect(await orderRows(id)).toEqual(ordersBefore);
    expect(await lineRows(id, orderId)).toEqual(linesBefore);
    expect((await orderRows(id))[0]?.revision).toBe(1);
  });

  it('keeps the note out of the journal and restores it on undo', async () => {
    const id = await workspace();
    const shirt = await createProduct(id);
    const note = 'Giao buổi trưa, gọi trước 0912345678';
    const nextNote = 'Khách quen, giao sau 3 giờ chiều 0987654321';
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        note,
        lines: [{ variantId: shirt.output.variantId, quantity: 1 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    expect((await orderRows(id))[0]?.note).toBe(note);
    expect(await noteOccurrences(id, note)).toEqual({
      audit: 0,
      run: 0,
      outbox: 0,
    });

    const saved = await applied(
      run(id, ordersCommandNames.updateOrder, { orderId, note: nextNote }),
    );
    const snapshotId = (saved.output as { snapshotId: string | null })
      .snapshotId;
    expect(snapshotId).toEqual(expect.any(String));
    const [changed] = await orderRows(id);
    expect(changed?.note).toBe(nextNote);
    expect(changed?.revision).toBe(2);
    expect(await noteOccurrences(id, note)).toEqual({
      audit: 0,
      run: 0,
      outbox: 0,
    });
    expect(await noteOccurrences(id, nextNote)).toEqual({
      audit: 0,
      run: 0,
      outbox: 0,
    });

    expect(await undo(id, saved.runId)).toMatchObject({ status: 'applied' });
    const [restored] = await orderRows(id);
    expect(restored?.note).toBe(note);
    expect(restored?.revision).toBe(3);
    const [savedNote] = (
      await sql<{ note: string | null }>`select note from orders.order_snapshot
        where workspace_id=${id} and id=${snapshotId}`.execute(admin)
    ).rows;
    expect(savedNote?.note).toBe(note);

    // A blank note clears the field and undo brings the old note back.
    const cleared = await applied(
      run(id, ordersCommandNames.updateOrder, { orderId, note: '   ' }),
    );
    expect(
      (cleared.output as { snapshotId: string | null }).snapshotId,
    ).toEqual(expect.any(String));
    expect((await orderRows(id))[0]?.note).toBeNull();
    expect(await undo(id, cleared.runId)).toMatchObject({ status: 'applied' });
    expect((await orderRows(id))[0]?.note).toBe(note);

    await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        note: 'x'.repeat(2001),
      }),
      'command.invalid_input',
    );
  });
});

describe('orders.quote_order (K01-S06-T03)', () => {
  it('matches the saved order, reports issues per line and writes nothing', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, {
      name: 'Áo thun basic',
      price: 150_000,
      cost: 80_000,
    });
    const jeans = await createProduct(id, {
      name: 'Quần jean',
      price: 100_000,
      cost: 60_000,
    });
    const lines = [
      { variantId: shirt.output.variantId, quantity: 2 },
      { variantId: jeans.output.variantId, quantity: 1, unitPrice: 90_000 },
    ];
    const before = await writeCounts(id);
    const quote = await quoted(id, { lines });
    expect(await writeCounts(id)).toEqual(before);
    expect(quote.values).toEqual({
      subtotal: 390_000,
      discount_amount: 0,
      total: 390_000,
    });
    expect(quote.issues).toEqual([]);
    expect(quote.lines).toHaveLength(2);
    expect(quote.lines[0]).toEqual({
      values: {
        item_name: 'Áo thun basic',
        sku: shirt.input.sku,
        amount: 300_000,
      },
      defaults: { unitPrice: 150_000 },
    });
    expect(quote.lines[1]).toEqual({
      values: {
        item_name: 'Quần jean',
        sku: jeans.input.sku,
        amount: 90_000,
      },
    });
    expect(JSON.stringify(quote)).not.toContain('cost');
    expect(JSON.stringify(quote)).not.toContain('80000');

    const created = await applied(
      run(id, ordersCommandNames.createOrder, { lines }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [savedOrder] = await orderRows(id);
    expect(Number(savedOrder?.total)).toBe(quote.values.total);
    const savedLines = await lineRows(id, orderId);
    expect(savedLines.map((row) => Number(row.amount))).toEqual(
      quote.lines.map((line) => line.values.amount),
    );
    expect(savedLines.map((row) => row.item_name)).toEqual(
      quote.lines.map((line) => line.values.item_name),
    );

    // Editing quote uses the stored line names and prices the same way.
    const editLines = [
      {
        lineId: savedLines[0]?.id,
        variantId: shirt.output.variantId,
        quantity: 3,
      },
      {
        lineId: savedLines[1]?.id,
        variantId: jeans.output.variantId,
        quantity: 2,
      },
    ];
    const editedQuote = await quoted(id, { orderId, lines: editLines });
    expect(editedQuote.values).toEqual({
      subtotal: 630_000,
      discount_amount: 0,
      total: 630_000,
    });
    await applied(
      run(id, ordersCommandNames.updateOrder, { orderId, lines: editLines }),
    );
    const [edited] = await orderRows(id);
    expect(Number(edited?.total)).toBe(editedQuote.values.total);
    const editedLines = await lineRows(id, orderId);
    expect(editedLines.map((row) => Number(row.amount))).toEqual(
      editedQuote.lines.map((line) => line.values.amount),
    );
    expect(editedLines.map((row) => row.item_name)).toEqual(
      editedQuote.lines.map((line) => line.values.item_name),
    );

    const bad = await quoted(id, {
      lines: [
        {
          variantId: shirt.output.variantId,
          quantity: 0,
          unitPrice: 150_000,
        },
        { variantId: jeans.output.variantId, quantity: 1, unitPrice: -5 },
        { lineId: crypto.randomUUID(), quantity: 1 },
      ],
    });
    expect(bad.issues).toEqual(
      expect.arrayContaining([
        { code: 'orders.qty', field: 'lines.0.quantity' },
        { code: 'orders.price', field: 'lines.1.unitPrice' },
        { code: 'orders.line_invalid', field: 'lines.2.lineId' },
      ]),
    );

    const stopped = await createProduct(id, {
      name: 'Mũ lưỡi trai',
      price: 50_000,
    });
    await applied(
      run(id, 'catalog.update_product', {
        productId: stopped.output.productId,
        status: 'stopped',
      }),
    );
    const stoppedQuote = await quoted(id, {
      lines: [{ variantId: stopped.output.variantId, quantity: 1 }],
    });
    expect(stoppedQuote.issues).toEqual([
      { code: 'orders.stopped', field: 'lines.0.variantId' },
    ]);
    expect((await quoted(id, { orderId: crypto.randomUUID() })).issues).toEqual(
      [{ code: 'orders.order_not_found', field: 'orderId' }],
    );
  });
});

describe('orders.pick_variants (K01-S06-T03)', () => {
  it('shows selling variants with stock and hides stock without inventory.view', async () => {
    const id = await workspace();
    const tracked = await createProduct(id, {
      name: 'Áo thun',
      price: 150_000,
      cost: 80_000,
      sku: 'AT-01',
    });
    expect(
      await run(id, inventoryCommandNames.setOpeningStock, {
        variantId: tracked.output.variantId,
        quantity: 10,
      }),
    ).toMatchObject({ status: 'applied' });
    await createProduct(id, {
      name: 'Túi vải',
      price: 50_000,
      sku: 'TV-01',
      trackStock: false,
    });
    await createProduct(id, {
      name: 'Quần jean',
      price: 200_000,
      sku: 'QJ-01',
    });
    const stopped = await createProduct(id, {
      name: 'Mũ lưỡi trai',
      price: 30_000,
      sku: 'MU-01',
    });
    await applied(
      run(id, 'catalog.update_product', {
        productId: stopped.output.productId,
        status: 'stopped',
      }),
    );

    const page = await picked(id);
    const byTitle = new Map(page.items.map((item) => [item.title, item]));
    expect([...byTitle.keys()].sort()).toEqual(
      ['Áo thun', 'Quần jean', 'Túi vải'].sort(),
    );
    expect(byTitle.get('Mũ lưỡi trai')).toBeUndefined();
    expect(byTitle.get('Áo thun')?.values).toEqual({
      sku: 'AT-01',
      price: 150_000,
      available: 10,
      stock: 'ok',
    });
    expect(byTitle.get('Túi vải')?.values).toEqual({
      sku: 'TV-01',
      price: 50_000,
      available: null,
      stock: null,
    });
    expect(byTitle.get('Quần jean')?.values).toEqual({
      sku: 'QJ-01',
      price: 200_000,
      available: 0,
      stock: 'out',
    });
    expect(JSON.stringify(page)).not.toContain('cost');
    expect(JSON.stringify(page)).not.toContain('80000');

    const searched = await picked(id, { q: 'thun' });
    expect(searched.items.map((item) => item.title)).toEqual(['Áo thun']);

    const owner = await actor(id);
    expect(owner.permissions.has(inventoryPermissions.view)).toBe(true);
    const noStockPermission: UserActor = {
      ...owner,
      permissions: new Set(owner.permissions),
    };
    noStockPermission.permissions.delete(inventoryPermissions.view);
    const hidden = await picked(id, {}, noStockPermission);
    expect(hidden.items).toHaveLength(3);
    for (const item of hidden.items) {
      expect(item.values.available).toBeNull();
      expect(item.values.stock).toBeNull();
    }
    expect(hidden.items.map((item) => item.title)).not.toContain(
      'Mũ lưỡi trai',
    );
  });
});
