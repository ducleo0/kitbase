import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type RawBuilder } from 'kysely';
import pg from 'pg';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createAuth } from '../../packages/platform/auth/index.js';
import {
  CommandBus,
  type CommandActor,
  type UserActor,
} from '../../packages/platform/command/index.js';
import {
  createTenancy,
  createAuthDatabase,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectBusinessTables } from '../../packages/platform/tenancy/business-catalog.js';
import {
  createWorkspaceAccess,
  workspaceCommands,
  workspaceEvents,
  workspaceAggregates,
  getWorkspaceContext,
  workspaceContextSchema,
} from '../../packages/platform/identity/workspaces.js';
import { defineQuery } from '../../packages/platform/query/index.js';
import { renameWorkspace } from '../../packages/platform/identity/commands/workspaces.js';
const origin = 'http://localhost:5173';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let authDb: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
let app: ReturnType<typeof createApp>;
let access: ReturnType<typeof createWorkspaceAccess>;
let auth: ReturnType<typeof createAuth>;
function sessionAt(index: number) {
  const result = sessions[index];
  if (!result) throw new Error('Missing session fixture');
  return result;
}
const sessions: {
  cookie: string;
  actor: Extract<CommandActor, { kind: 'account' }>;
}[] = [];
async function call(path: string, account = 0, body?: object, method = 'POST') {
  return app.request(path, {
    method: body ? method : 'GET',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      Cookie: sessions[account]?.cookie ?? '',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function create(
  name: string,
  account = 0,
  idempotencyKey = crypto.randomUUID(),
) {
  const response = await call('/api/workspaces', account, {
    name,
    idempotencyKey,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { workspaceId: string; runId: string };
}
async function actor(id: string, account = 0): Promise<UserActor> {
  const member = await access.membership(
    sessionAt(account).actor.accountId,
    id,
  );
  if (member?.status !== 'active') throw new Error('Missing member fixture');
  return member.actor;
}
// Fixture setup bypasses only command journaling, retaining RLS policies and the
// deferred owner constraints. Product requests always use the real bus.
async function fixture(
  statement: RawBuilder<unknown>,
  expectCommitFailure = false,
) {
  return admin.transaction().execute(async (db) => {
    await sql`alter table identity.member disable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member disable trigger capture_change`.execute(
      db,
    );
    const result = await statement.execute(db);
    // In the invariant cases, let COMMIT run the deferred constraint; rollback
    // also restores the temporary trigger settings when it rejects.
    if (expectCommitFailure) return result;
    await sql`set constraints all immediate`.execute(db);
    await sql`alter table identity.member enable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member enable trigger capture_change`.execute(
      db,
    );
    return result;
  });
}
let a: string;
let b: string;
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
      pool: new pg.Pool({ connectionString: adminUrl }),
    }),
  });
  authDb = await createAuthDatabase(sysUrl);
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  access = createWorkspaceAccess(tenancy);
  bus = new CommandBus({
    tenancy,
    commands: () => workspaceCommands,
    events: workspaceEvents,
    aggregates: workspaceAggregates,
  });
  let otp = '';
  auth = createAuth({
    database: authDb,
    origin,
    secret: 'workspace-contract-test-secret-32-characters',
    mailer: {
      send(message) {
        otp = /\d{6}/.exec(message.subject)?.[0] ?? '';
        return Promise.resolve();
      },
    },
  });
  app = createApp({
    auth,
    origin,
    secret: 'workspace-contract-test-secret-32-characters',
    workspaces: { access, bus },
  });
  for (let index = 0; index < 3; index++) {
    const email = `workspace-${String(index)}@example.test`;
    await app.request('/api/auth/login/start', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const response = await app.request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otp }),
    });
    expect(response.ok).toBe(true);
    const user = (await response.json()) as { user: { id: string } };
    sessions.push({
      cookie: response.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; '),
      actor: { kind: 'account', accountId: user.user.id, email },
    });
  }
});
afterAll(async () => {
  await tenancy.close();
  await authDb.destroy();
  await admin.destroy();
  await container.stop();
});
describe('C01-S03 real Postgres + session + CommandBus', () => {
  it('AC1/2/4/6 creates only valid normalized workspaces, owner membership and no installed modules', async () => {
    expect((await call('/api/me', 2)).status).toBe(200);
    expect(await (await call('/api/me', 2)).json()).toMatchObject({
      workspaces: [],
      lastWorkspaceId: null,
    });
    for (const [name, code] of [
      [' ', 'workspace.create.error_empty'],
      ['a'.repeat(81), 'workspace.create.error_long'],
    ]) {
      const response = await call('/api/workspaces', 0, {
        name,
        idempotencyKey: crypto.randomUUID(),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ code });
    }
    a = (await create('  Tiệm A  ')).workspaceId;
    b = (await create('Doanh nghiệp B', 1)).workspaceId;
    expect(await (await call(`/api/w/${a}/me`)).json()).toMatchObject({
      workspace: { id: a, name: 'Tiệm A' },
      role: 'owner',
      permissions: expect.arrayContaining([
        'identity.manage_workspace',
      ]) as unknown,
    });
    const tables = await sql<{
      name: string;
    }>`select table_name as name from information_schema.tables where table_schema='identity'`.execute(
      admin,
    );
    expect(tables.rows.map((row) => row.name)).not.toContain(
      'installed_module',
    );
    const events = await sql<{
      type: string;
      payload: unknown;
    }>`select type,payload from platform.outbox_event where workspace_id=${a} order by type`.execute(
      admin,
    );
    expect(events.rows.map((row) => row.type)).toEqual([
      'identity.member_joined',
      'identity.workspace_created',
    ]);
    expect(JSON.stringify(events.rows)).not.toContain(
      'workspace-0@example.test',
    );
    expect(await inspectBusinessTables(admin)).toEqual([]);
  });
  it('replays simultaneous create safely and rejects a reused key with different input', async () => {
    const key = crypto.randomUUID();
    const responses = await Promise.all([
      call('/api/workspaces', 0, { name: 'Second', idempotencyKey: key }),
      call('/api/workspaces', 0, { name: 'Second', idempotencyKey: key }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const bodies = await Promise.all(
      responses.map((response) => response.json()),
    );
    expect(bodies[0]).toEqual(bodies[1]);
    expect(
      responses.some(
        (response) => response.headers.get('Idempotent-Replay') === 'true',
      ),
    ).toBe(true);
    expect(
      (
        await call('/api/workspaces', 0, {
          name: 'Different',
          idempotencyKey: key,
        })
      ).status,
    ).toBe(409);
    const overview = (await (await call('/api/me')).json()) as {
      workspaces: { id: string; role: string }[];
      lastWorkspaceId: string;
    };
    expect(overview.workspaces).toHaveLength(2);
    expect(
      overview.workspaces.every((workspace) => workspace.role === 'owner'),
    ).toBe(true);
    expect(overview.lastWorkspaceId).not.toBe(a);
    expect(
      (await call('/api/me/last-workspace', 0, { workspaceId: a }, 'PUT'))
        .status,
    ).toBe(200);
    expect(await (await call('/api/me')).json()).toMatchObject({
      lastWorkspaceId: a,
    });
  });
  it('AC5 records rename before/after and supports conflict-safe inverse', async () => {
    const batch = {
      workspaceId: a,
      actor: await actor(a),
      source: { kind: 'admin' as const },
      commands: [
        { name: 'identity.rename_workspace', input: { name: 'Renamed A' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    };
    const result = await bus.applyDirect(batch);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') throw new Error('Rename failed');
    const changes = await sql<{
      table: string;
      rowId: string;
      op: 'update';
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>`select table_name as "table",row_id as "rowId",op,before,after from platform.audit_change where command_run_id=${result.runId}`.execute(
      admin,
    );
    expect(changes.rows).toEqual([
      expect.objectContaining({
        table: 'identity.workspace',
        before: { name: 'Tiệm A' },
        after: { name: 'Renamed A' },
      }),
    ]);
    const inverse = renameWorkspace.inverse;
    if (inverse.kind !== 'command') throw new Error('Missing inverse');
    const commands = inverse.build({
      input: { name: 'Renamed A' },
      output: {},
      changes: changes.rows,
    });
    expect(
      (
        await bus.applyDirect({
          ...batch,
          commands,
          source: { kind: 'undo', runId: result.runId },
          idempotencyKey: crypto.randomUUID(),
        })
      ).status,
    ).toBe('applied');
    expect(
      await bus.applyDirect({
        ...batch,
        commands,
        source: { kind: 'undo', runId: result.runId },
        idempotencyKey: crypto.randomUUID(),
      }),
    ).toMatchObject({ status: 'rejected', code: 'command.undo_conflict' });
    expect(await (await call(`/api/w/${a}/me`)).json()).toMatchObject({
      workspace: { name: 'Tiệm A' },
    });
  });
  it('T5/RLS never reads or writes another tenant and rejects direct business writes', async () => {
    expect((await call(`/api/w/${b}/me`)).status).toBe(404);
    expect(
      (
        await call(`/api/w/${b}/commands`, 0, {
          commands: [
            { name: 'identity.rename_workspace', input: { name: 'Hacked' } },
          ],
          idempotencyKey: crypto.randomUUID(),
        })
      ).status,
    ).toBe(404);
    expect(
      (await call('/api/me/last-workspace', 0, { workspaceId: b }, 'PUT'))
        .status,
    ).toBe(404);
    await tenancy.withWorkspace(a, await actor(a), async (db) => {
      expect(
        (await sql`select id from identity.workspace where id=${b}`.execute(db))
          .rows,
      ).toHaveLength(0);
      expect(
        (
          await sql`select id from identity.member where workspace_id=${b}`.execute(
            db,
          )
        ).rows,
      ).toHaveLength(0);
      expect(
        (
          await sql`update identity.workspace set name='hacked' where id=${b}`.execute(
            db,
          )
        ).numAffectedRows,
      ).toBe(0n);
    });
    await expect(
      tenancy.withWorkspace(a, await actor(a), async (db) =>
        sql`update identity.workspace set name='hacked' where id=${a}`.execute(
          db,
        ),
      ),
    ).rejects.toThrow(/active command/);
    await expect(
      getWorkspaceContext.execute(
        {
          actor: await actor(a),
          tenancy: {
            withSystem: (...args) => tenancy.withSystem(...args),
            withWorkspace: (_id, member, fn) =>
              tenancy.withWorkspace(a, member, fn),
          },
        },
        { workspaceId: b },
      ),
    ).rejects.toThrow('NOT_FOUND');
    expect(
      (
        await call(`/api/w/${a}/commands`, 0, {
          commands: [
            { name: 'identity.create_workspace', input: { name: 'Invalid' } },
          ],
          idempotencyKey: crypto.randomUUID(),
        })
      ).status,
    ).toBe(403);
    expect((await app.request('/api/me')).status).toBe(401);
  });
  it('T2 sys has only explicit read grants; app cannot change account state', async () => {
    await expect(
      tenancy.withSystem('account.overview', (db) =>
        sql`select created_by from identity.workspace`.execute(db),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenancy.withSystem('account.overview', (db) =>
        sql`update identity.workspace set name='hacked'`.execute(db),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenancy.withSystem('identity.membership', (db) =>
        sql`delete from identity.member`.execute(db),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenancy.withWorkspace(a, await actor(a), (db) =>
        sql`select * from identity.account_state`.execute(db),
      ),
    ).rejects.toThrow(/permission denied/);
  });
  it('recalculates staff permissions every request, rejects rename with journal, lets staff create a new workspace', async () => {
    const staff = sessionAt(2).actor;
    await fixture(
      sql`insert into identity.member (workspace_id,id,account_id,email,role) values (${a},${crypto.randomUUID()},${staff.accountId},${staff.email},'staff')`,
    );
    expect(await (await call(`/api/w/${a}/me`, 2)).json()).toMatchObject({
      role: 'staff',
      permissions: ['identity.view_workspace', 'identity.view_members'],
    });
    const before =
      await sql`select name from identity.workspace where id=${a}`.execute(
        admin,
      );
    const effectsBefore =
      await sql`select (select count(*) from platform.audit_change where workspace_id=${a}) as audit, (select count(*) from platform.outbox_event where workspace_id=${a}) as outbox`.execute(
        admin,
      );
    const response = await call(`/api/w/${a}/commands`, 2, {
      commands: [
        { name: 'identity.rename_workspace', input: { name: 'Denied' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'workspace.forbidden',
    });
    const history =
      await sql`select id from platform.command_run where workspace_id=${a} and status='rejected' and error_code='workspace.forbidden'`.execute(
        admin,
      );
    expect(history.rows.length).toBeGreaterThan(0);
    expect(
      (
        await sql`select name from identity.workspace where id=${a}`.execute(
          admin,
        )
      ).rows,
    ).toEqual(before.rows);
    expect(
      (
        await sql`select (select count(*) from platform.audit_change where workspace_id=${a}) as audit, (select count(*) from platform.outbox_event where workspace_id=${a}) as outbox`.execute(
          admin,
        )
      ).rows,
    ).toEqual(effectsBefore.rows);
    const privateQuery = defineQuery({
      name: 'identity.test_owner_context',
      permission: 'identity.manage_workspace',
      input: z.object({ workspaceId: z.uuid() }),
      output: workspaceContextSchema,
      handler: ({ actor }: { actor: CommandActor }, input) =>
        getWorkspaceContext.execute({ actor, tenancy }, input),
    });
    const privateApp = createApp({
      auth,
      origin,
      secret: 'workspace-contract-test-secret-32-characters',
      workspaces: {
        bus,
        access: {
          ...access,
          context: (actor, workspaceId) =>
            privateQuery.execute({ actor }, { workspaceId }),
        },
      },
    });
    const runsBefore =
      await sql`select count(*) from platform.command_run where workspace_id=${a}`.execute(
        admin,
      );
    const deniedQuery = await privateApp.request(`/api/w/${a}/me`, {
      headers: { Cookie: sessionAt(2).cookie },
    });
    expect(deniedQuery.status).toBe(403);
    expect(await deniedQuery.json()).toEqual({ code: 'workspace.forbidden' });
    expect(
      (
        await sql`select count(*) from platform.command_run where workspace_id=${a}`.execute(
          admin,
        )
      ).rows,
    ).toEqual(runsBefore.rows);
    await fixture(
      sql`update identity.member set role='owner' where workspace_id=${a} and account_id=${staff.accountId}`,
    );
    expect(await (await call(`/api/w/${a}/me`, 2)).json()).toMatchObject({
      role: 'owner',
      permissions: expect.arrayContaining([
        'identity.manage_workspace',
      ]) as unknown,
    });
    await fixture(
      sql`update identity.member set role='staff' where workspace_id=${a} and account_id=${staff.accountId}`,
    );
    expect(await (await call(`/api/w/${a}/me`, 2)).json()).toMatchObject({
      role: 'staff',
      permissions: ['identity.view_workspace', 'identity.view_members'],
    });
    expect(
      (
        await call(`/api/w/${a}/commands`, 2, {
          commands: [
            {
              name: 'identity.rename_workspace',
              input: { name: 'Denied after downgrade' },
            },
          ],
          idempotencyKey: crypto.randomUUID(),
        })
      ).status,
    ).toBe(403);
    const own = await create('Staff own business', 2);
    expect(
      await (await call(`/api/w/${own.workspaceId}/me`, 2)).json(),
    ).toMatchObject({ role: 'owner' });
  });
  it('fallback ignores removed last-workspace and owner invariant rejects even raw database updates', async () => {
    const staff = sessionAt(2).actor;
    await access.remember(staff.accountId, a);
    await fixture(
      sql`update identity.member set status='removed' where workspace_id=${a} and account_id=${staff.accountId}`,
    );
    const response = await call(`/api/w/${a}/me`, 2);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      code: 'workspace.removed',
      name: 'Tiệm A',
    });
    expect(await (await call('/api/me', 2)).json()).toMatchObject({
      lastWorkspaceId: expect.not.stringMatching(a) as unknown,
    });
    await expect(
      fixture(
        sql`update identity.member set role='staff' where workspace_id=${a} and role='owner'`,
        true,
      ),
    ).rejects.toThrow(/active owner/);
    await expect(
      fixture(sql`delete from identity.member where workspace_id=${a}`, true),
    ).rejects.toThrow(/active owner/);
  });
});
