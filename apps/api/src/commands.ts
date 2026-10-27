import { commandActorSchema } from '../../../packages/sdk/src/index.js';
import { Hono } from 'hono';
import { z } from 'zod';
import type {
  CommandBus,
  UserActor,
} from '../../../packages/platform/command/index.js';

export interface WorkspaceCommandOptions<Database> {
  bus: Pick<CommandBus<Database>, 'applyDirect'>;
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
