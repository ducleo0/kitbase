import { Hono } from 'hono';
import { z } from 'zod';
import type { Auth } from '../../../packages/platform/auth/index.js';
import type { UserActor } from '../../../packages/platform/command/index.js';
import {
  newWorkspaceId,
  type WorkspaceAccess,
} from '../../../packages/platform/identity/workspaces.js';
import { workspaceNameError } from '../../../packages/platform/identity/workspace-name.js';
import {
  workspaceCommandRoutes,
  type WorkspaceCommandOptions,
} from './commands.js';
export interface WorkspaceOptions {
  access: WorkspaceAccess;
  bus: WorkspaceCommandOptions<unknown>['bus'];
  applications?: (workspaceId: string, actor: UserActor) => Promise<unknown>;
  queries?: (
    workspaceId: string,
    actor: UserActor,
    requests: { name: string; input: unknown }[],
  ) => Promise<unknown>;
  revokeMemberSessions?: (
    workspaceId: string,
    runId: string,
    actor: UserActor,
  ) => Promise<void>;
}
export function workspaceRoutes(auth: Auth, options: WorkspaceOptions) {
  const routes = new Hono();
  const actors = new WeakMap<Request, UserActor>();
  const session = async (request: Request) =>
    auth.api.getSession({ headers: request.headers });
  routes.use('/api/w/*', async (context, next) => {
    const current = await session(context.req.raw);
    if (!current) return context.json({ code: 'UNAUTHENTICATED' }, 401);
    const id = z.uuid().safeParse(context.req.path.split('/')[3]);
    if (!id.success) return context.json({ code: 'NOT_FOUND' }, 404);
    const member = await options.access.membership(current.user.id, id.data);
    if (!member) return context.json({ code: 'NOT_FOUND' }, 404);
    if (member.status === 'removed')
      return context.json(
        { code: 'workspace.removed', name: member.name },
        404,
      );
    actors.set(context.req.raw, member.actor);
    await next();
  });
  routes.route(
    '/',
    workspaceCommandRoutes({
      bus: options.bus,
      resolveActor: (request) => Promise.resolve(actors.get(request) ?? null),
      ...(options.revokeMemberSessions
        ? { afterCommit: options.revokeMemberSessions }
        : {}),
    }),
  );
  routes.get('/api/w/:workspaceId/applications', async (context) => {
    const actor = actors.get(context.req.raw);
    if (!actor || !options.applications)
      return context.json({ code: 'NOT_FOUND' }, 404);
    return context.json(
      await options.applications(context.req.param('workspaceId'), actor),
    );
  });
  routes.post('/api/w/:workspaceId/queries', async (context) => {
    const actor = actors.get(context.req.raw);
    if (!actor || !options.queries)
      return context.json({ code: 'NOT_FOUND' }, 404);
    const parsed = z
      .strictObject({
        queries: z
          .array(
            z.strictObject({ name: z.string().min(1), input: z.unknown() }),
          )
          .min(1)
          .max(20),
      })
      .safeParse(await context.req.json().catch(() => null));
    if (!parsed.success)
      return context.json({ code: 'query.invalid_input' }, 400);
    try {
      return context.json(
        await options.queries(
          context.req.param('workspaceId'),
          actor,
          parsed.data.queries,
        ),
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '57014'
      )
        return context.json({ code: 'query.timeout' }, 503);
      throw error;
    }
  });
  routes.get('/api/w/:workspaceId/members', async (context) => {
    const actor = actors.get(context.req.raw);
    if (!actor) return context.json({ code: 'NOT_FOUND' }, 404);
    try {
      return context.json(
        await options.access.members(actor, context.req.param('workspaceId')),
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'workspace.forbidden')
        return context.json({ code: error.message }, 403);
      if (error instanceof Error && error.message === 'NOT_FOUND')
        return context.json({ code: error.message }, 404);
      throw error;
    }
  });
  routes.get('/api/w/:workspaceId/me', async (context) => {
    const actor = actors.get(context.req.raw);
    if (!actor) return context.json({ code: 'NOT_FOUND' }, 404);
    try {
      return context.json(
        await options.access.context(actor, context.req.param('workspaceId')),
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'NOT_FOUND')
        return context.json({ code: 'NOT_FOUND' }, 404);
      if (error instanceof Error && error.message === 'workspace.forbidden')
        return context.json({ code: 'workspace.forbidden' }, 403);
      throw error;
    }
  });
  routes.get('/api/me', async (context) => {
    const current = await session(context.req.raw);
    if (!current) return context.json({ code: 'UNAUTHENTICATED' }, 401);
    return context.json(
      await options.access.overview({
        kind: 'account',
        accountId: current.user.id,
        email: current.user.email,
      }),
    );
  });
  routes.put('/api/me/last-workspace', async (context) => {
    const current = await session(context.req.raw);
    if (!current) return context.json({ code: 'UNAUTHENTICATED' }, 401);
    const parsed = z
      .object({ workspaceId: z.uuid() })
      .strict()
      .safeParse(await context.req.json().catch(() => null));
    if (!parsed.success)
      return context.json({ code: 'command.invalid_input' }, 400);
    if (
      !(await options.access.remember(current.user.id, parsed.data.workspaceId))
    )
      return context.json({ code: 'NOT_FOUND' }, 404);
    return context.json({ ok: true });
  });
  routes.post('/api/workspaces', async (context) => {
    const current = await session(context.req.raw);
    if (!current) return context.json({ code: 'UNAUTHENTICATED' }, 401);
    const parsed = z
      .object({ name: z.string(), idempotencyKey: z.uuid() })
      .strict()
      .safeParse(await context.req.json().catch(() => null));
    if (!parsed.success)
      return context.json({ code: 'command.invalid_input' }, 400);
    const error = workspaceNameError(parsed.data.name);
    if (error) return context.json({ code: error }, 400);
    const workspaceId = newWorkspaceId(
      current.user.id,
      parsed.data.idempotencyKey,
    );
    const result = await options.bus.applyDirect({
      workspaceId,
      actor: {
        kind: 'account',
        accountId: current.user.id,
        email: current.user.email,
      },
      source: { kind: 'admin' },
      idempotencyKey: parsed.data.idempotencyKey,
      commands: [
        {
          name: 'identity.create_workspace',
          input: { name: parsed.data.name },
        },
      ],
    });
    if (result.status === 'applied') {
      await options.access.remember(current.user.id, workspaceId);
      if (result.replayed) context.header('Idempotent-Replay', 'true');
      return context.json({ workspaceId, runId: result.runId });
    }
    return context.json(
      result,
      result.status === 'failed'
        ? 500
        : result.code === 'command.idempotency_conflict'
          ? 409
          : 403,
    );
  });
  return routes;
}
