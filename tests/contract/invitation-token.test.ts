import { describe, expect, it } from 'vitest';
import {
  invitationToken,
  parseInvitationToken,
  invitationState,
} from '../../packages/platform/identity/invitation-token.js';
const secret = 'test-invitation-secret-with-at-least-32-characters';
const id = '0199aa00-1234-7123-8123-123456789abc';
describe('ADR-014 invitation tokens', () => {
  it('signs canonical IDs and rejects forgery, modified sequence and malformed input', () => {
    const token = invitationToken(secret, id, 2);
    expect(parseInvitationToken(secret, token)).toEqual({
      invitationId: id,
      sendSeq: 2,
    });
    for (const bad of [
      '',
      token + 'x',
      token.replace('.2.', '.3.'),
      'garbage.1.invalid',
      invitationToken('different-key-at-least-32-characters', id, 2),
    ])
      expect(parseInvitationToken(secret, bad)).toBeNull();
  });
  it('distinguishes all six states without trusting future sequence numbers', () => {
    const now = new Date('2026-10-27T00:00:00Z');
    const row = {
      status: 'pending' as const,
      sendSeq: 2,
      expiresAt: new Date('2026-10-28T00:00:00Z'),
    };
    expect(invitationState(null, 2, now)).toBe('invalid');
    expect(invitationState(row, 3, now)).toBe('invalid');
    expect(invitationState(row, 1, now)).toBe('superseded');
    expect(invitationState({ ...row, status: 'revoked' }, 2, now)).toBe(
      'revoked',
    );
    expect(invitationState({ ...row, status: 'accepted' }, 2, now)).toBe(
      'used',
    );
    expect(invitationState({ ...row, expiresAt: now }, 2, now)).toBe('expired');
    expect(invitationState(row, 2, now)).toBe('valid');
  });
});
