import {
  adminContract,
  canonical,
  customTables,
  relationTargets,
  type Json,
  type JsonObject,
  type ManifestSnapshot,
} from './snapshot.js';
import { compareVersions } from './semver.js';
import { z } from 'zod';
import {
  customFilterSchema,
  customSortFieldSchema,
} from '../../sdk/src/collection-schema.js';
import { customRelationRefs } from '../../sdk/src/query.js';

type Change = 'none' | 'minor' | 'major';
const collections = [
  'commands',
  'queries',
  'events',
  'permissions',
  'operationAdapters',
] as const;
// Only callable declarations get schema-aware comparison (ADR-016 §5,
// ADR-019 §6). Events, permissions and adapters stay exact: any difference
// other than a top-level labelKey is breaking.
const operations = new Set<string>(['commands', 'queries']);
const rank: Record<Change, number> = { none: 0, minor: 1, major: 2 };
const highest = (a: Change, b: Change): Change => (rank[b] > rank[a] ? b : a);
const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (a: Json | undefined, b: Json | undefined) =>
  canonical(a) === canonical(b);
const without = (value: JsonObject, ...fields: string[]) =>
  Object.fromEntries(
    Object.entries(value).filter(([field]) => !fields.includes(field)),
  );
const stringSet = (value: Json | undefined) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? new Set(value)
    : undefined;
const equalSets = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((item) => b.has(item));
// `z.never().optional()`: a property that accepts no value yet.
const neverSchema = canonical({ not: {} });
// Schema positions generated from `collection.namedFilters`, mapped to the
// enum values the current named filter additions may add there.
type EnumAllowance = ReadonlyMap<string, ReadonlySet<string>>;
const namedFilterInput = '/properties/namedFilter';
const matchesOutput = '/properties/items/items/properties/matches/items';
// ADR-009 §9, ADR-024 §3: a collection may add `fields` and `sorts`; the
// generated `select` and `sort.field` enums grow by exactly those additions.
const selectInput = '/properties/select/items';
const sortInput = '/properties/sort/properties/field';
const additive = ['fields', 'sorts'] as const;

/** Compare JSON Schema nodes: only optional additions are compatible. */
function schemaChange(
  before: Json | undefined,
  after: Json | undefined,
  allowance: EnumAllowance,
  path = '',
): Change {
  if (same(before, after)) return 'none';
  if (!isObject(before) || !isObject(after)) return 'major';
  let change: Change = 'none';
  const keywords = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const keyword of keywords) {
    if (keyword === 'properties' || keyword === 'items') continue;
    const previous = before[keyword],
      current = after[keyword];
    if (same(previous, current)) continue;
    if (keyword === 'required') {
      const a = stringSet(previous),
        b = stringSet(current);
      if (a && b && equalSets(a, b)) continue;
      return 'major';
    }
    const allowed = keyword === 'enum' ? allowance.get(path) : undefined;
    const a = stringSet(previous),
      b = stringSet(current);
    if (!allowed || !a || !b || [...a].some((value) => !b.has(value)))
      return 'major';
    const added = new Set([...b].filter((value) => !a.has(value)));
    if (!equalSets(added, allowed)) return 'major';
    if (added.size) change = 'minor';
  }
  if (
    Object.hasOwn(before, 'properties') !== Object.hasOwn(after, 'properties')
  )
    return 'major';
  if (isObject(before.properties) && isObject(after.properties)) {
    const required = stringSet(after.required) ?? new Set<string>();
    const previousRequired = stringSet(before.required) ?? new Set<string>();
    for (const [name, schema] of Object.entries(before.properties)) {
      const replacement = after.properties[name];
      if (replacement === undefined) return 'major';
      if (canonical(schema) === neverSchema && !previousRequired.has(name)) {
        if (!same(schema, replacement)) change = highest(change, 'minor');
        continue;
      }
      change = highest(
        change,
        schemaChange(
          schema,
          replacement,
          allowance,
          `${path}/properties/${name}`,
        ),
      );
      if (change === 'major') return change;
    }
    for (const name of Object.keys(after.properties)) {
      if (Object.hasOwn(before.properties, name)) continue;
      if (required.has(name)) return 'major';
      change = highest(change, 'minor');
    }
  } else if (!same(before.properties, after.properties)) return 'major';
  if (Object.hasOwn(before, 'items') !== Object.hasOwn(after, 'items'))
    return 'major';
  if (isObject(before.items) && isObject(after.items))
    change = highest(
      change,
      schemaChange(before.items, after.items, allowance, `${path}/items`),
    );
  else if (!same(before.items, after.items)) return 'major';
  return change;
}

// ADR-021 §5, ADR-025 §7.1: a list on a table declaring `custom` accepts
// `custom.<key>` in `filter` (as `additionalProperties`) and `sort.field` (as
// a second `anyOf` branch). Both are generated, exact fragments.
/** A generated fragment as it appears nested in a snapshot (no `$schema`). */
const fragment = (schema: z.ZodType) => {
  const json: Record<string, unknown> = {
    ...z.toJSONSchema(schema, { io: 'input' }),
  };
  delete json.$schema;
  return canonical(json);
};
/** The exact generated fragments a custom list's input must carry. */
export const customInputFragments = {
  filter: fragment(customFilterSchema),
  sort: fragment(customSortFieldSchema),
};
const customFilterJson = customInputFragments.filter;
const customSortJson = customInputFragments.sort;
/**
 * The input schema without its generated custom-field fragments, and whether
 * it had them. Gaining them is an addition; losing them breaks callers.
 */
function withoutCustomInput(input: Json | undefined): {
  input: Json | undefined;
  custom: boolean;
} {
  const properties =
    isObject(input) && isObject(input.properties) ? input.properties : {};
  const { filter, sort } = properties;
  const sortProperties =
    isObject(sort) && isObject(sort.properties) ? sort.properties : {};
  const field = sortProperties.field;
  const branches =
    isObject(field) && Array.isArray(field.anyOf) ? field.anyOf : [];
  const [declared, custom] = branches;
  if (
    !isObject(input) ||
    !isObject(filter) ||
    !isObject(sort) ||
    branches.length !== 2 ||
    declared === undefined ||
    canonical(filter.additionalProperties) !== customFilterJson ||
    canonical(custom) !== customSortJson
  )
    return { input, custom: false };
  return {
    custom: true,
    input: {
      ...input,
      properties: {
        ...properties,
        filter: { ...filter, additionalProperties: false },
        sort: {
          ...sort,
          properties: { ...sortProperties, field: declared },
        },
      },
    },
  };
}

/** A quote query declaration without the optional header `defaults` output. */
function withoutQuoteDefaults(declaration: JsonObject): JsonObject {
  const output = declaration.output;
  if (
    !isObject(output) ||
    !isObject(output.properties) ||
    !Object.hasOwn(output.properties, 'defaults') ||
    stringSet(output.required)?.has('defaults')
  )
    return declaration;
  return {
    ...declaration,
    output: {
      ...output,
      properties: without(output.properties, 'defaults'),
    },
  };
}

// ADR-025 §3.5: a list on a table declaring `custom` names Relation targets
// in `refs['custom.<key>']` (as `additionalProperties` of `refs`).
const customRefsJson = fragment(customRelationRefs);
/**
 * The output schema without the generated Relation `refs` fragment, and
 * whether it had it. Gaining it is an addition; losing it breaks readers.
 */
function withoutCustomRefs(output: Json | undefined): {
  output: Json | undefined;
  custom: boolean;
} {
  const items =
    isObject(output) && isObject(output.properties)
      ? output.properties.items
      : undefined;
  const item = isObject(items) && isObject(items.items) ? items.items : {};
  const properties = isObject(item.properties) ? item.properties : {};
  const refs = properties.refs;
  if (
    !isObject(output) ||
    !isObject(output.properties) ||
    !isObject(items) ||
    !isObject(refs) ||
    canonical(refs.additionalProperties) !== customRefsJson
  )
    return { output, custom: false };
  return {
    custom: true,
    output: {
      ...output,
      properties: {
        ...output.properties,
        items: {
          ...items,
          items: {
            ...item,
            properties: {
              ...properties,
              refs: { ...refs, additionalProperties: false },
            },
          },
        },
      },
    },
  };
}

/** The `defaults` output schema stripped by `withoutQuoteDefaults`, if any. */
const declaredDefaults = (declared: JsonObject, stripped: JsonObject) =>
  declared === stripped ||
  !isObject(declared.output) ||
  !isObject(declared.output.properties)
    ? undefined
    : declared.output.properties.defaults;
/** Command/query declaration: exact policy, additive collection and schemas. */
function operationChange(before: JsonObject, after: JsonObject): Change {
  const policy = ['input', 'output', 'collection', 'labelKey'];
  if (!same(without(before, ...policy), without(after, ...policy)))
    return 'major';
  let change: Change = 'none';
  let filters: { input: Set<string>; output: Set<string> } = {
    input: new Set(),
    output: new Set(),
  };
  const additions = new Map<string, Set<string>>(
    additive.map((key) => [key, new Set()]),
  );
  if (before.collection !== undefined || after.collection !== undefined) {
    const previous = before.collection,
      current = after.collection;
    if (!isObject(previous) || !isObject(current)) return 'major';
    if (
      !same(
        without(previous, 'namedFilters', ...additive),
        without(current, 'namedFilters', ...additive),
      )
    )
      return 'major';
    for (const key of additive) {
      if (same(previous[key], current[key])) continue;
      const kept = stringSet(previous[key] ?? []),
        next = stringSet(current[key] ?? []);
      if (!kept || !next || [...kept].some((field) => !next.has(field)))
        return 'major';
      const added = [...next].filter((field) => !kept.has(field));
      // A reorder alone is not an addition; position carries no contract.
      if (added.length) change = 'minor';
      additions.set(key, new Set(added));
    }
    const previousFilters = previous.namedFilters ?? {},
      currentFilters = current.namedFilters ?? {};
    if (!isObject(previousFilters) || !isObject(currentFilters)) return 'major';
    for (const [key, filter] of Object.entries(previousFilters)) {
      const replacement = currentFilters[key];
      if (
        !isObject(filter) ||
        !isObject(replacement) ||
        !same(without(filter, 'labelKey'), without(replacement, 'labelKey'))
      )
        return 'major';
    }
    const added = Object.entries(currentFilters).filter(
      ([key]) => !Object.hasOwn(previousFilters, key),
    );
    if (added.length) change = highest(change, 'minor');
    filters = {
      input: new Set(added.map(([key]) => key)),
      output: new Set(
        added
          .filter(([, filter]) => isObject(filter) && filter.markRows === true)
          .map(([key]) => key),
      ),
    };
  }
  const previousInput = withoutCustomInput(before.input),
    currentInput = withoutCustomInput(after.input);
  if (previousInput.custom && !currentInput.custom) return 'major';
  if (currentInput.custom && !previousInput.custom)
    change = highest(change, 'minor');
  change = highest(
    change,
    schemaChange(
      previousInput.input,
      currentInput.input,
      new Map([
        [namedFilterInput, filters.input],
        [selectInput, additions.get('fields') ?? new Set<string>()],
        [sortInput, additions.get('sorts') ?? new Set<string>()],
      ]),
    ),
  );
  if (change === 'major') return change;
  const previousOutput = withoutCustomRefs(before.output),
    currentOutput = withoutCustomRefs(after.output);
  if (previousOutput.custom && !currentOutput.custom) return 'major';
  if (currentOutput.custom && !previousOutput.custom)
    change = highest(change, 'minor');
  return highest(
    change,
    schemaChange(
      previousOutput.output,
      currentOutput.output,
      new Map([[matchesOutput, filters.output]]),
    ),
  );
}

/** Entries keyed by identity; a duplicate key is a validator bypass. */
function keyed(
  value: Json | undefined,
  part: string,
  key: (entry: JsonObject) => string | undefined,
): Map<string, JsonObject> | undefined {
  if (value === undefined) return new Map();
  if (!Array.isArray(value)) return undefined;
  const result = new Map<string, JsonObject>();
  for (const entry of value) {
    if (!isObject(entry)) return undefined;
    const name = key(entry);
    if (name === undefined) throw new Error(`Unnamed contract ${part}`);
    if (result.has(name)) throw new Error(`Duplicate contract ${part} ${name}`);
    result.set(name, entry);
  }
  return result;
}
const text = (value: Json | undefined) =>
  typeof value === 'string' ? value : undefined;
const pair = (from: Json | undefined, to: Json | undefined) => {
  const a = text(from),
    b = text(to);
  return a === undefined || b === undefined ? undefined : `${a}\u0000${b}`;
};
/** Every entry of `before` is still in `after` with the same value. */
const keeps = (before: JsonObject, after: JsonObject) =>
  Object.entries(before).every(
    ([key, value]) => Object.hasOwn(after, key) && same(value, after[key]),
  );

/** A state machine a board moves with keeps its target and every edge (§6.1). */
function machineBreaks(before: Json, after: Json | undefined): boolean {
  if (!isObject(before) || !isObject(after)) return !same(before, after);
  if (!same(without(before, 'transitions'), without(after, 'transitions')))
    return true;
  const edge = (entry: JsonObject) => pair(entry.from, entry.to);
  const previous = keyed(before.transitions, 'transition', edge),
    current = keyed(after.transitions, 'transition', edge);
  if (!previous || !current)
    return !same(before.transitions, after.transitions);
  // Any change to an existing edge, `optional` included, breaks callers.
  return [...previous].some(
    ([name, transition]) => !same(transition, current.get(name)),
  );
}

/**
 * ADR-026 §6.6: lines keep input, entity, parent column, line id, query, `min`
 * and every bound field; only new bound fields and a larger `max` are additions.
 */
function linesBreak(before: Json | undefined, after: Json | undefined) {
  if (before === undefined) return after !== undefined;
  if (!isObject(before) || !isObject(after)) return true;
  if (before.entity === undefined) return valueLinesBreak(before, after);
  const target = (lines: JsonObject) =>
    without(lines, 'fields', 'bindings', 'max', 'picker', 'initial');
  if (!same(target(before), target(after))) return true;
  if (pickerBreaks(before.picker, after.picker)) return true;
  if (initialBreaks(before.initial, after.initial)) return true;
  if (
    typeof before.max !== 'number' ||
    typeof after.max !== 'number' ||
    after.max < before.max
  )
    return true;
  return fieldsBreak(before, after);
}

/**
 * ADR-026 §6.6 "Chọn hàng": adding a picker and changing its columns, status
 * or keys (display) are additions; removing it or changing `input`,
 * `quantityInput` or `query` breaks.
 */
function pickerBreaks(before: Json | undefined, after: Json | undefined) {
  if (before === undefined) return false;
  if (!isObject(before) || !isObject(after)) return true;
  return ['input', 'quantityInput', 'query'].some(
    (key) => !same(before[key], after[key]),
  );
}

/**
 * ADR-026 §6.6 "Form có cha và form tạo": adding `initial` (on a new form or
 * an existing one) is an addition; removing it or changing `query`, `input`
 * or `quantityInput` breaks.
 */
function initialBreaks(before: Json | undefined, after: Json | undefined) {
  if (before === undefined) return false;
  if (!isObject(before) || !isObject(after)) return true;
  return ['query', 'input', 'quantityInput'].some(
    (key) => !same(before[key], after[key]),
  );
}

/**
 * ADR-026 §6.6 "Dòng giá trị": value lines keep input, query, `min` and every
 * field; labels, hints and keys are copy; a new field and a larger `max` are
 * additions. A field's type lives in the command input, compared there.
 */
function valueLinesBreak(before: JsonObject, after: JsonObject) {
  const target = (lines: JsonObject) =>
    without(lines, 'fields', 'max', 'labels', 'hints', 'keys');
  if (!same(target(before), target(after))) return true;
  if (
    typeof before.max !== 'number' ||
    typeof after.max !== 'number' ||
    after.max < before.max
  )
    return true;
  const fields = stringSet(before.fields),
    nextFields = stringSet(after.fields);
  if (!fields || !nextFields) return !same(before.fields, after.fields);
  return [...fields].some((field) => !nextFields.has(field));
}

/** Fields keep their bindings; a new field comes with its own binding. */
function fieldsBreak(before: JsonObject, after: JsonObject): boolean {
  const fields = stringSet(before.fields),
    nextFields = stringSet(after.fields),
    bindings = before.bindings,
    nextBindings = after.bindings;
  if (!fields || !nextFields || !isObject(bindings) || !isObject(nextBindings))
    return !same(before.fields, after.fields) || !same(bindings, nextBindings);
  if ([...fields].some((field) => !nextFields.has(field))) return true;
  if (!keeps(bindings, nextBindings)) return true;
  // Only a new field together with its own binding is an addition.
  return !equalSets(
    new Set([...nextFields].filter((field) => !fields.has(field))),
    new Set(
      Object.keys(nextBindings).filter(
        (field) => !Object.hasOwn(bindings, field),
      ),
    ),
  );
}

/** A form keeps its target, its fields and their bindings; new fields come bound. */
function formBreaks(
  before: JsonObject,
  after: JsonObject | undefined,
): boolean {
  if (!after) return true;
  // A label is copy, not contract; `parent` stays in the target (§6.6).
  // Dialog title, sentence, tone and first values (#310) are display only:
  // adding, changing or removing them never breaks a caller.
  const target = (form: JsonObject) =>
    without(
      form,
      'fields',
      'bindings',
      'lines',
      'quote',
      'availableWhen',
      'labelKey',
      'titleKey',
      // ADR-026 §6.6: per-form field labels are copy, like `titleKey`.
      'labels',
      // K01-S07: per-form field hints are copy too.
      'hints',
      'bodyKey',
      'tone',
      'prefill',
      // ADR-026 §6.7: where the button sits is display only.
      'placement',
      // ADR-026 §6.8 C: the toast sentence is display only.
      'doneKey',
    );
  if (!same(target(before), target(after))) return true;
  // ADR-026 §6.6: adding `quote` or `availableWhen` is minor; changing or
  // removing one that was there breaks. §6.8 D: on an edit form
  // `availableWhen` only tidies the page, so any change is minor; §6.9 A:
  // the same holds for a create form opened from a parent record.
  const stateGated =
    before.mode === 'edit' ||
    (before.mode === 'create' && before.parent !== undefined);
  for (const key of ['quote', 'availableWhen'])
    if (
      before[key] !== undefined &&
      !(key === 'availableWhen' && stateGated) &&
      !same(before[key], after[key])
    )
      return true;
  if (linesBreak(before.lines, after.lines)) return true;
  // ADR-026 §6.6, §6.8 E: an action form without lines that drops every
  // field runs at once instead of opening a dialog; the command is unchanged.
  if (
    before.mode === 'action' &&
    before.lines === undefined &&
    after.lines === undefined &&
    Array.isArray(after.fields) &&
    after.fields.length === 0
  )
    return false;
  return fieldsBreak(before, after);
}

/**
 * ADR-019 §6.1: only the listed additions (and any icon change) are minor;
 * every other difference in the admin part of the contract is major.
 */
export function adminChange(before: JsonObject, after: JsonObject): Change {
  if (same(before, after)) return 'none';
  const breaks = Object.entries(before).some(([key, previous]) => {
    const current = after[key];
    switch (key) {
      case 'icon':
        return false;
      case 'stateMachines': {
        // A machine leaving the contract (no board moves with it) breaks.
        const machines = current ?? {};
        if (!isObject(previous) || !isObject(machines))
          return !same(previous, current);
        return Object.entries(previous).some(([name, machine]) =>
          machineBreaks(machine, machines[name]),
        );
      }
      case 'boards':
      case 'lists': {
        // Compared as a set: changing a board or a list (ADR-024 §2) removes
        // the old one; a new one is an addition.
        const boards = current ?? [];
        if (!Array.isArray(previous) || !Array.isArray(boards))
          return !same(previous, current);
        const kept = new Set(boards.map((board) => canonical(board)));
        return previous.some((board) => !kept.has(canonical(board)));
      }
      case 'forms': {
        const form = (entry: JsonObject) => {
          const entity = text(entry.entity),
            mode = text(entry.mode),
            key = text(entry.key);
          // ADR-026 §6.4: forms without `key` keep their ADR-019 identity.
          return entity === undefined || mode === undefined
            ? undefined
            : `${entity}:${mode}${key === undefined ? '' : `:${key}`}`;
        };
        const forms = keyed(previous, 'form', form),
          replacements = keyed(current, 'form', form);
        if (!forms || !replacements) return !same(previous, current);
        return [...forms].some(([name, declaration]) =>
          formBreaks(declaration, replacements.get(name)),
        );
      }
      case 'referenceQueries': {
        const queries = current ?? {};
        if (!isObject(previous) || !isObject(queries))
          return !same(previous, current);
        return !keeps(previous, queries);
      }
      default:
        // Keys added to the hashed projection later: existing ones are exact.
        return !same(previous, current);
    }
  });
  return breaks ? 'major' : 'minor';
}

/** Compare named declarations, not array positions or executable source code. */
export function contractChange(
  previous: ManifestSnapshot,
  current: ManifestSnapshot,
): Change {
  // Installed workspaces retain their dependency set. A new requirement can
  // disable them even when the callable contract hash is unchanged. Treat a
  // changed range conservatively: compatibility has not been proven for the
  // versions accepted by the installed snapshot. Dropping a requirement is safe.
  const dependencies = (snapshot: ManifestSnapshot) => {
    const value = snapshot.manifest.dependsOn;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {};
  };
  const beforeDependencies = dependencies(previous);
  if (
    Object.entries(dependencies(current)).some(
      ([id, range]) => beforeDependencies[id] !== range,
    )
  )
    return 'major';
  if (previous.contractHash === current.contractHash) return 'none';
  let change: Change = 'none';
  // ADR-026 §6.6, §6.8 B: adding or removing the header `defaults` of a
  // form's quote output is minor; the rest of the quote is compared as usual.
  const previousForms = adminContract(previous.manifest).forms;
  const quotes = new Set(
    (Array.isArray(previousForms) ? previousForms : []).flatMap((form) =>
      isObject(form) && typeof form.quote === 'string' ? [form.quote] : [],
    ),
  );
  for (const key of collections) {
    const entries = (snapshot: ManifestSnapshot) => {
      const value = snapshot.manifest[key];
      return new Map(
        (Array.isArray(value) ? value : []).map((entry) => {
          if (!isObject(entry))
            throw new Error(`Invalid contract collection ${key}`);
          const name = entry.name ?? entry.type ?? entry.key ?? entry.id;
          if (typeof name !== 'string')
            throw new Error(`Unnamed contract ${key}`);
          return [name, entry] as const;
        }),
      );
    };
    const before = entries(previous),
      after = entries(current);
    if ([...after.keys()].some((name) => !before.has(name)))
      change = highest(change, 'minor');
    for (const [name, declared] of before) {
      const replaced = after.get(name);
      if (!replaced) return 'major';
      const quote = key === 'queries' && quotes.has(name);
      const declaration = quote ? withoutQuoteDefaults(declared) : declared;
      const replacement = quote ? withoutQuoteDefaults(replaced) : replaced;
      // Added, removed or reshaped `defaults`: suggestions only, minor.
      if (
        quote &&
        (!same(declaration, declared) || !same(replacement, replaced)) &&
        !same(
          declaredDefaults(declared, declaration),
          declaredDefaults(replaced, replacement),
        )
      )
        change = highest(change, 'minor');
      change = highest(
        change,
        operations.has(key)
          ? operationChange(declaration, replacement)
          : // Labels are presentation metadata, not permission policy.
            same(
                without(declaration, 'labelKey'),
                without(replacement, 'labelKey'),
              )
            ? 'none'
            : 'major',
      );
      if (change === 'major') return change;
    }
  }
  // ADR-021 §3: workspace fields depend on a table accepting them, so
  // withdrawing `custom` is breaking and adding it is an addition.
  const customBefore = new Set(customTables(previous.manifest));
  const customAfter = new Set(customTables(current.manifest));
  if ([...customBefore].some((table) => !customAfter.has(table)))
    return 'major';
  if ([...customAfter].some((table) => !customBefore.has(table)))
    change = highest(change, 'minor');
  // ADR-025 §3.1: workspace Relation values point at these tables, so
  // withdrawing one (or changing its reference check) is breaking.
  const targetsBefore = new Set(relationTargets(previous.manifest));
  const targetsAfter = new Set(relationTargets(current.manifest));
  if ([...targetsBefore].some((target) => !targetsAfter.has(target)))
    return 'major';
  if ([...targetsAfter].some((target) => !targetsBefore.has(target)))
    change = highest(change, 'minor');
  return highest(
    change,
    adminChange(
      adminContract(previous.manifest),
      adminContract(current.manifest),
    ),
  );
}

export function checkContractRelease(
  previous: ManifestSnapshot,
  current: ManifestSnapshot | undefined,
  changelog: string,
): string[] {
  const edge = `${previous.kind}/${previous.id}@${previous.version}`;
  if (!current) return [`${edge}: removed manifest`];
  if (previous.manifestHash === current.manifestHash) return [];
  const errors: string[] = [];
  const [oldMajor = 0, oldMinor = 0] = previous.version.split('.').map(Number);
  const [major = 0, minor = 0] = current.version.split('.').map(Number);
  const change = contractChange(previous, current);
  if (compareVersions(current.version, previous.version) <= 0)
    errors.push(`${edge}: snapshot changed without version increase`);
  if (change === 'major' && major <= oldMajor)
    errors.push(`${edge}: breaking contract requires major`);
  if (
    change === 'minor' &&
    !(major > oldMajor || (major === oldMajor && minor > oldMinor))
  )
    errors.push(`${edge}: added contract requires minor`);
  // Require a version section with an actual release note, not a bare version string.
  const section = changelog
    .split(/^##\s+/m)
    .find((part) =>
      new RegExp(
        `^\\[?${current.version.replaceAll('.', '\\.')}\\]?(?:\\s|$)`,
      ).test(part),
    );
  if (
    !section ||
    !section
      .split('\n')
      .slice(1)
      .some((line) => line.trim() && !line.startsWith('#'))
  )
    errors.push(`${edge}: missing CHANGELOG.md notes for ${current.version}`);
  return errors;
}
