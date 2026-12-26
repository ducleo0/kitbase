// Pure rules for values of workspace custom fields (ADR-021 §2, §4; ADR-025
// §2). No I/O: the command bus reads the active definitions once, these
// functions check a patch and produce the stored `custom` object.
import { z } from 'zod';
import type { StoredOption } from './definition.js';

/** What a definition needs to check a value; archived fields are absent. */
export interface ValueField {
  key: string;
  kind: string;
  enumValues?: readonly StoredOption[];
  scale?: number;
  multiple?: boolean;
  /** `relation` only: `<module>.<table>` the ids point at (ADR-025 §1). */
  target?: string;
}
export type StoredValue = string | number | boolean | string[];
/** Normalized patch: `null` removes the key, absent keys stay as they are. */
export type CustomPatch = Readonly<Record<string, StoredValue | null>>;
export interface CustomPatchFailure {
  paths: string[];
  fieldCodes: Record<string, string>;
}
/** Ids a Relation key of the patch newly attaches (ADR-025 §3.3). */
export interface RelationAttachment {
  key: string;
  target: string;
  ids: string[];
}
export type CustomPatchResult =
  | { ok: true; patch: CustomPatch; attachments: RelationAttachment[] }
  | { ok: false; details: CustomPatchFailure };

export const TEXT_MAX = 500;
export const LONGTEXT_MAX = 5_000;
export const EMAIL_MAX = 254;
export const URL_MAX = 2_048;
export const MULTI_SELECT_MAX = 20;
/** ADR-025 §2, product decision Q4: ids of one multiple Relation cell. */
export const RELATION_MAX = 20;
export const NUMBER_DIGITS_MAX = 15;
export const MONEY_MAX = 999_999_999_999_999;
/** ADR-021 §3: `octet_length(custom::text)` of the stored object. */
export const CUSTOM_BYTES_MAX = 16_384;

export const customValueCodes = {
  invalid: (kind: string) => `platform.custom_field.invalid_${kind}`,
  relationUnavailable: 'platform.custom_field.relation_unavailable',
  tooLarge: 'platform.custom_field.too_large',
} as const;

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const DECIMAL = /^-?\d+(\.\d+)?$/;
const INTEGER = /^-?\d+$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
/** ADR-025 §2: stored form `YYYY-MM-DDTHH:mm:ss.sssZ`, years 0000–9999 only. */
const STORED_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MOBILE = /^0\d{9}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANDLINE = /^02\d{9}$/;

/** Code points, the unit of the documented limits (same as `char_length`). */
const length = (value: string) => Array.from(value).length;
const clean = (value: string) => value.normalize('NFC').trim();

/** `YYYY-MM-DD` that names a real calendar day. */
export function isCalendarDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number) as [
    number,
    number,
    number,
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Vietnamese numbers as stored by contacts (ADR-009 §5): mobile `0` + 9 digits
 * or landline `02` + 9 digits; `+84`/`84` become `0`. `undefined` = invalid.
 */
export function normalizeCustomPhone(raw: string): string | undefined {
  const compact = raw.replace(/[\s.\-()]/g, '');
  const international = /^\+?84(\d+)$/.exec(compact);
  let digits: string;
  if (international?.[1])
    digits = international[1].startsWith('0')
      ? international[1]
      : `0${international[1]}`;
  else if (/^\d+$/.test(compact)) digits = compact;
  else return undefined;
  return MOBILE.test(digits) || LANDLINE.test(digits) ? digits : undefined;
}

/** Decimal digits of a plain (non-exponent) decimal string. */
function decimalParts(text: string) {
  const [whole = '', fraction = ''] = text.replace(/^-/, '').split('.');
  const significant = `${whole}${fraction}`.replace(/^0+/, '');
  return { decimals: fraction.length, digits: significant.length };
}

/** A number as a decimal string, or `undefined` for NaN/∞/exponent forms. */
function numberText(value: number): string | undefined {
  if (!Number.isFinite(value)) return undefined;
  const text = String(value);
  return /e/i.test(text) ? undefined : text;
}

type Check = { ok: true; value: StoredValue | null } | { ok: false };
const fail: Check = { ok: false };
const remove: Check = { ok: true, value: null };
const keep = (value: StoredValue): Check => ({ ok: true, value });

function checkNumber(raw: unknown, scale: number): Check {
  let text: string | undefined;
  if (typeof raw === 'number') text = numberText(raw);
  else if (typeof raw === 'string' && DECIMAL.test(raw)) text = raw;
  if (text === undefined) return fail;
  // Trailing zeros after the point carry no value ("1.50" with scale 1).
  const { decimals, digits } = decimalParts(
    text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text,
  );
  if (decimals > scale || digits > NUMBER_DIGITS_MAX) return fail;
  const value = Number(text);
  return Number.isFinite(value) ? keep(Object.is(value, -0) ? 0 : value) : fail;
}

function checkInteger(raw: unknown, min: number, max: number): Check {
  let value: number | undefined;
  if (typeof raw === 'number') value = raw;
  else if (typeof raw === 'string' && INTEGER.test(raw)) value = Number(raw);
  if (value === undefined || !Number.isSafeInteger(value)) return fail;
  if (value < min || value > max) return fail;
  return keep(Object.is(value, -0) ? 0 : value);
}

function checkDatetime(raw: string): Check {
  const match = DATETIME.exec(raw);
  if (!match?.[1] || !isCalendarDate(match[1])) return fail;
  const [hours, minutes, seconds] = [match[2], match[3], match[4] ?? '0'].map(
    Number,
  ) as [number, number, number];
  const zone = match[6] ?? 'Z';
  if (hours > 23 || minutes > 59 || seconds > 59) return fail;
  if (zone !== 'Z') {
    const [zoneHours, zoneMinutes] = zone.slice(1).split(':').map(Number) as [
      number,
      number,
    ];
    if (zoneHours > 23 || zoneMinutes > 59) return fail;
  }
  const time = Date.parse(raw);
  if (Number.isNaN(time)) return fail;
  // A value that crosses year 0000 or 9999 in UTC gets a signed or extended
  // year (`-000001-…`, `+010000-…`), outside the fixed stored form (#307).
  const stored = new Date(time).toISOString();
  return STORED_DATETIME.test(stored) ? keep(stored) : fail;
}

function checkUrl(raw: string): Check {
  // No whitespace or control characters: the parser would drop them silently.
  if (length(raw) > URL_MAX || /[\s\p{Cc}]/u.test(raw)) return fail;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail;
  if (url.username || url.password || !url.hostname) return fail;
  return keep(raw);
}

/**
 * ADR-025 §2: one UUID, or 1–20 distinct UUIDs in the order given. Stored in
 * lower case, the text form PostgreSQL prints for `uuid`, so reverse lookups
 * compare the same string.
 */
function checkRelation(raw: unknown, multiple: boolean | undefined): Check {
  if (!multiple) {
    if (raw === '') return remove;
    return typeof raw === 'string' && UUID.test(raw)
      ? keep(raw.toLowerCase())
      : fail;
  }
  if (!Array.isArray(raw) || raw.length > RELATION_MAX) return fail;
  const ids: string[] = [];
  for (const id of raw as unknown[]) {
    if (typeof id !== 'string' || !UUID.test(id)) return fail;
    const value = id.toLowerCase();
    if (ids.includes(value)) return fail;
    ids.push(value);
  }
  return keep(ids);
}

/** Ids of a stored Relation value: one string or an array of strings. */
export function relationIds(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : [];
}

/**
 * Ids of `next` not in `previous` (ADR-018 §2, ADR-025 §3.3): only attaching
 * is checked, unlinking never is.
 */
export function addedRelationIds(next: unknown, previous: unknown): string[] {
  const kept = new Set(relationIds(previous));
  return relationIds(next).filter((id) => !kept.has(id));
}

/**
 * One value against its definition. `previous` is the record's stored value:
 * an option hidden since then may stay, but may not be newly chosen.
 */
export function checkCustomValue(
  field: ValueField,
  raw: unknown,
  previous: unknown,
): Check {
  if (raw === null) return remove;
  if (Array.isArray(raw) && raw.length === 0) return remove;
  if (field.kind === 'relation') return checkRelation(raw, field.multiple);
  if (field.kind === 'bool') {
    if (raw === true) return keep(true);
    return raw === false ? remove : fail;
  }
  if (field.kind === 'multi_select') {
    if (!Array.isArray(raw) || raw.length > MULTI_SELECT_MAX) return fail;
    const options = field.enumValues ?? [];
    const kept = new Set(Array.isArray(previous) ? previous : []);
    const chosen = new Set<string>();
    for (const value of raw as unknown[]) {
      if (typeof value !== 'string' || chosen.has(value)) return fail;
      const option = options.find((candidate) => candidate.value === value);
      if (!option || (option.archived && !kept.has(value))) return fail;
      chosen.add(value);
    }
    // Stored in the order of the definition's options (ADR-025 §2).
    return keep(
      options.filter((option) => chosen.has(option.value)).map((o) => o.value),
    );
  }
  if (field.kind === 'number')
    return raw === '' ? remove : checkNumber(raw, field.scale ?? 0);
  if (field.kind === 'money')
    return raw === '' ? remove : checkInteger(raw, -MONEY_MAX, MONEY_MAX);
  if (field.kind === 'rating')
    return raw === '' ? remove : checkInteger(raw, 1, 5);
  if (typeof raw !== 'string') return fail;
  switch (field.kind) {
    case 'text': {
      const value = clean(raw);
      if (!value) return remove;
      return /[\r\n]/.test(value) || length(value) > TEXT_MAX
        ? fail
        : keep(value);
    }
    case 'longtext': {
      const value = clean(raw);
      if (!value) return remove;
      return length(value) > LONGTEXT_MAX ? fail : keep(value);
    }
    case 'phone': {
      if (!raw.trim()) return remove;
      const value = normalizeCustomPhone(raw.trim());
      return value === undefined ? fail : keep(value);
    }
    case 'email': {
      const value = raw.trim().toLowerCase();
      if (!value) return remove;
      return value.length > EMAIL_MAX || !z.email().safeParse(value).success
        ? fail
        : keep(value);
    }
    case 'url': {
      const value = raw.trim();
      return value ? checkUrl(value) : remove;
    }
    case 'date':
      if (!raw) return remove;
      return isCalendarDate(raw) ? keep(raw) : fail;
    case 'datetime':
      return raw ? checkDatetime(raw) : remove;
    case 'enum': {
      if (!raw) return remove;
      const option = field.enumValues?.find((item) => item.value === raw);
      return option && (!option.archived || previous === raw)
        ? keep(raw)
        : fail;
    }
    default:
      return fail;
  }
}

/**
 * Checks a `custom` patch against the active fields of the entity. Unknown,
 * archived or not-yet-writable keys and wrong values are refused per key
 * (`custom.<key>`); no value is ever repeated in the result.
 */
export function validateCustomPatch(
  fields: readonly ValueField[],
  patch: unknown,
  current: Readonly<Record<string, unknown>> = {},
): CustomPatchResult {
  const paths: string[] = [];
  const fieldCodes: Record<string, string> = {};
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch))
    return { ok: false, details: { paths: ['custom'], fieldCodes } };
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const next: Record<string, StoredValue | null> = {};
  const attachments: RelationAttachment[] = [];
  for (const [key, raw] of Object.entries(patch)) {
    const path = KEY.test(key) ? `custom.${key}` : 'custom';
    const field = byKey.get(key);
    if (!field) {
      if (!paths.includes(path)) paths.push(path);
      continue;
    }
    const checked = checkCustomValue(field, raw, current[key]);
    if (!checked.ok) {
      paths.push(path);
      fieldCodes[path] = customValueCodes.invalid(field.kind);
      continue;
    }
    next[key] = checked.value;
    if (field.kind === 'relation' && field.target) {
      const ids = addedRelationIds(checked.value, current[key]);
      if (ids.length) attachments.push({ key, target: field.target, ids });
    }
  }
  if (paths.length) return { ok: false, details: { paths, fieldCodes } };
  const applied = applyCustomPatch(current, next);
  if (jsonbTextBytes(applied) > CUSTOM_BYTES_MAX)
    return {
      ok: false,
      details: {
        paths: ['custom'],
        fieldCodes: { custom: customValueCodes.tooLarge },
      },
    };
  return { ok: true, patch: next, attachments };
}

/** Keys not in the patch, including values of archived fields, stay. */
export function applyCustomPatch(
  current: Readonly<Record<string, unknown>>,
  patch: CustomPatch,
): Record<string, unknown> {
  const removed = new Set(
    Object.entries(patch)
      .filter(([, value]) => value === null)
      .map(([key]) => key),
  );
  return Object.fromEntries(
    [...Object.entries(current), ...Object.entries(patch)].filter(
      ([key, value]) => value !== null && !removed.has(key),
    ),
  );
}

/** Byte length of the text PostgreSQL prints for this jsonb value. */
export function jsonbTextBytes(value: unknown): number {
  const text = (item: unknown): string => {
    if (Array.isArray(item)) return `[${item.map(text).join(', ')}]`;
    if (item !== null && typeof item === 'object')
      return `{${Object.entries(item)
        .map(([key, entry]) => `${JSON.stringify(key)}: ${text(entry)}`)
        .join(', ')}}`;
    return JSON.stringify(item);
  };
  return Buffer.byteLength(text(value), 'utf8');
}

/**
 * ADR-025 §3.6: Relation ids an undo would bring back (in `snapshot`, not in
 * `current`), for every Relation field of the entity, archived included: the
 * restored object keeps their values too.
 */
export function restoredRelationAttachments(
  fields: readonly Pick<ValueField, 'key' | 'kind' | 'target'>[],
  current: Readonly<Record<string, unknown>>,
  snapshot: Readonly<Record<string, unknown>>,
): RelationAttachment[] {
  return fields.flatMap((field) => {
    if (field.kind !== 'relation' || !field.target) return [];
    const ids = addedRelationIds(snapshot[field.key], current[field.key]);
    return ids.length ? [{ key: field.key, target: field.target, ids }] : [];
  });
}
