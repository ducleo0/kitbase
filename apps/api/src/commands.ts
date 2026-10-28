import {
  commandActorSchema,
  historyInputSchema,
} from '../../../packages/sdk/src/index.js';
import { Hono } from 'hono';
import { z } from 'zod';
import type {
  CommandBus,
  UserActor,
} from '../../../packages/platform/command/index.js';

export interface WorkspaceCommandOptions<Database> {
  bus: Pick<CommandBus<Database>, 'applyDirect'> &
    Partial<
      Pick<
        CommandBus<Database>,
        | 'dryRun'
        | 'undo'
        | 'getRun'
        | 'listHistory'
        | 'getHistoryRun'
        | 'getChangeSet'
        | 'replayChangeSet'
        | 'applyChangeSet'
        | 'discardChangeSet'
      >
    >;
  // Implemented by the workspace session/membership middleware in C01-S07.
  // This server capability must calculate permissions on every request.
  resolveActor(
    request: Request,
    workspaceId: string,
  ): Promise<UserActor | null>;
  afterApply?: (
    workspaceId: string,
    actor: UserActor,
    runId: string,
  ) => Promise<{ invitationId: string; emailFailed: boolean }[]>;
  afterCommit?: (
    workspaceId: string,
    runId: string,
    actor: UserActor,
  ) => Promise<void>;
}
const requestSchema = z
  .object({
    commands: z
      .array(
        z
          .object({
            name: z.string().min(1),
            input: z.json(),
            ref: z.string().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
    idempotencyKey: z.string().min(1).max(200),
  })
  .strict();
export function workspaceCommandRoutes<Database>(
  options: WorkspaceCommandOptions<Database>,
) {
  const routes = new Hono();
  const resolve = async (request: Request, workspaceId: string) => {
    if (!z.uuid().safeParse(workspaceId).success) return null;
    const actor = commandActorSchema.safeParse(
      await options.resolveActor(request, workspaceId),
    );
    return actor.success && actor.data.kind === 'user' ? actor.data : null;
  };
  routes.get('/api/w/:workspaceId/history', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.listHistory)
      return context.json({ code: 'NOT_FOUND' }, 404);
    if (!actor.permissions.has('commands.view_history'))
      return context.json({ code: 'workspace.forbidden' }, 403);
    const input = historyInputSchema.safeParse(context.req.query());
    if (!input.success)
      return context.json({ code: 'command.invalid_input' }, 400);
    try {
      return context.json(
        await options.bus.listHistory(workspaceId, actor, input.data),
      );
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        return context.json({ code: 'command.invalid_input' }, 400);
      throw error;
    }
  });
  routes.get('/api/w/:workspaceId/history/:id', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.getHistoryRun)
      return context.json({ code: 'NOT_FOUND' }, 404);
    if (!actor.permissions.has('commands.view_history'))
      return context.json({ code: 'workspace.forbidden' }, 403);
    const result = await options.bus.getHistoryRun(
      workspaceId,
      actor,
      context.req.param('id'),
    );
    return result
      ? context.json(result)
      : context.json({ code: 'NOT_FOUND' }, 404);
  });
  routes.post('/api/w/:workspaceId/runs/:id/undo', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.undo)
      return context.json({ code: 'NOT_FOUND' }, 404);
    const result = await options.bus.undo(
      workspaceId,
      actor,
      context.req.param('id'),
    );
    return context.json(
      result,
      result.status === 'failed'
        ? 500
        : result.status === 'rejected'
          ? 409
          : 200,
    );
  });
  routes.get('/api/w/:workspaceId/runs/:id', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.getRun)
      return context.json({ code: 'NOT_FOUND' }, 404);
    const result = await options.bus.getRun(
      workspaceId,
      actor,
      context.req.param('id'),
    );
    return result
      ? context.json(result)
      : context.json({ code: 'NOT_FOUND' }, 404);
  });
  for (const action of ['apply', 'discard'] as const) {
    routes.post(
      `/api/w/:workspaceId/changesets/:id/${action}`,
      async (context) => {
        const workspaceId = context.req.param('workspaceId');
        const actor = await resolve(context.req.raw, workspaceId);
        const operation =
          action === 'apply'
            ? options.bus.applyChangeSet?.bind(options.bus)
            : options.bus.discardChangeSet?.bind(options.bus);
        if (!actor || !operation)
          return context.json({ code: 'NOT_FOUND' }, 404);
        const result = await operation(
          workspaceId,
          actor,
          context.req.param('id'),
        );
        if (result.status === 'applied') {
          if (result.replayed) context.header('Idempotent-Replay', 'true');
          await options.afterCommit?.(workspaceId, result.runId, actor);
          if (!result.replayed && options.afterApply) {
            try {
              await options.afterApply(workspaceId, actor, result.runId);
            } catch {
              // Delivery is outside the committed business transaction.
              return context.json({ ...result, emailFailed: true });
            }
          }
        }
        return context.json(
          result,
          result.status === 'failed'
            ? 500
            : result.status === 'rejected'
              ? 409
              : 200,
        );
      },
    );
  }
  routes.post('/api/w/:workspaceId/commands/dry-run', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.dryRun)
      return context.json({ code: 'NOT_FOUND' }, 404);
    const parsed = requestSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json({ code: 'command.invalid_input' }, 400);
    const result = await options.bus.dryRun({
      ...parsed.data,
      workspaceId,
      actor,
      source: { kind: 'admin' },
    });
    return context.json(
      result,
      result.status === 'failed'
        ? 500
        : result.status === 'rejected'
          ? 400
          : 200,
    );
  });
  routes.get('/api/w/:workspaceId/changesets/:id', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.getChangeSet)
      return context.json({ code: 'NOT_FOUND' }, 404);
    const draft = await options.bus.getChangeSet(
      workspaceId,
      actor,
      context.req.param('id'),
    );
    return draft
      ? context.json(draft)
      : context.json({ code: 'NOT_FOUND' }, 404);
  });
  routes.post('/api/w/:workspaceId/changesets/:id/preview', async (context) => {
    const workspaceId = context.req.param('workspaceId');
    const actor = await resolve(context.req.raw, workspaceId);
    if (!actor || !options.bus.replayChangeSet)
      return context.json({ code: 'NOT_FOUND' }, 404);
    const draft = await options.bus.replayChangeSet(
      workspaceId,
      actor,
      context.req.param('id'),
    );
    return draft
      ? context.json(
          draft,
          draft.status === 'failed'
            ? 500
            : draft.status === 'rejected'
              ? 409
              : 200,
        )
      : context.json({ code: 'NOT_FOUND' }, 404);
  });
  routes.post('/api/w/:workspaceId/commands', async (context) => {
    const workspace = z.uuid().safeParse(context.req.param('workspaceId'));
    if (!workspace.success) return context.json({ code: 'NOT_FOUND' }, 404);
    const resolved = commandActorSchema.safeParse(
      await options.resolveActor(context.req.raw, workspace.data),
    );
    if (!resolved.success || resolved.data.kind !== 'user')
      return context.json({ code: 'NOT_FOUND' }, 404);
    const actor = resolved.data;
    const parsed = requestSchema.safeParse(
      await context.req.json().catch(() => null),
    );
    if (!parsed.success)
      return context.json({ code: 'command.invalid_input' }, 400);
    // An account actor can never enter this route. Account commands also fail
    // the bus's permission check for a workspace user, including on replay.
    const result = await options.bus.applyDirect({
      ...parsed.data,
      workspaceId: workspace.data,
      actor,
      source: { kind: 'admin' },
    });
    if (result.status === 'applied') {
      await options.afterCommit?.(workspace.data, result.runId, actor);
      if (result.replayed) context.header('Idempotent-Replay', 'true');
      let emailFailed = false;
      if (!result.replayed && options.afterApply) {
        try {
          emailFailed = (
            await options.afterApply(workspace.data, actor, result.runId)
          ).some((item) => item.emailFailed);
        } catch {
          emailFailed = true;
        }
      }
      return context.json({ ...result, emailFailed });
    }
    if (result.status === 'failed') return context.json(result, 500);
    return context.json(
      result,
      result.code === 'command.idempotency_conflict'
        ? 409
        : result.code === 'workspace.not_found'
          ? 404
          : result.code === 'command.invalid_input' ||
              result.code === 'command.invalid_reference'
            ? 400
            : 403,
    );
  });
  return routes;
}
