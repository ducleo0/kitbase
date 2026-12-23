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

  it('rejects the e2e OTP override in production', () => {
    expect(() =>
      loadApiEnvironment({
        INVITATION_TOKEN_SECRET: invitation,
        AUTH_SECRET: 'production-auth-secret-at-least-32-chars',
        NODE_ENV: 'production',
        AUTH_OTP_RATE_LIMIT_MAX: '100',
      }),
    ).toThrow('AUTH_OTP_RATE_LIMIT_MAX: for the e2e server only');
  });
});
