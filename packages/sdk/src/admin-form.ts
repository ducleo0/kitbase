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
  'docref',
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
  minimum?: number;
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
  let minimum: number | undefined;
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
    if (typeof schema.minimum === 'number')
      minimum =
        minimum === undefined
          ? schema.minimum
          : Math.min(minimum, schema.minimum);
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
    ...(minimum !== undefined ? { minimum } : {}),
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
/** ADR-026 §6.7: copy keys of a value lines block. */
export interface AdminValueLineKeys {
  line?: string | undefined;
  add?: string | undefined;
  remove?: string | undefined;
  value?: string | undefined;
  addValue?: string | undefined;
  removeValue?: string | undefined;
  savedHint?: string | undefined;
}
/** ADR-026 §6.8 A: kinds of a pick column (`code` is mono text). */
export const pickColumnKinds = ['text', 'code', 'int', 'money'] as const;
export type PickColumnKind = (typeof pickColumnKinds)[number];
/** ADR-026 §6.8 A: tones of a pick status label. */
export const pickStatusTones = ['warning', 'danger'] as const;
export type PickStatusTone = (typeof pickStatusTones)[number];
/** Largest number of pick columns (ADR-026 §6.8 A). */
export const pickColumnsLimit = 3;
/**
 * ADR-026 §6.8 A (K01-P6): the multi-pick of table lines. `query` is a pick
 * query of the module owning the form, with the fixed shape
 * `{ q?, cursor?, limit? } → { items: { id, title, values }[], nextCursor }`.
 */
export interface AdminLinePicker {
  input: string;
  quantityInput: string;
  query: string;
  columns: readonly {
    field: string;
    kind: string;
    labelKey?: string | undefined;
  }[];
  status?:
    | {
        field: string;
        values: Readonly<Record<string, { key: string; tone: string }>>;
      }
    | undefined;
  keys: {
    title?: string | undefined;
    hint?: string | undefined;
    picked?: string | undefined;
    submit?: string | undefined;
    empty?: string | undefined;
    emptyBody?: string | undefined;
  };
}
/**
 * ADR-026 §6.9 B (K01-P7): lines prefilled on a create form with a parent.
 * `query` is a non-list query of the module under the view permission taking
 * `{ [parent.input]: uuid }` and returning `{ lines: { title, values }[] }`;
 * `input` is a `ref` field of the line, `quantityInput` an `int` one.
 */
export interface AdminLineInitial {
  query: string;
  input: string;
  quantityInput: string;
}
/**
 * ADR-026 §6.1: child lines edited inside a document form. Without `entity`
 * they are value lines (§6.7): no child table, positions instead of line ids,
 * `labels`/`hints`/`keys` instead of column labels.
 */
export interface AdminFormLines {
  input: string;
  entity?: string | undefined;
  parentColumn?: string | undefined;
  query: string;
  lineIdInput?: string | undefined;
  fields: readonly string[];
  bindings?: Readonly<Record<string, string>> | undefined;
  labels?: Readonly<Record<string, string>> | undefined;
  hints?: Readonly<Record<string, string>> | undefined;
  keys?: AdminValueLineKeys | undefined;
  min: number;
  max: number;
  picker?: AdminLinePicker | undefined;
  initial?: AdminLineInitial | undefined;
}
/** ADR-026 §6.7: lines without a child table. */
export const isValueLines = (lines: AdminFormLines) =>
  lines.entity === undefined;
export interface AdminFormDefinition {
  entity: string;
  command?: string | undefined;
  query?: string | undefined;
  fields?: readonly string[] | undefined;
  form?:
    | {
        mode: 'create' | 'edit' | 'action';
        key?: string | undefined;
        labelKey?: string | undefined;
        titleKey?: string | undefined;
        bodyKey?: string | undefined;
        tone?: 'danger' | undefined;
        placement?: 'menu' | undefined;
        doneKey?: string | undefined;
        prefill?: Readonly<Record<string, string>> | undefined;
        parent?: { input: string; entity: string } | undefined;
        availableWhen?: { field: string; in: readonly string[] } | undefined;
        bindings: Readonly<Record<string, string>>;
        labels?: Readonly<Record<string, string>> | undefined;
        hints?: Readonly<Record<string, string>> | undefined;
        idInput?: string | undefined;
        idOutput: string;
        lines?: AdminFormLines | undefined;
        quote?: string | undefined;
      }
    | undefined;
}
/** Problem path prefix of a form: `key` tells forms of one entity + mode apart. */
export const adminFormPath = (view: AdminFormDefinition) =>
  view.form
    ? `admin.views.form.${view.entity}.${view.form.mode}${view.form.key ? `.${view.form.key}` : ''}`
    : `admin.views.form.${view.entity}`;

/**
 * Returns `[path, detail]` problems for a form declared with ADR-019 metadata.
 * The caller decides how to report them; an empty list means valid.
 */
export function adminFormProblems(
  view: AdminFormDefinition,
  columns: Readonly<Record<string, AdminFormColumn>>,
  command: { input: z.ZodType; output: z.ZodType },
  query: { entity: string; fields: readonly string[] } | undefined,
  /** Inputs the admin fills itself: target and source of the edges opening an action form. */
  filled: ReadonlySet<string> = new Set(),
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  if (!form) return problems;
  const base = adminFormPath(view);
  const fields = view.fields ?? [];
  // ADR-026 §6.1: the line array is bound by `form.lines`, not by `fields`.
  const linesInput = form.lines?.input;
  // ADR-026 §6.3: the parent id is filled by the admin, never shown.
  const parentInput = form.parent?.input;
  const unbound = (name: string) =>
    name === linesInput || name === parentInput || filled.has(name);
  // ADR-026 §6.7, §6.8 E: only an action form may have no header field (a
  // value lines page, or a command that runs at once); create and edit
  // forms always have fields.
  const valueLines = form.lines !== undefined && isValueLines(form.lines);
  if (valueLines && form.mode !== 'action')
    problems.push([`${base}.lines`, 'value lines require action form']);
  if (!fields.length && form.mode !== 'action')
    problems.push([`${base}.fields`, 'form requires fields']);
  // ADR-026 §6.7, §6.8 D, §6.9 A: kept in the "…" menu; danger forms
  // already close it. A create form with a parent is a state-gated button too.
  if (form.placement !== undefined) {
    if (
      form.mode !== 'action' &&
      form.mode !== 'edit' &&
      form.parent === undefined
    )
      problems.push([
        `${base}.placement`,
        'requires action, edit or parent form',
      ]);
    else if (form.tone !== undefined)
      problems.push([`${base}.placement`, 'not with tone']);
  }
  const input = jsonObjectShape(command.input, 'input');
  const output = jsonObjectShape(command.output, 'output');
  const seenColumns = new Set<string>();
  const seenFields = new Set<string>();
  for (const field of fields) {
    const path = `${base}.bindings.${field}`;
    if (seenFields.has(field)) problems.push([path, 'duplicate field']);
    seenFields.add(field);
    // Reported once as an idInput problem below.
    if (form.mode !== 'create' && field === form.idInput) continue;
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
  for (const field of Object.keys(form.labels ?? {}))
    if (!fields.includes(field))
      problems.push([`${base}.labels.${field}`, 'unknown field']);
  for (const field of Object.keys(form.hints ?? {}))
    if (!fields.includes(field))
      problems.push([`${base}.hints.${field}`, 'unknown field']);
  /** A required, non-null top-level uuid input outside fields and bindings. */
  const hiddenId = (name: string) => {
    if (
      fields.includes(name) ||
      Object.hasOwn(form.bindings, name) ||
      !Object.hasOwn(input.properties, name) ||
      !input.required.has(name)
    )
      return false;
    const property = describeJsonProperty(input.properties[name]);
    return uuid(property) && !property.nullable;
  };
  if (form.parent !== undefined) {
    if (form.mode !== 'create')
      problems.push([`${base}.parent`, 'parent requires a create form']);
    else if (!hiddenId(form.parent.input))
      problems.push([`${base}.parent.input`, 'requires top-level uuid input']);
  }
  // ADR-026 §6.8 D, §6.9 A: an edit form hides its way in outside these
  // states too; a create form with a parent hides its button by the parent.
  if (
    form.availableWhen !== undefined &&
    form.mode !== 'action' &&
    form.mode !== 'edit' &&
    form.parent === undefined
  )
    problems.push([
      `${base}.availableWhen`,
      'requires an action, edit or parent form',
    ]);
  if (form.mode === 'create') {
    for (const required of input.required)
      if (!fields.includes(required) && !unbound(required))
        problems.push([
          `${base}.fields.${required}`,
          'required input not bound',
        ]);
    if (form.idInput !== undefined)
      problems.push([`${base}.idInput`, 'create forms take no id input']);
  } else {
    // ADR-026 §6.3: an action form sends every field and loads nothing.
    if (form.mode === 'edit')
      if (!query || query.entity !== view.entity)
        problems.push([`${base}.query`, 'edit requires query on entity']);
    const idInput = form.idInput;
    if (!idInput)
      problems.push([`${base}.idInput`, `${form.mode} requires idInput`]);
    else if (!hiddenId(idInput))
      problems.push([`${base}.idInput`, 'requires top-level uuid input']);
    for (const required of input.required)
      if (
        required !== idInput &&
        (form.mode === 'edit' || !fields.includes(required)) &&
        !unbound(required)
      )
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

/**
 * ADR-026 §6.3 (#310), `module-manifest.md` §3.7: `titleKey`, `bodyKey`,
 * `tone` and `prefill` of a command dialog. The source record is the one open
 * (action form) or the parent (form with `parent`). Copy keys are checked
 * against `copy/vi.md` outside the SDK.
 */
export function adminDialogProblems(
  view: AdminFormDefinition,
  command: { input: z.ZodType },
  context: {
    /** Columns of the source record's table; undefined when not in this module. */
    source: Readonly<Record<string, AdminFormColumn>> | undefined;
    /** Inputs the admin fills from the edges that open this action form. */
    filled?: ReadonlySet<string> | undefined;
    /** Whether a detail view of the source entity reads the column. */
    readByDetail: (column: string) => boolean;
  },
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  if (!form) return problems;
  const base = adminFormPath(view);
  const dialog = form.mode === 'action' || form.parent !== undefined;
  for (const key of ['titleKey', 'bodyKey', 'prefill'] as const)
    if (form[key] !== undefined && !dialog)
      problems.push([`${base}.${key}`, 'requires action or parent form']);
  if (form.tone !== undefined && form.mode !== 'action')
    problems.push([`${base}.tone`, 'requires action form']);
  if (form.tone === 'danger' && form.bodyKey === undefined)
    problems.push([`${base}.bodyKey`, 'danger tone requires bodyKey']);
  const prefill = form.prefill;
  if (!prefill || !dialog) return problems;
  if (!context.source) {
    problems.push([`${base}.prefill`, 'requires parent in this module']);
    return problems;
  }
  const fields = view.fields ?? [];
  // Inputs the admin fills itself are never shown, so never prefilled.
  const hidden = new Set([
    ...(form.idInput === undefined ? [] : [form.idInput]),
    ...(form.parent ? [form.parent.input] : []),
    ...(form.lines ? [form.lines.input] : []),
    ...(context.filled ?? []),
  ]);
  const input = jsonObjectShape(command.input, 'input');
  for (const [name, columnName] of Object.entries(prefill)) {
    const path = `${base}.prefill.${name}`;
    if (!fields.includes(name) || hidden.has(name)) {
      problems.push([path, 'requires a shown form field']);
      continue;
    }
    const column = context.source[columnName];
    if (!column) {
      problems.push([path, `unknown column ${columnName}`]);
      continue;
    }
    if (
      !isAdminFieldKind(column.kind) ||
      !compatibleWithKind(
        describeJsonProperty(input.properties[name]),
        column.kind,
        column.enumValues,
      )
    ) {
      problems.push([path, `input type incompatible with ${column.kind}`]);
      continue;
    }
    // The admin fills it from the record it already read, never a new request.
    if (!context.readByDetail(columnName))
      problems.push([path, 'requires a detail view reading the field']);
  }
  return problems;
}

export interface AdminFormField {
  input: string;
  field: string;
  kind: AdminFieldKind;
  labelKey?: string;
  hintKey?: string;
  required: boolean;
  nullable: boolean;
  maxLength?: number;
  enumValues?: string[];
  /** Whole number whose input declares a negative minimum (K01-S05). */
  signed?: true;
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
    const labelKey = form.labels?.[field] ?? column.labelKey;
    const hintKey = form.hints?.[field];
    return [
      {
        input: field,
        field: columnName,
        kind: column.kind,
        ...(labelKey ? { labelKey } : {}),
        ...(hintKey ? { hintKey } : {}),
        required: input.required.has(field),
        nullable: property.nullable,
        ...(property.maxLength !== undefined
          ? { maxLength: property.maxLength }
          : {}),
        ...(column.kind === 'int' &&
        property.minimum !== undefined &&
        property.minimum < 0 &&
        property.minimum > Number.MIN_SAFE_INTEGER
          ? { signed: true as const }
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

/** `{ properties, required }` of the object items of an array input, else undefined. */
export function arrayItemShape(
  value: unknown,
): (JsonObjectShape & { minItems?: number; maxItems?: number }) | undefined {
  const schema = record(value);
  if (!schema || schema.type !== 'array') return undefined;
  const items = record(schema.items);
  if (!items || items.type !== 'object') return undefined;
  return {
    properties: record(items.properties) ?? {},
    required: new Set(
      Array.isArray(items.required)
        ? items.required.filter((key): key is string => typeof key === 'string')
        : [],
    ),
    ...(typeof schema.minItems === 'number'
      ? { minItems: schema.minItems }
      : {}),
    ...(typeof schema.maxItems === 'number'
      ? { maxItems: schema.maxItems }
      : {}),
  };
}

/** Largest number of lines a form may hold (ADR-026 §6.1). */
export const adminLinesLimit = 100;

export interface AdminLinesContext {
  /** Columns of `lines.entity`, undefined when it is not a table of the module. */
  columns: Readonly<Record<string, AdminFormColumn>> | undefined;
  /** `lines.query` when it is a collection query of the module. */
  query:
    | {
        entity: string;
        fields: readonly string[];
        filters: readonly string[];
        list: boolean;
      }
    | undefined;
}

/** `min`/`max` of table and value lines (ADR-026 §6.1, §6.7). */
function linesCountProblems(
  base: string,
  lines: { min: number; max: number },
  problems: [string, string][],
) {
  if (!Number.isInteger(lines.min) || lines.min < 0)
    problems.push([`${base}.min`, 'requires integer >= 0']);
  if (
    !Number.isInteger(lines.max) ||
    lines.max < 1 ||
    lines.max > adminLinesLimit
  )
    problems.push([
      `${base}.max`,
      `requires integer 1..${String(adminLinesLimit)}`,
    ]);
  if (lines.min > lines.max) problems.push([`${base}.min`, 'exceeds max']);
}

/** The array-of-objects command input the lines edit, with its item limits. */
function linesInputShape(
  view: AdminFormDefinition,
  base: string,
  lines: { input: string; min: number; max: number },
  input: JsonObjectShape,
  problems: [string, string][],
) {
  if ((view.fields ?? []).includes(lines.input))
    problems.push([`${base}.input`, 'line input is not a header field']);
  const property = input.properties[lines.input];
  const items =
    property === undefined
      ? undefined
      : describeJsonProperty(property).nullable
        ? undefined
        : arrayItemShape(property);
  if (!items) {
    problems.push([`${base}.input`, 'requires array of objects input']);
    return undefined;
  }
  if (items.maxItems !== undefined && items.maxItems < lines.max)
    problems.push([`${base}.max`, 'exceeds input maxItems']);
  if (items.minItems !== undefined && items.minItems > lines.min)
    problems.push([`${base}.min`, 'below input minItems']);
  return items;
}

/**
 * ADR-026 §6.1: `form.lines` checks. Every line binding follows ADR-019 §3 like
 * a header binding; the parent column is a `ref` to the form entity the line
 * query filters on; elements are flat (no nested objects or arrays).
 */
export function adminLinesProblems(
  view: AdminFormDefinition,
  command: { input: z.ZodType },
  context: AdminLinesContext,
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  const declared = form?.lines;
  if (!form || !declared || isValueLines(declared)) return problems;
  const base = `${adminFormPath(view)}.lines`;
  for (const key of ['labels', 'hints', 'keys'] as const)
    if (declared[key] !== undefined)
      problems.push([`${base}.${key}`, 'not allowed on table lines']);
  const missing = (['parentColumn', 'lineIdInput', 'bindings'] as const).filter(
    (key) => declared[key] === undefined,
  );
  for (const key of missing) problems.push([`${base}.${key}`, 'required']);
  if (missing.length) return problems;
  const lines = {
    ...declared,
    entity: declared.entity ?? '',
    parentColumn: declared.parentColumn ?? '',
    lineIdInput: declared.lineIdInput ?? '',
    bindings: declared.bindings ?? {},
  };
  linesCountProblems(base, lines, problems);
  const input = jsonObjectShape(command.input, 'input');
  const items = linesInputShape(view, base, lines, input, problems);
  if (!items) return problems;
  if (form.mode === 'edit' && input.required.has(lines.input))
    problems.push([`${base}.input`, 'edit line input must be optional']);
  // Flat elements only: a nested object or array is a second level.
  for (const [name, value] of Object.entries(items.properties)) {
    const types = describeJsonProperty(value).types;
    if (types.has('object') || types.has('array'))
      problems.push([`${base}.fields.${name}`, 'nested line input']);
  }
  const lineId = items.properties[lines.lineIdInput];
  const describedId = describeJsonProperty(lineId);
  if (
    lineId === undefined ||
    items.required.has(lines.lineIdInput) ||
    !uuid(describedId) ||
    lines.fields.includes(lines.lineIdInput) ||
    Object.hasOwn(lines.bindings, lines.lineIdInput)
  )
    problems.push([`${base}.lineIdInput`, 'requires optional uuid element']);
  const columns = context.columns;
  if (!columns) {
    problems.push([`${base}.entity`, 'requires a table of the module']);
    return problems;
  }
  const parent = columns[lines.parentColumn];
  if (parent?.kind !== 'ref' || parent.ref !== view.entity)
    problems.push([`${base}.parentColumn`, `requires ref to ${view.entity}`]);
  const query = context.query;
  if (!query || query.entity !== lines.entity || !query.list)
    problems.push([`${base}.query`, 'requires list collection on entity']);
  else if (!query.filters.includes(lines.parentColumn))
    problems.push([`${base}.query`, `filters lack ${lines.parentColumn}`]);
  const seenColumns = new Set<string>();
  const seenFields = new Set<string>();
  if (!lines.fields.length) problems.push([`${base}.fields`, 'required']);
  for (const field of lines.fields) {
    const path = `${base}.bindings.${field}`;
    if (seenFields.has(field)) problems.push([path, 'duplicate field']);
    seenFields.add(field);
    const columnName = lines.bindings[field];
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
    if (column.derived) problems.push([path, `derived column ${columnName}`]);
    if (column.autoNumber)
      problems.push([path, `auto-number column ${columnName}`]);
    if (columnName === lines.parentColumn)
      problems.push([path, 'parent column is set by the command']);
    if (!isAdminFieldKind(column.kind)) {
      problems.push([path, `unsupported admin kind ${column.kind}`]);
      continue;
    }
    if (seenColumns.has(columnName))
      problems.push([path, `duplicate binding to ${columnName}`]);
    seenColumns.add(columnName);
    if (!Object.hasOwn(items.properties, field)) {
      problems.push([path, `unknown element property ${field}`]);
      continue;
    }
    if (
      !compatibleWithKind(
        describeJsonProperty(items.properties[field]),
        column.kind,
        column.enumValues,
      )
    )
      problems.push([path, `input type incompatible with ${column.kind}`]);
    if (query && !query.fields.includes(columnName))
      problems.push([path, `query fields lack ${columnName}`]);
  }
  for (const extra of Object.keys(lines.bindings))
    if (!lines.fields.includes(extra))
      problems.push([`${base}.bindings.${extra}`, 'binding without field']);
  for (const required of items.required)
    if (!lines.fields.includes(required))
      problems.push([`${base}.fields.${required}`, 'required input not bound']);
  return problems;
}

/** Whether a JSON Schema node is a plain (non-nullable unless allowed) string. */
const stringNode = (value: unknown, nullable: boolean) => {
  const property = describeJsonProperty(value);
  return (
    property.types.size === 1 &&
    property.types.has('string') &&
    (nullable || !property.nullable)
  );
};
const pickInputShape = 'input must be { q?, cursor?, limit? }';
const pickOutputShape =
  'output must be { items: { id, title, values }[], nextCursor }';

/**
 * ADR-026 §6.8 A, `module-manifest.md` §3.9: `lines.picker`. Table lines only;
 * `input` and `quantityInput` are a `ref` and an `int` field of the line; the
 * pick query is a non-list query of the module under the view permission with
 * the fixed shape. Copy keys are checked against `copy/vi.md` outside the SDK.
 */
export function adminPickerProblems(
  view: AdminFormDefinition & { permission: string },
  command: { input: z.ZodType },
  context: {
    /** Columns of `lines.entity`, undefined when not a table of the module. */
    columns: Readonly<Record<string, AdminFormColumn>> | undefined;
    query:
      | {
          permission: string;
          input: z.ZodType;
          output: z.ZodType;
          collection?: unknown;
        }
      | undefined;
  },
): [string, string][] {
  const problems: [string, string][] = [];
  const lines = view.form?.lines;
  const picker = lines?.picker;
  if (!lines || !picker) return problems;
  const linesPath = `${adminFormPath(view)}.lines`;
  if (isValueLines(lines)) {
    problems.push([`${linesPath}.picker`, 'requires table lines']);
    return problems;
  }
  const base = `${linesPath}.picker`;
  const items = arrayItemShape(
    jsonObjectShape(command.input, 'input').properties[lines.input],
  );
  const column = (field: string) => {
    const name = lines.bindings?.[field];
    return name === undefined ? undefined : context.columns?.[name];
  };
  if (
    !lines.fields.includes(picker.input) ||
    column(picker.input)?.kind !== 'ref'
  )
    problems.push([`${base}.input`, 'requires a ref field of the line']);
  const quantity = items?.properties[picker.quantityInput];
  const quantityType = describeJsonProperty(quantity).types;
  if (
    !lines.fields.includes(picker.quantityInput) ||
    picker.quantityInput === picker.input ||
    quantity === undefined ||
    quantityType.size !== 1 ||
    !quantityType.has('integer') ||
    column(picker.quantityInput)?.kind !== 'int'
  )
    problems.push([
      `${base}.quantityInput`,
      'requires an int field of the line',
    ]);
  const query = context.query;
  if (!query || query.collection !== undefined)
    problems.push([`${base}.query`, 'requires a query of the module']);
  else {
    if (query.permission !== view.permission)
      problems.push([
        `${base}.query`,
        `requires permission ${view.permission}`,
      ]);
    const input = jsonObjectShape(query.input, 'input');
    const allowed: Record<string, (value: unknown) => boolean> = {
      q: (value) => stringNode(value, false),
      cursor: (value) => stringNode(value, true),
      limit: (value) => {
        const types = describeJsonProperty(value).types;
        return types.size === 1 && types.has('integer');
      },
    };
    if (
      input.required.size > 0 ||
      Object.entries(input.properties).some(
        ([name, value]) => !allowed[name]?.(value),
      )
    )
      problems.push([`${base}.query`, pickInputShape]);
    const output = jsonObjectShape(query.output, 'output');
    const item = output.required.has('items')
      ? arrayItemShape(output.properties.items)
      : undefined;
    const values = item ? record(item.properties.values) : undefined;
    const id = item ? describeJsonProperty(item.properties.id) : undefined;
    if (
      !item ||
      !id ||
      !uuid(id) ||
      id.nullable ||
      !['id', 'title', 'values'].every((key) => item.required.has(key)) ||
      !stringNode(item.properties.title, false) ||
      values?.type !== 'object' ||
      !output.required.has('nextCursor') ||
      !stringNode(output.properties.nextCursor, true)
    )
      problems.push([`${base}.query`, pickOutputShape]);
    else {
      // Values declaring named properties must carry every shown field.
      const declared = record(values.properties);
      const lacks = (field: string) =>
        !!declared &&
        Object.keys(declared).length > 0 &&
        !Object.hasOwn(declared, field);
      for (const entry of picker.columns)
        if (lacks(entry.field))
          problems.push([
            `${base}.columns.${entry.field}`,
            `output values lack ${entry.field}`,
          ]);
      if (picker.status && lacks(picker.status.field))
        problems.push([
          `${base}.status.field`,
          `output values lack ${picker.status.field}`,
        ]);
    }
  }
  if (picker.columns.length > pickColumnsLimit)
    problems.push([`${base}.columns`, `at most ${String(pickColumnsLimit)}`]);
  const seen = new Set<string>();
  for (const entry of picker.columns) {
    const path = `${base}.columns.${entry.field}`;
    if (seen.has(entry.field)) problems.push([path, 'duplicate field']);
    seen.add(entry.field);
    if (!(pickColumnKinds as readonly string[]).includes(entry.kind))
      problems.push([path, `unknown kind ${entry.kind}`]);
  }
  if (picker.status) {
    const values = Object.entries(picker.status.values);
    if (!values.length) problems.push([`${base}.status.values`, 'required']);
    for (const [value, label] of values)
      if (!(pickStatusTones as readonly string[]).includes(label.tone))
        problems.push([
          `${base}.status.values.${value}`,
          `unknown tone ${label.tone}`,
        ]);
  }
  for (const key of ['title', 'hint', 'picked', 'submit'] as const)
    if (picker.keys[key] === undefined)
      problems.push([`${base}.keys.${key}`, 'required']);
  if (picker.keys.emptyBody !== undefined && picker.keys.empty === undefined)
    problems.push([`${base}.keys.emptyBody`, 'requires empty']);
  return problems;
}

/**
 * ADR-026 §6.9 B, `module-manifest.md` §3.10: `lines.initial` on a create
 * form with a parent. `input` and `quantityInput` are a `ref` and an `int`
 * field of the line; the query is a non-list query of the module under the
 * view permission taking exactly `{ [parent.input]: uuid }` and returning
 * `{ lines: { title, values }[] }`; `values` declaring properties carries
 * `initial.input`. A zero quantity stays a valid line element: the command
 * drops it. Copy keys are checked against `copy/vi.md` outside the SDK.
 */
export function adminInitialProblems(
  view: AdminFormDefinition & { permission: string },
  command: { input: z.ZodType },
  context: {
    /** Columns of `lines.entity`, undefined when not a table of the module. */
    columns: Readonly<Record<string, AdminFormColumn>> | undefined;
    query:
      | {
          permission: string;
          input: z.ZodType;
          output: z.ZodType;
          collection?: unknown;
        }
      | undefined;
  },
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  const lines = form?.lines;
  const initial = lines?.initial;
  if (!form || !lines || !initial) return problems;
  const linesPath = `${adminFormPath(view)}.lines`;
  if (isValueLines(lines)) {
    problems.push([`${linesPath}.initial`, 'requires table lines']);
    return problems;
  }
  const base = `${linesPath}.initial`;
  if (form.mode !== 'create' || form.parent === undefined) {
    problems.push([base, 'requires a parent create form']);
    return problems;
  }
  if (lines.picker !== undefined) {
    problems.push([base, 'not with picker']);
    return problems;
  }
  const items = arrayItemShape(
    jsonObjectShape(command.input, 'input').properties[lines.input],
  );
  const column = (field: string) => {
    const name = lines.bindings?.[field];
    return name === undefined ? undefined : context.columns?.[name];
  };
  if (
    !lines.fields.includes(initial.input) ||
    column(initial.input)?.kind !== 'ref'
  )
    problems.push([`${base}.input`, 'requires a ref field of the line']);
  const quantity = items?.properties[initial.quantityInput];
  const quantityType = describeJsonProperty(quantity).types;
  if (
    !lines.fields.includes(initial.quantityInput) ||
    initial.quantityInput === initial.input ||
    quantity === undefined ||
    quantityType.size !== 1 ||
    !quantityType.has('integer') ||
    column(initial.quantityInput)?.kind !== 'int'
  )
    problems.push([
      `${base}.quantityInput`,
      'requires an int field of the line',
    ]);
  const query = context.query;
  if (!query || query.collection !== undefined)
    problems.push([`${base}.query`, 'requires a query of the module']);
  else {
    if (query.permission !== view.permission)
      problems.push([
        `${base}.query`,
        `requires permission ${view.permission}`,
      ]);
    const parentInput = form.parent.input;
    const input = jsonObjectShape(query.input, 'input');
    const property = input.properties[parentInput];
    const described =
      property === undefined ? undefined : describeJsonProperty(property);
    if (
      Object.keys(input.properties).length !== 1 ||
      property === undefined ||
      described === undefined ||
      !input.required.has(parentInput) ||
      !uuid(described) ||
      described.nullable
    )
      problems.push([`${base}.query`, `input must be { ${parentInput} }`]);
    const output = jsonObjectShape(query.output, 'output');
    const linesNode = output.required.has('lines')
      ? arrayItemShape(output.properties.lines)
      : undefined;
    const values = linesNode ? record(linesNode.properties.values) : undefined;
    if (
      !linesNode ||
      !['title', 'values'].every((key) => linesNode.required.has(key)) ||
      !stringNode(linesNode.properties.title, false) ||
      values?.type !== 'object'
    )
      problems.push([
        `${base}.query`,
        'output must be { lines: { title, values }[] }',
      ]);
    else {
      const declared = record(values.properties);
      if (
        declared &&
        Object.keys(declared).length > 0 &&
        !Object.hasOwn(declared, initial.input)
      )
        problems.push([
          `${base}.query`,
          'output must be { lines: { title, values }[] }',
        ]);
    }
  }
  return problems;
}

/** ADR-026 §6.7: the two field kinds of a value line. */
export type AdminValueFieldKind = 'text' | 'text_list';
/**
 * Kind of a value line field from its JSON Schema: a plain string is `text`,
 * an array of plain strings `text_list`; anything else (enum, format, number,
 * boolean, object) has no kind.
 */
export function valueFieldKind(
  value: unknown,
): AdminValueFieldKind | undefined {
  const plain = (node: unknown) => {
    const property = describeJsonProperty(node);
    return (
      property.types.size === 1 &&
      property.types.has('string') &&
      property.format === undefined &&
      property.enumValues === undefined
    );
  };
  if (plain(value)) return 'text';
  const property = describeJsonProperty(value);
  const schema = record(value);
  if (
    property.types.size === 1 &&
    property.types.has('array') &&
    schema &&
    plain(schema.items)
  )
    return 'text_list';
  return undefined;
}
/** Value line keys that exist only with a `text_list` field. */
const listKeys = ['value', 'addValue', 'removeValue', 'savedHint'] as const;

/**
 * ADR-026 §6.7, `module-manifest.md` §3.8: lines without a child table. The
 * element is flat (text fields and at most one text_list); the first data
 * comes from a non-list query of the module, under the view permission, that
 * takes the id input and returns the same array. Copy keys are checked
 * against `copy/vi.md` outside the SDK.
 */
export function adminValueLinesProblems(
  view: AdminFormDefinition & { permission: string },
  command: { input: z.ZodType },
  query:
    | {
        permission: string;
        input: z.ZodType;
        output: z.ZodType;
        collection?: unknown;
      }
    | undefined,
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  const lines = form?.lines;
  if (!form || !lines || !isValueLines(lines)) return problems;
  const base = `${adminFormPath(view)}.lines`;
  for (const key of ['parentColumn', 'lineIdInput', 'bindings'] as const)
    if (lines[key] !== undefined)
      problems.push([`${base}.${key}`, 'not allowed on value lines']);
  linesCountProblems(base, lines, problems);
  const input = jsonObjectShape(command.input, 'input');
  const items = linesInputShape(view, base, lines, input, problems);
  const kinds = new Map<string, AdminValueFieldKind>();
  if (items) {
    if (!lines.fields.length) problems.push([`${base}.fields`, 'required']);
    const seen = new Set<string>();
    for (const field of lines.fields) {
      const path = `${base}.fields.${field}`;
      if (seen.has(field)) problems.push([path, 'duplicate field']);
      seen.add(field);
      if (!Object.hasOwn(items.properties, field)) {
        problems.push([path, 'unknown element property']);
        continue;
      }
      const kind = valueFieldKind(items.properties[field]);
      if (!kind) {
        problems.push([path, 'value lines take text or text_list']);
        continue;
      }
      if (kind === 'text_list' && [...kinds.values()].includes('text_list'))
        problems.push([path, 'one text_list per line']);
      kinds.set(field, kind);
    }
    for (const required of items.required)
      if (!lines.fields.includes(required))
        problems.push([
          `${base}.fields.${required}`,
          'required input not bound',
        ]);
  }
  for (const field of lines.fields)
    if (lines.labels?.[field] === undefined)
      problems.push([`${base}.labels.${field}`, 'required']);
  for (const key of ['labels', 'hints'] as const)
    for (const field of Object.keys(lines[key] ?? {}))
      if (!lines.fields.includes(field))
        problems.push([`${base}.${key}.${field}`, 'unknown field']);
  const keys = lines.keys ?? {};
  for (const key of ['line', 'add', 'remove'] as const)
    if (keys[key] === undefined)
      problems.push([`${base}.keys.${key}`, 'required']);
  const listed = [...kinds.values()].includes('text_list');
  for (const key of listKeys)
    if (listed && keys[key] === undefined)
      problems.push([`${base}.keys.${key}`, 'required']);
    else if (!listed && items && keys[key] !== undefined)
      problems.push([`${base}.keys.${key}`, 'requires text_list']);
  const path = `${base}.query`;
  if (!query || query.collection !== undefined) {
    problems.push([path, 'requires a query of the module']);
    return problems;
  }
  if (query.permission !== view.permission)
    problems.push([path, `requires permission ${view.permission}`]);
  const idInput = form.idInput;
  if (
    idInput !== undefined &&
    !Object.hasOwn(jsonObjectShape(query.input, 'input').properties, idInput)
  )
    problems.push([path, `input lacks ${idInput}`]);
  const output = jsonObjectShape(query.output, 'output');
  const loaded = output.required.has(lines.input)
    ? arrayItemShape(output.properties[lines.input])
    : undefined;
  if (!loaded) {
    problems.push([path, `output lacks ${lines.input}`]);
    return problems;
  }
  for (const [field, kind] of kinds)
    if (
      !Object.hasOwn(loaded.properties, field) ||
      valueFieldKind(loaded.properties[field]) !== kind
    )
      problems.push([`${path}.${field}`, 'type differs from command']);
  return problems;
}

/** ADR-026 §6.7: field metadata of value lines for the workspace schema. */
export interface AdminValueField {
  input: string;
  kind: AdminValueFieldKind;
  labelKey: string;
  hintKey?: string;
  required: boolean;
  maxLength?: number;
}
export function adminValueLineFields(
  view: AdminFormDefinition,
  command: { input: z.ZodType },
): AdminValueField[] {
  const lines = view.form?.lines;
  if (!lines || !isValueLines(lines)) return [];
  const items = arrayItemShape(
    jsonObjectShape(command.input, 'input').properties[lines.input],
  );
  if (!items) return [];
  return lines.fields.flatMap((field) => {
    const value = items.properties[field];
    const kind = valueFieldKind(value);
    if (!kind) return [];
    const property = describeJsonProperty(
      kind === 'text_list' ? record(value)?.items : value,
    );
    const hint = lines.hints?.[field];
    return [
      {
        input: field,
        kind,
        labelKey: lines.labels?.[field] ?? field,
        ...(hint ? { hintKey: hint } : {}),
        required: items.required.has(field),
        ...(property.maxLength !== undefined
          ? { maxLength: property.maxLength }
          : {}),
      },
    ];
  });
}

/** Properties of a JSON Schema object node, or undefined when it has none. */
const objectProperties = (value: unknown) => {
  const node = record(value);
  return node && node.type === 'object'
    ? (record(node.properties) ?? {})
    : undefined;
};

/**
 * ADR-026 §6.2: the quote query is a read of the same module, under the form's
 * view permission, taking the command's inputs and returning the fixed shape
 * `{ values, lines: [{ values, defaults? }], issues: [{ code, field }] }`.
 */
export function adminQuoteProblems(
  view: AdminFormDefinition & { permission: string },
  command: { input: z.ZodType },
  quote:
    | {
        name: string;
        permission: string;
        input: z.ZodType;
        output: z.ZodType;
        collection?: unknown;
      }
    | undefined,
  columns: {
    form: Readonly<Record<string, AdminFormColumn>>;
    lines: Readonly<Record<string, AdminFormColumn>> | undefined;
  },
): [string, string][] {
  const problems: [string, string][] = [];
  const form = view.form;
  if (!form?.quote) return problems;
  const path = `${adminFormPath(view)}.quote`;
  if (!quote || quote.collection !== undefined) {
    problems.push([path, 'requires a query of the module']);
    return problems;
  }
  if (quote.permission !== view.permission)
    problems.push([path, `requires permission ${view.permission}`]);
  const input = jsonObjectShape(quote.input, 'input');
  if (form.lines && !Object.hasOwn(input.properties, form.lines.input))
    problems.push([path, `input lacks ${form.lines.input}`]);
  // ADR-026 §6.7: the quote of an action form also takes the record id.
  if (form.mode !== 'create' && form.idInput)
    if (!Object.hasOwn(input.properties, form.idInput))
      problems.push([path, `input lacks ${form.idInput}`]);
  const output = jsonObjectShape(quote.output, 'output');
  for (const key of ['values', 'lines', 'issues'])
    if (!output.required.has(key))
      problems.push([path, `output requires ${key}`]);
  const values = objectProperties(output.properties.values);
  if (!values) problems.push([path, 'output values must be an object']);
  else
    for (const field of Object.keys(values))
      if (!columns.form[field])
        problems.push([`${path}.values.${field}`, 'unknown column']);
  const lineSchema = record(record(output.properties.lines)?.items);
  if (record(output.properties.lines)?.type !== 'array' || !lineSchema)
    problems.push([path, 'output lines must be an array']);
  else {
    const lineValues = objectProperties(record(lineSchema.properties)?.values);
    if (!lineValues) problems.push([path, 'line values must be an object']);
    else
      for (const field of Object.keys(lineValues))
        if (!columns.lines?.[field])
          problems.push([`${path}.lines.values.${field}`, 'unknown column']);
    const defaults = record(lineSchema.properties)?.defaults;
    if (defaults !== undefined) {
      const fields = objectProperties(defaults);
      if (!fields) problems.push([path, 'line defaults must be an object']);
      else
        for (const field of Object.keys(fields))
          if (
            !form.lines ||
            isValueLines(form.lines) ||
            !form.lines.fields.includes(field)
          )
            problems.push([
              `${path}.lines.defaults.${field}`,
              'unknown line field',
            ]);
    }
  }
  // ADR-026 §6.8 B: header values suggested to a create form. Edit and
  // action forms ignore them, so one quote serves both.
  const headerDefaults = record(output.properties.defaults);
  if (headerDefaults !== undefined) {
    const declared = objectProperties(headerDefaults);
    if (!declared) problems.push([path, 'output defaults must be an object']);
    else if (form.mode === 'create') {
      const shown = new Set(
        (view.fields ?? []).filter(
          (field) =>
            field !== form.parent?.input && field !== form.lines?.input,
        ),
      );
      const commandInput = jsonObjectShape(command.input, 'input');
      for (const [field, value] of Object.entries(declared)) {
        if (!shown.has(field)) {
          problems.push([`${path}.defaults.${field}`, 'unknown field']);
          continue;
        }
        const target = describeJsonProperty(commandInput.properties[field]);
        const suggested = describeJsonProperty(value);
        if (
          target.types.size !== suggested.types.size ||
          [...suggested.types].some((type) => !target.types.has(type)) ||
          target.format !== suggested.format ||
          (target.enumValues !== undefined &&
            suggested.enumValues === undefined) ||
          (suggested.enumValues ?? []).some(
            (option) => !(target.enumValues ?? []).includes(option),
          )
        )
          problems.push([
            `${path}.defaults.${field}`,
            'type differs from command',
          ]);
      }
    }
  }
  const issue = record(record(output.properties.issues)?.items);
  const issueFields = objectProperties(issue);
  if (
    record(output.properties.issues)?.type !== 'array' ||
    !issueFields ||
    !Object.hasOwn(issueFields, 'code') ||
    !Object.hasOwn(issueFields, 'field')
  )
    problems.push([path, 'output issues must be { code, field }[]']);
  // ADR-026 §6.7: optional preview sentences, copy keys chosen at run time.
  const notices = record(output.properties.notices);
  if (notices !== undefined) {
    const notice = objectProperties(notices.items);
    const params = notice ? record(notice.params) : undefined;
    const key = notice ? describeJsonProperty(notice.key) : undefined;
    if (
      notices.type !== 'array' ||
      !notice ||
      !key ||
      key.types.size !== 1 ||
      !key.types.has('string') ||
      Object.keys(notice).some((name) => name !== 'key' && name !== 'params') ||
      (notice.params !== undefined && params?.type !== 'object')
    )
      problems.push([path, 'output notices must be { key, params? }[]']);
  }
  return problems;
}

/** Element field metadata of `form.lines`, same shape as header fields. */
export function adminFormLineFields(
  view: AdminFormDefinition,
  columns: Readonly<
    Record<string, AdminFormColumn & { labelKey?: string | undefined }>
  >,
  command: { input: z.ZodType },
): AdminFormField[] {
  const lines = view.form?.lines;
  if (!lines || isValueLines(lines)) return [];
  const items = arrayItemShape(
    jsonObjectShape(command.input, 'input').properties[lines.input],
  );
  if (!items) return [];
  return lines.fields.flatMap((field) => {
    const columnName = lines.bindings?.[field] ?? '';
    const column = columns[columnName];
    if (!column || !isAdminFieldKind(column.kind)) return [];
    const property = describeJsonProperty(items.properties[field]);
    return [
      {
        input: field,
        field: columnName,
        kind: column.kind,
        ...(column.labelKey ? { labelKey: column.labelKey } : {}),
        required: items.required.has(field),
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

/** Top-level input names the quote query takes (ADR-026 §6.2). */
export function adminQuoteInputs(quote: { input: z.ZodType }): string[] {
  return Object.keys(jsonObjectShape(quote.input, 'input').properties);
}

/** Column names the quote output fills: header `values` and line `values`. */
export function adminQuoteColumns(quote: { output: z.ZodType }): {
  values: string[];
  lineValues: string[];
} {
  const output = jsonObjectShape(quote.output, 'output');
  const line = record(record(output.properties.lines)?.items);
  return {
    values: Object.keys(objectProperties(output.properties.values) ?? {}),
    lineValues: Object.keys(
      objectProperties(record(line?.properties)?.values) ?? {},
    ),
  };
}
