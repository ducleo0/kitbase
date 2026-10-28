import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  defineCommand,
  type CommandBatch,
  type CommandContext,
} from '../../packages/platform/command/index.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const cleanup: Array<() => Promise<unknown>> = [];
const workspaceId = crypto.randomUUID();
const actor = {
  kind: 'user' as const,
  accountId: crypto.randomUUID(),
  role: 'owner' as const,
  permissions: new Set(['probe.manage']),
};
const handler = vi.fn(
  async (
    ctx: CommandContext<unknown>,
    input: { fail?: boolean | undefined },
  ) => {
    const id = ctx.newId();
    await sql`insert into dry_probe.item(workspace_id,id,value) values (${ctx.workspaceId},${id},1)`.execute(
      ctx.db,
    );
    ctx.emit('probe.created', { id }, { type: 'item', id });
    if (input.fail) ctx.reject('probe.invalid_state');
    return { id, mode: ctx.mode };
  },
);
const command = defineCommand({
  name: 'probe.create',
  input: z.object({ fail: z.boolean().optional() }),
  output: z.object({ id: z.uuid(), mode: z.enum(['apply', 'dry_run']) }),
  permission: 'probe.manage',
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'external',
  agent: 'propose',
  emits: ['probe.created'],
  external: [{ connector: 'probe', action: 'notify', costly: true }],
  inverse: { kind: 'none', reason: 'probe.cannot_undo' },
  handler,
});
const batch = (overrides: Partial<CommandBatch> = {}): CommandBatch => ({
  workspaceId,
  actor,
  source: { kind: 'admin' },
  commands: [{ name: command.name, input: {} }],
  idempotencyKey: crypto.randomUUID(),
  ...overrides,
});
const bus = () =>
  new CommandBus({
    tenancy,
    commands: () => [command],
    events: [
      {
        type: 'probe.created',
        version: 1,
        aggregateType: 'item',
        payload: z.object({ id: z.uuid() }),
      },
    ],
  });
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  cleanup.push(() => container.stop());
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const appUrl = roleUrl('kitbase_app');
  const sysUrl = roleUrl('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: adminUrl }),
    }),
  });
  cleanup.push(() => admin.destroy());
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema dry_probe authorization kitbase_owner`.execute(tx);
    await sql`create table dry_probe.item(workspace_id uuid not null, id uuid not null, value integer not null, primary key(workspace_id,id))`.execute(
      tx,
    );
    await sql`select platform.register_business_table('dry_probe.item'::regclass,'workspace_id',array['value'])`.execute(
      tx,
    );
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  cleanup.push(() => tenancy.close());
});
afterAll(async () => {
  for (const close of cleanup.reverse()) await close();
});

it('rolls back business, journal, outbox and sequence; saves a seven-day draft and replays allocated IDs', async () => {
  const commands = bus();
  const draft = await commands.dryRun(batch());
  expect(draft.status).toBe('draft');
  if (draft.status !== 'draft') throw new Error('Expected draft');
  expect(draft.preview.results[0]).toMatchObject({
    ok: true,
    output: { mode: 'dry_run' },
  });
  expect(draft.preview.changes).toMatchObject([
    { table: 'dry_probe.item', op: 'insert', after: { value: 1 } },
  ]);
  expect(draft.preview.events).toHaveLength(1);
  expect(draft.preview.followUps).toEqual([
    {
      kind: 'external',
      connector: 'probe',
      action: 'notify',
      costly: true,
      reversible: false,
    },
  ]);
  expect(draft.preview.irreversible).toEqual([
    { name: command.name, reason: 'probe.cannot_undo' },
  ]);
  expect(draft.expiresAt.getTime() - draft.createdAt.getTime()).toBe(
    7 * 86400000,
  );
  expect(draft.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  const replay = await commands.replayChangeSet(workspaceId, actor, draft.id);
  expect(replay).toMatchObject({
    idAllocations: draft.idAllocations,
    fingerprint: draft.fingerprint,
    preview: draft.preview,
  });
  const stored = await commands.getChangeSet(workspaceId, actor, draft.id);
  expect(stored?.batch.actor).toEqual(actor);
  await tenancy.withWorkspace(workspaceId, actor, async (tx) => {
    for (const table of [
      'dry_probe.item',
      'platform.command_run',
      'platform.command_run_item',
      'platform.audit_change',
      'platform.outbox_event',
      'platform.aggregate_seq',
      'platform.idempotency_key',
    ])
      expect(
        (await sql`select * from ${sql.table(table)}`.execute(tx)).rows,
        table,
      ).toEqual([]);
    expect(
      (await sql`select * from platform.changeset`.execute(tx)).rows,
    ).toHaveLength(1);
  });
});

it('keeps typed rejection results and rolls back a previously successful command', async () => {
  const draft = await bus().dryRun(
    batch({
      commands: [
        { ref: 'first', name: command.name, input: {} },
        { name: command.name, input: { fail: true } },
      ],
    }),
  );
  expect(draft.status).toBe('draft');
  if (draft.status !== 'draft') throw new Error('Expected draft');
  expect(draft.preview.results).toMatchObject([
    { ok: true },
    { ok: false, code: 'probe.invalid_state' },
  ]);
  expect(draft.preview.changes).toEqual([]);
  expect(draft.preview.events).toEqual([]);
  expect(
    (
      await tenancy.withWorkspace(workspaceId, actor, (tx) =>
        sql`select * from dry_probe.item`.execute(tx),
      )
    ).rows,
  ).toEqual([]);
  handler.mockClear();
  const denied = await bus().dryRun(
    batch({ actor: { ...actor, permissions: new Set() } }),
  );
  expect(denied).toMatchObject({
    status: 'draft',
    preview: { results: [{ ok: false, code: 'workspace.forbidden' }] },
  });
  expect(handler).not.toHaveBeenCalled();
});

it('previews nested commands in the same rollback transaction and replays their IDs', async () => {
  const parent = defineCommand({
    ...command,
    name: 'probe.parent',
    risk: 'write',
    external: [],
    handler: async (ctx: CommandContext<unknown>) => {
      return command.output.parse(
        await ctx.execute({ name: command.name, input: {} }),
      );
    },
  });
  const commands = new CommandBus({
    tenancy,
    commands: () => [parent, command],
    events: [
      {
        type: 'probe.created',
        version: 1,
        aggregateType: 'item',
        payload: z.object({ id: z.uuid() }),
      },
    ],
  });
  const draft = await commands.dryRun(
    batch({ commands: [{ name: parent.name, input: {} }] }),
  );
  if (draft.status !== 'draft') throw new Error('Expected draft');
  expect(draft.preview.results).toMatchObject([
    { name: parent.name, ok: true },
  ]);
  expect(draft.preview.changes).toHaveLength(1);
  expect(draft.preview.events).toHaveLength(1);
  expect(draft.preview.followUps).toHaveLength(1);
  expect(draft.preview.irreversible).toHaveLength(2);
  expect(
    await commands.replayChangeSet(workspaceId, actor, draft.id),
  ).toMatchObject({
    preview: draft.preview,
    idAllocations: draft.idAllocations,
  });
});

it('allows agents only to propose and blocks forbidden agent commands', async () => {
  // C03-S05 adds proposal-only undo; approval remains absent from this capability.
  expect(Object.keys(bus().forAgent())).toEqual(['undo', 'dryRun']);
  expect(
    await bus()
      .forAgent()
      .dryRun(batch({ source: { kind: 'agent' } })),
  ).toMatchObject({ status: 'draft', preview: { results: [{ ok: true }] } });
  const forbidden = defineCommand({ ...command, agent: 'forbidden' });
  expect(
    await new CommandBus({ tenancy, commands: () => [forbidden] })
      .forAgent()
      .dryRun(batch()),
  ).toMatchObject({
    preview: { results: [{ ok: false, code: 'command.agent_forbidden' }] },
  });
  expect(
    await bus().applyDirect(batch({ source: { kind: 'agent' } })),
  ).toMatchObject({ status: 'rejected', code: 'command.agent_cannot_apply' });
});

it('rechecks current permissions on replay and refuses expired drafts', async () => {
  const commands = bus();
  const draft = await commands.dryRun(batch());
  if (draft.status !== 'draft') throw new Error('Expected draft');
  handler.mockClear();
  expect(
    await commands.replayChangeSet(
      workspaceId,
      { ...actor, permissions: new Set() },
      draft.id,
    ),
  ).toMatchObject({
    preview: { results: [{ ok: false, code: 'workspace.forbidden' }] },
  });
  expect(handler).not.toHaveBeenCalled();
  await tenancy.withWorkspace(workspaceId, actor, (tx) =>
    sql`update platform.changeset set created_at=created_at-interval '8 days', expires_at=expires_at-interval '8 days' where id=${draft.id}`.execute(
      tx,
    ),
  );
  expect(
    await commands.getChangeSet(workspaceId, actor, draft.id),
  ).toMatchObject({ status: 'expired' });
  expect(await commands.replayChangeSet(workspaceId, actor, draft.id)).toEqual({
    status: 'rejected',
    code: 'command.draft_expired',
  });
});

it('blocks network calls inside dry-run handlers and does not persist a failed draft', async () => {
  const network = defineCommand({
    ...command,
    handler: async (ctx: CommandContext<unknown>) => {
      await fetch('http://127.0.0.1:1/should-never-be-called');
      return { id: crypto.randomUUID(), mode: ctx.mode };
    },
  });
  const commands = new CommandBus({ tenancy, commands: () => [network] });
  const count = () =>
    tenancy.withWorkspace(workspaceId, actor, (tx) =>
      sql`select id from platform.changeset`.execute(tx),
    );
  const before = (await count()).rows.length;
  expect(await commands.dryRun(batch())).toMatchObject({
    status: 'failed',
    code: 'command.failed',
  });
  expect((await count()).rows).toHaveLength(before);
});

it('isolates drafts through RLS and the authenticated HTTP API', async () => {
  const commands = bus();
  const draft = await commands.dryRun(batch());
  if (draft.status !== 'draft') throw new Error('Expected draft');
  const other = crypto.randomUUID();
  expect(await commands.getChangeSet(other, actor, draft.id)).toBeNull();
  expect(await commands.replayChangeSet(other, actor, draft.id)).toBeNull();
  await tenancy.withWorkspace(other, actor, async (tx) => {
    expect(
      (
        await sql`update platform.changeset set status='discarded' where id=${draft.id} returning id`.execute(
          tx,
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await sql`select * from platform.changeset where id=${draft.id}`.execute(
          tx,
        )
      ).rows,
    ).toEqual([]);
  });
  const app = workspaceCommandRoutes({
    bus: commands,
    resolveActor: () => Promise.resolve(actor),
  });
  const preview = await app.request(`/api/w/${workspaceId}/commands/dry-run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      commands: [{ name: command.name, input: {} }],
      idempotencyKey: crypto.randomUUID(),
    }),
  });
  expect(preview.status).toBe(200);
  const result = (await preview.json()) as { id: string };
  const forged = await app.request(`/api/w/${workspaceId}/commands/dry-run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      commands: [{ name: command.name, input: {} }],
      idempotencyKey: 'forged',
      source: { kind: 'agent' },
      actor,
    }),
  });
  expect(forged.status).toBe(400);
  const anonymous = workspaceCommandRoutes({
    bus: commands,
    resolveActor: () => Promise.resolve(null),
  });
  expect(
    (await anonymous.request(`/api/w/${workspaceId}/changesets/${result.id}`))
      .status,
  ).toBe(404);
  expect(
    (await app.request(`/api/w/${workspaceId}/changesets/${result.id}`)).status,
  ).toBe(200);
  expect(
    (await app.request(`/api/w/${other}/changesets/${result.id}`)).status,
  ).toBe(404);
  expect(
    (
      await app.request(
        `/api/w/${workspaceId}/changesets/${result.id}/preview`,
        { method: 'POST' },
      )
    ).status,
  ).toBe(200);
});

it('returns the before/after values of an update while preserving the committed row', async () => {
  const created = await bus().applyDirect(batch());
  if (created.status !== 'applied') throw new Error('Expected applied fixture');
  const { id } = command.output.parse(created.outputs[0]);
  const update = defineCommand<
    { id: string },
    { id: string; mode: 'apply' | 'dry_run' },
    unknown
  >({
    ...command,
    name: 'probe.update',
    risk: 'write',
    inverse: { kind: 'none', reason: 'Test update cannot be reversed' },
    external: [],
    emits: [],
    input: z.object({ id: z.uuid() }),
    handler: async (ctx: CommandContext<unknown>, input) => {
      await sql`update dry_probe.item set value=2 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
        ctx.db,
      );
      return { id: input.id, mode: ctx.mode };
    },
  });
  const commands = new CommandBus({ tenancy, commands: () => [update] });
  const draft = await commands.dryRun(
    batch({ commands: [{ name: update.name, input: { id } }] }),
  );
  expect(draft).toMatchObject({
    status: 'draft',
    preview: {
      changes: [
        {
          table: 'dry_probe.item',
          rowId: id,
          op: 'update',
          before: { value: 1 },
          after: { value: 2 },
        },
      ],
      events: [],
    },
  });
  expect(
    (
      await tenancy.withWorkspace(workspaceId, actor, (tx) =>
        sql<{
          value: number;
        }>`select value from dry_probe.item where id=${id}`.execute(tx),
      )
    ).rows,
  ).toEqual([{ value: 1 }]);
});
