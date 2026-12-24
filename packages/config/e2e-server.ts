import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer } from 'testcontainers';
import { spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const apiPort = process.env.E2E_API_PORT ?? '3001';
const adminPort = process.env.E2E_ADMIN_PORT ?? '5174';
const mailpitPort = Number(process.env.E2E_MAILPIT_PORT ?? 8026);
const workersHealthPort = process.env.E2E_WORKERS_HEALTH_PORT ?? '3002';
const postgres = await new PostgreSqlContainer('postgres:18').start();
// Only credentials for this disposable test container; never production env.
const databaseFixture = join(tmpdir(), `kitbase-e2e-database-${apiPort}.json`);
let smtp: Awaited<ReturnType<GenericContainer['start']>> | undefined;
let api: ChildProcess | undefined;
let workers: ChildProcess | undefined;
async function cleanup() {
  api?.kill('SIGTERM');
  workers?.kill('SIGTERM');
  await rm(databaseFixture, { force: true });
  await Promise.all([postgres.stop(), smtp?.stop()]);
}
try {
  smtp = await new GenericContainer('axllent/mailpit:v1.29')
    .withExposedPorts(1025, { container: 8025, host: mailpitPort })
    .start();
  const adminUrl = postgres.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_e2e`;
    return url.toString();
  };
  const sysUrl = roleUrl('kitbase_sys');
  await promisify(execFile)('pnpm', ['db:migrate'], {
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: adminUrl,
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      DATABASE_SYS_URL: sysUrl,
      BUILD_SHA: 'e2e-build',
      DEPLOY_ACTOR: 'e2e-runner',
    },
  });
  await writeFile(
    databaseFixture,
    JSON.stringify({ adminUrl, appUrl: roleUrl('kitbase_app'), sysUrl }),
    { mode: 0o600 },
  );
  api = spawn('pnpm', ['exec', 'tsx', 'apps/api/src/index.ts'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      API_HOST: '127.0.0.1',
      API_PORT: apiPort,
      APP_ORIGIN: `http://127.0.0.1:${adminPort}`,
      DATABASE_SYS_URL: sysUrl,
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      SMTP_HOST: smtp.getHost(),
      SMTP_PORT: String(smtp.getMappedPort(1025)),
      AUTH_SECRET: 'e2e-isolated-test-server-secret-at-least-32-characters',
      INVITATION_TOKEN_SECRET: 'e2e-invitation-secret-at-least-32-characters',
      // All e2e clients (several Playwright workers) share 127.0.0.1, so the
      // per-IP Better Auth ceilings are raised, never disabled. Accepted only
      // with this loopback APP_ORIGIN (apps/api/src/env.ts). The per-email
      // cooldown and hourly budget stay real and are asserted in
      // email-login.spec.ts.
      AUTH_OTP_RATE_LIMIT_MAX: '1000',
      AUTH_RATE_LIMIT_MAX: '2000',
    },
  });
  workers = spawn('pnpm', ['exec', 'tsx', 'apps/workers/src/index.ts'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_SYS_URL: sysUrl,
      DATABASE_APP_URL: roleUrl('kitbase_app'),
      APP_ORIGIN: `http://127.0.0.1:${adminPort}`,
      SMTP_HOST: smtp.getHost(),
      SMTP_PORT: String(smtp.getMappedPort(1025)),
      WORKERS_HEALTH_PORT: workersHealthPort,
      INVITATION_TOKEN_SECRET: 'e2e-invitation-secret-at-least-32-characters',
    },
  });
  api.on('exit', () => {
    void cleanup().finally(() => process.exit());
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      void cleanup().finally(() => process.exit());
    });
} catch (error) {
  await cleanup();
  throw error;
}
