import { z } from 'zod';
import { isRegisteredCommand, type Source } from './command.js';
import {
  bindCollectionOutput,
  isRegisteredQuery,
  type CollectionDefinition,
} from './query.js';
import type { SubscriberContext } from './subscriber.js';
import {
  collectionInputSchema,
  filterOperators,
  isListCollection,
  sortableKinds,
} from './collection-schema.js';
import {
  adminFormPath,
  adminFormProblems,
  adminLinesLimit,
  adminLinesProblems,
  adminValueLinesProblems,
  adminPickerProblems,
  adminInitialProblems,
  adminDialogProblems,
  adminQuoteProblems,
  isAdminFieldKind,
} from './admin-form.js';
import {
  boardColumnLimit,
  movingMachineName,
  stateMachineProblems,
  stateMachineSchema,
} from './state-machine.js';
import {
  permissionDeclarationSchema,
  permissionKeySchema,
  validatePermissionManifest,
} from './permission.js';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/);
// Command input/output property names may be camelCase (ADR-019 §3); top level only.
const inputName = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const text = z.string().min(1);
const name = permissionKeySchema;
/** KI8: docs/design/components/icons.md, “Khung và ứng dụng”. */
export const moduleIconNames = [
  'house',
  'layout-grid',
  'package',
  'users',
  'contact-round',
  'list-checks',
  'history',
  'settings',
  'monitor-smartphone',
  'file-pen-line',
  'shopping-bag',
  'receipt',
  'warehouse',
] as const;
export type ModuleIconName = (typeof moduleIconNames)[number];

export const moduleVersionSchema = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/,
  );
// Validate range syntax here; dependency resolution belongs to S02 planning.
const partialVersion =
  /^(?:0|[1-9]\d*|[xX*])(?:\.(?:0|[1-9]\d*|[xX*])){0,2}(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
export const moduleVersionRangeSchema = z
  .string()
  .min(1)
  .refine(
    (value) =>
      value.split('||').every((branch) => {
        const part = branch.trim();
        if (!part) return false;
        const endpoints = part.split(/\s+-\s+/);
        if (endpoints.length === 2)
          return endpoints.every((version) => partialVersion.test(version));
        return part
          .split(/\s+/)
          .every((comparator) =>
            partialVersion.test(
              comparator.replace(/^(?:<=|>=|<|>|=|~|\^)/, ''),
            ),
          );
      }),
    'Invalid dependency version range',
  );
const schema = z.instanceof(z.ZodType);
export interface ModuleCommand {
  readonly name: string;
  readonly permission: string;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
  readonly sources: readonly Source['kind'][];
  readonly visibility: 'public' | 'internal';
  readonly agent: 'propose' | 'forbidden';
  readonly risk: 'write' | 'external';
  readonly emits: readonly string[];
  readonly inverse:
    | { readonly kind: 'none'; readonly reason: string }
    | { readonly kind: 'command' }
    | { readonly kind: 'caller' };
}
export interface ModuleQuery {
  readonly collection?: CollectionDefinition;
  readonly name: string;
  readonly permission: string;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
}
const command = z.custom<ModuleCommand>(
  (value: unknown) =>
    typeof value === 'object' && value !== null && isRegisteredCommand(value),
  'Expected a defineCommand contract',
);
const query = z.custom<ModuleQuery>(
  (value: unknown) =>
    typeof value === 'object' && value !== null && isRegisteredQuery(value),
  'Expected a defineQuery contract',
);
const column = z.strictObject({
  kind: z.enum([
    'id',
    'ref',
    'member',
    'text',
    'longtext',
    'int',
    'money',
    'bool',
    'enum',
    'datetime',
    'date',
    'phone',
    'email',
    'address',
    'json',
    'docref',
  ]),
  labelKey: text.optional(),
  pii: z.boolean().optional(),
  enumValues: z.array(text).optional(),
  ref: name.optional(),
  searchable: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  // ADR-026 §3.1: maintained by the module's commands from other rows/columns.
  derived: z.literal(true).optional(),
  // ADR-026 §4: document number issued by ctx.nextNumber.
  autoNumber: z.literal(true).optional(),
  // ADR-026 §5: uuid of a document of another module; its entity in `entityColumn`.
  docref: z.strictObject({ entityColumn: id }).optional(),
});
/** Column kinds a `derived` column may have (ADR-026 §3.1). */
export const derivedColumnKinds: ReadonlySet<string> = new Set([
  'int',
  'money',
  'bool',
  'enum',
  'date',
  'datetime',
]);
const table = z.strictObject({
  labelKey: text,
  titleField: id.optional(),
  aggregateRoot: z.boolean().optional(),
  // ADR-021 §3 (manifest 1.3): the table accepts fields added by a workspace.
  custom: z.literal(true).optional(),
  // ADR-025 §3.1 (manifest 1.3): Relation fields may point at this table;
  // `resolve` is the module's ADR-018 §2 reference check (`{ ids }` → ids).
  relationTarget: z.strictObject({ resolve: name }).optional(),
  columns: z.record(id, column),
});
const tool = z.strictObject({
  use: name,
  descriptionKey: text.optional(),
  needsPii: z.array(text).optional(),
});
const view = z.strictObject({
  entity: name,
  kind: z.enum(['list', 'detail', 'form', 'kanban']),
  permission: name,
  query: name.optional(),
  command: name.optional(),
  form: z
    .strictObject({
      // ADR-026 §6.3: 'action' is a button on the detail page.
      mode: z.enum(['create', 'edit', 'action']),
      // ADR-026 §6.4: tells several forms of one entity + mode apart.
      key: id.optional(),
      // Button and dialog title of an action or parent form (K01-P4).
      labelKey: text.optional(),
      // ADR-026 §6.3 (#310), action or parent forms: dialog title with
      // {code}/{name} of the source record, and the consequence sentence.
      titleKey: text.optional(),
      bodyKey: text.optional(),
      // ADR-026 §6.3 (#310), action only: never the primary action.
      tone: z.literal('danger').optional(),
      // ADR-026 §6.3 (#310): input -> column of the source record, first value.
      prefill: z.record(inputName, id).optional(),
      // ADR-026 §6.3: create form opened from the parent record's detail page.
      parent: z.strictObject({ input: inputName, entity: name }).optional(),
      // ADR-026 §6.8 C (K01-P6), every mode: toast after the command ran,
      // placeholders only {code}/{name}.
      doneKey: text.optional(),
      // ADR-026 §6.3, §6.8 D, §6.9 A: action, edit or parent create form;
      // hides the button (or the edit way in) outside these states.
      availableWhen: z
        .strictObject({ field: id, in: z.array(text).min(1) })
        .optional(),
      bindings: z.record(inputName, id),
      // K01-S05: per-form field label overriding the column label.
      labels: z.record(inputName, text).optional(),
      // K01-S07: per-form hint shown under a header field (copy key).
      hints: z.record(inputName, text).optional(),
      idInput: inputName.optional(),
      idOutput: inputName,
      // ADR-026 §6.7, §6.8 D, §6.9 A: action, edit or parent create form
      // never primary, kept in "…".
      placement: z.literal('menu').optional(),
      // ADR-026 §6.1: child lines edited in the same form. Without `entity`
      // they are value lines (§6.7): no child table, first data from `query`.
      lines: z
        .strictObject({
          input: inputName,
          entity: name.optional(),
          parentColumn: id.optional(),
          query: name,
          lineIdInput: inputName.optional(),
          fields: z.array(inputName),
          bindings: z.record(inputName, id).optional(),
          labels: z.record(inputName, text).optional(),
          hints: z.record(inputName, text).optional(),
          keys: z
            .strictObject({
              line: text.optional(),
              add: text.optional(),
              remove: text.optional(),
              value: text.optional(),
              addValue: text.optional(),
              removeValue: text.optional(),
              savedHint: text.optional(),
            })
            .optional(),
          min: z.number().int().min(0),
          max: z.number().int().min(1).max(adminLinesLimit),
          // ADR-026 §6.8 A (K01-P6): table lines add items through a
          // multi-pick reading the module's own pick query.
          picker: z
            .strictObject({
              input: inputName,
              quantityInput: inputName,
              query: name,
              columns: z.array(
                z.strictObject({
                  field: text,
                  kind: text,
                  labelKey: text.optional(),
                }),
              ),
              status: z
                .strictObject({
                  field: text,
                  values: z.record(
                    text,
                    z.strictObject({ key: text, tone: text }),
                  ),
                })
                .optional(),
              keys: z.strictObject({
                title: text.optional(),
                hint: text.optional(),
                picked: text.optional(),
                submit: text.optional(),
                empty: text.optional(),
                emptyBody: text.optional(),
              }),
            })
            .optional(),
          // ADR-026 §6.9 B (K01-P7): table lines prefilled from a query of
          // the module when a parent create form opens.
          initial: z
            .strictObject({
              query: name,
              input: inputName,
              quantityInput: inputName,
            })
            .optional(),
        })
        .optional(),
      // ADR-026 §6.2: read-only quote query recomputed while typing.
      quote: name.optional(),
    })
    .optional(),
  fields: z.array(inputName).optional(),
  columns: z.array(id).optional(),
  filters: z.array(id).optional(),
  namedFilters: z.array(id).optional(),
  related: z.array(id).optional(),
  groupBy: id.optional(),
  moveWith: text.optional(),
  defaultSort: z.record(id, z.enum(['asc', 'desc'])).optional(),
});
const event = z.strictObject({
  type: name,
  version: z.number().int().positive(),
  aggregateType: id,
  payload: schema,
});
export const moduleManifestSchema = z.strictObject({
  id,
  version: moduleVersionSchema,
  core: z.boolean().optional(),
  labelKey: text,
  dependsOn: z.record(id, moduleVersionRangeSchema),
  configDefaults: z.record(text, z.json()).optional(),
  permissions: z.array(permissionDeclarationSchema),
  tables: z.record(id, table),
  // Records stay inert metadata unless a kanban or list view's moveWith
  // references them; then they must be a StateMachineDef (ADR-019 §2, §6;
  // ADR-024 §2).
  stateMachines: z.record(id, z.record(text, z.unknown())).optional(),
  commands: z.array(command),
  queries: z.array(query),
  events: z.array(event),
  migrations: text,
  extends: z
    .array(
      z.strictObject({
        entity: name,
        table: id,
        namespace: id,
        key: id,
        permission: permissionKeySchema,
        fields: z.array(id),
      }),
    )
    .optional(),
  subscriptions: z
    .array(
      z.strictObject({
        id: name,
        on: z.array(name).min(1),
        ordered: z.boolean(),
        kind: z.enum(['internal', 'external']),
        retry: z.enum(['internal', 'external']),
        handler: z.custom<(context: SubscriberContext) => Promise<unknown>>(
          (value) => typeof value === 'function',
        ),
      }),
    )
    .optional(),
  admin: z
    .strictObject({
      icon: z.enum(moduleIconNames).optional(),
      views: z.array(view),
      // ADR-019 §4: entity of this module → collection query resolving titles.
      referenceQueries: z.record(name, name).optional(),
      screens: z
        .array(z.strictObject({ id: name, labelKey: text, permission: name }))
        .optional(),
    })
    .optional(),
  storefront: z
    .strictObject({
      sections: z
        .array(
          z.strictObject({
            id: name,
            component: text,
            settings: schema,
            queries: z.array(name),
          }),
        )
        .optional(),
      locked: z.array(name).optional(),
    })
    .optional(),
  agent: z
    .strictObject({
      descriptionFile: text.optional(),
      playbookFile: text.optional(),
      tools: z.array(tool),
      contextProviders: z.array(name).optional(),
      needsPii: z.array(text).optional(),
    })
    .optional(),
  rules: z
    .strictObject({
      triggers: z.array(name),
      conditionFields: z.array(text),
      actions: z.array(name),
    })
    .optional(),
  checks: z
    .array(
      z.strictObject({
        id: name,
        target: z.union([name, z.literal('site')]),
        severity: z.enum(['block', 'warn']),
        query: name,
        messageKey: text,
      }),
    )
    .optional(),
  slots: z
    .record(id, z.strictObject({ interface: text, required: z.boolean() }))
    .optional(),
  operationAdapters: z
    .array(
      z.strictObject({
        name,
        kind: z.enum(['command', 'query']),
        target: text,
        input: schema,
        output: schema.optional(),
        permission: name.optional(),
        permissionFrom: z.literal('target_commands').optional(),
        agent: z.literal('forbidden'),
        risk: z.literal('write').optional(),
      }),
    )
    .optional(),
});
export type ModuleManifest = z.infer<typeof moduleManifestSchema>;
export type AgentToolMetadata = z.infer<typeof tool> & {
  risk: 'read' | 'write' | 'external';
};

/** Declaration only: registration validates references without running consumers. */
export function defineModule<const T extends ModuleManifest>(definition: T): T {
  for (const query of definition.queries) {
    if (!query.collection) continue;
    const entity = query.collection.entity.split('.')[1] ?? '';
    const table = definition.tables[entity];
    if (table)
      bindCollectionOutput(
        query.collection,
        table.columns,
        {},
        { custom: table.custom === true },
      );
  }
  const freeze = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    // Schemas retain their own implementation state; only freeze plain metadata.
    if (
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) !== Object.prototype
    )
      return;
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(definition);
  return definition;
}

/** The trusted composition registry supplies platform status, never manifest data. */
export function validateModuleManifest(
  value: unknown,
  options: { platform?: boolean; tableReferences?: ReadonlySet<string> } = {},
): ModuleManifest {
  const moduleId =
    typeof value === 'object' && value !== null && 'id' in value
      ? String(value.id)
      : '<unknown>';
  const fail = (field: string, detail: string): never => {
    throw new Error(`Module ${moduleId}: ${field}: ${detail}`);
  };
  const parsed = moduleManifestSchema.safeParse(value);
  if (!parsed.success) {
    return fail(
      parsed.error.issues.map((i) => i.path.join('.')).join(', '),
      parsed.error.message,
    );
  }
  const manifest = parsed.data;
  if (manifest.core && !options.platform)
    fail('core', 'requires trusted platform source');
  if (
    manifest.operationAdapters?.length &&
    (!options.platform || manifest.id !== 'commands')
  )
    fail('operationAdapters', 'requires trusted commands manifest');
  const local = (field: string, key: string) => {
    if (!name.safeParse(key).success || !key.startsWith(`${manifest.id}.`))
      fail(field, `invalid namespace ${key}`);
  };
  const unique = (field: string, names: readonly string[]) => {
    const seen = new Set<string>();
    for (const key of names) {
      local(field, key);
      if (seen.has(key)) fail(field, `duplicate ${key}`);
      seen.add(key);
    }
  };
  unique('commands/queries/events', [
    ...manifest.commands.map((c) => c.name),
    ...manifest.queries.map((q) => q.name),
    ...manifest.events.map((e) => e.type),
    ...(manifest.operationAdapters ?? []).map((a) => a.name),
  ]);
  unique(
    'permissions',
    manifest.permissions.map((p) => p.key),
  );
  try {
    validatePermissionManifest({
      ...manifest,
      platform: options.platform ?? false,
    });
  } catch (error) {
    fail(
      'permissions/commands/queries',
      error instanceof Error ? error.message : 'invalid permission',
    );
  }
  const events = new Set(manifest.events.map((e) => e.type));
  for (const query of manifest.queries) {
    if (!query.collection) {
      const pii = new Set(
        Object.values(manifest.tables).flatMap((table) =>
          Object.entries(table.columns)
            .filter(([, column]) => column.pii)
            .map(([field]) => field),
        ),
      );
      const inspect = (schema: unknown, path: string): void => {
        if (!schema || typeof schema !== 'object') return;
        const record = schema as Record<string, unknown>;
        if (record.properties && typeof record.properties === 'object')
          for (const [field, value] of Object.entries(
            record.properties as Record<string, unknown>,
          )) {
            if (
              pii.has(field) &&
              (!value ||
                typeof value !== 'object' ||
                !('pii' in value) ||
                value.pii !== true)
            )
              fail(`${path}.${field}`, 'missing pii annotation');
          }
        for (const [key, value] of Object.entries(record)) {
          if (Array.isArray(value))
            value.forEach((child: unknown, index) => {
              inspect(child, `${path}.${key}.${String(index)}`);
            });
          else if (value && typeof value === 'object')
            inspect(value, `${path}.${key}`);
        }
      };
      inspect(z.toJSONSchema(query.output), `queries.${query.name}.output`);
      continue;
    }
    const definition = query.collection;
    const [owner, entity] = definition.entity.split('.');
    const table = manifest.tables[entity ?? ''];
    if (
      owner !== manifest.id ||
      !table ||
      definition.fields.some((field) => !table.columns[field])
    )
      fail(
        `queries.${query.name}.fields`,
        `invalid collection entity or field ${definition.entity}`,
      );
    if (definition.fields.includes('search_text'))
      fail(
        `queries.${query.name}.fields.search_text`,
        'technical search column is private',
      );
    for (const field of definition.fields) {
      const entityColumn = table?.columns[field]?.docref?.entityColumn;
      if (entityColumn && !definition.fields.includes(entityColumn))
        fail(
          `queries.${query.name}.fields.${field}`,
          `docref requires ${entityColumn} in fields`,
        );
    }
    if (definition.namedFilters) {
      if (definition.fields.includes('matches'))
        fail(
          `queries.${query.name}.fields.matches`,
          'reserved for named filter matches',
        );
      for (const [key, named] of Object.entries(definition.namedFilters)) {
        const path = `queries.${query.name}.namedFilters.${key}`;
        if (
          !id.safeParse(key).success ||
          !z
            .strictObject({
              labelKey: text,
              filter: z.record(z.string(), z.record(z.string(), z.unknown())),
              markRows: z.literal(true).optional(),
            })
            .safeParse(named).success ||
          !Object.keys(named.filter).length ||
          Object.values(named.filter).some((ops) => !Object.keys(ops).length) ||
          !collectionInputSchema(definition, table?.columns ?? {}).safeParse({
            filter: named.filter,
          }).success
        )
          fail(path, 'invalid named filter condition or key');
      }
    }
    for (const [key, fields] of [
      ['filters', definition.filters],
      ['sorts', definition.sorts],
      ['countsBy', definition.countsBy],
    ] as const) {
      for (const field of fields ?? []) {
        const column =
          table?.columns[field] ??
          fail(`queries.${query.name}.${key}.${field}`, 'unknown column');
        if (!definition.fields.includes(field))
          fail(
            `queries.${query.name}.${key}.${field}`,
            'must belong to fields',
          );
        if (key === 'filters' && !filterOperators[column.kind]?.length)
          fail(
            `queries.${query.name}.${key}.${field}`,
            `unsupported filter kind ${column.kind}`,
          );
        if (key === 'sorts' && !sortableKinds.has(column.kind))
          fail(
            `queries.${query.name}.${key}.${field}`,
            `unsupported sort kind ${column.kind}`,
          );
        if (key === 'countsBy' && column.kind !== 'enum')
          fail(`queries.${query.name}.${key}.${field}`, 'requires enum');
      }
    }
    if (
      definition.defaultSort &&
      !definition.sorts?.includes(definition.defaultSort.field)
    )
      fail(
        `queries.${query.name}.defaultSort.${definition.defaultSort.field}`,
        'must belong to sorts',
      );
  }
  for (const [name, table] of Object.entries(manifest.tables)) {
    if (table.titleField && !table.columns[table.titleField])
      fail(`tables.${name}.titleField`, 'unknown column');
    // ADR-021 §3: only a main table with its own list query opts in.
    if (
      table.custom &&
      !manifest.queries.some(
        (query) =>
          query.collection &&
          isListCollection(query.collection) &&
          query.collection.entity === `${manifest.id}.${name}`,
      )
    )
      fail(`tables.${name}.custom`, 'requires a list query on the table');
    // ADR-025 §3.1: a title, a list query showing it, and a reference check
    // of this module that answers `{ ids }` with `{ items: { id }[] }`.
    if (table.relationTarget) {
      const path = `tables.${name}.relationTarget`;
      const entity = `${manifest.id}.${name}`;
      if (
        !table.titleField ||
        !manifest.queries.some(
          (query) =>
            query.collection &&
            isListCollection(query.collection) &&
            query.collection.entity === entity &&
            query.collection.fields.includes(table.titleField ?? ''),
        )
      )
        fail(path, 'requires titleField and a list query showing it');
      const resolve = manifest.queries.find(
        (query) => query.name === table.relationTarget?.resolve,
      );
      const sample = '00000000-0000-4000-8000-000000000000';
      if (
        !resolve ||
        resolve.collection ||
        !resolve.input.safeParse({ ids: [sample] }).success ||
        !resolve.output.safeParse({ items: [{ id: sample }] }).success ||
        resolve.output.safeParse({ items: [{ id: sample, title: 'x' }] })
          .success
      )
        fail(
          `${path}.resolve`,
          'requires a reference check query of the module',
        );
    }
  }
  // ADR-026 §3.1, §4, §5: derived, auto-number and docref columns.
  for (const [tableName, table] of Object.entries(manifest.tables))
    for (const [field, column] of Object.entries(table.columns)) {
      const path = `tables.${tableName}.${field}`;
      if (column.derived && !derivedColumnKinds.has(column.kind))
        fail(`${path}.derived`, `unsupported derived kind ${column.kind}`);
      if (column.autoNumber && column.kind !== 'text')
        fail(`${path}.autoNumber`, 'requires text column');
      if (column.derived && column.autoNumber)
        fail(path, 'derived and autoNumber are exclusive');
      if ((column.derived || column.autoNumber) && column.readOnly === false)
        fail(
          `${path}.readOnly`,
          'derived and autoNumber columns are read-only',
        );
      if ((column.kind === 'docref') !== !!column.docref)
        fail(`${path}.docref`, 'docref kind requires docref.entityColumn');
      if (column.docref) {
        const entity = table.columns[column.docref.entityColumn];
        if (
          column.docref.entityColumn === field ||
          entity?.kind !== 'text' ||
          entity.derived ||
          entity.autoNumber
        )
          fail(
            `${path}.docref.entityColumn`,
            'requires text column of the same table',
          );
      }
    }
  for (const [table, definition] of Object.entries(manifest.tables))
    for (const [field, column] of Object.entries(definition.columns)) {
      if (column.kind !== 'ref') continue;
      const namespace = column.ref?.split('.')[0];
      if (
        !namespace ||
        (namespace !== manifest.id &&
          !Object.hasOwn(manifest.dependsOn, namespace))
      )
        fail(
          `tables.${table}.${field}`,
          'ref requires target and direct dependency',
        );
    }
  for (const declared of manifest.events)
    if (declared.version !== 1)
      fail(`events.${declared.type}`, 'unsupported event version; expected 1');
  const commands = new Map(manifest.commands.map((c) => [c.name, c]));
  const queries = new Map(manifest.queries.map((q) => [q.name, q]));
  unique(
    'agent.tools',
    (manifest.agent?.tools ?? []).map((t) => t.use),
  );
  const reference = (
    field: string,
    key: string,
    available: ReadonlySet<string> | ReadonlyMap<string, unknown>,
  ) => {
    if (!available.has(key)) fail(field, `unknown reference ${key}`);
  };
  for (const c of manifest.commands)
    for (const emitted of c.emits)
      reference(`commands.${c.name}.emits`, emitted, events);
  for (const t of manifest.agent?.tools ?? []) {
    const target = commands.get(t.use);
    if (target?.agent === 'forbidden' || target?.visibility === 'internal')
      fail(`agent.tools.${t.use}`, 'command is forbidden to agents');
    if (!target && !queries.has(t.use))
      fail('agent.tools', `unknown reference ${t.use}`);
  }
  for (const q of manifest.agent?.contextProviders ?? [])
    reference('agent.contextProviders', q, queries);
  const tableRef = (field: string, key: string) => {
    local(field, key);
    reference(
      field,
      key.slice(manifest.id.length + 1),
      new Set(Object.keys(manifest.tables)),
    );
  };
  const declaredTables =
    options.tableReferences ??
    new Set(Object.keys(manifest.tables).map((key) => `${manifest.id}.${key}`));
  for (const [tableName, table] of Object.entries(manifest.tables))
    for (const [columnName, column] of Object.entries(table.columns))
      if (column.ref)
        reference(
          `tables.${tableName}.columns.${columnName}.ref`,
          column.ref,
          declaredTables,
        );
  const permissionRef = (field: string, key: string) => {
    reference(field, key, new Set(manifest.permissions.map((p) => p.key)));
  };
  const formModes = new Set<string>();
  // ADR-026 §6.3: an edge with `form` fills its target and source inputs of
  // that action form; machines count only when a board or a list moves with
  // them (ADR-024 §2).
  const edgeInputs = new Map<string, Set<string>>();
  // ADR-024 §2: the state column of an active machine, by entity.
  const machineFields = new Map<string, Set<string>>();
  for (const board of manifest.admin?.views ?? []) {
    const name = movingMachineName(board);
    if (name === undefined) continue;
    const machine = stateMachineSchema.safeParse(
      manifest.stateMachines?.[name],
    );
    if (!machine.success || machine.data.entity !== board.entity) continue;
    machineFields.set(
      board.entity,
      (machineFields.get(board.entity) ?? new Set()).add(machine.data.field),
    );
    for (const edge of machine.data.transitions) {
      if (edge.form === undefined) continue;
      const key = `${board.entity}:${edge.form}`;
      const inputs = edgeInputs.get(key) ?? new Set<string>();
      inputs.add(edge.toInput).add(edge.expectedFromInput);
      edgeInputs.set(key, inputs);
    }
  }
  const actionForms = new Map(
    (manifest.admin?.views ?? []).flatMap((view) =>
      view.kind === 'form' && view.form?.mode === 'action' && view.form.key
        ? [
            [
              view.form.key,
              {
                entity: view.entity,
                command: view.command ?? '',
                idInput: view.form.idInput ?? '',
                fields: view.fields ?? [],
              },
            ] as const,
          ]
        : [],
    ),
  );
  for (const v of manifest.admin?.views ?? []) {
    tableRef('admin.views.entity', v.entity);
    permissionRef('admin.views.permission', v.permission);
    const displayedTable =
      manifest.tables[v.entity.slice(manifest.id.length + 1)];
    // ADR-019 §5, ADR-026 §7: columns shown on list, detail and board.
    for (const field of v.kind === 'form' ? [] : (v.columns ?? [])) {
      const kind = displayedTable?.columns[field]?.kind;
      if (kind && !isAdminFieldKind(kind))
        fail(
          `admin.views.${v.kind}.${field}`,
          `unsupported admin kind ${kind}`,
        );
    }
    if (v.kind === 'form') {
      const command =
        commands.get(v.command ?? '') ??
        fail('admin.views.command', 'form requires command');
      const input = z.toJSONSchema(command.input, {
        io: 'input',
        unrepresentable: 'any',
      });
      const fields = new Set(Object.keys(input.properties ?? {}));
      for (const field of v.fields ?? [])
        reference('admin.views.fields', field, fields);
      if (v.form) {
        // ADR-026 §6.4: identity is entity + mode, plus `key` when declared.
        const mode = `${v.entity}:${v.form.mode}:${v.form.key ?? ''}`;
        if (formModes.has(mode)) fail(adminFormPath(v), 'duplicate form');
        formModes.add(mode);
        // ADR-024 §2: one way to change a state. An edit form never binds the
        // column a board or list moves with; only its transitions change it.
        if (v.form.mode === 'edit')
          for (const [input, column] of Object.entries(v.form.bindings))
            if (machineFields.get(v.entity)?.has(column))
              fail(
                `${adminFormPath(v)}.bindings.${input}`,
                'state machine field changes only through its transitions',
              );
        const collection = queries.get(v.query ?? '')?.collection;
        for (const [path, detail] of adminFormProblems(
          v,
          displayedTable?.columns ?? {},
          command,
          v.query
            ? {
                entity: collection?.entity ?? '',
                fields: collection?.fields ?? [],
              }
            : undefined,
          v.form.mode === 'action' && v.form.key
            ? edgeInputs.get(`${v.entity}:${v.form.key}`)
            : undefined,
        ))
          fail(path, detail);
        if (v.form.mode === 'action' && !v.form.key)
          fail(`${adminFormPath(v)}.key`, 'action form requires key');
        if (
          (v.form.mode === 'action' || v.form.parent) &&
          v.form.labelKey === undefined
        )
          fail(`${adminFormPath(v)}.labelKey`, 'requires labelKey');
        // ADR-026 §6.9 C: a named create form on a list always has a button.
        if (
          v.form.mode === 'create' &&
          v.form.parent === undefined &&
          v.form.key !== undefined &&
          v.form.labelKey === undefined
        )
          fail(`${adminFormPath(v)}.labelKey`, 'required');
        const parent = v.form.parent;
        if (parent) {
          // ADR-026 §6.3: the parent is a table of this module or of a direct
          // dependency (inventory on catalog.variant).
          const namespace = parent.entity.split('.')[0] ?? '';
          if (
            namespace !== manifest.id &&
            !Object.hasOwn(manifest.dependsOn, namespace)
          )
            fail(
              `${adminFormPath(v)}.parent.entity`,
              'requires this module or a direct dependency',
            );
          reference(
            `${adminFormPath(v)}.parent.entity`,
            parent.entity,
            declaredTables,
          );
        }
        const when = v.form.availableWhen;
        if (when) {
          const path = `${adminFormPath(v)}.availableWhen`;
          // ADR-026 §6.9 A: a create form with a parent is gated by the
          // parent's enum column, in this module only.
          const parentEntity =
            v.form.mode === 'create' ? v.form.parent?.entity : undefined;
          if (
            parentEntity !== undefined &&
            !parentEntity.startsWith(`${manifest.id}.`)
          )
            fail(path, 'parent must be in this module');
          const sourceEntity = parentEntity ?? v.entity;
          const sourceColumns =
            parentEntity === undefined
              ? displayedTable?.columns
              : manifest.tables[parentEntity.slice(manifest.id.length + 1)]
                  ?.columns;
          const column =
            sourceColumns?.[when.field] ??
            fail(`${path}.field`, `unknown column ${when.field}`);
          // A parent's column must be an enum (§3.10); own columns as before.
          if (column.kind === 'enum' || parentEntity !== undefined)
            for (const value of when.in)
              if (column.kind !== 'enum' || !column.enumValues?.includes(value))
                fail(`${path}.in`, `unknown enum value ${value}`);
          // The detail page decides with the record it already read.
          if (
            !(manifest.admin?.views ?? []).some(
              (detail) =>
                detail.kind === 'detail' &&
                detail.entity === sourceEntity &&
                queries
                  .get(detail.query ?? '')
                  ?.collection?.fields.includes(when.field),
            )
          )
            fail(`${path}.field`, 'requires a detail view reading the field');
          // ADR-026 §6.8 D: grid cells decide with the row the edit query read.
          if (
            v.form.mode === 'edit' &&
            !queries.get(v.query ?? '')?.collection?.fields.includes(when.field)
          )
            fail(`${path}.field`, `edit query lacks ${when.field}`);
        }
        // ADR-026 §6.3 (#310): the source record is the open one (action) or
        // the parent; `prefill` reads it only when it is in this module.
        const sourceEntity = v.form.parent?.entity ?? v.entity;
        const sourceInModule = sourceEntity.startsWith(`${manifest.id}.`);
        for (const [path, detail] of adminDialogProblems(v, command, {
          source: sourceInModule
            ? manifest.tables[sourceEntity.slice(manifest.id.length + 1)]
                ?.columns
            : undefined,
          filled:
            v.form.mode === 'action' && v.form.key
              ? edgeInputs.get(`${v.entity}:${v.form.key}`)
              : undefined,
          readByDetail: (column) =>
            (manifest.admin?.views ?? []).some(
              (detail) =>
                detail.kind === 'detail' &&
                detail.entity === sourceEntity &&
                queries
                  .get(detail.query ?? '')
                  ?.collection?.fields.includes(column),
            ),
        }))
          fail(path, detail);
        const lines = v.form.lines;
        const lineEntity = lines?.entity;
        if (lines && lineEntity === undefined)
          // ADR-026 §6.7: value lines, first data from a query of the module.
          for (const [path, detail] of adminValueLinesProblems(
            v,
            command,
            queries.get(lines.query),
          ))
            fail(path, detail);
        else if (lines && lineEntity !== undefined) {
          tableRef(`${adminFormPath(v)}.lines.entity`, lineEntity);
          const lineCollection = queries.get(lines.query)?.collection;
          for (const [path, detail] of adminLinesProblems(v, command, {
            columns:
              manifest.tables[lineEntity.slice(manifest.id.length + 1)]
                ?.columns,
            query: lineCollection
              ? {
                  entity: lineCollection.entity,
                  fields: lineCollection.fields,
                  filters: lineCollection.filters ?? [],
                  list: isListCollection(lineCollection),
                }
              : undefined,
          }))
            fail(path, detail);
        }
        // ADR-026 §6.8 A: the multi-pick of table lines.
        for (const [path, detail] of adminPickerProblems(v, command, {
          columns:
            lineEntity !== undefined
              ? manifest.tables[lineEntity.slice(manifest.id.length + 1)]
                  ?.columns
              : undefined,
          query: lines?.picker ? queries.get(lines.picker.query) : undefined,
        }))
          fail(path, detail);
        // ADR-026 §6.9 B: lines prefilled on a parent create form.
        for (const [path, detail] of adminInitialProblems(v, command, {
          columns:
            lineEntity !== undefined
              ? manifest.tables[lineEntity.slice(manifest.id.length + 1)]
                  ?.columns
              : undefined,
          query: lines?.initial ? queries.get(lines.initial.query) : undefined,
        }))
          fail(path, detail);
        for (const [path, detail] of adminQuoteProblems(
          v,
          command,
          v.form.quote ? queries.get(v.form.quote) : undefined,
          {
            form: displayedTable?.columns ?? {},
            lines:
              lineEntity !== undefined
                ? manifest.tables[lineEntity.slice(manifest.id.length + 1)]
                    ?.columns
                : undefined,
          },
        ))
          fail(path, detail);
      }
    } else {
      const query = queries.get(v.query ?? '');
      const collection =
        query?.collection ??
        fail('admin.views.query', 'requires collection on the same entity');
      if (!isListCollection(collection) || collection.entity !== v.entity)
        fail(
          'admin.views.query',
          'requires list collection on the same entity',
        );
      for (const [key, values, allowed] of [
        ['columns', v.columns, collection.fields],
        ['filters', v.filters, collection.filters ?? []],
        [
          'namedFilters',
          v.namedFilters,
          Object.keys(collection.namedFilters ?? {}),
        ],
        [
          'defaultSort',
          Object.keys(v.defaultSort ?? {}),
          collection.sorts ?? [],
        ],
        ['groupBy', v.groupBy ? [v.groupBy] : [], collection.countsBy ?? []],
      ] as const)
        for (const field of values ?? [])
          reference(`admin.views.${key}`, field, new Set(allowed));
      if (new Set(v.namedFilters).size !== (v.namedFilters?.length ?? 0))
        fail('admin.views.namedFilters', 'duplicate named filter');
      for (const related of v.related ?? []) {
        const table = manifest.tables[related];
        if (
          !manifest.queries.some(
            (query) =>
              query.collection?.entity === `${manifest.id}.${related}` &&
              query.collection.filters?.some(
                (field) =>
                  table?.columns[field]?.kind === 'ref' &&
                  table.columns[field].ref === v.entity,
              ),
          )
        )
          fail(
            `admin.views.related.${related}`,
            'requires collection with back-reference filter',
          );
      }
    }
    const columns = new Set(
      Object.keys(
        manifest.tables[v.entity.slice(manifest.id.length + 1)]?.columns ?? {},
      ),
    );
    for (const c of [
      ...(v.columns ?? []),
      ...(v.filters ?? []),
      ...(v.groupBy ? [v.groupBy] : []),
      ...Object.keys(v.defaultSort ?? {}),
    ])
      reference('admin.views.columns', c, columns);
    for (const t of v.related ?? [])
      tableRef('admin.views.related', `${manifest.id}.${t}`);
    if (v.moveWith) {
      const prefix = 'stateMachine:';
      if (!v.moveWith.startsWith(prefix))
        fail('admin.views.moveWith', `invalid reference ${v.moveWith}`);
      reference(
        'admin.views.moveWith',
        v.moveWith.slice(prefix.length),
        new Set(Object.keys(manifest.stateMachines ?? {})),
      );
    }
    if (v.kind === 'kanban') {
      // ADR-009 §4, ADR-019 §2: one count query plus one page query per
      // column, filtered by the grouped enum, all in one 20-query batch.
      const path = `admin.views.kanban.${v.entity}`;
      const group =
        displayedTable?.columns[v.groupBy ?? ''] ??
        fail(`${path}.groupBy`, 'board requires groupBy');
      if (group.kind !== 'enum' || !group.enumValues?.length)
        fail(`${path}.groupBy`, 'requires enum column');
      if ((group.enumValues?.length ?? 0) > boardColumnLimit)
        fail(
          `${path}.groupBy`,
          `at most ${String(boardColumnLimit)} columns per board`,
        );
      const collection = queries.get(v.query ?? '')?.collection;
      if (!collection?.filters?.includes(v.groupBy ?? ''))
        fail(`${path}.groupBy`, 'must be a filter of the board query');
      if (v.moveWith) {
        const machine = v.moveWith.slice('stateMachine:'.length);
        for (const [at, detail] of stateMachineProblems(
          machine,
          manifest.stateMachines?.[machine],
          {
            moduleId: manifest.id,
            view: v,
            columns: displayedTable?.columns ?? {},
            commands,
            configDefaults: manifest.configDefaults,
            actionForms,
          },
        ))
          fail(at, detail);
      }
    }
    if (v.kind === 'list' && v.moveWith) {
      // ADR-024 §2: a list moving with a machine has the same edge rules as a
      // board, without groupBy or the column cap; the state is a list column.
      const machine = v.moveWith.slice('stateMachine:'.length);
      for (const [at, detail] of stateMachineProblems(
        machine,
        manifest.stateMachines?.[machine],
        {
          moduleId: manifest.id,
          view: v,
          columns: displayedTable?.columns ?? {},
          commands,
          configDefaults: manifest.configDefaults,
          actionForms,
        },
      ))
        fail(at, detail);
    }
  }
  for (const [entity, queryName] of Object.entries(
    manifest.admin?.referenceQueries ?? {},
  )) {
    const path = `admin.referenceQueries.${entity}`;
    tableRef(path, entity);
    const table = manifest.tables[entity.slice(manifest.id.length + 1)];
    const collection = queries.get(queryName)?.collection;
    if (
      !collection ||
      collection.entity !== entity ||
      !table?.titleField ||
      !collection.fields.includes(table.titleField)
    )
      fail(path, 'requires collection on entity with titleField');
  }
  unique(
    'admin.screens',
    (manifest.admin?.screens ?? []).map((s) => s.id),
  );
  for (const s of manifest.admin?.screens ?? [])
    permissionRef('admin.screens.permission', s.permission);
  unique(
    'subscriptions',
    (manifest.subscriptions ?? []).map((s) => s.id),
  );
  for (const s of manifest.subscriptions ?? []) {
    if (s.kind === 'external' && !(manifest.core && options.platform))
      fail(`subscriptions.${s.id}`, 'external requires trusted core manifest');
    for (const e of s.on) {
      const namespace = e.split('.')[0] ?? '';
      if (namespace === manifest.id)
        reference(`subscriptions.on.${s.id}`, e, events);
      else if (
        !Object.hasOwn(manifest.dependsOn, namespace) &&
        !['identity', 'commands', 'platform'].includes(namespace)
      )
        fail(
          `subscriptions.on.${s.id}`,
          `unknown reference ${e}; requires direct dependency`,
        );
    }
  }
  unique(
    'storefront.sections',
    (manifest.storefront?.sections ?? []).map((s) => s.id),
  );
  for (const s of manifest.storefront?.sections ?? [])
    for (const q of s.queries)
      reference('storefront.sections.queries', q, queries);
  for (const s of manifest.storefront?.locked ?? [])
    reference(
      'storefront.locked',
      s,
      new Set((manifest.storefront?.sections ?? []).map((s) => s.id)),
    );
  for (const e of manifest.rules?.triggers ?? [])
    reference('rules.triggers', e, events);
  for (const c of manifest.rules?.actions ?? [])
    reference('rules.actions', c, commands);
  unique(
    'checks',
    (manifest.checks ?? []).map((c) => c.id),
  );
  for (const c of manifest.checks ?? []) {
    if (c.target !== 'site') tableRef('checks.target', c.target);
    reference('checks.query', c.query, queries);
  }
  const extensionNamespaces = new Set<string>();
  for (const e of manifest.extends ?? []) {
    const namespace = `${e.entity}:${e.namespace}`;
    if (extensionNamespaces.has(namespace))
      fail('extends.namespace', 'duplicate namespace for entity');
    extensionNamespaces.add(namespace);
    reference('extends.entity', e.entity, declaredTables);
    if (e.namespace !== manifest.id)
      fail('extends.namespace', `invalid namespace ${e.namespace}`);
    tableRef('extends.table', `${manifest.id}.${e.table}`);
    permissionRef('extends.permission', e.permission);
    const key = manifest.tables[e.table]?.columns[e.key];
    if (!key || key.kind !== 'ref' || key.ref !== e.entity)
      fail('extends.key', 'requires ref column pointing to extended entity');
    if (e.fields.includes('search_text'))
      fail('extends.fields', 'technical search column is private');
    for (const c of e.fields)
      reference(
        'extends.fields',
        c,
        new Set(Object.keys(manifest.tables[e.table]?.columns ?? {})),
      );
  }
  return manifest;
}

export function moduleAgentTools(
  manifest: ModuleManifest,
): AgentToolMetadata[] {
  return (manifest.agent?.tools ?? []).map((t) => {
    const c = manifest.commands.find((c) => c.name === t.use);
    if (c?.agent === 'forbidden' || c?.visibility === 'internal')
      throw new Error(`Module ${manifest.id}: agent.tools.${t.use}: forbidden`);
    if (!c && !manifest.queries.some((q) => q.name === t.use))
      throw new Error(
        `Module ${manifest.id}: agent.tools.${t.use}: unknown reference`,
      );
    return { ...t, risk: c?.risk ?? 'read' };
  });
}
