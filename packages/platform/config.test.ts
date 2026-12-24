import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { checkConfigText } from './check-config.js';
import {
  checkInstallerConfig,
  loadApiConfig,
  loadMigrationConfig,
  loadWorkerConfig,
} from './config.js';
import { EnvironmentError, environmentErrorCodes } from './env.js';

// C15-S02 AC2 / ADR-022 §4: one schema, dev defaults, production requires
// everything, every problem reported at once with a fixed code, no value.
const hex = (seed: string) => seed.repeat(64).slice(0, 64);
const mail = {
  SMTP_HOST: 'smtp.tiemlan.vn',
  SMTP_PORT: '587',
  SMTP_SECURITY: 'starttls',
  SMTP_USER: 'mailer@tiemlan.vn',
  SMTP_PASSWORD: 'smtp-password-must-not-leak',
  MAIL_FROM_ADDRESS: 'no-reply@tiemlan.vn',
};
const installer = {
  KITBASE_DOMAIN: 'app.tiemlan.vn',
  ...mail,
  POSTGRES_PASSWORD: hex('a1'),
  KITBASE_APP_DB_PASSWORD: hex('b2'),
  KITBASE_SYS_DB_PASSWORD: hex('c3'),
  AUTH_SECRET: hex('d4'),
  INVITATION_TOKEN_SECRET: hex('e5'),
};
const production = {
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://app.tiemlan.vn',
  DATABASE_APP_URL: `postgres://kitbase_app:${hex('b2')}@postgres:5432/kitbase`,
  DATABASE_SYS_URL: `postgres://kitbase_sys:${hex('c3')}@postgres:5432/kitbase`,
  AUTH_SECRET: hex('d4'),
  INVITATION_TOKEN_SECRET: hex('e5'),
  ...mail,
};

function problems(run: () => unknown): Record<string, string> {
  try {
    run();
  } catch (error) {
    if (!(error instanceof EnvironmentError)) throw error;
    return Object.fromEntries(
      error.problems.map(({ variable, reason }) => [variable, reason]),
    );
  }
  throw new Error('Expected an EnvironmentError');
}

function message(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof EnvironmentError) return error.message;
    throw error;
  }
  throw new Error('Expected an EnvironmentError');
}

describe('installer configuration (kitbase.env)', () => {
  it('accepts a filled-in file', () => {
    expect(checkInstallerConfig(installer).SMTP_PORT).toBe(587);
  });

  it('reports every problem of a file at once, with its code', () => {
    expect(
      problems(() =>
        checkInstallerConfig({
          ...installer,
          KITBASE_DOMAIN: '',
          SMTP_PORT: '70000',
          SMTP_SECURITY: 'none',
          SMTP_PASSWORD: '',
          MAIL_FROM_ADDRESS: 'not-an-address',
          MAIL_FROM_NAME: '',
          POSTGRES_PASSWORD: 'short-password',
          KITBASE_APP_DB_PASSWORD: 'z'.repeat(64),
          AUTH_SECRET: undefined,
        }),
      ),
    ).toEqual({
      KITBASE_DOMAIN: 'missing',
      SMTP_PORT: 'out_of_range',
      SMTP_SECURITY: 'invalid_value',
      SMTP_PASSWORD: 'missing',
      MAIL_FROM_ADDRESS: 'invalid_format',
      POSTGRES_PASSWORD: 'too_short',
      KITBASE_APP_DB_PASSWORD: 'invalid_format',
      AUTH_SECRET: 'missing',
    });
  });

  it.each([
    'https://app.tiemlan.vn',
    'app.tiemlan.vn/',
    'app.tiemlan.vn:443',
    'localhost',
    '203.0.113.7',
    'tiemlan',
    'app tiemlan.vn',
  ])('rejects %s as KITBASE_DOMAIN', (domain) => {
    expect(
      problems(() =>
        checkInstallerConfig({ ...installer, KITBASE_DOMAIN: domain }),
      ),
    ).toEqual({ KITBASE_DOMAIN: 'invalid_format' });
  });

  it('accepts a domain typed in upper case and keeps it in lower case', () => {
    expect(
      checkInstallerConfig({ ...installer, KITBASE_DOMAIN: 'App.Tiemlan.VN' })
        .KITBASE_DOMAIN,
    ).toBe('app.tiemlan.vn');
  });

  it('requires different login and invitation secrets', () => {
    expect(
      problems(() =>
        checkInstallerConfig({
          ...installer,
          INVITATION_TOKEN_SECRET: installer.AUTH_SECRET,
        }),
      ),
    ).toEqual({ INVITATION_TOKEN_SECRET: 'must_differ' });
  });

  it('points to the install guide and never prints a value', () => {
    const leaky = {
      ...installer,
      KITBASE_DOMAIN: 'https://secret-domain.example',
      SMTP_HOST: 'smtp host with spaces',
      POSTGRES_PASSWORD: 'leaky-postgres',
    };
    const text = message(() => checkInstallerConfig(leaky));
    expect(text.split('\n').at(-1)).toBe(
      'See HUONG-DAN-CAI.md, section "Khi gặp lỗi", for what each code means.',
    );
    for (const value of Object.values(leaky)) expect(text).not.toContain(value);
  });
});

describe('check-config on the shipped template', () => {
  const template = readFileSync(
    new URL('../../infra/selfhost/kitbase.env.example', import.meta.url),
    'utf8',
  );

  it('names what the installer must still do and prints no template value', () => {
    const result = checkConfigText(template);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('KITBASE_DOMAIN: missing');
    for (const variable of [
      'SMTP_HOST',
      'SMTP_USER',
      'SMTP_PASSWORD',
      'MAIL_FROM_ADDRESS',
    ])
      expect(result.message).toContain(`${variable}: missing`);
    // Filled in by the template: STARTTLS on 587, sender name optional.
    for (const variable of ['SMTP_PORT', 'SMTP_SECURITY', 'MAIL_FROM_NAME'])
      expect(result.message).not.toContain(`${variable}:`);
    expect(result.message).toContain('AUTH_SECRET: too_short');
    for (const value of Object.values(parseEnv(template)))
      if (value) expect(result.message).not.toContain(`: ${value}`);
    expect(result.message).not.toContain('__GENERATED_BY_INIT__');
  });

  it('passes once the template is filled and secrets generated like init does', () => {
    const filled = template
      .replace(/^KITBASE_DOMAIN=$/m, 'KITBASE_DOMAIN=app.tiemlan.vn')
      .replace(/^SMTP_HOST=$/m, 'SMTP_HOST=smtp.tiemlan.vn')
      .replace(/^SMTP_USER=$/m, 'SMTP_USER=mailer@tiemlan.vn')
      .replace(/^SMTP_PASSWORD=$/m, `SMTP_PASSWORD='p$ss #word'`)
      .replace(/^MAIL_FROM_ADDRESS=$/m, 'MAIL_FROM_ADDRESS=no-reply@tiemlan.vn')
      .replace(
        /^(\w+)=__GENERATED_BY_INIT__$/gm,
        (_, name: string) => `${name}=${hex(name.length.toString(16))}`,
      );
    const generated = parseEnv(filled);
    expect(generated.AUTH_SECRET).not.toBe(generated.INVITATION_TOKEN_SECRET);
    expect(checkConfigText(filled)).toEqual({
      ok: true,
      message: 'kitbase.env: ok',
    });
  });
});

describe('process configuration', () => {
  it('dev keeps the local defaults (database, Mailpit, Vite origin)', () => {
    const env = loadWorkerConfig({ INVITATION_TOKEN_SECRET: hex('e5') });
    expect(env).toMatchObject({
      APP_ORIGIN: 'http://127.0.0.1:5173',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: 1025,
    });
    expect(env.SMTP_SECURITY).toBeUndefined();
    expect(env.SMTP_USER).toBeUndefined();
    expect(env.DATABASE_SYS_URL).toContain('127.0.0.1:5432');
  });

  it('production has no local default: database, SMTP and origin are required', () => {
    const expected = {
      APP_ORIGIN: 'missing',
      DATABASE_APP_URL: 'missing',
      DATABASE_SYS_URL: 'missing',
      SMTP_HOST: 'missing',
      SMTP_PORT: 'missing',
      SMTP_SECURITY: 'missing',
      SMTP_USER: 'missing',
      SMTP_PASSWORD: 'missing',
      MAIL_FROM_ADDRESS: 'missing',
    };
    expect(
      problems(() =>
        loadWorkerConfig({
          NODE_ENV: 'production',
          INVITATION_TOKEN_SECRET: hex('e5'),
        }),
      ),
    ).toEqual(expected);
    expect(
      problems(() =>
        loadApiConfig({
          NODE_ENV: 'production',
          INVITATION_TOKEN_SECRET: hex('e5'),
        }),
      ),
    ).toEqual({ ...expected, AUTH_SECRET: 'missing' });
  });

  it.each([
    'http://app.tiemlan.vn',
    'https://localhost',
    'https://127.0.0.1',
    'https://192.168.1.20:5173',
  ])('production refuses APP_ORIGIN %s', (origin) => {
    expect(
      problems(() => loadApiConfig({ ...production, APP_ORIGIN: origin })),
    ).toEqual({ APP_ORIGIN: 'not_allowed_in_production' });
  });

  it('production API and worker accept what compose derives from kitbase.env', () => {
    expect(loadApiConfig(production).AUTH_SECRET).toBe(hex('d4'));
    expect(loadWorkerConfig(production).APP_ORIGIN).toBe(
      'https://app.tiemlan.vn',
    );
  });

  it('production APP_ORIGIN built from an upper-case domain matches what a browser sends', () => {
    // compose: APP_ORIGIN=https://${KITBASE_DOMAIN} with the domain as typed.
    const typed = { ...production, APP_ORIGIN: 'https://App.Tiemlan.VN' };
    expect(loadApiConfig(typed).APP_ORIGIN).toBe('https://app.tiemlan.vn');
    expect(loadWorkerConfig(typed).APP_ORIGIN).toBe('https://app.tiemlan.vn');
  });

  it('production API refuses one secret for both login and invitations', () => {
    expect(
      problems(() =>
        loadApiConfig({
          ...production,
          INVITATION_TOKEN_SECRET: production.AUTH_SECRET,
        }),
      ),
    ).toEqual({ INVITATION_TOKEN_SECRET: 'must_differ' });
  });

  it('migration requires its variables in every mode', () => {
    expect(
      problems(() => loadMigrationConfig({ NODE_ENV: 'production' })),
    ).toEqual({
      MIGRATION_DATABASE_URL: 'missing',
      DATABASE_APP_URL: 'missing',
      DATABASE_SYS_URL: 'missing',
      BUILD_SHA: 'missing',
      DEPLOY_ACTOR: 'missing',
    });
  });

  it('uses only the published codes', () => {
    const seen = new Set<string>();
    for (const run of [
      () => checkInstallerConfig({ SMTP_PORT: 'abc', AUTH_SECRET: 'x' }),
      () => loadApiConfig({ ...production, APP_ORIGIN: 'http://x.vn' }),
      () => loadApiConfig({ APP_ORIGIN: 'https://shop.vn' }),
    ])
      for (const code of Object.values(problems(run))) seen.add(code);
    for (const code of seen)
      expect(environmentErrorCodes as readonly string[]).toContain(code);
  });
});
