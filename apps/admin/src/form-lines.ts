// K01-P3: pure state helpers for document lines in the generated form
// (ADR-026 §6.1, §6.2, §6.5). No I/O; the form component owns requests.
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import type { Choice } from './record-picker.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
export type FormMeta = NonNullable<View['form']>;
export type LinesMeta = NonNullable<FormMeta['lines']>;
export type QuoteMeta = NonNullable<FormMeta['quote']>;
export type LineField = LinesMeta['fields'][number];

export interface LineState {
  /** Client key: stable while the line is on screen. */
  uid: string;
  /** Saved line id; absent for a line added in this form. */
  id?: string;
  values: Record<string, string>;
  choices: Record<string, Choice>;
  /** Inputs the user changed; quote defaults never overwrite them. */
  edited: readonly string[];
  /** Inputs last filled from quote defaults, still untouched by the user. */
  auto: readonly string[];
}

export const emptyLine = (uid: string): LineState => ({
  uid,
  values: {},
  choices: {},
  edited: [],
  auto: [],
});

/** Saved rows of `lines.query` → editable lines, in the query's order. */
export function linesFromRows(
  rows: readonly Record<string, unknown>[],
  meta: LinesMeta,
  toInput: (field: LineField, value: unknown) => string,
  uid: () => string,
): LineState[] {
  return rows.flatMap((row) => {
    if (typeof row.id !== 'string') return [];
    const refs =
      row.refs && typeof row.refs === 'object'
        ? (row.refs as Record<string, unknown>)
        : {};
    const choices: Record<string, Choice> = {};
    for (const field of meta.fields) {
      const ref = refs[field.field];
      if (!ref || typeof ref !== 'object') continue;
      const { id, title, hidden, inactive } = ref as Record<string, unknown>;
      if (typeof id === 'string' && typeof title === 'string' && !hidden)
        choices[field.input] = {
          id,
          label: title,
          ...(inactive === true ? { left: true } : {}),
        };
    }
    return [
      {
        uid: uid(),
        id: row.id,
        values: Object.fromEntries(
          meta.fields.map((field) => [
            field.input,
            toInput(field, row[field.field]),
          ]),
        ),
        choices,
        edited: [],
        auto: [],
      },
    ];
  });
}

/** ADR-026 §6.9 B: one row of a `lines.initial.query` output. */
export interface InitialLineRow {
  title: string;
  values: Readonly<Record<string, unknown>>;
}
/**
 * ADR-026 §6.9 B: rows of a prefilled-lines query → editable lines, in the
 * query's order. The row title is the shown label of `initial.input`, which
 * keeps the row's ref id; every other input takes its value as the form shows
 * it. A zero quantity stays a line: the command drops it (ADR-026 §6.9 B).
 */
export function linesFromInitial(
  rows: readonly InitialLineRow[],
  meta: LinesMeta,
  initial: NonNullable<LinesMeta['initial']>,
  toInput: (field: LineField, value: unknown) => string,
  uid: () => string,
): LineState[] {
  return rows.flatMap((row) => {
    const values = Object.fromEntries(
      meta.fields.map((field) => [
        field.input,
        toInput(field, row.values[field.input]),
      ]),
    );
    const id = values[initial.input] ?? '';
    if (id === '') return [];
    return [
      {
        uid: uid(),
        values,
        choices: { [initial.input]: { id, label: row.title } },
        edited: [],
        auto: [],
      },
    ];
  });
}

/**
 * One element of the line array. A blank optional input is left out (or sent
 * as null when nullable on a saved line, which the command replaces whole).
 * An unticked box is a value (`false`), never a missing one.
 */
export function lineElement(
  line: LineState,
  meta: LinesMeta,
  toWire: (field: LineField, value: string) => unknown,
): Record<string, unknown> {
  const element: Record<string, unknown> = {};
  if (line.id) element[meta.lineIdInput] = line.id;
  for (const field of meta.fields) {
    const value = (line.values[field.input] ?? '').trim();
    if (value !== '') element[field.input] = toWire(field, value);
    else if (field.kind === 'bool' && field.required)
      element[field.input] = toWire(field, 'false');
    else if (line.id && field.nullable) element[field.input] = null;
  }
  return element;
}

/** Whether lines were added, removed, reordered or edited since loading. */
export function linesChanged(
  initial: readonly LineState[],
  current: readonly LineState[],
  meta: LinesMeta,
): boolean {
  if (initial.length !== current.length) return true;
  return current.some((line, index) => {
    const before = initial[index];
    return (
      !before ||
      before.id !== line.id ||
      meta.fields.some(
        (field) =>
          (before.values[field.input] ?? '') !==
          (line.values[field.input] ?? ''),
      )
    );
  });
}

/** Error key of a line, or of one input of a line, in the form's error map. */
export const lineKey = (uid: string, input?: string) =>
  input === undefined ? `line:${uid}` : `line:${uid}:${input}`;

/** Input-registry key of the add-line button of a lines block. */
export const lineAddKey = (input: string) => `line-add:${input}`;
/** Input-registry key of a line's remove button. */
export const lineRemoveKey = (uid: string) => `line-remove:${uid}`;

/**
 * K01-P7 (#298): where focus goes after the line `removed` is taken out: the
 * first input (its remove button when the line has no field) of the line that
 * takes its place, else the add-line button. No focus when the line is gone.
 */
export function focusAfterRemove(
  lines: readonly LineState[],
  removed: string,
  meta: LinesMeta,
): string | undefined {
  const index = lines.findIndex((line) => line.uid === removed);
  if (index < 0) return undefined;
  const next = lines[index + 1];
  if (!next) return lineAddKey(meta.input);
  const first = meta.fields[0];
  return first ? lineKey(next.uid, first.input) : lineRemoveKey(next.uid);
}

/**
 * ADR-026 §6.5: `<lines>.<i>` or `<lines>.<i>.<input>` → the line on screen
 * when the request was sent and the input (if any) of that line.
 */
export function parseLinePath(
  path: string,
  meta: LinesMeta,
  uids: readonly string[],
): { uid: string; input?: string } | undefined {
  const [head, index, input, ...rest] = path.split('.');
  if (head !== meta.input || index === undefined || rest.length) return;
  if (!/^(?:0|[1-9][0-9]*)$/.test(index)) return;
  const uid = uids[Number(index)];
  if (uid === undefined) return;
  if (input === undefined) return { uid };
  return meta.fields.some((field) => field.input === input)
    ? { uid, input }
    : { uid };
}

/**
 * Quote defaults fill an input that is empty or still holds an earlier
 * default; an input the user changed is never overwritten (ADR-026 §6.2).
 */
export function applyDefaults(
  line: LineState,
  defaults: Readonly<Record<string, unknown>> | undefined,
  meta: LinesMeta,
  /** K01-P6: a number default (unit price in đồng) shown as the form shows it. */
  toInput?: (field: LineField, value: unknown) => string,
): LineState {
  if (!defaults) return line;
  let values = line.values;
  const auto = new Set(line.auto);
  for (const field of meta.fields) {
    const raw = defaults[field.input];
    // A number or a boolean default is shown as the form shows it.
    const value =
      toInput && (typeof raw === 'number' || typeof raw === 'boolean')
        ? toInput(field, raw)
        : raw;
    if (typeof value !== 'string' || line.edited.includes(field.input))
      continue;
    const current = line.values[field.input] ?? '';
    if (current !== '' && !auto.has(field.input)) continue;
    if (current === value) continue;
    values = { ...values, [field.input]: value };
    auto.add(field.input);
  }
  return values === line.values ? line : { ...line, values, auto: [...auto] };
}

/** A user change to one input of a line: it is no longer a default. */
export function editLine(
  line: LineState,
  input: string,
  value: string,
): LineState {
  return {
    ...line,
    values: { ...line.values, [input]: value },
    edited: line.edited.includes(input) ? line.edited : [...line.edited, input],
    auto: line.auto.filter((name) => name !== input),
  };
}

/** K01-P6: the multi-pick of a lines block (ADR-026 §6.8 A). */
export type PickerMeta = NonNullable<LinesMeta['picker']>;
/** One picked item: its title as the pick query returned it, and how many. */
export interface PickedItem {
  id: string;
  title: string;
  count: number;
}
/**
 * ADR-026 §6.8 A: adds the picked items in the order they were first tapped.
 * An item already on a line adds its count to the quantity of the first such
 * line; a new item gets a line with only the item and its count, the other
 * inputs left for the quote defaults. Nothing is added when the result would
 * pass `max` (`over`).
 */
export function addPicked(
  lines: readonly LineState[],
  picked: readonly PickedItem[],
  meta: LinesMeta,
  picker: PickerMeta,
  uid: () => string,
  quantity: {
    parse: (text: string) => number | undefined;
    format: (value: number) => string;
  },
): { ok: true; lines: LineState[] } | { ok: false } {
  let next = [...lines];
  for (const item of picked) {
    if (item.count < 1) continue;
    const index = next.findIndex(
      (line) => line.values[picker.input] === item.id,
    );
    const line = index < 0 ? undefined : next[index];
    if (line) {
      const current = quantity.parse(line.values[picker.quantityInput] ?? '');
      next = next.map((entry, at) =>
        at === index
          ? editLine(
              entry,
              picker.quantityInput,
              quantity.format((current ?? 0) + item.count),
            )
          : entry,
      );
      continue;
    }
    next.push({
      ...emptyLine(uid()),
      values: {
        [picker.input]: item.id,
        [picker.quantityInput]: quantity.format(item.count),
      },
      choices: { [picker.input]: { id: item.id, label: item.title } },
    });
  }
  if (next.length > meta.max) return { ok: false };
  return { ok: true, lines: next };
}

/** ADR-026 §6.8 A: one tap on a pick row adds one; the first tap sets the order. */
export function tapPicked(
  picked: readonly PickedItem[],
  item: { id: string; title: string },
): PickedItem[] {
  return picked.some((entry) => entry.id === item.id)
    ? picked.map((entry) =>
        entry.id === item.id ? { ...entry, count: entry.count + 1 } : entry,
      )
    : [...picked, { id: item.id, title: item.title, count: 1 }];
}

/** K01-P6: header inputs as the quote's `defaults` left them (ADR-026 §6.8 B). */
export interface HeaderState {
  values: Record<string, string>;
  /** Inputs last filled from `defaults`, untouched since. */
  auto: readonly string[];
  /** Inputs the user typed in (even cleared) or `prefill` filled. */
  edited: readonly string[];
}
/**
 * ADR-026 §6.8 B: a new quote output fills an empty input or one `defaults`
 * filled before; a key gone from `defaults` empties the input it had filled;
 * an input the user typed in is never changed. Only shown inputs take a
 * value (`fields`: the caller leaves out id, parent and lines inputs). A
 * missing `defaults` is an empty one.
 */
export function headerDefaults<F extends { input: string }>(
  state: HeaderState,
  defaults: Readonly<Record<string, unknown>> | undefined,
  fields: readonly F[],
  toInput: (field: F, value: unknown) => string,
): HeaderState {
  let values = state.values;
  const auto = new Set(state.auto);
  for (const field of fields) {
    if (state.edited.includes(field.input)) continue;
    const current = values[field.input] ?? '';
    if (current !== '' && !auto.has(field.input)) continue;
    const raw = defaults?.[field.input];
    const next = raw === undefined || raw === null ? '' : toInput(field, raw);
    if (next === '') {
      if (!auto.has(field.input)) continue;
      auto.delete(field.input);
      if (current !== '') values = { ...values, [field.input]: '' };
      continue;
    }
    auto.add(field.input);
    if (current !== next) values = { ...values, [field.input]: next };
  }
  const sameAuto =
    auto.size === state.auto.length &&
    state.auto.every((name) => auto.has(name));
  return values === state.values && sameAuto
    ? state
    : { ...state, values, auto: [...auto] };
}
