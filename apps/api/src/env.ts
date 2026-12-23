import { z } from 'zod';
import {
  EnvironmentError,
  parseEnvironment,
} from '../../../packages/platform/env.js';

const apiEnvironment = z.object({
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.url().default('http://127.0.0.1:5173'),
  DATABASE_APP_URL: z
    .url()
    .default('postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase'),
  DATABASE_SYS_URL: z
    .url()
    .default('postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase'),
  AUTH_SECRET: z.string().min(32).optional(),
  INVITATION_TOKEN_SECRET: z.string().min(32),
  AUTH_OTP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
  NODE_ENV: z.string().optional(),
  SIGNUP_ALLOWLIST_ENABLED: z.enum(['true', 'false']).optional(),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
});

export type ApiEnvironment = z.output<typeof apiEnvironment>;

/** Throws `EnvironmentError` naming bad variables; values are never echoed. */
export function loadApiEnvironment(
  source: Readonly<Record<string, string | undefined>>,
): ApiEnvironment {
  const env = parseEnvironment(apiEnvironment, source);
  if (
    !env.AUTH_SECRET &&
    (env.NODE_ENV === 'production' ||
      !['localhost', '127.0.0.1'].includes(new URL(env.APP_ORIGIN).hostname))
  )
    throw new EnvironmentError([
      { variable: 'AUTH_SECRET', reason: 'required outside localhost' },
    ]);
  // Rate-limit ceilings are raised only by the e2e server. A real install
  // serves auth on an HTTPS public origin (createAuth enforces it), so
  // requiring a loopback APP_ORIGIN as well as a non-production NODE_ENV means
  // a stray variable on a server fails startup instead of loosening limits.
  const loopbackOnly =
    env.NODE_ENV !== 'production' && isLoopbackOrigin(env.APP_ORIGIN);
  const e2eOnly = (
    ['AUTH_OTP_RATE_LIMIT_MAX', 'AUTH_RATE_LIMIT_MAX'] as const
  ).filter((variable) => env[variable] !== undefined && !loopbackOnly);
  if (e2eOnly.length)
    throw new EnvironmentError(
      e2eOnly.map((variable) => ({
        variable,
        reason:
          'for the e2e server only (loopback APP_ORIGIN, NODE_ENV not production); unset it',
      })),
    );
  return env;
}

function isLoopbackOrigin(origin: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
}
