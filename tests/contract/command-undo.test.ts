import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  defineCommand,
  type CommandContext,
} from '../../packages/platform/command/index.js';
import type { ChangeSet, UserActor } from '../../packages/sdk/src/index.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const workspaceId = crypto.randomUUID();
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(['undo.manage']),
};
const schema = z.object({ id: z.uuid(), value: z.number().int() });
const handler = async (
  ctx: CommandContext<unknown>,
  input: z.infer<typeof schema>,
) => {
  await ctx.lock({ type: 'undo_item', id: input.id });
  await sql`update undo_probe.item set value=${input.value} where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
    ctx.db,
  );
  ctx.emit(
    'undo.changed',
    { id: input.id },
    { type: 'undo_item', id: input.id },
  );
  return { id: input.id };
};
const inverse = {
  kind: 'command' as const,
  build: ({ changes }: { changes: ChangeSet['preview']['changes'] }) =>
    changes.map((change) => ({
      name: 'undo.restore',
      input: { id: change.rowId, value: change.before?.value },
    })),
};
const write = defineCommand({
  name: 'undo.write',
  input: schema,
  output: z.object({ id: z.uuid() }),
  permission: 'undo.manage',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: ['undo.changed'],
  audit: { input: ['id', 'value'], output: ['id'] },
  inverse,
  handler,
});
// Isolation level seen by each run of the inverse (ADR-002 §8).
const inverseIsolation: string[] = [];
const restore = defineCommand({
  name: 'undo.restore',
  input: schema,
  output: z.object({ id: z.uuid() }),
  permission: 'undo.manage',
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'propose',
  emits: ['undo.changed'],
  audit: { input: ['id', 'value'], output: ['id'] },
  inverse,
  async handler(ctx: CommandContext<unknown>, input: z.infer<typeof schema>) {
    const { rows } = await sql<{
      level: string;
    }>`select current_setting('transaction_isolation') as level`.execute(
      ctx.db,
    );
    inverseIsolation.push(rows[0]?.level ?? '');
    return handler(ctx, input);
  },
});
const create = defineCommand({
  ...write,
  name: 'undo.create',
  inverse: { kind: 'none', reason: 'undo.no_inverse' },
  async handler(ctx: CommandContext<unknown>, input) {
    await sql`insert into undo_probe.item(workspace_id,id,value) values (${ctx.workspaceId},${input.id},${input.value})`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
const notify = defineCommand({
  ...write,
  name: 'undo.notify',
  risk: 'external',
  external: [{ connector: 'probe', action: 'notify', costly: false }],
});
const blocked = defineCommand({
  ...write,
  name: 'undo.blocked',
  inverse: { kind: 'none', reason: 'undo.no_inverse' },
});
const nested = defineCommand({
  ...write,
  name: 'undo.nested',
  inverse: { kind: 'command', build: () => [] },
  async handler(ctx: CommandContext<unknown>, input) {
    return (await ctx.execute({ name: write.name, input })) as { id: string };
  },
});
const bus = () =>
  new CommandBus({
    tenancy,
    commands: () => [write, restore, notify, blocked, nested, create],
    aggregates: [{ type: 'undo_item', table: 'undo_probe.item' }],
    events: [
      {
        type: 'undo.changed',
        version: 1,
        aggregateType: 'undo_item',
        payload: z.object({ id: z.uuid() }),
      },
    ],
  });
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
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
      pool: createPool(adminUrl),
    }),
  });
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema undo_probe authorization kitbase_owner`.execute(tx);
    await sql`create table undo_probe.item(workspace_id uuid not null,id uuid not null,value integer not null,other integer not null default 0,primary key(workspace_id,id))`.execute(
      tx,
    );
    await sql`select platform.register_business_table('undo_probe.item'::regclass,'workspace_id',array['value','other'])`.execute(
      tx,
    );
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});
async function seed() {
  const id = crypto.randomUUID();
  await apply(id, 1, create.name);
  return id;
}
async function apply(id: string, value: number, name = write.name) {
  const result = await bus().applyDirect({
    workspaceId,
    actor,
    source: { kind: 'admin' },
    idempotencyKey: crypto.randomUUID(),
    commands: [{ name, input: { id, value } }],
  });
  expect(result.status).toBe('applied');
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return result;
}
async function draft(runId: string, user = actor) {
  const result = await bus().undo(workspaceId, user, runId);
  expect(result.status).toBe('draft');
  if (result.status !== 'draft') throw new Error(JSON.stringify(result));
  return result;
}
async function value(id: string) {
  const { rows } = await sql<{
    value: number;
  }>`select value from undo_probe.item where workspace_id=${workspaceId} and id=${id}`.execute(
    admin,
  );
  return rows[0]?.value;
}

it('S05-1/2/6 builds reversed nested commands, requires human approval, emits and links the undo once across distinct drafts', async () => {
  const id = await seed();
  const original = await bus().applyDirect({
    workspaceId,
    actor,
    source: { kind: 'admin' },
    idempotencyKey: crypto.randomUUID(),
    commands: [
      { name: nested.name, input: { id, value: 2 } },
      { name: write.name, input: { id, value: 3 } },
    ],
  });
  if (original.status !== 'applied') throw new Error(JSON.stringify(original));
  const first = await bus().forAgent().undo(workspaceId, actor, original.runId);
  expect(first.status).toBe('draft');
  if (first.status !== 'draft') throw new Error(JSON.stringify(first));
  const second = await draft(original.runId);
  expect(first.batch.commands.map((call) => call.input)).toEqual([
    { id, value: 2 },
    { id, value: 1 },
  ]);
  expect(await value(id)).toBe(3);
  expect(
    await bus().applyChangeSet(
      workspaceId,
      {
        ...actor,
        via: {
          kind: 'agent',
          agentRunId: crypto.randomUUID(),
          conversationId: crypto.randomUUID(),
        },
      },
      first.id,
    ),
  ).toMatchObject({ code: 'command.agent_cannot_apply' });
  const results = await Promise.all([
    bus().applyChangeSet(workspaceId, actor, first.id),
    bus().applyChangeSet(workspaceId, actor, second.id),
  ]);
  expect(results.every((result) => result.status === 'applied')).toBe(true);
  expect(
    results.filter((result) => result.status === 'applied' && result.replayed),
  ).toHaveLength(1);
  expect(await value(id)).toBe(1);
  const applied = results[0];
  if (applied.status !== 'applied') throw new Error('Missing undo');
  expect(await bus().getRun(workspaceId, actor, original.runId)).toMatchObject({
    undone_by_run_id: applied.runId,
  });
  expect(await bus().getRun(workspaceId, actor, applied.runId)).toMatchObject({
    undo_of_run_id: original.runId,
  });
  expect(await bus().undo(workspaceId, actor, original.runId)).toMatchObject({
    status: 'applied',
    runId: applied.runId,
    replayed: true,
  });
  const { rows } = await sql<{
    count: number;
  }>`select count(*)::int as count from platform.outbox_event where workspace_id=${workspaceId} and command_run_id=${applied.runId}`.execute(
    admin,
  );
  expect(rows[0]?.count).toBe(2);
});
it('runs the inverse at read committed like every batch (ADR-002 §8, ADR-025 §3.4)', async () => {
  const id = await seed();
  const original = await apply(id, 2);
  const undo = await draft(original.runId);
  inverseIsolation.length = 0;
  expect(await bus().applyChangeSet(workspaceId, actor, undo.id)).toMatchObject(
    { status: 'applied' },
  );
  expect(inverseIsolation.length).toBeGreaterThan(0);
  expect([...new Set(inverseIsolation)]).toEqual(['read committed']);
  expect(await value(id)).toBe(1);
});

it('S05-3 rejects drift both at proposal and between review and approval without overwriting', async () => {
  const id = await seed();
  const original = await apply(id, 2);
  const saved = await draft(original.runId);
  await apply(id, 3);
  expect(await bus().undo(workspaceId, actor, original.runId)).toMatchObject({
    status: 'rejected',
    code: 'command.undo_conflict',
    details: { paths: [`undo_probe.item/${id}`] },
  });
  expect(
    await bus().applyChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'command.undo_conflict' });
  expect(await value(id)).toBe(3);
});
it('S05-4/5 returns the declared reason and persists external warnings on draft replay', async () => {
  const id = await seed();
  const original = await apply(id, 2, blocked.name);
  expect(await bus().undo(workspaceId, actor, original.runId)).toEqual({
    status: 'rejected',
    code: 'undo.no_inverse',
  });
  const external = await apply(id, 3, notify.name);
  const saved = await draft(external.runId);
  expect(saved.preview.undoWarnings).toEqual([
    { connector: 'probe', action: 'notify', costly: false },
  ]);
  expect(
    await bus().replayChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ preview: { undoWarnings: saved.preview.undoWarnings } });
});
it('enforces workspace isolation, fresh inverse permissions and prevents direct forged undo execution', async () => {
  const id = await seed();
  const original = await apply(id, 2);
  const saved = await draft(original.runId);
  expect(
    await bus().undo(crypto.randomUUID(), actor, original.runId),
  ).toMatchObject({ code: 'command.run_not_found' });
  expect(
    await bus().getRun(crypto.randomUUID(), actor, original.runId),
  ).toBeNull();
  expect(
    await bus().applyChangeSet(
      workspaceId,
      { ...actor, permissions: new Set() },
      saved.id,
    ),
  ).toMatchObject({ code: 'workspace.forbidden' });
  expect(await bus().applyDirect(saved.batch)).toMatchObject({
    code: 'command.source_forbidden',
  });
  expect(await value(id)).toBe(2);
});
it('allows an agent to propose through the capability and serves authenticated undo and linked run routes', async () => {
  const id = await seed();
  const original = await apply(id, 2);
  const proposed = await draft(original.runId, {
    ...actor,
    via: {
      kind: 'agent',
      agentRunId: crypto.randomUUID(),
      conversationId: crypto.randomUUID(),
    },
  });
  expect(proposed.batch.source.kind).toBe('undo');
  const routes = workspaceCommandRoutes({
    bus: bus(),
    resolveActor: () => Promise.resolve(actor),
  });
  const response = await routes.request(
    `/api/w/${workspaceId}/runs/${original.runId}/undo`,
    { method: 'POST' },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'draft' });
  expect(
    (await routes.request(`/api/w/${workspaceId}/runs/${original.runId}`))
      .status,
  ).toBe(200);
});
