/**
 * SMTP failure classes shown to the installer (ADR-022 §5). Nodemailer errors
 * often carry the recipient, the message or the server greeting in `message`,
 * so callers only ever see this class: a fixed reason plus the SMTP reply code.
 */
export type MailFailure = 'auth_failed' | 'unreachable' | 'rejected';

export class MailDeliveryError extends Error {
  constructor(
    readonly reason: MailFailure,
    readonly responseCode?: number,
  ) {
    super(`mail.${reason}`);
    this.name = 'MailDeliveryError';
  }
}

const authCodes = new Set(['EAUTH', 'ENOAUTH', 'EOAUTH2']);
// A transport failure wins over the reply code: a server without STARTTLS
// answers `502` to the upgrade, which is "cannot reach securely", not a refusal.
const transportCodes = new Set([
  'EDNS',
  'ECONNECTION',
  'ETIMEDOUT',
  'ESOCKET',
  'ETLS',
  'EPROXY',
]);
const rejectedCodes = new Set(['EENVELOPE', 'EMESSAGE', 'EMAXRECIPIENTS']);

function field(error: unknown, name: string): unknown {
  return error && typeof error === 'object' && name in error
    ? (error as Record<string, unknown>)[name]
    : undefined;
}

/**
 * Pure mapping from a nodemailer error to the installer-facing class.
 * Anything not recognised as a login or a refusal counts as `unreachable`
 * (DNS, refused or dropped connection, timeout, TLS or certificate errors).
 */
export function classifyMailError(error: unknown): {
  reason: MailFailure;
  responseCode?: number;
} {
  const code = field(error, 'code');
  const reply = field(error, 'responseCode');
  const responseCode =
    typeof reply === 'number' && Number.isInteger(reply) ? reply : undefined;
  const withReply = responseCode === undefined ? {} : { responseCode };
  if (
    (typeof code === 'string' && authCodes.has(code)) ||
    responseCode === 530 ||
    responseCode === 534 ||
    responseCode === 535
  )
    return { reason: 'auth_failed', ...withReply };
  if (typeof code === 'string' && transportCodes.has(code))
    return { reason: 'unreachable', ...withReply };
  if (
    (typeof code === 'string' && rejectedCodes.has(code)) ||
    (responseCode !== undefined && responseCode >= 500 && responseCode < 600)
  )
    return { reason: 'rejected', ...withReply };
  return { reason: 'unreachable', ...withReply };
}

/** Short code for logs and job failures; never contains server text. */
export function mailFailureCode(error: unknown): string | undefined {
  for (
    let current: unknown = error, depth = 0;
    current && depth < 5;
    current = field(current, 'cause'), depth += 1
  )
    if (current instanceof MailDeliveryError)
      return current.responseCode === undefined
        ? current.reason
        : `${current.reason}:${String(current.responseCode)}`;
  return undefined;
}
