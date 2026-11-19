import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import type {
  ChangeSet,
  UserActor,
  CommandBatch,
  CommandContext,
} from '../../packages/sdk/src/command.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { corePermissions } from '../../packages/platform/identity/permissions.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';
import { defineCommand } from '../../packages/sdk/src/command.js';
import { z } from 'zod';
import { defineQuery } from '../../packages/sdk/src/query.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';

const writeRecord = defineCommand({
  name: 'base.write',
  permission: 'base.write',
  input: z.object({ id: z.uuid(), value: z.number().int() }),
  output: z.object({}),
  sources: ['admin', 'undo'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  audit: { input: ['id'] },
  inverse: {
    kind: 'command',
    build: ({ input }) => [
      {
        name: 'base.delete',
        input: { id: (input as Record<string, unknown>).id },
      },
    ],
  },
  async handler(ctx: CommandContext<unknown>, input) {
    await sql`insert into base.record(workspace_id,id,value) values (${ctx.workspaceId},${input.id},${input.value})`.execute(
      ctx.db,
    );
    return {};
  },
});
const deleteRecord = defineCommand({
  name: 'base.delete',
  permission: 'base.write',
  input: z.object({ id: z.uuid() }),
  output: z.object({}),
  sources: ['admin', 'undo'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: CommandContext<unknown>, input) {
    await sql`delete from base.record where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return {};
  },
});
let afterDisable: (() => Promise<void>) | undefined;
const nestedWrite = defineCommand({
  name: 'base.disable_then_write',
  permission: 'base.write',
  input: z.object({ write: z.boolean() }),
  output: z.object({}),
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: CommandContext<unknown>, input) {
    await ctx.execute({
      name: 'platform.uninstall_module',
      input: { moduleId: 'base' },
    });
    await afterDisable?.();
    if (input.write)
      await ctx.execute({
        name: 'base.write',
        input: { id: ctx.newId(), value: 123 },
      });
    return {};
  },
});
const readRecords = defineQuery({
  name: 'base.read',
  permission: 'base.write',
  input: z.object({}),
  output: z.array(z.object({ id: z.string(), value: z.number() })),
  async handler(ctx: { actor: UserActor; db: Transaction<unknown> }) {
    return (
      await sql<{
        id: string;
        value: number;
      }>`select id,value from base.record order by id`.execute(ctx.db)
    ).rows;
  },
});

const fixture = (
  id: string,
  dependsOn: Record<string, string> = {},
  core = false,
) =>
  defineModule({
    id,
    version: '1.0.0',
    labelKey: 'fixture.label',
    dependsOn,
    core,
    permissions:
      id === 'base' ? [{ key: 'base.write', labelKey: 'fixture.write' }] : [],
    commands: id === 'base' ? [writeRecord, deleteRecord, nestedWrite] : [],
    queries:
      id === 'base'
        ? [
            readRecords,
            defineCollectionQuery({
              name: 'base.list',
              entity: 'base.record',
              permission: 'base.write',
              fields: ['value'],
              filters: [],
            }),
          ]
        : [],
    events: [],
    tables:
      id === 'base'
        ? {
            record: {
              labelKey: 'fixture.record',
              columns: {
                workspace_id: { kind: 'id' },
                id: { kind: 'id' },
                value: { kind: 'int' },
              },
            },
          }
        : {},
    migrations: './migrations',
    configDefaults: { enabled: true },
    ...(id === 'base'
      ? {
          agent: { tools: [{ use: 'base.write' }, { use: 'base.read' }] },
          admin: {
            views: [
              {
                entity: 'base.record',
                kind: 'list',
                permission: 'base.write',
                query: 'base.list',
                // Integer data remains queryable, outside the admin list renderer.
                columns: [],
              },
            ],
          },
        }
      : {}),
  });
let registry = createModuleRegistry([
  ...platformModules,
  fixture('base'),
  fixture('extra', { base: '^1.0.0' }),
  fixture('leaf', { extra: '^1.0.0' }),
]);
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const bus = (gated = false) =>
  new CommandBus({
    tenancy,
    ...(gated
      ? {
          moduleAccess: createWorkspaceModuleAccess(() => registry).commandGate,
        }
      : {}),
    commands: () => [
      writeRecord,
      deleteRecord,
      nestedWrite,
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      defineCommand({
        name: 'fixture.configure',
        input: z.object({ enabled: z.boolean() }),
        output: z.object({}),
        permission: 'platform.manage_modules',
        sources: ['admin'],
        visibility: 'public',
        risk: 'write',
        agent: 'forbidden',
        emits: [],
        inverse: { kind: 'none', reason: 'fixture' },
        async handler(ctx: CommandContext<unknown>, input) {
          await sql`insert into platform.workspace_overlay(workspace_id,module_id,config) values(${ctx.workspaceId},'base',${JSON.stringify(input)}::jsonb) on conflict(workspace_id,module_id) do update set config=excluded.config`.execute(
            ctx.db,
          );
          return {};
        },
      }),
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents],
  });
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(corePermissions.map((p) => p.key)),
};
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus().applyDirect({
      workspaceId: id,
      actor: {
        kind: 'account',
        accountId: actor.accountId,
        email: 'owner@example.test',
      },
      source: { kind: 'admin' },
      commands: [
        {
          name: 'identity.create_workspace',
          input: { name: 'Install fixture' },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
const batch = (
  workspaceId: string,
  id = 'extra',
  version = '1.0.0',
): CommandBatch => ({
  workspaceId,
  actor,
  source: { kind: 'admin' },
  commands: [
    { name: 'platform.install_module', input: { moduleId: id, version } },
  ],
  idempotencyKey: crypto.randomUUID(),
});
async function draft(input: CommandBatch) {
  const result = await bus().dryRun(input);
  expect(result).toMatchObject({ status: 'draft' });
  const saved = result as ChangeSet;
  expect(saved.preview.results.every((r) => r.ok)).toBe(true);
  return saved;
}
async function state(id: string) {
  return (
    await sql<{
      module_id: string;
      status: string;
    }>`select module_id,status from platform.module_install where workspace_id=${id} order by module_id`.execute(
      admin,
    )
  ).rows;
}
async function events(id: string) {
  return (
    await sql`select 1 from platform.outbox_event where workspace_id=${id} and type like 'platform.module_%'`.execute(
      admin,
    )
  ).rows.length;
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
  const base = registry.get('base');
  if (!base) throw new Error('Missing fixture manifest');
  await migrateDatabase({
    ...options,
    moduleMigrations: [
      {
        manifest: base,
        directory: new URL('./fixtures/module-install/', import.meta.url),
      },
    ],
    deployment: { registry, build: 'install-test', actor: 'test' },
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

it('C05-S05: workspace metadata uses active installation state and current actor permissions', async () => {
  const id = await workspace();
  const other = await workspace();
  const owner = {
    ...actor,
    permissions: new Set([...actor.permissions, 'base.write']),
  };
  const access = createWorkspaceModuleAccess(() => registry);
  const schema = async (workspaceId: string, current = owner) => {
    const response = await access.executeQueries(
      tenancy,
      workspaceId,
      current,
      [{ name: 'platform.get_workspace_schema', input: {} }],
    );
    const result = response.results[0];
    expect(result?.ok).toBe(true);
    return (
      result as {
        ok: true;
        data: { modules: { id: string; views: { entity: string }[] }[] };
      }
    ).data;
  };
  expect(
    (await schema(id)).modules.some((module) => module.id === 'base'),
  ).toBe(false);
  expect(await bus(true).applyDirect(batch(id, 'base'))).toMatchObject({
    status: 'applied',
  });
  expect(
    (await schema(id)).modules.find((module) => module.id === 'base')?.views,
  ).toMatchObject([{ entity: 'base.record' }]);
  expect(
    (await schema(other)).modules.some((module) => module.id === 'base'),
  ).toBe(false);
  expect(
    (await schema(id, actor)).modules.find((module) => module.id === 'base')
      ?.views,
  ).toEqual([]);
  const preview = await draft({
    ...batch(id),
    commands: [
      { name: 'platform.uninstall_module', input: { moduleId: 'base' } },
    ],
  });
  expect(await bus(true).applyChangeSet(id, actor, preview.id)).toMatchObject({
    status: 'applied',
  });
  expect(
    (await schema(id)).modules.some((module) => module.id === 'base'),
  ).toBe(false);
});

function lifecycleTests() {
  it('disables through approval, blocks stale commands/queries per workspace, reinstalls unchanged data and undoes uninstall', async () => {
    const id = await workspace();
    const other = await workspace();
    const owner = {
      ...actor,
      permissions: new Set([...actor.permissions, 'base.write']),
    };
    const access = createWorkspaceModuleAccess(() => registry);
    const invoke = (workspaceId: string, name: string, input: unknown) => ({
      ...batch(workspaceId),
      actor: owner,
      commands: [{ name, input }],
    });
    const write = (workspaceId: string, value: number) =>
      invoke(workspaceId, 'base.write', { id: crypto.randomUUID(), value });
    expect(await bus(true).applyDirect(write(id, 1))).toMatchObject({
      status: 'rejected',
      code: 'platform.module_unavailable',
    });
    await bus(true).applyDirect(batch(id, 'base'));
    await bus(true).applyDirect(batch(other, 'base'));
    const written = await bus(true).applyDirect(write(id, 42));
    expect(written).toMatchObject({
      status: 'applied',
    });
    const before = await access.executeQuery(
      tenancy,
      id,
      owner,
      readRecords,
      {},
    );
    const stale = (await bus(true).dryRun(write(id, 99))) as ChangeSet;
    const uninstall = invoke(id, 'platform.uninstall_module', {
      moduleId: 'base',
    });
    const preview = (await bus(true).dryRun(uninstall)) as ChangeSet;
    expect(await state(id)).toContainEqual({
      module_id: 'base',
      status: 'active',
    });
    const result = await bus(true).applyChangeSet(id, owner, preview.id);
    expect(result).toMatchObject({ status: 'applied' });
    expect(await state(id)).toContainEqual({
      module_id: 'base',
      status: 'disabled',
    });
    expect(await bus(true).applyChangeSet(id, owner, stale.id)).toMatchObject({
      status: 'rejected',
      code: 'platform.module_unavailable',
    });
    expect(await bus(true).applyDirect(write(id, 2))).toMatchObject({
      status: 'rejected',
      code: 'platform.module_unavailable',
    });
    expect(
      await bus(true).undo(
        id,
        owner,
        written.status === 'applied' ? written.runId : '',
      ),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.module_unavailable',
    });
    await expect(
      access.executeQuery(tenancy, id, owner, readRecords, {}),
    ).rejects.toThrow('platform.module_unavailable');
    expect(
      (await access.capabilities(tenancy, id, owner)).some(
        (m) => m.id === 'base',
      ),
    ).toBe(false);
    expect(
      (await access.capabilities(tenancy, other, owner)).some(
        (m) => m.id === 'base',
      ),
    ).toBe(true);
    const visibleBase = (await access.capabilities(tenancy, other, owner)).find(
      (m) => m.id === 'base',
    );
    expect(visibleBase?.commands.map((command) => command.name)).toContain(
      'base.write',
    );
    expect(visibleBase?.queries.map((query) => query.name)).toEqual([
      'base.read',
      // The admin fixture now declares its collection contract (C05-S01).
      'base.list',
    ]);
    expect(visibleBase?.admin?.views.map((view) => view.entity)).toEqual([
      'base.record',
    ]);
    expect(visibleBase).toMatchObject({
      tools: [
        { use: 'base.write', risk: 'write' },
        { use: 'base.read', risk: 'read' },
      ],
    });
    expect(await bus(true).applyDirect(write(other, 7))).toMatchObject({
      status: 'applied',
    });
    const count = await events(id);
    expect(
      await bus(true).applyDirect({
        ...uninstall,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).toMatchObject({ status: 'applied' });
    expect(await events(id)).toBe(count);
    const undo = (await bus(true).undo(
      id,
      owner,
      result.status === 'applied' ? result.runId : '',
    )) as ChangeSet;
    expect(await bus(true).applyChangeSet(id, owner, undo.id)).toMatchObject({
      status: 'applied',
    });
    expect(
      await access.executeQuery(tenancy, id, owner, readRecords, {}),
    ).toEqual(before);
    const revoked = {
      ...owner,
      role: 'staff' as const,
      permissions: new Set<string>(),
    };
    expect(
      await bus(true).applyDirect({ ...write(id, 100), actor: revoked }),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    await expect(
      access.executeQuery(tenancy, id, revoked, readRecords, {}),
    ).rejects.toThrow('workspace.forbidden');
  });

  it('rejects core, lists blocking dependents, enforces permission and membership on lifecycle operations', async () => {
    const id = await workspace();
    await bus(true).applyDirect(batch(id, 'leaf'));
    const uninstall = (moduleId: string) => ({
      ...batch(id),
      commands: [{ name: 'platform.uninstall_module', input: { moduleId } }],
    });
    const blocked = await bus(true).dryRun(uninstall('base'));
    expect(blocked).toMatchObject({
      status: 'draft',
      preview: {
        results: [
          {
            ok: false,
            code: 'platform.module_has_dependents',
            details: { paths: ['extra', 'leaf'] },
          },
        ],
      },
    });
    expect(await bus(true).dryRun(uninstall('identity'))).toMatchObject({
      status: 'draft',
      preview: { results: [{ ok: false, code: 'platform.core_module' }] },
    });
    expect(
      await bus(true).applyDirect({
        ...uninstall('extra'),
        actor: { ...actor, permissions: new Set() },
      }),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(
      await bus(true).applyDirect({
        ...uninstall('extra'),
        actor: { ...actor, accountId: crypto.randomUUID() },
      }),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await state(id)).toEqual([
      { module_id: 'base', status: 'active' },
      { module_id: 'extra', status: 'active' },
      { module_id: 'leaf', status: 'active' },
    ]);
  });

  it('serializes disable with concurrent apply and rejects nested writes atomically without cached active state', async () => {
    const id = await workspace();
    await bus(true).applyDirect(batch(id, 'base'));
    const owner = {
      ...actor,
      permissions: new Set([...actor.permissions, 'base.write']),
    };
    const nested = (write: boolean) => ({
      ...batch(id),
      actor: owner,
      commands: [{ name: 'base.disable_then_write', input: { write } }],
    });
    const count = await events(id);
    expect(await bus(true).applyDirect(nested(true))).toMatchObject({
      status: 'rejected',
      code: 'platform.module_unavailable',
    });
    expect(await state(id)).toContainEqual({
      module_id: 'base',
      status: 'active',
    });
    expect(await events(id)).toBe(count);
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    afterDisable = async () => {
      entered();
      await held;
    };
    const disabling = bus(true).applyDirect(nested(false));
    await ready;
    try {
      const lock = await admin.transaction().execute(
        async (db) =>
          (
            await sql<{
              locked: boolean;
            }>`select pg_try_advisory_xact_lock(hashtextextended(${id},0)) as locked`.execute(
              db,
            )
          ).rows[0]?.locked,
      );
      expect(lock).toBe(false);
      const writing = bus(true).applyDirect({
        ...batch(id),
        actor: owner,
        commands: [
          { name: 'base.write', input: { id: crypto.randomUUID(), value: 88 } },
        ],
      });
      release();
      expect(await disabling).toMatchObject({ status: 'applied' });
      expect(await writing).toMatchObject({
        status: 'rejected',
        code: 'platform.module_unavailable',
      });
      expect(await events(id)).toBe(count + 1);
    } finally {
      release();
      afterDisable = undefined;
      await disabling;
    }
  });

  it('QA: shares one install-state read across gates in a transaction without lifecycle writes', async () => {
    const id = await workspace();
    await bus(true).applyDirect(batch(id, 'base'));
    const access = createWorkspaceModuleAccess(() => registry);
    await tenancy.withWorkspace(id, actor, async (db) => {
      let stateReads = 0;
      const measured = db.withPlugin({
        transformQuery(args) {
          if (JSON.stringify(args.node).includes('module_install'))
            stateReads++;
          return args.node;
        },
        transformResult(args) {
          return Promise.resolve(args.result);
        },
      });
      expect(await access.commandGate(measured, id, 'base.write')).toBe(true);
      expect(await access.commandGate(measured, id, 'base.delete')).toBe(true);
      expect(stateReads).toBe(1);
    });
  });

  it('measures gate query count/p95 and rereads lifecycle state in the same access instance', async () => {
    const id = await workspace();
    await bus(true).applyDirect(batch(id, 'base'));
    const access = createWorkspaceModuleAccess(() => registry);
    const samples = { baseline: [] as number[], gated: [] as number[] };
    for (let i = 0; i < 20; i++) {
      // Alternate order so connection/fixture warm-up does not favor either path.
      const modes =
        i % 2
          ? (['gated', 'baseline'] as const)
          : (['baseline', 'gated'] as const);
      for (const mode of modes) {
        await tenancy.withWorkspace(id, actor, async (db) => {
          let queries = 0;
          let stateReads = 0;
          const measured = db.withPlugin({
            transformQuery(args) {
              queries++;
              if (JSON.stringify(args.node).includes('module_install'))
                stateReads++;
              return args.node;
            },
            transformResult(args) {
              return Promise.resolve(args.result);
            },
          });
          const start = performance.now();
          if (mode === 'gated') {
            expect(await access.commandGate(measured, id, 'base.write')).toBe(
              true,
            );
            expect(await access.commandGate(measured, id, 'base.delete')).toBe(
              true,
            );
          }
          await sql`select id,value from base.record where workspace_id=${id}`.execute(
            measured,
          );
          samples[mode].push(performance.now() - start);
          expect(stateReads).toBe(mode === 'gated' ? 1 : 0);
          expect(queries).toBe(mode === 'gated' ? 3 : 1);
        });
      }
    }
    const p95 = (values: number[]) => {
      const value = [...values].sort((a, b) => a - b)[
        Math.ceil(values.length * 0.95) - 1
      ];
      if (value === undefined) throw new Error('Missing benchmark samples');
      return value;
    };
    const baselineP95 = p95(samples.baseline);
    const gatedP95 = p95(samples.gated);
    console.info(
      JSON.stringify({
        gateQueries: 2,
        installStateQueries: 1,
        samplesPerMode: samples.gated.length,
        baselineP95Ms: Number(baselineP95.toFixed(2)),
        gatedP95Ms: Number(gatedP95.toFixed(2)),
        deltaP95Ms: Number((gatedP95 - baselineP95).toFixed(2)),
      }),
    );
    await bus(true).applyDirect({
      ...batch(id),
      commands: [
        { name: 'platform.uninstall_module', input: { moduleId: 'base' } },
      ],
    });
    await tenancy.withWorkspace(id, actor, async (db) => {
      expect(await access.commandGate(db, id, 'base.write')).toBe(false);
    });
  });
}

it('previews exact dependency/config plan without committed install, then approves atomically and replays once', async () => {
  const id = await workspace();
  const input = batch(id);
  const saved = await draft(input);
  expect(saved.preview.results[0]).toMatchObject({
    output: {
      modules: [
        { moduleId: 'base', version: '1.0.0', config: { enabled: true } },
        { moduleId: 'extra', version: '1.0.0' },
      ],
    },
  });
  expect(await state(id)).toEqual([]);
  expect(await events(id)).toBe(0);
  const applied = await bus().applyChangeSet(id, actor, saved.id);
  expect(applied).toMatchObject({ status: 'applied' });
  expect(await state(id)).toEqual([
    { module_id: 'base', status: 'active' },
    { module_id: 'extra', status: 'active' },
  ]);
  expect(await events(id)).toBe(2);
  expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
    status: 'applied',
    replayed: true,
  });
  expect(await bus().applyDirect(input)).toMatchObject({ status: 'applied' });
  expect(await events(id)).toBe(2);
  expect(await bus().applyDirect(batch(id))).toMatchObject({
    status: 'applied',
  });
  expect(await events(id)).toBe(2);
  const run = applied.status === 'applied' ? applied.runId : '';
  const undo = await bus().undo(id, actor, run);
  expect(undo).toMatchObject({ status: 'draft' });
  expect(
    await bus().applyChangeSet(id, actor, (undo as ChangeSet).id),
  ).toMatchObject({ status: 'applied' });
  expect(await state(id)).toEqual([
    { module_id: 'base', status: 'disabled' },
    { module_id: 'extra', status: 'disabled' },
  ]);
});

it('rolls back prior dependency writes and outbox when a later installation fails; executes no DDL', async () => {
  const id = await workspace();
  expect((await sql`select * from base.record`.execute(admin)).rows).toEqual(
    [],
  );
  await sql`create function public.fail_install() returns trigger language plpgsql as $$ begin if new.module_id='extra' then raise exception 'fixture install failure'; end if; return new; end $$`.execute(
    admin,
  );
  await sql`create trigger fixture_fail before insert on platform.module_install for each row execute function public.fail_install()`.execute(
    admin,
  );
  try {
    expect(await bus().applyDirect(batch(id))).toMatchObject({
      status: 'failed',
    });
  } finally {
    await sql`drop trigger fixture_fail on platform.module_install`.execute(
      admin,
    );
  }
  expect(await state(id)).toEqual([]);
  expect(await events(id)).toBe(0);
  await sql`create table public.ddl_probe(count integer)`.execute(admin);
  await sql`create function public.track_ddl() returns event_trigger language plpgsql as $$ begin insert into public.ddl_probe values (1); end $$`.execute(
    admin,
  );
  await sql`create event trigger fixture_ddl on ddl_command_start execute function public.track_ddl()`.execute(
    admin,
  );
  try {
    const saved = await draft(batch(id));
    expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
      status: 'applied',
    });
    expect(
      (await sql`select * from public.ddl_probe`.execute(admin)).rows,
    ).toEqual([]);
    expect((await sql`select * from base.record`.execute(admin)).rows).toEqual(
      [],
    );
  } finally {
    await sql`drop event trigger fixture_ddl`.execute(admin);
  }
});

it('previews merged overlays and requires reapproval when configuration changes', async () => {
  const id = await workspace();
  await bus().applyDirect(batch(id, 'base'));
  const configure = (enabled: boolean) =>
    bus().applyDirect({
      ...batch(id),
      commands: [{ name: 'fixture.configure', input: { enabled } }],
    });
  expect(await configure(false)).toMatchObject({ status: 'applied' });
  const saved = await draft(batch(id));
  expect(saved.preview.results[0]).toMatchObject({
    output: {
      modules: [
        { moduleId: 'base', config: { enabled: false } },
        { moduleId: 'extra' },
      ],
    },
  });
  expect(await configure(true)).toMatchObject({ status: 'applied' });
  expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
    status: 'needs_reapproval',
  });
  expect(await state(id)).toEqual([{ module_id: 'base', status: 'active' }]);
});

it('checks current permission set, membership and agent apply policy, independent of role', async () => {
  const id = await workspace();
  const saved = await draft(batch(id));
  expect(
    await bus().applyChangeSet(
      id,
      { ...actor, permissions: new Set() },
      saved.id,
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
  const proposal = await draft({ ...batch(id), source: { kind: 'agent' } });
  expect(await state(id)).toEqual([]);
  expect(
    await bus().applyChangeSet(id, { ...actor, role: 'staff' }, proposal.id),
  ).toMatchObject({ status: 'applied' });
  expect(await state(await workspace())).toEqual([]);
});

it('requires reapproval when installation or permission context changes and refuses upgrades', async () => {
  const id = await workspace();
  const saved = await draft(batch(id));
  expect(await bus().applyDirect(batch(id, 'base'))).toMatchObject({
    status: 'applied',
  });
  expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
    status: 'needs_reapproval',
  });
  expect(await state(id)).toEqual([{ module_id: 'base', status: 'active' }]);
  const next = await draft(batch(id));
  expect(
    await bus().applyChangeSet(
      id,
      { ...actor, permissions: new Set([...actor.permissions, 'fixture.new']) },
      next.id,
    ),
  ).toMatchObject({ status: 'needs_reapproval' });
  expect(await bus().applyDirect(batch(id, 'base', '2.0.0'))).toMatchObject({
    status: 'rejected',
    code: 'platform.module_upgrade_unsupported',
  });
});

it('keeps registered core available for existing and new workspaces without install rows/events', async () => {
  for (const id of [await workspace(), await workspace()]) {
    for (const moduleId of ['identity', 'commands', 'platform']) {
      expect(await bus().applyDirect(batch(id, moduleId))).toMatchObject({
        status: 'applied',
        outputs: [{ modules: [{ moduleId, alwaysAvailable: true }] }],
      });
    }
    expect(await state(id)).toEqual([]);
    expect(await events(id)).toBe(0);
  }
});

it('undoes reactivation while preserving previously active dependencies', async () => {
  const id = await workspace();
  await bus().applyDirect(batch(id, 'base'));
  const first = await bus().applyDirect(batch(id));
  expect(first.status).toBe('applied');
  const firstUndo = await bus().undo(
    id,
    actor,
    first.status === 'applied' ? first.runId : '',
  );
  expect(
    await bus().applyChangeSet(id, actor, (firstUndo as ChangeSet).id),
  ).toMatchObject({ status: 'applied' });
  const reactivated = await bus().applyDirect(batch(id));
  expect(reactivated.status).toBe('applied');
  const undo = await bus().undo(
    id,
    actor,
    reactivated.status === 'applied' ? reactivated.runId : '',
  );
  expect(
    await bus().applyChangeSet(id, actor, (undo as ChangeSet).id),
  ).toMatchObject({ status: 'applied' });
  expect(await state(id)).toEqual([
    { module_id: 'base', status: 'active' },
    { module_id: 'extra', status: 'disabled' },
  ]);
});

it('requires reapproval on registry contract drift but accepts metadata-only patch releases', async () => {
  const original = registry;
  const id = await workspace();
  const saved = await draft(batch(id));
  try {
    const extra = fixture('extra', { base: '^1.0.0' });
    registry = createModuleRegistry([
      ...platformModules,
      fixture('base'),
      { ...extra, version: '1.0.1', labelKey: 'fixture.updated' },
    ]);
    expect(await bus().applyChangeSet(id, actor, saved.id)).toMatchObject({
      status: 'applied',
    });
    const other = await workspace();
    const pending = await draft(batch(other));
    registry = createModuleRegistry([
      ...platformModules,
      fixture('base'),
      {
        ...extra,
        version: '1.0.1',
        permissions: [
          { key: 'extra.read', labelKey: 'fixture.permission', grant: 'kit' },
        ],
      },
    ]);
    expect(await bus().applyChangeSet(other, actor, pending.id)).toMatchObject({
      status: 'needs_reapproval',
    });
    expect(await state(other)).toEqual([]);
  } finally {
    registry = original;
  }
});

it('uses current request permissions through the HTTP draft/approve routes', async () => {
  const id = await workspace();
  let current = actor;
  const routes = workspaceCommandRoutes({
    bus: bus(),
    resolveActor: () => Promise.resolve(current),
  });
  const request = batch(id);
  const preview = await routes.request(`/api/w/${id}/commands/dry-run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      commands: request.commands,
      idempotencyKey: request.idempotencyKey,
    }),
  });
  expect(preview.status).toBe(200);
  const saved = (await preview.json()) as ChangeSet;
  expect(saved.status).toBe('draft');
  expect(await state(id)).toEqual([]);
  current = { ...actor, permissions: new Set() };
  const denied = await routes.request(
    `/api/w/${id}/changesets/${saved.id}/apply`,
    { method: 'POST' },
  );
  expect(await denied.json()).toMatchObject({
    status: 'rejected',
    code: 'workspace.forbidden',
  });
  current = actor;
  const approved = await routes.request(
    `/api/w/${id}/changesets/${saved.id}/apply`,
    { method: 'POST' },
  );
  expect(await approved.json()).toMatchObject({ status: 'applied' });
  expect(await events(id)).toBe(2);
});

lifecycleTests();
