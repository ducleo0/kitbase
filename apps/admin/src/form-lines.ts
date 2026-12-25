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

/**
 * One element of the line array. A blank optional input is left out (or sent
 * as null when nullable on a saved line, which the command replaces whole).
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
): LineState {
  if (!defaults) return line;
  let values = line.values;
  const auto = new Set(line.auto);
  for (const field of meta.fields) {
    const value = defaults[field.input];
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
