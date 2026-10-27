import { sql } from 'kysely';
import { z } from 'zod';
import { emailSchema } from '../email.js';
import { defineCommand, type CommandContext } from '../../command/index.js';

const role = z.enum(['owner', 'staff']);
const invitationId = z.object({ invitationId: z.uuid() }).strict();
const audit = {
  input: ['invitationId', 'email', 'role'],
  piiInput: ['email'] as const,
};
const base = {
  permission: 'identity.manage_members',
  sources: ['admin'] as ['admin'],
  visibility: 'public' as const,
  agent: 'forbidden' as const,
  audit,
};
const external = [
  { connector: 'email', action: 'send_invitation', costly: false },
];
const expiry = (now: Date) => new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
type Pending = {
  id: string;
  email: string;
  role: 'owner' | 'staff';
  send_seq: number;
  expires_at: Date;
};
async function pending(
  ctx: CommandContext<unknown>,
  id: string,
): Promise<Pending> {
  await ctx.lock({ type: 'invitation', id });
  const result =
    await sql<Pending>`select id,email,role,send_seq,expires_at from identity.invitation
    where workspace_id=${ctx.workspaceId} and id=${id} and status='pending' for update`.execute(
      ctx.db,
    );
  const row = result.rows[0];
  if (!row) ctx.reject('workspace.not_found');
  ctx.recordAuditInput({ email: row.email, role: row.role });
  return row;
}
export const inviteMember = defineCommand({
  ...base,
  name: 'identity.invite_member',
  input: z.object({ email: emailSchema, role }).strict(),
  output: z
    .object({
      invitationId: z.uuid(),
      expiresAt: z.iso.datetime(),
      reused: z.boolean(),
      roleChanged: z.boolean(),
    })
    .strict(),
  risk: 'external',
  external,
  emits: ['identity.member_invited'],
  inverse: { kind: 'none', reason: 'identity.inverse.invitation_sent' },
  async handler(ctx: CommandContext<unknown>, value) {
    // Membership changes use this same row lock, keeping duplicate checks and
    // pending invitation upserts consistent with future invitation acceptance.
    await ctx.lock({ type: 'workspace', id: ctx.workspaceId });
    const member =
      await sql`select id from identity.member where workspace_id=${ctx.workspaceId}
      and email=${value.email} and status='active'`.execute(ctx.db);
    if (member.rows.length) ctx.reject('invite.form.error_member');
    const previous = await sql<{
      role: string;
    }>`select role from identity.invitation
      where workspace_id=${ctx.workspaceId} and email=${value.email} and status='pending'`.execute(
      ctx.db,
    );
    const expiresAt = expiry(ctx.now());
    const result =
      await sql<Pending>`insert into identity.invitation(workspace_id,id,email,role,send_seq,expires_at,invited_by,created_at,updated_at)
      values (${ctx.workspaceId},${ctx.newId()},${value.email},${value.role},1,${expiresAt},${ctx.actor.kind === 'user' ? ctx.actor.accountId : ctx.reject('workspace.forbidden')},${ctx.now()},${ctx.now()})
      on conflict (workspace_id,email) where status='pending' do update
      set role=excluded.role,send_seq=identity.invitation.send_seq+1,expires_at=excluded.expires_at,
        invited_by=excluded.invited_by,updated_at=excluded.updated_at
      returning id,email,role,send_seq,expires_at`.execute(ctx.db);
    const row = result.rows[0];
    if (!row) throw new Error('Missing invitation');
    const reused = row.send_seq > 1;
    ctx.recordAuditInput({ invitationId: row.id });
    ctx.emit(
      'identity.member_invited',
      { invitationId: row.id, role: row.role, sendSeq: row.send_seq, reused },
      { type: 'invitation', id: row.id },
    );
    return {
      invitationId: row.id,
      expiresAt: expiresAt.toISOString(),
      reused,
      roleChanged:
        previous.rows[0] !== undefined && previous.rows[0].role !== value.role,
    };
  },
});
export const resendInvitation = defineCommand({
  ...base,
  name: 'identity.resend_invitation',
  input: invitationId,
  output: z.object({ expiresAt: z.iso.datetime() }).strict(),
  risk: 'external',
  external,
  emits: ['identity.invitation_resent'],
  inverse: { kind: 'none', reason: 'identity.inverse.invitation_sent' },
  async handler(ctx: CommandContext<unknown>, value) {
    const row = await pending(ctx, value.invitationId);
    const expiresAt = expiry(ctx.now());
    await sql`update identity.invitation set send_seq=send_seq+1,expires_at=${expiresAt},updated_at=${ctx.now()}
      where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(ctx.db);
    ctx.emit(
      'identity.invitation_resent',
      { invitationId: row.id, sendSeq: row.send_seq + 1 },
      { type: 'invitation', id: row.id },
    );
    return { expiresAt: expiresAt.toISOString() };
  },
});
export const revokeInvitation = defineCommand({
  ...base,
  name: 'identity.revoke_invitation',
  input: invitationId,
  output: z.object({}).strict(),
  risk: 'write',
  emits: ['identity.invitation_revoked'],
  inverse: { kind: 'none', reason: 'identity.inverse.invite_again' },
  async handler(ctx: CommandContext<unknown>, value) {
    const row = await pending(ctx, value.invitationId);
    await sql`update identity.invitation set status='revoked',revoked_at=${ctx.now()},updated_at=${ctx.now()}
      where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(ctx.db);
    ctx.emit(
      'identity.invitation_revoked',
      { invitationId: row.id },
      { type: 'invitation', id: row.id },
    );
    return {};
  },
});
export const invitationCommands = [
  inviteMember,
  resendInvitation,
  revokeInvitation,
];
export const invitationEvents = [
  {
    type: 'identity.member_invited',
    version: 1,
    aggregateType: 'invitation',
    payload: z
      .object({
        invitationId: z.uuid(),
        role,
        sendSeq: z.number().int().positive(),
        reused: z.boolean(),
      })
      .strict(),
  },
  {
    type: 'identity.invitation_resent',
    version: 1,
    aggregateType: 'invitation',
    payload: z
      .object({ invitationId: z.uuid(), sendSeq: z.number().int().positive() })
      .strict(),
  },
  {
    type: 'identity.invitation_revoked',
    version: 1,
    aggregateType: 'invitation',
    payload: invitationId,
  },
];
export const invitationAggregates = [
  { type: 'invitation', table: 'identity.invitation' },
];
