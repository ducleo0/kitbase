// C16-S06: pure rules for the values of custom fields (13 kinds except
// Relation): show, edit text, check and turn into the API value (ADR-025 §2).
// No React, no I/O.
import {
  formatMoney,
  formatWholeNumber,
  parseWholeNumber,
} from '../../../packages/ui/src/whole-number.js';
import { type CustomFieldMeta, customFieldPath } from './custom-field.js';
import { vi } from './i18n/vi.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
// Vietnam keeps UTC+7 all year; values are stored in UTC (rule 7).
const VN_OFFSET = 7 * 60 * 60 * 1000;
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A row with each custom field also at `custom.<key>` for list columns. */
export function flattenCustom(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  if (isObject(row.custom))
    for (const [key, value] of Object.entries(row.custom))
      out[customFieldPath(key)] = value;
  return out;
}

const optionLabel = (
  meta: CustomFieldMeta,
  value: string,
): string | undefined => {
  const option = meta.enumValues?.find((item) => item.value === value);
  if (!option) return undefined;
  return option.archived
    ? fill(vi['admin.option_archived'], { name: option.label })
    : option.label;
};

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function formatDateTime(date: Date): string {
  const parts = dateTimeFormat.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

/** What a cell, panel or detail shows for one custom value. */
export function formatCustom(meta: CustomFieldMeta, value: unknown): string {
  // Boolean: only `true` is stored; absent and false both show "Không".
  if (meta.kind === 'bool')
    return value === true ? vi['admin.bool_yes'] : vi['admin.bool_no'];
  if (value === null || value === undefined || value === '') return '—';
  switch (meta.kind) {
    case 'number':
      if (typeof value !== 'number') return '—';
      return new Intl.NumberFormat('vi-VN', {
        minimumFractionDigits: meta.scale ?? 0,
        maximumFractionDigits: meta.scale ?? 0,
      }).format(value);
    case 'money':
      return typeof value === 'number' ? formatMoney(value) : '—';
    case 'date':
      return typeof value === 'string'
        ? value.slice(0, 10).split('-').reverse().join('/')
        : '—';
    case 'datetime': {
      if (typeof value !== 'string') return '—';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? '—' : formatDateTime(date);
    }
    case 'enum':
      return typeof value === 'string'
        ? (optionLabel(meta, value) ?? '—')
        : '—';
    case 'multi_select': {
      if (!Array.isArray(value)) return '—';
      const labels = value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => optionLabel(meta, item))
        .filter((label): label is string => label !== undefined);
      return labels.length ? labels.join(', ') : '—';
    }
    case 'url': {
      if (typeof value !== 'string') return '—';
      try {
        return new URL(value).hostname.replace(/^www\./i, '');
      } catch {
        return value;
      }
    }
    case 'rating':
      return typeof value === 'number'
        ? fill(vi['admin.rating_value'], { n: String(value) })
        : '—';
    // Relation shows the target titles from `refs`, never the stored id.
    case 'relation':
      return '—';
    default:
      return typeof value === 'string' ? value : '—';
  }
}

/** The text an edit control starts from. */
export function customEditText(meta: CustomFieldMeta, value: unknown): string {
  switch (meta.kind) {
    case 'number':
      if (typeof value !== 'number') return '';
      return new Intl.NumberFormat('vi-VN', {
        useGrouping: false,
        minimumFractionDigits: meta.scale ?? 0,
        maximumFractionDigits: meta.scale ?? 0,
      }).format(value);
    case 'money':
      return typeof value === 'number' ? formatWholeNumber(value) : '';
    case 'date':
      return typeof value === 'string' ? value.slice(0, 10) : '';
    case 'datetime': {
      if (typeof value !== 'string') return '';
      const date = new Date(value);
      return Number.isNaN(date.getTime())
        ? ''
        : new Date(date.getTime() + VN_OFFSET).toISOString().slice(0, 16);
    }
    case 'rating':
      return typeof value === 'number' ? String(value) : '';
    case 'bool':
      return value === true ? 'true' : '';
    case 'relation':
      if (meta.multiple)
        return Array.isArray(value) ? JSON.stringify(value) : '';
      return typeof value === 'string' ? value : '';
    default:
      return typeof value === 'string' ? value : '';
  }
}

/** A stored custom value, the same shapes the API accepts (ADR-025 §4). */
export type CustomStored = string | number | boolean | string[] | null;
export type ParsedCustom =
  { ok: true; value: CustomStored } | { ok: false; message: string };

/**
 * Text a form field starts from (C16-S06 T05): the edit text, or the JSON list
 * of chosen option values for Multi-select (the same shape the cell keeps).
 */
export function customFormText(meta: CustomFieldMeta, value: unknown): string {
  if (
    meta.kind === 'multi_select' ||
    (meta.kind === 'relation' && meta.multiple)
  )
    return Array.isArray(value) ? JSON.stringify(value) : '';
  return customEditText(meta, value);
}

const numberInput = /^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/;

function parseNumber(meta: CustomFieldMeta, input: string): ParsedCustom {
  const scale = meta.scale ?? 0;
  if (!numberInput.test(input))
    return { ok: false, message: vi['admin.invalid_number'] };
  const negative = input.startsWith('-');
  const body = negative ? input.slice(1) : input;
  const [whole = '', fraction] = body.split(',');
  const digits = whole.replace(/\./g, '');
  if (fraction !== undefined && scale === 0)
    return { ok: false, message: vi['admin.invalid_whole'] };
  if (fraction !== undefined && fraction.length > scale)
    return {
      ok: false,
      message: fill(vi['admin.invalid_decimals'], { n: String(scale) }),
    };
  const significant = `${digits}${fraction ?? ''}`.replace(/^0+/, '');
  if (significant.length > 15)
    return { ok: false, message: vi['admin.invalid_number'] };
  const parsed = Number(
    `${negative ? '-' : ''}${digits}${fraction ? `.${fraction}` : ''}`,
  );
  return { ok: true, value: parsed === 0 ? 0 : parsed };
}

const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
function validDay(text: string): boolean {
  const match = datePattern.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const dateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function parseUrl(input: string): ParsedCustom {
  const invalid = { ok: false, message: vi['admin.invalid_link'] } as const;
  const candidate = input.includes('://') ? input : `https://${input}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return invalid;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return invalid;
  if (url.username || url.password) return invalid;
  if (url.href.length > 2048) return invalid;
  return { ok: true, value: url.href };
}

/**
 * Checks what a person typed and returns the value sent to the API.
 * Blank removes the key (`null`). The copy for an invalid date has no key of
 * its own in copy/vi.md, so it uses the cell's generic sentence.
 */
export function parseCustom(meta: CustomFieldMeta, text: string): ParsedCustom {
  const input = text.trim();
  if (!input) return { ok: true, value: null };
  switch (meta.kind) {
    case 'number':
      return parseNumber(meta, input);
    case 'money': {
      // ADR-025 §2: money is a whole đồng amount that may be negative (debt).
      // parseWholeNumber (shared with built-in fields) takes digits only, so
      // split a leading minus sign here and put it back on the amount.
      const negative = input.startsWith('-');
      const body = negative ? input.slice(1) : input;
      const parsed = parseWholeNumber(body, { money: true });
      if (
        !parsed.ok ||
        parsed.value === null ||
        Math.abs(parsed.value) > 999999999999999
      )
        return { ok: false, message: vi['admin.invalid_money'] };
      const value = negative ? -parsed.value : parsed.value;
      return { ok: true, value: value === 0 ? 0 : value };
    }
    case 'url':
      return parseUrl(input);
    case 'email':
      return email.test(input)
        ? { ok: true, value: input }
        : { ok: false, message: vi['admin.invalid_email'] };
    case 'text':
      return input.length > 500
        ? {
            ok: false,
            message: fill(vi['admin.invalid_long'], { max: '500' }),
          }
        : { ok: true, value: input };
    case 'longtext':
      return input.length > 5000
        ? {
            ok: false,
            message: fill(vi['admin.invalid_long'], { max: '5000' }),
          }
        : { ok: true, value: input };
    case 'rating':
      return /^[1-5]$/.test(input)
        ? { ok: true, value: Number(input) }
        : { ok: false, message: vi['admin.choice_gone'] };
    case 'date':
      return validDay(input)
        ? { ok: true, value: input }
        : { ok: false, message: vi['admin.save_error'] };
    case 'datetime': {
      if (!dateTimePattern.test(input) || !validDay(input.slice(0, 10)))
        return { ok: false, message: vi['admin.save_error'] };
      const hours = Number(input.slice(11, 13));
      const minutes = Number(input.slice(14, 16));
      if (hours > 23 || minutes > 59)
        return { ok: false, message: vi['admin.save_error'] };
      const date = new Date(`${input}:00+07:00`);
      return Number.isNaN(date.getTime())
        ? { ok: false, message: vi['admin.save_error'] }
        : { ok: true, value: date.toISOString() };
    }
    case 'multi_select': {
      let parsed: unknown;
      try {
        parsed = JSON.parse(input);
      } catch {
        return { ok: false, message: vi['admin.choice_gone'] };
      }
      if (!Array.isArray(parsed))
        return { ok: false, message: vi['admin.choice_gone'] };
      const list = parsed.filter(
        (item): item is string => typeof item === 'string',
      );
      return { ok: true, value: list.length ? list : null };
    }
    case 'bool':
      return { ok: true, value: input === 'true' ? true : null };
    case 'enum':
      return { ok: true, value: input };
    case 'relation': {
      if (!meta.multiple) return { ok: true, value: input };
      let parsed: unknown;
      try {
        parsed = JSON.parse(input);
      } catch {
        return { ok: false, message: vi['admin.choice_gone'] };
      }
      if (!Array.isArray(parsed))
        return { ok: false, message: vi['admin.choice_gone'] };
      const list = parsed.filter(
        (item): item is string => typeof item === 'string',
      );
      return { ok: true, value: list.length ? list : null };
    }
    default:
      return { ok: true, value: input };
  }
}

export type CustomFormMode = 'create' | 'edit';

/**
 * The `custom` input of a form save (ADR-021 §4, ADR-025 §4). Create sends
 * each field with a value (blank keys are absent); edit sends only keys that
 * changed, a cleared key as `null`. `undefined` = send no `custom` at all.
 * Texts of `values` and `initial` are the same as `customFormText`.
 */
export function customPayload(
  fields: readonly CustomFieldMeta[],
  values: Readonly<Record<string, string>>,
  initial: Readonly<Record<string, string>>,
  mode: CustomFormMode,
): Record<string, CustomStored> | undefined {
  const out: Record<string, CustomStored> = {};
  for (const meta of fields) {
    const next = parseCustom(meta, values[meta.key] ?? '');
    if (!next.ok) continue;
    if (mode === 'create') {
      if (next.value !== null) out[meta.key] = next.value;
      continue;
    }
    const before = parseCustom(meta, initial[meta.key] ?? '');
    const old = before.ok ? before.value : null;
    if (!sameCustomValue(next.value, old)) out[meta.key] = next.value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Rejection code of the core → the copy shown at the cell (copy/vi.md). */
export function customRejection(code: string | undefined): string | undefined {
  switch (code) {
    case 'platform.custom_field.too_large':
      return vi['admin.custom_too_large'];
    case 'platform.custom_field.invalid_number':
      return vi['admin.invalid_number'];
    case 'platform.custom_field.invalid_money':
      return vi['admin.invalid_money'];
    case 'platform.custom_field.invalid_url':
      return vi['admin.invalid_link'];
    case 'platform.custom_field.invalid_email':
      return vi['admin.invalid_email'];
    case 'platform.custom_field.invalid_phone':
      return vi['contacts.error.invalid_phone'];
    case 'platform.custom_field.invalid_enum':
    case 'platform.custom_field.invalid_multi_select':
    case 'platform.custom_field.invalid_rating':
    case 'platform.custom_field.relation_unavailable':
      return vi['admin.choice_gone'];
    default:
      return undefined;
  }
}

export interface SelectableOption {
  value: string;
  label: string;
  color: number;
  archived: boolean;
}

/**
 * Choices a cell may pick from: every active option, plus an archived option
 * still held by the record (shown as hidden, kept in definition order).
 */
export function selectableOptions(
  meta: CustomFieldMeta,
  current: unknown,
): SelectableOption[] {
  const chosen = new Set<string>(
    typeof current === 'string'
      ? [current]
      : Array.isArray(current)
        ? current.filter((item): item is string => typeof item === 'string')
        : [],
  );
  return (meta.enumValues ?? [])
    .filter((option) => !option.archived || chosen.has(option.value))
    .map((option) => ({
      value: option.value,
      label: option.label,
      color: option.color,
      archived: option.archived,
    }));
}

/** Lowest unused color 1–6; after all six, `1 + (count % 6)`. */
export function nextOptionColor(options: readonly { color: number }[]): number {
  const used = new Set(options.map((option) => option.color));
  for (let color = 1; color <= 6; color += 1)
    if (!used.has(color)) return color;
  return 1 + (options.length % 6);
}

/** Equality of two stored values; arrays element by element, in order. */
export function sameCustomValue(a: unknown, b: unknown): boolean {
  const emptyA = a === null || a === undefined;
  const emptyB = b === null || b === undefined;
  if (emptyA || emptyB) return emptyA && emptyB;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameCustomValue(item, b[index]))
    );
  return a === b;
}
