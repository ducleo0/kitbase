import { createHmac } from 'node:crypto';

import { normalizeEmail } from '../identity/email.js';
export { normalizeEmail, emailSchema } from '../identity/email.js';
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
const HOUR = 3_600_000;
const COOLDOWN = 60_000;
const HOURLY_SENDS = 5;
/** Failed or in-flight login emails one client IP may cause per hour (#215). */
export const IP_FAILED_SENDS_PER_HOUR = 20;
interface Attempt {
  at: number;
  // False once the email is known not to have been sent: the attempt still
  // counts toward the hourly budget but no longer blocks "Thử lại".
  cooldown: boolean;
}
export class LoginLimiter {
  private readonly attempts = new Map<string, Attempt[]>();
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
      if ((values.at(-1)?.at ?? 0) <= now - HOUR) this.attempts.delete(key);
    const key = this.fingerprint(email);
    const attempts = (this.attempts.get(key) ?? []).filter(
      (attempt) => attempt.at > now - HOUR,
    );
    if (attempts.length >= HOURLY_SENDS)
      return {
        allowed: false,
        retryAt: (attempts[0]?.at ?? now) + HOUR,
        reason: 'hourly',
      };
    const last = attempts.filter((attempt) => attempt.cooldown).at(-1);
    if (last !== undefined && now < last.at + COOLDOWN)
      return {
        allowed: false,
        retryAt: last.at + COOLDOWN,
        reason: 'cooldown',
      };
    this.attempts.set(key, [...attempts, { at: now, cooldown: true }]);
    return { allowed: true, resendAt: now + COOLDOWN };
  }
  /**
   * Marks an attempt whose email was never sent (SMTP failed). Its cooldown is
   * lifted so the person can ask again at once (C15-S03 AC7), but it keeps its
   * hourly slot: a failing SMTP server is contacted at most five times an hour
   * per address, as before (#215). `resendAt` is the value `take` returned.
   */
  markUnsent(email: string, resendAt: number): void {
    const attempt = this.attempts
      .get(this.fingerprint(email))
      ?.findLast((entry) => entry.cooldown && entry.at === resendAt - COOLDOWN);
    if (attempt) attempt.cooldown = false;
  }
}
/**
 * Per client IP budget of login emails that failed or are still being sent
 * (#215). Better Auth's per-IP limiter does not cover /api/auth/login/start,
 * so without this one IP could make the server dial a failing SMTP server for
 * every allowed address. A slot is taken before sending and given back once
 * the email is sent or no email is attempted, so parallel requests cannot
 * slip past the budget. IPs are kept only as keyed hashes, in memory.
 */
export class LoginFailureLimiter {
  private readonly slots = new Map<string, number[]>();
  constructor(
    private readonly key: string,
    private readonly max = IP_FAILED_SENDS_PER_HOUR,
  ) {}
  private fingerprint(ip: string | null): string {
    return createHmac('sha256', this.key)
      .update(`ip:${ip ?? 'unknown'}`)
      .digest('hex');
  }
  take(
    ip: string | null,
    now = Date.now(),
  ): { allowed: true; slot: number } | { allowed: false; retryAt: number } {
    for (const [key, values] of this.slots)
      if ((values.at(-1) ?? 0) <= now - HOUR) this.slots.delete(key);
    const key = this.fingerprint(ip);
    const slots = (this.slots.get(key) ?? []).filter(
      (slot) => slot > now - HOUR,
    );
    if (slots.length >= this.max)
      return { allowed: false, retryAt: (slots[0] ?? now) + HOUR };
    this.slots.set(key, [...slots, now]);
    return { allowed: true, slot: now };
  }
  /** Gives back a slot whose email was sent or never attempted. */
  release(ip: string | null, slot: number): void {
    const key = this.fingerprint(ip);
    const slots = this.slots.get(key);
    if (!slots) return;
    const index = slots.lastIndexOf(slot);
    if (index === -1) return;
    const kept = slots.filter((_, position) => position !== index);
    if (kept.length) this.slots.set(key, kept);
    else this.slots.delete(key);
  }
}
