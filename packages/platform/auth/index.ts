import { betterAuth, APIError } from 'better-auth';
import { emailOTP } from 'better-auth/plugins';
import type { Kysely } from 'kysely';
import pino from 'pino';
import { v7 as uuidv7 } from 'uuid';
import type { Mailer } from '../mail/index.js';
import { loginEmail } from '../mail/index.js';
import { normalizeEmail } from './policy.js';
import { AsyncLocalStorage } from 'node:async_hooks';
const loginReturnPath = new AsyncLocalStorage<string>();
export const withLoginReturnPath = <T>(
  path: string,
  operation: () => Promise<T>,
) => loginReturnPath.run(path, operation);
export {
  emailSchema,
  LoginLimiter,
  normalizeEmail,
  safeReturnPath,
} from './policy.js';

export const authLogger = pino({
  redact: [
    'email',
    '*.email',
    'cookie',
    'headers.cookie',
    'headers.authorization',
    'otp',
    'code',
    'token',
  ],
});
export interface AuthOptions {
  database: Kysely<unknown>;
  origin: string;
  secret: string;
  mailer: Mailer;
  canSignUp?: (email: string) => Promise<boolean>;
  // Per-IP OTP requests per minute. Only the e2e server raises it: every test
  // client shares 127.0.0.1, so the production budget would throttle the suite.
  otpRateLimitMax?: number | undefined;
  // Per-IP, per-path requests per 10 s for every other auth endpoint
  // (get-session, sign-out...). Same e2e-only override; the limiter stays on.
  rateLimitMax?: number | undefined;
}
/**
 * Per-IP limits handed to Better Auth. Without overrides these are the
 * production values; the e2e server may only raise `max`, never disable.
 */
export function authRateLimits(
  overrides: Pick<AuthOptions, 'rateLimitMax' | 'otpRateLimitMax'> = {},
) {
  return {
    global: { window: 10, max: overrides.rateLimitMax ?? 100 },
    otp: { window: 60, max: overrides.otpRateLimitMax ?? 30 },
  };
}
export function createAuth(options: AuthOptions) {
  const url = new URL(options.origin);
  const limits = authRateLimits(options);
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    url.protocol !== 'https:'
  )
    throw new Error('Auth requires HTTPS outside localhost');
  return betterAuth({
    appName: 'Kitbase',
    baseURL: options.origin,
    basePath: '/api/auth',
    secret: options.secret,
    database: {
      db: options.database,
      type: 'postgres',
      schemaName: 'auth',
      transaction: true,
    },
    emailAndPassword: { enabled: false },
    trustedOrigins: [options.origin],
    rateLimit: { enabled: true, ...limits.global },
    advanced: {
      database: { generateId: () => uuidv7() },
      useSecureCookies: new URL(options.origin).protocol === 'https:',
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
    },
    session: {
      expiresIn: 30 * 24 * 3600,
      updateAge: 24 * 3600,
      cookieCache: { enabled: false },
    },
    databaseHooks: {
      user: {
        create: {
          async before(user) {
            const email = normalizeEmail(user.email);
            if (options.canSignUp && !(await options.canSignUp(email)))
              throw new APIError('FORBIDDEN', {
                code: 'SIGNUP_NOT_ALLOWED',
                message: 'Signup not allowed',
              });
            return {
              data: {
                ...user,
                email,
                name: email.split('@')[0] ?? '',
              },
            };
          },
        },
      },
    },
    // Never pass library errors/arguments to logs: they can contain personal data.
    logger: {
      level: 'error',
      log(level) {
        authLogger.error({ result: 'auth_error', severity: level });
      },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        rateLimit: limits.otp,
        expiresIn: 15 * 60,
        allowedAttempts: 5,
        storeOTP: 'hashed',
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'sign-in')
            throw new APIError('BAD_REQUEST', {
              message: 'Unsupported OTP type',
            });
          await options.mailer.send(
            loginEmail(email, otp, options.origin, loginReturnPath.getStore()),
          );
        },
      }),
    ],
  });
}
export type Auth = ReturnType<typeof createAuth>;
