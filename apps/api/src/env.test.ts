import { describe, expect, it } from 'vitest';
import { EnvironmentError } from '../../../packages/platform/env.js';
import { loadApiEnvironment } from './env.js';

const invitation = 'local-invitation-secret-at-least-32-chars';

describe('loadApiEnvironment', () => {
  it('starts locally with only INVITATION_TOKEN_SECRET set', () => {
    const env = loadApiEnvironment({ INVITATION_TOKEN_SECRET: invitation });
    expect(env.APP_ORIGIN).toBe('http://127.0.0.1:5173');
    expect(env.AUTH_SECRET).toBeUndefined();
  });

  it('requires AUTH_SECRET outside localhost and names only the variable', () => {
    for (const source of [
      { APP_ORIGIN: 'https://shop.example.vn' },
      { NODE_ENV: 'production' },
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
    };
    for (const source of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'production', APP_ORIGIN: 'http://127.0.0.1:5174' },
      { APP_ORIGIN: 'https://shop.example.vn' },
      { APP_ORIGIN: 'http://192.168.1.20:5173' },
    ])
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
        expect((caught as EnvironmentError).variables).toEqual([variable]);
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
});
