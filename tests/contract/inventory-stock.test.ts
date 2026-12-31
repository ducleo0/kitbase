// K01-S04-T03: stock write commands (move_stock, set_opening_stock,
// reverse_movements) through the command layer on real Postgres (ADR-026 §2.2,
// §3.1, §3.3, §5).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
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
  inventoryQueryNames,
  inventoryRejections,
  moveStockInput,
  moveStockOutput,
  type MoveStockInput,
  type MoveStockOutput,
  type StockMovementOutput,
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

// ADR-026 §2.2: move_stock is internal and only runs nested. This fixture
// command is its legitimate caller; its module prefix is not catalog, so the
// same fixture also proves a module cannot forge another module's docref.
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
// An active command run so kitbase_app writes pass platform.require_command.
async function appTransaction(
  workspaceId: string,
  body: (tx: Transaction<unknown>) => Promise<void>,
) {
  await admin.transaction().execute(async (tx) => {
    const runId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    await sql`insert into platform.command_run(workspace_id,id,source,actor,idempotency_key_hash,status,started_at)
      values (${workspaceId},${runId},'{"kind":"admin"}','{"kind":"admin"}'::jsonb,${`test-${runId}`},'applied',now())`.execute(
      tx,
    );
    await sql`insert into platform.command_run_item(workspace_id,id,command_run_id,ordinal,depth,name,status)
      values (${workspaceId},${itemId},${runId},0,0,'inventory.test','applied')`.execute(
      tx,
    );
    await sql`select set_config('app.workspace_id',${workspaceId},true),
      set_config('app.command_run_id',${runId},true),
      set_config('app.command_run_item_id',${itemId},true)`.execute(tx);
    await sql`set local role kitbase_app`.execute(tx);
    await body(tx);
  });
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

async function assertLatestMovementMatches(workspaceId: string) {
  const rows = (
    await sql<{
      variant_id: string;
      on_hand: number;
      reserved: number;
      on_hand_after: number;
      reserved_after: number;
    }>`select distinct on (s.variant_id) s.variant_id, s.on_hand, s.reserved,
        m.on_hand_after, m.reserved_after
      from inventory.stock_level s
      join inventory.stock_movement m
        on m.workspace_id = s.workspace_id and m.variant_id = s.variant_id
      where s.workspace_id = ${workspaceId}
      order by s.variant_id, m.created_at desc, m.id desc`.execute(admin)
  ).rows;
  for (const row of rows) {
    expect(row.on_hand_after, `on_hand_after of ${row.variant_id}`).toBe(
      row.on_hand,
    );
    expect(row.reserved_after, `reserved_after of ${row.variant_id}`).toBe(
      row.reserved,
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

  it('undoes two openings in one undo batch that writes ledger rows itself (AC2)', async () => {
    const id = await workspace();
    const first = await createProduct(id);
    const second = await createProduct(id);
    const firstVariant = first.output.variantId;
    const secondVariant = second.output.variantId;
    const run = await applied(
      bus.applyDirect(
        batch(id, await actor(id), [
          {
            name: inventoryCommandNames.setOpeningStock,
            input: { variantId: firstVariant, quantity: 10 },
          },
          {
            name: inventoryCommandNames.setOpeningStock,
            input: { variantId: secondVariant, quantity: 4 },
          },
        ]),
      ),
    );
    expect(await ledger(id)).toHaveLength(2);
    expect(await undo(id, run.runId)).toMatchObject({ status: 'applied' });
    expect(await stockLevel(id, firstVariant)).toMatchObject({
      on_hand: 0,
      reserved: 0,
      available: 0,
    });
    expect(await stockLevel(id, secondVariant)).toMatchObject({
      on_hand: 0,
      reserved: 0,
      available: 0,
    });
    expect(await ledger(id)).toHaveLength(4);
    await assertLedgerInvariant(id);
  });

  it('rejects a reversal after a later movement commits while it waits for the lock (AC9)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const owner = await actor(id);
    const opened = await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 10,
      }),
    );
    const firstMovementId = (opened.output as StockMovementOutput).movementId;
    // Create the undo draft before the competing transaction starts: the
    // draft preview runs the reversal speculatively and must not block yet.
    const draft = await bus.undo(id, owner, opened.runId);
    if (!('id' in draft))
      throw new Error(`Missing undo draft: ${JSON.stringify(draft)}`);

    let locked!: () => void;
    const lockHeld = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release!: () => void;
    const canContinue = new Promise<void>((resolve) => {
      release = resolve;
    });
    const laterMovementId = crypto.randomUUID();
    const holder = admin.transaction().execute(async (tx) => {
      const runId = crypto.randomUUID();
      const itemId = crypto.randomUUID();
      await sql`insert into platform.command_run(workspace_id,id,source,actor,idempotency_key_hash,status,started_at)
        values (${id},${runId},'{"kind":"admin"}','{"kind":"admin"}'::jsonb,${`test-${runId}`},'applied',now())`.execute(
        tx,
      );
      await sql`insert into platform.command_run_item(workspace_id,id,command_run_id,ordinal,depth,name,status)
        values (${id},${itemId},${runId},0,0,'inventory.test','applied')`.execute(
        tx,
      );
      await sql`select set_config('app.workspace_id',${id},true),
        set_config('app.command_run_id',${runId},true),
        set_config('app.command_run_item_id',${itemId},true)`.execute(tx);
      await sql`set local role kitbase_app`.execute(tx);
      await sql`select id from inventory.stock_level
        where workspace_id=${id} and variant_id=${variantId} for update`.execute(
        tx,
      );
      locked();
      await canContinue;
      await sql`update inventory.stock_level
        set on_hand = on_hand + 1, updated_at = ${new Date()}
        where workspace_id=${id} and variant_id=${variantId}`.execute(tx);
      await sql`insert into inventory.stock_movement(
          workspace_id, id, stock_level_id, variant_id, on_hand_delta,
          reserved_delta, on_hand_after, reserved_after, reason, created_at
        ) values (${id}, ${laterMovementId}, ${variantId}, ${variantId}, 1, 0, 11, 0, 'other', ${new Date()})`.execute(
        tx,
      );
    });

    try {
      await lockHeld;
      const applying = bus.applyChangeSet(id, owner, draft.id);
      let waiting = false;
      const deadline = Date.now() + 2000;
      while (!waiting && Date.now() < deadline) {
        const row = (
          await sql<{
            count: number;
          }>`select count(*)::int as count from pg_stat_activity
            where datname = current_database()
              and wait_event_type = 'Lock'
              and query ilike '%stock_level%'`.execute(admin)
        ).rows[0];
        waiting = (row?.count ?? 0) > 0;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting, 'reversal did not wait for the stock lock').toBe(true);
      release();
      await holder;
      expect(await applying).toMatchObject({
        status: 'rejected',
        code: inventoryRejections.laterMovementExists,
      });
    } finally {
      release();
      await holder.catch(() => undefined);
    }

    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 11,
      reserved: 0,
      available: 11,
    });
    const rows = await ledger(id);
    expect(rows.map((row) => row.id).sort()).toEqual(
      [firstMovementId, laterMovementId].sort(),
    );
    expect(
      rows.some((row) => row.reverses_movement_id === firstMovementId),
    ).toBe(false);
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
    expect(await stockLevel(id, fresh.output.variantId)).toBeUndefined();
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
    expect(await stockLevel(id, untouchedVariant)).toBeUndefined();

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
      inventoryCommandNames.countStock,
      inventoryCommandNames.adjustStock,
      inventoryCommandNames.reverseMovements,
      inventoryCommandNames.syncVariant,
    ]);
    expect(inventoryManifest.agent.tools.map((tool) => tool.use)).toEqual([
      inventoryCommandNames.setOpeningStock,
      inventoryCommandNames.countStock,
      inventoryCommandNames.adjustStock,
      inventoryQueryNames.searchStock,
      inventoryQueryNames.getStock,
      inventoryQueryNames.listMovements,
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

  it('rejects UPDATE and DELETE on stock_movement as kitbase_app (AC8)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const opened = await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 5,
      }),
    );
    const movementId = (opened.output as StockMovementOutput).movementId;
    const updateError: unknown = await appTransaction(id, async (tx) => {
      await sql`update inventory.stock_movement set note = 'sửa'
        where workspace_id=${id} and id=${movementId}`.execute(tx);
    }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(updateError).toMatchObject({ code: '42501' });
    expect((updateError as Error | null)?.message).toContain('append_only');
    const deleteError: unknown = await appTransaction(id, async (tx) => {
      await sql`delete from inventory.stock_movement
        where workspace_id=${id} and id=${movementId}`.execute(tx);
    }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(deleteError).toMatchObject({ code: '42501' });
    expect((deleteError as Error | null)?.message).toContain('append_only');
    expect(await ledger(id)).toHaveLength(1);
    // No command in the manifest edits or removes ledger rows.
    expect(
      inventoryManifest.commands.map((command) => command.name).sort(),
    ).toEqual(
      [
        inventoryCommandNames.moveStock,
        inventoryCommandNames.setOpeningStock,
        inventoryCommandNames.countStock,
        inventoryCommandNames.adjustStock,
        inventoryCommandNames.reverseMovements,
        inventoryCommandNames.syncVariant,
      ].sort(),
    );
  });

  it('lets only one of two concurrent holds win on the same variant (AC7)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId,
        quantity: 1,
      }),
    );
    const owner = await actor(id);
    const hold: MoveStockInput = {
      reason: 'reserve',
      source: null,
      check: 'available',
      lines: [{ variantId, onHandDelta: 0, reservedDelta: 1 }],
    };
    const results = await Promise.all([
      runMoveStock(id, hold, owner),
      runMoveStock(id, hold, owner),
    ]);
    expect(
      results.filter((result) => result.status === 'applied'),
    ).toHaveLength(1);
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      code: inventoryRejections.insufficientStock,
    });
    expect(await stockLevel(id, variantId)).toMatchObject({
      on_hand: 1,
      reserved: 1,
      available: 0,
    });
    await assertLedgerInvariant(id);
  });

  it('does not deadlock two batches locking the same variants in reverse order (ADR-026 §2.4)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const options = await setOptions(id, product.output.productId, [
      { name: 'Màu', values: ['Trắng', 'Đen'] },
    ]);
    const [a, b] = options.variantIds;
    if (!a || !b) throw new Error('Missing variants');
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: a,
        quantity: 5,
      }),
    );
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: b,
        quantity: 7,
      }),
    );
    const owner = await actor(id);
    const first: MoveStockInput = {
      reason: 'receipt',
      source: null,
      check: 'none',
      lines: [
        { variantId: a, onHandDelta: 10, reservedDelta: 0 },
        { variantId: b, onHandDelta: 20, reservedDelta: 0 },
      ],
    };
    const second: MoveStockInput = {
      reason: 'receipt',
      source: null,
      check: 'none',
      lines: [
        { variantId: b, onHandDelta: 30, reservedDelta: 0 },
        { variantId: a, onHandDelta: 40, reservedDelta: 0 },
      ],
    };
    const results = await Promise.all([
      runMoveStock(id, first, owner),
      runMoveStock(id, second, owner),
    ]);
    for (const result of results)
      expect(result, JSON.stringify(result)).toMatchObject({
        status: 'applied',
      });
    expect(await stockLevel(id, a)).toMatchObject({
      on_hand: 55,
      reserved: 0,
    });
    expect(await stockLevel(id, b)).toMatchObject({
      on_hand: 57,
      reserved: 0,
    });
    await assertLedgerInvariant(id);
    await assertLatestMovementMatches(id);
  });

  it('stamps ledger rows after taking the stock locks so a later batch is not ordered first', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const options = await setOptions(id, product.output.productId, [
      { name: 'Màu', values: ['Trắng', 'Đen'] },
    ]);
    const [low, high] = [...options.variantIds].sort();
    if (!low || !high) throw new Error('Missing variants');
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: low,
        quantity: 5,
      }),
    );
    await applied(
      run(id, inventoryCommandNames.setOpeningStock, {
        variantId: high,
        quantity: 7,
      }),
    );
    const owner = await actor(id);

    let locked!: () => void;
    const lockHeld = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release!: () => void;
    const canContinue = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holder = admin.transaction().execute(async (tx) => {
      await sql`select id from inventory.stock_level
        where workspace_id=${id} and variant_id=${low} for update`.execute(tx);
      locked();
      await canContinue;
    });

    let earlier: Promise<ApplyResult> | undefined;
    try {
      await lockHeld;
      // Batch A starts first (its ctx.now is captured now) and blocks on the
      // first locked stock row.
      earlier = runMoveStock(
        id,
        {
          reason: 'receipt',
          source: null,
          check: 'none',
          lines: [
            { variantId: low, onHandDelta: 10, reservedDelta: 0 },
            { variantId: high, onHandDelta: 20, reservedDelta: 0 },
          ],
        },
        owner,
      );
      let waiting = false;
      const deadline = Date.now() + 2000;
      while (!waiting && Date.now() < deadline) {
        const row = (
          await sql<{
            count: number;
          }>`select count(*)::int as count from pg_stat_activity
            where datname = current_database()
              and wait_event_type = 'Lock'
              and query ilike '%stock_level%'`.execute(admin)
        ).rows[0];
        waiting = (row?.count ?? 0) > 0;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting, 'batch A did not wait for the stock lock').toBe(true);
      // Batch B starts later, only touches the other variant, and commits
      // before A gets the lock.
      await new Promise((resolve) => setTimeout(resolve, 25));
      const later = await runMoveStock(
        id,
        {
          reason: 'receipt',
          source: null,
          check: 'none',
          lines: [{ variantId: high, onHandDelta: 30, reservedDelta: 0 }],
        },
        owner,
      );
      expect(later).toMatchObject({ status: 'applied' });
      release();
      await holder;
      expect(await earlier).toMatchObject({ status: 'applied' });
    } finally {
      release();
      await Promise.allSettled([holder, earlier]);
    }

    expect(await stockLevel(id, high)).toMatchObject({
      on_hand: 57,
      reserved: 0,
    });
    await assertLedgerInvariant(id);
    await assertLatestMovementMatches(id);

    const rows = (
      await sql<{
        variant_id: string;
        on_hand_delta: number;
        reserved_delta: number;
        on_hand_after: number;
        reserved_after: number;
      }>`select variant_id, on_hand_delta, reserved_delta,
          on_hand_after, reserved_after
        from inventory.stock_movement
        where workspace_id=${id}
        order by variant_id, created_at, id`.execute(admin)
    ).rows;
    const running = new Map<string, { onHand: number; reserved: number }>();
    for (const row of rows) {
      const previous = running.get(row.variant_id) ?? {
        onHand: 0,
        reserved: 0,
      };
      const next = {
        onHand: previous.onHand + row.on_hand_delta,
        reserved: previous.reserved + row.reserved_delta,
      };
      expect(row.on_hand_after, `on_hand_after of ${row.variant_id}`).toBe(
        next.onHand,
      );
      expect(row.reserved_after, `reserved_after of ${row.variant_id}`).toBe(
        next.reserved,
      );
      running.set(row.variant_id, next);
    }
  });

  it('keeps balances equal to ledger sums across random commands (fixed seed)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const options = await setOptions(id, product.output.productId, [
      { name: 'Màu', values: ['Trắng', 'Đen', 'Xám'] },
    ]);
    const variants = options.variantIds.slice(0, 3);
    if (variants.length !== 3) throw new Error('Missing variants');
    const owner = await actor(id);
    for (const variantId of variants)
      await applied(
        run(
          id,
          'catalog.update_variant',
          { variantId, allowBackorder: true },
          owner,
        ),
      );
    let seed = 0x5eed1234;
    const next = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 0x1_0000_0000) * max);
    };
    const state = new Map<string, { onHand: number; reserved: number }>(
      variants.map((variantId) => [variantId, { onHand: 0, reserved: 0 }]),
    );
    for (const variantId of variants) {
      const quantity = 5 + next(10);
      await applied(
        run(
          id,
          inventoryCommandNames.setOpeningStock,
          { variantId, quantity },
          owner,
        ),
      );
      const opened = state.get(variantId);
      if (!opened) throw new Error('Missing variant state');
      opened.onHand += quantity;
      await assertLedgerInvariant(id);
      await assertLatestMovementMatches(id);
    }
    for (let step = 0; step < 27; step++) {
      const variantId = variants[next(variants.length)];
      if (!variantId) throw new Error('Missing variant');
      const current = state.get(variantId);
      if (!current) throw new Error('Missing variant state');
      const operation = next(4);
      if (operation === 0) {
        const quantity = 1 + next(5);
        await applied(
          runMoveStock(
            id,
            {
              reason: 'receipt',
              source: null,
              check: 'none',
              lines: [{ variantId, onHandDelta: quantity, reservedDelta: 0 }],
            },
            owner,
          ),
        );
        current.onHand += quantity;
      } else if (operation === 1) {
        const quantity = 1 + next(4);
        await applied(
          runMoveStock(
            id,
            {
              reason: 'ship',
              source: null,
              check: 'none',
              lines: [{ variantId, onHandDelta: -quantity, reservedDelta: 0 }],
            },
            owner,
          ),
        );
        current.onHand -= quantity;
      } else if (operation === 2) {
        const quantity = 1 + next(3);
        await applied(
          runMoveStock(
            id,
            {
              reason: 'reserve',
              source: null,
              check: 'available',
              lines: [{ variantId, onHandDelta: 0, reservedDelta: quantity }],
            },
            owner,
          ),
        );
        current.reserved += quantity;
      } else if (current.reserved === 0) {
        const quantity = 1 + next(5);
        await applied(
          runMoveStock(
            id,
            {
              reason: 'receipt',
              source: null,
              check: 'none',
              lines: [{ variantId, onHandDelta: quantity, reservedDelta: 0 }],
            },
            owner,
          ),
        );
        current.onHand += quantity;
      } else {
        const quantity = 1 + next(Math.min(3, current.reserved));
        await applied(
          runMoveStock(
            id,
            {
              reason: 'release',
              source: null,
              check: 'none',
              lines: [{ variantId, onHandDelta: 0, reservedDelta: -quantity }],
            },
            owner,
          ),
        );
        current.reserved -= quantity;
      }
      await assertLedgerInvariant(id);
      await assertLatestMovementMatches(id);
    }
    for (const variantId of variants) {
      const current = state.get(variantId);
      if (!current) throw new Error('Missing variant state');
      expect(await stockLevel(id, variantId)).toMatchObject({
        on_hand: current.onHand,
        reserved: current.reserved,
      });
    }
  });

  it('rejects a forged docref from another module and writes nothing (ADR-026 §5)', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const variantId = product.output.variantId;
    const result = await runMoveStock(id, {
      reason: 'receipt',
      source: { entity: 'catalog.variant', id: variantId },
      check: 'none',
      lines: [{ variantId, onHandDelta: 5, reservedDelta: 0 }],
    });
    expect(result).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_source',
    });
    expect(await stockLevel(id, variantId)).toBeUndefined();
    expect(await ledger(id)).toEqual([]);
  });
});
