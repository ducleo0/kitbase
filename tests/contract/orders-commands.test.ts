// K01-S06-T02: orders create_order and revert_order_creation on real Postgres
// (ADR-026 §3.3, §4, §6.1, AC1–AC8, AC11).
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
import {
  catalogCommandNames,
  catalogPermissions,
  catalogRejections,
} from '../../packages/modules/catalog/src/contract.js';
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
  id: 'orders_shop',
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
const staffId = crypto.randomUUID();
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
    deployment: { registry, build: 'orders-commands-test', actor: 'test' },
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
      version: shopKit.version,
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
function productInput(overrides: { name?: string; price?: number } = {}) {
  return {
    name: overrides.name ?? 'Áo thun basic',
    price: overrides.price ?? 150_000,
    cost: 80_000,
    sku: `AT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    barcode: `893${crypto
      .randomUUID()
      .replace(/\D/g, '')
      .padEnd(10, '0')
      .slice(0, 10)}`,
  };
}
async function createProduct(
  id: string,
  overrides: { name?: string; price?: number } = {},
) {
  const input = productInput(overrides);
  const { runId, output } = await applied(
    run(id, catalogCommandNames.createProduct, input),
  );
  return {
    runId,
    input,
    output: output as { productId: string; variantId: string },
  };
}
async function setOptions(
  id: string,
  productId: string,
  options: Array<{ name: string; values: string[] }>,
) {
  const { output } = await applied(
    run(id, catalogCommandNames.setProductOptions, { productId, options }),
  );
  return output as {
    productId: string;
    snapshotId: string;
    variantIds: string[];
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
  channel: string | null;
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
    await sql<OrderRow>`select id, code, status, payment, buyer, channel,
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
async function outboxEvents(workspaceId: string, runId: string) {
  return (
    await sql<{
      type: string;
      payload: unknown;
    }>`select type, payload from platform.outbox_event
      where workspace_id=${workspaceId} and command_run_id=${runId}
      order by type, event_id`.execute(admin)
  ).rows;
}
async function stockCounts(workspaceId: string) {
  return (
    await sql<{
      levels: number;
      movements: number;
    }>`select
      (select count(*) from inventory.stock_level where workspace_id=${workspaceId})::int as levels,
      (select count(*) from inventory.stock_movement where workspace_id=${workspaceId})::int as movements`.execute(
      admin,
    )
  ).rows[0];
}
async function rejected(result: Promise<ApplyResult>, code: string) {
  const done = await result;
  expect(done).toMatchObject({ status: 'rejected', code });
  return done;
}

describe('orders create and undo (K01-S06)', () => {
  it('creates an order with lines, total, snapshot, audit and event (AC1, AC6, AC7)', async () => {
    const id = await workspace();
    const shirt = await createProduct(id, { name: 'Áo thun basic' });
    const jeans = await createProduct(id, {
      name: 'Quần jean',
      price: 150_000,
    });
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [
          { variantId: shirt.output.variantId, quantity: 2 },
          { variantId: jeans.output.variantId, quantity: 1 },
        ],
      }),
    );
    const output = created.output as { orderId: string; code: string };
    expect(output.orderId).toEqual(expect.any(String));
    expect(output.code).toBe('DH000001');
    const [order] = await orderRows(id);
    expect(order).toMatchObject({
      id: output.orderId,
      code: 'DH000001',
      status: 'new',
      payment: 'unpaid',
      buyer: 'walk_in',
      channel: null,
      revision: 1,
    });
    expect(Number(order?.subtotal)).toBe(450_000);
    expect(Number(order?.total)).toBe(450_000);
    expect(order?.placed_at).toBeInstanceOf(Date);

    const lines = await lineRows(id, output.orderId);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      variant_id: shirt.output.variantId,
      item_name: 'Áo thun basic',
      sku: shirt.input.sku,
      quantity: 2,
      position: 0,
    });
    expect(Number(lines[0]?.unit_price)).toBe(150_000);
    expect(Number(lines[0]?.amount)).toBe(300_000);
    expect(lines[1]).toMatchObject({
      variant_id: jeans.output.variantId,
      item_name: 'Quần jean',
      sku: jeans.input.sku,
      quantity: 1,
      position: 1,
    });
    expect(Number(lines[1]?.unit_price)).toBe(150_000);
    expect(Number(lines[1]?.amount)).toBe(150_000);

    const audit = await auditRows(id, created.runId);
    expect(audit).toHaveLength(3);
    const headerAudit = audit.find(
      (row) => row.table_name === 'orders.sales_order',
    );
    expect(headerAudit?.op).toBe('insert');
    expect(headerAudit?.after).toMatchObject({
      code: 'DH000001',
      status: 'new',
      payment: 'unpaid',
      buyer: 'walk_in',
    });
    expect(Number(headerAudit?.after?.total)).toBe(450_000);
    expect(
      audit
        .filter((row) => row.table_name === 'orders.order_line')
        .map((row) => row.op),
    ).toEqual(['insert', 'insert']);
    expect(await outboxEvents(id, created.runId)).toEqual([
      { type: 'orders.order_created', payload: { orderId: output.orderId } },
    ]);
    expect(await stockCounts(id)).toEqual({ levels: 0, movements: 0 });

    const second = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: shirt.output.variantId, quantity: 1 }],
      }),
    );
    expect(second.output).toMatchObject({ code: 'DH000002' });
  });

  it('does not consume a number on dry run', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const draft = await bus.dryRun(
      batch(id, await actor(id), [
        {
          name: ordersCommandNames.createOrder,
          input: {
            lines: [{ variantId: product.output.variantId, quantity: 1 }],
          },
        },
      ]),
    );
    expect(draft.status).toBe('draft');
    if (draft.status === 'draft')
      expect(draft.preview.results[0]).toMatchObject({
        ok: true,
        output: { code: 'DH000001' },
      });
    expect(await orderRows(id)).toEqual([]);
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 1 }],
      }),
    );
    expect(created.output).toMatchObject({ code: 'DH000001' });
  });

  it('gives two concurrent orders different codes (AC6)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const input = {
      lines: [{ variantId: product.output.variantId, quantity: 1 }],
    };
    const [first, second] = await Promise.all([
      run(id, ordersCommandNames.createOrder, input),
      run(id, ordersCommandNames.createOrder, input),
    ]);
    expect(first.status).toBe('applied');
    expect(second.status).toBe('applied');
    const codes = [first, second]
      .map((result) =>
        result.status === 'applied'
          ? (result.outputs[0] as { code: string }).code
          : '',
      )
      .sort();
    expect(codes).toEqual(['DH000001', 'DH000002']);
  });

  it('snapshots name and price and allows a manual price', async () => {
    const id = await workspace();
    const product = await createProduct(id, { name: 'Áo thun basic' });
    const first = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 2 }],
      }),
    );
    const firstOrderId = (first.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, firstOrderId);
    expect(line).toMatchObject({
      item_name: 'Áo thun basic',
      sku: product.input.sku,
      quantity: 2,
    });
    expect(Number(line?.unit_price)).toBe(150_000);

    expect(
      await run(id, catalogCommandNames.updateProduct, {
        productId: product.output.productId,
        price: 170_000,
      }),
    ).toMatchObject({ status: 'applied' });
    const [kept] = await lineRows(id, firstOrderId);
    expect(kept?.item_name).toBe('Áo thun basic');
    expect(Number(kept?.unit_price)).toBe(150_000);
    expect(Number(kept?.amount)).toBe(300_000);

    const second = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 1 }],
      }),
    );
    const [secondLine] = await lineRows(
      id,
      (second.output as { orderId: string }).orderId,
    );
    expect(Number(secondLine?.unit_price)).toBe(170_000);

    const manual = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [
          {
            variantId: product.output.variantId,
            quantity: 2,
            unitPrice: 140_000,
          },
        ],
      }),
    );
    const manualOrderId = (manual.output as { orderId: string }).orderId;
    const [manualLine] = await lineRows(id, manualOrderId);
    expect(Number(manualLine?.unit_price)).toBe(140_000);
    expect(Number(manualLine?.amount)).toBe(280_000);
    const manualOrder = (await orderRows(id)).find(
      (row) => row.id === manualOrderId,
    );
    expect(Number(manualOrder?.subtotal)).toBe(280_000);
    expect(Number(manualOrder?.total)).toBe(280_000);

    const before = await orderRows(id);
    await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines: [
          {
            variantId: product.output.variantId,
            quantity: 1,
            unitPrice: -1,
          },
        ],
      }),
      'command.invalid_input',
    );
    expect(await orderRows(id)).toHaveLength(before.length);
  });

  it('rejects missing lines, bad quantities, stopped variants and foreign variants without writing (AC4)', async () => {
    const id = await workspace();
    const active = await createProduct(id, { name: 'Áo thun basic' });
    const toStop = await createProduct(id, { name: 'Quần jean' });
    const stopProduct = await createProduct(id, { name: 'Mũ lưỡi trai' });
    const other = await workspace();
    const foreign = await createProduct(other, { name: 'Áo khoác' });

    await rejected(
      run(id, ordersCommandNames.createOrder, { lines: [] }),
      'command.invalid_input',
    );
    for (const quantity of [0, -1, 1.5]) {
      await rejected(
        run(id, ordersCommandNames.createOrder, {
          lines: [{ variantId: active.output.variantId, quantity }],
        }),
        'command.invalid_input',
      );
    }
    expect(
      await run(id, catalogCommandNames.updateVariant, {
        variantId: toStop.output.variantId,
        status: 'stopped',
      }),
    ).toMatchObject({ status: 'applied' });
    await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: toStop.output.variantId, quantity: 1 }],
      }),
      'orders.stopped',
    );
    expect(
      await run(id, catalogCommandNames.updateProduct, {
        productId: stopProduct.output.productId,
        status: 'stopped',
      }),
    ).toMatchObject({ status: 'applied' });
    await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: stopProduct.output.variantId, quantity: 1 }],
      }),
      'orders.stopped',
    );
    await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: foreign.output.variantId, quantity: 1 }],
      }),
      'orders.line_invalid',
    );
    expect(await orderRows(id)).toEqual([]);
    expect(await lineRows(id)).toEqual([]);
  });

  it('leaves stock levels and movements untouched (AC7)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    expect(
      await run(id, inventoryCommandNames.setOpeningStock, {
        variantId: product.output.variantId,
        quantity: 5,
      }),
    ).toMatchObject({ status: 'applied' });
    const before = await stockCounts(id);
    expect(before).toEqual({ levels: 1, movements: 1 });
    expect(
      await run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 2 }],
      }),
    ).toMatchObject({ status: 'applied' });
    expect(await stockCounts(id)).toEqual(before);
    const level = (
      await sql<{
        on_hand: number;
        reserved: number;
      }>`select on_hand, reserved from inventory.stock_level
        where workspace_id=${id} and variant_id=${product.output.variantId}`.execute(
        admin,
      )
    ).rows[0];
    expect(level).toEqual({ on_hand: 5, reserved: 0 });
  });

  it('undoes creation and never reuses the code (AC8)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 1 }],
      }),
    );
    expect(created.output).toMatchObject({ code: 'DH000001' });
    expect(await undo(id, created.runId)).toMatchObject({ status: 'applied' });
    expect(await orderRows(id)).toEqual([]);
    expect(await lineRows(id)).toEqual([]);
    const next = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 1 }],
      }),
    );
    expect(next.output).toMatchObject({ code: 'DH000002' });
  });

  it('blocks removing a variant that an order line uses (AC8)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variants = await setOptions(id, product.output.productId, [
      { name: 'Màu', values: ['Đen', 'Trắng'] },
    ]);
    const orderedVariant = variants.variantIds[0];
    if (!orderedVariant) throw new Error('Missing variant');
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: orderedVariant, quantity: 1 }],
      }),
    );
    expect(created.output).toMatchObject({ code: 'DH000001' });
    await rejected(
      run(id, catalogCommandNames.removeVariant, {
        variantId: orderedVariant,
      }),
      catalogRejections.variantInUse,
    );
    const variant = (
      await sql<{ count: number }>`select count(*)::int as count
        from catalog.variant where workspace_id=${id} and id=${orderedVariant}`.execute(
        admin,
      )
    ).rows[0];
    expect(variant?.count).toBe(1);
  });

  it('keeps orders inside their workspace and refuses staff without orders.edit', async () => {
    const a = await workspace();
    const b = await workspace();
    const product = await createProduct(a);
    const created = await applied(
      run(a, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.output.variantId, quantity: 1 }],
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;

    const listForB = await read(b, ordersQueryNames.searchOrders);
    expect(listForB.ok).toBe(true);
    if (listForB.ok)
      expect((listForB.data as { items: unknown[] }).items).toEqual([]);
    const linesForB = await read(b, ordersQueryNames.listLines, {
      filter: { order_id: { eq: orderId } },
    });
    expect(linesForB.ok).toBe(true);
    if (linesForB.ok)
      expect((linesForB.data as { items: unknown[] }).items).toEqual([]);

    const clerk = await staff(a);
    expect(clerk.permissions.has(ordersPermissions.view)).toBe(true);
    expect(clerk.permissions.has(ordersPermissions.edit)).toBe(false);
    await rejected(
      run(
        a,
        ordersCommandNames.createOrder,
        {
          lines: [{ variantId: product.output.variantId, quantity: 1 }],
        },
        clerk,
      ),
      'workspace.forbidden',
    );
    expect(await orderRows(a)).toHaveLength(1);
    const listForStaff = await read(
      a,
      ordersQueryNames.searchOrders,
      {},
      clerk,
    );
    expect(listForStaff.ok).toBe(true);
    if (listForStaff.ok)
      expect((listForStaff.data as { items: unknown[] }).items).toHaveLength(1);
  });
});
