import { describe, expect, it } from 'vitest';
import {
  IP_FAILED_SENDS_PER_HOUR,
  LoginFailureLimiter,
  LoginLimiter,
  normalizeEmail,
  safeReturnPath,
} from './policy.js';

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
  it('C15-S03 AC7: marking an unsent attempt lifts only that cooldown', () => {
    const limiter = new LoginLimiter('test-server-key');
    const first = limiter.take('a@example.com', 0);
    if (!first.allowed) throw new Error('first attempt must be allowed');
    limiter.markUnsent('a@example.com', first.resendAt);
    const second = limiter.take('a@example.com', 1);
    expect(second).toEqual({ allowed: true, resendAt: 60_001 });
    // A stale or foreign resendAt changes nothing.
    limiter.markUnsent('a@example.com', 999);
    limiter.markUnsent('b@example.com', 60_001);
    expect(limiter.take('a@example.com', 2)).toMatchObject({
      allowed: false,
      reason: 'cooldown',
    });
  });
  it('#215: unsent attempts keep their hourly slot, so a failing SMTP is dialled at most five times an hour', () => {
    const limiter = new LoginLimiter('test-server-key');
    for (let i = 0; i < 5; i++) {
      const attempt = limiter.take('a@example.com', i);
      if (!attempt.allowed)
        throw new Error(`attempt ${String(i)} must be allowed`);
      limiter.markUnsent('a@example.com', attempt.resendAt);
    }
    expect(limiter.take('a@example.com', 5)).toEqual({
      allowed: false,
      retryAt: 3_600_000,
      reason: 'hourly',
    });
    // Another address is unaffected; the slot frees after the sliding hour.
    expect(limiter.take('b@example.com', 5).allowed).toBe(true);
    expect(limiter.take('a@example.com', 3_600_000).allowed).toBe(true);
  });
  it('#215: caps failed or in-flight sends per client IP, giving back sent ones', () => {
    const limiter = new LoginFailureLimiter('test-server-key', 3);
    const first = limiter.take('203.0.113.1', 0);
    if (!first.allowed) throw new Error('first slot must be allowed');
    // A sent email gives its slot back.
    limiter.release('203.0.113.1', first.slot);
    for (let i = 1; i <= 3; i++)
      expect(limiter.take('203.0.113.1', i).allowed).toBe(true);
    expect(limiter.take('203.0.113.1', 4)).toEqual({
      allowed: false,
      retryAt: 3_600_001,
    });
    // Other IPs and requests without a trusted IP have their own budget.
    expect(limiter.take('203.0.113.2', 4).allowed).toBe(true);
    expect(limiter.take(null, 4).allowed).toBe(true);
    // A stale or foreign slot changes nothing.
    limiter.release('203.0.113.1', 999);
    limiter.release('203.0.113.2', 1);
    expect(limiter.take('203.0.113.1', 5).allowed).toBe(false);
    expect(limiter.take('203.0.113.1', 3_600_001).allowed).toBe(true);
    expect(IP_FAILED_SENDS_PER_HOUR).toBe(20);
  });
});
