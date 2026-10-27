import { sql } from 'kysely';
import { z } from 'zod';
import type { Tenancy } from '../tenancy/index.js';
import type { UserActor } from '../command/index.js';
import { defineQuery } from '../query/index.js';
import {
  invitationToken,
  parseInvitationToken,
  invitationState,
  type InvitationStatus,
} from './invitation-token.js';
import { invitationEmail, type Mailer } from '../mail/index.js';
export {
  invitationCommands,
  invitationEvents,
  invitationAggregates,
} from './commands/invitations.js';
import { memberListSchema } from './invitation-schema.js';
export { memberListSchema, type MemberList } from './invitation-schema.js';
// S05 can expose this capability through its public entry point. Invalid tokens
// reveal no tenant, inviter or recipient details; system access is purpose-bound.
export async function lookupInvitation(
  tenancy: Pick<Tenancy<unknown>, 'withSystem'>,
  secret: string,
  token: string,
  now = new Date(),
) {
  const parsed = parseInvitationToken(secret, token);
  if (!parsed) return { status: 'invalid' as const };
  return tenancy.withSystem('invitation.lookup', async (db) => {
    const result = await sql<{
      id: string;
      workspace_id: string;
      email: string;
      role: 'owner' | 'staff';
      status: InvitationStatus;
      send_seq: number;
      expires_at: Date;
      workspace: string;
      inviter: string;
    }>`select i.id,i.workspace_id,i.email,i.role,i.status,i.send_seq,i.expires_at,w.name as workspace,m.email as inviter
      from identity.invitation i join identity.workspace w on w.id=i.workspace_id
      join identity.member m on m.workspace_id=i.workspace_id and m.account_id=i.invited_by
      where i.id=${parsed.invitationId} limit 2`.execute(db);
    const row = result.rows.length === 1 ? result.rows[0] : undefined;
    const status = invitationState(
      row
        ? {
            status: row.status,
            sendSeq: row.send_seq,
            expiresAt: row.expires_at,
          }
        : null,
      parsed.sendSeq,
      now,
    );
    if (!row || status === 'invalid') return { status: 'invalid' as const };
    return {
      status,
      invitationId: row.id,
      workspaceId: row.workspace_id,
      email: row.email,
      role: row.role,
      expiresAt: row.expires_at.toISOString(),
      workspace: row.workspace,
      inviter: row.inviter,
      sendSeq: parsed.sendSeq,
    };
  });
}
type Context = {
  actor: UserActor;
  tenancy: Pick<Tenancy<unknown>, 'withWorkspace'>;
};
export const listMembers = defineQuery({
  name: 'identity.list_members',
  permission: 'identity.view_members',
  input: z.object({ workspaceId: z.uuid() }).strict(),
  output: memberListSchema,
  async handler({ actor, tenancy }: Context, { workspaceId }) {
    return tenancy.withWorkspace(workspaceId, actor, async (db) => {
      const membership =
        await sql`select id from identity.member where workspace_id=${workspaceId} and account_id=${actor.accountId} and status='active'`.execute(
          db,
        );
      if (!membership.rows.length) throw new Error('NOT_FOUND');
      const active = await sql<{
        id: string;
        email: string;
        role: 'owner' | 'staff';
        account_id: string;
        joined_at: Date;
      }>`select id,email,role,account_id,joined_at from identity.member where status='active' order by joined_at,id`.execute(
        db,
      );
      const pending = await sql<{
        id: string;
        email: string;
        role: 'owner' | 'staff';
        expires_at: Date;
      }>`select id,email,role,expires_at from identity.invitation where status='pending' and expires_at>now() order by expires_at,id`.execute(
        db,
      );
      return {
        active: active.rows.map((row) => ({
          memberId: row.id,
          email: row.email,
          role: row.role,
          isMe: row.account_id === actor.accountId,
          joinedAt: row.joined_at.toISOString(),
        })),
        pending: pending.rows.map((row) => ({
          invitationId: row.id,
          email: row.email,
          role: row.role,
          expiresAt: row.expires_at.toISOString(),
        })),
        activeOwnerCount: active.rows.filter((row) => row.role === 'owner')
          .length,
      };
    });
  },
});
export function createInvitationDelivery(options: {
  tenancy: Context['tenancy'];
  mailer: Mailer;
  secret: string;
  origin: string;
}) {
  return async (
    workspaceId: string,
    actor: UserActor,
    runId: string,
  ): Promise<{ invitationId: string; emailFailed: boolean }[]> => {
    // Only committed outbox intents from this run can cause delivery. A replay
    // is skipped by the HTTP adapter; future C04 consumes the same sequence.
    const rows = await options.tenancy.withWorkspace(
      workspaceId,
      actor,
      async (db) => {
        const result = await sql<{
          id: string;
          email: string;
          role: 'owner' | 'staff';
          send_seq: number;
          expires_at: Date;
          workspace: string;
          inviter: string;
        }>`select i.id,i.email,i.role,i.send_seq,i.expires_at,w.name as workspace,m.email as inviter
        from platform.outbox_event e join identity.invitation i on i.workspace_id=e.workspace_id and i.id=(e.payload->>'invitationId')::uuid
        join identity.workspace w on w.id=i.workspace_id join identity.member m on m.workspace_id=i.workspace_id and m.account_id=i.invited_by
        where e.workspace_id=${workspaceId} and e.command_run_id=${runId} and e.type in ('identity.member_invited','identity.invitation_resent')
          and i.status='pending' and i.expires_at>now() and i.send_seq=(e.payload->>'sendSeq')::int`.execute(
          db,
        );
        return result.rows;
      },
    );
    const results: { invitationId: string; emailFailed: boolean }[] = [];
    for (const row of rows) {
      try {
        await options.mailer.send(
          invitationEmail({
            email: row.email,
            inviter: row.inviter,
            workspace: row.workspace,
            role: row.role,
            expiresAt: row.expires_at,
            token: invitationToken(options.secret, row.id, row.send_seq),
            origin: options.origin,
          }),
        );
        results.push({ invitationId: row.id, emailFailed: false });
      } catch {
        results.push({ invitationId: row.id, emailFailed: true });
      }
    }
    return results;
  };
}
