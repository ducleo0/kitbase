import { describe, expect, it } from 'vitest';
import {
  isPublicHttpsOrigin,
  loadMailTestConfig,
  loadWorkerConfig,
} from '../config.js';
import { EnvironmentError } from '../env.js';
import { smtpConfig } from './config.js';
import { smtpTransportOptions } from './index.js';

// The SMTP variables live in the shared configuration schema (ADR-022 §4);
// `mail-test` loads them alone, the API and worker as part of theirs.
const load = (source: Record<string, string>) => loadMailTestConfig(source);
function problems(run: () => unknown): { variable: string; reason: string }[] {
  try {
    run();
  } catch (error) {
    if (error instanceof EnvironmentError) return [...error.problems];
    throw error;
  }
  return [];
}
const secret = 'sentinel-smtp-password-must-not-leak';
const production = {
  NODE_ENV: 'production',
  SMTP_HOST: 'smtp.tiemlan.vn',
  SMTP_PORT: '587',
  SMTP_SECURITY: 'starttls',
  SMTP_USER: 'mailer@tiemlan.vn',
  SMTP_PASSWORD: secret,
  MAIL_FROM_ADDRESS: 'no-reply@tiemlan.vn',
};

describe('SMTP configuration in dev', () => {
  it('keeps the Mailpit defaults: no TLS, no login, Kitbase sender', () => {
    expect(smtpConfig(load({}))).toEqual({
      host: '127.0.0.1',
      port: 1025,
      security: 'plain',
      from: { name: 'Kitbase', address: 'no-reply@kitbase.local' },
    });
  });

  it('treats empty lines as unset and asks for the other half of a login', () => {
    expect(
      smtpConfig(load({ SMTP_USER: '', SMTP_PASSWORD: '' })),
    ).not.toHaveProperty('auth');
    expect(problems(() => load({ SMTP_USER: 'u' }))).toEqual([
      { variable: 'SMTP_PASSWORD', reason: 'missing' },
    ]);
    expect(problems(() => load({ SMTP_PASSWORD: secret }))).toEqual([
      { variable: 'SMTP_USER', reason: 'missing' },
    ]);
  });
});

describe('SMTP configuration in production (ADR-022 §4)', () => {
  it('resolves the customer server, login and sender', () => {
    expect(
      smtpConfig(load({ ...production, MAIL_FROM_NAME: 'Tiệm Lan' })),
    ).toEqual({
      host: 'smtp.tiemlan.vn',
      port: 587,
      security: 'starttls',
      auth: { user: 'mailer@tiemlan.vn', pass: secret },
      from: { name: 'Tiệm Lan', address: 'no-reply@tiemlan.vn' },
    });
    expect(smtpConfig(load(production)).from.name).toBe('Kitbase');
  });

  it('names every missing variable at once, with no Mailpit fallback', () => {
    expect(problems(() => load({ NODE_ENV: 'production' }))).toEqual([
      { variable: 'SMTP_HOST', reason: 'missing' },
      { variable: 'SMTP_PORT', reason: 'missing' },
      { variable: 'SMTP_SECURITY', reason: 'missing' },
      { variable: 'SMTP_USER', reason: 'missing' },
      { variable: 'SMTP_PASSWORD', reason: 'missing' },
      { variable: 'MAIL_FROM_ADDRESS', reason: 'missing' },
    ]);
    let caught: unknown;
    try {
      load({ ...production, SMTP_PASSWORD: '' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvironmentError);
    expect((caught as EnvironmentError).variables).toEqual(['SMTP_PASSWORD']);
  });

  it('has no unencrypted mode and checks formats without echoing values', () => {
    for (const [variable, value] of [
      ['SMTP_SECURITY', 'none'],
      ['SMTP_PORT', '70000'],
      ['MAIL_FROM_ADDRESS', 'not-an-address'],
      ['MAIL_FROM_NAME', 'x'.repeat(101)],
      ['MAIL_FROM_NAME', 'Lan\r\nBcc: other@example.test'],
    ] as const) {
      let caught: unknown;
      try {
        load({ ...production, [variable]: value });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(EnvironmentError);
      expect((caught as EnvironmentError).variables).toEqual([variable]);
      expect((caught as EnvironmentError).message).not.toContain(value);
      expect((caught as EnvironmentError).message).not.toContain(secret);
    }
  });

  it('AC4: email links must use the public https domain', () => {
    expect(isPublicHttpsOrigin('https://kitbase.tiemlan.vn')).toBe(true);
    for (const origin of [
      'http://kitbase.tiemlan.vn',
      'https://localhost',
      'https://app.localhost',
      'https://127.0.0.1',
      'https://192.168.1.20:5173',
      'https://[::1]',
    ])
      expect(isPublicHttpsOrigin(origin)).toBe(false);
    // The worker sends the invitation links; the API is covered in env.test.ts.
    const worker = {
      ...production,
      DATABASE_APP_URL: 'postgres://kitbase_app:a@postgres:5432/kitbase',
      DATABASE_SYS_URL: 'postgres://kitbase_sys:s@postgres:5432/kitbase',
      INVITATION_TOKEN_SECRET: 'invitation-secret-at-least-32-characters',
    };
    expect(
      loadWorkerConfig({ ...worker, APP_ORIGIN: 'https://kitbase.tiemlan.vn' })
        .APP_ORIGIN,
    ).toBe('https://kitbase.tiemlan.vn');
    for (const origin of ['http://127.0.0.1:5173', 'https://10.0.0.5'])
      expect(
        problems(() => loadWorkerConfig({ ...worker, APP_ORIGIN: origin })),
      ).toEqual([
        { variable: 'APP_ORIGIN', reason: 'not_allowed_in_production' },
      ]);
  });
});

describe('smtpTransportOptions', () => {
  const base = smtpConfig(load(production));
  it('starttls requires the upgrade and always verifies the certificate', () => {
    expect(smtpTransportOptions(base)).toMatchObject({
      host: 'smtp.tiemlan.vn',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'mailer@tiemlan.vn', pass: secret },
      tls: { rejectUnauthorized: true },
    });
  });
  it('tls encrypts from the first byte; plain (dev) sends no login', () => {
    expect(
      smtpTransportOptions({ ...base, security: 'tls', port: 465 }),
    ).toMatchObject({ secure: true, requireTLS: false });
    const dev = smtpTransportOptions(smtpConfig(load({})));
    expect(dev).toMatchObject({ secure: false, requireTLS: false });
    expect(dev).not.toHaveProperty('auth');
  });
});
