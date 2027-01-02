import { z } from 'zod';
import {
  adminFieldKinds,
  pickColumnKinds,
  pickStatusTones,
} from './admin-form.js';
import { moduleIconNames } from './module.js';

const formField = z.object({
  input: z.string(),
  field: z.string(),
  kind: z.enum(adminFieldKinds),
  labelKey: z.string().optional(),
  hintKey: z.string().optional(),
  required: z.boolean(),
  nullable: z.boolean(),
  maxLength: z.number().int().positive().optional(),
  enumLabels: z.record(z.string(), z.string()).optional(),
  signed: z.literal(true).optional(),
  ref: z.string().optional(),
});
/** A read-only column shown from the quote output (ADR-026 §6.2). */
const quoteColumn = z.object({
  field: z.string(),
  kind: z.string(),
  labelKey: z.string().optional(),
});
/**
 * ADR-021 §5, ADR-025 §1, §7.1: an active workspace custom field. `label` and
 * option labels are business data shown as typed, not copy keys. `id` is the
 * `fieldId` the field management commands take (ADR-021 "Làm rõ" 25/12/2026).
 */
export const customFieldMetadata = z.object({
  id: z.uuid(),
  key: z.string(),
  kind: z.string(),
  label: z.string(),
  pii: z.boolean(),
  position: z.number().int(),
  sortable: z.boolean(),
  enumValues: z
    .array(
      z.object({
        value: z.string(),
        label: z.string(),
        archived: z.boolean(),
        color: z.number().int(),
      }),
    )
    .optional(),
  scale: z.number().int().optional(),
  target: z.string().optional(),
  multiple: z.boolean().optional(),
});
/**
 * `platform.list_custom_fields` (ADR-021 "Làm rõ" 25/12/2026, #269): every
 * field of one entity, active ones (by `position`, `key`) then archived ones
 * (by `key`). Owner-only; never part of `schemaHash`.
 */
export const customFieldListItem = customFieldMetadata.extend({
  status: z.enum(['active', 'archived']),
});
export const customFieldListOutput = z.object({
  fields: z.array(customFieldListItem),
});
export type CustomFieldListItem = z.infer<typeof customFieldListItem>;
/**
 * ADR-019 §5, ADR-024 §3, ADR-026 §7, §9 E: one visible column of a list or
 * detail view, shared with the `columns` of a related block.
 */
const workspaceColumn = z.object({
  field: z.string(),
  kind: z.string(),
  ref: z.string().optional(),
  labelKey: z.string().optional(),
  enumLabels: z.record(z.string(), z.string()).optional(),
  // ADR-026 §3.1, §4, §7: `readOnly`, `derived` or `autoNumber`; no editor.
  readOnly: z.literal(true).optional(),
});
export const workspaceSchemaOutput = z.object({
  schemaHash: z.string(),
  modules: z.array(
    z.object({
      id: z.string(),
      labelKey: z.string(),
      // ADR-019 §7: present only when the manifest declares `admin.icon`.
      icon: z.enum(moduleIconNames).optional(),
      views: z.array(
        z.object({
          entity: z.string(),
          kind: z.enum(['list', 'detail', 'form', 'kanban']),
          labelKey: z.string(),
          query: z.string().optional(),
          command: z.string().optional(),
          formMode: z.enum(['create', 'edit', 'action']).optional(),
          // ADR-019 §3: present only for forms declared with full metadata.
          form: z
            .object({
              // ADR-026 §6.4: present when several forms share entity + mode.
              key: z.string().optional(),
              // K01-P4: button and dialog title of action and parent forms.
              labelKey: z.string().optional(),
              // K01-P5 (#310): dialog title with {code}/{name} of the source
              // record, consequence sentence, danger tone, and the inputs
              // filled from columns of the source record already read.
              titleKey: z.string().optional(),
              bodyKey: z.string().optional(),
              tone: z.literal('danger').optional(),
              // ADR-026 §6.7, §6.8 D, §6.9 A: action, edit or parent create
              // form never primary, kept in "…".
              placement: z.literal('menu').optional(),
              // ADR-026 §6.8 C (K01-P6): toast after the command ran,
              // {code}/{name} from the source or saved record.
              doneKey: z.string().optional(),
              prefill: z.record(z.string(), z.string()).optional(),
              idInput: z.string().optional(),
              idOutput: z.string(),
              // ADR-024 §1.5: edit form whose command has a command inverse,
              // so a save from a cell can be undone. Absent: cells read-only.
              undoable: z.literal(true).optional(),
              fields: z.array(formField),
              // ADR-026 §6.3: create form opened from the parent's detail page.
              parent: z
                .object({ input: z.string(), entity: z.string() })
                .optional(),
              // ADR-026 §6.3, §6.8 D, §6.9 A: action, edit or parent create
              // form; states that show the button (edit: the way in and
              // editable grid cells; parent: states of the parent record).
              availableWhen: z
                .object({ field: z.string(), in: z.array(z.string()) })
                .optional(),
              // ADR-026 §6.9 D: create form whose quote output declares
              // header `defaults`; the admin calls quote as soon as it opens.
              quoteOnOpen: z.literal(true).optional(),
              // ADR-026 §6.3: enabled board edges that open this action form;
              // the record's state picks the edge whose inputs the admin fills.
              transitions: z
                .array(
                  z.object({
                    field: z.string(),
                    from: z.string(),
                    to: z.string(),
                    toInput: z.string(),
                    expectedFromInput: z.string(),
                  }),
                )
                .optional(),
              // ADR-026 §6.1: child lines of the document.
              lines: z
                .object({
                  input: z.string(),
                  entity: z.string(),
                  labelKey: z.string(),
                  query: z.string(),
                  parentColumn: z.string(),
                  lineIdInput: z.string(),
                  min: z.number().int().nonnegative(),
                  max: z.number().int().positive(),
                  fields: z.array(formField),
                  // ADR-026 §6.8 A (K01-P6): multi-pick of items, as declared.
                  picker: z
                    .object({
                      input: z.string(),
                      quantityInput: z.string(),
                      query: z.string(),
                      columns: z.array(
                        z.object({
                          field: z.string(),
                          kind: z.enum(pickColumnKinds),
                          labelKey: z.string().optional(),
                        }),
                      ),
                      status: z
                        .object({
                          field: z.string(),
                          values: z.record(
                            z.string(),
                            z.object({
                              key: z.string(),
                              tone: z.enum(pickStatusTones),
                            }),
                          ),
                        })
                        .optional(),
                      keys: z.object({
                        title: z.string(),
                        hint: z.string(),
                        picked: z.string(),
                        submit: z.string(),
                        empty: z.string().optional(),
                        emptyBody: z.string().optional(),
                      }),
                    })
                    .optional(),
                  // ADR-026 §6.9 B (K01-P7): prefilled lines, only when declared.
                  initial: z
                    .object({
                      query: z.string(),
                      input: z.string(),
                      quantityInput: z.string(),
                    })
                    .optional(),
                })
                .optional(),
              // ADR-026 §6.7: lines without a child table; first data from
              // `query`, a `text_list` field holds one value per row.
              valueLines: z
                .object({
                  input: z.string(),
                  query: z.string(),
                  min: z.number().int().nonnegative(),
                  max: z.number().int().positive(),
                  fields: z.array(
                    z.object({
                      input: z.string(),
                      kind: z.enum(['text', 'text_list']),
                      labelKey: z.string(),
                      hintKey: z.string().optional(),
                      required: z.boolean(),
                      maxLength: z.number().int().positive().optional(),
                    }),
                  ),
                  keys: z.object({
                    line: z.string(),
                    add: z.string(),
                    remove: z.string(),
                    value: z.string().optional(),
                    addValue: z.string().optional(),
                    removeValue: z.string().optional(),
                    savedHint: z.string().optional(),
                  }),
                })
                .optional(),
              // ADR-026 §6.2: only when the actor may run the quote query.
              quote: z
                .object({
                  query: z.string(),
                  inputs: z.array(z.string()),
                  values: z.array(quoteColumn),
                  lineValues: z.array(quoteColumn),
                })
                .optional(),
            })
            .optional(),
          titleField: z.string().optional(),
          // ADR-019 §2: kanban, and list with `moveWith` (ADR-024 §2: the
          // status cell). Columns follow enum order; transitions are those
          // this actor may run under the effective configuration.
          board: z
            .object({
              field: z.string(),
              columns: z.array(
                z.object({ value: z.string(), labelKey: z.string() }),
              ),
              transitions: z.array(
                z.object({
                  from: z.string(),
                  to: z.string(),
                  command: z.string(),
                  idInput: z.string(),
                  toInput: z.string(),
                  expectedFromInput: z.string(),
                  // ADR-026 §6.3: key of the action form to open first.
                  form: z.string().optional(),
                }),
              ),
            })
            .optional(),
          related: z
            .array(
              z.object({
                entity: z.string(),
                query: z.string(),
                field: z.string(),
                titleField: z.string(),
                labelKey: z.string(),
                // ADR-026 §9 E (K01-P7): columns of the child table's list
                // view, same shape as the view `columns`.
                columns: z.array(workspaceColumn).optional(),
                sort: z
                  .object({ field: z.string(), dir: z.enum(['asc', 'desc']) })
                  .optional(),
              }),
            )
            .optional(),
          search: z.boolean().optional(),
          namedFilters: z
            .record(
              z.string(),
              z.object({
                labelKey: z.string(),
                filter: z.record(z.string(), z.record(z.string(), z.unknown())),
                markRows: z.literal(true).optional(),
              }),
            )
            .optional(),
          filters: z
            .array(
              z.object({
                field: z.string(),
                kind: z.string(),
                labelKey: z.string().optional(),
                enumLabels: z.record(z.string(), z.string()).optional(),
                query: z.string().optional(),
                titleField: z.string().optional(),
              }),
            )
            .optional(),
          // ADR-024 §3 (C05-S16): list views only. Labelled fields of the
          // query's `sorts`; the query's own default applies without a sort.
          sorts: z
            .array(
              z.object({
                field: z.string(),
                kind: z.string(),
                labelKey: z.string(),
              }),
            )
            .optional(),
          defaultSort: z
            .object({ field: z.string(), dir: z.enum(['asc', 'desc']) })
            .optional(),
          columns: z.array(workspaceColumn).optional(),
        }),
      ),
      // ADR-009 §6, ADR-005 C3: fields this module adds to another module's
      // entity, keyed by the target entity; omitted without read permission.
      extends: z
        .record(
          z.string(),
          z.array(
            z.object({
              namespace: z.string(),
              table: z.string(),
              fields: z.array(
                z.object({
                  field: z.string(),
                  kind: z.string(),
                  labelKey: z.string().optional(),
                  enumValues: z.array(z.string()).optional(),
                }),
              ),
            }),
          ),
        )
        .optional(),
      screens: z.array(z.object({ id: z.string(), labelKey: z.string() })),
      // ADR-021 §5: per entity declaring `custom` whose list the actor may
      // read, its active fields in display order (empty array when none).
      customFields: z
        .record(z.string(), z.array(customFieldMetadata))
        .optional(),
      // ADR-025 §3.2 (làm rõ 25/12/2026): tables of this active module a
      // Relation field may point to, with the table label. No data; shown to
      // every reader of the module's metadata.
      relationTargets: z
        .array(z.object({ entity: z.string(), labelKey: z.string() }))
        .optional(),
      // ADR-019 §4: only entities whose title query the actor may read.
      references: z
        .record(
          z.string(),
          z.object({ query: z.string(), titleField: z.string() }),
        )
        .optional(),
    }),
  ),
});
export type WorkspaceSchema = z.infer<typeof workspaceSchemaOutput>;
