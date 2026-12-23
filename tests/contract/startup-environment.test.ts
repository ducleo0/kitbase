import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// C15-S01 AC3: migrate, API and worker stop before connecting anywhere, name
// the missing/invalid variable and never print a secret value.
const root = fileURLToPath(new URL('../../', import.meta.url));
const tsx = fileURLToPath(
  new URL('../../node_modules/.bin/tsx', import.meta.url),
);
const leak = 'sentinel-password-must-not-leak';
// Port 1 refuses connections: an attempted connection would surface as
// ECONNREFUSED instead of the configuration message.
const unreachable = (role: string) =>
  `postgres://${role}:${leak}@127.0.0.1:1/kitbase`;

interface Outcome {
  code: number | null;
  output: string;
}

function run(
  entry: string,
  args: readonly string[],
  env: Record<string, string>,
): Promise<Outcome> {
  return new Promise((resolve, reject) => {
    const child = spawn(tsx, [entry, ...args], {
      cwd: root,
      // A clean environment: nothing from the developer's shell leaks in.
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${entry} did not stop: ${output}`));
    }, 25_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });
}

function expectStopped(
  outcome: Outcome,
  lines: readonly string[],
  hidden: readonly string[] = [],
): void {
  expect(outcome.code).toBe(1);
  expect(outcome.output).toContain('Missing or invalid environment variables:');
  for (const line of lines) expect(outcome.output).toContain(line);
  for (const value of [leak, ...hidden])
    expect(outcome.output).not.toContain(value);
  expect(outcome.output).not.toContain('ECONNREFUSED');
  // A short message, not a stack trace or a zod issue dump.
  expect(outcome.output).not.toMatch(/\n\s+at |ZodError|"code":/);
}

describe('startup environment checks', { timeout: 60_000 }, () => {
  it('migrate names BUILD_SHA and DEPLOY_ACTOR when they are missing', async () => {
    expectStopped(
      await run('apps/api/src/migrate.ts', ['migrate'], {
        MIGRATION_DATABASE_URL: unreachable('postgres'),
        DATABASE_APP_URL: unreachable('kitbase_app'),
        DATABASE_SYS_URL: unreachable('kitbase_sys'),
      }),
      ['BUILD_SHA: missing', 'DEPLOY_ACTOR: missing'],
    );
  });

  it('reset refuses the same way before touching the database', async () => {
    expectStopped(
      await run('apps/api/src/migrate.ts', ['reset', '--confirm-local-reset'], {
        MIGRATION_DATABASE_URL: unreachable('postgres'),
        DATABASE_APP_URL: unreachable('kitbase_app'),
        BUILD_SHA: 'local',
        DEPLOY_ACTOR: 'local',
      }),
      ['DATABASE_SYS_URL: missing'],
    );
  });

  it('API names INVITATION_TOKEN_SECRET when it is missing', async () => {
    expectStopped(
      await run('apps/api/src/index.ts', [], {
        DATABASE_APP_URL: unreachable('kitbase_app'),
        DATABASE_SYS_URL: unreachable('kitbase_sys'),
      }),
      ['INVITATION_TOKEN_SECRET: missing'],
    );
  });

  it('API rejects a short secret without printing it', async () => {
    const shortSecret = 'short-secret-value';
    expectStopped(
      await run('apps/api/src/index.ts', [], {
        DATABASE_APP_URL: unreachable('kitbase_app'),
        DATABASE_SYS_URL: unreachable('kitbase_sys'),
        INVITATION_TOKEN_SECRET: shortSecret,
      }),
      ['INVITATION_TOKEN_SECRET: must be at least 32 characters'],
      [shortSecret],
    );
  });

  it('worker names INVITATION_TOKEN_SECRET when it is missing', async () => {
    expectStopped(
      await run('apps/workers/src/index.ts', [], {
        DATABASE_APP_URL: unreachable('kitbase_app'),
        DATABASE_SYS_URL: unreachable('kitbase_sys'),
      }),
      ['INVITATION_TOKEN_SECRET: missing'],
    );
  });

  it('worker rejects an invalid database URL without printing it', async () => {
    expectStopped(
      await run('apps/workers/src/index.ts', [], {
        DATABASE_APP_URL: unreachable('kitbase_app'),
        DATABASE_SYS_URL: `not-a-url-${leak}`,
        INVITATION_TOKEN_SECRET: 'local-invitation-secret-at-least-32-chars',
      }),
      ['DATABASE_SYS_URL: must be a URL'],
      ['local-invitation-secret-at-least-32-chars'],
    );
  });
});
