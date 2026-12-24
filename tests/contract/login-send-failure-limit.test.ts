import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  authLogger,
  createAuth,
  IP_FAILED_SENDS_PER_HOUR,
} from '../../packages/platform/auth/index.js';
import {
  MailDeliveryError,
  type MailMessage,
} from '../../packages/platform/mail/index.js';
import { createAuthDatabase } from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';

// #215: a login email that failed to send may be asked for again at once
// (C15-S03 AC7), but failed sends stay budgeted per address and per client IP
// so nobody can make the server dial a failing SMTP server without limit.
const origin = 'http://localhost:5173';
let container: StartedPostgreSqlContainer;
let authDb: Kysely<unknown>;
let app: ReturnType<typeof createApp>;
const dialled: string[] = [];
let smtpDown = true;
let hold: Promise<void> | undefined;
const captured: unknown[] = [];
const capture = (fields: unknown) => {
  captured.push(fields);
  return authLogger;
};
vi.spyOn(authLogger, 'info').mockImplementation(capture);
vi.spyOn(authLogger, 'warn').mockImplementation(capture);
vi.spyOn(authLogger, 'error').mockImplementation(capture);

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const url = (role: string) => {
    const value = new URL(adminUrl);
    value.username = role;
    value.password = `${role}_test`;
    return value.toString();
  };
  const sysUrl = url('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl: url('kitbase_app'), sysUrl });
  authDb = await createAuthDatabase(sysUrl);
  const secret = 'login-failure-limit-test-secret-32-characters';
  const auth = createAuth({
    database: authDb,
    origin,
    secret,
    mailer: {
      async send(message: MailMessage) {
        dialled.push(message.to);
        await hold;
        if (smtpDown) throw new MailDeliveryError('unreachable');
      },
    },
  });
  app = createApp({ auth, origin, secret });
}, 120_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await authDb.destroy();
  await container.stop();
});

const send = async (email: string, ip: string): Promise<Response> =>
  await app.request('/api/auth/login/start', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: JSON.stringify({ email }),
  });
const reached = (email: string) =>
  dialled.filter((address) => address === email).length;

describe('#215 failed login email budget', () => {
  it('per address: each failure can be retried at once, at most five SMTP attempts an hour', async () => {
    smtpDown = true;
    const email = 'limit-email-marker@example.com';
    for (let attempt = 0; attempt < 5; attempt++) {
      const failed = await send(email, '198.51.100.1');
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({ code: 'EMAIL_SEND_FAILED' });
    }
    // A sixth try, from another IP too, is refused before touching SMTP.
    const blocked = await send(email, '198.51.100.2');
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { code: string; retryAt: number };
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.retryAt).toBeGreaterThan(Date.now() + 3_500_000);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(3_500);
    expect(reached(email)).toBe(5);
    expect(JSON.stringify(captured)).not.toContain('limit-email-marker');
  });

  it('per client IP: failures across many addresses stop at the IP budget; other IPs are unaffected', async () => {
    smtpDown = true;
    const ip = '198.51.100.10';
    const before = dialled.length;
    for (let index = 0; index < IP_FAILED_SENDS_PER_HOUR; index++)
      expect((await send(`ip-${String(index)}@example.com`, ip)).status).toBe(
        503,
      );
    const blocked = await send('ip-extra@example.com', ip);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(blocked.headers.get('retry-after')).not.toBeNull();
    expect(dialled.length - before).toBe(IP_FAILED_SENDS_PER_HOUR);
    expect(reached('ip-extra@example.com')).toBe(0);
    // The refused address kept its own budget, and other IPs still get through.
    smtpDown = false;
    expect((await send('ip-extra@example.com', '198.51.100.11')).ok).toBe(true);
    expect(reached('ip-extra@example.com')).toBe(1);
    expect(JSON.stringify(captured)).not.toContain(ip);
  });

  it('per client IP: parallel requests cannot slip past the budget while sends are in flight', async () => {
    smtpDown = true;
    let open: (() => void) | undefined;
    hold = new Promise<void>((resolve) => {
      open = resolve;
    });
    const before = dialled.length;
    const pending = Array.from(
      { length: IP_FAILED_SENDS_PER_HOUR + 10 },
      (_, i) => send(`parallel-${String(i)}@example.com`, '198.51.100.20'),
    );
    try {
      await vi.waitFor(() => {
        expect(dialled.length - before).toBe(IP_FAILED_SENDS_PER_HOUR);
      });
    } finally {
      open?.();
      hold = undefined;
    }
    const statuses = (await Promise.all(pending)).map(({ status }) => status);
    expect(statuses.filter((status) => status === 503)).toHaveLength(
      IP_FAILED_SENDS_PER_HOUR,
    );
    expect(statuses.filter((status) => status === 429)).toHaveLength(10);
    expect(dialled.length - before).toBe(IP_FAILED_SENDS_PER_HOUR);
  });

  it('sent emails do not use up the IP failure budget', async () => {
    smtpDown = false;
    for (let index = 0; index <= IP_FAILED_SENDS_PER_HOUR + 5; index++)
      expect(
        (await send(`ok-${String(index)}@example.com`, '198.51.100.30')).ok,
      ).toBe(true);
  });

  it('C15-S03 AC7 still holds: after a temporary failure the next try is sent', async () => {
    const email = 'recovers@example.com';
    smtpDown = true;
    expect((await send(email, '198.51.100.40')).status).toBe(503);
    smtpDown = false;
    const retried = await send(email, '198.51.100.40');
    expect(retried.ok).toBe(true);
    expect(reached(email)).toBe(2);
  });
});
