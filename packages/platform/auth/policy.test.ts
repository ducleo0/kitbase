import { describe, expect, it } from 'vitest';
import { LoginLimiter, normalizeEmail, safeReturnPath } from './policy.js';

describe('login policy', () => {
  it('normalizes email and accepts only local return paths', () => {
    expect(normalizeEmail(' A@Example.COM ')).toBe('a@example.com');
    for (const path of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      '/\nevil',
    ])
      expect(safeReturnPath(path)).toBe('/');
    expect(safeReturnPath('/invite/abc')).toBe('/invite/abc');
  });
  it('enforces cooldown and a sliding hourly budget without storing email', () => {
    const limiter = new LoginLimiter('test-server-key');
    expect(limiter.take('a@example.com', 0)).toEqual({
      allowed: true,
      resendAt: 60_000,
    });
    expect(limiter.take('a@example.com', 1)).toEqual({
      allowed: false,
      retryAt: 60_000,
      reason: 'cooldown',
    });
    for (let i = 1; i < 5; i++)
      expect(limiter.take('a@example.com', i * 60_000).allowed).toBe(true);
    expect(limiter.take('a@example.com', 300_000)).toEqual({
      allowed: false,
      retryAt: 3_600_000,
      reason: 'hourly',
    });
    expect(limiter.take('a@example.com', 3_600_000).allowed).toBe(true);
  });
  it('C15-S03 AC7: releasing an unsent attempt frees only that slot', () => {
    const limiter = new LoginLimiter('test-server-key');
    const first = limiter.take('a@example.com', 0);
    if (!first.allowed) throw new Error('first attempt must be allowed');
    limiter.release('a@example.com', first.resendAt);
    const second = limiter.take('a@example.com', 1);
    expect(second).toEqual({ allowed: true, resendAt: 60_001 });
    // A stale or foreign resendAt changes nothing.
    limiter.release('a@example.com', 999);
    limiter.release('b@example.com', 60_001);
    expect(limiter.take('a@example.com', 2)).toMatchObject({
      allowed: false,
      reason: 'cooldown',
    });
  });
});
