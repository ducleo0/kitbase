import type { z } from 'zod';
import type { CommandActor } from '../../sdk/src/index.js';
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
        definition.permission === 'account'
          ? actor.kind === 'account'
          : actor.kind === 'user' &&
            actor.permissions.has(definition.permission);
      if (!allowed) throw new Error('workspace.forbidden');
      return definition.output.parse(
        await definition.handler(context, definition.input.parse(input)),
      );
    },
  });
}
