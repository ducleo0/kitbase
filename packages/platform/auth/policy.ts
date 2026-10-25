import { createHmac } from 'node:crypto';
import { z } from 'zod';

export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();
export const emailSchema = z.string().transform(normalizeEmail).pipe(z.email());
export function safeReturnPath(path: string | null | undefined): string {
  if (
    !path ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    /[\\\s]/.test(path)
  )
    return '/';
  return path;
}
export class LoginLimiter {
  private readonly attempts = new Map<string, number[]>();
  constructor(private readonly key: string) {}
  fingerprint(email: string): string {
    return createHmac('sha256', this.key)
      .update(normalizeEmail(email))
      .digest('hex');
  }
  take(
    email: string,
    now = Date.now(),
  ):
    | { allowed: true; resendAt: number }
    | { allowed: false; retryAt: number; reason: 'cooldown' | 'hourly' } {
    // Reap expired keys to bound memory for a single-process pilot.
    for (const [key, values] of this.attempts)
      if ((values.at(-1) ?? 0) <= now - 3_600_000) this.attempts.delete(key);
    const key = this.fingerprint(email);
    const times = (this.attempts.get(key) ?? []).filter(
      (time) => time > now - 3_600_000,
    );
    if (times.length >= 5)
      return {
        allowed: false,
        retryAt: (times[0] ?? now) + 3_600_000,
        reason: 'hourly',
      };
    const last = times.at(-1);
    if (last !== undefined && now < last + 60_000)
      return { allowed: false, retryAt: last + 60_000, reason: 'cooldown' };
    this.attempts.set(key, [...times, now]);
    return { allowed: true, resendAt: now + 60_000 };
  }
}
