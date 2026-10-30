import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  defineCommand,
  type CommandBatch,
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
const cleanup: Array<() => Promise<unknown>> = [];
const workspaceId = crypto.randomUUID();
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'staff',
  permissions: new Set(['approval.manage']),
};
const owner: UserActor = {
  ...actor,
  accountId: crypto.randomUUID(),
  role: 'owner',
};
let rejectAtApply = false;
let extraEffect = false;
const handler = vi.fn(
  async (
    ctx: CommandContext<unknown>,
    input: {
      id?: string | undefined;
      value: number;
      fail?: boolean | undefined;
    },
  ) => {
    const id = input.id ?? ctx.newId();
    await sql`insert into approval_probe.item(workspace_id,id,value) values (${ctx.workspaceId},${id},${input.value}) on conflict(workspace_id,id) do update set value=excluded.value`.execute(
      ctx.db,
    );
    if (extraEffect)
      await sql`insert into approval_probe.item(workspace_id,id,value) values (${ctx.workspaceId},${ctx.newId()},99)`.execute(
        ctx.db,
      );
    ctx.emit('approval.changed', { id }, { type: 'item', id });
    if (rejectAtApply && input.fail) ctx.reject('approval.blocked');
    return { id };
  },
);
const command = defineCommand({
  name: 'approval.write',
  input: z.object({
    id: z.uuid().optional(),
    value: z.number().int(),
    fail: z.boolean().optional(),
  }),
  output: z.object({ id: z.uuid() }),
  permission: 'approval.manage',
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: ['approval.changed'],
  inverse: { kind: 'none', reason: 'approval.no_inverse' },
  handler,
});
const restricted = defineCommand({
  name: 'approval.restricted',
  input: z.object({ value: z.number().int() }),
  output: z.object({ id: z.uuid() }),
  permission: 'approval.restricted',
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: ['approval.changed'],
  inverse: { kind: 'none', reason: 'approval.no_inverse' },
  handler,
});
const bus = () =>
  new CommandBus({
    tenancy,
    commands: () => [command, restricted],
    events: [
      {
        type: 'approval.changed',
        version: 1,
        aggregateType: 'item',
        payload: z.object({ id: z.uuid() }),
      },
    ],
  });
const batch = (
  commands: CommandBatch['commands'] = [
    { name: command.name, input: { value: 1 } },
  ],
): CommandBatch => ({
  workspaceId,
  actor,
  source: { kind: 'agent' },
  commands,
  idempotencyKey: crypto.randomUUID(),
});
async function draft(commands?: CommandBatch['commands']): Promise<ChangeSet> {
  const result = await bus().dryRun(batch(commands));
  if (result.status !== 'draft') throw new Error('Expected draft');
  return result;
}
async function count(table: string, id: string) {
  const { rows } = await sql<{
    count: number;
  }>`select count(*)::int as count from ${sql.table(table)} where workspace_id=${workspaceId} and ${sql.ref(table === 'approval_probe.item' ? 'id' : 'changeset_id')}=${id}`.execute(
    admin,
  );
  return rows[0]?.count;
}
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
      pool: createPool(adminUrl),
    }),
  });
  cleanup.push(() => admin.destroy());
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema approval_probe authorization kitbase_owner`.execute(
      tx,
    );
    await sql`create table approval_probe.item(workspace_id uuid not null, id uuid not null, value integer not null, primary key(workspace_id,id))`.execute(
      tx,
    );
    await sql`select platform.register_business_table('approval_probe.item'::regclass,'workspace_id',array['value'])`.execute(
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

it('S04-1/5 applies agent proposals with allocated IDs once under concurrent approval and replays the same result for an owner', async () => {
  const saved = await draft();
  const results = await Promise.all([
    bus().applyChangeSet(workspaceId, actor, saved.id),
    bus().applyChangeSet(workspaceId, actor, saved.id),
  ]);
  expect(results.every((r) => r.status === 'applied')).toBe(true);
  expect(
    results.filter((r) => r.status === 'applied' && r.replayed),
  ).toHaveLength(1);
  const id = (saved.preview.results[0] as { output: { id: string } }).output.id;
  expect(await count('approval_probe.item', id)).toBe(1);
  expect(await count('platform.command_run', saved.id)).toBe(1);
  expect(await bus().getChangeSet(workspaceId, actor, saved.id)).toMatchObject({
    status: 'applied',
  });
  expect(
    await bus().applyChangeSet(workspaceId, owner, saved.id),
  ).toMatchObject({ ...results[0], replayed: true });
});

it('S04-2 rolls back drift, supersedes atomically and persists a replacement that can be approved', async () => {
  const seed = await bus().applyDirect({
    ...batch(),
    source: { kind: 'admin' },
  });
  if (seed.status !== 'applied') throw new Error('Expected seed');
  const id = (seed.outputs[0] as { id: string }).id;
  const saved = await draft([{ name: command.name, input: { id, value: 3 } }]);
  await bus().applyDirect({
    ...batch([{ name: command.name, input: { id, value: 2 } }]),
    source: { kind: 'admin' },
  });
  const result = await bus().applyChangeSet(workspaceId, actor, saved.id);
  expect(result.status).toBe('needs_reapproval');
  if (result.status !== 'needs_reapproval')
    throw new Error('Expected replacement');
  expect(await bus().getChangeSet(workspaceId, actor, saved.id)).toMatchObject({
    status: 'superseded',
  });
  expect(
    await bus().getChangeSet(workspaceId, actor, result.changeSet.id),
  ).toMatchObject({ fingerprint: result.changeSet.fingerprint });
  const { rows } = await sql<{
    value: number;
  }>`select value from approval_probe.item where workspace_id=${workspaceId} and id=${id}`.execute(
    admin,
  );
  expect(rows[0]?.value).toBe(2);
  expect(await count('platform.command_run', saved.id)).toBe(0);
  const { rows: reserved } = await sql<{
    count: number;
  }>`select count(*)::int as count from platform.idempotency_key where workspace_id=${workspaceId} and key=${`changeset:${saved.id}`}`.execute(
    admin,
  );
  expect(reserved[0]?.count).toBe(0);
  expect(
    await bus().applyChangeSet(workspaceId, actor, result.changeSet.id),
  ).toMatchObject({ status: 'applied' });
});

it('S04-2 requires reapproval when extra effects allocate new IDs', async () => {
  const saved = await draft();
  extraEffect = true;
  try {
    const result = await bus().applyChangeSet(workspaceId, actor, saved.id);
    expect(result.status).toBe('needs_reapproval');
    if (result.status !== 'needs_reapproval')
      throw new Error('Expected replacement');
    expect(result.changeSet.idAllocations.length).toBeGreaterThan(
      saved.idAllocations.length,
    );
    expect(
      await bus().applyChangeSet(workspaceId, actor, result.changeSet.id),
    ).toMatchObject({ status: 'applied' });
  } finally {
    extraEffect = false;
  }
});

it('S04-3 checks current permissions before handlers and journals rejection', async () => {
  const saved = await draft();
  handler.mockClear();
  expect(
    await bus().applyChangeSet(
      workspaceId,
      { ...actor, permissions: new Set() },
      saved.id,
    ),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(handler).not.toHaveBeenCalled();
  const { rows } = await sql<{
    count: number;
  }>`select count(*)::int as count from platform.command_run where workspace_id=${workspaceId} and status='rejected' and error_code='workspace.forbidden'`.execute(
    admin,
  );
  expect(rows[0]?.count).toBe(1);
  expect(await bus().getChangeSet(workspaceId, actor, saved.id)).toMatchObject({
    status: 'draft',
  });
});

it('S04-4 refuses terminal/expired states without executing commands', async () => {
  for (const status of ['expired', 'superseded', 'discarded'] as const) {
    const saved = await draft();
    await sql`update platform.changeset set status=${status} where workspace_id=${workspaceId} and id=${saved.id}`.execute(
      admin,
    );
    handler.mockClear();
    expect(
      await bus().applyChangeSet(workspaceId, actor, saved.id),
    ).toMatchObject({ status: 'rejected', code: `command.draft_${status}` });
    expect(handler).not.toHaveBeenCalled();
    expect(
      await bus().discardChangeSet(workspaceId, actor, saved.id),
    ).toMatchObject({ status: 'rejected', code: `command.draft_${status}` });
  }
  const saved = await draft();
  await sql`update platform.changeset set created_at=created_at-interval '8 days',expires_at=expires_at-interval '8 days' where workspace_id=${workspaceId} and id=${saved.id}`.execute(
    admin,
  );
  expect(
    await bus().applyChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'command.draft_expired' });
  expect(
    await bus().discardChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'command.draft_expired' });
});

it('S04-3 checks every top-level permission before the first command executes', async () => {
  const saved = await bus().dryRun({
    ...batch([
      { name: command.name, input: { value: 1 } },
      { name: restricted.name, input: { value: 2 } },
    ]),
    actor: {
      ...actor,
      permissions: new Set(['approval.manage', 'approval.restricted']),
    },
  });
  if (saved.status !== 'draft') throw new Error('Expected draft');
  handler.mockClear();
  expect(
    await bus().applyChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(handler).not.toHaveBeenCalled();
});

it('S04-6 rolls back earlier commands, journal, events and idempotency after a later rejection', async () => {
  const saved = await draft([
    { name: command.name, input: { value: 1 } },
    { name: command.name, input: { value: 2, fail: true } },
  ]);
  rejectAtApply = true;
  try {
    expect(
      await bus().applyChangeSet(workspaceId, actor, saved.id),
    ).toMatchObject({ status: 'rejected', code: 'approval.blocked' });
  } finally {
    rejectAtApply = false;
  }
  for (const result of saved.preview.results)
    if (result.ok)
      expect(
        await count(
          'approval_probe.item',
          (result.output as { id: string }).id,
        ),
      ).toBe(0);
  expect(await count('platform.command_run', saved.id)).toBe(0);
  expect(await bus().getChangeSet(workspaceId, actor, saved.id)).toMatchObject({
    status: 'draft',
  });
  expect(
    await bus().applyChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ status: 'applied' });
});

it('S04-7/8 restricts discard to creator/owner and pending state, even after lost edit permission', async () => {
  const saved = await draft();
  const stranger = { ...actor, accountId: crypto.randomUUID() };
  expect(
    await bus().discardChangeSet(workspaceId, stranger, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(
    await bus().applyChangeSet(workspaceId, stranger, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  expect(
    await bus().discardChangeSet(
      workspaceId,
      { ...actor, permissions: new Set() },
      saved.id,
    ),
  ).toEqual({ status: 'discarded' });
  expect(
    await bus().discardChangeSet(workspaceId, owner, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'command.draft_discarded' });
  const other = await draft();
  expect(await bus().discardChangeSet(workspaceId, owner, other.id)).toEqual({
    status: 'discarded',
  });
  expect(await count('platform.command_run', other.id)).toBe(0);
});

it('serializes concurrent stale approvals and creates only one replacement', async () => {
  const saved = await draft();
  extraEffect = true;
  try {
    const results = await Promise.all([
      bus().applyChangeSet(workspaceId, actor, saved.id),
      bus().applyChangeSet(workspaceId, actor, saved.id),
    ]);
    expect(results.filter((r) => r.status === 'needs_reapproval')).toHaveLength(
      1,
    );
    expect(
      results.filter(
        (r) => r.status === 'rejected' && r.code === 'command.draft_superseded',
      ),
    ).toHaveLength(1);
  } finally {
    extraEffect = false;
  }
});

it('serializes discard versus approval without applying a discarded draft', async () => {
  const saved = await draft();
  const [applied, discarded] = await Promise.all([
    bus().applyChangeSet(workspaceId, actor, saved.id),
    bus().discardChangeSet(workspaceId, actor, saved.id),
  ]);
  const stored = await bus().getChangeSet(workspaceId, actor, saved.id);
  if (stored?.status === 'applied') {
    expect(applied.status).toBe('applied');
    expect(discarded).toMatchObject({
      status: 'rejected',
      code: 'command.draft_applied',
    });
  } else {
    expect(stored?.status).toBe('discarded');
    expect(discarded.status).toBe('discarded');
    expect(applied).toMatchObject({
      status: 'rejected',
      code: 'command.draft_discarded',
    });
    for (const result of saved.preview.results)
      if (result.ok)
        expect(
          await count(
            'approval_probe.item',
            (result.output as { id: string }).id,
          ),
        ).toBe(0);
  }
});

it('API uses current actor, rejects agents and cross-workspace IDs, and returns replay headers', async () => {
  const saved = await draft();
  let currentActor = actor;
  const routes = workspaceCommandRoutes({
    bus: bus(),
    resolveActor: () => Promise.resolve(currentActor),
  });
  const request = (action: string, workspace = workspaceId) =>
    routes.request(`/api/w/${workspace}/changesets/${saved.id}/${action}`, {
      method: 'POST',
    });
  currentActor = {
    ...actor,
    via: {
      kind: 'agent',
      agentRunId: crypto.randomUUID(),
      conversationId: crypto.randomUUID(),
    },
  };
  expect(await (await request('apply')).json()).toMatchObject({
    code: 'command.agent_cannot_apply',
  });
  expect(await (await request('discard')).json()).toMatchObject({
    code: 'command.agent_cannot_apply',
  });
  currentActor = actor;
  expect(
    await (await request('apply', crypto.randomUUID())).json(),
  ).toMatchObject({ code: 'command.draft_not_found' });
  expect((await request('apply')).status).toBe(200);
  expect(
    await (await request('discard', crypto.randomUUID())).json(),
  ).toMatchObject({ code: 'command.draft_not_found' });
  expect((await request('apply')).headers.get('Idempotent-Replay')).toBe(
    'true',
  );
});

it('does not let a direct command reserve the ChangeSet approval key', async () => {
  const saved = await draft();
  expect(
    await bus().applyDirect({
      ...saved.batch,
      source: { kind: 'admin' },
      idempotencyKey: `changeset:${saved.id}`,
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await bus().applyChangeSet(workspaceId, actor, saved.id),
  ).toMatchObject({ status: 'rejected', code: 'command.idempotency_conflict' });
  expect(await bus().getChangeSet(workspaceId, actor, saved.id)).toMatchObject({
    status: 'draft',
  });
});
