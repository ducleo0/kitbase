import type { z } from 'zod';
import {
  permissionKeySchema,
  permissionSchema,
  type CommandActor,
} from '../../sdk/src/index.js';
export function defineQuery<
  Input,
  Output,
  Context extends { actor: CommandActor },
>(definition: {
  name: string;
  permission: string;
  input: z.ZodType<Input>;
  output: z.ZodType<Output>;
  handler: (context: Context, input: Input) => Promise<Output>;
}) {
  permissionKeySchema.parse(definition.name);
  const { permission, handler, input: inputSchema, output } = definition;
  permissionSchema.parse(permission);
  if (
    !definition.permission ||
    (definition.permission === 'account' &&
      definition.name !== 'identity.get_account_overview')
  )
    throw new Error('Invalid query permission');
  return Object.freeze({
    ...definition,
    async execute(context: Context, input: unknown): Promise<Output> {
      const { actor } = context;
      const allowed =
        permission === 'public'
          ? actor.kind === 'customer'
          : permission === 'account'
            ? actor.kind === 'account'
            : actor.kind === 'user' && actor.permissions.has(permission);
      if (!allowed) throw new Error('workspace.forbidden');
      return output.parse(await handler(context, inputSchema.parse(input)));
    },
  });
}
