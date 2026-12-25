import { z } from 'zod';

export interface CollectionDefinition {
  name: string;
  entity: string;
  permission: string;
  fields: readonly string[];
  filters?: readonly string[];
  sorts?: readonly string[];
  defaultSort?: { readonly field: string; readonly dir: 'asc' | 'desc' };
  search?: boolean;
  countsBy?: readonly string[];
  namedFilters?: Readonly<
    Record<
      string,
      {
        labelKey: string;
        filter: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
        markRows?: true;
      }
    >
  >;
}

export function isListCollection(definition: CollectionDefinition): boolean {
  return ['filters', 'sorts', 'defaultSort', 'search', 'countsBy'].some(
    (field) => Object.hasOwn(definition, field),
  );
}

export interface CollectionColumn {
  kind: string;
  pii?: boolean | undefined;
  enumValues?: readonly string[] | undefined;
  docref?: { readonly entityColumn: string } | undefined;
}
/** ADR-026 §5: a docref filter value names both the entity and the id. */
export const docRefFilterSchema = z.strictObject({
  entity: z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/),
  id: z.uuid(),
});

export const filterOperators: Readonly<Record<string, readonly string[]>> = {
  id: ['eq', 'in', 'isNull'],
  ref: ['eq', 'in', 'isNull'],
  member: ['eq', 'in', 'isNull', 'me'],
  text: ['eq', 'in'],
  phone: ['eq', 'in'],
  email: ['eq', 'in'],
  int: ['eq', 'gt', 'gte', 'lt', 'lte', 'isNull'],
  money: ['eq', 'gt', 'gte', 'lt', 'lte', 'isNull'],
  datetime: ['eq', 'gt', 'gte', 'lt', 'lte', 'isNull'],
  date: ['eq', 'gt', 'gte', 'lt', 'lte', 'isNull'],
  enum: ['eq', 'in'],
  bool: ['eq'],
  docref: ['eq'],
};
/** ICU collation for sortable text columns and their required indexes (ADR-024 §3). */
export const textSortCollation = 'vi-x-icu';
export const sortableKinds = new Set([
  'text',
  'int',
  'money',
  'datetime',
  'date',
  'enum',
]);

export function columnSchema(column: CollectionColumn): z.ZodType {
  switch (column.kind) {
    case 'id':
    case 'ref':
    case 'member':
    case 'docref':
      return z.uuid();
    case 'int':
    case 'money':
      return z.number().int();
    case 'datetime':
      return z.iso.datetime();
    case 'date':
      return z.iso.date();
    case 'enum':
      return z.enum(column.enumValues ?? []);
    case 'bool':
      return z.boolean();
    case 'json':
      return z.json();
    default:
      return z.string();
  }
}

/**
 * ADR-021 §5, ADR-025 §7.1: `custom.<key>` names a workspace custom field in
 * `filter` and `sort.field` of a list on a table that declares `custom`.
 */
export const customFieldPath = /^custom\.[a-z][a-z0-9_]{0,39}$/;
/** ADR-025 §2: `in` on a custom field takes at most 20 values. */
export const CUSTOM_IN_MAX = 20;
const customScalar = z.union([z.string(), z.number(), z.boolean()]);
/**
 * Operators of one custom field condition. The runner checks them against the
 * field's kind (ADR-025 §2); the field may hold personal data, so the whole
 * condition is marked `pii` (the definition carries the exact flag).
 */
export const customFilterSchema = z
  .strictObject({
    eq: customScalar.optional(),
    in: z
      .array(z.union([z.string(), z.number()]))
      .min(1)
      .max(CUSTOM_IN_MAX)
      .optional(),
    isNull: z.boolean().optional(),
  })
  .meta({ pii: true });
export const customSortFieldSchema = z.string().regex(customFieldPath);
/** Values of the active custom fields of a row, in their stored form (ADR-025 §2). */
export const customValuesOutput = z
  .record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
  )
  .optional()
  .meta({ pii: true });

export interface CollectionShape {
  /** The table declares `custom` (ADR-021 §3). */
  custom?: boolean | undefined;
}

export function collectionInputSchema(
  definition: CollectionDefinition,
  columns: Readonly<Record<string, CollectionColumn>>,
  shape: CollectionShape = {},
) {
  const filters: Record<string, z.ZodType> = {};
  for (const field of definition.filters ?? []) {
    const column = columns[field];
    if (!column) throw new Error(`filters.${field}: unknown column`);
    const value =
      column.kind === 'date'
        ? z.union([columnSchema(column), z.literal('today')])
        : column.kind === 'docref'
          ? docRefFilterSchema
          : columnSchema(column);
    const operators: Record<string, z.ZodType> = {};
    for (const operator of filterOperators[column.kind] ?? [])
      operators[operator] = (
        operator === 'isNull'
          ? z.boolean()
          : operator === 'me'
            ? z.literal(true)
            : operator === 'in'
              ? z.array(value).min(1).max(50)
              : value
      ).optional();
    let schema: z.ZodType = z.strictObject(operators);
    if (column.pii) schema = schema.meta({ pii: true });
    filters[field] = schema.optional();
  }
  const declared = z.strictObject(filters);
  const sortField = z.enum(definition.sorts ?? []);
  const include = z.strictObject({
    total: z.literal(true).optional(),
    countsBy: z.enum(definition.countsBy ?? []).optional(),
    ext: z.literal(true).optional(),
    refs: z.literal(true).optional(),
    matches: definition.namedFilters
      ? z.literal(true).optional()
      : z.never().optional(),
  });
  const withCustom = include.extend({ custom: z.literal(true).optional() });
  // Only a table declaring `custom` changes its generated schema, so every
  // other collection keeps its contract hash (ADR-021 §3, §5).
  const custom = shape.custom === true;
  return z.strictObject({
    ids: z.array(z.uuid()).min(1).max(100).optional(),
    filter: (custom
      ? declared.catchall(customFilterSchema).superRefine((value, ctx) => {
          for (const key of Object.keys(value))
            if (!Object.hasOwn(filters, key) && !customFieldPath.test(key))
              ctx.addIssue({
                code: 'custom',
                path: [key],
                message: 'Unknown filter field',
              });
        })
      : declared
    ).optional(),
    namedFilter: z.enum(Object.keys(definition.namedFilters ?? {})).optional(),
    ...(definition.search ? { q: z.string().min(2).max(100).optional() } : {}),
    sort: z
      .strictObject({
        field: custom ? z.union([sortField, customSortFieldSchema]) : sortField,
        dir: z.enum(['asc', 'desc']),
      })
      .optional(),
    select: z
      .array(z.enum(['id', ...definition.fields]))
      .max(100)
      .optional(),
    limit: z.number().int().min(1).max(100).default(25),
    cursor: z.string().optional(),
    // The runtime schema refuses `include.custom` without `custom`; the type
    // is the wider one so the runner reads a single shape.
    include: (custom
      ? withCustom
      : (include as unknown as typeof withCustom)
    ).optional(),
  });
}
