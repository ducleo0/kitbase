import { visibleCustomFields } from '../fields/relation.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  defineQuery,
  isCoreListQuery,
  type CollectionContext,
} from '../../sdk/src/query.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import {
  adminFormFields,
  adminFormLineFields,
  adminValueLineFields,
  adminQuoteColumns,
  adminQuoteInputs,
  jsonObjectShape,
  type AdminFormField,
  type PickColumnKind,
  type PickStatusTone,
} from '../../sdk/src/admin-form.js';
import {
  movingMachineName,
  stateMachineSchema,
  transitionEnabled,
} from '../../sdk/src/state-machine.js';
import type { Transaction } from 'kysely';
import { readModuleConfigs } from './configuration.js';
import type { CommandActor } from '../../sdk/src/command.js';
import {
  workspaceSchemaOutput,
  type WorkspaceSchema,
} from '../../sdk/src/workspace-schema.js';
import { isListCollection } from '../../sdk/src/collection-schema.js';
import {
  readCustomFieldsByEntity,
  type CustomFieldDefinition,
} from '../fields/commands.js';
import { customFieldMetadataItem } from '../fields/metadata.js';
import { enumLabelKey } from './enum-label.js';

export { enumLabelKey } from './enum-label.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Table = ModuleManifest['tables'][string];
/** Form field metadata with enum labels keyed `<entity>.<column>.<value>`. */
const labelledFields = (entity: string, fields: readonly AdminFormField[]) =>
  fields.map(({ enumValues, ...field }) => ({
    ...field,
    ...(enumValues
      ? {
          enumLabels: Object.fromEntries(
            enumValues.map((value) => [
              value,
              enumLabelKey(entity, field.field, value),
            ]),
          ),
        }
      : {}),
  }));
type Picker = NonNullable<
  NonNullable<NonNullable<View['form']>['lines']>['picker']
>;
type Initial = NonNullable<
  NonNullable<NonNullable<View['form']>['lines']>['initial']
>;
/** ADR-026 §6.9 B: the declared prefilled lines; the validator fixed shapes. */
const initialMetadata = (initial: Initial) => ({
  query: initial.query,
  input: initial.input,
  quantityInput: initial.quantityInput,
});
/** ADR-026 §6.8 A: the declared multi-pick; the validator fixed kinds and tones. */
const pickerMetadata = (picker: Picker) => ({
  input: picker.input,
  quantityInput: picker.quantityInput,
  query: picker.query,
  columns: picker.columns.map((column) => ({
    field: column.field,
    kind: column.kind as PickColumnKind,
    ...(column.labelKey ? { labelKey: column.labelKey } : {}),
  })),
  ...(picker.status
    ? {
        status: {
          field: picker.status.field,
          values: Object.fromEntries(
            Object.entries(picker.status.values).map(([value, label]) => [
              value,
              { key: label.key, tone: label.tone as PickStatusTone },
            ]),
          ),
        },
      }
    : {}),
  keys: {
    title: picker.keys.title ?? '',
    hint: picker.keys.hint ?? '',
    picked: picker.keys.picked ?? '',
    submit: picker.keys.submit ?? '',
    ...(picker.keys.empty ? { empty: picker.keys.empty } : {}),
    ...(picker.keys.emptyBody ? { emptyBody: picker.keys.emptyBody } : {}),
  },
});
const quoteColumns = (table: Table | undefined, fields: readonly string[]) =>
  fields.map((field) => {
    const column = table?.columns[field];
    return {
      field,
      kind: column?.kind ?? 'text',
      ...(column?.labelKey ? { labelKey: column.labelKey } : {}),
    };
  });
/**
 * ADR-026 §6.1, §6.2: line and quote metadata of a form. Lines need the line
 * query on edit; quote metadata is omitted when the actor may not run it.
 */
function documentFormMetadata(
  module: ModuleManifest,
  view: View,
  command: ModuleManifest['commands'][number],
  allowed: (permission: string) => boolean,
) {
  const form = view.form;
  const declared = form?.lines;
  const lines =
    declared?.entity !== undefined
      ? { ...declared, entity: declared.entity }
      : undefined;
  const valueLines =
    declared && declared.entity === undefined ? declared : undefined;
  const lineTable = lines
    ? module.tables[lines.entity.split('.')[1] ?? '']
    : undefined;
  const quote = form?.quote
    ? module.queries.find(
        (candidate) =>
          candidate.name === form.quote && allowed(candidate.permission),
      )
    : undefined;
  const columns = quote ? adminQuoteColumns(quote) : undefined;
  return {
    ...(lines && lineTable
      ? {
          lines: {
            input: lines.input,
            entity: lines.entity,
            labelKey: lineTable.labelKey,
            query: lines.query,
            parentColumn: lines.parentColumn ?? '',
            lineIdInput: lines.lineIdInput ?? '',
            min: lines.min,
            max: lines.max,
            fields: labelledFields(
              lines.entity,
              adminFormLineFields(view, lineTable.columns, command),
            ),
            // ADR-026 §6.8 A (K01-P6): exactly as declared.
            ...(lines.picker ? { picker: pickerMetadata(lines.picker) } : {}),
            // ADR-026 §6.9 B (K01-P7): exactly as declared.
            ...(lines.initial
              ? { initial: initialMetadata(lines.initial) }
              : {}),
          },
        }
      : {}),
    ...(valueLines
      ? {
          valueLines: {
            input: valueLines.input,
            query: valueLines.query,
            min: valueLines.min,
            max: valueLines.max,
            fields: adminValueLineFields(view, command),
            keys: {
              line: valueLines.keys?.line ?? '',
              add: valueLines.keys?.add ?? '',
              remove: valueLines.keys?.remove ?? '',
              ...Object.fromEntries(
                (
                  ['value', 'addValue', 'removeValue', 'savedHint'] as const
                ).flatMap((key) => {
                  const value = valueLines.keys?.[key];
                  return value === undefined ? [] : [[key, value]];
                }),
              ),
            },
          },
        }
      : {}),
    ...(quote && columns
      ? {
          quote: {
            query: quote.name,
            inputs: adminQuoteInputs(quote),
            values: quoteColumns(
              module.tables[view.entity.split('.')[1] ?? ''],
              columns.values,
            ),
            lineValues: quoteColumns(lineTable, columns.lineValues),
          },
        }
      : {}),
  };
}
/** Whether the actor sees a view: its permission, query and command (and line query on edit). */
function viewVisible(
  module: ModuleManifest,
  view: View,
  allowed: (permission: string) => boolean,
) {
  return (
    allowed(view.permission) &&
    (!view.query ||
      module.queries.some(
        (query) => query.name === view.query && allowed(query.permission),
      )) &&
    (!view.command ||
      module.commands.some(
        (command) =>
          command.name === view.command && allowed(command.permission),
      )) &&
    // An edit form with lines, and value lines (ADR-026 §6.7), load them
    // with the line query.
    ((view.form?.mode !== 'edit' && view.form?.lines?.entity !== undefined) ||
      !view.form?.lines ||
      module.queries.some(
        (query) =>
          query.name === view.form?.lines?.query && allowed(query.permission),
      ))
  );
}
/** ADR-026 §6.3: the action form with `key` on `entity`, when the actor sees it. */
const visibleActionForm = (
  module: ModuleManifest,
  entity: string,
  key: string,
  allowed: (permission: string) => boolean,
) =>
  (module.admin?.views ?? []).find(
    (view) =>
      view.kind === 'form' &&
      view.entity === entity &&
      view.form?.mode === 'action' &&
      view.form.key === key &&
      viewVisible(module, view, allowed),
  );
/**
 * Machines boards and lists move with, by name: only those are contract
 * (ADR-019 §6, ADR-024 §2).
 */
function boardMachines(module: ModuleManifest) {
  return (module.admin?.views ?? []).flatMap((view) => {
    const name = movingMachineName(view);
    const machine = stateMachineSchema.safeParse(
      name ? module.stateMachines?.[name] : undefined,
    );
    return name && machine.success && machine.data.entity === view.entity
      ? [{ name, machine: machine.data }]
      : [];
  });
}
/**
 * ADR-026 §6.3: enabled edges that open an action form, for the detail page;
 * undefined when no edge names the form. An empty list (every edge switched
 * off) hides the button: the admin cannot fill the target and source inputs.
 * The command is the form's own, so its permission is already checked.
 */
function actionTransitions(
  module: ModuleManifest,
  view: View,
  config: Readonly<Record<string, unknown>> | undefined,
) {
  const key = view.form?.key;
  if (view.form?.mode !== 'action' || !key) return undefined;
  const machines = boardMachines(module).filter(
    ({ machine }) =>
      machine.entity === view.entity &&
      machine.transitions.some((transition) => transition.form === key),
  );
  if (!machines.length) return undefined;
  return machines.flatMap(({ name, machine }) =>
    machine.transitions
      .filter(
        (transition) =>
          transition.form === key &&
          transitionEnabled(transition, name, config),
      )
      .map((transition) => ({
        field: machine.field,
        from: transition.from,
        to: transition.to,
        toInput: transition.toInput,
        expectedFromInput: transition.expectedFromInput,
      })),
  );
}
/**
 * Board columns in enum order and the transitions this actor may run now:
 * command permitted and optional switch on (ADR-019 §2). A reader keeps the
 * columns and gets no transitions; the command still re-checks every move.
 * A list with `moveWith` gets the same block for its status cell, keyed by
 * the machine's field (ADR-024 §2); without `moveWith` it gets none.
 */
function boardMetadata(
  module: ModuleManifest,
  view: View,
  allowed: (permission: string) => boolean,
  config: Readonly<Record<string, unknown>> | undefined,
) {
  const machineName = movingMachineName(view);
  const machine = stateMachineSchema.safeParse(
    machineName ? module.stateMachines?.[machineName] : undefined,
  );
  const field =
    view.kind === 'list'
      ? machine.success && machine.data.entity === view.entity
        ? machine.data.field
        : undefined
      : view.groupBy;
  const column =
    module.tables[view.entity.split('.')[1] ?? '']?.columns[field ?? ''];
  if (!field || column?.kind !== 'enum') return undefined;
  return {
    field,
    columns: (column.enumValues ?? []).map((value) => ({
      value,
      labelKey: enumLabelKey(view.entity, field, value),
    })),
    transitions:
      machine.success && machineName
        ? machine.data.transitions
            .filter(
              (transition) =>
                transitionEnabled(transition, machineName, config) &&
                module.commands.some(
                  (command) =>
                    command.name === transition.command &&
                    allowed(command.permission),
                ) &&
                // ADR-026 §6.3: an edge whose form the actor cannot open
                // cannot be moved along either.
                (transition.form === undefined ||
                  !!visibleActionForm(
                    module,
                    view.entity,
                    transition.form,
                    allowed,
                  )),
            )
            .map((transition) => ({
              from: transition.from,
              to: transition.to,
              command: transition.command,
              idInput: transition.idInput,
              toInput: transition.toInput,
              expectedFromInput: transition.expectedFromInput,
              ...(transition.form === undefined
                ? {}
                : { form: transition.form }),
            }))
        : [],
  };
}

/** Entities of a module that accept custom fields (ADR-021 §3). */
export function customEntities(module: ModuleManifest): string[] {
  return Object.entries(module.tables)
    .filter(([, table]) => table.custom === true)
    .map(([name]) => `${module.id}.${name}`);
}

/**
 * ADR-021 §5: active fields of each `custom` entity whose list the actor may
 * read. Kinds this release does not know never reach here (§8.4).
 */
function customFieldsMetadata(
  module: ModuleManifest,
  allowed: (permission: string) => boolean,
  definitions: ReadonlyMap<string, readonly CustomFieldDefinition[]>,
  // ADR-025 §3.2: a Relation field whose target module is off is hidden.
  modules: readonly ModuleManifest[],
) {
  const entries = customEntities(module)
    .filter((entity) =>
      module.queries.some(
        (query) =>
          query.collection?.entity === entity &&
          isListCollection(query.collection) &&
          allowed(query.permission),
      ),
    )
    .map(
      (entity) =>
        [
          entity,
          visibleCustomFields(definitions.get(entity) ?? [], modules).map(
            customFieldMetadataItem,
          ),
        ] as const,
    );
  return entries.length ? { customFields: Object.fromEntries(entries) } : {};
}

/**
 * ADR-025 §3.2 (làm rõ 25/12/2026): the tables of an active module that
 * declare `relationTarget`, with their label, for the admin's target picker
 * and the label of an existing field's target. Structure only, no data, so
 * not filtered by permission; `define_custom_field` stays the gate.
 */
function relationTargetsMetadata(module: ModuleManifest) {
  const targets = Object.entries(module.tables)
    .filter(([, table]) => table.relationTarget)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([table, meta]) => ({
      entity: `${module.id}.${table}`,
      labelKey: meta.labelKey,
    }));
  return targets.length ? { relationTargets: targets } : {};
}

/**
 * ADR-009 §6, ADR-005 C3: what this module adds to entities of other modules,
 * keyed by the target entity. Fields carry the extension table's label key,
 * kind and enum values so the admin can render them like its own columns.
 * Hidden without the extension's own read permission.
 */
function extendsMetadata(
  module: ModuleManifest,
  allowed: (permission: string) => boolean,
) {
  const entries: Record<
    string,
    Array<{
      namespace: string;
      table: string;
      fields: Array<{
        field: string;
        kind: string;
        labelKey?: string;
        enumValues?: string[];
      }>;
    }>
  > = {};
  for (const extension of module.extends ?? []) {
    if (!allowed(extension.permission)) continue;
    const columns = module.tables[extension.table]?.columns ?? {};
    const entry = {
      namespace: extension.namespace,
      table: extension.table,
      fields: extension.fields.map((field) => {
        const column = columns[field];
        return {
          field,
          kind: column?.kind ?? 'text',
          ...(column?.labelKey ? { labelKey: column.labelKey } : {}),
          ...(column?.enumValues ? { enumValues: [...column.enumValues] } : {}),
        };
      }),
    };
    (entries[extension.entity] ??= []).push(entry);
  }
  return entries;
}

/**
 * ADR-019 §5, ADR-024 §3, ADR-026 §7, §9 E: visible columns of a table for a
 * list view, a detail view or a related block of the child table. `entity` is
 * the table's entity, used for enum label keys.
 */
function columnsMetadata(
  entity: string,
  table: Table | undefined,
  fields: readonly string[],
  modules: readonly ModuleManifest[],
  allowed: (permission: string) => boolean,
) {
  return fields.map((field) => {
    const column = table?.columns[field];
    const ref = column?.ref;
    return {
      field,
      kind: column?.kind ?? 'text',
      ...(ref &&
      modules.some((target) =>
        target.admin?.views.some(
          (candidate) =>
            candidate.kind === 'detail' &&
            candidate.entity === ref &&
            allowed(candidate.permission) &&
            target.queries.some(
              (query) =>
                query.name === candidate.query && allowed(query.permission),
            ),
        ),
      )
        ? { ref }
        : {}),
      ...(column?.enumValues
        ? {
            enumLabels: Object.fromEntries(
              column.enumValues.map((value) => [
                value,
                enumLabelKey(entity, field, value),
              ]),
            ),
          }
        : {}),
      ...(column?.labelKey ? { labelKey: column.labelKey } : {}),
      ...(column?.readOnly || column?.derived || column?.autoNumber
        ? { readOnly: true as const }
        : {}),
    };
  });
}

/** Only active manifests supplied by the workspace gate may reach this projector. */
export function workspaceSchema(
  modules: readonly ModuleManifest[],
  actor: CommandActor,
  // Effective configuration per module id (ADR-019 §2 optional transitions).
  configs: ReadonlyMap<string, Readonly<Record<string, unknown>>> = new Map(),
  // Active custom field definitions by entity (C16-S03); without it the
  // projection omits `customFields` (pure callers without a database).
  customFields?: ReadonlyMap<string, readonly CustomFieldDefinition[]>,
): WorkspaceSchema {
  const allowed = (permission: string) =>
    actor.kind === 'user' && actor.permissions.has(permission);
  const visible = modules.map((module) => ({
    id: module.id,
    labelKey: module.labelKey,
    ...(module.admin?.icon === undefined ? {} : { icon: module.admin.icon }),
    views: (module.admin?.views ?? [])
      .filter((view) => viewVisible(module, view, allowed))
      .map((view) => ({
        entity: view.entity,
        kind: view.kind,
        labelKey:
          module.tables[view.entity.split('.')[1] ?? '']?.labelKey ??
          module.labelKey,
        ...(view.query ? { query: view.query } : {}),
        ...(view.command ? { command: view.command } : {}),
        ...(view.form ? { formMode: view.form.mode } : {}),
        ...(view.kind === 'form' && view.form
          ? (() => {
              const command = module.commands.find(
                (candidate) => candidate.name === view.command,
              );
              const table = module.tables[view.entity.split('.')[1] ?? ''];
              if (!command || !table) return {};
              const transitions = actionTransitions(
                module,
                view,
                configs.get(module.id),
              );
              // ADR-026 §6.9 D: a create form whose quote suggests header
              // defaults calls quote as soon as it opens.
              const quote = view.form.quote
                ? module.queries.find(
                    (candidate) => candidate.name === view.form?.quote,
                  )
                : undefined;
              const quoteOnOpen =
                view.form.mode === 'create' &&
                quote !== undefined &&
                Object.hasOwn(
                  jsonObjectShape(quote.output, 'output').properties,
                  'defaults',
                );
              return {
                form: {
                  ...(view.form.key ? { key: view.form.key } : {}),
                  ...(view.form.labelKey
                    ? { labelKey: view.form.labelKey }
                    : {}),
                  // K01-P5 (#310): present only when declared.
                  ...(view.form.titleKey
                    ? { titleKey: view.form.titleKey }
                    : {}),
                  ...(view.form.bodyKey ? { bodyKey: view.form.bodyKey } : {}),
                  ...(view.form.tone ? { tone: view.form.tone } : {}),
                  ...(view.form.placement
                    ? { placement: view.form.placement }
                    : {}),
                  // ADR-026 §6.8 C (K01-P6): present only when declared.
                  ...(view.form.doneKey ? { doneKey: view.form.doneKey } : {}),
                  ...(view.form.prefill
                    ? { prefill: { ...view.form.prefill } }
                    : {}),
                  ...(view.form.idInput ? { idInput: view.form.idInput } : {}),
                  idOutput: view.form.idOutput,
                  ...(view.form.mode === 'edit' &&
                  command.inverse.kind === 'command'
                    ? { undoable: true as const }
                    : {}),
                  fields: labelledFields(
                    view.entity,
                    adminFormFields(view, table.columns, command),
                  ),
                  ...(view.form.parent
                    ? {
                        parent: {
                          input: view.form.parent.input,
                          entity: view.form.parent.entity,
                        },
                      }
                    : {}),
                  ...(view.form.availableWhen
                    ? {
                        availableWhen: {
                          field: view.form.availableWhen.field,
                          in: [...view.form.availableWhen.in],
                        },
                      }
                    : {}),
                  ...(quoteOnOpen ? { quoteOnOpen: true as const } : {}),
                  ...(transitions ? { transitions } : {}),
                  ...documentFormMetadata(module, view, command, allowed),
                },
              };
            })()
          : {}),
        ...(view.kind === 'kanban' || (view.kind === 'list' && view.moveWith)
          ? (() => {
              const board = boardMetadata(
                module,
                view,
                allowed,
                configs.get(module.id),
              );
              return board ? { board } : {};
            })()
          : {}),
        ...(view.kind === 'list' ||
        view.kind === 'detail' ||
        view.kind === 'kanban'
          ? (() => {
              const table = module.tables[view.entity.split('.')[1] ?? ''];
              const collection = module.queries.find(
                (query) => query.name === view.query,
              )?.collection;
              return {
                ...(table?.titleField ? { titleField: table.titleField } : {}),
                search: collection?.search === true,
                ...(view.kind === 'detail'
                  ? {
                      related: (view.related ?? []).flatMap((key) => {
                        const entity = `${module.id}.${key}`;
                        const target = module.tables[key];
                        const list = module.admin?.views.find(
                          (candidate) =>
                            candidate.kind === 'list' &&
                            candidate.entity === entity &&
                            allowed(candidate.permission),
                        );
                        const query = module.queries.find(
                          (candidate) =>
                            candidate.name === list?.query &&
                            allowed(candidate.permission),
                        );
                        const field = Object.entries(
                          target?.columns ?? {},
                        ).find(
                          ([field, column]) =>
                            column.kind === 'ref' &&
                            column.ref === view.entity &&
                            query?.collection?.filters?.includes(field),
                        )?.[0];
                        const sort = Object.entries(list?.defaultSort ?? {})[0];
                        return query && field && target?.titleField
                          ? [
                              {
                                entity,
                                query: query.name,
                                field,
                                titleField: target.titleField,
                                labelKey: target.labelKey,
                                columns: columnsMetadata(
                                  entity,
                                  target,
                                  list?.columns ?? [],
                                  modules,
                                  allowed,
                                ),
                                ...(sort
                                  ? { sort: { field: sort[0], dir: sort[1] } }
                                  : {}),
                              },
                            ]
                          : [];
                      }),
                    }
                  : {}),
                ...(view.kind === 'list'
                  ? {
                      sorts: (collection?.sorts ?? []).flatMap((field) => {
                        const column = table?.columns[field];
                        return column?.labelKey
                          ? [
                              {
                                field,
                                kind: column.kind,
                                labelKey: column.labelKey,
                              },
                            ]
                          : [];
                      }),
                      ...(collection?.defaultSort
                        ? { defaultSort: collection.defaultSort }
                        : {}),
                    }
                  : {}),
                namedFilters: Object.fromEntries(
                  Object.entries(collection?.namedFilters ?? {}).filter(
                    ([key]) => view.namedFilters?.includes(key),
                  ),
                ),
                filters: (view.filters ?? []).map((field) => {
                  const column = table?.columns[field];
                  const target = column?.ref;
                  const targetModule = modules.find(
                    (candidate) => candidate.id === target?.split('.')[0],
                  );
                  const targetTable =
                    targetModule?.tables[target?.split('.')[1] ?? ''];
                  const lookup = targetModule?.queries.find(
                    (q) =>
                      q.collection !== undefined &&
                      q.collection.entity === target &&
                      isCoreListQuery(q) &&
                      !!targetTable?.titleField &&
                      q.collection.fields.includes(targetTable.titleField) &&
                      allowed(q.permission),
                  );
                  // Without a readable list source, omit picker metadata so the
                  // admin does not offer a control that cannot load choices.
                  return {
                    field,
                    kind: column?.kind ?? 'text',
                    labelKey: column?.labelKey,
                    ...(column?.enumValues
                      ? {
                          enumLabels: Object.fromEntries(
                            column.enumValues.map((value) => [
                              value,
                              enumLabelKey(view.entity, field, value),
                            ]),
                          ),
                        }
                      : {}),
                    ...(lookup && targetTable?.titleField
                      ? {
                          query: lookup.name,
                          titleField: targetTable.titleField,
                        }
                      : {}),
                  };
                }),
                columns: columnsMetadata(
                  view.entity,
                  table,
                  view.columns ?? [],
                  modules,
                  allowed,
                ),
              };
            })()
          : {}),
      })),
    ...(() => {
      const entries = extendsMetadata(module, allowed);
      return Object.keys(entries).length ? { extends: entries } : {};
    })(),
    screens: (module.admin?.screens ?? [])
      .filter((screen) => allowed(screen.permission))
      .map(({ id, labelKey }) => ({ id, labelKey })),
    ...(customFields
      ? customFieldsMetadata(module, allowed, customFields, modules)
      : {}),
    ...relationTargetsMetadata(module),
    ...(() => {
      const references = Object.entries(
        module.admin?.referenceQueries ?? {},
      ).flatMap(([entity, name]) => {
        const query = module.queries.find(
          (candidate) =>
            candidate.name === name && allowed(candidate.permission),
        );
        const titleField =
          module.tables[entity.split('.')[1] ?? '']?.titleField;
        return query && titleField
          ? [[entity, { query: query.name, titleField }] as const]
          : [];
      });
      return references.length
        ? { references: Object.fromEntries(references) }
        : {};
    })(),
  }));
  return {
    modules: visible,
    schemaHash: createHash('sha256')
      .update(JSON.stringify(visible))
      .digest('hex'),
  };
}

export const workspaceSchemaQuery = defineQuery({
  name: 'platform.get_workspace_schema',
  permission: 'identity.view_workspace',
  input: z.strictObject({}),
  output: workspaceSchemaOutput,
  async handler(
    context: CollectionContext & {
      modules: readonly ModuleManifest[];
      db?: Transaction<unknown>;
      workspaceId?: string;
    },
  ) {
    // Optional transitions need the workspace's effective configuration.
    const configs =
      context.db && context.workspaceId
        ? await readModuleConfigs(
            context.db,
            context.workspaceId,
            context.modules.filter((module) => module.core),
          )
        : new Map<string, Record<string, unknown>>();
    // ADR-021 §5: definitions are data, read in the same transaction; they
    // enter `schemaHash` so admin and agent reload when a field changes.
    const customFields =
      context.db && context.workspaceId
        ? await readCustomFieldsByEntity(
            context.db,
            context.workspaceId,
            context.modules.flatMap(customEntities),
          )
        : undefined;
    return workspaceSchema(
      context.modules,
      context.actor,
      configs,
      customFields,
    );
  },
});
