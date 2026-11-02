import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import {
  lookupInvitation,
  listMembers,
} from '../../packages/platform/identity/invitations.js';
import {
  invitationToken,
  parseInvitationToken,
  invitationState,
  type InvitationStatus,
} from '../../packages/platform/identity/invitation-token.js';
import { createSignupPolicy } from '../../packages/platform/identity/index.js';
import type { MailMessage } from '../../packages/platform/mail/index.js';
import { deliverInvitationEvent } from '../../packages/platform/identity/invitation-delivery.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import {
  startWorkerRuntime,
  type WorkerRuntimeOptions,
} from '../../packages/platform/worker-runtime.js';
const origin = 'http://localhost:5173';
const secret = 'invitation-contract-test-secret-at-least-32-characters';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let authDb: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
let app: ReturnType<typeof createApp>;
let access: ReturnType<typeof createWorkspaceAccess>;
let a: string;
let b: string;
let owner: UserActor;
let staffId = '';
const cookies: string[] = [];
const messages: MailMessage[] = [];
const logs: unknown[] = [];
let failMail = false;
let pauseDelivery = false;
let workerAppUrl: string;
let workerSysUrl: string;
const registry = createModuleRegistry(platformModules);
async function drainInvitations() {
  const events = await sql<{
    workspace_id: string;
    event_id: string;
  }>`select workspace_id,event_id from platform.outbox_event where type in ('identity.member_invited','identity.invitation_resent') order by id`.execute(
    admin,
  );
  for (const event of events.rows) {
    await deliverInvitationEvent({
      tenancy,
      origin,
      secret,
      data: { workspaceId: event.workspace_id, eventId: event.event_id },
      mailer: {
        send(message) {
          const token = /\/invite\/([^\s"<]+)/.exec(message.text)?.[1] ?? '';
          expect(parseInvitationToken(secret, token)).not.toBeNull();
          if (failMail) throw new Error('SMTP unavailable');
          messages.push(message);
          return Promise.resolve();
        },
      },
    }).catch((error: unknown) => {
      if (!failMail) throw error;
    });
  }
}
type Applied = {
  status: 'applied';
  runId: string;
  outputs: {
    invitationId: string;
    expiresAt: string;
    reused: boolean;
    roleChanged: boolean;
  }[];
};
async function call(path: string, body?: object, account = 0) {
  return app.request(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      Cookie: cookies[account] ?? '',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function command(
  name: string,
  input: object,
  workspace = a,
  account = 0,
  key = crypto.randomUUID(),
) {
  const response = await call(
    `/api/w/${workspace}/commands`,
    { commands: [{ name: `identity.${name}`, input }], idempotencyKey: key },
    account,
  );
  if (!pauseDelivery) await drainInvitations();
  return response;
}
async function invite(
  email: string,
  role: 'owner' | 'staff' = 'staff',
  workspace = a,
  account = 0,
) {
  const response = await command(
    'invite_member',
    { email, role },
    workspace,
    account,
  );
  expect(response.status).toBe(200);
  const result = (await response.json()) as Applied;
  expect(result.status).toBe('applied');
  return result;
}
function output(result: Applied) {
  const value = result.outputs[0];
  if (!value) throw new Error('Missing result');
  return value;
}
async function row(id: string, workspace = a) {
  const result = await sql<{
    id: string;
    send_seq: number;
    status: InvitationStatus;
    expires_at: Date;
    email: string;
    role: string;
  }>`select * from identity.invitation where workspace_id=${workspace} and id=${id}`.execute(
    admin,
  );
  const value = result.rows[0];
  if (!value) throw new Error('Missing invitation fixture');
  return value;
}
function tokenFor(id: string, seq: number) {
  return invitationToken(secret, id, seq);
}
it('S05 accepts only the invited account, records membership and rejects reuse and revoked links', async () => {
  const id = output(
    await invite('inviter-3@example.test', 'staff'),
  ).invitationId;
  const path = `/api/invitations/${tokenFor(id, 1)}`;
  const opened = await call(path, undefined, 3);
  expect(await opened.json()).toMatchObject({
    status: 'valid',
    sessionEmailMatches: true,
  });
  expect((await row(id)).status).toBe('pending');
  expect((await call(`${path}/accept`, {})).status).toBe(403);
  const accepted = await call(`${path}/accept`, {}, 3);
  expect(accepted.status).toBe(200);
  expect(await accepted.json()).toMatchObject({ workspaceId: a });
  expect((await row(id)).status).toBe('accepted');
  expect((await call(`${path}/accept`, {}, 3)).status).toBe(409);
  const overview = await call('/api/me', undefined, 3);
  expect(await overview.json()).toMatchObject({ lastWorkspaceId: a });
  const members = await call(`/api/w/${a}/members`);
  const memberList = (await members.json()) as {
    active: { email: string; role: string }[];
  };
  expect(
    memberList.active.find(
      (member) => member.email === 'inviter-3@example.test',
    ),
  ).toMatchObject({ role: 'staff' });
  const audit = await sql<{
    name: string;
    payload: unknown;
  }>`select i.name,e.payload from platform.command_run_item i join platform.outbox_event e on e.workspace_id=i.workspace_id and e.command_run_id=i.command_run_id where i.workspace_id=${a} and i.name='identity.accept_invitation'`.execute(
    admin,
  );
  expect(audit.rows).toHaveLength(1);
  expect(JSON.stringify(audit.rows)).not.toContain(tokenFor(id, 1));
  const revoked = output(await invite('revoked-s05@example.test')).invitationId;
  await command('revoke_invitation', { invitationId: revoked });
  const blocked = await call(
    `/api/invitations/${tokenFor(revoked, 1)}/accept`,
    {},
    2,
  );
  expect(blocked.status).toBe(409);
  const invalid = await call(`/api/invitations/${tokenFor(id, 1)}x`);
  expect(await invalid.json()).toEqual({ status: 'invalid' });
  expect(invalid.headers.get('Referrer-Policy')).toBe('no-referrer');
});
it('S05 allows invited signup at send and create-user hooks and denies a revoked invitation', async () => {
  const policy = createSignupPolicy(tenancy, true);
  let otp = '';
  const auth = createAuth({
    database: authDb,
    origin,
    secret,
    canSignUp: policy,
    mailer: {
      send(message) {
        otp = /\d{6}/.exec(message.subject)?.[0] ?? '';
        return Promise.resolve();
      },
    },
  });
  const restricted = createApp({
    auth,
    origin,
    secret,
    canSignUp: policy,
    invitations: { tenancy, secret, bus, access },
  });
  const request = (path: string, body: object) =>
    restricted.request(path, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  expect(
    (
      await request('/api/auth/login/start', {
        email: 'uninvited-s05@example.test',
      })
    ).status,
  ).toBe(403);
  const invited = output(await invite('new-s05@example.test')).invitationId;
  expect(await policy(' NEW-S05@example.test ')).toBe(true);
  expect(
    (
      await request('/api/auth/login/start', {
        email: 'new-s05@example.test',
        returnTo: `/invite/${tokenFor(invited, 1)}`,
      })
    ).status,
  ).toBe(200);
  const signed = await request('/api/auth/sign-in/email-otp', {
    email: 'new-s05@example.test',
    otp,
  });
  expect(signed.status).toBe(200);
  const revoked = output(
    await invite('revoked-signup-s05@example.test'),
  ).invitationId;
  expect(
    (
      await request('/api/auth/login/start', {
        email: 'revoked-signup-s05@example.test',
      })
    ).status,
  ).toBe(200);
  await command('revoke_invitation', { invitationId: revoked });
  const blocked = await request('/api/auth/sign-in/email-otp', {
    email: 'revoked-signup-s05@example.test',
    otp,
  });
  expect(blocked.status).toBe(403);
  const users =
    await sql`select id from auth."user" where email='revoked-signup-s05@example.test'`.execute(
      admin,
    );
  expect(users.rows).toHaveLength(0);
});
it('S05 reactivates the same removed member with the newly invited role and RLS rejects another workspace', async () => {
  const user = await sql<{
    id: string;
  }>`select id from auth."user" where email='inviter-3@example.test'`.execute(
    admin,
  );
  const accountId = user.rows[0]?.id ?? '';
  const before = await sql<{
    id: string;
  }>`select id from identity.member where workspace_id=${a} and account_id=${accountId}`.execute(
    admin,
  );
  await admin.transaction().execute(async (db) => {
    await sql`alter table identity.member disable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member disable trigger capture_change`.execute(
      db,
    );
    await sql`update identity.member set status='removed',role='owner',removed_at=now() where workspace_id=${a} and account_id=${accountId}`.execute(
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
  const id = output(
    await invite('inviter-3@example.test', 'staff'),
  ).invitationId;
  const foreign = await bus.applyDirect({
    workspaceId: b,
    actor: { kind: 'account', accountId, email: 'inviter-3@example.test' },
    source: { kind: 'admin' },
    idempotencyKey: crypto.randomUUID(),
    commands: [
      {
        name: 'identity.accept_invitation',
        input: { invitationId: id, sendSeq: 1 },
      },
    ],
  });
  expect(foreign.status).toBe('rejected');
  const accepted = await call(
    `/api/invitations/${tokenFor(id, 1)}/accept`,
    {},
    3,
  );
  expect(accepted.status).toBe(200);
  const after = await sql<{
    id: string;
    status: string;
    role: string;
    removed_at: Date | null;
  }>`select id,status,role,removed_at from identity.member where workspace_id=${a} and account_id=${accountId}`.execute(
    admin,
  );
  expect(after.rows).toEqual([
    {
      id: before.rows[0]?.id,
      status: 'active',
      role: 'staff',
      removed_at: null,
    },
  ]);
  expect(
    await lookupInvitation(
      tenancy,
      secret,
      tokenFor(
        output(await invite('expires-s05@example.test')).invitationId,
        1,
      ),
      new Date(Date.now() + 8 * 86400000),
    ),
  ).toMatchObject({ status: 'expired' });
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
  const appUrl = roleUrl('kitbase_app'),
    sysUrl = roleUrl('kitbase_sys');
  workerAppUrl = appUrl;
  workerSysUrl = sysUrl;
  await migrateDatabase({
    adminUrl,
    appUrl,
    sysUrl,
    deployment: { registry, build: 'invitation-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  authDb = await createAuthDatabase(sysUrl);
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: {
      info: (value) => {
        logs.push(value);
      },
    },
  });
  access = createWorkspaceAccess(tenancy);
  bus = new CommandBus({
    tenancy,
    commands: () => workspaceCommands,
    events: workspaceEvents,
    aggregates: workspaceAggregates,
  });
  let otp = '';
  const auth = createAuth({
    database: authDb,
    origin,
    secret,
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
    secret,
    workspaces: { access, bus },
    invitations: { tenancy, secret, bus, access },
  });
  for (let index = 0; index < 4; index++) {
    const email = `inviter-${String(index)}@example.test`;
    await call('/api/auth/login/start', { email });
    const response = await call('/api/auth/sign-in/email-otp', { email, otp });
    expect(response.status).toBe(200);
    cookies.push(
      response.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; '),
    );
    const user = (await response.json()) as { user: { id: string } };
    if (index === 2) staffId = user.user.id;
    if (index < 2) {
      const created = await call(
        '/api/workspaces',
        {
          name: `Invitation workspace ${String(index)}`,
          idempotencyKey: crypto.randomUUID(),
        },
        index,
      );
      const value = (await created.json()) as { workspaceId: string };
      if (index === 0) a = value.workspaceId;
      else b = value.workspaceId;
    }
  }
  const me = await call('/api/me');
  const overview = (await me.json()) as { email: string };
  const result = await sql<{
    account_id: string;
  }>`select account_id from identity.member where workspace_id=${a} and email=${overview.email}`.execute(
    admin,
  );
  const membership = await access.membership(
    result.rows[0]?.account_id ?? '',
    a,
  );
  if (membership?.status !== 'active') throw new Error('Missing owner');
  owner = membership.actor;
  await admin.transaction().execute(async (db) => {
    await sql`alter table identity.member disable trigger require_command`.execute(
      db,
    );
    await sql`alter table identity.member disable trigger capture_change`.execute(
      db,
    );
    await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${a},${crypto.randomUUID()},${staffId},'inviter-2@example.test','staff')`.execute(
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
});
afterAll(async () => {
  await tenancy.close();
  await authDb.destroy();
  await admin.destroy();
  await container.stop();
});
describe('C01-S04 invitations with real Postgres, sessions and post-commit delivery', () => {
  it('C04-S06 worker automatically retries, records safe exhausted failures and permits resend', async () => {
    pauseDelivery = true;
    await sql`update platform.outbox_event set dispatched_at=now()`.execute(
      admin,
    );
    let calls = 0;
    let permanentFailure = false;
    const received: MailMessage[] = [];
    const workerLogs: string[] = [];
    const runtime = await startWorkerRuntime({
      databaseUrl: workerSysUrl,
      appDatabaseUrl: workerAppUrl,
      registry,
      superviseIntervalSeconds: 1,
      logger: {
        info: (value: unknown) => workerLogs.push(JSON.stringify(value)),
        error: (value: unknown) => workerLogs.push(JSON.stringify(value)),
        warn: (value: unknown) => workerLogs.push(JSON.stringify(value)),
      } as unknown as NonNullable<WorkerRuntimeOptions['logger']>,
      invitationDelivery: {
        secret,
        origin,
        mailer: {
          send(message) {
            calls++;
            if (calls === 1 || permanentFailure)
              return Promise.reject(
                new Error(`SMTP rejected ${message.to} ${message.text}`),
              );
            received.push(message);
            return Promise.resolve();
          },
        },
      },
    });
    try {
      expect(
        await runtime.boss.getQueue('identity.send_invitation_email'),
      ).toMatchObject({
        retryLimit: 10,
        retryDelay: 10,
        retryDelayMax: 3600,
        retryBackoff: true,
      });
      // Shorten time only in this isolated fixture; production retry policy stays asserted above.
      await runtime.boss.updateQueue('identity.send_invitation_email', {
        retryLimit: 1,
        retryDelay: 1,
        retryBackoff: false,
      });
      const result = await invite('runtime-retry@example.test');
      expect(result).not.toHaveProperty('emailFailed');
      await expect
        .poll(() => received.length, { timeout: 15_000, interval: 100 })
        .toBe(1);
      expect(calls).toBe(2);
      expect(received[0]?.messageId).toContain(output(result).invitationId);
      permanentFailure = true;
      const failed = await invite('runtime-exhausted@example.test');
      await expect
        .poll(
          async () =>
            (
              await sql`select error_code,attempts,subscriber from platform.job_failure where related_workspace_id=${a} and subscriber='identity.send_invitation_email'`.execute(
                admin,
              )
            ).rows[0],
          { timeout: 15_000, interval: 100 },
        )
        .toMatchObject({
          error_code: 'smtp.unavailable',
          attempts: 2,
          subscriber: 'identity.send_invitation_email',
        });
      expect(
        (await access.members(owner, a)).pending.some(
          (item) => item.invitationId === output(failed).invitationId,
        ),
      ).toBe(true);
      permanentFailure = false;
      await command('resend_invitation', {
        invitationId: output(failed).invitationId,
      });
      await expect
        .poll(() => received.length, { timeout: 5_000, interval: 100 })
        .toBe(2);
      const failure = (
        await sql<{
          event_id: string;
        }>`select event_id from platform.job_failure where related_workspace_id=${a} and subscriber='identity.send_invitation_email'`.execute(
          admin,
        )
      ).rows[0];
      expect(failure).toBeDefined();
      const persisted = JSON.stringify(
        (
          await sql`select * from platform.job_failure where related_workspace_id=${a}`.execute(
            admin,
          )
        ).rows,
      );
      expect(persisted + workerLogs.join('')).not.toMatch(
        /runtime-exhausted@example|inviter-0@example|\/invite\//,
      );
    } finally {
      await runtime.close();
      pauseDelivery = false;
    }
  }, 40_000);
  it('C04-S06 returns before SMTP, retries the same event, deduplicates and skips stale links', async () => {
    pauseDelivery = true;
    const before = messages.length;
    try {
      const invited = await invite('background@example.test');
      expect(invited).not.toHaveProperty('emailFailed');
      expect(messages).toHaveLength(before);
      failMail = true;
      await drainInvitations();
      expect(messages).toHaveLength(before);
      failMail = false;
      await drainInvitations();
      expect(messages).toHaveLength(before + 1);
      expect(messages.at(-1)?.messageId).toBe(
        `<invitation.${output(invited).invitationId}.1@kitbase.local>`,
      );
      await drainInvitations();
      expect(messages).toHaveLength(before + 1);
      const pending = await invite('superseded-background@example.test');
      await command('resend_invitation', {
        invitationId: output(pending).invitationId,
      });
      await drainInvitations();
      expect(messages).toHaveLength(before + 2);
      expect(messages.at(-1)?.text).toContain(
        tokenFor(output(pending).invitationId, 2),
      );
      const revoked = await invite('revoked-background@example.test');
      await command('revoke_invitation', {
        invitationId: output(revoked).invitationId,
      });
      await drainInvitations();
      expect(messages).toHaveLength(before + 2);
      const expired = await invite('expired-background@example.test');
      const accepted = await invite('accepted-background@example.test');
      await admin.transaction().execute(async (db) => {
        await sql`alter table identity.invitation disable trigger require_command`.execute(
          db,
        );
        await sql`alter table identity.invitation disable trigger capture_change`.execute(
          db,
        );
        await sql`update identity.invitation set expires_at=now()-interval '1 second' where id=${output(expired).invitationId}`.execute(
          db,
        );
        await sql`update identity.invitation set status='accepted' where id=${output(accepted).invitationId}`.execute(
          db,
        );
        await sql`alter table identity.invitation enable trigger require_command`.execute(
          db,
        );
        await sql`alter table identity.invitation enable trigger capture_change`.execute(
          db,
        );
      });
      await drainInvitations();
      expect(messages).toHaveLength(before + 2);
      const skipped =
        await sql`select event_id from platform.processed_event where outcome='skipped_stale'`.execute(
          admin,
        );
      expect(skipped.rows.length).toBeGreaterThanOrEqual(4);
    } finally {
      failMail = false;
      pauseDelivery = false;
    }
  });
  it('AC1/8 sends email with inviter full email and role, lists two groups and 7-day expiry', async () => {
    const start = Date.now();
    const result = await invite('  Lan@Example.Test  ', 'owner');
    const value = output(result);
    expect(result).not.toHaveProperty('emailFailed');
    const current = await row(value.invitationId);
    expect(current.email).toBe('lan@example.test');
    expect(current.role).toBe('owner');
    expect(current.send_seq).toBe(1);
    expect(
      await lookupInvitation(tenancy, secret, tokenFor(current.id, 1)),
    ).toMatchObject({
      status: 'valid',
      email: current.email,
      inviter: 'inviter-0@example.test',
      workspaceId: a,
    });
    expect(
      await lookupInvitation(tenancy, secret, tokenFor(current.id, 1) + 'x'),
    ).toEqual({ status: 'invalid' });
    expect(
      await lookupInvitation(tenancy, secret, tokenFor(current.id, 2)),
    ).toEqual({ status: 'invalid' });
    expect(
      await lookupInvitation(tenancy, secret, tokenFor(crypto.randomUUID(), 1)),
    ).toEqual({ status: 'invalid' });
    expect(current.expires_at.getTime()).toBeGreaterThanOrEqual(
      start + 7 * 86400000,
    );
    expect(current.expires_at.getTime()).toBeLessThan(
      Date.now() + 7 * 86400000,
    );
    expect(messages.at(-1)).toMatchObject({
      to: 'lan@example.test',
      subject:
        'inviter-0@example.test mời bạn vào Invitation workspace 0 trên Kitbase',
    });
    expect(messages.at(-1)?.text).toContain('vai trò Chủ');
    expect(messages.at(-1)?.text).toContain(
      `/invite/${tokenFor(current.id, 1)}`,
    );
    const list = await access.members(owner, a);
    expect(list.activeOwnerCount).toBe(1);
    expect(list.active).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          email: 'inviter-0@example.test',
          isMe: true,
        }),
      ]),
    );
    expect(list.pending).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ invitationId: current.id, role: 'owner' }),
      ]),
    );
    expect((await call(`/api/w/${a}/members`, undefined, 2)).status).toBe(200);
  });
  it('AC2 rejects an active member without invitation or email', async () => {
    const before = messages.length;
    const response = await command('invite_member', {
      email: 'INVITER-2@example.test',
      role: 'staff',
    });
    expect(await response.json()).toMatchObject({
      status: 'rejected',
      code: 'invite.form.error_member',
    });
    expect(messages).toHaveLength(before);
    expect(
      (
        await sql`select id from identity.invitation where email='inviter-2@example.test'`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(0);
  });
  it('AC3 reuses pending and expired invitations, updates role and invalidates old tokens', async () => {
    const first = output(await invite('repeat@example.test'));
    const old = tokenFor(first.invitationId, 1);
    const second = output(await invite('REPEAT@example.test', 'owner'));
    expect(second).toMatchObject({
      invitationId: first.invitationId,
      reused: true,
      roleChanged: true,
    });
    let current = await row(first.invitationId);
    expect(await lookupInvitation(tenancy, secret, old)).toMatchObject({
      status: 'superseded',
    });
    expect(current.role).toBe('owner');
    expect(
      invitationState(
        {
          status: current.status,
          sendSeq: current.send_seq,
          expiresAt: current.expires_at,
        },
        parseInvitationToken(secret, old)?.sendSeq ?? 0,
      ),
    ).toBe('superseded');
    expect(messages.at(-1)?.text).toContain('vai trò Chủ');
    // Migration identity is allowed to seed expiration; runtime still requires commands.
    await admin.transaction().execute(async (db) => {
      await sql`alter table identity.invitation disable trigger require_command`.execute(
        db,
      );
      await sql`alter table identity.invitation disable trigger capture_change`.execute(
        db,
      );
      await sql`update identity.invitation set expires_at=now()-interval '1 second' where workspace_id=${a} and id=${current.id}`.execute(
        db,
      );
      await sql`alter table identity.invitation enable trigger require_command`.execute(
        db,
      );
      await sql`alter table identity.invitation enable trigger capture_change`.execute(
        db,
      );
    });
    expect(
      (await access.members(owner, a)).pending.find(
        (value) => value.invitationId === first.invitationId,
      ),
    ).toBeUndefined();
    expect(
      await lookupInvitation(tenancy, secret, tokenFor(first.invitationId, 2)),
    ).toMatchObject({ status: 'expired' });
    expect(output(await invite('repeat@example.test'))).toMatchObject({
      invitationId: first.invitationId,
      reused: true,
      roleChanged: true,
    });
    current = await row(first.invitationId);
    expect(current.send_seq).toBe(3);
    expect(
      (
        await sql`select id from identity.invitation where workspace_id=${a} and email='repeat@example.test'`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(1);
  });
  it('AC4/5 resends and revokes, journaling email/role/actor and token-free events', async () => {
    const initial = output(await invite('audit@example.test'));
    const before = await row(initial.invitationId);
    const resent = await command('resend_invitation', {
      invitationId: initial.invitationId,
    });
    expect(resent.status).toBe(200);
    const after = await row(initial.invitationId);
    expect(after.send_seq).toBe(2);
    expect(after.expires_at.getTime()).toBeGreaterThan(
      before.expires_at.getTime(),
    );
    const revoked = await command('revoke_invitation', {
      invitationId: initial.invitationId,
    });
    expect(revoked.status).toBe(200);
    const current = await row(initial.invitationId);
    expect(
      await lookupInvitation(tenancy, secret, tokenFor(current.id, 2)),
    ).toMatchObject({ status: 'revoked' });
    expect(
      invitationState(
        {
          status: current.status,
          sendSeq: current.send_seq,
          expiresAt: current.expires_at,
        },
        2,
      ),
    ).toBe('revoked');
    expect(
      (await access.members(owner, a)).pending.find(
        (value) => value.invitationId === initial.invitationId,
      ),
    ).toBeUndefined();
    const history = await sql<{
      name: string;
      input: unknown;
      actor: unknown;
      started_at: Date;
    }>`select i.name,i.input,r.actor,r.started_at from platform.command_run_item i join platform.command_run r on r.workspace_id=i.workspace_id and r.id=i.command_run_id where i.workspace_id=${a} and i.input->>'invitationId'=${current.id} order by r.started_at`.execute(
      admin,
    );
    expect(history.rows.map((value) => value.name)).toEqual([
      'identity.invite_member',
      'identity.resend_invitation',
      'identity.revoke_invitation',
    ]);
    for (const item of history.rows) {
      expect(item.input).toMatchObject({
        email: 'audit@example.test',
        role: 'staff',
      });
      expect(item.actor).toMatchObject({
        kind: 'user',
        accountId: owner.accountId,
      });
      expect(item.started_at).toBeInstanceOf(Date);
    }
    const events = await sql<{
      type: string;
      version: number;
      payload: unknown;
    }>`select type,version,payload from platform.outbox_event where workspace_id=${a} and aggregate_id=${current.id} order by id`.execute(
      admin,
    );
    expect(events.rows.map((value) => value.type)).toEqual([
      'identity.member_invited',
      'identity.invitation_resent',
      'identity.invitation_revoked',
    ]);
    expect(events.rows.every((value) => value.version === 1)).toBe(true);
    const serialized = JSON.stringify({
      events: events.rows,
      history: history.rows,
      logs,
    });
    expect(JSON.stringify(events.rows)).not.toContain('audit@example.test');
    expect(serialized).not.toContain(tokenFor(current.id, 1));
    expect(serialized).not.toContain(tokenFor(current.id, 2));
    expect(JSON.stringify(logs)).not.toContain('@');
    expect(
      (await command('resend_invitation', { invitationId: current.id })).status,
    ).toBe(404);
    expect(output(await invite('audit@example.test')).invitationId).not.toBe(
      current.id,
    );
  });
  it('AC6 rejects each staff command with rejected journal and agent cannot call them', async () => {
    const pending = output(await invite('staff-guard@example.test'));
    for (const [name, input] of [
      ['invite_member', { email: 'blocked@example.test', role: 'staff' }],
      ['resend_invitation', { invitationId: pending.invitationId }],
      ['revoke_invitation', { invitationId: pending.invitationId }],
    ] as const) {
      const response = await command(name, input, a, 2);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: 'workspace.forbidden',
      });
    }
    const runs = await sql<{
      code: string;
    }>`select error_code as code from platform.command_run where workspace_id=${a} and actor->>'accountId'=${staffId} and status='rejected'`.execute(
      admin,
    );
    expect(runs.rows).toHaveLength(3);
    expect(
      runs.rows.every((value) => value.code === 'workspace.forbidden'),
    ).toBe(true);
    const result = await bus.applyDirect({
      workspaceId: a,
      actor: owner,
      source: { kind: 'agent' },
      commands: [
        {
          name: 'identity.invite_member',
          input: { email: 'agent@example.test', role: 'staff' },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    expect(result.status).toBe('rejected');
    expect(Object.keys(bus.forAgent())).toEqual(['undo', 'dryRun']);
  });
  it('serializes duplicate concurrent requests and idempotent replay sends no duplicate email', async () => {
    const before = messages.length;
    const results = await Promise.all([
      invite('parallel@example.test'),
      invite('PARALLEL@example.test', 'owner'),
    ]);
    expect(output(results[0]).invitationId).toBe(
      output(results[1]).invitationId,
    );
    expect(
      (
        await sql`select id from identity.invitation where workspace_id=${a} and email='parallel@example.test' and status='pending'`.execute(
          admin,
        )
      ).rows,
    ).toHaveLength(1);
    expect(messages.length).toBeGreaterThan(before);
    const key = crypto.randomUUID(),
      input = { email: 'replay@example.test', role: 'staff' };
    await command('invite_member', input, a, 0, key);
    const sent = messages.length;
    const replay = await command('invite_member', input, a, 0, key);
    expect(replay.headers.get('Idempotent-Replay')).toBe('true');
    expect(messages).toHaveLength(sent);
  });
  it('persists invitation on SMTP failure and succeeds through resend; signup allowlist sees pending invitation', async () => {
    failMail = true;
    const result = await invite('delivery@example.test');
    expect(result).not.toHaveProperty('emailFailed');
    const id = output(result).invitationId;
    expect(
      (await access.members(owner, a)).pending.some(
        (value) => value.invitationId === id,
      ),
    ).toBe(true);
    const canSignUp = createSignupPolicy(tenancy, true);
    expect(await canSignUp('delivery@example.test')).toBe(true);
    failMail = false;
    const resent = await command('resend_invitation', { invitationId: id });
    expect(await resent.json()).not.toHaveProperty('emailFailed');
    expect(messages.at(-1)?.to).toBe('delivery@example.test');
    await command('revoke_invitation', { invitationId: id });
    expect(await canSignUp('delivery@example.test')).toBe(false);
  });
  it('RLS hides foreign invitations and blocks cross-workspace operations and uncommanded writes', async () => {
    const foreign = output(await invite('foreign@example.test', 'staff', b, 1));
    for (const name of ['resend_invitation', 'revoke_invitation']) {
      const response = await command(name, {
        invitationId: foreign.invitationId,
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        code: 'workspace.not_found',
      });
    }
    expect((await row(foreign.invitationId, b)).send_seq).toBe(1);
    await tenancy.withWorkspace(a, owner, async (db) => {
      expect(
        (
          await sql`select id from identity.invitation where id=${foreign.invitationId}`.execute(
            db,
          )
        ).rows,
      ).toHaveLength(0);
    });
    await expect(
      tenancy.withWorkspace(a, owner, async (db) => {
        await sql`update identity.invitation set role='owner' where workspace_id=${a}`.execute(
          db,
        );
      }),
    ).rejects.toThrow();
    await expect(
      listMembers.execute({ tenancy, actor: owner }, { workspaceId: b }),
    ).rejects.toThrow('NOT_FOUND');
    expect((await call(`/api/w/${b}/members`)).status).toBe(404);
    await expect(
      tenancy.withSystem('invitation.lookup', async (db) => {
        await sql`update identity.invitation set role='owner' where workspace_id=${b}`.execute(
          db,
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
