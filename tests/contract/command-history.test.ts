import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  CommandBus,
  type UserActor,
} from '../../packages/platform/command/index.js';
import { memberDisplayNames } from '../../packages/platform/identity/member-names.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';
import {
  historyDetailSchema,
  historyPageSchema,
} from '../../packages/sdk/src/history.js';

let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const workspaceId = crypto.randomUUID();
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'staff',
  permissions: new Set(['commands.view_history']),
};
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const appUrl = roleUrl('kitbase_app'),
    sysUrl = roleUrl('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  bus = new CommandBus({
    tenancy,
    commands: () => [],
    actorNames: memberDisplayNames,
  });
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});
async function seed(
  workspace = workspaceId,
  stamp = '2026-10-28T00:00:00.123456Z',
  status = 'applied',
) {
  const id = crypto.randomUUID();
  await sql`insert into platform.command_run(workspace_id,id,source,actor,idempotency_key_hash,status,error_code,started_at) values (${workspace},${id},'{"kind":"admin"}'::jsonb,${JSON.stringify({ kind: 'user', accountId: actor.accountId })}::jsonb,${id},${status},${status === 'rejected' ? 'workspace.forbidden' : null},${stamp}::timestamptz)`.execute(
    admin,
  );
  return id;
}
it('AC1/4/6: stable keyset pages retain microseconds, tie-break IDs and exclude new head rows', async () => {
  expect(await bus.listHistory(workspaceId, actor)).toEqual({
    runs: [],
    nextCursor: null,
  });
  const ids = await Promise.all(Array.from({ length: 7 }, () => seed()));
  ids.push(await seed(workspaceId, '2026-10-28T00:00:00.123455Z', 'rejected'));
  const first = historyPageSchema.parse(
    await bus.listHistory(workspaceId, actor, { limit: 3 }),
  );
  const fresh = await seed(workspaceId, '2026-10-29T00:00:00.000001Z');
  const seen = first.runs.map((run) => run.id);
  let cursor = first.nextCursor;
  while (cursor) {
    const page = await bus.listHistory(workspaceId, actor, {
      limit: 3,
      cursor,
    });
    seen.push(...page.runs.map((run) => run.id));
    cursor = page.nextCursor;
  }
  expect(seen).toEqual([...ids.slice(0, 7).sort().reverse(), ids[7]]);
  expect(new Set(seen).size).toBe(ids.length);
  expect(seen).not.toContain(fresh);
  const rejectedId = ids[7];
  if (!rejectedId) throw new Error('Missing seeded rejected run');
  const rejected = await bus.getHistoryRun(workspaceId, actor, rejectedId);
  expect(rejected).toMatchObject({
    status: 'rejected',
    error_code: 'workspace.forbidden',
    changes: [],
  });
  // Seeded without a member row: no name, and never the account UUID.
  expect(first.runs[0]?.actor).toEqual({ kind: 'user', name: null });
  expect(JSON.stringify(first)).not.toContain(actor.accountId);
});
async function seedAccount(email: string) {
  const id = crypto.randomUUID();
  await sql`insert into auth."user"(id,name,email,"emailVerified","createdAt","updatedAt") values (${id},'',${email},true,now(),now())`.execute(
    admin,
  );
  return id;
}
// Fixture only: business-table writes outside a command are blocked by the
// require_command trigger, so seed identity rows with triggers disabled.
async function asFixture(run: (tx: Transaction<unknown>) => Promise<void>) {
  await admin.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await run(tx);
  });
}
async function seedMember(
  workspace: string,
  account: string,
  email: string,
  status = 'active',
) {
  await asFixture(async (tx) => {
    await sql`insert into identity.member(workspace_id,id,account_id,email,role,status) values (${workspace},${crypto.randomUUID()},${account},${email},'owner',${status})`.execute(
      tx,
    );
  });
}
async function seedRun(
  workspace: string,
  actorJson: object,
  command: string,
  input: object,
  sourceKind = 'admin',
) {
  const id = crypto.randomUUID();
  await sql`insert into platform.command_run(workspace_id,id,source,actor,idempotency_key_hash,status,started_at) values (${workspace},${id},${JSON.stringify({ kind: sourceKind })}::jsonb,${JSON.stringify(actorJson)}::jsonb,${id},'applied','2026-11-01T00:00:00Z')`.execute(
    admin,
  );
  await sql`insert into platform.command_run_item(workspace_id,id,command_run_id,ordinal,depth,name,status,input) values (${workspace},${crypto.randomUUID()},${id},0,0,${command},'applied',${JSON.stringify(input)}::jsonb)`.execute(
    admin,
  );
  return id;
}
it('names the actor by the member convention, only for members of this workspace, and labels summaries', async () => {
  const other = crypto.randomUUID();
  const mine = await seedAccount('minh.an@example.test');
  const stranger = await seedAccount('stranger.person@example.test');
  const gone = await seedAccount('da.nghi@example.test');
  await seedMember(workspaceId, mine, 'minh.an@example.test');
  await seedMember(workspaceId, gone, 'da.nghi@example.test', 'removed');
  // The stranger belongs to another workspace only.
  await asFixture(async (tx) => {
    await sql`insert into identity.workspace(id,name,created_by) values (${other},'Khac',${stranger})`.execute(
      tx,
    );
  });
  await seedMember(other, stranger, 'stranger.person@example.test');
  const rename = await seedRun(
    workspaceId,
    { kind: 'user', accountId: mine },
    'identity.rename_workspace',
    { name: 'Tên mới' },
  );
  const strangerRun = await seedRun(
    workspaceId,
    { kind: 'user', accountId: stranger },
    'identity.invite_member',
    { name: 'Khách hàng bí mật' },
  );
  const system = await seedRun(
    workspaceId,
    { kind: 'system', name: 'nightly-job' },
    'unknown.command',
    {},
    'system',
  );
  const removed = await seedRun(
    workspaceId,
    { kind: 'user', accountId: gone },
    'identity.remove_member',
    {},
  );
  const page = historyPageSchema.parse(
    await bus.listHistory(workspaceId, actor, { limit: 100 }),
  );
  const byId = (id: string) => page.runs.find((run) => run.id === id);
  expect(byId(rename)).toMatchObject({
    actor: { kind: 'user', name: 'minh.an' },
    summary: { command: 'identity.rename_workspace', name: 'Tên mới' },
  });
  expect(byId(strangerRun)).toMatchObject({
    actor: { kind: 'user', name: null },
    // Only approved commands expose an input name for the sentence.
    summary: { command: 'identity.invite_member', name: null },
  });
  expect(byId(system)).toMatchObject({
    actor: { kind: 'system', name: null },
    summary: { command: 'unknown.command', name: null },
  });
  expect(byId(removed)?.actor.name).toBe('da.nghi');
  const json = JSON.stringify(page);
  for (const leak of ['example.test', 'stranger', mine, stranger, 'bí mật'])
    expect(json).not.toContain(leak);
  const detail = historyDetailSchema.parse(
    await bus.getHistoryRun(workspaceId, actor, rename),
  );
  expect(detail.actor.name).toBe('minh.an');
  expect(detail.summary.command).toBe('identity.rename_workspace');
  expect(JSON.stringify(detail)).not.toContain('example.test');
  // Another workspace sees neither this run nor these names.
  const otherActor: UserActor = {
    ...actor,
    accountId: stranger,
  };
  const otherPage = await bus.listHistory(other, otherActor);
  expect(JSON.stringify(otherPage)).not.toContain('minh.an');
});
it('AC2: detail only exposes safe scalar changes and no raw command inputs or source payloads', async () => {
  const id = await seed();
  const item = crypto.randomUUID();
  await sql`insert into platform.command_run_item(workspace_id,id,command_run_id,ordinal,depth,name,status,input) values (${workspaceId},${item},${id},0,0,'probe.write','applied','{"token":"never-return"}')`.execute(
    admin,
  );
  await sql`insert into platform.audit_change(workspace_id,command_run_id,command_run_item_id,table_name,row_id,op,before,after) values (${workspaceId},${id},${item},'probe.item',${crypto.randomUUID()},'update','{"value":1,"token":"never-return","nested":{"secret":1}}','{"value":2,"password":"never-return"}')`.execute(
    admin,
  );
  const detail = historyDetailSchema.parse(
    await bus.getHistoryRun(workspaceId, actor, id),
  );
  expect(detail.changes).toMatchObject([
    { before: { value: 1 }, after: { value: 2 }, op: 'update' },
  ]);
  expect(Object.keys(detail.changes[0]?.before ?? {})).toEqual(['value']);
  expect(JSON.stringify(detail)).not.toContain('never-return');
  expect(detail).not.toHaveProperty('input');
});
it('AC3/5: links remain workspace-scoped, API rechecks grants and RLS excludes other workspaces', async () => {
  const foreign = await seed(crypto.randomUUID());
  expect(await bus.getHistoryRun(workspaceId, actor, foreign)).toBeNull();
  const current = await seed();
  const undone = await seed();
  await sql`update platform.command_run set undone_by_run_id=${undone} where workspace_id=${workspaceId} and id=${current}`.execute(
    admin,
  );
  await sql`update platform.command_run set undo_of_run_id=${current} where workspace_id=${workspaceId} and id=${undone}`.execute(
    admin,
  );
  expect(await bus.getHistoryRun(workspaceId, actor, current)).toMatchObject({
    undone_by_run_id: undone,
  });
  expect(await bus.getHistoryRun(workspaceId, actor, undone)).toMatchObject({
    undo_of_run_id: current,
  });
  const denied = { ...actor, permissions: new Set<string>() };
  await expect(bus.listHistory(workspaceId, denied)).rejects.toThrow(
    'workspace.forbidden',
  );
  await expect(bus.getHistoryRun(workspaceId, denied, current)).rejects.toThrow(
    'workspace.forbidden',
  );
  let granted = true;
  const routes = workspaceCommandRoutes({
    bus,
    resolveActor: (_request, id) =>
      Promise.resolve(id === workspaceId ? (granted ? actor : denied) : null),
  });
  expect((await routes.request(`/api/w/${workspaceId}/history`)).status).toBe(
    200,
  );
  expect(
    (await routes.request(`/api/w/${crypto.randomUUID()}/history`)).status,
  ).toBe(404);
  expect(
    (await routes.request(`/api/w/${workspaceId}/history/${foreign}`)).status,
  ).toBe(404);
  expect(
    (await routes.request(`/api/w/${workspaceId}/history?cursor=invalid`))
      .status,
  ).toBe(400);
  expect(
    (await routes.request(`/api/w/${workspaceId}/history?limit=101`)).status,
  ).toBe(400);
  granted = false;
  expect((await routes.request(`/api/w/${workspaceId}/history`)).status).toBe(
    403,
  );
  expect(
    (await routes.request(`/api/w/${workspaceId}/history/${current}`)).status,
  ).toBe(403);
});
