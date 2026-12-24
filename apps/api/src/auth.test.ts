import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createAuth,
  authLogger,
} from '../../../packages/platform/auth/index.js';
import { createAuthDatabase } from '../../../packages/platform/tenancy/index.js';
import {
  MailDeliveryError,
  type MailMessage,
} from '../../../packages/platform/mail/index.js';
import { createApp } from './app.js';

let container: StartedPostgreSqlContainer;
let database: Awaited<ReturnType<typeof createAuthDatabase>>;
let app: ReturnType<typeof createApp>;
const origin = 'http://localhost:5173';
const messages: MailMessage[] = [];
// Set to make the next login emails fail like the customer's SMTP would.
let smtpFailure: MailDeliveryError | undefined;
const captured: unknown[] = [];
const info = vi.spyOn(authLogger, 'info').mockImplementation((fields) => {
  captured.push(fields);
  return authLogger;
});
const error = vi.spyOn(authLogger, 'error').mockImplementation((fields) => {
  captured.push(fields);
  return authLogger;
});
const send = (email: string) =>
  app.request('/api/auth/login/start', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
const verify = (email: string, otp: string) =>
  app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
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
      BUILD_SHA: 'auth-integration-test',
      DEPLOY_ACTOR: 'auth-test-runner',
    },
  });
  database = await createAuthDatabase(sysUrl);
  app = buildApp();
});
const secret = 'api-integration-test-server-secret-32-characters';
const buildAuth = (
  limits: { rateLimitMax?: number; otpRateLimitMax?: number } = {},
) =>
  createAuth({
    database,
    origin,
    secret,
    mailer: {
      send(message) {
        if (smtpFailure) return Promise.reject(smtpFailure);
        messages.push(message);
        return Promise.resolve();
      },
    },
    ...limits,
  });
const buildApp = (limits: { rateLimitMax?: number } = {}) =>
  createApp({ auth: buildAuth(limits), origin, secret });
const otpRules = (auth: ReturnType<typeof buildAuth>) =>
  auth.options.plugins.flatMap((plugin) => plugin.rateLimit);
// Better Auth keys its in-memory limiter by client IP + path, process-wide, so
// each case uses its own documentation-range address.
async function sessionStatuses(
  target: ReturnType<typeof createApp>,
  ip: string,
  count: number,
) {
  const statuses: number[] = [];
  for (let index = 0; index < count; index += 1)
    statuses.push(
      (
        await target.request('/api/auth/get-session', {
          headers: { Origin: origin, 'X-Forwarded-For': ip },
        })
      ).status,
    );
  return statuses;
}
afterEach(() => {
  vi.useRealTimers();
});
afterAll(async () => {
  await database.destroy();
  await container.stop();
  info.mockRestore();
  error.mockRestore();
});
describe('login API with real database and captured mail', () => {
  it('normalizes mixed case and surrounding spaces without creating a second account', async () => {
    expect((await send('  API@EXAMPLE.COM ')).ok).toBe(true);
    const otp = messages.at(-1)?.subject.match(/\d{6}/)?.[0] ?? '';
    const first = await verify(' API@Example.COM ', otp);
    expect(first.ok).toBe(true);
    const firstBody = (await first.json()) as {
      user: { id: string; email: string };
    };
    expect(firstBody.user.email).toBe('api@example.com');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 61_000);
    await send('api@example.com');
    const second = await verify(
      'api@example.com',
      messages.at(-1)?.subject.match(/\d{6}/)?.[0] ?? '',
    );
    expect(((await second.json()) as { user: { id: string } }).user.id).toBe(
      firstBody.user.id,
    );
  });
  it('limits all email send routes to five per sliding hour and exposes retry time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    expect((await send('budget@example.com')).ok).toBe(true);
    const cooldown = await send('budget@example.com');
    expect(cooldown.status).toBe(429);
    expect(await cooldown.json()).toMatchObject({
      code: 'RESEND_COOLDOWN',
      retryAt: start + 60_000,
    });
    for (let i = 1; i < 5; i++) {
      vi.setSystemTime(start + i * 60_000);
      expect((await send('BUDGET@EXAMPLE.COM ')).ok).toBe(true);
    }
    vi.setSystemTime(start + 300_000);
    const sixth = await send('budget@example.com');
    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toMatchObject({
      code: 'RATE_LIMITED',
      retryAt: start + 3_600_000,
    });
    expect(sixth.headers.get('retry-after')).toBe('3300');
    expect(
      messages.filter((message) => message.to === 'budget@example.com'),
    ).toHaveLength(5);
    const bypass = await app.request(
      '/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'budget@example.com', type: 'sign-in' }),
      },
    );
    expect(bypass.status).toBe(404);
    vi.setSystemTime(start + 3_600_000);
    expect((await send('budget@example.com')).ok).toBe(true);
  });
  it('captures success and failure logs without personal data or login credentials', async () => {
    await send('private-marker@example.com');
    await verify('private-marker@example.com', '000000');
    const logs = JSON.stringify(captured);
    expect(logs).toContain('login_email_sent');
    expect(logs).toContain('auth_rejected');
    for (const message of messages) {
      expect(logs).not.toContain(message.to);
      expect(logs).not.toContain(message.subject.match(/\d{6}/)?.[0]);
    }
    expect(logs).not.toContain('000000');
    expect(logs).not.toContain('Cookie');
  });
  it('C15-S03 AC7: SMTP failure answers EMAIL_SEND_FAILED, logs the SMTP code only, and a retry works at once', async () => {
    const email = 'smtp-down-marker@example.com';
    const before = messages.length;
    captured.length = 0;
    smtpFailure = new MailDeliveryError('auth_failed', 535);
    try {
      const failed = await send(email);
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({ code: 'EMAIL_SEND_FAILED' });
    } finally {
      smtpFailure = undefined;
    }
    expect(captured).toContainEqual({
      result: 'login_email_failed',
      subject: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
      error: 'auth_failed:535',
    });
    // Nothing was sent, so the per-email cooldown does not block "Thử lại".
    const retried = await send(email);
    expect(retried.ok).toBe(true);
    expect(messages.length).toBe(before + 1);
    expect(JSON.stringify(captured)).not.toContain('smtp-down-marker');
  });
});
describe('Better Auth per-IP limiter', () => {
  it('hands Better Auth the production limits unless the e2e server overrides them', () => {
    const production = buildAuth();
    expect(production.options.rateLimit).toEqual({
      enabled: true,
      window: 10,
      max: 100,
    });
    expect(otpRules(production).length).toBeGreaterThan(0);
    for (const rule of otpRules(production))
      expect(rule).toMatchObject({ window: 60, max: 30 });
    const e2e = buildAuth({ rateLimitMax: 2000, otpRateLimitMax: 1000 });
    expect(e2e.options.rateLimit).toEqual({
      enabled: true,
      window: 10,
      max: 2000,
    });
    for (const rule of otpRules(e2e))
      expect(rule).toMatchObject({ window: 60, max: 1000 });
  });
  it('answers 429 after 100 requests per 10 s on one path by default', async () => {
    const statuses = await sessionStatuses(app, '203.0.113.10', 101);
    expect(statuses.slice(0, 100)).toEqual(Array(100).fill(200));
    expect(statuses[100]).toBe(429);
  });
  it('C15-S02 / ADR-022 §3: two client addresses forwarded by Caddy have separate limits', async () => {
    const first = await sessionStatuses(app, '203.0.113.40', 101);
    expect(first[100]).toBe(429);
    // The proxy writes one X-Forwarded-For per request: another client is
    // not throttled by the first one's burst.
    expect(await sessionStatuses(app, '203.0.113.41', 1)).toEqual([200]);
  });
  it('an e2e override only raises the ceiling: the limiter still answers 429', async () => {
    const raised = buildApp({ rateLimitMax: 150 });
    const statuses = await sessionStatuses(raised, '203.0.113.20', 151);
    expect(statuses.slice(0, 150)).toEqual(Array(150).fill(200));
    expect(statuses[150]).toBe(429);
    // The default app built in the same process keeps the production ceiling.
    const defaults = await sessionStatuses(app, '203.0.113.30', 101);
    expect(defaults[100]).toBe(429);
  });
});
