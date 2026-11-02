import type { z } from 'zod';
import { permissionKeySchema, permissionSchema } from './permission.js';
import type { CommandActor } from './command.js';

const registrations = new WeakSet<object>();
export function isRegisteredQuery(query: object): boolean {
  return registrations.has(query);
}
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
  const query = Object.freeze({
    ...definition,
    async execute(context: Context, input: unknown): Promise<Output> {
      const { actor } = context;
      const allowed =
        permission === 'public'
          ? actor.kind === 'customer'
          : permission === 'account'
            ? actor.kind === 'account'
            : actor.kind === 'system' ||
              (actor.kind === 'user' && actor.permissions.has(permission));
      if (!allowed) throw new Error('workspace.forbidden');
      return output.parse(await handler(context, inputSchema.parse(input)));
    },
  });
  registrations.add(query);
  return query;
}
