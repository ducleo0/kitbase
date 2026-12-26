// K01-P6 ca 2, 7, 9, 10: what the admin reads and runs for the multi-pick,
// the header defaults, the edit form by state and the command that runs at
// once, through the production query gate and command layer on real
// Postgres (ADR-026 §6.8, ADR-018 A3, §12). `query(name, input)` in a
// module's own query reads the dependency under the viewer's permissions.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommandBus } from '../../packages/platform/command/index.js';
import type { UserActor } from '../../packages/sdk/src/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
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
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { corePermissions } from '../../packages/platform/identity/permissions.js';
import {
  auxCommands,
  auxMigrations,
  auxModule,
  cartCommands,
  cartMigrations,
  cartModule,
  type CartQuote,
  type PickOutput,
} from './fixtures/cart-module.js';

const registry = createModuleRegistry([
  ...platformModules,
  auxModule,
  cartModule,
]);
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
const BUYER = 'Nguyễn Thị Ngọc Ánh';
const PHONE = '0912345678';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const accountId = crypto.randomUUID();
const everything = [
  'cart_sample.view',
  'cart_sample.edit',
  'aux_sample.stock',
  'aux_sample.people',
];
const actor = (permissions: string[]): UserActor => ({
  kind: 'user',
  accountId,
  role: 'owner',
  permissions: new Set([...corePermissions.map((p) => p.key), ...permissions]),
});
const owner = actor(everything);
// Reads carts but neither stock levels nor parties of the dependency.
const clerk = actor(['cart_sample.view', 'cart_sample.edit']);

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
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
    moduleMigrations: [
      { manifest: auxModule, directory: auxMigrations },
      { manifest: cartModule, directory: cartMigrations },
    ],
    deployment: { registry, build: 'form-picker-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: {
      info: (fields, message) => {
        logged.push([fields, message]);
      },
    },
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
      ...auxCommands,
      ...cartCommands,
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents],
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${accountId},'Owner','owner.picker@example.test',true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

const apply = (workspaceId: string, name: string, input: unknown) =>
  bus.applyDirect({
    workspaceId,
    actor: owner,
    source: { kind: 'admin' },
    commands: [{ name, input }],
    idempotencyKey: crypto.randomUUID(),
  });
interface Seeded {
  id: string;
  shirt: string;
  hat: string;
  gift: string;
  stopped: string;
  scarf: string;
}
/** A workspace with both modules, items, levels and one party. */
async function workspace(): Promise<Seeded> {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email: 'owner.picker@example.test' },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Giỏ thử' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  for (const moduleId of ['aux_sample', 'cart_sample'])
    expect(
      await apply(id, 'platform.install_module', {
        moduleId,
        version: '1.0.0',
      }),
    ).toMatchObject({ status: 'applied' });
  const applied = async (name: string, input: unknown) => {
    const result = await apply(id, name, input);
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    return z.record(z.string(), z.unknown()).parse(result.outputs[0]);
  };
  const item = async (
    title: string,
    sku: string | null,
    price: number,
    flags: { active?: boolean; tracked?: boolean } = {},
  ) =>
    z.uuid().parse(
      (
        await applied('cart_sample.create_item', {
          title,
          sku,
          price,
          active: flags.active ?? true,
          tracked: flags.tracked ?? true,
        })
      ).itemId,
    );
  const seeded = {
    id,
    shirt: await item('Áo thun đen M', 'AT-DEN-M', 120_000),
    hat: await item('Mũ lưỡi trai', 'MU-01', 50_000),
    gift: await item('Gói quà', null, 10_000, { tracked: false }),
    stopped: await item('Khăn cũ', 'KH-01', 30_000, { active: false }),
    scarf: await item('Khăn lụa', 'KH-02', 90_000),
  };
  await applied('aux_sample.set_level', { key: seeded.shirt, available: 12 });
  await applied('aux_sample.set_level', { key: seeded.hat, available: 2 });
  // The scarf is tracked but has no level row yet: it can sell 0.
  await applied('aux_sample.create_party', {
    code: 'KH001',
    name: BUYER,
    phone: PHONE,
  });
  return seeded;
}
async function read<T>(
  workspaceId: string,
  name: string,
  input: unknown,
  as: UserActor = owner,
): Promise<T> {
  const result = (
    await access.executeQueries(tenancy, workspaceId, as, [{ name, input }])
  ).results[0];
  if (!result?.ok) throw new Error(JSON.stringify(result));
  return result.data as T;
}
const pick = (workspaceId: string, input: unknown, as: UserActor = owner) =>
  read<PickOutput>(workspaceId, 'cart_sample.pick_items', input, as);
const quote = (workspaceId: string, input: unknown, as: UserActor = owner) =>
  read<CartQuote>(workspaceId, 'cart_sample.quote_cart', input, as);

describe('pick query of the module (ca 2)', () => {
  it('lists selling items with the dependency levels read once', async () => {
    const w = await workspace();
    const page = await pick(w.id, {});
    expect(page.nextCursor).toBeNull();
    expect(page.items).toEqual([
      {
        id: w.shirt,
        title: 'Áo thun đen M',
        values: { sku: 'AT-DEN-M', price: 120_000, available: 12, stock: null },
      },
      {
        id: w.gift,
        title: 'Gói quà',
        // Not tracked: no number, no label.
        values: { sku: null, price: 10_000, available: null, stock: null },
      },
      {
        id: w.scarf,
        title: 'Khăn lụa',
        // Tracked without a level row: sells 0, out of stock.
        values: { sku: 'KH-02', price: 90_000, available: 0, stock: 'out' },
      },
      {
        id: w.hat,
        title: 'Mũ lưỡi trai',
        values: { sku: 'MU-01', price: 50_000, available: 2, stock: 'low' },
      },
    ]);
    // The stopped item is left out by the module's own query.
    expect(page.items.map((item) => item.id)).not.toContain(w.stopped);
  });

  it('searches every word and pages with nextCursor', async () => {
    const w = await workspace();
    expect(
      (await pick(w.id, { q: 'KHĂN kh-02' })).items.map((item) => item.id),
    ).toEqual([w.scarf]);
    const first = await pick(w.id, { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual([w.shirt, w.gift]);
    expect(first.nextCursor).toBe('2');
    const second = await pick(w.id, { limit: 2, cursor: first.nextCursor });
    expect(second.items.map((item) => item.id)).toEqual([w.scarf, w.hat]);
    expect(second.nextCursor).toBeNull();
  });

  it('leaves the level columns empty for a viewer who may not read them', async () => {
    const w = await workspace();
    const page = await pick(w.id, {}, clerk);
    expect(page.items).toHaveLength(4);
    for (const item of page.items) {
      expect(item.values.available).toBeNull();
      expect(item.values.stock).toBeNull();
    }
    expect(page.items[0]?.values).toMatchObject({
      sku: 'AT-DEN-M',
      price: 120_000,
    });
  });

  it('refuses a viewer without the view permission of the form', async () => {
    const w = await workspace();
    const result = (
      await access.executeQueries(tenancy, w.id, actor(['aux_sample.stock']), [
        { name: 'cart_sample.pick_items', input: {} },
      ])
    ).results[0];
    expect(result).toMatchObject({ ok: false, code: 'workspace.forbidden' });
  });

  it('never reads items or levels of another workspace', async () => {
    const a = await workspace();
    const b = await workspace();
    const ids = (await pick(b.id, {})).items.map((item) => item.id);
    for (const id of [a.shirt, a.hat, a.gift, a.scarf])
      expect(ids).not.toContain(id);
    expect((await pick(b.id, { q: 'áo' })).items[0]?.values.available).toBe(12);
    // A level written in A under B's item key stays in A.
    expect(
      await apply(a.id, 'aux_sample.set_level', {
        key: b.shirt,
        available: 99,
      }),
    ).toMatchObject({ status: 'applied' });
    expect((await pick(b.id, { q: 'áo' })).items[0]?.values.available).toBe(12);
  });
});

describe('header defaults of the quote (ca 7)', () => {
  it('suggests buyer, phone and channel of a party code', async () => {
    const w = await workspace();
    expect((await quote(w.id, { partyCode: 'KH001' })).defaults).toEqual({
      channel: 'website',
      buyer: BUYER,
      phone: PHONE,
    });
    expect(await quote(w.id, {})).not.toHaveProperty('defaults');
  });

  it('has no buyer or phone for a viewer who may not read parties, and no error', async () => {
    const w = await workspace();
    expect((await quote(w.id, { partyCode: 'KH001' }, clerk)).defaults).toEqual(
      { channel: 'website' },
    );
  });

  it('never logs the suggested personal data', async () => {
    const w = await workspace();
    logged.length = 0;
    await quote(w.id, { partyCode: 'KH001' });
    const text = JSON.stringify(logged);
    expect(text).not.toContain(BUYER);
    expect(text).not.toContain(PHONE);
    expect(text).toContain('cart_sample.quote_cart');
  });
});

describe('commands behind the edit form and the run-at-once action (ca 9, 10)', () => {
  async function cart(w: Seeded) {
    const result = await apply(w.id, 'cart_sample.create_cart', {
      title: 'GIO-001',
      lines: [
        { itemId: w.shirt, quantity: 2 },
        { itemId: w.hat, quantity: 1 },
      ],
    });
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    return z.object({ cartId: z.uuid() }).parse(result.outputs[0]).cartId;
  }

  it('stores int quantities and the unit price the quote suggested', async () => {
    const w = await workspace();
    const cartId = await cart(w);
    const lines = (
      await sql<{
        quantity: number;
        unit_price: number;
        amount: number;
      }>`select quantity, unit_price, amount from cart_sample.cart_line where workspace_id=${w.id} and cart_id=${cartId} order by position`.execute(
        admin,
      )
    ).rows;
    expect(lines).toEqual([
      { quantity: 2, unit_price: 120_000, amount: 240_000 },
      { quantity: 1, unit_price: 50_000, amount: 50_000 },
    ]);
  });

  it('runs the action with no field, then refuses the edit and a second run', async () => {
    const w = await workspace();
    const cartId = await cart(w);
    expect(
      await apply(w.id, 'cart_sample.lock_cart', {
        cartId,
        to: 'locked',
        from: 'open',
      }),
    ).toMatchObject({ status: 'applied' });
    // The state moved on: the same command is refused, nothing changes.
    expect(
      await apply(w.id, 'cart_sample.lock_cart', {
        cartId,
        to: 'locked',
        from: 'open',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'cart_sample.error.state_changed',
    });
    // The edit route still opens; the command decides (§6.8 D).
    expect(
      await apply(w.id, 'cart_sample.update_cart', {
        cartId,
        title: 'GIO-002',
      }),
    ).toMatchObject({ status: 'rejected', code: 'cart_sample.error.locked' });
    const stored = (
      await sql<{
        title: string;
        state: string;
      }>`select title, state from cart_sample.cart where workspace_id=${w.id} and id=${cartId}`.execute(
        admin,
      )
    ).rows[0];
    expect(stored).toEqual({ title: 'GIO-001', state: 'locked' });
  });
});
