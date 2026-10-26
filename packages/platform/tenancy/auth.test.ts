import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { sql, type Kysely } from 'kysely';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createAuth, authLogger, type Auth } from '../auth/index.js';
import type { MailMessage } from '../mail/index.js';
import { createAuthDatabase } from './index.js';
import { migrateDatabase } from './migrations/runner.js';

const origin = 'http://localhost:5173';
let container: StartedPostgreSqlContainer;
let db: Kysely<unknown>;
let auth: Auth;
const messages: MailMessage[] = [];
const logInfo = vi
  .spyOn(authLogger, 'info')
  .mockImplementation(() => authLogger);
const logError = vi
  .spyOn(authLogger, 'error')
  .mockImplementation(() => authLogger);
const roleUrl = (url: string, role: string) => {
  const result = new URL(url);
  result.username = role;
  result.password = `${role}_test`;
  return result.toString();
};
const email = (label: string) => `${label}@example.com`;
function codeFor(address: string): string {
  const message = messages.findLast((item) => item.to === address);
  const code = message?.subject.match(/\d{6}/)?.[0];
  if (!code) throw new Error('No delivered login code');
  return code;
}
async function send(address: string) {
  await auth.api.sendVerificationOTP({
    body: { email: address, type: 'sign-in' },
  });
  return codeFor(address);
}
async function request(path: string, body?: object, cookie?: string) {
  return auth.handler(
    new Request(`${origin}/api/auth/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: origin,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
}
async function login(address: string, otp = codeFor(address)) {
  return request('sign-in/email-otp', { email: address, otp });
}
function cookie(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const sysUrl = roleUrl(adminUrl, 'kitbase_sys');
  await migrateDatabase({
    adminUrl,
    sysUrl,
    appUrl: roleUrl(adminUrl, 'kitbase_app'),
  });
  db = await createAuthDatabase(sysUrl);
  auth = createAuth({
    database: db,
    origin,
    secret: 'integration-test-auth-secret-32-characters',
    mailer: {
      send(message) {
        messages.push(message);
        return Promise.resolve();
      },
    },
    canSignUp: (address) => Promise.resolve(address !== email('blocked')),
  });
});
afterEach(() => {
  vi.useRealTimers();
});
afterAll(async () => {
  await db.destroy();
  await container.stop();
  logInfo.mockRestore();
  logError.mockRestore();
});

describe('Better Auth with restricted Postgres role', () => {
  it('sends one email with the same six-digit secret in link and code, stores only hash and UUID account', async () => {
    const address = email('first');
    const otp = await send(address);
    const message = messages.at(-1);
    expect(message?.html).toContain(`code=${otp}`);
    expect(message?.text).toContain('15 phút');
    const stored = await sql<{
      value: string;
    }>`select value from auth.verification where identifier = ${'sign-in-otp-' + address}`.execute(
      db,
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]?.value).not.toContain(otp);
    const response = await login(address);
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(response.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
    expect(response.headers.get('set-cookie')).not.toMatch(/Domain=/i);
    const users = await sql<{
      id: string;
      email: string;
    }>`select id, email from auth."user" where email = ${address}`.execute(db);
    expect(users.rows[0]?.id).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    );
    expect((await login(address, otp)).ok).toBe(false);
  });
  it('reuses the same account after another code and rejects concurrent replay', async () => {
    const address = email('returning');
    await send(address);
    await login(address);
    const first = await sql<{
      id: string;
    }>`select id from auth."user" where email = ${address}`.execute(db);
    await send(address);
    const responses = await Promise.all([login(address), login(address)]);
    expect(responses.filter((response) => response.ok)).toHaveLength(1);
    const second = await sql<{
      id: string;
    }>`select id from auth."user" where email = ${address}`.execute(db);
    expect(second.rows).toEqual(first.rows);
  });
  it('expires a code after fifteen minutes', async () => {
    const address = email('expired');
    const otp = await send(address);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1);
    const response = await login(address, otp);
    expect(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({ code: 'OTP_EXPIRED' });
  });
  it('locks the correct code after five failed attempts; a fresh code works', async () => {
    const address = email('locked');
    const otp = await send(address);
    const wrong = otp === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 5; attempt++)
      expect((await login(address, wrong)).ok).toBe(false);
    expect((await login(address, otp)).status).toBe(403);
    await send(address);
    expect((await login(address)).ok).toBe(true);
  });
  it('checks signup eligibility before creating a user', async () => {
    const address = email('blocked');
    await send(address);
    expect((await login(address)).ok).toBe(false);
    expect(
      (
        await sql`select id from auth."user" where email = ${address}`.execute(
          db,
        )
      ).rows,
    ).toHaveLength(0);
  });
  it('expires idle sessions after 30 days and renews active sessions after one day', async () => {
    const address = email('session-age');
    await send(address);
    const response = await login(address);
    const token = cookie(response);
    const initial = await request('get-session', undefined, token);
    const first = (await initial.json()) as { session: { expiresAt: string } };
    expect(
      new Date(first.session.expiresAt).getTime() - Date.now(),
    ).toBeGreaterThan(29 * 86_400_000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 2 * 86_400_000);
    const active = await request('get-session', undefined, token);
    const renewed = (await active.json()) as { session: { expiresAt: string } };
    expect(new Date(renewed.session.expiresAt).getTime()).toBeGreaterThan(
      new Date(first.session.expiresAt).getTime(),
    );
    vi.setSystemTime(Date.now() + 31 * 86_400_000);
    expect(
      await (await request('get-session', undefined, token)).json(),
    ).toBeNull();
  });
  it('revokes only this device on logout, and every session on logout all', async () => {
    const address = email('logout');
    await send(address);
    const one = cookie(await login(address));
    await send(address);
    const two = cookie(await login(address));
    expect((await request('sign-out', {}, one)).ok).toBe(true);
    expect(
      await (await request('get-session', undefined, one)).json(),
    ).toBeNull();
    expect(
      await (await request('get-session', undefined, two)).json(),
    ).not.toBeNull();
    await send(address);
    const three = cookie(await login(address));
    expect((await request('revoke-sessions', {}, two)).ok).toBe(true);
    for (const token of [two, three])
      expect(
        await (await request('get-session', undefined, token)).json(),
      ).toBeNull();
  });
  it('has only DML privileges; auth tables are inaccessible to the app role', async () => {
    const privileges = await sql<{
      create: boolean;
      app: boolean;
      table: boolean;
    }>`select has_schema_privilege(current_user, 'auth', 'CREATE') as create, has_schema_privilege('kitbase_app','auth','USAGE') as app, has_table_privilege('kitbase_app','auth."user"','SELECT') as table`.execute(
      db,
    );
    expect(privileges.rows[0]).toEqual({
      create: false,
      app: false,
      table: false,
    });
    await expect(
      sql`create table auth.forbidden (id int)`.execute(db),
    ).rejects.toThrow();
  });
  it('never passes email, OTP, cookie or authorization values to its login logger', () => {
    const captured = JSON.stringify([
      ...logInfo.mock.calls,
      ...logError.mock.calls,
    ]);
    for (const message of messages) {
      expect(captured).not.toContain(message.to);
      expect(captured).not.toContain(codeFor(message.to));
    }
    expect(captured).not.toContain('better-auth.session_token');
  });
});
