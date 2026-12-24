import { sql } from 'kysely';
import { z } from 'zod';
import type { Tenancy } from '../tenancy/index.js';
import {
  invitationEmail,
  MailDeliveryError,
  type Mailer,
} from '../mail/index.js';
import { invitationToken } from './invitation-token.js';
import { subscriberJobSchema } from '../events/consumer.js';
import { PermanentJobError } from '../events/errors.js';

export const invitationSubscriberId = 'identity.send_invitation_email';
const payloadSchema = z.object({
  invitationId: z.uuid(),
  sendSeq: z.number().int().positive(),
});

/**
 * Job failure code for `ops:jobs`: `smtp.auth_failed|unreachable|rejected`
 * for the customer's SMTP server, `smtp.unavailable` for anything else.
 */
export function invitationFailureCode(error: unknown): string {
  return error instanceof MailDeliveryError
    ? `smtp.${error.reason}`
    : 'smtp.unavailable';
}

/** SMTP is deliberately between two short tenant transactions (ADR-017 §7). */
export async function deliverInvitationEvent(options: {
  tenancy: Pick<Tenancy<unknown>, 'withWorkspace'>;
  data: unknown;
  mailer: Mailer;
  secret: string;
  origin: string;
}): Promise<void> {
  const parsed = subscriberJobSchema.safeParse(options.data);
  if (!parsed.success) throw new PermanentJobError('subscriber.invalid_job');
  const { workspaceId, eventId } = parsed.data;
  const actor = {
    kind: 'system' as const,
    name: `subscriber:${invitationSubscriberId}`,
  };
  const delivery = await options.tenancy.withWorkspace(
    workspaceId,
    actor,
    async (db) => {
      const event = (
        await sql<{
          type: string;
          version: number;
          payload: unknown;
        }>`select type,version,payload from platform.outbox_event where event_id=${eventId}`.execute(
          db,
        )
      ).rows[0];
      if (!event) throw new PermanentJobError('event.not_found');
      if (
        !['identity.member_invited', 'identity.invitation_resent'].includes(
          event.type,
        )
      )
        throw new PermanentJobError('event.type_forbidden');
      if (event.version !== 1)
        throw new PermanentJobError('event.unsupported_version');
      const payload = payloadSchema.safeParse(event.payload);
      if (!payload.success)
        throw new PermanentJobError('event.invalid_payload');
      if (
        (
          await sql`select 1 from platform.processed_event where subscriber=${invitationSubscriberId} and event_id=${eventId}`.execute(
            db,
          )
        ).rows.length
      )
        return null;
      const row = (
        await sql<{
          id: string;
          email: string;
          role: 'owner' | 'staff';
          send_seq: number;
          expires_at: Date;
          workspace: string;
          inviter: string;
        }>`select i.id,i.email,i.role,i.send_seq,i.expires_at,w.name as workspace,m.email as inviter
      from identity.invitation i join identity.workspace w on w.id=i.workspace_id
      join identity.member m on m.workspace_id=i.workspace_id and m.account_id=i.invited_by
      where i.id=${payload.data.invitationId} and i.status='pending' and i.expires_at>now() and i.send_seq=${payload.data.sendSeq}`.execute(
          db,
        )
      ).rows[0];
      if (!row) {
        await sql`insert into platform.processed_event(workspace_id,subscriber,event_id,outcome) values (${workspaceId},${invitationSubscriberId},${eventId},'skipped_stale') on conflict do nothing`.execute(
          db,
        );
        return null;
      }
      return row;
    },
  );
  if (!delivery) return;
  try {
    await options.mailer.send({
      ...invitationEmail({
        email: delivery.email,
        inviter: delivery.inviter,
        workspace: delivery.workspace,
        role: delivery.role,
        expiresAt: delivery.expires_at,
        token: invitationToken(options.secret, delivery.id, delivery.send_seq),
        origin: options.origin,
      }),
      messageId: `<invitation.${delivery.id}.${String(delivery.send_seq)}@kitbase.local>`,
    });
  } catch (error) {
    // SMTP errors often contain recipients or message contents: keep only the
    // fixed class so `ops:jobs` shows why the job failed (C15-S03 AC5).
    const code = invitationFailureCode(error);
    throw Object.assign(new Error(code), { code });
  }
  await options.tenancy.withWorkspace(workspaceId, actor, async (db) => {
    await sql`insert into platform.processed_event(workspace_id,subscriber,event_id) values (${workspaceId},${invitationSubscriberId},${eventId}) on conflict do nothing`.execute(
      db,
    );
  });
}
