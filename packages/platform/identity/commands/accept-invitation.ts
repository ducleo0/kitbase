import { sql } from 'kysely';
import { z } from 'zod';
import { defineCommand, type CommandContext } from '../../command/index.js';
import { invitationState, type InvitationStatus } from '../invitation-token.js';
import { normalizeEmail } from '../email.js';

export const acceptInvitation = defineCommand({
  name: 'identity.accept_invitation',
  input: z
    .object({ invitationId: z.uuid(), sendSeq: z.number().int().positive() })
    .strict(),
  output: z
    .object({ workspaceId: z.uuid(), role: z.enum(['owner', 'staff']) })
    .strict(),
  permission: 'account',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  audit: {
    input: ['invitationId', 'sendSeq'],
    output: ['workspaceId', 'role'],
  },
  emits: ['identity.member_joined'],
  inverse: { kind: 'none', reason: 'identity.inverse.member_joined' },
  async handler(ctx: CommandContext<unknown>, value) {
    if (ctx.actor.kind !== 'account') ctx.reject('workspace.forbidden');
    await ctx.lock({ type: 'workspace', id: ctx.workspaceId });
    await ctx.lock({ type: 'invitation', id: value.invitationId });
    const result = await sql<{
      email: string;
      role: 'owner' | 'staff';
      status: InvitationStatus;
      send_seq: number;
      expires_at: Date;
      invited_by: string;
      checked_at: Date;
    }>`select email,role,status,send_seq,expires_at,invited_by,clock_timestamp() as checked_at from identity.invitation
      where workspace_id=${ctx.workspaceId} and id=${value.invitationId} for update`.execute(
      ctx.db,
    );
    const row = result.rows[0];
    const status = invitationState(
      row
        ? {
            status: row.status,
            sendSeq: row.send_seq,
            expiresAt: row.expires_at,
          }
        : null,
      value.sendSeq,
      row?.checked_at ?? ctx.now(),
    );
    if (!row || status !== 'valid') ctx.reject(`invite.${status}`);
    if (normalizeEmail(ctx.actor.email) !== row.email)
      ctx.reject('invite.wrong_account');
    const existing = await sql<{
      id: string;
      status: string;
    }>`select id,status from identity.member
      where workspace_id=${ctx.workspaceId} and account_id=${ctx.actor.accountId} for update`.execute(
      ctx.db,
    );
    if (existing.rows[0]?.status === 'active') ctx.reject('invite.used');
    const memberId = existing.rows[0]?.id ?? ctx.newId();
    await sql`insert into identity.member(workspace_id,id,account_id,email,role,status,joined_at,invited_by)
      values (${ctx.workspaceId},${memberId},${ctx.actor.accountId},${row.email},${row.role},'active',${ctx.now()},${row.invited_by})
      on conflict (workspace_id,account_id) do update set email=excluded.email,role=excluded.role,status='active',joined_at=excluded.joined_at,invited_by=excluded.invited_by,removed_at=null,updated_at=${ctx.now()}`.execute(
      ctx.db,
    );
    await sql`update identity.invitation set status='accepted',accepted_account_id=${ctx.actor.accountId},accepted_at=${ctx.now()},updated_at=${ctx.now()}
      where workspace_id=${ctx.workspaceId} and id=${value.invitationId}`.execute(
      ctx.db,
    );
    ctx.emit(
      'identity.member_joined',
      {
        memberId,
        accountId: ctx.actor.accountId,
        role: row.role,
        invitationId: value.invitationId,
      },
      { type: 'member', id: memberId },
    );
    return { workspaceId: ctx.workspaceId, role: row.role };
  },
});
