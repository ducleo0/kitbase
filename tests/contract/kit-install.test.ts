import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineCommand,
  type CommandBatch,
  type CommandContext,
  type ChangeSet,
  type UserActor,
} from '../../packages/sdk/src/command.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineKit } from '../../packages/sdk/src/kit.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../packages/platform/registry/kit-install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import { createWorkspaceRegistryQuery } from '../../packages/platform/registry/workspace.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  createWorkspaceAccess,
  corePermissions,
  resolvePermissions,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';

const seed = defineCommand({
  name: 'base.seed',
  input: z.object({}),
  output: z.object({}),
  permission: 'base.write',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  handler(ctx: CommandContext<unknown>) {
    ctx.reject('fixture.seed_must_not_run');
  },
});
const base = defineModule({
  id: 'base',
  version: '1.0.0',
  labelKey: 'fixture.label',
  dependsOn: {},
  permissions: [
    { key: 'base.write', labelKey: 'fixture.write' },
    { key: 'base.manage', grant: 'owner_only', labelKey: 'fixture.manage' },
  ],
  commands: [seed],
  queries: [],
  events: [],
  tables: {},
  migrations: './migrations',
  configDefaults: { enabled: true, nested: { module: true, kit: false } },
});
const extra = defineModule({
  id: 'extra',
  version: '1.0.0',
  labelKey: 'fixture.label',
  dependsOn: { base: '^1.0.0' },
  permissions: [],
  commands: [],
  queries: [],
  events: [],
  tables: {},
  migrations: './migrations',
});
const kit = defineKit({
  id: 'fixture',
  version: '1.0.0',
  modules: { base: '^1.0.0', extra: '^1.0.0' },
  config: { base: { enabled: false, nested: { kit: true } } },
  roles: { staff: ['base.write'] },
  seed: [{ command: 'base.seed', input: {} }],
  storefront: { mood: 'fixture', pages: [] },
  onboarding: { questions: [] },
  agent: { vocabulary: { fixture: 'fixture' } },
  automations: [],
});
let registry = createModuleRegistry(
  [...platformModules, base, extra],
  [kit, { ...kit, id: 'other' }],
);
const initialRegistry = registry;
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(corePermissions.map((p) => p.key)),
};
const configure = defineCommand({
  name: 'fixture.configure',
  input: z.object({
    enabled: z.boolean(),
    staffAccountId: z.uuid().optional(),
  }),
  output: z.object({}),
  permission: 'platform.manage_modules',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: CommandContext<unknown>, input) {
    await sql`insert into platform.workspace_overlay(workspace_id,module_id,config) values(${ctx.workspaceId},'base',${JSON.stringify({ enabled: input.enabled })}::jsonb) on conflict(workspace_id,module_id) do update set config=excluded.config`.execute(
      ctx.db,
    );
    if (input.staffAccountId)
      await sql`insert into identity.member(workspace_id,id,account_id,email,role) values(${ctx.workspaceId},${ctx.newId()},${input.staffAccountId},'staff@example.test','staff')`.execute(
        ctx.db,
      );
    return {};
  },
});
const bus = () =>
  new CommandBus({
    tenancy,
    moduleAccess: (db, workspaceId, name) =>
      name === 'fixture.configure'
        ? Promise.resolve(true)
        : createWorkspaceModuleAccess(() => registry).commandGate(
            db,
            workspaceId,
            name,
          ),
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...createKitCommands(() => registry),
      configure,
      seed,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...kitLifecycleEvents,
    ],
  });
const batch = (
  workspaceId: string,
  input: Record<string, unknown> = {},
): CommandBatch => ({
  workspaceId,
  actor,
  source: { kind: 'admin' },
  idempotencyKey: crypto.randomUUID(),
  commands: [
    {
      name: 'platform.install_kit',
      input: { kitId: 'fixture', version: '1.0.0', ...input },
    },
  ],
});
const call = (id: string, name: string, input: unknown) => ({
  ...batch(id),
  commands: [{ name, input }],
});
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus().applyDirect({
      ...batch(id),
      actor: {
        kind: 'account',
        accountId: actor.accountId,
        email: 'owner@example.test',
      },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Kit fixture' } },
      ],
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function draft(input: CommandBatch) {
  const result = await bus().dryRun(input);
  expect(result).toMatchObject({
    status: 'draft',
    preview: { results: [{ ok: true }] },
  });
  return result as ChangeSet;
}
async function state(id: string) {
  const modules = (
    await sql<{
      module_id: string;
      status: string;
    }>`select module_id,status from platform.module_install where workspace_id=${id} order by module_id`.execute(
      admin,
    )
  ).rows;
  const kits = (
    await sql`select kit_id,version from platform.kit_install where workspace_id=${id}`.execute(
      admin,
    )
  ).rows;
  const events = (
    await sql<{
      type: string;
    }>`select type from platform.outbox_event where workspace_id=${id} and type like 'platform.%' order by type`.execute(
      admin,
    )
  ).rows;
  return { modules, kits, events };
}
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
    deployment: { registry, build: 'kit-install-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  tenancy = await createTenancy({
    ...options,
    logger: { info: () => undefined },
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${actor.accountId},'Owner','owner@example.test',true)`.execute(
    admin,
  );
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

it('previews modules, effective config, staff grants and unexecuted metadata without business writes; approves atomically', async () => {
  const id = await workspace();
  const saved = await draft(batch(id));
  expect(saved.preview.results[0]).toMatchObject({
    output: {
      modules: [
        { moduleId: 'base', version: '1.0.0', changed: true },
        { moduleId: 'extra', version: '1.0.0', changed: true },
      ],
      configuration: [
        {
          moduleId: 'base',
          after: { enabled: false, nested: { module: true, kit: true } },
        },
      ],
      staffGrants: ['base.write'],
      presets: {
        executed: false,
        seedExecution: 'unsupported',
        metadata: { seed: kit.seed, storefront: kit.storefront },
      },
    },
  });
  expect(await state(id)).toEqual({ modules: [], kits: [], events: [] });
  expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
    status: 'applied',
  });
  expect(await state(id)).toEqual({
    modules: [
      { module_id: 'base', status: 'active' },
      { module_id: 'extra', status: 'active' },
    ],
    kits: [{ kit_id: 'fixture', version: '1.0.0' }],
    events: [
      { type: 'platform.kit_installed' },
      { type: 'platform.module_installed' },
      { type: 'platform.module_installed' },
    ],
  });
  const read = await createWorkspaceRegistryQuery(registry).execute(
    { actor, tenancy },
    { workspaceId: id },
  );
  expect(read.kit).toEqual(kit);
  expect(read.modules.find((m) => m.id === 'base')?.config).toEqual({
    enabled: false,
    nested: { module: true, kit: true },
  });
  const other = await workspace();
  await tenancy.withWorkspace(other, actor, async (db) => {
    expect(
      (
        await sql`select * from platform.kit_install where workspace_id=${id}`.execute(
          db,
        )
      ).rows,
    ).toEqual([]);
  });
});

it('keeps overlay precedence, resolves current staff policy each request and removes disabled module grants', async () => {
  const id = await workspace();
  const staffAccountId = crypto.randomUUID();
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${staffAccountId},'Staff',${`${staffAccountId}@example.test`},true)`.execute(
    admin,
  );
  await bus().applyDirect(
    call(id, 'platform.install_module', { moduleId: 'base', version: '1.0.0' }),
  );
  await bus().applyDirect(
    call(id, 'fixture.configure', { enabled: true, staffAccountId }),
  );
  const saved = await draft(batch(id));
  expect(saved.preview.results[0]).toMatchObject({
    output: { configuration: [{ moduleId: 'base', after: { enabled: true } }] },
  });
  expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
    status: 'applied',
  });
  const staff: UserActor = { ...actor, role: 'staff', permissions: new Set() };
  const access = createWorkspaceModuleAccess(() => registry);
  const membership = createWorkspaceAccess(
    tenancy,
    async (workspaceId, current) =>
      resolvePermissions({
        role: current.role,
        ...(await access.permissionPolicy(tenancy, workspaceId, current)),
      }),
  );
  expect(await membership.membership(staffAccountId, id)).toMatchObject({
    status: 'active',
    actor: {
      permissions: new Set([
        'identity.view_workspace',
        'identity.view_members',
        'base.write',
      ]),
    },
  });
  const policy = () => access.permissionPolicy(tenancy, id, staff);
  expect(resolvePermissions({ role: 'staff', ...(await policy()) })).toEqual(
    new Set(['identity.view_workspace', 'identity.view_members', 'base.write']),
  );
  expect(
    resolvePermissions({ role: 'staff', ...(await policy()) }).has(
      'base.manage',
    ),
  ).toBe(false);
  await bus().applyDirect(
    call(id, 'platform.uninstall_module', { moduleId: 'extra' }),
  );
  await bus().applyDirect(
    call(id, 'platform.uninstall_module', { moduleId: 'base' }),
  );
  expect(
    resolvePermissions({ role: 'staff', ...(await policy()) }).has(
      'base.write',
    ),
  ).toBe(false);
  const before = await state(id);
  expect(await membership.membership(staffAccountId, id)).toMatchObject({
    status: 'active',
    actor: {
      permissions: new Set([
        'identity.view_workspace',
        'identity.view_members',
      ]),
    },
  });
  expect(await bus().applyDirect(batch(id))).toMatchObject({
    status: 'applied',
  });
  expect(await state(id)).toEqual(before);
  const member = await membership.membership(actor.accountId, id);
  expect(member?.status).toBe('active');
  if (member?.status !== 'active')
    throw new Error('Missing active fixture member');
  expect(member.actor.permissions.has('platform.manage_modules')).toBe(true);
});

it('rejects different kit/version and seed execution without changing existing installation', async () => {
  const id = await workspace();
  for (const input of [{ executeSeed: true }]) {
    expect(await bus().dryRun(batch(id, input))).toMatchObject({
      status: 'draft',
      preview: {
        results: [{ ok: false, code: 'platform.kit_seed_unsupported' }],
      },
    });
    expect(await bus().applyDirect(batch(id, input))).toMatchObject({
      status: 'rejected',
      code: 'platform.kit_seed_unsupported',
    });
  }
  expect(await state(id)).toEqual({ modules: [], kits: [], events: [] });
  expect(await bus().applyDirect(batch(id))).toMatchObject({
    status: 'applied',
  });
  const before = await state(id);
  for (const input of [{ kitId: 'other' }, { version: '1.1.0' }])
    expect(await bus().applyDirect(batch(id, input))).toMatchObject({
      status: 'rejected',
      code: 'platform.kit_change_unsupported',
    });
  expect(await state(id)).toEqual(before);
});

it('rolls back a later module failure including kit, audit and outbox while preserving preexisting active modules', async () => {
  const id = await workspace();
  await bus().applyDirect(
    call(id, 'platform.install_module', { moduleId: 'base', version: '1.0.0' }),
  );
  const before = await state(id);
  const failing = new CommandBus({
    tenancy,
    commands: () => [
      ...createKitCommands(() => registry),
      ...createModuleCommands(() => registry).map((command) =>
        command.name !== 'platform.install_module'
          ? command
          : defineCommand({
              name: 'platform.install_module',
              permission: 'platform.manage_modules',
              sources: ['admin'],
              visibility: 'public',
              risk: 'write',
              agent: 'propose',
              emits: ['platform.module_installed'],
              inverse: { kind: 'none', reason: 'Failure injection fixture' },
              input: z.object({ moduleId: z.string(), version: z.string() }),
              output: z.unknown(),
              async handler(ctx: CommandContext<unknown>, input) {
                const result = await command.run(ctx, input);
                if (input.moduleId === 'extra')
                  ctx.reject('fixture.after_activation');
                return result;
              },
            }),
      ),
    ],
    events: [...moduleLifecycleEvents, ...kitLifecycleEvents],
  });
  expect(await failing.applyDirect(batch(id))).toMatchObject({
    status: 'rejected',
    code: 'fixture.after_activation',
  });
  expect(await state(id)).toEqual(before);
  const changes =
    await sql`select 1 from platform.audit_change where workspace_id=${id} and table_name='platform.kit_install'`.execute(
      admin,
    );
  expect(changes.rows).toEqual([]);
});

it('requires reapproval for configuration or contract changes and checks permissions, membership and agent application', async () => {
  const id = await workspace();
  await bus().applyDirect(
    call(id, 'platform.install_module', { moduleId: 'base', version: '1.0.0' }),
  );
  const saved = await draft(batch(id));
  await bus().applyDirect(call(id, 'fixture.configure', { enabled: true }));
  expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
    status: 'needs_reapproval',
  });
  const changed = await draft(batch(id));
  registry = createModuleRegistry(
    [
      ...platformModules,
      {
        ...base,
        version: '1.1.0',
        permissions: [
          ...base.permissions,
          { key: 'base.new', labelKey: 'fixture.new' },
        ],
      },
      extra,
    ],
    [kit],
  );
  try {
    expect(await bus().applyChangeSet(id, actor, changed.id)).toMatchObject({
      status: 'needs_reapproval',
    });
  } finally {
    registry = initialRegistry;
  }
  const proposal = await draft({ ...batch(id), source: { kind: 'agent' } });
  expect(
    await bus().applyChangeSet(
      id,
      { ...actor, permissions: new Set() },
      proposal.id,
    ),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(
    await bus().applyDirect({
      ...batch(id),
      actor: { ...actor, accountId: crypto.randomUUID() },
    }),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(
    await bus().applyDirect({ ...batch(id), source: { kind: 'agent' } }),
  ).toMatchObject({ status: 'rejected', code: 'command.agent_cannot_apply' });
  expect(await state(id)).toMatchObject({
    kits: [],
    events: [{ type: 'platform.module_installed' }],
  });
});
