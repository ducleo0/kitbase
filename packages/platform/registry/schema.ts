import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  defineQuery,
  isCoreListQuery,
  type CollectionContext,
} from '../../sdk/src/query.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { adminFormFields } from '../../sdk/src/admin-form.js';
import {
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

type View = NonNullable<ModuleManifest['admin']>['views'][number];
/**
 * Board columns in enum order and the transitions this actor may run now:
 * command permitted and optional switch on (ADR-019 §2). A reader keeps the
 * columns and gets no transitions; the command still re-checks every move.
 */
function boardMetadata(
  module: ModuleManifest,
  view: View,
  allowed: (permission: string) => boolean,
  config: Readonly<Record<string, unknown>> | undefined,
) {
  const field = view.groupBy;
  const column =
    module.tables[view.entity.split('.')[1] ?? '']?.columns[field ?? ''];
  if (!field || column?.kind !== 'enum') return undefined;
  const machineName = view.moveWith?.startsWith('stateMachine:')
    ? view.moveWith.slice('stateMachine:'.length)
    : undefined;
  const machine = stateMachineSchema.safeParse(
    machineName ? module.stateMachines?.[machineName] : undefined,
  );
  return {
    field,
    columns: (column.enumValues ?? []).map((value) => ({
      value,
      labelKey: `${view.entity}.${field}.${value}`,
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
                ),
            )
            .map((transition) => ({
              from: transition.from,
              to: transition.to,
              command: transition.command,
              idInput: transition.idInput,
              toInput: transition.toInput,
              expectedFromInput: transition.expectedFromInput,
            }))
        : [],
  };
}

/** Only active manifests supplied by the workspace gate may reach this projector. */
export function workspaceSchema(
  modules: readonly ModuleManifest[],
  actor: CommandActor,
  // Effective configuration per module id (ADR-019 §2 optional transitions).
  configs: ReadonlyMap<string, Readonly<Record<string, unknown>>> = new Map(),
): WorkspaceSchema {
  const allowed = (permission: string) =>
    actor.kind === 'user' && actor.permissions.has(permission);
  const visible = modules.map((module) => ({
    id: module.id,
    labelKey: module.labelKey,
    ...(module.admin?.icon === undefined ? {} : { icon: module.admin.icon }),
    views: (module.admin?.views ?? [])
      .filter(
        (view) =>
          allowed(view.permission) &&
          (!view.query ||
            module.queries.some(
              (query) => query.name === view.query && allowed(query.permission),
            )) &&
          (!view.command ||
            module.commands.some(
              (command) =>
                command.name === view.command && allowed(command.permission),
            )),
      )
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
              return {
                form: {
                  ...(view.form.idInput ? { idInput: view.form.idInput } : {}),
                  idOutput: view.form.idOutput,
                  fields: adminFormFields(view, table.columns, command).map(
                    ({ enumValues, ...field }) => ({
                      ...field,
                      ...(enumValues
                        ? {
                            enumLabels: Object.fromEntries(
                              enumValues.map((value) => [
                                value,
                                `${view.entity}.${field.field}.${value}`,
                              ]),
                            ),
                          }
                        : {}),
                    }),
                  ),
                },
              };
            })()
          : {}),
        ...(view.kind === 'kanban'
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
                              `${view.entity}.${field}.${value}`,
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
                columns: (view.columns ?? []).map((field) => ({
                  field,
                  kind: table?.columns[field]?.kind ?? 'text',
                  ...(table?.columns[field]?.ref &&
                  modules.some((target) =>
                    target.admin?.views.some(
                      (candidate) =>
                        candidate.kind === 'detail' &&
                        candidate.entity === table.columns[field]?.ref &&
                        allowed(candidate.permission) &&
                        target.queries.some(
                          (query) =>
                            query.name === candidate.query &&
                            allowed(query.permission),
                        ),
                    ),
                  )
                    ? { ref: table.columns[field].ref }
                    : {}),
                  ...(table?.columns[field]?.enumValues
                    ? {
                        enumLabels: Object.fromEntries(
                          table.columns[field].enumValues.map((value) => [
                            value,
                            `${view.entity}.${field}.${value}`,
                          ]),
                        ),
                      }
                    : {}),
                  ...(table?.columns[field]?.labelKey
                    ? { labelKey: table.columns[field].labelKey }
                    : {}),
                  ...(table?.columns[field]?.readOnly ||
                  table?.columns[field]?.derived ||
                  table?.columns[field]?.autoNumber
                    ? { readOnly: true as const }
                    : {}),
                })),
              };
            })()
          : {}),
      })),
    screens: (module.admin?.screens ?? [])
      .filter((screen) => allowed(screen.permission))
      .map(({ id, labelKey }) => ({ id, labelKey })),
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
    return workspaceSchema(context.modules, context.actor, configs);
  },
});
