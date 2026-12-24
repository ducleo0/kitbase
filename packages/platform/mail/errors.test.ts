import { describe, expect, it } from 'vitest';
import {
  classifyMailError,
  MailDeliveryError,
  mailFailureCode,
} from './errors.js';

const nodemailerError = (code: string, responseCode?: number) =>
  Object.assign(new Error(`failed for lan@tiemlan.vn: server said no`), {
    code,
    ...(responseCode === undefined ? {} : { responseCode }),
  });

describe('classifyMailError (ADR-022 §5 table)', () => {
  it.each([
    ['EAUTH', 535, 'auth_failed'],
    ['ENOAUTH', undefined, 'auth_failed'],
    ['EDNS', undefined, 'unreachable'],
    ['ECONNECTION', undefined, 'unreachable'],
    ['ETIMEDOUT', undefined, 'unreachable'],
    ['ESOCKET', undefined, 'unreachable'],
    // STARTTLS required but answered 502: cannot reach securely, not a refusal.
    ['ETLS', 502, 'unreachable'],
    ['EENVELOPE', 550, 'rejected'],
    ['EENVELOPE', 450, 'rejected'],
    ['EMESSAGE', 552, 'rejected'],
    ['EPROTOCOL', 554, 'rejected'],
    ['EPROTOCOL', 421, 'unreachable'],
  ] as const)('%s %s → %s', (code, responseCode, reason) => {
    expect(classifyMailError(nodemailerError(code, responseCode))).toEqual({
      reason,
      ...(responseCode === undefined ? {} : { responseCode }),
    });
  });

  it('treats unknown errors as unreachable and ignores non-numeric reply codes', () => {
    expect(classifyMailError(new Error('x'))).toEqual({
      reason: 'unreachable',
    });
    expect(classifyMailError('x')).toEqual({ reason: 'unreachable' });
    expect(classifyMailError({ responseCode: '535' })).toEqual({
      reason: 'unreachable',
    });
  });
});

describe('MailDeliveryError and mailFailureCode', () => {
  it('carries only the class and the reply code', () => {
    const error = new MailDeliveryError('rejected', 550);
    expect(error.message).toBe('mail.rejected');
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      reason: 'rejected',
      responseCode: 550,
      name: 'MailDeliveryError',
    });
  });

  it('finds the class through wrapping errors, otherwise nothing', () => {
    expect(mailFailureCode(new MailDeliveryError('unreachable'))).toBe(
      'unreachable',
    );
    expect(
      mailFailureCode(
        new Error('wrapped', {
          cause: new MailDeliveryError('auth_failed', 535),
        }),
      ),
    ).toBe('auth_failed:535');
    expect(mailFailureCode(nodemailerError('EAUTH', 535))).toBeUndefined();
    expect(mailFailureCode(undefined)).toBeUndefined();
  });
});
