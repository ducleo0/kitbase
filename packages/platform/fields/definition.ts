// Pure rules for workspace custom field definitions (ADR-021 §1, ADR-025 §1).
// No I/O: commands load rows, call these and write the result.
import { z } from 'zod';

export const CUSTOM_FIELD_KINDS = [
  'text',
  'longtext',
  'number',
  'money',
  'bool',
  'date',
  'datetime',
  'enum',
  'multi_select',
  'phone',
  'email',
  'url',
  'rating',
  'relation',
] as const;
export type CustomFieldKind = (typeof CUSTOM_FIELD_KINDS)[number];
export const OPTION_KINDS: ReadonlySet<string> = new Set([
  'enum',
  'multi_select',
]);

/** Active fields per entity and workspace (ADR-021 §1; product decision 4). */
export const CUSTOM_FIELD_LIMIT = 30;
export const LABEL_MAX = 80;
export const OPTIONS_MAX = 100;
export const SCALE_MAX = 4;
/** 0 = no colour, 1-6 point at the `--kb-tag-1..6` tokens (ADR-025 §1). */
export const COLOR_MAX = 6;
export const POSITION_MAX = 10_000;
const KEY_BASE_MAX = 32;

export const customFieldCodes = {
  labelRequired: 'platform.custom_field.label_required',
  labelTooLong: 'platform.custom_field.label_too_long',
  optionsRequired: 'platform.custom_field.options_required',
  optionsTooMany: 'platform.custom_field.options_too_many',
  optionsNotAllowed: 'platform.custom_field.options_not_allowed',
  optionLabelRequired: 'platform.custom_field.option_label_required',
  optionLabelTooLong: 'platform.custom_field.option_label_too_long',
  optionDuplicate: 'platform.custom_field.option_duplicate',
  optionRemoved: 'platform.custom_field.option_removed',
  optionNotFound: 'platform.custom_field.option_not_found',
  scaleRequired: 'platform.custom_field.scale_required',
  scaleNotAllowed: 'platform.custom_field.scale_not_allowed',
  targetRequired: 'platform.custom_field.target_required',
  targetNotAllowed: 'platform.custom_field.target_not_allowed',
  targetUnavailable: 'platform.custom_field.target_unavailable',
  multipleRequired: 'platform.custom_field.multiple_required',
  multipleNotAllowed: 'platform.custom_field.multiple_not_allowed',
  immutable: 'platform.custom_field.immutable',
  nothingToUpdate: 'platform.custom_field.nothing_to_update',
  entityUnavailable: 'platform.custom_field.entity_unavailable',
  limitReached: 'platform.custom_field.limit_reached',
  notFound: 'platform.custom_field.not_found',
  snapshotNotFound: 'platform.custom_field.snapshot_not_found',
  archived: 'platform.custom_field.archived',
  notArchived: 'platform.custom_field.not_archived',
  invalidOrder: 'platform.custom_field.invalid_order',
  orderChanged: 'platform.custom_field.order_changed',
} as const;

/** NFC, one space between words, no line breaks: a label is a single line. */
export function normalizeLabel(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

/** Code points, the same unit as Postgres `char_length`. */
export function labelLength(value: string): number {
  return Array.from(value).length;
}

const labelSchema = (required: string, tooLong: string) =>
  z
    .string()
    .max(1_000)
    .transform(normalizeLabel)
    .refine((value) => value.length > 0, required)
    .refine((value) => labelLength(value) <= LABEL_MAX, tooLong);

export const fieldLabel = labelSchema(
  customFieldCodes.labelRequired,
  customFieldCodes.labelTooLong,
);
const optionLabel = labelSchema(
  customFieldCodes.optionLabelRequired,
  customFieldCodes.optionLabelTooLong,
);
const color = z.number().int().min(0).max(COLOR_MAX);
export const entityName = z
  .string()
  .regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
const optionValue = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

/** Case and accent sensitive like the user sees it, but not letter case. */
export const labelIdentity = (label: string) => label.toLocaleLowerCase('vi');

function optionList<T extends { label: string; value?: string | undefined }>(
  item: z.ZodType<T>,
) {
  return z
    .array(item)
    .max(OPTIONS_MAX, customFieldCodes.optionsTooMany)
    .superRefine((options, ctx) => {
      const labels = new Set<string>();
      const values = new Set<string>();
      for (const option of options) {
        const label = labelIdentity(option.label);
        if (labels.has(label) || (option.value && values.has(option.value)))
          ctx.addIssue({
            code: 'custom',
            message: customFieldCodes.optionDuplicate,
          });
        labels.add(label);
        if (option.value) values.add(option.value);
      }
    });
}

export const newOptionSchema = z.strictObject({
  label: optionLabel,
  color: color.optional(),
});
export const optionUpdateSchema = z.strictObject({
  value: optionValue.optional(),
  label: optionLabel,
  color: color.optional(),
  archived: z.boolean().optional(),
});
export const storedOptionSchema = z.strictObject({
  value: optionValue,
  label: z.string(),
  archived: z.boolean(),
  color,
});
export type StoredOption = z.infer<typeof storedOptionSchema>;
export const storedOptionsSchema = z.array(storedOptionSchema);

export const defineInputSchema = z
  .strictObject({
    entity: entityName,
    label: fieldLabel,
    kind: z.enum(CUSTOM_FIELD_KINDS),
    pii: z.boolean(),
    enumValues: optionList(newOptionSchema).optional(),
    scale: z.number().int().min(0).max(SCALE_MAX).optional(),
    target: entityName.optional(),
    multiple: z.boolean().optional(),
  })
  .superRefine((input, ctx) => {
    const issue = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    const options = OPTION_KINDS.has(input.kind);
    if (options && !input.enumValues?.length)
      issue('enumValues', customFieldCodes.optionsRequired);
    if (!options && input.enumValues)
      issue('enumValues', customFieldCodes.optionsNotAllowed);
    if (input.kind === 'number' && input.scale === undefined)
      issue('scale', customFieldCodes.scaleRequired);
    if (input.kind !== 'number' && input.scale !== undefined)
      issue('scale', customFieldCodes.scaleNotAllowed);
    const relation = input.kind === 'relation';
    if (relation && input.target === undefined)
      issue('target', customFieldCodes.targetRequired);
    if (!relation && input.target !== undefined)
      issue('target', customFieldCodes.targetNotAllowed);
    if (relation && input.multiple === undefined)
      issue('multiple', customFieldCodes.multipleRequired);
    if (!relation && input.multiple !== undefined)
      issue('multiple', customFieldCodes.multipleNotAllowed);
  });
export type DefineInput = z.infer<typeof defineInputSchema>;

// Immutable after creation (ADR-021 §1, ADR-025 §1, C16-S01 AC2): declared as
// "accepts no value" so a caller learns which input was refused.
const immutable = z.never({ error: customFieldCodes.immutable }).optional();
export const updateInputSchema = z
  .strictObject({
    fieldId: z.uuid(),
    label: fieldLabel.optional(),
    position: z.number().int().min(0).max(POSITION_MAX).optional(),
    pii: z.boolean().optional(),
    enumValues: optionList(optionUpdateSchema).optional(),
    entity: immutable,
    key: immutable,
    kind: immutable,
    scale: immutable,
    target: immutable,
    multiple: immutable,
  })
  .refine(
    (input) =>
      input.label !== undefined ||
      input.position !== undefined ||
      input.pii !== undefined ||
      input.enumValues !== undefined,
    customFieldCodes.nothingToUpdate,
  );
export type UpdateInput = z.infer<typeof updateInputSchema>;

const fieldIdList = z.array(z.uuid()).min(2).max(CUSTOM_FIELD_LIMIT);

/**
 * ADR-021 §6 "Đổi thứ tự trường": the caller's whole active list as seen
 * (`expectedFieldIds`) and the wanted order (`fieldIds`), the same 2–30 fields.
 */
export const reorderInputSchema = z
  .strictObject({
    entity: entityName,
    expectedFieldIds: fieldIdList,
    fieldIds: fieldIdList,
  })
  .superRefine((input, ctx) => {
    const expected = new Set(input.expectedFieldIds);
    const next = new Set(input.fieldIds);
    const sameSet =
      next.size === input.fieldIds.length &&
      expected.size === input.expectedFieldIds.length &&
      next.size === expected.size &&
      [...next].every((id) => expected.has(id));
    if (!sameSet)
      ctx.addIssue({
        code: 'custom',
        path: ['fieldIds'],
        message: customFieldCodes.invalidOrder,
      });
    else if (
      input.fieldIds.every((id, index) => id === input.expectedFieldIds[index])
    )
      ctx.addIssue({
        code: 'custom',
        path: ['fieldIds'],
        message: customFieldCodes.nothingToUpdate,
      });
  });
export type ReorderInput = z.infer<typeof reorderInputSchema>;

export const revertOrderInputSchema = z.strictObject({
  snapshotIds: z.array(z.uuid()).min(1).max(CUSTOM_FIELD_LIMIT),
});
export type RevertOrderInput = z.infer<typeof revertOrderInputSchema>;

/** Lower-case ASCII identifier from a Vietnamese label: "Ngày sinh" → "ngay_sinh". */
export function keyBase(label: string, fallback = 'field'): string {
  const ascii = label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
  let base = ascii.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!base) base = fallback;
  else if (!/^[a-z]/.test(base)) base = `${fallback}_${base}`;
  return base.slice(0, KEY_BASE_MAX).replace(/_+$/, '');
}

/** First of `base`, `base_2`, `base_3`… not yet taken (ADR-021 §1). */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base}_${String(suffix)}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Options of a new field: values generated once from the labels. */
export function createOptions(
  options: readonly z.infer<typeof newOptionSchema>[],
): StoredOption[] {
  const taken = new Set<string>();
  return options.map((option) => {
    const value = uniqueKey(keyBase(option.label, 'option'), taken);
    taken.add(value);
    return {
      value,
      label: option.label,
      archived: false,
      color: option.color ?? 0,
    };
  });
}

export type OptionUpdateResult =
  | { ok: true; options: StoredOption[] }
  | {
      ok: false;
      code:
        | typeof customFieldCodes.optionRemoved
        | typeof customFieldCodes.optionNotFound
        | typeof customFieldCodes.optionDuplicate
        | typeof customFieldCodes.optionsRequired;
    };

/**
 * The full new option list, in display order. Existing options keep their
 * value and may be relabelled, recoloured, hidden or shown again; options
 * without a value are new. An existing option can never be removed (ADR-021
 * §1), because record values keep pointing at it.
 */
export function updateOptions(
  current: readonly StoredOption[],
  next: readonly z.infer<typeof optionUpdateSchema>[],
): OptionUpdateResult {
  const existing = new Map(current.map((option) => [option.value, option]));
  if (next.some((option) => option.value && !existing.has(option.value)))
    return { ok: false, code: customFieldCodes.optionNotFound };
  const kept = new Set(next.flatMap((option) => option.value ?? []));
  if (current.some((option) => !kept.has(option.value)))
    return { ok: false, code: customFieldCodes.optionRemoved };
  const taken = new Set(current.map((option) => option.value));
  const options = next.map((option): StoredOption => {
    const previous = option.value ? existing.get(option.value) : undefined;
    if (previous)
      return {
        value: previous.value,
        label: option.label,
        archived: option.archived ?? previous.archived,
        color: option.color ?? previous.color,
      };
    const value = uniqueKey(keyBase(option.label, 'option'), taken);
    taken.add(value);
    return {
      value,
      label: option.label,
      archived: option.archived ?? false,
      color: option.color ?? 0,
    };
  });
  const labels = new Set(options.map((option) => labelIdentity(option.label)));
  if (labels.size !== options.length)
    return { ok: false, code: customFieldCodes.optionDuplicate };
  if (!options.some((option) => !option.archived))
    return { ok: false, code: customFieldCodes.optionsRequired };
  return { ok: true, options };
}

/**
 * Options restored by undo: the snapshot's list, plus every option added since
 * then kept as hidden, so record values never point at a missing option.
 */
export function restoreOptions(
  snapshot: readonly StoredOption[],
  current: readonly StoredOption[],
): StoredOption[] {
  const restored = new Set(snapshot.map((option) => option.value));
  return [
    ...snapshot,
    ...current
      .filter((option) => !restored.has(option.value))
      .map((option) => ({ ...option, archived: true })),
  ];
}
