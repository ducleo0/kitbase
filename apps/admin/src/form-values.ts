// ADR-026 §6.7: value lines of a generated form (components/K01.md §8). Each
// line is a flat element of text fields and at most one text list; lines and
// list values match the command by position. Pure helpers, no I/O.
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';

type FormMeta = NonNullable<
  WorkspaceSchema['modules'][number]['views'][number]['form']
>;
export type ValueLinesMeta = NonNullable<FormMeta['valueLines']>;
export type ValueField = ValueLinesMeta['fields'][number];

export interface ValueItem {
  uid: string;
  text: string;
  /** Loaded from the query: shown read-only, only removable. */
  saved: boolean;
}
export interface ValueLine {
  uid: string;
  /** Text fields by input name. */
  texts: Readonly<Record<string, string>>;
  /** Values of the text_list field, if the element has one. */
  items: readonly ValueItem[];
}

export const listField = (meta: ValueLinesMeta) =>
  meta.fields.find((field) => field.kind === 'text_list');

const emptyItem = (uid: string): ValueItem => ({ uid, text: '', saved: false });

/** A new line: blank text fields and, with a list, one blank value. */
export function emptyValueLine(
  meta: ValueLinesMeta,
  nextUid: () => string,
): ValueLine {
  return {
    uid: nextUid(),
    texts: {},
    items: listField(meta) ? [emptyItem(nextUid())] : [],
  };
}

/**
 * Lines from the `query` output array; list values there are saved. Nothing
 * loaded opens one blank line (ADR-026 §6.7).
 */
export function valueLinesFromData(
  data: unknown,
  meta: ValueLinesMeta,
  nextUid: () => string,
): ValueLine[] {
  const list = listField(meta);
  const rows = Array.isArray(data) ? (data as unknown[]) : [];
  const lines = rows.flatMap((row): ValueLine[] => {
    if (!row || typeof row !== 'object') return [];
    const element = row as Record<string, unknown>;
    const texts: Record<string, string> = {};
    for (const field of meta.fields) {
      const value = element[field.input];
      if (field.kind === 'text' && typeof value === 'string')
        texts[field.input] = value;
    }
    const values = list ? element[list.input] : undefined;
    const items = (Array.isArray(values) ? (values as unknown[]) : [])
      .filter((value): value is string => typeof value === 'string')
      .map((text) => ({ uid: nextUid(), text, saved: true }));
    return [
      {
        uid: nextUid(),
        texts,
        items: list && !items.length ? [emptyItem(nextUid())] : items,
      },
    ];
  });
  return lines.length ? lines : [emptyValueLine(meta, nextUid)];
}

/**
 * Typed or pasted text split at commas: "S, M, L" is three values. Spaces
 * around a finished value go; the last part only loses its leading spaces
 * because the user may still be typing it. Empty parts before it are dropped.
 */
export function splitTyped(text: string): string[] {
  const parts = text.split(',');
  const last = parts.length - 1;
  const kept = parts.flatMap((part, index) => {
    if (index === last) return [part.replace(/^\s+/u, '')];
    const value = part.trim();
    return value ? [value] : [];
  });
  return kept.length ? kept : [''];
}

/** Edits a new value; commas split it into rows after it. */
export function typeValue(
  line: ValueLine,
  itemUid: string,
  text: string,
  nextUid: () => string,
): { line: ValueLine; focus: string | undefined } {
  const index = line.items.findIndex((item) => item.uid === itemUid);
  const item = line.items[index];
  if (!item || item.saved) return { line, focus: undefined };
  const [first = '', ...rest] = splitTyped(text);
  const added = rest.map((part) => ({
    uid: nextUid(),
    text: part,
    saved: false,
  }));
  return {
    line: {
      ...line,
      items: [
        ...line.items.slice(0, index),
        { ...item, text: first },
        ...added,
        ...line.items.slice(index + 1),
      ],
    },
    focus: added.at(-1)?.uid,
  };
}

/** Adds a blank value at the end and returns its uid. */
export function addValue(
  line: ValueLine,
  nextUid: () => string,
): { line: ValueLine; focus: string } {
  const item = emptyItem(nextUid());
  return { line: { ...line, items: [...line.items, item] }, focus: item.uid };
}

/** Removes a value; the last one removed leaves one blank row. */
export function removeValue(
  line: ValueLine,
  itemUid: string,
  nextUid: () => string,
): ValueLine {
  const items = line.items.filter((item) => item.uid !== itemUid);
  return { ...line, items: items.length ? items : [emptyItem(nextUid())] };
}

/**
 * Enter in a value: on the last row with text it adds a row; elsewhere it
 * moves to the next row. Returns the uid to focus, if any.
 */
export function enterValue(
  line: ValueLine,
  itemUid: string,
  nextUid: () => string,
): { line: ValueLine; focus: string | undefined } {
  const index = line.items.findIndex((item) => item.uid === itemUid);
  const item = line.items[index];
  if (!item) return { line, focus: undefined };
  const next = line.items[index + 1];
  if (next) return { line, focus: next.uid };
  if (!item.text.trim()) return { line, focus: undefined };
  return addValue(line, nextUid);
}

/** What was sent: elements, and for each the line and value uids by index. */
export interface ValueSent {
  elements: Record<string, unknown>[];
  map: { uid: string; items: string[] }[];
}

/**
 * The `[input]` array (ADR-026 §6.7): blank values dropped, lines whose every
 * field is blank dropped, texts trimmed, values in order. Indices of errors
 * refer to this array; `map` leads them back to the rows on screen.
 */
export function valueLinesPayload(
  lines: readonly ValueLine[],
  meta: ValueLinesMeta,
): ValueSent {
  const list = listField(meta);
  const sent: ValueSent = { elements: [], map: [] };
  for (const line of lines) {
    const items = line.items
      .map((item) => ({ uid: item.uid, text: item.text.trim() }))
      .filter((item) => item.text !== '');
    const element: Record<string, unknown> = {};
    let blank = !items.length;
    for (const field of meta.fields) {
      if (field.kind !== 'text') continue;
      const text = (line.texts[field.input] ?? '').trim();
      if (text) blank = false;
      element[field.input] = text;
    }
    if (blank) continue;
    if (list) element[list.input] = items.map((item) => item.text);
    sent.elements.push(element);
    sent.map.push({ uid: line.uid, items: items.map((item) => item.uid) });
  }
  return sent;
}

/** Where an error path of the sent array lands on screen. */
export interface ValueTarget {
  /** Line uid; absent for the whole array. */
  line?: string;
  field?: string;
  /** Value uid of a text_list field. */
  item?: string;
}
/**
 * Paths `<input>`, `<input>.<i>`, `<input>.<i>.<field>` and, for a list,
 * `<input>.<i>.<field>.<k>`, indexed by the sent array. Anything else is not
 * a value line path.
 */
export function parseValuePath(
  path: string,
  input: string,
  map: ValueSent['map'],
): ValueTarget | undefined {
  const [head, index, field, item, ...rest] = path.split('.');
  if (head !== input || rest.length) return undefined;
  if (index === undefined) return {};
  const entry = /^\d+$/u.test(index) ? map[Number(index)] : undefined;
  if (!entry) return undefined;
  if (field === undefined) return { line: entry.uid };
  if (item === undefined) return { line: entry.uid, field };
  const uid = /^\d+$/u.test(item) ? entry.items[Number(item)] : undefined;
  return uid === undefined
    ? { line: entry.uid, field }
    : { line: entry.uid, field, item: uid };
}

/** Error key of a line (`field` absent) or of one field of a line. */
export const valueKey = (line: string, field?: string) =>
  field === undefined ? `v:${line}` : `v:${line}:${field}`;

/**
 * Messages by key (first one wins) and invalid value uids, from error paths
 * already turned into text. The whole-array message is keyed by `input`.
 */
export function valueMessages(
  entries: readonly { path: string; text: string }[],
  input: string,
  map: ValueSent['map'],
): { messages: Record<string, string>; invalid: string[] } {
  const messages: Record<string, string> = {};
  const invalid: string[] = [];
  for (const { path, text } of entries) {
    const target = parseValuePath(path, input, map);
    if (!target) continue;
    const key =
      target.line === undefined ? input : valueKey(target.line, target.field);
    if (target.item !== undefined && !invalid.includes(target.item))
      invalid.push(target.item);
    messages[key] ??= text;
  }
  return { messages, invalid };
}

/** Keys of value line errors in screen order, for focus after a save. */
export function valueErrorOrder(
  lines: readonly ValueLine[],
  meta: ValueLinesMeta,
): string[] {
  return lines.flatMap((line) => [
    ...meta.fields.map((field) => valueKey(line.uid, field.input)),
    valueKey(line.uid),
  ]);
}

/**
 * Preview sentences (ADR-026 §6.7): only keys of the module owning the form
 * that exist in copy, in the order returned; numbers formatted like `int`.
 */
export function noticeTexts(
  notices: readonly {
    key: string;
    params?: Readonly<Record<string, string | number>> | undefined;
  }[],
  module: string,
  copy: Readonly<Partial<Record<string, string>>>,
  formatNumber: (value: number) => string,
): string[] {
  return notices.flatMap((notice) => {
    if (!notice.key.startsWith(`${module}.`)) return [];
    const text = Object.hasOwn(copy, notice.key) ? copy[notice.key] : undefined;
    if (text === undefined) return [];
    const params = notice.params ?? {};
    return [
      text.replace(/\{(\w+)\}/gu, (match, name: string) => {
        if (!Object.hasOwn(params, name)) return match;
        const value = params[name];
        return typeof value === 'number' ? formatNumber(value) : String(value);
      }),
    ];
  });
}
