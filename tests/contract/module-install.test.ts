import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import type {
  ChangeSet,
  UserActor,
  CommandBatch,
  CommandContext,
} from '../../packages/sdk/src/command.js';
import { defineModule } from '../../packages/sdk/src/module.js';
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
    permissions: [],
    commands: [],
    queries: [],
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
  });
let registry = createModuleRegistry([
  ...platformModules,
  fixture('base'),
  fixture('extra', { base: '^1.0.0' }),
]);
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const bus = () =>
  new CommandBus({
    tenancy,
    commands: () => [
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
      pool: new pg.Pool({ connectionString: adminUrl }),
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
