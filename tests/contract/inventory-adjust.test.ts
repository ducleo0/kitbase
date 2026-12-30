// K01-S05-T02: stock count and add/subtract commands with their admin forms
// through the command layer on real Postgres (ADR-026 §2.2, §3.1, §3.3, §5).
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
  inventoryRejections,
  moveStockInput,
  moveStockOutput,
  type MoveStockInput,
  type MoveStockOutput,
  type StockAdjustOutput,
} from '../../packages/modules/inventory/src/contract.js';
import type { DB as InventoryDB } from '../../packages/modules/inventory/src/database.js';
import {
  defineCommand,
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

// move_stock is internal and only runs nested; this fixture is its caller.
const callMoveStock = defineCommand<
  MoveStockInput,
  MoveStockOutput,
  InventoryDB
>({
  name: 'inventory_adjust_test.call_move_stock',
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

const shopKit = defineKit({
  id: 'inventory_adjust_shop',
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
    deployment: { registry, build: 'inventory-adjust-test', actor: 'test' },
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
function productInput() {
  return {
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
}
async function createProduct(id: string) {
  const input = productInput();
  const { output } = await applied(run(id, 'catalog.create_product', input));
  return { input, output: output as { productId: string; variantId: string } };
}
async function undo(id: string, runId: string) {
  const draft = await bus.undo(id, await actor(id), runId);
  if (!('id' in draft)) return draft;
  return bus.applyChangeSet(id, await actor(id), draft.id);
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
interface StockLevelRow {
  variant_id: string;
  on_hand: number;
  reserved: number;
  available: number;
  revision: number;
}
interface StockMovementRow {
  id: string;
  stock_level_id: string;
  variant_id: string;
  on_hand_delta: number;
  reserved_delta: number;
  on_hand_after: number;
  reserved_after: number;
  reason: string;
  source_entity: string | null;
  source_id: string | null;
  reverses_movement_id: string | null;
  note: string | null;
  actor_member_id: string | null;
  created_at: Date;
}
async function stockLevel(workspaceId: string, variantId: string) {
  return (
    await sql<StockLevelRow>`select variant_id, on_hand, reserved, available,
        revision from inventory.stock_level
      where workspace_id=${workspaceId} and variant_id=${variantId}`.execute(
      admin,
    )
  ).rows[0];
}
async function ledger(workspaceId: string) {
  return (
    await sql<StockMovementRow>`select * from inventory.stock_movement
      where workspace_id=${workspaceId} order by created_at, id`.execute(admin)
  ).rows;
}
async function ledgerEvents(workspaceId: string, runId: string) {
  return (
    await sql<{
      type: string;
      payload: unknown;
    }>`select type, payload from platform.outbox_event
      where workspace_id=${workspaceId} and command_run_id=${runId}
      order by type`.execute(admin)
  ).rows;
}
async function journal(workspaceId: string) {
  const row = (
    await sql<{
      audit: number;
      appliedItems: number;
      ledger: number;
    }>`select
      (select count(*) from platform.audit_change
        where workspace_id=${workspaceId})::int as audit,
      (select count(*) from platform.command_run_item
        where workspace_id=${workspaceId} and status='applied')::int as "appliedItems",
      (select count(*) from inventory.stock_movement
        where workspace_id=${workspaceId})::int as ledger`.execute(admin)
  ).rows[0];
  if (!row) throw new Error('Missing journal counts');
  return row;
}
async function assertLedgerInvariant(workspaceId: string) {
  const rows = (
    await sql<{
      variant_id: string;
      on_hand: number;
      reserved: number;
      on_hand_sum: number;
      reserved_sum: number;
    }>`select s.variant_id, s.on_hand, s.reserved,
        coalesce(sum(m.on_hand_delta), 0)::int as on_hand_sum,
        coalesce(sum(m.reserved_delta), 0)::int as reserved_sum
      from inventory.stock_level s
      left join inventory.stock_movement m
        on m.workspace_id = s.workspace_id and m.variant_id = s.variant_id
      where s.workspace_id = ${workspaceId}
      group by s.variant_id, s.on_hand, s.reserved
      order by s.variant_id`.execute(admin)
  ).rows;
  for (const row of rows) {
    expect(row.on_hand, `on_hand of ${row.variant_id}`).toBe(row.on_hand_sum);
    expect(row.reserved, `reserved of ${row.variant_id}`).toBe(
      row.reserved_sum,
    );
  }
}

describe('inventory count and adjust commands', () => {
  it('counts stock against the locked balance and rejects a count with no difference', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const memberId = await ownerMemberId(id);
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );

    const counted = await applied(
      run(id, inventoryCommandNames.countStock, {
        variantId,
        counted: 9,
        reason: 'lost',
        note: '  Kiểm lại kệ A  ',
      }),
    );
    expect(counted.output).toMatchObject({
      variantId,
      onHand: 9,
      reserved: 0,
      available: 9,
      change: -1,
      negative: false,
    });
    expect((counted.output as StockAdjustOutput).movementId).toEqual(
      expect.any(String),
    );
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 9,
      reserved: 0,
      available: 9,
      revision: 1,
    });
    const rows = await ledger(id);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      id: (counted.output as StockAdjustOutput).movementId,
      variant_id: variantId,
      on_hand_delta: -1,
      reserved_delta: 0,
      on_hand_after: 9,
      reserved_after: 0,
      reason: 'lost',
      source_entity: null,
      source_id: null,
      reverses_movement_id: null,
      note: 'Kiểm lại kệ A',
      actor_member_id: memberId,
    });
    expect(await ledgerEvents(id, counted.runId)).toEqual([
      {
        type: 'inventory.stock_changed',
        payload: {
          variantId,
          onHandDelta: -1,
          reservedDelta: 0,
          onHand: 9,
          reserved: 0,
          reason: 'lost',
          source: null,
        },
      },
    ]);
    await assertLedgerInvariant(id);

    const before = await journal(id);
    expect(
      await run(id, inventoryCommandNames.countStock, {
        variantId,
        counted: 9,
        reason: 'stocktake',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.noDiff,
      details: { paths: ['counted'] },
    });
    expect(await journal(id)).toEqual(before);
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 9,
      reserved: 0,
      available: 9,
    });
  });

  it('adjusts stock by delta with reasons, notes and validation', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const memberId = await ownerMemberId(id);
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );

    const damaged = await applied(
      run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: -2,
        reason: 'damaged',
      }),
    );
    expect(damaged.output).toMatchObject({
      variantId,
      onHand: 8,
      reserved: 0,
      available: 8,
      change: -2,
      negative: false,
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 8,
      reserved: 0,
      available: 8,
    });
    let rows = await ledger(id);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      id: (damaged.output as StockAdjustOutput).movementId,
      on_hand_delta: -2,
      reserved_delta: 0,
      on_hand_after: 8,
      reserved_after: 0,
      reason: 'damaged',
      note: null,
      source_entity: null,
      source_id: null,
      actor_member_id: memberId,
    });

    const found = await applied(
      run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: 1,
        reason: 'other',
        note: '  Tìm thấy thêm  ',
      }),
    );
    expect(found.output).toMatchObject({
      onHand: 9,
      reserved: 0,
      available: 9,
      change: 1,
      negative: false,
    });
    rows = await ledger(id);
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      on_hand_delta: 1,
      reason: 'other',
      note: 'Tìm thấy thêm',
    });
    await assertLedgerInvariant(id);

    // Reason "other" requires a non-blank note, for both commands.
    for (const input of [
      { delta: 1, reason: 'other' },
      { delta: 1, reason: 'other', note: '   ' },
    ]) {
      expect(
        await run(id, inventoryCommandNames.adjustStock, {
          variantId,
          ...input,
        }),
      ).toMatchObject({
        status: 'rejected',
        code: 'orders.error.reason_note',
        details: { paths: ['note'] },
      });
    }
    for (const input of [
      { counted: 5, reason: 'other' },
      { counted: 5, reason: 'other', note: '   ' },
    ]) {
      expect(
        await run(id, inventoryCommandNames.countStock, {
          variantId,
          ...input,
        }),
      ).toMatchObject({
        status: 'rejected',
        code: 'orders.error.reason_note',
        details: { paths: ['note'] },
      });
    }

    expect(
      await run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: 0,
        reason: 'lost',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.errorDelta,
      details: { paths: ['delta'] },
    });

    for (const counted of [-1, 1.5]) {
      expect(
        await run(id, inventoryCommandNames.countStock, {
          variantId,
          counted,
          reason: 'lost',
        }),
      ).toMatchObject({ status: 'rejected', code: 'command.invalid_input' });
    }
    expect(await ledger(id)).toHaveLength(3);
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 9,
      reserved: 0,
      available: 9,
    });
  });

  it('allows a count below reserved stock and reports negative availability', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );
    await applied(
      runMoveStock(id, {
        reason: 'reserve',
        source: null,
        check: 'none',
        lines: [{ variantId, onHandDelta: 0, reservedDelta: 3 }],
      }),
    );
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 10,
      reserved: 3,
      available: 7,
    });

    const counted = await applied(
      run(id, inventoryCommandNames.countStock, {
        variantId,
        counted: 2,
        reason: 'stocktake',
      }),
    );
    expect(counted.output).toMatchObject({
      variantId,
      onHand: 2,
      reserved: 3,
      available: -1,
      change: -8,
      negative: true,
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 2,
      reserved: 3,
      available: -1,
    });
    const rows = await ledger(id);
    expect(rows[rows.length - 1]).toMatchObject({
      on_hand_delta: -8,
      reserved_delta: 0,
      on_hand_after: 2,
      reserved_after: 3,
      reason: 'stocktake',
    });
    expect(await ledgerEvents(id, counted.runId)).toEqual([
      {
        type: 'inventory.stock_changed',
        payload: {
          variantId,
          onHandDelta: -8,
          reservedDelta: 0,
          onHand: 2,
          reserved: 3,
          reason: 'stocktake',
          source: null,
        },
      },
    ]);
    await assertLedgerInvariant(id);
  });

  it('undoes count and adjust with reversal rows and refuses undo after a later movement', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const memberId = await ownerMemberId(id);
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );

    const counted = await applied(
      run(id, inventoryCommandNames.countStock, {
        variantId,
        counted: 9,
        reason: 'lost',
      }),
    );
    const countMovementId = (counted.output as StockAdjustOutput).movementId;
    expect(await undo(id, counted.runId)).toMatchObject({ status: 'applied' });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 10,
      reserved: 0,
      available: 10,
    });
    let rows = await ledger(id);
    expect(rows).toHaveLength(3);
    const countReversal = rows.find(
      (row) => row.reverses_movement_id === countMovementId,
    );
    expect(countReversal).toMatchObject({
      variant_id: variantId,
      on_hand_delta: 1,
      reserved_delta: 0,
      on_hand_after: 10,
      reserved_after: 0,
      reason: 'lost',
      actor_member_id: memberId,
    });
    await assertLedgerInvariant(id);

    const adjusted = await applied(
      run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: -2,
        reason: 'damaged',
      }),
    );
    const adjustMovementId = (adjusted.output as StockAdjustOutput).movementId;
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 8,
      available: 8,
    });
    expect(await undo(id, adjusted.runId)).toMatchObject({ status: 'applied' });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 10,
      reserved: 0,
      available: 10,
    });
    rows = await ledger(id);
    expect(rows).toHaveLength(5);
    expect(
      rows.find((row) => row.reverses_movement_id === adjustMovementId),
    ).toMatchObject({
      on_hand_delta: 2,
      on_hand_after: 10,
      reserved_after: 0,
      reason: 'damaged',
    });
    await assertLedgerInvariant(id);

    const secondAdjust = await applied(
      run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: -2,
        reason: 'damaged',
      }),
    );
    const secondMovementId = (secondAdjust.output as StockAdjustOutput)
      .movementId;
    await applied(
      run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: 1,
        reason: 'internal',
      }),
    );
    expect(await stockLevel(id, variantId)).toMatchObject({ on_hand: 9 });
    expect(await undo(id, secondAdjust.runId)).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.laterMovementExists,
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 9,
      reserved: 0,
      available: 9,
    });
    rows = await ledger(id);
    expect(rows).toHaveLength(7);
    expect(
      rows.some((row) => row.reverses_movement_id === secondMovementId),
    ).toBe(false);
  });

  it('rejects staff, untracked variants and variants of another workspace', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const clerk = await staff(id);
    expect(clerk.permissions.has(inventoryPermissions.adjust)).toBe(false);
    expect(
      await run(
        id,
        inventoryCommandNames.countStock,
        { variantId, counted: 5, reason: 'lost' },
        clerk,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(
      await run(
        id,
        inventoryCommandNames.adjustStock,
        { variantId, delta: 2, reason: 'lost' },
        clerk,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await stockLevel(id, variantId)).toBeUndefined();
    expect(await ledger(id)).toEqual([]);

    await applied(
      run(id, 'catalog.update_variant', { variantId, trackStock: false }),
    );
    expect(
      await run(id, inventoryCommandNames.countStock, {
        variantId,
        counted: 5,
        reason: 'lost',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.untracked,
      details: { paths: ['variantId'] },
    });
    expect(
      await run(id, inventoryCommandNames.adjustStock, {
        variantId,
        delta: 2,
        reason: 'lost',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.untracked,
      details: { paths: ['variantId'] },
    });
    expect(await stockLevel(id, variantId)).toBeUndefined();
    expect(await ledger(id)).toEqual([]);

    const other = await workspace();
    const otherProduct = await createProduct(other);
    const otherVariant = otherProduct.output.variantId;
    await applied(
      run(other, inventoryCommandNames.setOpeningStock, {
        variantId: otherVariant,
        quantity: 5,
      }),
    );
    expect(
      await run(id, inventoryCommandNames.countStock, {
        variantId: otherVariant,
        counted: 1,
        reason: 'lost',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.variantNotFound,
      details: { paths: ['variantId'] },
    });
    expect(
      await run(id, inventoryCommandNames.adjustStock, {
        variantId: otherVariant,
        delta: -1,
        reason: 'lost',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.variantNotFound,
      details: { paths: ['variantId'] },
    });
    expect(await stockLevel(other, otherVariant)).toMatchObject({
      on_hand: 5,
      reserved: 0,
      available: 5,
    });
    expect(await ledger(other)).toHaveLength(1);
    expect(await ledger(id)).toEqual([]);
  });
});
