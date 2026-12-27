import { z } from 'zod';
import { emailSchema } from './identity/email.js';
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

/**
 * Public HTTPS origin on a domain name: what a phone opens and what links in
 * login and invitation emails point to (ADR-022 §3, §5; C15-S03 AC4). Never
 * localhost or a bare IP address.
 */
export function isPublicHttpsOrigin(origin: string): boolean {
  const url = new URL(origin);
  // WHATWG URL parsing already turns every IPv4 spelling (`10.1`, `0x7f.1`)
  // into dotted decimal and keeps IPv6 in brackets.
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === 'https:' &&
    host !== 'localhost' &&
    !host.endsWith('.localhost') &&
    !IPV4.test(host) &&
    !host.startsWith('[')
  );
}

export function isLoopbackOrigin(origin: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
}

// An empty line in an env file (`SMTP_USER=`) means "not set".
const blank = (value: unknown) => (value === '' ? undefined : value);
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blank, schema.optional());

const smtpSecurity = z.enum(['starttls', 'tls']);
const smtpCredential = z.string().min(1);
const mailFromName = z
  .string()
  .max(100)
  .regex(/^[^\r\n]*$/);

/**
 * SMTP server and sender (ADR-022 §4, §5). Production requires the customer's
 * server, login, TLS mode and sender address; dev falls back to Mailpit with
 * no TLS and no login (`smtpConfig` in `mail/config.ts` resolves the
 * defaults). There is no unencrypted mode to choose: `plain` is only the dev
 * fallback.
 */
function mailFields(mode: EnvironmentMode) {
  const production = mode === 'production';
  return {
    SMTP_HOST: production ? hostName : hostName.default('127.0.0.1'),
    SMTP_PORT: production ? port : port.default(1025),
    SMTP_SECURITY: production ? smtpSecurity : optional(smtpSecurity),
    SMTP_USER: production ? smtpCredential : optional(smtpCredential),
    SMTP_PASSWORD: production ? smtpCredential : optional(smtpCredential),
    MAIL_FROM_ADDRESS: production ? z.email() : optional(z.email()),
    MAIL_FROM_NAME: optional(mailFromName),
  };
}

/** Domain name only: no scheme, port, path, IP address or localhost. */
const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

/**
 * Browsers send `Origin` with a lower-case host and no trailing slash. Compose
 * builds APP_ORIGIN from KITBASE_DOMAIN as typed (`App.Tiemlan.VN`), so the
 * API compares against the normalised origin or it would refuse every login.
 */
const toOrigin = (value: string) => new URL(value).origin;

function runtimeFields(mode: EnvironmentMode) {
  const production = mode === 'production';
  return {
    NODE_ENV: z.string().optional(),
    APP_ORIGIN: production
      ? z
          .url()
          .refine(isPublicHttpsOrigin, {
            params: problemCode('not_allowed_in_production'),
          })
          .transform(toOrigin)
      : z.url().default('http://127.0.0.1:5173').transform(toOrigin),
    DATABASE_APP_URL: production
      ? z.url()
      : z.url().default(LOCAL_APP_DATABASE),
    DATABASE_SYS_URL: production
      ? z.url()
      : z.url().default(LOCAL_SYS_DATABASE),
    INVITATION_TOKEN_SECRET: secret,
    ...mailFields(mode),
  };
}

function mailTestSchema(mode: EnvironmentMode) {
  return z.object({ NODE_ENV: z.string().optional(), ...mailFields(mode) });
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

/**
 * Install admin (ADR-022 §6): the one email that may sign up without an
 * invitation. `migrate` adds it to the signup allowlist. Required in
 * production, so an install never starts without someone who can get in
 * (C15-S04 AC5); optional in dev, where signup stays open (AC6).
 */
const adminEmail = emailSchema;

function migrationSchema(mode: EnvironmentMode) {
  return z.object({
    NODE_ENV: z.string().optional(),
    MIGRATION_DATABASE_URL: z.url(),
    DATABASE_APP_URL: z.url(),
    DATABASE_SYS_URL: z.url(),
    // ADR-023 §6: migrate creates kitbase_backup with this password once.
    DATABASE_BACKUP_URL: optional(z.url()),
    KITBASE_VERSION: optional(z.string().min(1)),
    BUILD_SHA: z.string().min(1),
    DEPLOY_ACTOR: z.string().min(1),
    KITBASE_ADMIN_EMAIL:
      mode === 'production' ? adminEmail : optional(adminEmail),
  });
}

export type ApiConfig = z.output<ReturnType<typeof apiSchema>>;
export type WorkerConfig = z.output<ReturnType<typeof workerSchema>>;
export type MigrationConfig = z.output<ReturnType<typeof migrationSchema>>;
/** What `smtpConfig` needs; API and worker configs are supersets. */
export type MailConfig = z.output<ReturnType<typeof mailTestSchema>>;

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

/**
 * Dev may log in to a test SMTP server, but only with both halves set. In
 * production each one is already required by the schema.
 */
function mailChecks(mode: EnvironmentMode) {
  return (source: Source): EnvironmentProblem[] => {
    if (mode === 'production') return [];
    const user = present(source, 'SMTP_USER') !== undefined;
    const password = present(source, 'SMTP_PASSWORD') !== undefined;
    return user === password
      ? []
      : [{ variable: user ? 'SMTP_PASSWORD' : 'SMTP_USER', reason: 'missing' }];
  };
}

/**
 * Signup is always closed on an install (ADR-022 §6): only the install admin,
 * existing accounts and pending invitations get in. Turning the allowlist off
 * is a dev-only switch, so a production API refuses to start with it.
 */
function closedSignup(source: Source): EnvironmentProblem[] {
  return present(source, 'SIGNUP_ALLOWLIST_ENABLED') === 'false'
    ? [
        {
          variable: 'SIGNUP_ALLOWLIST_ENABLED',
          reason: 'not_allowed_in_production',
        },
      ]
    : [];
}

function apiChecks(mode: EnvironmentMode) {
  return (source: Source): EnvironmentProblem[] => {
    if (mode === 'production')
      return [...distinctSecrets(source), ...closedSignup(source)];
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
    checks: (raw) => [
      ...mailChecks(mode)(raw),
      ...apiChecks(mode)(raw),
      ...e2eOnly(mode, raw),
    ],
  });
}

/** Throws `EnvironmentError` naming bad variables; values are never echoed. */
export function loadWorkerConfig(source: Source): WorkerConfig {
  const mode = environmentMode(source);
  return parseEnvironment(workerSchema(mode), source, {
    mode,
    checks: mailChecks(mode),
  });
}

/**
 * `mail-test` (`./kitbase mail-test`): SMTP variables only; it sends no links,
 * so APP_ORIGIN and the database are not needed. Same rules as the API.
 */
export function loadMailTestConfig(source: Source): MailConfig {
  const mode = environmentMode(source);
  return parseEnvironment(mailTestSchema(mode), source, {
    mode,
    checks: mailChecks(mode),
  });
}

/** Throws `EnvironmentError` naming bad variables; values are never echoed. */
export function loadMigrationConfig(source: Source): MigrationConfig {
  const mode = environmentMode(source);
  return parseEnvironment(migrationSchema(mode), source, { mode });
}

const hexSecret = secret.regex(/^[0-9a-f]+$/i);

/** `3` or `3,14`: hours 0-23 in Vietnam time, comma-separated, no repeats. */
const backupHours = z
  .string()
  .regex(/^(?:0?[0-9]|1[0-9]|2[0-3])(?:,(?:0?[0-9]|1[0-9]|2[0-3]))*$/)
  .transform((value) => value.split(',').map(Number))
  .refine((hours) => new Set(hours).size === hours.length, {
    params: problemCode('invalid_value'),
  });

/**
 * `kitbase.env` as the installer fills it (ADR-022 §4 table). Secrets come from
 * `./kitbase init` (`openssl rand -hex 32`); database passwords stay hex so
 * they can be placed in a connection URL without encoding.
 */
export const installerConfig = z.object({
  // DNS names are case-insensitive; Caddy and the browser use lower case.
  KITBASE_DOMAIN: z
    .string()
    .regex(DOMAIN)
    .transform((domain) => domain.toLowerCase()),
  KITBASE_ADMIN_EMAIL: adminEmail,
  SMTP_HOST: hostName,
  SMTP_PORT: port,
  SMTP_SECURITY: smtpSecurity,
  SMTP_USER: smtpCredential,
  SMTP_PASSWORD: smtpCredential,
  MAIL_FROM_ADDRESS: z.email(),
  MAIL_FROM_NAME: optional(mailFromName),
  // ADR-023 §1, §6: backups folder on the host, absolute (default ./backups
  // next to the kitbase script). Plain characters only: the script and
  // compose both read it.
  KITBASE_BACKUP_DIR: optional(z.string().regex(/^\/[A-Za-z0-9._/-]*$/)),
  // ADR-023 §6 (C14-S03): scheduled backup hours in Vietnam time (default 3)
  // and scheduled backups kept (default 14). kitbase-backup.sh applies the
  // same rules when the service starts.
  KITBASE_BACKUP_HOURS: optional(backupHours),
  KITBASE_BACKUP_KEEP: optional(
    z
      .string()
      .regex(/^[1-9][0-9]{0,2}$/)
      .transform(Number),
  ),
  // ADR-023 §8: set to yes after copying backups off the server; only `yes`
  // or `no` (empty is treated as not declared).
  KITBASE_OFFSITE_CONFIGURED: optional(z.enum(['yes', 'no'])),
  POSTGRES_PASSWORD: secret,
  KITBASE_APP_DB_PASSWORD: hexSecret,
  KITBASE_SYS_DB_PASSWORD: hexSecret,
  KITBASE_BACKUP_DB_PASSWORD: hexSecret,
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
