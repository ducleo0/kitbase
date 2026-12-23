import { z } from 'zod';
import {
  environmentMode,
  parseEnvironment,
  problemCode,
  type EnvironmentMode,
  type EnvironmentProblem,
} from './env.js';

/**
 * One configuration schema for every Kitbase process (ADR-022 §4).
 *
 * - dev (NODE_ENV is not `production`): local defaults (127.0.0.1 database,
 *   Mailpit, Vite origin) so `pnpm dev:*` runs with almost nothing set.
 * - production: every value the install derives from `kitbase.env` is
 *   required; nothing falls back to a local database or to Mailpit.
 *
 * `installerConfig` validates `kitbase.env` itself (`check-config`); compose
 * turns those values into the process variables validated here.
 */
type Source = Readonly<Record<string, string | undefined>>;

const LOCAL_APP_DATABASE =
  'postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase';
const LOCAL_SYS_DATABASE =
  'postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase';

const port = z.coerce.number().int().min(1).max(65535);
const secret = z.string().min(32);
const hostName = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/);

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function isLocalOrIpHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    IPV4.test(host) ||
    host.startsWith('[')
  );
}

/** Public HTTPS origin on a domain name: what a phone opens (ADR-022 §3, §5). */
export function isPublicHttpsOrigin(origin: string): boolean {
  const url = new URL(origin);
  return url.protocol === 'https:' && !isLocalOrIpHost(url.hostname);
}

export function isLoopbackOrigin(origin: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
}

/** Domain name only: no scheme, port, path, IP address or localhost. */
const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function runtimeFields(mode: EnvironmentMode) {
  const production = mode === 'production';
  return {
    NODE_ENV: z.string().optional(),
    APP_ORIGIN: production
      ? z.url().refine(isPublicHttpsOrigin, {
          params: problemCode('not_allowed_in_production'),
        })
      : z.url().default('http://127.0.0.1:5173'),
    DATABASE_APP_URL: production
      ? z.url()
      : z.url().default(LOCAL_APP_DATABASE),
    DATABASE_SYS_URL: production
      ? z.url()
      : z.url().default(LOCAL_SYS_DATABASE),
    INVITATION_TOKEN_SECRET: secret,
    SMTP_HOST: production ? hostName : hostName.default('127.0.0.1'),
    SMTP_PORT: production ? port : port.default(1025),
  };
}

function apiSchema(mode: EnvironmentMode) {
  return z.object({
    ...runtimeFields(mode),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: port.default(3000),
    AUTH_SECRET: mode === 'production' ? secret : secret.optional(),
    AUTH_OTP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
    SIGNUP_ALLOWLIST_ENABLED: z.enum(['true', 'false']).optional(),
  });
}

function workerSchema(mode: EnvironmentMode) {
  return z.object({
    ...runtimeFields(mode),
    WORKERS_HEALTH_PORT: port.default(3001),
  });
}

const migrationSchema = z.object({
  NODE_ENV: z.string().optional(),
  MIGRATION_DATABASE_URL: z.url(),
  DATABASE_APP_URL: z.url(),
  DATABASE_SYS_URL: z.url(),
  BUILD_SHA: z.string().min(1),
  DEPLOY_ACTOR: z.string().min(1),
});

export type ApiConfig = z.output<ReturnType<typeof apiSchema>>;
export type WorkerConfig = z.output<ReturnType<typeof workerSchema>>;
export type MigrationConfig = z.output<typeof migrationSchema>;

function present(source: Source, variable: string): string | undefined {
  const value = source[variable];
  return value === undefined || value === '' ? undefined : value;
}

/** Login tokens and invitation links must not share one key (ADR-022 §4). */
function distinctSecrets(source: Source): EnvironmentProblem[] {
  const auth = present(source, 'AUTH_SECRET');
  return auth !== undefined &&
    auth === present(source, 'INVITATION_TOKEN_SECRET')
    ? [{ variable: 'INVITATION_TOKEN_SECRET', reason: 'must_differ' }]
    : [];
}

function apiChecks(mode: EnvironmentMode) {
  return (source: Source): EnvironmentProblem[] => {
    if (mode === 'production') return distinctSecrets(source);
    const origin = present(source, 'APP_ORIGIN') ?? 'http://127.0.0.1:5173';
    const parsed = z.url().safeParse(origin);
    // An invalid origin is already reported by the field schema.
    if (!parsed.success) return [];
    const problems: EnvironmentProblem[] = [];
    // A dev server reachable from other devices keeps sessions across
    // restarts and signs them with a configured secret.
    if (
      present(source, 'AUTH_SECRET') === undefined &&
      !['localhost', '127.0.0.1'].includes(new URL(origin).hostname)
    )
      problems.push({ variable: 'AUTH_SECRET', reason: 'missing' });
    return problems;
  };
}

/**
 * Rate-limit ceilings are raised only by the e2e server. A real install serves
 * auth on an HTTPS public origin, so requiring a loopback APP_ORIGIN as well as
 * a non-production NODE_ENV means a stray variable on a server fails startup
 * instead of loosening limits.
 */
function e2eOnly(mode: EnvironmentMode, source: Source): EnvironmentProblem[] {
  const origin = present(source, 'APP_ORIGIN') ?? 'http://127.0.0.1:5173';
  const loopback =
    mode !== 'production' &&
    z.url().safeParse(origin).success &&
    isLoopbackOrigin(origin);
  if (loopback) return [];
  return (['AUTH_OTP_RATE_LIMIT_MAX', 'AUTH_RATE_LIMIT_MAX'] as const)
    .filter((variable) => present(source, variable) !== undefined)
    .map((variable) => ({ variable, reason: 'e2e_only' as const }));
}

/** Throws `EnvironmentError` naming bad variables; values are never echoed. */
export function loadApiConfig(source: Source): ApiConfig {
  const mode = environmentMode(source);
  return parseEnvironment(apiSchema(mode), source, {
    mode,
    checks: (raw) => [...apiChecks(mode)(raw), ...e2eOnly(mode, raw)],
  });
}

/** Throws `EnvironmentError` naming bad variables; values are never echoed. */
export function loadWorkerConfig(source: Source): WorkerConfig {
  const mode = environmentMode(source);
  return parseEnvironment(workerSchema(mode), source, { mode });
}

/** Throws `EnvironmentError` naming bad variables; values are never echoed. */
export function loadMigrationConfig(source: Source): MigrationConfig {
  return parseEnvironment(migrationSchema, source);
}

const hexSecret = secret.regex(/^[0-9a-f]+$/i);

/**
 * `kitbase.env` as the installer fills it (ADR-022 §4 table). Secrets come from
 * `./kitbase init` (`openssl rand -hex 32`); database passwords stay hex so
 * they can be placed in a connection URL without encoding.
 */
export const installerConfig = z.object({
  KITBASE_DOMAIN: z.string().regex(DOMAIN),
  SMTP_HOST: hostName,
  SMTP_PORT: port,
  POSTGRES_PASSWORD: secret,
  KITBASE_APP_DB_PASSWORD: hexSecret,
  KITBASE_SYS_DB_PASSWORD: hexSecret,
  AUTH_SECRET: secret,
  INVITATION_TOKEN_SECRET: secret,
});

export type InstallerConfig = z.output<typeof installerConfig>;

/** Throws one production-mode `EnvironmentError` listing every problem. */
export function checkInstallerConfig(source: Source): InstallerConfig {
  return parseEnvironment(installerConfig, source, {
    mode: 'production',
    checks: distinctSecrets,
  });
}
