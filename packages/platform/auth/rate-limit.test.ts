import { describe, expect, it } from 'vitest';
import { authRateLimits } from './index.js';

describe('authRateLimits', () => {
  it('returns the production per-IP limits when no override is passed', () => {
    const production = {
      global: { window: 10, max: 100 },
      otp: { window: 60, max: 30 },
    };
    expect(authRateLimits()).toEqual(production);
    expect(authRateLimits({})).toEqual(production);
    expect(
      authRateLimits({ rateLimitMax: undefined, otpRateLimitMax: undefined }),
    ).toEqual(production);
  });

  it('lets the e2e overrides raise max only, keeping each window', () => {
    expect(
      authRateLimits({ rateLimitMax: 2000, otpRateLimitMax: 1000 }),
    ).toEqual({
      global: { window: 10, max: 2000 },
      otp: { window: 60, max: 1000 },
    });
  });

  it('does not carry an override over to a later call without one', () => {
    authRateLimits({ rateLimitMax: 2000, otpRateLimitMax: 1000 });
    expect(authRateLimits()).toEqual({
      global: { window: 10, max: 100 },
      otp: { window: 60, max: 30 },
    });
  });
});
