import { assertExternalEffectsAllowed } from '../effects/index.js';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import type { SmtpConfig } from './config.js';
import { classifyMailError, MailDeliveryError } from './errors.js';
import { vi } from '../i18n/vi.js';

export interface MailMessage {
  messageId?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
/** Nodemailer options for one SMTP config; certificates are always verified. */
export function smtpTransportOptions(
  config: SmtpConfig,
): SMTPTransport.Options {
  return {
    host: config.host,
    port: config.port,
    secure: config.security === 'tls',
    // `starttls` refuses to send when the server does not offer STARTTLS.
    // `plain` (dev Mailpit) still upgrades opportunistically, as before.
    requireTLS: config.security === 'starttls',
    ...(config.auth ? { auth: { ...config.auth } } : {}),
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}
export function smtpMailer(config: SmtpConfig): Mailer {
  const transport = nodemailer.createTransport(smtpTransportOptions(config));
  return {
    async send(message) {
      assertExternalEffectsAllowed();
      try {
        await transport.sendMail({ ...message, from: { ...config.from } });
      } catch (error) {
        // Never rethrow nodemailer errors: they can carry the recipient,
        // the message or the server reply text (C15-S03 AC6, rule 6).
        const { reason, responseCode } = classifyMailError(error);
        throw new MailDeliveryError(reason, responseCode);
      }
    },
  };
}
export {
  MailDeliveryError,
  mailFailureCode,
  type MailFailure,
} from './errors.js';
export {
  mailEnvironment,
  mailEnvironmentProblems,
  smtpConfig,
  type SmtpConfig,
} from './config.js';
const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ] ?? character,
  );
export function loginEmail(
  email: string,
  code: string,
  origin: string,
  returnTo?: string,
): MailMessage {
  const url = new URL('/login/verify', origin);
  url.searchParams.set('email', email);
  url.searchParams.set('code', code);
  if (returnTo && returnTo !== '/') url.searchParams.set('returnTo', returnTo);
  const body = vi['auth.email.body'].replace('{code}', code);
  return {
    to: email,
    subject: vi['auth.email.subject'].replace('{code}', code),
    text: `${body}\n${url.toString()}`,
    html: `<html lang="vi"><body><h1>kitbase</h1><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(url.toString())}">${vi['auth.email.button']}</a></p></body></html>`,
  };
}
export function invitationEmail(value: {
  email: string;
  inviter: string;
  workspace: string;
  role: 'owner' | 'staff';
  expiresAt: Date;
  token: string;
  origin: string;
}): MailMessage {
  const values = {
    inviter: value.inviter,
    workspace: value.workspace,
    role: vi[`workspace.role.${value.role}`],
    date: new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(value.expiresAt),
  };
  const text = (key: 'invite.email.subject' | 'invite.email.body') =>
    Object.entries(values).reduce<string>(
      (result, [name, item]) => result.replaceAll(`{${name}}`, item),
      vi[key],
    );
  const url = new URL(`/invite/${value.token}`, value.origin).toString();
  const body = text('invite.email.body');
  return {
    to: value.email,
    subject: text('invite.email.subject'),
    text: `${body}\n${url}`,
    html: `<html lang="vi"><body><h1>kitbase</h1><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(url)}">${vi['invite.email.button']}</a></p></body></html>`,
  };
}
