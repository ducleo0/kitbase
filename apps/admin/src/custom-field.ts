// C16-S05 · Pure rules of the "add column" flow: the 14 kinds in the order of
// flow C05 T20, the field form state, the command inputs and the mapping of
// a refusal to copy. No React, no I/O except `runFieldCommand`.
import { z } from 'zod';
import {
  CUSTOM_FIELD_LIMIT,
  LABEL_MAX,
  customFieldCodes,
  labelLength,
  normalizeLabel,
} from '../../../packages/platform/fields/definition.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { vi } from './i18n/vi.js';

export type CopyKey = keyof typeof vi;
export type CustomFieldMeta = NonNullable<
  WorkspaceSchema['modules'][number]['customFields']
>[string][number];

export const fieldLimit = CUSTOM_FIELD_LIMIT;
export const permissionManageFields = 'platform.manage_custom_fields';
/** Column name prefix of a custom field in list rows and `filter` (ADR-021 §5). */
export const customFieldPath = (key: string) => `custom.${key}`;

/**
 * A list column made from a custom field; `label` is the owner's own text.
 * C16-S06 (ADR-025 §4): editable on the cell by kind, except Relation (S07).
 */
export const customColumn = (field: CustomFieldMeta) => ({
  field: customFieldPath(field.key),
  kind: field.kind,
  label: field.label,
  ...(field.kind === 'relation' ? { readOnly: true as const } : {}),
  custom: field,
});

/** T20: this order, English names (copy `admin.kind.*`). */
export const fieldKinds = [
  { kind: 'text', copy: 'admin.kind.text' },
  { kind: 'longtext', copy: 'admin.kind.longtext' },
  { kind: 'number', copy: 'admin.kind.number' },
  { kind: 'money', copy: 'admin.kind.money' },
  { kind: 'bool', copy: 'admin.kind.bool' },
  { kind: 'date', copy: 'admin.kind.date' },
  { kind: 'datetime', copy: 'admin.kind.datetime' },
  { kind: 'enum', copy: 'admin.kind.enum' },
  { kind: 'multi_select', copy: 'admin.kind.multi' },
  { kind: 'phone', copy: 'admin.kind.phone' },
  { kind: 'email', copy: 'admin.kind.email' },
  { kind: 'url', copy: 'admin.kind.link' },
  { kind: 'rating', copy: 'admin.kind.rating' },
  { kind: 'relation', copy: 'admin.kind.relation' },
] as const satisfies readonly { kind: string; copy: CopyKey }[];
export type FieldKind = (typeof fieldKinds)[number]['kind'];

export const kindName = (kind: string): string => {
  const found = fieldKinds.find((item) => item.kind === kind);
  return found ? vi[found.copy] : kind;
};
export const hasOptions = (kind: string) =>
  kind === 'enum' || kind === 'multi_select';
/** T13: phone and email default to "contains personal data". */
export const defaultPii = (kind: string) =>
  kind === 'phone' || kind === 'email';

/** Kinds that match the typed words (the English name, any case). */
export function filterKinds(term: string) {
  const text = term.trim().toLocaleLowerCase('en');
  return fieldKinds.filter(
    (item) => !text || vi[item.copy].toLocaleLowerCase('en').includes(text),
  );
}

/** T21, T31: the example next to each decimal count, `1.235` to `1.234,5679`. */
export const decimalExample = (scale: number) =>
  new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: scale,
    maximumFractionDigits: scale,
  }).format(1234.56789);

export interface OptionDraft {
  /** Stable key for React; never sent. */
  id: number;
  /** Present for an option already saved. */
  value?: string;
  label: string;
  color: number;
  archived: boolean;
}
export interface FormState {
  label: string;
  pii: boolean;
  options: OptionDraft[];
  scale: number;
  target: string;
  multiple: boolean;
}
export interface RelationTarget {
  entity: string;
  labelKey: string;
}

let nextId = 1;
export const blankOption = (): OptionDraft => ({
  id: nextId++,
  label: '',
  color: 0,
  archived: false,
});

export function initialState(
  kind: string,
  existing: CustomFieldMeta | undefined,
  targets: readonly RelationTarget[],
): FormState {
  if (existing)
    return {
      label: existing.label,
      pii: existing.pii,
      options: (existing.enumValues ?? []).map((option) => ({
        id: nextId++,
        value: option.value,
        label: option.label,
        color: option.color,
        archived: option.archived,
      })),
      scale: existing.scale ?? 0,
      target: existing.target ?? targets[0]?.entity ?? '',
      multiple: existing.multiple ?? false,
    };
  return {
    label: '',
    pii: defaultPii(kind),
    options: hasOptions(kind) ? [blankOption()] : [],
    scale: 0,
    target: targets[0]?.entity ?? '',
    multiple: false,
  };
}

/** Modules a Relation may point at: the first list with a title column. */
export function relationTargets(schema: WorkspaceSchema): RelationTarget[] {
  return schema.modules.flatMap((module) => {
    const view = module.views.find(
      (item) => item.kind === 'list' && item.titleField,
    );
    return view ? [{ entity: view.entity, labelKey: module.labelKey }] : [];
  });
}

export interface FormErrors {
  name?: CopyKey | undefined;
  options?: CopyKey | undefined;
}
const filled = (option: OptionDraft) => normalizeLabel(option.label) !== '';

/** Flow "Nhánh lỗi": name required and at most 80, Select needs an option. */
export function validate(kind: string, state: FormState): FormErrors {
  const errors: FormErrors = {};
  const label = normalizeLabel(state.label);
  if (!label) errors.name = 'admin.field_name_required';
  else if (labelLength(label) > LABEL_MAX)
    errors.name = 'admin.field_name_too_long';
  if (hasOptions(kind)) {
    const kept = state.options.filter(
      (option) => option.value || filled(option),
    );
    const unnamed = kept.some((option) => !filled(option));
    if (unnamed || !kept.some((option) => !option.archived))
      errors.options = 'admin.options_required';
  }
  return errors;
}

/** Input of `platform.define_custom_field` (ADR-021 §6, ADR-025 §3.2). */
export function defineBody(entity: string, kind: string, state: FormState) {
  return {
    entity,
    kind,
    label: normalizeLabel(state.label),
    pii: state.pii,
    ...(hasOptions(kind)
      ? {
          enumValues: state.options.filter(filled).map((option) => ({
            label: normalizeLabel(option.label),
            color: option.color,
          })),
        }
      : {}),
    ...(kind === 'number' ? { scale: state.scale } : {}),
    ...(kind === 'relation'
      ? { target: state.target, multiple: state.multiple }
      : {}),
  };
}

/**
 * Input of `platform.update_custom_field`, or undefined when nothing changed.
 * Kind, `scale`, target and Một/Nhiều are not editable (T15).
 */
export function updateBody(
  field: CustomFieldMeta,
  fieldId: string,
  state: FormState,
) {
  const label = normalizeLabel(state.label);
  const options = hasOptions(field.kind)
    ? state.options
        .filter((option) => option.value || filled(option))
        .map((option) => ({
          ...(option.value ? { value: option.value } : {}),
          label: normalizeLabel(option.label),
          color: option.color,
          archived: option.archived,
        }))
    : undefined;
  const before = JSON.stringify(
    (field.enumValues ?? []).map(({ value, label: text, color, archived }) => ({
      value,
      label: text,
      color,
      archived,
    })),
  );
  const optionsChanged =
    options !== undefined &&
    JSON.stringify(
      options.map(({ value, label: text, color, archived }) => ({
        value,
        label: text,
        color,
        archived,
      })),
    ) !== before;
  const body = {
    fieldId,
    ...(label !== field.label ? { label } : {}),
    ...(state.pii !== field.pii ? { pii: state.pii } : {}),
    ...(optionsChanged ? { enumValues: options } : {}),
  };
  return Object.keys(body).length > 1 ? body : undefined;
}

/**
 * C16-S09 T03: the visible order after moving one field up or down. Undefined
 * at either end (the menu hides that move) or for a field not in the list.
 */
export function moveField(
  order: readonly string[],
  fieldId: string,
  direction: 'up' | 'down',
): string[] | undefined {
  const index = order.indexOf(fieldId);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= order.length) return undefined;
  const swap = order[target];
  if (swap === undefined) return undefined;
  const next = [...order];
  next[index] = swap;
  next[target] = fieldId;
  return next;
}

export type CommandOutcome =
  | { status: 'applied'; runId: string }
  | { status: 'rejected'; codes: string[] }
  | { status: 'offline' }
  | { status: 'session' }
  | { status: 'failed' };

const commandBody = z.object({
  status: z.string(),
  runId: z.string().optional(),
  code: z.string().optional(),
  details: z
    .object({ fieldCodes: z.record(z.string(), z.string()).optional() })
    .optional(),
});

/** One command on the command endpoint (the same call as a cell save). */
export async function runFieldCommand(
  workspaceId: string,
  name: string,
  input: unknown,
  idempotencyKey: string,
): Promise<CommandOutcome> {
  let response: Response;
  try {
    response = await fetch(`/api/w/${workspaceId}/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: [{ name, input }], idempotencyKey }),
    });
  } catch {
    return { status: 'offline' };
  }
  if (response.status === 401) return { status: 'session' };
  const parsed = commandBody.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return { status: 'failed' };
  const { status, runId, code, details } = parsed.data;
  if (status === 'applied' && runId) return { status, runId };
  if (status === 'rejected')
    return {
      status,
      codes: [code ?? '', ...Object.values(details?.fieldCodes ?? {})],
    };
  return { status: 'failed' };
}

export type Placed =
  | { at: 'banner'; text: string }
  | { at: 'name' | 'options'; key: CopyKey; text: string };
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

/** Where a refusal shows and which copy it uses (flow "Nhánh lỗi, quyền vòng 2"). */
export function placeRejection(codes: readonly string[]): Placed {
  const has = (code: string) => codes.includes(code);
  if (has(customFieldCodes.limitReached))
    return {
      at: 'banner',
      text: fill(vi['admin.field_limit'], { max: String(fieldLimit) }),
    };
  if (has(customFieldCodes.labelRequired))
    return {
      at: 'name',
      key: 'admin.field_name_required',
      text: vi['admin.field_name_required'],
    };
  if (has(customFieldCodes.labelTooLong))
    return {
      at: 'name',
      key: 'admin.field_name_too_long',
      text: vi['admin.field_name_too_long'],
    };
  if (has(customFieldCodes.optionsRequired))
    return {
      at: 'options',
      key: 'admin.options_required',
      text: vi['admin.options_required'],
    };
  if (has('workspace.forbidden'))
    return { at: 'banner', text: vi['admin.field_owner_only'] };
  return { at: 'banner', text: vi['admin.field_save_error'] };
}
