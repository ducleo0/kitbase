import { describe, expect, it } from 'vitest';
import { signupAllowlistEnabled, maskEmail } from './signup-policy.js';

describe('signup configuration and admin privacy', () => {
  it('defaults off locally and on for staging or production', () => {
    expect(signupAllowlistEnabled(undefined, 'http://localhost:5173')).toBe(
      false,
    );
    expect(signupAllowlistEnabled(undefined, 'http://127.0.0.1:5173')).toBe(
      false,
    );
    expect(
      signupAllowlistEnabled(undefined, 'https://staging.kitbase.vn'),
    ).toBe(true);
    expect(
      signupAllowlistEnabled(undefined, 'http://localhost', 'production'),
    ).toBe(true);
    expect(signupAllowlistEnabled('true', 'http://localhost')).toBe(true);
    expect(signupAllowlistEnabled('false', 'https://kitbase.vn')).toBe(false);
  });
  it('keeps signup closed in production even when the flag says false (ADR-022 §6)', () => {
    expect(
      signupAllowlistEnabled('false', 'https://app.tiemlan.vn', 'production'),
    ).toBe(true);
    expect(
      signupAllowlistEnabled('false', 'http://localhost', 'development'),
    ).toBe(false);
  });
  it('rejects mistyped flags instead of silently disabling enforcement', () => {
    expect(() => signupAllowlistEnabled('TRUE', 'http://localhost')).toThrow();
    expect(() => signupAllowlistEnabled('', 'http://localhost')).toThrow();
  });
  it('masks both local part and domain for administrative output', () => {
    expect(maskEmail(' Private@example.com ')).toBe('p***@e***');
    expect(maskEmail('a@b.vn')).toBe('a***@b***');
  });
});
