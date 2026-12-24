import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { authLogger, createAuth } from '../../packages/platform/auth/index.js';
import {
  loadApiConfig,
  loadMigrationConfig,
} from '../../packages/platform/config.js';
import {
  createSignupPolicy,
  signupAllowlistEnabled,
} from '../../packages/platform/identity/index.js';
import type { MailMessage } from '../../packages/platform/mail/index.js';
import {
  createAuthDatabase,
  createSystemTenancy,
} from '../../packages/platform/tenancy/index.js';
import { createApp } from '../../apps/api/src/app.js';

// QA C15-S04: closed signup holds when a stranger bypasses /login/start and
// calls the remaining auth routes directly (production policy, real database).
const origin = 'https://app.tiemlan.vn';
const secret = 'qa-c15-s04-secret-at-least-32-characters-long';
let container: StartedPostgreSqlContainer;
let adminUrl: string;
const roleUrl = (role: string) => {
  const url = new URL(adminUrl);
  url.username = role;
  url.password = `${role}_test`;
  return url.toString();
};

async function migrate(env: Record<string, string>) {
  return promisify(execFile)('pnpm', ['db:migrate'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      MIGRATION_DATABASE_URL: adminUrl,
      DATABASE_SYS_URL: roleUrl('kitbase_sys'),
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      BUILD_SHA: 'qa-c15-s04',
      DEPLOY_ACTOR: 'self-host',
      ...env,
    },
  });
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  adminUrl = container.getConnectionUri();
  await migrate({ KITBASE_ADMIN_EMAIL: '  Chu.Tiem@TiemLan.vn ' });
});
afterAll(async () => {
  await container.stop();
});

describe('QA C15-S04 closed signup on production policy', () => {
  it('stranger cannot create an account by any route; admin (typed with capitals) can', async () => {
    const database = await createAuthDatabase(roleUrl('kitbase_sys'));
    const system = await createSystemTenancy(roleUrl('kitbase_sys'), {
      info: () => undefined,
    });
    const logged: unknown[] = [];
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(authLogger, level).mockImplementation((f: unknown) => {
        logged.push(f);
      }),
    );
    try {
      const messages: MailMessage[] = [];
      // A flag that tries to open signup must not matter in production.
      const canSignUp = createSignupPolicy(
        system,
        signupAllowlistEnabled('false', origin, 'production'),
      );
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
      const app = createApp({ auth, origin, secret, canSignUp });
      const post = (path: string, body: object) =>
        app.request(path, {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const users = async (email: string) => {
        const rows = await sql<{ n: string }>`
          select count(*)::text as n from auth."user" where email = ${email}
        `.execute(database);
        return Number(rows.rows[0]?.n);
      };

      // Direct sign-in with no OTP ever requested.
      const direct = await post('/api/auth/sign-in/email-otp', {
        email: 'ke.la@gmail.com',
        otp: '123456',
      });
      expect(direct.ok).toBe(false);
      expect(await users('ke.la@gmail.com')).toBe(0);

      // Plugin helper routes are not exposed.
      for (const path of [
        '/api/auth/email-otp/send-verification-otp',
        '/api/auth/sign-in/social',
        '/api/auth/sign-up/email',
        '/api/auth/email-otp/check-verification-otp',
      ]) {
        const response = await post(path, { email: 'ke.la@gmail.com' });
        expect(response.status, path).toBe(404);
      }

      // Defense in depth: even with a valid OTP issued behind the API's back,
      // the user-create hook refuses a stranger.
      await auth.api.sendVerificationOTP({
        body: { email: 'ke.la@gmail.com', type: 'sign-in' },
      });
      const otp = messages
        .findLast((m) => m.to === 'ke.la@gmail.com')
        ?.subject.match(/\d{6}/)?.[0];
      expect(otp).toMatch(/^\d{6}$/);
      const forged = await post('/api/auth/sign-in/email-otp', {
        email: 'Ke.La@Gmail.com',
        otp,
      });
      expect(forged.ok).toBe(false);
      expect(await users('ke.la@gmail.com')).toBe(0);

      // Look-alikes of the admin address do not inherit the allowlist.
      for (const email of [
        'chu.tiem+x@tiemlan.vn',
        'chu.tiem@tiemlan.vn.evil.com',
        'x@tiemlan.vn',
      ]) {
        const refused = await post('/api/auth/login/start', { email });
        expect(refused.status, email).toBe(403);
      }
      // Empty / oversized / non-email bodies are rejected, never an account.
      for (const email of ['', 'a'.repeat(400) + '@x.vn', 'khong-phai-email']) {
        const bad = await post('/api/auth/login/start', { email });
        expect(bad.ok, email).toBe(false);
      }

      // The admin gets a code, a full sign-in and an account.
      const start = await post('/api/auth/login/start', {
        email: ' CHU.TIEM@tiemlan.VN ',
      });
      expect(start.status).toBe(200);
      const adminOtp = messages
        .findLast((m) => m.to === 'chu.tiem@tiemlan.vn')
        ?.subject.match(/\d{6}/)?.[0];
      const signIn = await post('/api/auth/sign-in/email-otp', {
        email: 'chu.tiem@tiemlan.vn',
        otp: adminOtp,
      });
      expect(signIn.status).toBe(200);
      expect(await users('chu.tiem@tiemlan.vn')).toBe(1);

      const text = JSON.stringify(logged).toLowerCase();
      for (const needle of ['ke.la', 'gmail', 'evil', 'chu.tiem', 'tiemlan'])
        expect(text, needle).not.toContain(needle);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
      await database.destroy();
      await system.close();
    }
  });

  it('config: production cannot open signup or omit the admin; dev may', () => {
    const base = {
      NODE_ENV: 'production',
      APP_ORIGIN: origin,
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      DATABASE_SYS_URL: roleUrl('kitbase_sys'),
      AUTH_SECRET: 'a'.repeat(64),
      INVITATION_TOKEN_SECRET: 'b'.repeat(64),
      SMTP_HOST: 'smtp.tiemlan.vn',
      SMTP_PORT: '587',
      SMTP_SECURITY: 'starttls',
      SMTP_USER: 'u',
      SMTP_PASSWORD: 'p',
      MAIL_FROM_ADDRESS: 'no-reply@tiemlan.vn',
    };
    expect(() =>
      loadApiConfig({ ...base, SIGNUP_ALLOWLIST_ENABLED: 'false' }),
    ).toThrow(/SIGNUP_ALLOWLIST_ENABLED/);
    const migration = {
      NODE_ENV: 'production',
      MIGRATION_DATABASE_URL: adminUrl,
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      DATABASE_SYS_URL: roleUrl('kitbase_sys'),
      BUILD_SHA: 'x',
      DEPLOY_ACTOR: 'self-host',
    };
    for (const value of [undefined, '', '   ', 'khong-hop-le'])
      expect(() =>
        loadMigrationConfig({ ...migration, KITBASE_ADMIN_EMAIL: value }),
      ).toThrow(/KITBASE_ADMIN_EMAIL/);
    expect(() =>
      loadMigrationConfig({ ...migration, NODE_ENV: 'development' }),
    ).not.toThrow();
  });
});
