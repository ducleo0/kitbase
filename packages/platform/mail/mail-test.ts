import { MailDeliveryError, type MailFailure } from './errors.js';
import type { Mailer, MailMessage } from './index.js';

export type MailTestResult =
  { result: 'sent' } | { result: MailFailure; responseCode?: number };

/**
 * Technical probe for the installer (ADR-022 §5): plain text, no link, no
 * personal data. It is not product copy, like the CLI output itself.
 */
export function mailTestMessage(to: string, now: Date): MailMessage {
  const text = `Kitbase mail-test OK ${now.toISOString()}`;
  return {
    to,
    subject: 'Kitbase mail-test',
    text,
    html: `<html><body><p>${text}</p></body></html>`,
  };
}

/** One direct send, no queue and no database. */
export async function runMailTest(
  mailer: Mailer,
  to: string,
  now = new Date(),
): Promise<MailTestResult> {
  try {
    await mailer.send(mailTestMessage(to, now));
    return { result: 'sent' };
  } catch (error) {
    if (!(error instanceof MailDeliveryError)) throw error;
    return error.responseCode === undefined
      ? { result: error.reason }
      : { result: error.reason, responseCode: error.responseCode };
  }
}

/** One line for the terminal: the code and the SMTP reply code, nothing else. */
export function formatMailTestResult(outcome: MailTestResult): string {
  return 'responseCode' in outcome
    ? `mail-test: ${outcome.result} (SMTP ${String(outcome.responseCode)})`
    : `mail-test: ${outcome.result}`;
}
