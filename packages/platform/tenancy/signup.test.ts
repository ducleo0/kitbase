import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAuth } from '../auth/index.js';
import { createSignupPolicy, createAllowlistAdmin } from '../identity/index.js';
import { createAuthDatabase, createSystemTenancy } from './index.js';
import { migrateDatabase } from './migrations/runner.js';

let container: StartedPostgreSqlContainer;
let owner: Kysely<unknown>;
let database: Kysely<unknown>;
let app: Kysely<unknown>;
let sysUrl: string;
let system: Awaited<ReturnType<typeof createSystemTenancy>>;
const audit = { info: vi.fn() };
const cli = async (...args: string[]) => executeCli(args);
const executeCli = async (args: string[], databaseUrl = sysUrl) =>
  promisify(execFile)('pnpm', ['admin:allowlist', ...args], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    env: { ...process.env, DATABASE_SYS_URL: databaseUrl },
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
  sysUrl = roleUrl('kitbase_sys');
  const appUrl = roleUrl('kitbase_app');
  await migrateDatabase({ adminUrl, sysUrl, appUrl });
  database = await createAuthDatabase(sysUrl);
  system = await createSystemTenancy(sysUrl, audit);
  owner = new Kysely({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: adminUrl }),
    }),
  });
  app = new Kysely({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: appUrl }),
    }),
  });
});
afterAll(async () => {
  await Promise.all([
    owner.destroy(),
    database.destroy(),
    app.destroy(),
    system.close(),
  ]);
  await container.stop();
});

describe('signup allowlist on real restricted Postgres', () => {
  it('normalizes add/remove, treats repeated admin changes as idempotent, and supports inverse removal', async () => {
    const admin = createAllowlistAdmin(system);
    const allowed = createSignupPolicy(system, true);
    expect(await allowed(' Person@Example.COM ')).toBe(false);
    await admin.add(' Person@Example.COM ');
    await admin.add('person@example.com');
    expect(await admin.list()).toEqual(['person@example.com']);
    expect(await allowed('PERSON@example.com')).toBe(true);
    await admin.remove('PERSON@example.com');
    await admin.remove('person@example.com');
    expect(await allowed('person@example.com')).toBe(false);
    expect(await createSignupPolicy(system, false)('anyone@example.com')).toBe(
      true,
    );
  });
  it('does not stop an existing account when its allowlist entry is removed', async () => {
    const admin = createAllowlistAdmin(system);
    const canSignUp = createSignupPolicy(system, true);
    let otp = '';
    const auth = createAuth({
      database,
      origin: 'http://localhost:5173',
      secret: 'signup-integration-secret-at-least-32-characters',
      canSignUp,
      mailer: {
        send: (message) => {
          otp = message.subject.match(/\d{6}/)?.[0] ?? '';
          return Promise.resolve();
        },
      },
    });
    const email = 'returning@example.com';
    await admin.add(email);
    await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    await auth.api.signInEmailOTP({ body: { email, otp } });
    await admin.remove(email);
    expect(await canSignUp(email)).toBe(true);
    await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    expect(
      await auth.api.signInEmailOTP({ body: { email, otp } }),
    ).toHaveProperty('user.email', email);
  });
  it('restricts global data to sys SELECT/INSERT/DELETE without workspace access or UPDATE/TRUNCATE/DDL', async () => {
    for (const statement of [
      sql`select * from identity.signup_allowlist`,
      sql`insert into identity.signup_allowlist(email) values ('forbidden@example.com')`,
      sql`delete from identity.signup_allowlist`,
      sql`update identity.signup_allowlist set email = 'forbidden@example.com'`,
    ])
      await expect(statement.execute(app)).rejects.toThrow(/permission denied/);
    for (const statement of [
      sql`update identity.signup_allowlist set email = 'forbidden@example.com'`,
      sql`truncate identity.signup_allowlist`,
      sql`create table identity.forbidden(id int)`,
    ])
      await expect(statement.execute(database)).rejects.toThrow(
        /permission denied/,
      );
    const metadata = await sql<{
      owner: string;
      rls: boolean;
      public_access: boolean;
    }>`
      select pg_get_userbyid(c.relowner) as owner, c.relrowsecurity as rls,
        exists(select 1 from aclexplode(c.relacl) where grantee = 0) as public_access
      from pg_class c join pg_namespace n on c.relnamespace = n.oid
      where n.nspname = 'identity' and c.relname = 'signup_allowlist'
    `.execute(owner);
    expect(metadata.rows[0]).toEqual({
      owner: 'kitbase_owner',
      rls: false,
      public_access: false,
    });
  });
  it('serves more simultaneous creation hooks than the auth pool size without waiting on its own pool', async () => {
    const admin = createAllowlistAdmin(system);
    const emails = Array.from(
      { length: 4 },
      (_, index) => `parallel-${String(index)}@example.com`,
    );
    const codes = new Map<string, string>();
    const auth = createAuth({
      database,
      origin: 'http://localhost:5173',
      secret: 'concurrent-signup-test-secret-at-least-32-characters',
      canSignUp: createSignupPolicy(system, true),
      mailer: {
        send(message) {
          codes.set(message.to, message.subject.match(/\d{6}/)?.[0] ?? '');
          return Promise.resolve();
        },
      },
    });
    for (const email of emails) await admin.add(email);
    try {
      await Promise.all(
        emails.map((email) =>
          auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } }),
        ),
      );
      const results = await Promise.all(
        emails.map((email) =>
          auth.api.signInEmailOTP({
            body: { email, otp: codes.get(email) ?? '' },
          }),
        ),
      );
      expect(results.map((result) => result.user.email).sort()).toEqual(emails);
    } finally {
      for (const email of emails) await admin.remove(email);
    }
  });
  it('runs the documented server admin command with masked results and audit output, validates arguments, and hides database errors', async () => {
    const address = 'cli-private@example.com';
    const added = await cli('add', ' CLI-PRIVATE@example.com ');
    expect(added.stdout.trim()).toBe('add: c***@e***');
    expect(added.stderr).toBe('System transaction: signup.allowlist\n');
    const listed = await cli('list');
    expect(listed.stdout.trim()).toBe('c***@e***');
    expect(JSON.stringify([added, listed])).not.toContain(address);
    expect((await cli('remove', address)).stdout.trim()).toBe(
      'remove: c***@e***',
    );
    expect((await cli('list')).stdout).toBe('');
    for (const args of [
      ['add', 'invalid-private'],
      ['list', address],
      ['unknown', address],
      ['remove'],
    ]) {
      await expect(cli(...args)).rejects.toMatchObject({
        code: 1,
        stdout: '[ELIFECYCLE] Command failed with exit code 1.\n',
        stderr:
          'Allowlist command failed. Use add <email>, remove <email>, or list; check server configuration.\n',
      });
    }
    const unavailable = new URL(sysUrl);
    unavailable.port = '1';
    await expect(
      executeCli(['add', address], unavailable.toString()),
    ).rejects.toMatchObject({
      code: 1,
      stdout: '[ELIFECYCLE] Command failed with exit code 1.\n',
      stderr:
        'Allowlist command failed. Use add <email>, remove <email>, or list; check server configuration.\n',
    });
    await sql`revoke select on identity.signup_allowlist from kitbase_sys`.execute(
      owner,
    );
    try {
      await expect(cli('list')).rejects.toMatchObject({
        code: 1,
        stdout: '[ELIFECYCLE] Command failed with exit code 1.\n',
        stderr:
          'System transaction: signup.allowlist\nAllowlist command failed. Use add <email>, remove <email>, or list; check server configuration.\n',
      });
      await expect(
        createSignupPolicy(system, true)('closed@example.com'),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await sql`grant select on identity.signup_allowlist to kitbase_sys`.execute(
        owner,
      );
    }
  });
  it('leaves unrelated pnpm script echo and output unchanged', async () => {
    const result = await promisify(execFile)('pnpm', ['typecheck'], {
      cwd: fileURLToPath(new URL('../../../', import.meta.url)),
      env: process.env,
    });
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('$ tsc --noEmit -p tsconfig.json\n');
  });
  it('uses live invitation status and expiry across workspaces once S04 provides the facility', async () => {
    // S04 now ships the real table. Seed its required account/workspace rows;
    // temporarily bypass only command journaling for this isolated fixture.
    const workspaceA = crypto.randomUUID(),
      workspaceB = crypto.randomUUID(),
      inviter = crypto.randomUUID();
    const fixtures = (action: (db: Transaction<unknown>) => Promise<void>) =>
      owner.transaction().execute(async (db) => {
        for (const table of [
          'identity.workspace',
          'identity.member',
          'identity.invitation',
        ]) {
          await sql`alter table ${sql.table(table)} disable trigger require_command`.execute(
            db,
          );
          await sql`alter table ${sql.table(table)} disable trigger capture_change`.execute(
            db,
          );
        }
        await action(db);
        await sql`set constraints all immediate`.execute(db);
        for (const table of [
          'identity.workspace',
          'identity.member',
          'identity.invitation',
        ]) {
          await sql`alter table ${sql.table(table)} enable trigger require_command`.execute(
            db,
          );
          await sql`alter table ${sql.table(table)} enable trigger capture_change`.execute(
            db,
          );
        }
      });
    await fixtures(async (db) => {
      await sql`insert into auth."user"(id,name,email,"emailVerified") values (${inviter},'Invitation fixture','invitation-owner@example.test',true)`.execute(
        db,
      );
      for (const workspaceId of [workspaceA, workspaceB]) {
        await sql`insert into identity.workspace(id,name,created_by) values (${workspaceId},'Invitation fixture',${inviter})`.execute(
          db,
        );
        await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${workspaceId},${crypto.randomUUID()},${inviter},'invitation-owner@example.test','owner')`.execute(
          db,
        );
      }
      await sql`insert into identity.invitation(id,workspace_id,email,role,status,expires_at,invited_by) values
        (${crypto.randomUUID()},${workspaceA},'invited@example.com','staff','pending',now()+interval '1 hour',${inviter}),
        (${crypto.randomUUID()},${workspaceA},'expired@example.com','staff','pending',now(),${inviter}),
        (${crypto.randomUUID()},${workspaceB},'revoked@example.com','staff','revoked',now()+interval '1 hour',${inviter}),
        (${crypto.randomUUID()},${workspaceB},'accepted@example.com','staff','accepted',now()+interval '1 hour',${inviter}),
        (${crypto.randomUUID()},${workspaceB},'invited@example.com','staff','revoked',now()+interval '1 hour',${inviter})`.execute(
        db,
      );
    });
    try {
      const allowed = createSignupPolicy(system, true);
      expect(await allowed(' INVITED@EXAMPLE.COM ')).toBe(true);
      for (const label of ['expired', 'revoked', 'accepted', 'missing'])
        expect(await allowed(`${label}@example.com`)).toBe(false);
      let otp = '';
      const auth = createAuth({
        database,
        origin: 'http://localhost:5173',
        secret: 'invitation-signup-integration-secret-32-characters',
        canSignUp: allowed,
        mailer: {
          send(message) {
            otp = message.subject.match(/\d{6}/)?.[0] ?? '';
            return Promise.resolve();
          },
        },
      });
      // The real creation hook admits a new invited user even without an entry.
      await auth.api.sendVerificationOTP({
        body: { email: 'invited@example.com', type: 'sign-in' },
      });
      expect(
        await auth.api.signInEmailOTP({
          body: { email: 'invited@example.com', otp },
        }),
      ).toHaveProperty('user.email', 'invited@example.com');
      await fixtures(async (db) => {
        await sql`insert into identity.invitation(id,workspace_id,email,role,status,expires_at,invited_by) values (${crypto.randomUUID()},${workspaceB},'revoked-during-login@example.com','staff','pending',now()+interval '1 hour',${inviter})`.execute(
          db,
        );
      });
      expect(await allowed('revoked-during-login@example.com')).toBe(true);
      await auth.api.sendVerificationOTP({
        body: { email: 'revoked-during-login@example.com', type: 'sign-in' },
      });
      await fixtures(async (db) => {
        await sql`update identity.invitation set status='revoked' where workspace_id in (${workspaceA},${workspaceB})`.execute(
          db,
        );
      });
      await expect(
        auth.api.signInEmailOTP({
          body: { email: 'revoked-during-login@example.com', otp },
        }),
      ).rejects.toMatchObject({
        status: 'FORBIDDEN',
        body: { code: 'SIGNUP_NOT_ALLOWED' },
      });
      expect(await allowed('revoked-during-login@example.com')).toBe(false);
      await fixtures(async (db) => {
        await sql`update identity.invitation set status='revoked' where email='invited@example.com' and workspace_id in (${workspaceA},${workspaceB})`.execute(
          db,
        );
      });
      // Existing invited accounts remain eligible after the invitation is revoked.
      expect(await allowed('invited@example.com')).toBe(true);
    } finally {
      await fixtures(async (db) => {
        await sql`delete from identity.invitation where workspace_id in (${workspaceA},${workspaceB})`.execute(
          db,
        );
        await sql`delete from identity.member where workspace_id in (${workspaceA},${workspaceB})`.execute(
          db,
        );
        await sql`delete from identity.workspace where id in (${workspaceA},${workspaceB})`.execute(
          db,
        );
        await sql`delete from auth."user" where id=${inviter}`.execute(db);
      });
    }
  });
  it('audits only the fixed system purpose without personal data', () => {
    expect(audit.info.mock.calls.length).toBeGreaterThan(0);
    for (const call of audit.info.mock.calls)
      expect(call).toEqual([
        { purpose: 'signup.allowlist' },
        'System transaction',
      ]);
    expect(JSON.stringify(audit.info.mock.calls)).not.toContain('@');
  });
});
