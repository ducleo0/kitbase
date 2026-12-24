// Generated admin forms (ADR-019 §3, §5). Pure helpers shared by the manifest
// validator and the workspace schema projector; no I/O.
import { z } from 'zod';

/** Column kinds the generated admin can render as a field (ADR-019 §5, ADR-026 §7). */
export const adminFieldKinds = [
  'text',
  'longtext',
  'phone',
  'email',
  'enum',
  'date',
  'datetime',
  'ref',
  'member',
  'int',
  'money',
  'bool',
] as const;
export type AdminFieldKind = (typeof adminFieldKinds)[number];
export const isAdminFieldKind = (kind: string): kind is AdminFieldKind =>
  (adminFieldKinds as readonly string[]).includes(kind);

export interface JsonProperty {
  types: ReadonlySet<string>;
  nullable: boolean;
  format?: string;
  maxLength?: number;
  enumValues?: readonly string[];
}

type JsonRecord = Record<string, unknown>;
const record = (value: unknown): JsonRecord | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;

/** Flattens `type`, `type: [...]` and `anyOf` branches of one JSON Schema property. */
export function describeJsonProperty(value: unknown): JsonProperty {
  const types = new Set<string>();
  let format: string | undefined;
  let maxLength: number | undefined;
  let enumValues: string[] | undefined;
  const visit = (node: unknown) => {
    const schema = record(node);
    if (!schema) return;
    if (typeof schema.type === 'string') types.add(schema.type);
    if (Array.isArray(schema.type))
      for (const type of schema.type)
        if (typeof type === 'string') types.add(type);
    if (typeof schema.format === 'string') format ??= schema.format;
    if (typeof schema.maxLength === 'number')
      maxLength =
        maxLength === undefined
          ? schema.maxLength
          : Math.min(maxLength, schema.maxLength);
    if (Array.isArray(schema.enum)) {
      const values = schema.enum.filter(
        (item): item is string => typeof item === 'string',
      );
      if (schema.enum.includes(null)) types.add('null');
      if (values.length) {
        types.add('string');
        enumValues = [...(enumValues ?? []), ...values];
      }
    }
    if (schema.const === null) types.add('null');
    for (const key of ['anyOf', 'oneOf'] as const)
      if (Array.isArray(schema[key]))
        for (const branch of schema[key]) visit(branch);
  };
  visit(value);
  const nullable = types.has('null');
  types.delete('null');
  return {
    types,
    nullable,
    ...(format ? { format } : {}),
    ...(maxLength !== undefined ? { maxLength } : {}),
    ...(enumValues ? { enumValues } : {}),
  };
}

export interface JsonObjectShape {
  properties: Record<string, unknown>;
  required: ReadonlySet<string>;
}
/** Top-level properties of a command input/output, as the wire format (io: input). */
export function jsonObjectShape(schema: z.ZodType, io: 'input' | 'output') {
  let json: unknown;
  try {
    json = z.toJSONSchema(schema, { io, unrepresentable: 'any' });
  } catch {
    return { properties: {}, required: new Set<string>() };
  }
  const root = record(json);
  return {
    properties: record(root?.properties) ?? {},
    required: new Set(
      Array.isArray(root?.required)
        ? root.required.filter((key): key is string => typeof key === 'string')
        : [],
    ),
  } satisfies JsonObjectShape;
}

const uuid = (property: JsonProperty) =>
  property.types.size === 1 &&
  property.types.has('string') &&
  property.format === 'uuid';

/** Whether an input property can carry values of a column kind (nullability apart). */
export function compatibleWithKind(
  property: JsonProperty,
  kind: AdminFieldKind,
  enumValues: readonly string[] | undefined,
): boolean {
  // ADR-026 §7: whole numbers (money in đồng, rule 7) and booleans.
  if (kind === 'int' || kind === 'money')
    return property.types.size === 1 && property.types.has('integer');
  if (kind === 'bool')
    return property.types.size === 1 && property.types.has('boolean');
  if (property.types.size !== 1 || !property.types.has('string')) return false;
  if (kind === 'ref' || kind === 'member') return uuid(property);
  if (kind === 'enum')
    return (
      !!enumValues?.length &&
      (property.enumValues ?? []).every((value) => enumValues.includes(value))
    );
  return true;
}

export interface AdminFormColumn {
  kind: string;
  ref?: string | undefined;
  readOnly?: boolean | undefined;
  derived?: true | undefined;
  autoNumber?: true | undefined;
  enumValues?: readonly string[] | undefined;
}
export interface AdminFormDefinition {
  entity: string;
  command?: string | undefined;
  query?: string | undefined;
  fields?: readonly string[] | undefined;
  form?:
    | {
        mode: 'create' | 'edit';
        bindings: Readonly<Record<string, string>>;
        idInput?: string | undefined;
        idOutput: string;
      }
    | undefined;
}

/**
 * Returns `[path, detail]` problems for a form declared with ADR-019 metadata.
 * The caller decides how to report them; an empty list means valid.
 */
export function adminFormProblems(
  view: AdminFormDefinition,
  columns: Readonly<Record<string, AdminFormColumn>>,
  command: { input: z.ZodType; output: z.ZodType },
  query: { entity: string; fields: readonly string[] } | undefined,
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  if (!form) return problems;
  const base = `admin.views.form.${view.entity}.${form.mode}`;
  const fields = view.fields ?? [];
  if (!fields.length) problems.push([`${base}.fields`, 'form requires fields']);
  const input = jsonObjectShape(command.input, 'input');
  const output = jsonObjectShape(command.output, 'output');
  const seenColumns = new Set<string>();
  const seenFields = new Set<string>();
  for (const field of fields) {
    const path = `${base}.bindings.${field}`;
    if (seenFields.has(field)) problems.push([path, 'duplicate field']);
    seenFields.add(field);
    // Reported once as an idInput problem below.
    if (form.mode === 'edit' && field === form.idInput) continue;
    const columnName = form.bindings[field];
    if (!columnName) {
      problems.push([path, 'missing binding']);
      continue;
    }
    const column = columns[columnName];
    if (!column) {
      problems.push([path, `unknown column ${columnName}`]);
      continue;
    }
    if (column.readOnly)
      problems.push([path, `read-only column ${columnName}`]);
    // ADR-026 §3.1, §4: maintained by commands, never a form target.
    if (column.derived) problems.push([path, `derived column ${columnName}`]);
    if (column.autoNumber)
      problems.push([path, `auto-number column ${columnName}`]);
    if (!isAdminFieldKind(column.kind)) {
      problems.push([path, `unsupported admin kind ${column.kind}`]);
      continue;
    }
    if (seenColumns.has(columnName))
      problems.push([path, `duplicate binding to ${columnName}`]);
    seenColumns.add(columnName);
    if (!Object.hasOwn(input.properties, field)) {
      problems.push([path, `unknown input property ${field}`]);
      continue;
    }
    if (
      !compatibleWithKind(
        describeJsonProperty(input.properties[field]),
        column.kind,
        column.enumValues,
      )
    )
      problems.push([path, `input type incompatible with ${column.kind}`]);
    if (form.mode === 'edit' && input.required.has(field))
      problems.push([path, 'edit fields must be optional']);
    if (form.mode === 'edit' && query && !query.fields.includes(columnName))
      problems.push([path, `query fields lack ${columnName}`]);
  }
  for (const extra of Object.keys(form.bindings))
    if (!fields.includes(extra))
      problems.push([`${base}.bindings.${extra}`, 'binding without field']);
  if (form.mode === 'create') {
    for (const required of input.required)
      if (!fields.includes(required))
        problems.push([
          `${base}.fields.${required}`,
          'required input not bound',
        ]);
    if (form.idInput !== undefined)
      problems.push([`${base}.idInput`, 'create forms take no id input']);
  } else {
    if (!query)
      problems.push([`${base}.query`, 'edit requires query on entity']);
    else if (query.entity !== view.entity)
      problems.push([`${base}.query`, 'edit requires query on entity']);
    const idInput = form.idInput;
    if (!idInput) problems.push([`${base}.idInput`, 'edit requires idInput']);
    else if (
      fields.includes(idInput) ||
      Object.hasOwn(form.bindings, idInput) ||
      !Object.hasOwn(input.properties, idInput) ||
      !input.required.has(idInput)
    )
      problems.push([`${base}.idInput`, 'requires top-level uuid input']);
    else {
      const property = describeJsonProperty(input.properties[idInput]);
      if (!uuid(property) || property.nullable)
        problems.push([`${base}.idInput`, 'requires top-level uuid input']);
    }
    for (const required of input.required)
      if (required !== idInput)
        problems.push([
          `${base}.fields.${required}`,
          'required input not bound',
        ]);
  }
  const idOutput = output.properties[form.idOutput];
  const described = describeJsonProperty(idOutput);
  if (
    idOutput === undefined ||
    !output.required.has(form.idOutput) ||
    !uuid(described) ||
    described.nullable
  )
    problems.push([`${base}.idOutput`, 'requires top-level uuid output']);
  return problems;
}

export interface AdminFormField {
  input: string;
  field: string;
  kind: AdminFieldKind;
  labelKey?: string;
  required: boolean;
  nullable: boolean;
  maxLength?: number;
  enumValues?: string[];
  /** Target entity of a `ref` field (the picker's source). */
  ref?: string;
}
/** Field metadata the renderer needs: label from the column, limits from the input. */
export function adminFormFields(
  view: AdminFormDefinition,
  columns: Readonly<
    Record<string, AdminFormColumn & { labelKey?: string | undefined }>
  >,
  command: { input: z.ZodType },
): AdminFormField[] {
  const form = view.form;
  if (!form) return [];
  const input = jsonObjectShape(command.input, 'input');
  return (view.fields ?? []).flatMap((field) => {
    const columnName = form.bindings[field] ?? '';
    const column = columns[columnName];
    if (!column || !isAdminFieldKind(column.kind)) return [];
    const property = describeJsonProperty(input.properties[field]);
    return [
      {
        input: field,
        field: columnName,
        kind: column.kind,
        ...(column.labelKey ? { labelKey: column.labelKey } : {}),
        required: input.required.has(field),
        nullable: property.nullable,
        ...(property.maxLength !== undefined
          ? { maxLength: property.maxLength }
          : {}),
        ...(column.kind === 'ref' && column.ref ? { ref: column.ref } : {}),
        ...(column.kind === 'enum'
          ? {
              enumValues: [...(property.enumValues ?? column.enumValues ?? [])],
            }
          : {}),
      },
    ];
  });
}
