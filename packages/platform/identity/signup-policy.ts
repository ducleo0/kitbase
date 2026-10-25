import { z } from 'zod';
import { normalizeEmail } from '../auth/policy.js';

export function signupAllowlistEnabled(
  value: string | undefined,
  origin: string,
  nodeEnv?: string,
): boolean {
  if (value !== undefined)
    return z.enum(['true', 'false']).parse(value) === 'true';
  return (
    nodeEnv === 'production' ||
    nodeEnv === 'staging' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)
  );
}

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = normalizeEmail(email).split('@');
  return `${local.slice(0, 1)}***@${domain.slice(0, 1)}***`;
}
