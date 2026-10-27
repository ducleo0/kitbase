import { Hono } from 'hono';
import type { Auth } from '../../../packages/platform/auth/index.js';
import type { Tenancy } from '../../../packages/platform/tenancy/index.js';
import type { CommandBus } from '../../../packages/platform/command/index.js';
import { lookupInvitation } from '../../../packages/platform/identity/invitations.js';
import type { WorkspaceAccess } from '../../../packages/platform/identity/workspaces.js';

export interface InvitationOptions {
  tenancy: Pick<Tenancy<unknown>, 'withSystem'>;
  secret: string;
  bus: Pick<CommandBus<unknown>, 'applyDirect'>;
  access: Pick<WorkspaceAccess, 'remember'>;
}
export function invitationRoutes(auth: Auth, options: InvitationOptions) {
  const routes = new Hono();
  routes.get('/api/invitations/:token', async (context) => {
    const invitation = await lookupInvitation(
      options.tenancy,
      options.secret,
      context.req.param('token'),
    );
    if (invitation.status === 'invalid') return context.json(invitation);
    const session = await auth.api.getSession({
      headers: context.req.raw.headers,
    });
    return context.json({
      ...invitation,
      sessionEmailMatches: session
        ? session.user.email.toLowerCase() === invitation.email
        : null,
      ...(session ? { sessionEmail: session.user.email } : {}),
    });
  });
  routes.post('/api/invitations/:token/accept', async (context) => {
    const session = await auth.api.getSession({
      headers: context.req.raw.headers,
    });
    if (!session) return context.json({ code: 'UNAUTHENTICATED' }, 401);
    const invitation = await lookupInvitation(
      options.tenancy,
      options.secret,
      context.req.param('token'),
    );
    if (invitation.status !== 'valid')
      return context.json({ code: `invite.${invitation.status}` }, 409);
    const result = await options.bus.applyDirect({
      workspaceId: invitation.workspaceId,
      actor: {
        kind: 'account',
        accountId: session.user.id,
        email: session.user.email,
      },
      source: { kind: 'admin' },
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'identity.accept_invitation',
          input: {
            invitationId: invitation.invitationId,
            sendSeq: invitation.sendSeq,
          },
        },
      ],
    });
    if (result.status !== 'applied')
      return context.json(
        result,
        result.status === 'failed'
          ? 500
          : result.code === 'invite.wrong_account'
            ? 403
            : 409,
      );
    await options.access.remember(session.user.id, invitation.workspaceId);
    return context.json({
      workspaceId: invitation.workspaceId,
      workspace: invitation.workspace,
    });
  });
  return routes;
}
