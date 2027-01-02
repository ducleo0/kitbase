// C05-S18: editing one cell = the edit form with one input (ADR-024 §1).
// Pure rules only; the component in cell-editor.tsx does the I/O.
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { isAdminFieldKind } from '../../../packages/sdk/src/admin-form.js';
import {
  formatWholeNumber,
  parseWholeNumber,
} from '../../../packages/ui/src/whole-number.js';
import { vi } from './i18n/vi.js';
import type { CustomFieldMeta } from './custom-field.js';
import {
  customEditText,
  customRejection,
  parseCustom,
  sameCustomValue,
} from './custom-values.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
type FormField = NonNullable<View['form']>['fields'][number];
export type CellField = Omit<FormField, 'kind'> & {
  kind: FormField['kind'] | 'number' | 'url' | 'rating' | 'multi_select';
  custom?: CustomFieldMeta;
};
type Column = NonNullable<View['columns']>[number] & {
  custom?: CustomFieldMeta;
};

/** C16-S06: a custom field bound to its own cell (ADR-025 §4). */
export function customCellField(meta: CustomFieldMeta): CellField {
  return {
    input: 'custom.' + meta.key,
    field: 'custom.' + meta.key,
    kind: meta.kind as CellField['kind'],
    required: false,
    nullable: true,
    custom: meta,
  };
}

/** Grid, panel and full page edit on cells from this width (ADR-024 §1.1). */
export const WIDE_MEDIA = '(min-width: 768px)';

export interface CellEditing {
  command: string;
  idInput: string;
  /** Column field → the form input bound to it. */
  fields: ReadonlyMap<string, CellField>;
  /**
   * ADR-026 §6.8 D (K01-P6): states whose rows the edit form takes; a row in
   * another state shows read-only cells. The command still decides.
   */
  availableWhen?: { field: string; in: readonly string[] } | undefined;
}

/** ADR-026 §6.8 D: the bound fields of this row, none outside `availableWhen`. */
export function rowFields(
  editing: CellEditing | undefined,
  row: Readonly<Record<string, unknown>>,
): ReadonlyMap<string, CellField> | undefined {
  if (!editing) return undefined;
  const when = editing.availableWhen;
  if (!when) return editing.fields;
  const value = row[when.field];
  return typeof value === 'string' && when.in.includes(value)
    ? editing.fields
    : undefined;
}

/**
 * The five conditions of ADR-024 §1. Any one missing leaves every cell of the
 * view read-only (`undefined`) or that one column read-only (not in `fields`).
 */
export function cellEditing(
  view: View,
  columns: readonly Column[],
  editForm: View | undefined,
  wide: boolean,
): CellEditing | undefined {
  // 1. From 768px only.
  if (!wide) return undefined;
  // 2. The metadata keeps an edit form only when the actor may run its command.
  const form = editForm?.form;
  if (
    !editForm ||
    editForm.kind !== 'form' ||
    editForm.formMode !== 'edit' ||
    editForm.entity !== view.entity ||
    !editForm.command ||
    !form?.idInput
  )
    return undefined;
  // 3. Same query: the row on screen is a valid snapshot of the form.
  if (!view.query || editForm.query !== view.query) return undefined;
  // 5. Every cell save has an undo.
  if (form.undoable !== true) return undefined;
  // 4. Bound, not read-only, a kind the admin can edit.
  const fields = new Map<string, CellField>();
  for (const column of columns) {
    if (column.readOnly) continue;
    const field = form.fields.find((item) => item.field === column.field);
    if (field && isAdminFieldKind(field.kind)) fields.set(column.field, field);
  }
  // C16-S06, C16-S07 (ADR-025 §4): custom fields edit by kind too, Relation
  // included (its editor checks the target when saving).
  for (const column of columns) {
    if (!column.custom || column.readOnly) continue;
    fields.set(column.field, customCellField(column.custom));
  }
  return {
    command: editForm.command,
    idInput: form.idInput,
    fields,
    ...(form.availableWhen ? { availableWhen: form.availableWhen } : {}),
  };
}

const numeric = (field: CellField) =>
  field.kind === 'int' || field.kind === 'money';
// Vietnam keeps UTC+7 all year; values are stored in UTC (rule 7).
const VN_OFFSET = 7 * 60 * 60 * 1000;

/** The text an editor starts from, as the form shows it. */
export function cellText(field: CellField, value: unknown): string {
  if (field.custom) return customEditText(field.custom, value);
  if (numeric(field) && typeof value === 'number')
    return formatWholeNumber(value);
  if (field.kind === 'bool' && typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return '';
  if (field.kind === 'date') return value.slice(0, 10);
  if (field.kind === 'datetime') {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ''
      : new Date(date.getTime() + VN_OFFSET).toISOString().slice(0, 16);
  }
  return value;
}

function wire(field: CellField, text: string): unknown {
  if (field.kind === 'datetime')
    return new Date(`${text}:00+07:00`).toISOString();
  if (numeric(field)) {
    const parsed = parseWholeNumber(text, { money: field.kind === 'money' });
    return parsed.ok ? parsed.value : text;
  }
  if (field.kind === 'bool') return text === 'true';
  return text;
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Errors known before sending (flow C05 "Sai định dạng, thiếu tên"). */
export function cellCheck(
  field: CellField,
  text: string,
  label: string,
): string | undefined {
  // A custom field may always be left blank (ADR-025 §2).
  if (field.custom) {
    const parsed = parseCustom(field.custom, text);
    return parsed.ok ? undefined : parsed.message;
  }
  if (field.kind === 'bool') return undefined;
  const value = text.trim();
  if (!value)
    return field.required || !field.nullable
      ? fill(vi['admin.required_error'], { field: label })
      : undefined;
  if (field.maxLength !== undefined && value.length > field.maxLength)
    return fill(vi['admin.invalid_long'], { max: String(field.maxLength) });
  if (field.kind === 'email' && !email.test(value))
    return vi['admin.invalid_email'];
  if (
    numeric(field) &&
    !parseWholeNumber(value, { money: field.kind === 'money' }).ok
  )
    return vi[
      field.kind === 'money' ? 'admin.invalid_money' : 'admin.invalid_int'
    ];
  return undefined;
}

/**
 * C16-S06 T04: a Multi-select value travels as JSON text (the same shape the
 * form keeps) or directly as an array; an empty selection means `null`.
 */
function multiList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = value.filter((item): item is string => typeof item === 'string');
  return list.length ? list : null;
}
function multiText(text: string | readonly string[]): string[] {
  if (typeof text !== 'string') return [...text];
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * The value to send, or `undefined` when nothing changed (no request, T7).
 * Blank follows ADR-019 §3: null when nullable, otherwise the empty string.
 */
export function cellValue(
  field: CellField,
  text: string | readonly string[],
  current: unknown,
): { value: unknown } | undefined {
  if (field.custom) {
    // C16-S07: a multiple Relation travels as JSON text like Multi-select.
    if (
      field.custom.kind === 'multi_select' ||
      (field.custom.kind === 'relation' && field.custom.multiple)
    ) {
      const list = multiText(text);
      const next = list.length ? list : null;
      return sameCustomValue(next, multiList(current))
        ? undefined
        : { value: next };
    }
    // One Relation record: the id, cleared to null.
    if (field.custom.kind === 'relation') {
      const id = typeof text === 'string' ? text.trim() : '';
      const next = id ? id : null;
      const before =
        typeof current === 'string' && current !== '' ? current : null;
      return next === before ? undefined : { value: next };
    }
    if (typeof text !== 'string') return undefined;
    const parsed = parseCustom(field.custom, text);
    // A format error is caught by cellCheck before sending; keep the text.
    if (!parsed.ok) return { value: text };
    return sameCustomValue(parsed.value, current)
      ? undefined
      : { value: parsed.value };
  }
  if (typeof text !== 'string') return undefined;
  const before = cellText(field, current);
  if (numeric(field)) {
    const left = parseWholeNumber(text, { money: field.kind === 'money' });
    const right = parseWholeNumber(before, { money: field.kind === 'money' });
    if (left.ok && right.ok && left.value === right.value) return undefined;
  }
  const value = text.trim();
  // The value is sent trimmed: only spaces around it is no change (T7).
  if (value === before.trim()) return undefined;
  return {
    value: value === '' ? (field.nullable ? null : '') : wire(field, value),
  };
}

/** Exactly the id and one input (ADR-024 §1, AC3). */
export const cellInput = (
  editing: CellEditing,
  field: CellField,
  id: string,
  value: unknown,
): Record<string, unknown> =>
  field.custom
    ? {
        [editing.idInput]: id,
        custom: { [field.custom.key]: value },
      }
    : {
        [editing.idInput]: id,
        [field.input]: value,
      };

export interface Attempt {
  payload: string;
  key: string;
  /** The last send ended without a known outcome (offline, 401, 5xx). */
  unknown: boolean;
}
/** C03: keep the key while the outcome is unknown; new content, new key. */
export function nextAttempt(
  previous: Attempt | undefined,
  payload: string,
  newKey: () => string,
): Attempt {
  return previous?.unknown && previous.payload === payload
    ? { ...previous, unknown: false }
    : { payload, key: newKey(), unknown: false };
}

const copy = vi as Readonly<Partial<Record<string, string>>>;
/** Rejection code → copy: the key itself, else `<module>.error.<rest>`. */
export function rejectionText(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const [module, ...rest] = code.split('.');
  return copy[code] ?? copy[`${module ?? ''}.error.${rest.join('.')}`];
}

export interface Rejected {
  code: string;
  details?:
    | {
        paths?: string[] | undefined;
        field?: string | undefined;
        reference?: { entity: string; id: string } | undefined;
        fieldCodes?: Record<string, string> | undefined;
      }
    | undefined;
}
export type CellRejection =
  | {
      at: 'cell';
      text: string;
      reference?: { entity: string; id: string } | undefined;
    }
  | { at: 'banner'; text: string };

/**
 * ADR-019 §8.1 for one cell: business code, then `fieldCodes`, then the
 * generic sentence. A rejection the cell cannot hold goes to the banner.
 */
export function cellRejection(
  result: Rejected,
  field: CellField,
  label: string,
  text: string,
): CellRejection {
  const details = result.details;
  const known = rejectionText(
    result.code === 'command.invalid_input' ? undefined : result.code,
  );
  if (field.custom) {
    // C16-S06: a refusal about any custom value belongs to this cell.
    const customPath = `custom.${field.custom.key}`;
    const aboutCustom = (path: string) =>
      path === 'custom' || path.startsWith('custom.');
    const mineCustom =
      (details?.field !== undefined && aboutCustom(details.field)) ||
      (details?.paths ?? []).some(aboutCustom) ||
      details?.fieldCodes?.[customPath] !== undefined;
    if (mineCustom) {
      const sentence =
        customRejection(result.code) ??
        customRejection(details?.fieldCodes?.[customPath]);
      if (sentence) return { at: 'cell', text: sentence };
    }
    return { at: 'banner', text: known ?? vi['admin.save_error'] };
  }
  const mine =
    details?.field === field.input ||
    (details?.paths ?? []).some((path) => path.split('.')[0] === field.input) ||
    details?.fieldCodes?.[field.input] !== undefined;
  if (mine) {
    const value = text.trim();
    const sentence =
      known ??
      rejectionText(details?.fieldCodes?.[field.input]) ??
      (details?.reference
        ? vi['admin.duplicate']
        : !value
          ? fill(vi['admin.required_error'], { field: label })
          : field.kind === 'email'
            ? vi['admin.invalid_email']
            : numeric(field)
              ? vi[
                  field.kind === 'money'
                    ? 'admin.invalid_money'
                    : 'admin.invalid_int'
                ]
              : field.kind === 'ref' || field.kind === 'member'
                ? vi['admin.choice_gone']
                : undefined);
    if (sentence)
      return {
        at: 'cell',
        text: sentence,
        ...(details?.field === field.input && details.reference
          ? { reference: details.reference }
          : {}),
      };
  }
  return { at: 'banner', text: known ?? vi['admin.save_error'] };
}

type Board = NonNullable<View['board']>;
/** One edge of the machine a list moves with (ADR-024 §2). */
export type RowMove = Board['transitions'][number];
export interface RowMoves {
  /** The state column; its cell opens the menu of moves. */
  field: string;
  transitions: readonly RowMove[];
}

/**
 * C05-S19 (ADR-024 §2): the status cell of a list that declares `moveWith`.
 * The metadata already keeps only edges this actor may run under the
 * effective configuration; none at all (a reader) leaves the cell read-only,
 * as does a list without `moveWith` (AC6). From 768px only, like §1.
 */
export function rowMoves(view: View, wide: boolean): RowMoves | undefined {
  const board = view.board;
  if (!wide || view.kind !== 'list' || !board?.transitions.length)
    return undefined;
  return { field: board.field, transitions: board.transitions };
}

/** Edges leaving the row's current state, in manifest order. */
export const movesFrom = (moves: RowMoves, from: unknown): RowMove[] =>
  typeof from === 'string'
    ? moves.transitions.filter((move) => move.from === from)
    : [];

/**
 * AC3: the command refused the edge itself (a target it does not allow, or
 * a source that is no longer the record's state). Those rejections point at
 * the target or source input; anything else is not about the move.
 */
export function moveDenied(result: Rejected, move: RowMove): boolean {
  const inputs = new Set([move.toInput, move.expectedFromInput]);
  const details = result.details;
  return (
    (details?.field !== undefined && inputs.has(details.field)) ||
    (details?.paths ?? []).some((path) =>
      inputs.has(path.split('.')[0] ?? ''),
    ) ||
    Object.keys(details?.fieldCodes ?? {}).some((input) => inputs.has(input))
  );
}

interface Criteria {
  q?: string | undefined;
  filter?: Record<string, unknown> | undefined;
  namedFilter?: string | undefined;
}
/**
 * One request after a save (ADR-024 §1): the row itself by id, and, when the
 * list is narrowed, the same row under the list's conditions to tell whether
 * it still belongs (T8). Both read only that one row.
 */
export function rowQueries(
  view: View,
  id: string,
  criteria: Criteria,
): { name: string; input: Record<string, unknown> }[] {
  const name = view.query ?? '';
  const narrowed =
    (criteria.q !== undefined && criteria.q.length >= 2) ||
    !!criteria.namedFilter ||
    Object.keys(criteria.filter ?? {}).length > 0;
  return [
    {
      name,
      input: {
        ids: [id],
        include: {
          refs: true,
          ...(Object.keys(view.namedFilters ?? {}).length
            ? { matches: true }
            : {}),
        },
      },
    },
    ...(narrowed
      ? [
          {
            name,
            input: {
              ids: [id],
              select: ['id'],
              ...(criteria.q !== undefined && criteria.q.length >= 2
                ? { q: criteria.q }
                : {}),
              ...(Object.keys(criteria.filter ?? {}).length
                ? { filter: criteria.filter }
                : {}),
              ...(criteria.namedFilter
                ? { namedFilter: criteria.namedFilter }
                : {}),
            },
          },
        ]
      : []),
  ];
}

const collator = new Intl.Collator('vi');
/**
 * T8: the saved row no longer sits where the list's order puts it. Same key
 * as the list runner: the sort value (nulls last) then the id, both in the
 * sort direction; text in Vietnamese order (ADR-024 §3).
 */
export function outOfOrder(
  view: View,
  sort: { field: string; dir: 'asc' | 'desc' } | undefined,
  rows: readonly Record<string, unknown>[],
  id: string,
): boolean {
  const field = sort?.field ?? view.defaultSort?.field;
  if (!field) return false;
  const dir = sort?.dir ?? view.defaultSort?.dir ?? 'asc';
  const column = view.columns?.find((item) => item.field === field);
  const kind =
    view.sorts?.find((item) => item.field === field)?.kind ?? column?.kind;
  const order = Object.keys(column?.enumLabels ?? {});
  const base = (x: unknown, y: unknown): number => {
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (kind === 'enum')
      return order.indexOf(String(x)) - order.indexOf(String(y));
    if (kind === 'text') return collator.compare(String(x), String(y));
    const a = String(x);
    const b = String(y);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  const compare = (
    a: Record<string, unknown>,
    b: Record<string, unknown>,
  ): number => {
    const x = a[field];
    const y = b[field];
    const nx = x === null || x === undefined;
    const ny = y === null || y === undefined;
    if (nx !== ny) return nx ? 1 : -1;
    let result = nx ? 0 : base(x, y);
    if (result === 0) {
      const left = String(a.id);
      const right = String(b.id);
      result = left < right ? -1 : left > right ? 1 : 0;
    }
    return dir === 'desc' ? -result : result;
  };
  const index = rows.findIndex((row) => row.id === id);
  const row = rows[index];
  if (!row) return false;
  const before = rows[index - 1];
  const after = rows[index + 1];
  return (
    (before !== undefined && compare(before, row) > 0) ||
    (after !== undefined && compare(row, after) > 0)
  );
}
