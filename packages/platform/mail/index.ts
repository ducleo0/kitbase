import { assertExternalEffectsAllowed } from '../effects/index.js';
import nodemailer from 'nodemailer';
import { vi } from '../i18n/vi.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
export function smtpMailer(options: { host: string; port: number }): Mailer {
  const transport = nodemailer.createTransport({
    ...options,
    secure: false,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });
  return {
    async send(message) {
      assertExternalEffectsAllowed();
      await transport.sendMail({
        from: 'Kitbase <no-reply@kitbase.local>',
        ...message,
      });
    },
  };
}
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
): MailMessage {
  const url = new URL('/login/verify', origin);
  url.searchParams.set('email', email);
  url.searchParams.set('code', code);
  const body = vi['auth.email.body'].replace('{code}', code);
  return {
    to: email,
    subject: vi['auth.email.subject'].replace('{code}', code),
    text: `${body}\n${url.toString()}`,
    html: `<html lang="vi"><body><h1>kitbase</h1><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(url.toString())}">${vi['auth.email.button']}</a></p></body></html>`,
  };
}
