// K01-S03: kit "Quản lý bán hàng" on the production registry and a real
// Postgres. Installation, the one-kit rule and staff permissions go through the
// same command bus, query gate and permission resolution as production.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { salesKit } from '../../packages/kits/sales/manifest.js';
import { starterKit } from '../../packages/kits/starter/manifest.js';
import { catalogManifest } from '../../packages/modules/catalog/src/manifest.js';
import { catalogPermissions } from '../../packages/modules/catalog/src/contract.js';
import { inventoryManifest } from '../../packages/modules/inventory/src/manifest.js';
import { inventoryPermissions } from '../../packages/modules/inventory/src/contract.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { ordersManifest } from '../../packages/modules/orders/src/manifest.js';
import { ordersPermissions } from '../../packages/modules/orders/src/contract.js';
import { createApplicationsReader } from '../../packages/platform/registry/applications.js';
import {
  createProductRegistry,
  productApplicationLabels,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../packages/platform/registry/kit-install.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import { readModuleConfigs } from '../../packages/platform/registry/configuration.js';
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
import {
  validateKitManifest,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';

const registry = createProductRegistry();
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
const staffId = crypto.randomUUID();
const installSales = {
  name: 'platform.install_kit',
  input: { kitId: 'sales', version: salesKit.version },
};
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
    deployment: { registry, build: 'sales-kit-test', actor: 'test' },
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
function batch(
  workspaceId: string,
  who: UserActor,
  commands: CommandBatch['commands'] = [installSales],
): CommandBatch {
  return {
    workspaceId,
    actor: who,
    source: { kind: 'admin' },
    commands,
    idempotencyKey: crypto.randomUUID(),
  };
}
async function run(
  workspaceId: string,
  name: string,
  input: unknown,
  who?: UserActor,
) {
  return bus.applyDirect(
    batch(workspaceId, who ?? (await actor(workspaceId)), [{ name, input }]),
  );
}
async function read(id: string, name: string, who: UserActor) {
  return (await access.executeQueries(tenancy, id, who, [{ name, input: {} }]))
    .results[0];
}
async function workspace() {
  const workspaceId = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId,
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
  return workspaceId;
}
async function state(id: string) {
  return {
    modules: (
      await sql<{
        module_id: string;
        version: string;
        status: string;
      }>`select module_id,version,status from platform.module_install where workspace_id=${id} order by module_id`.execute(
        admin,
      )
    ).rows,
    kits: (
      await sql<{
        kit_id: string;
        version: string;
      }>`select kit_id,version from platform.kit_install where workspace_id=${id}`.execute(
        admin,
      )
    ).rows,
    contacts: (
      await sql<{
        id: string;
        name: string;
      }>`select id,name from contacts.contact where workspace_id=${id} order by id`.execute(
        admin,
      )
    ).rows,
    runs: (
      await sql<{
        n: number;
      }>`select count(*)::int as n from platform.command_run where workspace_id=${id}`.execute(
        admin,
      )
    ).rows[0]?.n,
  };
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

it('is data only and passes the C02 validator against the production modules (AC6)', () => {
  expect(JSON.parse(JSON.stringify(salesKit))).toEqual(salesKit);
  const contracts = registry.list().map((module) => ({
    id: module.id,
    permissions: module.permissions,
    commands: module.commands,
    queries: module.queries,
    events: module.events,
    ...(module.rules ? { rules: module.rules } : {}),
  }));
  expect(validateKitManifest(salesKit, contracts)).toEqual(salesKit);
  expect(registry.getKit('sales', salesKit.version)).toEqual(salesKit);
  // Names and summary come from approved copy (C06 reader builds these keys).
  expect(vi['kits.sales.name']).toBe('Quản lý bán hàng');
  expect(vi['kits.sales.summary']).toBeTruthy();
  for (const id of Object.keys(salesKit.modules)) {
    expect(vi).toHaveProperty(`${id}.module.summary`);
    expect(registry.get(id)?.admin?.icon).toBeTruthy();
  }
});

it('contains every merged product module with brief staff grants (AC3, AC5)', () => {
  // AC5: a K01 story that merges a module must add it to this kit; a module
  // that belongs to another kit would be listed here as an exception.
  expect(Object.keys(salesKit.modules).sort()).toEqual(
    registry
      .list()
      .filter((module) => !module.core)
      .map((module) => module.id)
      .sort(),
  );
  for (const [id, range] of Object.entries(salesKit.modules))
    expect(registry.get(id)?.version, `${id} ${range}`).toBeDefined();
  // Sidebar order follows flows/K01.md: Đơn hàng, Sản phẩm, Kho, Liên hệ, Công việc.
  expect(Object.keys(salesKit.modules)).toEqual([
    'orders',
    'catalog',
    'inventory',
    'contacts',
    'tasks',
  ]);
  // K01-S06: orders reads sale price and sellable variants (catalog 1.3.0).
  expect(salesKit.modules.orders).toBe('^1.0.0');
  expect(salesKit.modules.catalog).toBe('^1.3.0');
  expect(salesKit.modules.inventory).toBe('^1.0.0');
  expect(salesKit.roles.staff).toEqual([
    'orders.view',
    'orders.edit',
    'catalog.view_products',
    'inventory.view',
    'contacts.view_contacts',
    'contacts.edit_contacts',
    'tasks.view_tasks',
    'tasks.edit_tasks',
  ]);
  expect(salesKit.roles.staff).toContain(ordersPermissions.view);
  expect(salesKit.roles.staff).toContain(ordersPermissions.edit);
  expect(salesKit.roles.staff).not.toContain(catalogPermissions.edit);
  expect(salesKit.roles.staff).not.toContain(catalogPermissions.viewCost);
  expect(salesKit.roles.staff).toContain(inventoryPermissions.view);
  expect(salesKit.roles.staff).not.toContain(inventoryPermissions.adjust);
  // Contacts and tasks exactly as in the starter kit.
  expect(
    salesKit.roles.staff.filter(
      (key) =>
        !key.startsWith('orders.') &&
        !key.startsWith('catalog.') &&
        !key.startsWith('inventory.'),
    ),
  ).toEqual(starterKit.roles.staff);
  // AC4: low-stock threshold and order code prefix from the K01 brief.
  expect(salesKit.config).toEqual({
    inventory: { lowThreshold: 3 },
    orders: { codePrefix: 'DH' },
  });
});

it('previews modules, configuration and staff grants, then enables all in one run on approval (AC1)', async () => {
  const id = await workspace();
  const who = await actor(id);
  const before = await state(id);
  const draft = await bus.dryRun(batch(id, who));
  expect(draft).toMatchObject({
    status: 'draft',
    preview: {
      results: [
        {
          ok: true,
          output: {
            kitId: 'sales',
            changed: true,
            modules: [
              {
                moduleId: 'catalog',
                version: catalogManifest.version,
                changed: true,
              },
              {
                moduleId: 'contacts',
                version: contactsManifest.version,
                changed: true,
              },
              {
                moduleId: 'inventory',
                version: inventoryManifest.version,
                changed: true,
              },
              {
                moduleId: 'orders',
                version: ordersManifest.version,
                changed: true,
              },
              {
                moduleId: 'tasks',
                version: tasksManifest.version,
                changed: true,
              },
            ],
            configuration: [
              {
                moduleId: 'inventory',
                before: { lowThreshold: 3 },
                after: { lowThreshold: 3 },
              },
              {
                moduleId: 'orders',
                before: { codePrefix: 'DH' },
                after: { codePrefix: 'DH' },
              },
            ],
            staffGrants: [
              'catalog.view_products',
              'contacts.edit_contacts',
              'contacts.view_contacts',
              'inventory.view',
              'orders.edit',
              'orders.view',
              'tasks.edit_tasks',
              'tasks.view_tasks',
            ],
            presets: { executed: false, metadata: {} },
          },
        },
      ],
    },
  });
  expect(await state(id)).toEqual(before);
  if (draft.status !== 'draft') throw new Error('Missing draft');
  const applied = await bus.applyChangeSet(id, who, draft.id);
  expect(applied).toMatchObject({ status: 'applied' });
  const after = await state(id);
  expect(after.modules).toEqual([
    {
      module_id: 'catalog',
      version: catalogManifest.version,
      status: 'active',
    },
    {
      module_id: 'contacts',
      version: contactsManifest.version,
      status: 'active',
    },
    {
      module_id: 'inventory',
      version: inventoryManifest.version,
      status: 'active',
    },
    {
      module_id: 'orders',
      version: ordersManifest.version,
      status: 'active',
    },
    { module_id: 'tasks', version: tasksManifest.version, status: 'active' },
  ]);
  expect(after.kits).toEqual([{ kit_id: 'sales', version: '1.2.0' }]);
  // One approval, one run: every lifecycle event carries the same run.
  const runs = (
    await sql<{
      command_run_id: string;
    }>`select distinct command_run_id from platform.outbox_event where workspace_id=${id} and type in ('platform.module_installed','platform.kit_installed')`.execute(
      admin,
    )
  ).rows;
  expect(runs).toHaveLength(1);
  if (applied.status !== 'applied') throw new Error('Not applied');
  expect(runs[0]?.command_run_id).toBe(applied.runId);

  // The C06 reader now lists the installed kit with live module states and
  // the staff permission labels the draft screen shows.
  const applications = await createApplicationsReader(
    tenancy,
    registry,
    productApplicationLabels,
  )(id, who);
  expect(applications.kits).toEqual([
    expect.objectContaining({
      id: 'sales',
      labelKey: 'kits.sales.name',
      summaryKey: 'kits.sales.summary',
      installed: true,
      modules: [
        {
          id: 'catalog',
          labelKey: 'catalog.module.label',
          summaryKey: 'catalog.module.summary',
          status: 'active',
          staffPermissionKeys: ['permissions.catalog.view'],
        },
        {
          id: 'contacts',
          labelKey: 'contacts.module.label',
          summaryKey: 'contacts.module.summary',
          status: 'active',
          // Installed snapshots keep declarations in canonical order.
          staffPermissionKeys: [
            'permissions.contacts.edit',
            'permissions.contacts.view',
          ],
        },
        {
          id: 'inventory',
          labelKey: 'inventory.module.label',
          summaryKey: 'inventory.module.summary',
          status: 'active',
          // Staff view stock only: no nhập tồn đầu / điều chỉnh tồn.
          staffPermissionKeys: ['permissions.inventory.view'],
        },
        {
          id: 'orders',
          labelKey: 'orders.module.label',
          summaryKey: 'orders.module.summary',
          status: 'active',
          staffPermissionKeys: [
            'permissions.orders.edit',
            'permissions.orders.view',
          ],
        },
        {
          id: 'tasks',
          labelKey: 'tasks.module.label',
          summaryKey: 'tasks.module.summary',
          status: 'active',
          // Installed snapshots keep declarations in canonical order.
          staffPermissionKeys: [
            'permissions.tasks.edit',
            'permissions.tasks.view',
          ],
        },
      ],
    }),
  ]);
});

it('offers both production kits to a new workspace (AC1)', async () => {
  const id = await workspace();
  const applications = await createApplicationsReader(
    tenancy,
    registry,
    productApplicationLabels,
  )(id, await actor(id));
  expect(applications.kits.map((kit) => [kit.id, kit.installed])).toEqual([
    ['sales', false],
    ['starter', false],
  ]);
});

it('rejects the sales kit where the starter kit is installed, leaving data and kit unchanged (AC2)', async () => {
  const id = await workspace();
  expect(
    await run(id, 'platform.install_kit', {
      kitId: 'starter',
      version: starterKit.version,
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'contacts.create_contact', { name: 'Khách cũ' }),
  ).toMatchObject({ status: 'applied' });
  const before = await state(id);
  const draft = await bus.dryRun(batch(id, await actor(id)));
  expect(draft).toMatchObject({
    status: 'draft',
    preview: {
      results: [{ ok: false, code: 'platform.kit_change_unsupported' }],
    },
  });
  expect(await bus.applyDirect(batch(id, await actor(id)))).toMatchObject({
    status: 'rejected',
    code: 'platform.kit_change_unsupported',
  });
  const after = await state(id);
  expect({ ...after, runs: undefined }).toEqual({ ...before, runs: undefined });
  expect(after.kits).toEqual([{ kit_id: 'starter', version: '1.0.0' }]);
  expect(after.modules.map((m) => m.module_id)).toEqual(['contacts', 'tasks']);
});

it('gives staff product view without edit or cost, and contacts and tasks as the starter kit (AC3)', async () => {
  const id = await workspace();
  expect(await bus.applyDirect(batch(id, await actor(id)))).toMatchObject({
    status: 'applied',
  });
  const created = await run(id, 'catalog.create_product', {
    name: 'Áo thun',
    price: 150_000,
    cost: 80_000,
  });
  if (created.status !== 'applied') throw new Error('Product failed');
  const { productId } = created.outputs[0] as { productId: string };
  const hoa = await staff(id);
  expect(hoa.permissions.has(catalogPermissions.view)).toBe(true);
  expect(hoa.permissions.has(catalogPermissions.edit)).toBe(false);
  expect(hoa.permissions.has(catalogPermissions.viewCost)).toBe(false);
  // K01-S04: staff see stock, never open or adjust it; threshold from the kit.
  expect(hoa.permissions.has(inventoryPermissions.view)).toBe(true);
  expect(hoa.permissions.has(inventoryPermissions.adjust)).toBe(false);
  expect((await read(id, 'inventory.search_stock', hoa))?.ok).toBe(true);
  // K01-S06: staff create and edit orders; code prefix from the kit.
  expect(hoa.permissions.has(ordersPermissions.view)).toBe(true);
  expect(hoa.permissions.has(ordersPermissions.edit)).toBe(true);
  expect((await read(id, 'orders.search_orders', hoa))?.ok).toBe(true);
  const configs = await tenancy.withWorkspace(id, await actor(id), (db) =>
    readModuleConfigs(db, id),
  );
  expect(configs.get('inventory')).toEqual({ lowThreshold: 3 });
  expect(configs.get('orders')).toEqual({ codePrefix: 'DH' });

  const listed = await read(id, 'catalog.search_products', hoa);
  if (!listed?.ok) throw new Error('Staff product list failed');
  const items = (listed.data as { items: Record<string, unknown>[] }).items;
  expect(items).toEqual([
    expect.objectContaining({ id: productId, price: 150_000 }),
  ]);
  expect(items[0]).not.toHaveProperty('cost');
  expect(
    await read(id, 'catalog.search_products_with_cost', hoa),
  ).toMatchObject({ ok: false, code: 'workspace.forbidden' });
  const schema = await read(id, 'platform.get_workspace_schema', hoa);
  if (!schema?.ok) throw new Error('Schema failed');
  const catalogViews =
    workspaceSchemaOutput
      .parse(schema.data)
      .modules.find((m) => m.id === 'catalog')?.views ?? [];
  expect(catalogViews.map((v) => `${v.entity}:${v.kind}`)).toEqual([
    'catalog.product:list',
    'catalog.product:detail',
    // K01-S02: variants open from the product page, without cost for staff.
    'catalog.variant:list',
    'catalog.variant:detail',
    'catalog.category:list',
    'catalog.category:detail',
  ]);
  expect(JSON.stringify(catalogViews)).not.toContain('cost');

  const before = await state(id);
  for (const [name, input] of [
    ['catalog.create_product', { name: 'Quần', price: 1 }],
    ['catalog.update_product', { productId, price: 1 }],
    ['catalog.create_category', { name: 'Áo' }],
  ] as const)
    expect(await run(id, name, input, hoa)).toMatchObject({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
  expect({ ...(await state(id)), runs: undefined }).toEqual({
    ...before,
    runs: undefined,
  });

  const contact = await run(
    id,
    'contacts.create_contact',
    { name: 'Chị Hoa' },
    hoa,
  );
  if (contact.status !== 'applied') throw new Error('Contact failed');
  const { contactId } = contact.outputs[0] as { contactId: string };
  const task = await run(
    id,
    'tasks.create_task',
    { title: 'Gọi lại', contactId },
    hoa,
  );
  if (task.status !== 'applied') throw new Error('Task failed');
  const { taskId } = task.outputs[0] as { taskId: string };
  for (const [name, input] of [
    ['contacts.update_contact', { contactId, name: 'Chị Hoa Lê' }],
    ['tasks.update_task', { taskId, title: 'Gọi lại chiều nay' }],
  ] as const)
    expect(await run(id, name, input, hoa)).toMatchObject({
      status: 'applied',
    });
  // Installing kits and modules stays with the owner.
  expect(
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' }, hoa),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
});

it('enables a module of the kit again with the module command, without reinstalling the kit (AC5)', async () => {
  const id = await workspace();
  expect(await bus.applyDirect(batch(id, await actor(id)))).toMatchObject({
    status: 'applied',
  });
  // Since K01-S04 catalog is a dependency of inventory; tasks has none.
  expect(
    await run(id, 'platform.uninstall_module', { moduleId: 'tasks' }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'platform.install_module', {
      moduleId: 'tasks',
      version: tasksManifest.version,
    }),
  ).toMatchObject({ status: 'applied' });
  expect((await state(id)).kits).toEqual([
    { kit_id: 'sales', version: '1.2.0' },
  ]);
  // A later kit version is not a reinstall path (ADR-016 §3).
  expect(
    await run(id, 'platform.install_kit', { kitId: 'sales', version: '1.3.0' }),
  ).toMatchObject({
    status: 'rejected',
    code: 'platform.kit_change_unsupported',
  });
});
