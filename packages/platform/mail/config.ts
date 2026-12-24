import { isIP } from 'node:net';
import { z } from 'zod';
import { EnvironmentError } from '../env.js';

export type SmtpSecurity = 'plain' | 'starttls' | 'tls';

export interface SmtpConfig {
  host: string;
  port: number;
  /**
   * `tls`: TLS from the first byte (usually 465). `starttls`: the server must
   * offer STARTTLS or nothing is sent (usually 587). `plain`: dev only (Mailpit),
   * never accepted in production.
   */
  security: SmtpSecurity;
  auth?: { user: string; pass: string };
  from: { name: string; address: string };
}

// An empty line in an env file (`SMTP_USER=`) means "not set".
const blank = (value: unknown) => (value === '' ? undefined : value);
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blank, schema.optional());

/**
 * SMTP and sender variables shared by the API, the worker and `mail:test`
 * (ADR-022 §4). Spread into each process schema; `mailEnvironmentProblems`
 * then applies the production rules after parsing.
 */
export const mailEnvironment = {
  SMTP_HOST: optional(z.string()),
  SMTP_PORT: optional(z.coerce.number().int().min(1).max(65535)),
  SMTP_SECURITY: optional(z.enum(['starttls', 'tls'])),
  SMTP_USER: optional(z.string()),
  SMTP_PASSWORD: optional(z.string()),
  MAIL_FROM_ADDRESS: optional(z.email()),
  MAIL_FROM_NAME: optional(
    z
      .string()
      .max(100)
      .regex(/^[^\r\n]*$/),
  ),
};

export interface MailEnvironment {
  NODE_ENV?: string | undefined;
  /** Absent only for `mail:test`, which sends no links. */
  APP_ORIGIN?: string | undefined;
  SMTP_HOST?: string | undefined;
  SMTP_PORT?: number | undefined;
  SMTP_SECURITY?: 'starttls' | 'tls' | undefined;
  SMTP_USER?: string | undefined;
  SMTP_PASSWORD?: string | undefined;
  MAIL_FROM_ADDRESS?: string | undefined;
  MAIL_FROM_NAME?: string | undefined;
}

export interface EnvironmentProblem {
  variable: string;
  reason: string;
}

const requiredInProduction = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURITY',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'MAIL_FROM_ADDRESS',
] as const;

/**
 * Links in login and invitation emails must reach the install from outside:
 * `https://<domain>`, never localhost or a bare IP (ADR-022 §5, C15-S03 AC4).
 */
export function isPublicOrigin(origin: string): boolean {
  const url = new URL(origin);
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return (
    url.protocol === 'https:' &&
    host !== 'localhost' &&
    !host.endsWith('.localhost') &&
    isIP(host) === 0
  );
}

/** Names and reason codes only; values are never part of a problem. */
export function mailEnvironmentProblems(
  env: MailEnvironment,
): EnvironmentProblem[] {
  const problems: EnvironmentProblem[] = [];
  if (env.NODE_ENV === 'production') {
    for (const variable of requiredInProduction)
      if (env[variable] === undefined)
        problems.push({ variable, reason: 'missing' });
    if (env.APP_ORIGIN !== undefined && !isPublicOrigin(env.APP_ORIGIN))
      problems.push({
        variable: 'APP_ORIGIN',
        reason: 'not_allowed_in_production',
      });
  } else if (
    (env.SMTP_USER === undefined) !==
    (env.SMTP_PASSWORD === undefined)
  )
    problems.push({
      variable: env.SMTP_USER === undefined ? 'SMTP_USER' : 'SMTP_PASSWORD',
      reason: 'missing',
    });
  return problems;
}

/**
 * Resolved SMTP settings. Dev defaults (Mailpit on 127.0.0.1:1025, no TLS,
 * no login) only apply outside production; production values are checked by
 * `mailEnvironmentProblems` first.
 */
export function smtpConfig(env: MailEnvironment): SmtpConfig {
  const problems = mailEnvironmentProblems(env);
  if (problems.length) throw new EnvironmentError(problems);
  return {
    host: env.SMTP_HOST ?? '127.0.0.1',
    port: env.SMTP_PORT ?? 1025,
    security: env.SMTP_SECURITY ?? 'plain',
    ...(env.SMTP_USER !== undefined && env.SMTP_PASSWORD !== undefined
      ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }
      : {}),
    from: {
      name: env.MAIL_FROM_NAME ?? 'Kitbase',
      address: env.MAIL_FROM_ADDRESS ?? 'no-reply@kitbase.local',
    },
  };
}
