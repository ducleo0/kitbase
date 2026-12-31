// K01-S04-T02: inventory schema, contract manifest and registration on real
// Postgres (ADR-026 §2.1, §2.5, §5, §10).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProductRegistry,
  productModuleMigrations,
  productModules,
} from '../../apps/api/src/composition.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { assertModuleTypes } from '../../packages/platform/tenancy/module-types.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { validateModuleManifest } from '../../packages/sdk/src/module.js';
import {
  DEFAULT_LOW_THRESHOLD,
  inventoryEventNames,
  inventoryPermissions,
  inventoryRejections,
  stockReasons,
} from '../../packages/modules/inventory/src/contract.js';
import { inventoryManifest } from '../../packages/modules/inventory/src/manifest.js';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  await migrateDatabase({
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
    moduleMigrations: productModuleMigrations,
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
}, 180_000);

afterAll(async () => {
  await admin.destroy();
  await container.stop();
});

interface Seed {
  workspaceId: string;
  productId: string;
  variantId: string;
}

async function fixture(body: (tx: Transaction<unknown>) => Promise<void>) {
  await admin.transaction().execute(async (tx) => {
    // Fixture seed only: disable the business write guard/audit triggers, not
    // constraints, generated columns or row-level security checks.
    await sql`set local session_replication_role = replica`.execute(tx);
    await body(tx);
  });
}

async function seedWorkspace(): Promise<Seed> {
  const workspaceId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const variantId = crypto.randomUUID();
  await fixture(async (tx) => {
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${userId},'Test',${`${userId}@example.test`},true)`.execute(
      tx,
    );
    await sql`insert into identity.workspace(id,name,created_by) values (${workspaceId},'Shop',${userId})`.execute(
      tx,
    );
    await sql`insert into identity.member(workspace_id,id,account_id,email,role,status) values (${workspaceId},${crypto.randomUUID()},${userId},${`${userId}@example.test`},'owner','active')`.execute(
      tx,
    );
    await sql`insert into catalog.product(workspace_id,id,name,status,price,track_stock,allow_backorder,revision,created_at,updated_at) values (${workspaceId},${productId},'Áo thun','selling',100000,true,false,1,now(),now())`.execute(
      tx,
    );
    await sql`insert into catalog.variant(workspace_id,id,product_id,price,track_stock,allow_backorder,revision,created_at,updated_at) values (${workspaceId},${variantId},${productId},100000,true,false,1,now(),now())`.execute(
      tx,
    );
  });
  return { workspaceId, productId, variantId };
}

async function insertStockLevel(
  seed: Seed,
  values: { onHand?: number; reserved?: number; lowThreshold?: number } = {},
) {
  const { onHand = 0, reserved = 0, lowThreshold = 3 } = values;
  const id = seed.variantId;
  await fixture(async (tx) => {
    await sql`insert into inventory.stock_level(workspace_id,id,variant_id,product_id,display_name,sku,barcode,sale_status,track_stock,on_hand,reserved,low_threshold,revision,created_at,updated_at)
      values (${seed.workspaceId},${id},${seed.variantId},${seed.productId},'Áo thun (M)','AT-01',null,'active',true,${onHand},${reserved},${lowThreshold},1,now(),now())`.execute(
      tx,
    );
  });
  return id;
}

async function insertMovement(
  seed: Seed,
  values: {
    id?: string;
    onHandDelta?: number;
    reservedDelta?: number;
    onHandAfter?: number;
    reservedAfter?: number;
    reason?: string;
  } = {},
) {
  const id = values.id ?? crypto.randomUUID();
  const {
    onHandDelta = 5,
    reservedDelta = 0,
    onHandAfter = 5,
    reservedAfter = 0,
    reason = 'opening',
  } = values;
  await fixture(async (tx) => {
    await sql`insert into inventory.stock_movement(workspace_id,id,stock_level_id,variant_id,on_hand_delta,reserved_delta,on_hand_after,reserved_after,reason,created_at)
      values (${seed.workspaceId},${id},${seed.variantId},${seed.variantId},${onHandDelta},${reservedDelta},${onHandAfter},${reservedAfter},${reason},now())`.execute(
      tx,
    );
  });
  return id;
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

describe('inventory manifest', () => {
  it('passes the validator and registry with the catalog dependency', () => {
    const tableReferences = new Set(
      productModules.flatMap((module) =>
        Object.keys(module.tables).map((table) => `${module.id}.${table}`),
      ),
    );
    expect(
      validateModuleManifest(inventoryManifest, { tableReferences }),
    ).toEqual(inventoryManifest);
    const registry = createProductRegistry();
    expect(registry.get('inventory', '1.1.0')).toEqual(inventoryManifest);
    expect(registry.get('catalog')?.version).toBe('1.3.0');
    expect(inventoryManifest.dependsOn).toEqual({ catalog: '^1.2.0' });
    expect(inventoryManifest.permissions.map((p) => p.key)).toEqual([
      inventoryPermissions.view,
      inventoryPermissions.adjust,
    ]);
    expect(inventoryManifest.configDefaults).toEqual({
      lowThreshold: DEFAULT_LOW_THRESHOLD,
    });
    expect(inventoryManifest.admin.icon).toBe('warehouse');
    expect(stockReasons).toHaveLength(14);
    expect(inventoryEventNames.stockChanged).toBe('inventory.stock_changed');
    expect(Object.values(inventoryRejections)).toEqual([
      'inventory.insufficient_stock',
      'inventory.opening_exists',
      'inventory.untracked',
      'inventory.later_movement_exists',
      'inventory.variant_not_found',
      'inventory.adjust.no_diff',
      'inventory.adjust.error_delta',
    ]);
  });

  it('migrates and matches the deployed database contract and Kysely types', async () => {
    expect(
      await inspectModuleContract(admin, inventoryManifest, productModules),
    ).toEqual([]);
    await assertModuleTypes(
      admin,
      'inventory',
      await readFile(
        new URL(
          '../../packages/modules/inventory/src/database.ts',
          import.meta.url,
        ),
        'utf8',
      ),
    );
  });
});

describe('inventory tables', () => {
  it('computes available and stock_status as stored generated columns', async () => {
    const seed = await seedWorkspace();
    const id = await insertStockLevel(seed, {
      onHand: 5,
      reserved: 3,
      lowThreshold: 3,
    });
    const read = async () =>
      (
        await sql<{
          available: number;
          stock_status: string;
        }>`select available, stock_status from inventory.stock_level where workspace_id=${seed.workspaceId} and id=${id}`.execute(
          admin,
        )
      ).rows[0];
    expect(await read()).toEqual({ available: 2, stock_status: 'low' });
    await fixture(async (tx) => {
      await sql`update inventory.stock_level set on_hand = 3 where workspace_id=${seed.workspaceId} and id=${id}`.execute(
        tx,
      );
    });
    expect(await read()).toEqual({ available: 0, stock_status: 'out' });
    await fixture(async (tx) => {
      await sql`update inventory.stock_level set on_hand = 10, reserved = 0 where workspace_id=${seed.workspaceId} and id=${id}`.execute(
        tx,
      );
    });
    expect(await read()).toEqual({ available: 10, stock_status: 'ok' });
  });

  it('lets kitbase_app insert a movement but rejects UPDATE and DELETE', async () => {
    const seed = await seedWorkspace();
    const stockLevelId = await insertStockLevel(seed, { onHand: 5 });
    const movementId = crypto.randomUUID();
    await appTransaction(seed.workspaceId, async (tx) => {
      await sql`insert into inventory.stock_movement(workspace_id,id,stock_level_id,variant_id,on_hand_delta,reserved_delta,on_hand_after,reserved_after,reason,created_at)
        values (${seed.workspaceId},${movementId},${stockLevelId},${seed.variantId},5,0,5,0,'opening',now())`.execute(
        tx,
      );
    });
    const updateError: unknown = await appTransaction(
      seed.workspaceId,
      async (tx) => {
        await sql`update inventory.stock_movement set note = 'sửa' where workspace_id=${seed.workspaceId} and id=${movementId}`.execute(
          tx,
        );
      },
    ).then(
      () => null,
      (error: unknown) => error,
    );
    expect(updateError).toMatchObject({ code: '42501' });
    expect((updateError as Error | null)?.message).toContain('append_only');
    const deleteError: unknown = await appTransaction(
      seed.workspaceId,
      async (tx) => {
        await sql`delete from inventory.stock_movement where workspace_id=${seed.workspaceId} and id=${movementId}`.execute(
          tx,
        );
      },
    ).then(
      () => null,
      (error: unknown) => error,
    );
    expect(deleteError).toMatchObject({ code: '42501' });
    expect((deleteError as Error | null)?.message).toContain('append_only');
    const rows =
      await sql`select id from inventory.stock_movement where workspace_id=${seed.workspaceId}`.execute(
        admin,
      );
    expect(rows.rows).toEqual([{ id: movementId }]);
  });

  it('isolates workspaces through RLS on both tables', async () => {
    const a = await seedWorkspace();
    const b = await seedWorkspace();
    const levelA = await insertStockLevel(a, { onHand: 5 });
    const levelB = await insertStockLevel(b, { onHand: 7 });
    await insertMovement(a, { onHandAfter: 5 });
    await insertMovement(b, { onHandDelta: 7, onHandAfter: 7 });
    await admin.transaction().execute(async (tx) => {
      await sql`set local role kitbase_app`.execute(tx);
      await sql`select set_config('app.workspace_id',${a.workspaceId},true)`.execute(
        tx,
      );
      expect(
        (
          await sql<{
            id: string;
          }>`select id from inventory.stock_level order by id`.execute(tx)
        ).rows,
      ).toEqual([{ id: levelA }]);
      expect(
        (
          await sql<{
            variant_id: string;
          }>`select variant_id from inventory.stock_movement order by variant_id`.execute(
            tx,
          )
        ).rows,
      ).toEqual([{ variant_id: a.variantId }]);
      expect(levelB).not.toBe(levelA);
    });
  });

  it('blocks deleting a catalog variant with a stock row through the foreign key', async () => {
    const seed = await seedWorkspace();
    await insertStockLevel(seed, { onHand: 1 });
    const blocked: unknown = await appTransaction(
      seed.workspaceId,
      async (tx) => {
        await sql`delete from catalog.variant where workspace_id=${seed.workspaceId} and id=${seed.variantId}`.execute(
          tx,
        );
      },
    ).then(
      () => null,
      (error: unknown) => error,
    );
    expect(blocked).toMatchObject({ code: '23001' });
    expect((blocked as Error | null)?.message).toContain('foreign key');

    const fresh = await seedWorkspace();
    await appTransaction(fresh.workspaceId, async (tx) => {
      await sql`delete from catalog.variant where workspace_id=${fresh.workspaceId} and id=${fresh.variantId}`.execute(
        tx,
      );
    });
    expect(
      (
        await sql`select id from catalog.variant where workspace_id=${fresh.workspaceId}`.execute(
          admin,
        )
      ).rows,
    ).toEqual([]);
  });
});
