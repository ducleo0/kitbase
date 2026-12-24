import { describe, expect, it } from 'vitest';
import { MailDeliveryError } from '../mail/errors.js';
import { invitationFailureCode } from './invitation-delivery.js';

// C15-S03 AC5: after the last retry `ops:jobs` shows why the invitation email
// failed, as a fixed code with no recipient (the worker stores `error_code`).
describe('invitationFailureCode', () => {
  it('names the SMTP class of the customer server', () => {
    expect(
      invitationFailureCode(new MailDeliveryError('auth_failed', 535)),
    ).toBe('smtp.auth_failed');
    expect(invitationFailureCode(new MailDeliveryError('unreachable'))).toBe(
      'smtp.unreachable',
    );
    expect(invitationFailureCode(new MailDeliveryError('rejected', 550))).toBe(
      'smtp.rejected',
    );
  });

  it('keeps smtp.unavailable for any other error and never echoes its text', () => {
    expect(
      invitationFailureCode(new Error('SMTP rejected lan@tiemlan.vn')),
    ).toBe('smtp.unavailable');
    expect(invitationFailureCode(undefined)).toBe('smtp.unavailable');
  });
});
