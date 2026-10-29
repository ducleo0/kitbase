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
import type { MailMessage } from '../../../packages/platform/mail/index.js';
import { createApp } from './app.js';

let container: StartedPostgreSqlContainer;
let database: Awaited<ReturnType<typeof createAuthDatabase>>;
let app: ReturnType<typeof createApp>;
const origin = 'http://localhost:5173';
const messages: MailMessage[] = [];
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
  const secret = 'api-integration-test-server-secret-32-characters';
  const auth = createAuth({
    database,
    origin,
    secret,
    mailer: {
      send(message) {
        messages.push(message);
        return Promise.resolve();
      },
    },
  });
  app = createApp({ auth, origin, secret });
});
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
});
