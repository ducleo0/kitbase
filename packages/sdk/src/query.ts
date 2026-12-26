import { z } from 'zod';
import { permissionKeySchema, permissionSchema } from './permission.js';
import type { CommandActor } from './command.js';
import {
  collectionInputSchema,
  columnSchema,
  customFieldPath,
  customValuesOutput,
  isListCollection,
  type CollectionColumn,
  type CollectionDefinition,
  type CollectionShape,
} from './collection-schema.js';
export type { CollectionDefinition } from './collection-schema.js';

/** One target of a Relation custom field in `refs` (ADR-025 §3.5). */
export const customRelationRef = z.strictObject({
  id: z.uuid(),
  title: z.string().nullable().meta({ pii: true }),
  hidden: z.boolean(),
  missing: z.literal(true).optional(),
});
/** `refs['custom.<key>']`: one target, or the targets of a multiple field. */
export const customRelationRefs = z.union([
  customRelationRef,
  z.array(customRelationRef),
]);
const registrations = new WeakSet<object>();
const coreCollections = new WeakSet<object>();
const collectionOutputs = new WeakMap<object, z.ZodType<CollectionOutput>>();
const collectionInputs = new WeakMap<object, z.ZodType>();

/** Bind output fields from the owning manifest before publishing its contract. */
export function bindCollectionOutput(
  definition: CollectionDefinition,
  columns: Readonly<Record<string, CollectionColumn>>,
  extensions: Readonly<
    Record<string, Readonly<Record<string, CollectionColumn>>>
  > = {},
  shape: CollectionShape = {},
) {
  if (isListCollection(definition))
    collectionInputs.set(
      definition,
      collectionInputSchema(definition, columns, shape),
    );
  const fields: Record<string, z.ZodType> = { id: z.uuid() };
  const refs: Record<string, z.ZodType> = {};
  for (const field of definition.fields) {
    const column = columns[field];
    if (!column) throw new Error(`Unknown collection field ${field}`);
    const scalar = isListCollection(definition)
      ? columnSchema(column)
      : column.kind === 'int' || column.kind === 'money'
        ? z.number().int()
        : column.kind === 'bool'
          ? z.boolean()
          : column.kind === 'json'
            ? z.json()
            : z.string();
    const value = scalar.nullable().optional();
    fields[field] = column.pii ? value.meta({ pii: true }) : value;
    if (column.kind === 'docref')
      refs[field] = z
        .strictObject({
          entity: z.string(),
          id: z.uuid(),
          title: z.string().nullable().meta({ pii: true }),
          hidden: z.boolean(),
        })
        .optional();
    if (column.kind === 'ref' || column.kind === 'member')
      refs[field] = z
        .strictObject({
          id: z.uuid(),
          title: z.string().nullable().meta({ pii: true }),
          hidden: z.boolean(),
          ...(isListCollection(definition)
            ? { inactive: z.boolean().optional() }
            : {}),
        })
        .optional();
  }
  // ADR-025 §3.5: `refs['custom.<key>']` names the targets of a Relation
  // field; the title follows the target's own personal-data marking, so it
  // is always treated as personal here.
  if (isListCollection(definition) && shape.custom === true)
    fields.refs = z
      .object(refs)
      .catchall(customRelationRefs)
      .superRefine((value, ctx) => {
        for (const key of Object.keys(value))
          if (!Object.hasOwn(refs, key) && !customFieldPath.test(key))
            ctx.addIssue({ code: 'custom', path: [key], message: 'unknown' });
      })
      .optional();
  else if (Object.keys(refs).length)
    fields.refs = z.strictObject(refs).optional();
  if (definition.namedFilters) {
    const marked = Object.entries(definition.namedFilters).filter(
      ([, value]) => value.markRows,
    );
    const matches = z.array(z.enum(marked.map(([key]) => key))).optional();
    fields.matches = marked.some(([, value]) =>
      Object.keys(value.filter).some((field) => columns[field]?.pii),
    )
      ? matches.meta({ pii: true })
      : matches;
  }
  // ADR-021 §5: values of the workspace's active custom fields, by key.
  if (isListCollection(definition) && shape.custom === true)
    fields.custom = customValuesOutput;
  if (isListCollection(definition) && Object.keys(extensions).length)
    fields.ext = z
      .strictObject(
        Object.fromEntries(
          Object.entries(extensions).map(([namespace, columns]) => [
            namespace,
            z
              .strictObject(
                Object.fromEntries(
                  Object.entries(columns).map(([field, column]) => {
                    const value = columnSchema(column).nullable();
                    return [
                      field,
                      column.pii ? value.meta({ pii: true }) : value,
                    ];
                  }),
                ),
              )
              .optional(),
          ]),
        ),
      )
      .optional();
  const output = z.strictObject({
    items: z.array(z.strictObject(fields)),
    nextCursor: isListCollection(definition) ? z.string().nullable() : z.null(),
  });
  collectionOutputs.set(
    definition,
    isListCollection(definition)
      ? output.extend({
          total: z
            .strictObject({
              value: z.number().int().min(0).max(10000),
              capped: z.boolean(),
            })
            .optional(),
          counts: z
            .array(
              z.strictObject({
                value: z.string().nullable(),
                count: z.number().int().min(0).max(10000),
                capped: z.boolean(),
              }),
            )
            .max(50)
            .optional(),
        })
      : output,
  );
}
export const collectionLookupInput = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100),
  select: z.array(z.string()).max(100).optional(),
  include: z.strictObject({ refs: z.literal(true).optional() }).optional(),
});
export type CollectionLookupInput = z.infer<typeof collectionLookupInput>;
export type CollectionListInput = z.infer<
  ReturnType<typeof collectionInputSchema>
>;
export interface CollectionOutput {
  items: Record<string, unknown>[];
  nextCursor: string | null;
  total?: { value: number; capped: boolean } | undefined;
  counts?:
    { value: string | null; count: number; capped: boolean }[] | undefined;
}
/**
 * ADR-018 A3, ADR-026 §6.8 A (K01-P6): reads a public query of an active
 * module from inside a module's own query, in the same read transaction,
 * under the viewer's permissions. Throws `workspace.forbidden` when the
 * viewer may not run it and `query.unavailable` when no active module has it.
 */
export type NestedQuery = (name: string, input: unknown) => Promise<unknown>;
export interface CollectionContext {
  actor: CommandActor;
  collection: (
    definition: CollectionDefinition,
    input: CollectionLookupInput | CollectionListInput,
  ) => Promise<CollectionOutput>;
}
/** List options opt into the new contract; fields-only declarations retain ID lookup. */
export function defineCollectionQuery(definition: CollectionDefinition) {
  if (!definition.entity.startsWith(`${definition.name.split('.')[0] ?? ''}.`))
    throw new Error('Collection entity must belong to its module');
  const collection = Object.freeze({
    ...definition,
    fields: Object.freeze([...definition.fields]),
    ...(definition.filters
      ? { filters: Object.freeze([...definition.filters]) }
      : {}),
    ...(definition.sorts
      ? { sorts: Object.freeze([...definition.sorts]) }
      : {}),
    ...(definition.countsBy
      ? { countsBy: Object.freeze([...definition.countsBy]) }
      : {}),
    ...(definition.defaultSort
      ? { defaultSort: Object.freeze({ ...definition.defaultSort }) }
      : {}),
  });
  const query = defineQuery({
    name: definition.name,
    permission: definition.permission,
    input: isListCollection(definition)
      ? z.lazy(() => {
          const input = collectionInputs.get(collection);
          if (!input)
            throw new Error('Collection must belong to a module manifest');
          return input;
        })
      : collectionLookupInput.extend({
          select: z
            .array(z.enum(['id', ...definition.fields]))
            .max(100)
            .optional(),
        }),
    output: z.lazy(() => {
      const output = collectionOutputs.get(collection);
      if (!output)
        throw new Error('Collection must belong to a module manifest');
      return output;
    }),
    handler: async (context: CollectionContext, input) => {
      const schema = collectionInputs.get(collection);
      if (isListCollection(collection) && !schema)
        throw new Error('Collection must belong to a module manifest');
      return context.collection(
        collection,
        isListCollection(collection)
          ? (schema?.parse(input) as CollectionListInput)
          : collectionLookupInput.parse(input),
      );
    },
    collection,
  });
  coreCollections.add(query);
  return query;
}
/** Only declarations created by the core factory may bypass module handlers. */
export function isCoreListQuery(query: { collection?: CollectionDefinition }) {
  return (
    coreCollections.has(query) &&
    !!query.collection &&
    isListCollection(query.collection)
  );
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
