import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  authLogger,
  createAuth,
} from '../../../packages/platform/auth/index.js';
import {
  createSignupPolicy,
  signupAllowlistEnabled,
} from '../../../packages/platform/identity/index.js';
import type { MailMessage } from '../../../packages/platform/mail/index.js';
import {
  createAuthDatabase,
  createSystemTenancy,
} from '../../../packages/platform/tenancy/index.js';
import { createApp } from './app.js';

// C15-S04 / ADR-022 §2 step 3, §6: `migrate` of an install adds the admin
// email to the signup allowlist; without it the install does not start.
const origin = 'https://app.tiemlan.vn';
const secret = 'install-admin-integration-secret-at-least-32-characters';
let container: StartedPostgreSqlContainer;
let adminUrl: string;
let roleUrl: (role: string) => string;

interface Run {
  code: number;
  output: string;
}

async function migrate(env: Record<string, string>): Promise<Run> {
  try {
    const { stdout, stderr } = await promisify(execFile)(
      'pnpm',
      ['db:migrate'],
      {
        cwd: fileURLToPath(new URL('../../../', import.meta.url)),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          MIGRATION_DATABASE_URL: adminUrl,
          DATABASE_SYS_URL: roleUrl('kitbase_sys'),
          DATABASE_APP_URL: roleUrl('kitbase_app'),
          BUILD_SHA: 'install-admin-test',
          DEPLOY_ACTOR: 'self-host',
          ...env,
        },
      },
    );
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: failed.code ?? 1,
      output: (failed.stdout ?? '') + (failed.stderr ?? ''),
    };
  }
}

async function allowlist(): Promise<string[]> {
  const system = await createSystemTenancy(roleUrl('kitbase_sys'), {
    info: () => undefined,
  });
  try {
    return await system.withSystem('signup.allowlist', async (database) => {
      const result = await sql<{ email: string }>`
        select email from identity.signup_allowlist order by email
      `.execute(database);
      return result.rows.map((row) => row.email);
    });
  } finally {
    await system.close();
  }
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  adminUrl = container.getConnectionUri();
  roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
});
afterAll(async () => {
  await container.stop();
});

describe('install admin added by migrate', () => {
  it('AC5: production migrate without KITBASE_ADMIN_EMAIL stops before touching the database', async () => {
    const run = await migrate({ KITBASE_ADMIN_EMAIL: '' });
    expect(run.code).not.toBe(0);
    expect(run.output).toContain('KITBASE_ADMIN_EMAIL: missing');
    expect(run.output).toContain('HUONG-DAN-CAI.md');
    const schema = await container.exec([
      'psql',
      '-U',
      container.getUsername(),
      '-d',
      container.getDatabase(),
      '-Atc',
      "select coalesce(to_regnamespace('identity')::text, 'none')",
    ]);
    expect(schema.output.trim()).toBe('none');
  });

  it('AC1: adds the admin email, normalised, and prints no email', async () => {
    const run = await migrate({ KITBASE_ADMIN_EMAIL: ' Lan@TiemLan.VN ' });
    expect(run.code).toBe(0);
    expect(run.output).toContain('Install admin: on the signup allowlist');
    expect(run.output.toLowerCase()).not.toContain('lan@');
    expect(run.output.toLowerCase()).not.toContain('tiemlan');
    expect(await allowlist()).toEqual(['lan@tiemlan.vn']);
  });

  it('a second migrate changes nothing', async () => {
    const run = await migrate({ KITBASE_ADMIN_EMAIL: 'lan@tiemlan.vn' });
    expect(run.code).toBe(0);
    expect(run.output).toContain('Database is up to date');
    expect(await allowlist()).toEqual(['lan@tiemlan.vn']);
  });

  it('a new admin email is added; the previous one is kept (ADR-022 §6)', async () => {
    const run = await migrate({ KITBASE_ADMIN_EMAIL: 'chu@tiemlan.vn' });
    expect(run.code).toBe(0);
    expect(await allowlist()).toEqual(['chu@tiemlan.vn', 'lan@tiemlan.vn']);
  });

  it('AC1, AC2, AC7: the admin gets a login code, a stranger is refused and only the event code is logged', async () => {
    const database = await createAuthDatabase(roleUrl('kitbase_sys'));
    const system = await createSystemTenancy(roleUrl('kitbase_sys'), {
      info: () => undefined,
    });
    const lines: unknown[] = [];
    const capture = (fields: unknown) => {
      lines.push(fields);
    };
    const info = vi.spyOn(authLogger, 'info').mockImplementation(capture);
    const warn = vi.spyOn(authLogger, 'warn').mockImplementation(capture);
    const error = vi.spyOn(authLogger, 'error').mockImplementation(capture);
    try {
      const messages: MailMessage[] = [];
      // As in the install: production, no SIGNUP_ALLOWLIST_ENABLED set.
      const canSignUp = createSignupPolicy(
        system,
        signupAllowlistEnabled(undefined, origin, 'production'),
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
      const start = (email: string) =>
        app.request('/api/auth/login/start', {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });

      const admin = await start('lan@tiemlan.vn');
      expect(admin.status).toBe(200);
      expect(messages.map((message) => message.to)).toEqual(['lan@tiemlan.vn']);

      const stranger = await start('abc@gmail.com');
      expect(stranger.status).toBe(403);
      const body = await stranger.text();
      expect(JSON.parse(body)).toEqual({ code: 'SIGNUP_NOT_ALLOWED' });
      // The refusal does not reveal who may sign up.
      expect(body).not.toContain('tiemlan');
      expect(messages).toHaveLength(1);

      expect(lines).toContainEqual({ result: 'signup_not_allowed' });
      const logged = JSON.stringify(lines);
      expect(logged).not.toContain('abc@gmail.com');
      expect(logged).not.toContain('abc');
      expect(logged).not.toContain('gmail');
    } finally {
      info.mockRestore();
      warn.mockRestore();
      error.mockRestore();
      await database.destroy();
      await system.close();
    }
  });
});
