import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  CommandBus,
  type UserActor,
} from '../../packages/platform/command/index.js';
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
      pool: new pg.Pool({ connectionString: adminUrl }),
    }),
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  bus = new CommandBus({ tenancy, commands: () => [] });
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
  expect(first.runs[0]?.actor).toEqual({ kind: 'user', id: actor.accountId });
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
