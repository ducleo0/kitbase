import { z } from 'zod';
import { permissionKeySchema, permissionSchema } from './permission.js';
import type { CommandActor } from './command.js';

const registrations = new WeakSet<object>();
export interface CollectionDefinition {
  name: string;
  entity: string;
  permission: string;
  fields: readonly string[];
}
export const collectionLookupInput = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100),
  select: z.array(z.string()).max(100).optional(),
  include: z.strictObject({ refs: z.literal(true).optional() }).optional(),
});
export type CollectionLookupInput = z.infer<typeof collectionLookupInput>;
export interface CollectionOutput {
  items: Record<string, unknown>[];
  nextCursor: null;
}
export interface CollectionContext {
  actor: CommandActor;
  collection: (
    definition: CollectionDefinition,
    input: CollectionLookupInput,
  ) => Promise<CollectionOutput>;
}
/** Bounded detail lookup; listing, filters and cursors are separate capabilities. */
export function defineCollectionQuery(definition: CollectionDefinition) {
  if (!definition.entity.startsWith(`${definition.name.split('.')[0] ?? ''}.`))
    throw new Error('Collection entity must belong to its module');
  const collection = Object.freeze({
    ...definition,
    fields: Object.freeze([...definition.fields]),
  });
  return defineQuery({
    name: definition.name,
    permission: definition.permission,
    input: collectionLookupInput.extend({
      select: z
        .array(z.enum(['id', ...definition.fields]))
        .max(100)
        .optional(),
    }),
    output: z.strictObject({
      items: z.array(z.record(z.string(), z.unknown())),
      nextCursor: z.null(),
    }),
    handler: async (context: CollectionContext, input) =>
      context.collection(collection, input),
    collection,
  });
}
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
  collection?: CollectionDefinition;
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
