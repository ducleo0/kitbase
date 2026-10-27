import { z } from 'zod';
export { emailSchema } from './email.js';
export const invitationPageSchema = z
  .object({
    status: z.enum([
      'invalid',
      'valid',
      'expired',
      'revoked',
      'used',
      'superseded',
    ]),
    invitationId: z.uuid().optional(),
    workspaceId: z.uuid().optional(),
    sendSeq: z.number().int().positive().optional(),
    email: z.email().optional(),
    workspace: z.string().optional(),
    inviter: z.email().optional(),
    role: z.enum(['owner', 'staff']).optional(),
    expiresAt: z.iso.datetime().optional(),
    sessionEmailMatches: z.boolean().nullable().optional(),
    sessionEmail: z.email().optional(),
  })
  .strict();
export type InvitationPage = z.infer<typeof invitationPageSchema>;
export const invitationAcceptedSchema = z
  .object({ workspaceId: z.uuid(), workspace: z.string() })
  .strict();
export const invitationAppliedSchema = z.object({
  status: z.literal('applied'),
  emailFailed: z.boolean().optional(),
  outputs: z.array(z.unknown()),
});
export const inviteMemberResultSchema = z
  .object({
    invitationId: z.uuid(),
    expiresAt: z.iso.datetime(),
    reused: z.boolean(),
    roleChanged: z.boolean(),
  })
  .strict();
export const resendInvitationResultSchema = z
  .object({ expiresAt: z.iso.datetime() })
  .strict();
export const memberListSchema = z.object({
  active: z.array(
    z.object({
      memberId: z.uuid(),
      email: z.email(),
      role: z.enum(['owner', 'staff']),
      isMe: z.boolean(),
      joinedAt: z.iso.datetime(),
    }),
  ),
  pending: z.array(
    z.object({
      invitationId: z.uuid(),
      email: z.email(),
      role: z.enum(['owner', 'staff']),
      expiresAt: z.iso.datetime(),
    }),
  ),
  activeOwnerCount: z.number().int().nonnegative(),
});
export type MemberList = z.infer<typeof memberListSchema>;
