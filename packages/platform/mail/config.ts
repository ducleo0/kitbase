import type { MailConfig } from '../config.js';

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

/**
 * Resolved SMTP settings from a configuration already validated by the shared
 * schema (`packages/platform/config.ts`, ADR-022 §4): production values are
 * all present there, so the Mailpit fallbacks (no TLS, no login) only ever
 * apply in dev.
 */
export function smtpConfig(env: MailConfig): SmtpConfig {
  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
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
