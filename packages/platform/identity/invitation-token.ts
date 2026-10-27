import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const payload = z.object({
  invitationId: z.uuid(),
  sendSeq: z.number().int().positive().max(2_147_483_647),
});
const signature = (secret: string, id: string, seq: number) =>
  createHmac('sha256', secret)
    .update(`invite:v1:${id}:${String(seq)}`)
    .digest();
export function invitationToken(
  secret: string,
  invitationId: string,
  sendSeq: number,
): string {
  payload.parse({ invitationId, sendSeq });
  return `${Buffer.from(invitationId).toString('base64url')}.${String(sendSeq)}.${signature(secret, invitationId, sendSeq).toString('base64url')}`;
}
export function parseInvitationToken(
  secret: string,
  token: string,
): { invitationId: string; sendSeq: number } | null {
  if (token.length > 160) return null;
  const match = /^([A-Za-z0-9_-]+)\.([1-9]\d{0,9})\.([A-Za-z0-9_-]{43})$/.exec(
    token,
  );
  if (!match) return null;
  const invitationId = Buffer.from(match[1] ?? '', 'base64url').toString(
    'utf8',
  );
  const sendSeq = Number(match[2]);
  if (
    !payload.safeParse({ invitationId, sendSeq }).success ||
    Buffer.from(invitationId).toString('base64url') !== match[1]
  )
    return null;
  const expected = signature(secret, invitationId, sendSeq);
  const actual = Buffer.from(match[3] ?? '', 'base64url');
  if (
    actual.toString('base64url') !== match[3] ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return null;
  return { invitationId, sendSeq };
}
export type InvitationStatus = 'pending' | 'accepted' | 'revoked';
export function invitationState(
  row: { status: InvitationStatus; sendSeq: number; expiresAt: Date } | null,
  sendSeq: number,
  now = new Date(),
) {
  if (!row || sendSeq > row.sendSeq) return 'invalid';
  if (sendSeq < row.sendSeq) return 'superseded';
  if (row.status === 'revoked') return 'revoked';
  if (row.status === 'accepted') return 'used';
  return row.expiresAt <= now ? 'expired' : 'valid';
}
