// K01-S04-T03: stock write commands (move_stock, set_opening_stock,
// reverse_movements) through the command layer on real Postgres (ADR-026 §2.2,
// §3.1, §3.3, §5).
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
  type StockMovementOutput,
} from '../../packages/modules/inventory/src/contract.js';
import { inventoryManifest } from '../../packages/modules/inventory/src/manifest.js';
import {
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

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
    deployment: { registry, build: 'inventory-stock-test', actor: 'test' },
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
  const { runId, output } = await applied(
    run(id, 'catalog.create_product', input),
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
    run(id, 'catalog.set_product_options', { productId, options }),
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
  id: string;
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
  low_threshold: number;
  revision: number;
  created_at: Date;
  updated_at: Date;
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
    await sql<StockLevelRow>`select * from inventory.stock_level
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

describe('inventory stock commands', () => {
  it('creates the stock row and ledger row on the first opening (AC1)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    expect(await stockLevel(id, variantId)).toBeUndefined();
    expect(await ledger(id)).toEqual([]);
    const memberId = await ownerMemberId(id);
    const opened = await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );
    const output = opened.output as StockMovementOutput;
    expect(output).toMatchObject({
      variantId,
      onHand: 10,
      reserved: 0,
      available: 10,
    });
    expect(output.movementId).toEqual(expect.any(String));

    expect(await stockLevel(id, variantId)).toMatchObject({
      id: variantId,
      variant_id: variantId,
      product_id: product.output.productId,
      sku: product.input.sku,
      barcode: product.input.barcode,
      sale_status: 'active',
      track_stock: true,
      on_hand: 10,
      reserved: 0,
      available: 10,
      low_threshold: 3,
      revision: 1,
    });
    const rows = await ledger(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: output.movementId,
      stock_level_id: variantId,
      variant_id: variantId,
      on_hand_delta: 10,
      reserved_delta: 0,
      on_hand_after: 10,
      reserved_after: 0,
      reason: 'opening',
      source_entity: null,
      source_id: null,
      reverses_movement_id: null,
      note: null,
      actor_member_id: memberId,
    });
    expect(rows[0]?.created_at).toBeInstanceOf(Date);

    expect(await ledgerEvents(id, opened.runId)).toEqual([
      {
        type: 'inventory.stock_changed',
        payload: {
          variantId,
          onHandDelta: 10,
          reservedDelta: 0,
          onHand: 10,
          reserved: 0,
          reason: 'opening',
          source: null,
        },
      },
    ]);
    await assertLedgerInvariant(id);
  });

  it('rejects a second opening and undoes the first with a reversal row (AC2, AC9)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const memberId = await ownerMemberId(id);
    const opened = await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );
    const firstMovementId = (opened.output as StockMovementOutput).movementId;
    const firstRow = (await ledger(id))[0];

    expect(
      await run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 5,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.openingExists,
      details: { paths: ['quantity'] },
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 10,
      reserved: 0,
      available: 10,
    });
    expect(await ledger(id)).toHaveLength(1);

    expect(await undo(id, opened.runId)).toMatchObject({ status: 'applied' });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 0,
      reserved: 0,
      available: 0,
      revision: 1,
    });
    const rows = await ledger(id);
    expect(rows).toHaveLength(2);
    // Append-only: the original row is unchanged.
    expect(rows.find((row) => row.id === firstMovementId)).toEqual(firstRow);
    const reversal = rows.find(
      (row) => row.reverses_movement_id === firstMovementId,
    );
    expect(reversal).toMatchObject({
      variant_id: variantId,
      on_hand_delta: -10,
      reserved_delta: 0,
      on_hand_after: 0,
      reserved_after: 0,
      reason: 'opening',
      source_entity: null,
      source_id: null,
      actor_member_id: memberId,
    });
    expect(reversal?.id).not.toBe(firstMovementId);
    await assertLedgerInvariant(id);

    const reopened = await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 8,
      }),
    );
    expect(reopened.output).toMatchObject({
      variantId,
      onHand: 8,
      reserved: 0,
      available: 8,
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 8,
      reserved: 0,
      available: 8,
      revision: 1,
    });
    expect(await ledger(id)).toHaveLength(3);
    await assertLedgerInvariant(id);
  });

  it('rejects untracked variants and keeps the stock row intact across toggles (AC3)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 5,
      }),
    );
    await applied(
      run(id, 'catalog.update_variant', { variantId, trackStock: false }),
    );
    expect(
      await run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 3,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: inventoryRejections.untracked,
      details: { paths: ['variantId'] },
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 5,
      reserved: 0,
      available: 5,
    });
    expect(await ledger(id)).toHaveLength(1);

    await applied(
      run(id, 'catalog.update_variant', { variantId, trackStock: true }),
    );
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 5,
      reserved: 0,
      available: 5,
    });
    await assertLedgerInvariant(id);
  });

  it('rejects staff without inventory.adjust and creates nothing (AC10)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const clerk = await staff(id);
    expect(clerk.permissions.has(inventoryPermissions.adjust)).toBe(false);
    expect(
      await run(
        id,
        inventoryCommandNames.setOpeningStock,
        { variantId, quantity: 10 },
        clerk,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await stockLevel(id, variantId)).toBeUndefined();
    expect(await ledger(id)).toEqual([]);
    await assertLedgerInvariant(id);
  });

  it('rejects a top-level move_stock call (caller/internal command)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const result = await run(id, inventoryCommandNames.moveStock, {
      reason: 'stocktake',
      source: null,
      check: 'none',
      lines: [{ variantId, onHandDelta: 5, reservedDelta: 0 }],
    });
    expect(result).toMatchObject({ status: 'rejected' });
    if (result.status === 'rejected')
      expect([
        'command.not_available',
        'command.caller_at_top_level',
      ]).toContain(result.code);
    expect(await stockLevel(id, variantId)).toBeUndefined();
    expect(await ledger(id)).toEqual([]);
  });

  it('lets catalog remove an unused variant and undo creation, and blocks one with stock (AC11)', async () => {
    const id = await workspace();
    // No movements: undoing product creation is not blocked by inventory.
    const fresh = await createProduct(id);
    expect(await undo(id, fresh.runId)).toMatchObject({ status: 'applied' });
    expect(
      (
        await sql`select id from catalog.variant
          where workspace_id=${id} and id=${fresh.output.variantId}`.execute(
          admin,
        )
      ).rows,
    ).toEqual([]);

    const product = await createProduct(id);
    const productId = product.output.productId;
    const options = await setOptions(id, productId, [
      { name: 'Màu', values: ['Trắng', 'Đen', 'Xám'] },
    ]);
    expect(options.variantIds.length).toBeGreaterThan(2);
    const [stockedVariant, untouchedVariant] = options.variantIds;
    if (!stockedVariant || !untouchedVariant)
      throw new Error('Missing variants');
    // No movements: remove_variant is not blocked by inventory.
    await applied(
      run(id, 'catalog.remove_variant', { variantId: untouchedVariant }),
    );

    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: stockedVariant,
        quantity: 4,
      }),
    );
    const blocked = await run(id, 'catalog.remove_variant', {
      variantId: stockedVariant,
    });
    expect(blocked).toMatchObject({
      status: 'rejected',
      code: 'catalog.variant.in_use',
    });
    if (blocked.status === 'rejected')
      expect(blocked.details?.referencedBy).toEqual(
        expect.arrayContaining([
          'inventory.stock_level',
          'inventory.stock_movement',
        ]),
      );
    await assertLedgerInvariant(id);
  });

  it('keeps the ledger append-only and the balances equal to ledger sums (AC8)', async () => {
    expect(inventoryManifest.commands.map((command) => command.name)).toEqual([
      inventoryCommandNames.moveStock,
      inventoryCommandNames.setOpeningStock,
      inventoryCommandNames.reverseMovements,
    ]);
    expect(inventoryManifest.agent.tools.map((tool) => tool.use)).toEqual([
      inventoryCommandNames.setOpeningStock,
    ]);
    const id = await workspace();
    const product = await createProduct(id);
    const options = await setOptions(id, product.output.productId, [
      { name: 'Màu', values: ['Trắng', 'Đen'] },
    ]);
    const [first, second] = options.variantIds;
    if (!first || !second) throw new Error('Missing variants');
    const openedFirst = await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: first,
        quantity: 10,
      }),
    );
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: second,
        quantity: 4,
      }),
    );
    const beforeUndo = await ledger(id);
    expect(beforeUndo).toHaveLength(2);
    expect(await undo(id, openedFirst.runId)).toMatchObject({
      status: 'applied',
    });
    const afterUndo = await ledger(id);
    expect(afterUndo).toHaveLength(3);
    for (const row of beforeUndo)
      expect(afterUndo.find((candidate) => candidate.id === row.id)).toEqual(
        row,
      );
    expect(await stockLevel(id, first)).toMatchObject({
      on_hand: 0,
      available: 0,
    });
    expect(await stockLevel(id, second)).toMatchObject({
      on_hand: 4,
      available: 4,
    });
    await assertLedgerInvariant(id);
  });
});
