import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuth } from '../../../packages/platform/auth/index.js';
import {
  createAllowlistAdmin,
  createSignupPolicy,
} from '../../../packages/platform/identity/index.js';
import type { MailMessage } from '../../../packages/platform/mail/index.js';
import {
  createAuthDatabase,
  createSystemTenancy,
} from '../../../packages/platform/tenancy/index.js';
import { createApp } from './app.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const origin = 'http://localhost:5173';
const secret = 'signup-api-integration-secret-at-least-32-characters';
let container: StartedPostgreSqlContainer;
let database: Awaited<ReturnType<typeof createAuthDatabase>>;
let system: Awaited<ReturnType<typeof createSystemTenancy>>;
const messages: MailMessage[] = [];
function setup(enabled: boolean) {
  const canSignUp = createSignupPolicy(system, enabled);
  const auth = createAuth({
    database,
    origin,
    secret,
    canSignUp,
    mailer: {
      send(message) {
        messages.push(message);
        return Promise.resolve();
      },
    },
  });
  return createApp({ auth, origin, secret, canSignUp });
}
let app: ReturnType<typeof createApp>;
const post = (server: typeof app, path: string, body: object) =>
  server.request(`/api/auth/${path}`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const send = (email: string, server = app) =>
  post(server, 'login/start', { email });
const verify = (email: string, server = app) =>
  post(server, 'sign-in/email-otp', {
    email,
    otp:
      messages
        .findLast((message) => message.to === email)
        ?.subject.match(/\d{6}/)?.[0] ?? '',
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
  const sysUrl = roleUrl('kitbase_sys');
  await promisify(execFile)('pnpm', ['db:migrate'], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: adminUrl,
      DATABASE_SYS_URL: sysUrl,
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      BUILD_SHA: 'signup-integration-test',
      DEPLOY_ACTOR: 'signup-test-runner',
    },
  });
  database = await createAuthDatabase(sysUrl);
  system = await createSystemTenancy(sysUrl);
  app = setup(true);
});
afterAll(async () => {
  await database.destroy();
  await system.close();
  await container.stop();
});

describe('allowlist at login start and account creation', () => {
  it('returns A4 code before sending mail or creating an account', async () => {
    const response = await send('blocked@example.com');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: 'SIGNUP_NOT_ALLOWED' });
    expect(messages).toEqual([]);
    const tables = database.$extendTables<{
      'auth.user': { id: string };
      'auth.verification': { id: string };
    }>();
    expect(await tables.selectFrom('auth.user').select('id').execute()).toEqual(
      [],
    );
    expect(
      await tables.selectFrom('auth.verification').select('id').execute(),
    ).toEqual([]);
  });
  it('allows normalized allowlisted emails, then preserves returning account login after removal', async () => {
    const email = 'allowed@example.com';
    const admin = createAllowlistAdmin(system);
    await admin.add(' ALLOWED@EXAMPLE.COM ');
    expect((await send(' ALLOWED@EXAMPLE.COM ')).ok).toBe(true);
    const response = await verify(email);
    expect(response.ok).toBe(true);
    expect(response.headers.get('set-cookie')).toContain(
      'better-auth.session_token',
    );
    await admin.remove(email);
    const freshApp = setup(true);
    expect((await send(email, freshApp)).ok).toBe(true);
    expect((await verify(email, freshApp)).ok).toBe(true);
    expect(
      await database
        .$extendTables<{ 'auth.user': { id: string; email: string } }>()
        .selectFrom('auth.user')
        .select('id')
        .where('email', '=', email)
        .execute(),
    ).toHaveLength(1);
  });
  it('rechecks at the creation hook if permission is revoked after a code was sent, including direct OTP submission', async () => {
    const email = 'revoked-after-send@example.com';
    const admin = createAllowlistAdmin(system);
    await admin.add(email);
    expect((await send(email)).ok).toBe(true);
    await admin.remove(email);
    const response = await verify(email);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'SIGNUP_NOT_ALLOWED' });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(
      await database
        .$extendTables<{ 'auth.user': { id: string; email: string } }>()
        .selectFrom('auth.user')
        .select('id')
        .where('email', '=', email)
        .execute(),
    ).toEqual([]);
  });
  it('permits an arbitrary new account when the flag is disabled', async () => {
    const disabled = setup(false);
    const email = 'local-anyone@example.com';
    expect((await send(email, disabled)).ok).toBe(true);
    expect((await verify(email, disabled)).ok).toBe(true);
  });
});
