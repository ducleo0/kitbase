import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createAuth } from '../../packages/platform/auth/index.js';
import {
  CommandBus,
  type UserActor,
} from '../../packages/platform/command/index.js';
import {
  createTenancy,
  createAuthDatabase,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  createWorkspaceAccess,
  workspaceCommands,
  workspaceEvents,
  workspaceAggregates,
} from '../../packages/platform/identity/workspaces.js';
import { createMemberSessionRevocation } from '../../packages/platform/identity/member-sessions.js';
import { changeMemberRole } from '../../packages/platform/identity/commands/members.js';
import { currentMember } from '../../packages/platform/identity/current-member.js';
import { identityManifest } from '../../packages/platform/identity/manifest.js';

const origin = 'http://localhost:5173';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let authDb: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let app: ReturnType<typeof createApp>;
let auth: ReturnType<typeof createAuth>;
let otp = '';
let bus: CommandBus<unknown>;
let access: ReturnType<typeof createWorkspaceAccess>;
const users: { id: string; cookie: string; email: string }[] = [];
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const url = (role: string) => {
    const value = new URL(adminUrl);
    value.username = role;
    value.password = `${role}_test`;
    return value.toString();
  };
  const appUrl = url('kitbase_app');
  const sysUrl = url('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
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
  auth = createAuth({
    database: authDb,
    origin,
    secret: 'member-contract-test-secret-32-characters',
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
    secret: 'member-contract-test-secret-32-characters',
    workspaces: {
      access,
      bus,
      revokeMemberSessions: createMemberSessionRevocation(tenancy),
    },
  });
  for (let index = 0; index < 4; index++) {
    const email = `member-${String(index)}@example.test`;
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
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { id: string } };
    users.push({
      id: body.user.id,
      email,
      cookie: response.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; '),
    });
  }
});
afterAll(async () => {
  await tenancy.close();
  await authDb.destroy();
  await admin.destroy();
  await container.stop();
});
function user(index: number) {
  const value = users[index];
  if (!value) throw new Error('Missing user');
  return value;
}
function call(path: string, index = 0, body?: object) {
  return app.request(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      Cookie: user(index).cookie,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function setup(second = 1, role: 'owner' | 'staff' = 'staff') {
  const response = await call('/api/workspaces', 0, {
    name: 'Member contract',
    idempotencyKey: crypto.randomUUID(),
  });
  expect(response.status).toBe(200);
  const { workspaceId: id } = (await response.json()) as {
    workspaceId: string;
  };
  // Fixture only: all product mutations below go through the HTTP CommandBus.
  const memberId = crypto.randomUUID();
  await admin.transaction().execute(async (db) => {
    await sql`alter table identity.member disable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member disable trigger capture_change`.execute(
      db,
    );
    await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${id},${memberId},${user(second).id},${user(second).email},${role})`.execute(
      db,
    );
    await sql`set constraints all immediate`.execute(db);
    await sql`alter table identity.member enable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member enable trigger capture_change`.execute(
      db,
    );
  });
  const owner = await sql<{
    id: string;
  }>`select id from identity.member where workspace_id=${id} and account_id=${user(0).id}`.execute(
    admin,
  );
  return { id, memberId, ownerId: owner.rows[0]?.id ?? '' };
}
function command(
  id: string,
  name: string,
  input: object,
  index = 0,
  key = crypto.randomUUID(),
) {
  return call(`/api/w/${id}/commands`, index, {
    commands: [{ name: `identity.${name}`, input }],
    idempotencyKey: key,
  });
}
async function actor(id: string, index: number): Promise<UserActor> {
  const member = await access.membership(user(index).id, id);
  if (member?.status !== 'active') throw new Error('Missing actor');
  return member.actor;
}

describe('C01-S06 members, real Postgres + sessions + HTTP', () => {
  it('AC1/5/6: next-request permissions, staff API rejection, audit and undo conflict', async () => {
    const { id, memberId } = await setup();
    for (const [name, input] of [
      ['change_member_role', { memberId, role: 'owner' }],
      ['remove_member', { memberId }],
    ] as const) {
      const denied = await command(id, name, input, 1);
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({
        code: 'workspace.forbidden',
      });
    }
    const response = await command(id, 'change_member_role', {
      memberId,
      role: 'owner',
    });
    expect(response.status).toBe(200);
    const result = (await response.json()) as { runId: string };
    const promoted = (await (await call(`/api/w/${id}/me`, 1)).json()) as {
      role: string;
      permissions: string[];
    };
    expect(promoted.role).toBe('owner');
    expect(promoted.permissions).toContain('identity.manage_members');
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
        before: { role: 'staff' },
        after: { role: 'owner' },
      }),
    ]);
    const inverse = changeMemberRole.inverse;
    if (inverse.kind !== 'command') throw new Error('Missing inverse');
    const commands = inverse.build({
      input: { memberId, role: 'owner' },
      output: { accountId: user(1).id },
      changes: changes.rows,
    });
    const batch = {
      workspaceId: id,
      actor: await actor(id, 0),
      commands,
      source: { kind: 'undo' as const, runId: result.runId },
    };
    expect(
      await bus.applyDirect({ ...batch, idempotencyKey: crypto.randomUUID() }),
    ).toMatchObject({ status: 'rejected', code: 'command.source_forbidden' });
    const undoDraft = await bus.undo(id, await actor(id, 0), result.runId);
    expect(undoDraft.status).toBe('draft');
    if (undoDraft.status !== 'draft') throw new Error('Missing undo draft');
    expect(
      await bus.applyChangeSet(id, await actor(id, 0), undoDraft.id),
    ).toMatchObject({ status: 'applied' });
    expect(await (await call(`/api/w/${id}/me`, 1)).json()).toMatchObject({
      role: 'staff',
    });
  });
  it('AC3: direct API rejects demotion/removal/self-removal of last owner and isolates tenants', async () => {
    const { id, ownerId } = await setup();
    for (const [name, input] of [
      ['change_member_role', { memberId: ownerId, role: 'staff' }],
      ['remove_member', { memberId: ownerId }],
    ] as const) {
      const response = await command(id, name, input);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: 'members.error_last_owner',
      });
    }
    const other = await setup();
    const crossTenant = await command(id, 'remove_member', {
      memberId: other.memberId,
    });
    expect(crossTenant.status).toBe(404);
    expect((await access.membership(user(1).id, other.id))?.status).toBe(
      'active',
    );
  });
  it('AC3: concurrent owners demoting each other allow exactly one commit', async () => {
    const { id, memberId, ownerId } = await setup(1, 'owner');
    const results = await Promise.all([
      command(id, 'change_member_role', { memberId, role: 'staff' }),
      command(
        id,
        'change_member_role',
        { memberId: ownerId, role: 'staff' },
        1,
      ),
    ]);
    expect(results.filter((response) => response.status === 200)).toHaveLength(
      1,
    );
    expect(results.filter((response) => response.status === 403)).toHaveLength(
      1,
    );
    const owners = await sql<{
      count: string;
    }>`select count(*) from identity.member where workspace_id=${id} and role='owner' and status='active'`.execute(
      admin,
    );
    expect(owners.rows[0]?.count).toBe('1');
  });
  it('AC2/6: removed member sees C6 at next request and retains other workspace and sessions', async () => {
    const first = await setup(2);
    const other = await setup(2);
    const response = await command(first.id, 'remove_member', {
      memberId: first.memberId,
    });
    expect(response.status).toBe(200);
    const { runId } = (await response.json()) as { runId: string };
    const removed = await call(`/api/w/${first.id}/members`, 2);
    expect(removed.status).toBe(404);
    expect(await removed.json()).toMatchObject({
      code: 'workspace.removed',
      name: 'Member contract',
    });
    expect((await call(`/api/w/${other.id}/me`, 2)).status).toBe(200);
    const audit =
      await sql`select id from platform.audit_change where command_run_id=${runId} and table_name='identity.member'`.execute(
        admin,
      );
    expect(audit.rows).toHaveLength(1);
  });
  it('AC4: deletes all device sessions before any target request and replay is safe', async () => {
    const { id, memberId } = await setup(3);
    await sql`insert into auth.session(id,"expiresAt",token,"updatedAt","userId") values (${crypto.randomUUID()},now()+interval '1 day',${crypto.randomUUID()},now(),${user(3).id})`.execute(
      admin,
    );
    const key = crypto.randomUUID();
    expect(
      (await command(id, 'remove_member', { memberId }, 0, key)).status,
    ).toBe(200);
    const sessions =
      await sql`select id from auth.session where "userId"=${user(3).id}`.execute(
        admin,
      );
    expect(sessions.rows).toHaveLength(0);
    expect((await call(`/api/w/${id}/me`, 3)).status).toBe(401);
    expect((await call('/api/me', 3)).status).toBe(401);
    expect(
      (await command(id, 'remove_member', { memberId }, 0, key)).status,
    ).toBe(200);
    // Generate the next real OTP through the auth service so this contract
    // need not wait for the HTTP resend cooldown already tested by auth tests.
    await auth.api.sendVerificationOTP({
      body: { email: user(3).email, type: 'sign-in' },
    });
    const login = await app.request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user(3).email, otp }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    const overview = await app.request('/api/me', {
      headers: { Cookie: cookie },
    });
    expect(overview.status).toBe(200);
    expect(await overview.json()).toMatchObject({ workspaces: [] });
  });
  it('agent cannot invoke member commands', async () => {
    const { id, memberId } = await setup();
    const batch = {
      workspaceId: id,
      actor: await actor(id, 0),
      source: { kind: 'agent' as const },
      idempotencyKey: crypto.randomUUID(),
      commands: [{ name: 'identity.remove_member', input: { memberId } }],
    };
    expect((await bus.applyDirect(batch)).status).toBe('rejected');
    expect((await access.membership(user(1).id, id))?.status).toBe('active');
  });
  it('K01-S07 identity.current_member returns the active member id and null otherwise', async () => {
    const { id, ownerId, memberId } = await setup();
    expect(identityManifest.queries.map((query) => query.name)).toContain(
      'identity.current_member',
    );
    const read = (who: UserActor, workspaceId = id) =>
      tenancy.withWorkspace(workspaceId, who, (db) =>
        currentMember.execute({ actor: who, db, workspaceId }, {}),
      );
    const owner = await actor(id, 0);
    expect(await read(owner)).toEqual({ id: ownerId });
    expect(await read(await actor(id, 1))).toEqual({ id: memberId });
    expect(await read({ ...owner, accountId: user(2).id })).toEqual({
      id: null,
    });
    expect(
      await tenancy.withWorkspace(id, owner, (db) =>
        currentMember.execute(
          {
            actor: { kind: 'system', name: 'contract-test' },
            db,
            workspaceId: id,
          },
          {},
        ),
      ),
    ).toEqual({ id: null });
  });
});
