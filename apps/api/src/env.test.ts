import { describe, expect, it } from 'vitest';
import { EnvironmentError } from '../../../packages/platform/env.js';
import { loadApiEnvironment } from './env.js';

const invitation = 'local-invitation-secret-at-least-32-chars';
// C15-S03: production now also needs the customer's SMTP server and a public
// https APP_ORIGIN; these cases supply them so each rule is seen on its own.
const smtp = {
  SMTP_HOST: 'smtp.example.vn',
  SMTP_PORT: '587',
  SMTP_SECURITY: 'starttls',
  SMTP_USER: 'mailer@example.vn',
  SMTP_PASSWORD: 'smtp-password-must-not-leak',
  MAIL_FROM_ADDRESS: 'no-reply@example.vn',
};

describe('loadApiEnvironment', () => {
  it('starts locally with only INVITATION_TOKEN_SECRET set', () => {
    const env = loadApiEnvironment({ INVITATION_TOKEN_SECRET: invitation });
    expect(env.APP_ORIGIN).toBe('http://127.0.0.1:5173');
    expect(env.AUTH_SECRET).toBeUndefined();
  });

  it('requires AUTH_SECRET outside localhost and names only the variable', () => {
    for (const source of [
      { APP_ORIGIN: 'https://shop.example.vn' },
      {
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://shop.example.vn',
        ...smtp,
      },
    ]) {
      let caught: unknown;
      try {
        loadApiEnvironment({ INVITATION_TOKEN_SECRET: invitation, ...source });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(EnvironmentError);
      expect((caught as EnvironmentError).variables).toEqual(['AUTH_SECRET']);
      expect((caught as EnvironmentError).message).not.toContain(invitation);
    }
  });

  it('rejects the e2e rate-limit overrides outside a loopback, non-production server', () => {
    const production = {
      INVITATION_TOKEN_SECRET: invitation,
      AUTH_SECRET: 'production-auth-secret-at-least-32-chars',
      ...smtp,
    };
    for (const [source, also] of [
      [{ NODE_ENV: 'production', APP_ORIGIN: 'https://shop.example.vn' }, []],
      // A loopback origin is itself refused in production (C15-S03 AC4).
      [
        { NODE_ENV: 'production', APP_ORIGIN: 'http://127.0.0.1:5174' },
        ['APP_ORIGIN'],
      ],
      [{ APP_ORIGIN: 'https://shop.example.vn' }, []],
      [{ APP_ORIGIN: 'http://192.168.1.20:5173' }, []],
    ] as const)
      for (const variable of [
        'AUTH_OTP_RATE_LIMIT_MAX',
        'AUTH_RATE_LIMIT_MAX',
      ]) {
        let caught: unknown;
        try {
          loadApiEnvironment({ ...production, ...source, [variable]: '1000' });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(EnvironmentError);
        expect((caught as EnvironmentError).variables).toEqual([
          ...also,
          variable,
        ]);
        expect((caught as EnvironmentError).message).toContain(
          'for the e2e server only',
        );
      }
  });

  it('accepts the overrides only for the loopback e2e server and leaves them unset otherwise', () => {
    const e2e = loadApiEnvironment({
      INVITATION_TOKEN_SECRET: invitation,
      APP_ORIGIN: 'http://127.0.0.1:5174',
      AUTH_OTP_RATE_LIMIT_MAX: '1000',
      AUTH_RATE_LIMIT_MAX: '5000',
    });
    expect(e2e.AUTH_OTP_RATE_LIMIT_MAX).toBe(1000);
    expect(e2e.AUTH_RATE_LIMIT_MAX).toBe(5000);
    const plain = loadApiEnvironment({ INVITATION_TOKEN_SECRET: invitation });
    expect(plain.AUTH_OTP_RATE_LIMIT_MAX).toBeUndefined();
    expect(plain.AUTH_RATE_LIMIT_MAX).toBeUndefined();
  });

  it('C15-S03: production reports SMTP, origin and AUTH_SECRET problems together, without values', () => {
    let caught: unknown;
    try {
      loadApiEnvironment({
        INVITATION_TOKEN_SECRET: invitation,
        NODE_ENV: 'production',
        SMTP_HOST: 'smtp.example.vn',
        SMTP_PASSWORD: smtp.SMTP_PASSWORD,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EnvironmentError);
    expect((caught as EnvironmentError).variables).toEqual([
      'SMTP_PORT',
      'SMTP_SECURITY',
      'SMTP_USER',
      'MAIL_FROM_ADDRESS',
      'APP_ORIGIN',
      'AUTH_SECRET',
    ]);
    const message = (caught as EnvironmentError).message;
    for (const value of [smtp.SMTP_PASSWORD, 'smtp.example.vn', invitation])
      expect(message).not.toContain(value);
  });

  it('C15-S03: a complete production configuration starts', () => {
    const env = loadApiEnvironment({
      INVITATION_TOKEN_SECRET: invitation,
      AUTH_SECRET: 'production-auth-secret-at-least-32-chars',
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://shop.example.vn',
      ...smtp,
    });
    expect(env.SMTP_SECURITY).toBe('starttls');
    expect(env.SMTP_PORT).toBe(587);
  });
});
