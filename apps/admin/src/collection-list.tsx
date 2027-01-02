import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { z } from 'zod';
import {
  BoolValue,
  Button,
  Input,
  Dialog,
  Menu,
  NumberValue,
  formatMoney,
  formatWholeNumber,
  parseWholeNumber,
  NavIcon,
  FieldKindIcon,
} from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import type { ModuleIconName } from '../../../packages/sdk/src/module.js';
import { enumLabelKey } from '../../../packages/platform/registry/enum-label.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';
import {
  clampWidth,
  columnWidth,
  emptyPrefs,
  loadPrefs,
  maxColumnWidth,
  migrateLegacyPrefs,
  minColumnWidth,
  moveField,
  prefsKey,
  resolveColumns,
  savePrefs,
  type GridPrefs,
} from './grid-prefs.js';
import {
  decodeListUrl,
  encodeListUrl,
  type UrlDefinition,
} from './list-url.js';
import {
  cellEditing,
  outOfOrder,
  rowMoves,
  rowFields,
  rowQueries,
  type RowMove,
} from './cell-edit.js';
import { EditableCell, useWide, type CellProblem } from './cell-editor.js';
import { StatusCell } from './status-cell.js';
import { doneMessage, edgeInput } from './form-actions.js';
import { SavedToast } from './saved-toast.js';
import {
  customColumn,
  customFieldPath,
  type CustomFieldMeta,
} from './custom-field.js';
import { CustomFieldTools, type FieldUi } from './custom-field-form.js';
import { acceptsFields, PageMore } from './fields-page.js';
import { CustomValue } from './custom-value.js';
import { flattenCustom, formatCustom } from './custom-values.js';
import { relationRefs, relationText } from './relation-refs.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
type SchemaColumn = NonNullable<View['columns']>[number];
/** C16-S05: a custom field column names itself (`label`), not by a copy key. */
type Column = SchemaColumn & { label?: string; custom?: CustomFieldMeta };
type Row = Record<string, unknown>;
type Filter = NonNullable<View['filters']>[number];
// Operators the admin sends (ADR-009 §6, ADR-026 §7 for int, money, bool).
type Condition = {
  eq?: string | number | boolean;
  me?: true;
  isNull?: boolean;
};
type Sort = { field: string; dir: 'asc' | 'desc' };
export type ListMemory = {
  search: string;
  rows: Row[];
  cursor: string | null;
  total?: { value: number; capped: boolean };
  scroll: number;
  loaded: boolean;
  filter?: Record<string, Condition>;
  filterLabels?: Record<string, string>;
  namedFilter?: string;
  // C05-S16: an explicit sort from `view.sorts`; absent means the query default.
  sort?: Sort;
  // Set after a save elsewhere so the list reloads on return (ADR-019 §3, G7).
  stale?: boolean;
};
export const adminLabel = (key: string | undefined) =>
  (vi as Readonly<Partial<Record<string, string>>>)[key ?? ''] ??
  vi['admin.list'];
/** K01-P7: one button per create form without a parent, in manifest order. */
export interface CreateAction {
  key: string | undefined;
  label: string;
  primary: boolean;
  onClick: () => void;
}
export function buildCreateActions(
  views: readonly View[],
  onOpen: (key: string | undefined) => void,
): CreateAction[] {
  return views
    .filter(
      (view) =>
        view.kind === 'form' &&
        view.formMode === 'create' &&
        view.form !== undefined &&
        view.form.parent === undefined,
    )
    .map((view) => {
      const key = view.form?.key;
      return {
        key,
        label: view.form?.labelKey
          ? adminLabel(view.form.labelKey)
          : vi['admin.create'],
        primary: key === undefined,
        onClick: () => {
          onOpen(key);
        },
      };
    });
}
const columnName = (column: Column) =>
  column.label ?? adminLabel(column.labelKey);
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
/** Whole-number kinds shown right-aligned with tabular digits (ADR-026 §7). */
export const isNumberKind = (kind: string) =>
  kind === 'int' || kind === 'money';
const docRefEntry = z.object({
  entity: z.string(),
  id: z.string(),
  title: z.string().nullable(),
  hidden: z.boolean(),
});
/** ADR-026 §5: a docref resolved by `include.refs`, if present. */
export const docRefOf = (row: Record<string, unknown>, field: string) => {
  const refs = z.record(z.string(), z.unknown()).safeParse(row.refs);
  const entry = refs.success ? refs.data[field] : undefined;
  const parsed = docRefEntry.safeParse(entry);
  return parsed.success ? parsed.data : undefined;
};
/**
 * C16-S07: entries of `row.refs` by field. Read as unknown values so one
 * Relation field holding an array does not hide the ref/member entries.
 */
const refsOf = (row: Record<string, unknown>): Record<string, unknown> => {
  const refs = z.record(z.string(), z.unknown()).safeParse(row.refs);
  return refs.success ? refs.data : {};
};
const memberRefEntry = z.object({
  id: z.string(),
  title: z.string().nullable(),
  hidden: z.boolean(),
  inactive: z.boolean().optional(),
});
const refEntry = z.object({
  title: z.string().nullable(),
  hidden: z.boolean(),
  inactive: z.boolean().optional(),
});
/** A related block's title: enum titles use the same label rule as columns. */
export function relatedTitle(
  entity: string,
  field: string,
  row: Record<string, unknown>,
): string {
  const value = row[field];
  if (typeof value === 'string') {
    const label = (vi as Readonly<Partial<Record<string, string>>>)[
      enumLabelKey(entity, field, value)
    ];
    if (label !== undefined) return label;
  }
  return formatAdminValue({ field, kind: 'text' }, row);
}
export function formatAdminValue(column: Column, row: Row): string {
  const value = row[column.field];
  if (column.custom)
    return column.custom.kind === 'relation'
      ? relationText(relationRefs(row, column.field))
      : formatCustom(column.custom, value);
  if (column.kind === 'docref') {
    if (value === null || value === undefined || value === '') return '';
    const ref = docRefOf(row, column.field);
    return !ref || ref.hidden ? vi['admin.no_access'] : (ref.title ?? '—');
  }
  if (value === null || value === undefined || value === '') return '—';
  if (isNumberKind(column.kind))
    return typeof value === 'number' && Number.isSafeInteger(value)
      ? column.kind === 'money'
        ? formatMoney(value)
        : formatWholeNumber(value)
      : '—';
  if (column.kind === 'bool')
    return typeof value === 'boolean'
      ? vi[value ? 'admin.bool_yes' : 'admin.bool_no']
      : '—';
  if (column.kind === 'ref' || column.kind === 'member') {
    const parsed = refEntry.safeParse(refsOf(row)[column.field]);
    const ref = parsed.success ? parsed.data : undefined;
    return !ref || ref.hidden
      ? vi['admin.no_access']
      : ref.inactive
        ? vi['admin.left'].replace('{name}', ref.title ?? '—')
        : (ref.title ?? '—');
  }
  if (column.kind === 'date' && typeof value === 'string')
    return value.slice(0, 10).split('-').reverse().join('/');
  if (column.kind === 'datetime' && typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? '—'
      : new Intl.DateTimeFormat('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(date);
  }
  if (column.kind === 'enum' && typeof value === 'string')
    return (
      (vi as Readonly<Partial<Record<string, string>>>)[
        column.enumLabels?.[value] ?? ''
      ] ?? '—'
    );
  return typeof value === 'string' ? value : '—';
}
/**
 * C16-S07: a read-only Relation cell from 768px opens the first visible linked
 * record in the quick view. No visible ref (or no detail view) keeps the old
 * row behaviour.
 */
const relationPeekAttrs = (
  column: Column,
  row: Row,
  schema: WorkspaceSchema | undefined,
  wide: boolean,
): Record<string, string> => {
  if (!wide || column.custom?.kind !== 'relation') return {};
  const target = column.custom.target;
  if (
    !target ||
    !(
      schema?.modules.some((module) =>
        module.views.some(
          (view) => view.kind === 'detail' && view.entity === target,
        ),
      ) ?? false
    )
  )
    return {};
  const first = relationRefs(row, column.field).find(
    (ref) => !ref.hidden && !ref.missing && ref.title !== null,
  );
  return first
    ? { 'data-relation-target': target, 'data-relation-first': first.id }
    : {};
};
/** One value as every screen shows it: list, panel, detail, phone (C05 KP0). */
export function AdminValue({
  column,
  row,
  panel = false,
}: {
  column: Column;
  row: Row;
  panel?: boolean;
}): ReactNode {
  const value = row[column.field];
  if (column.custom)
    return (
      <CustomValue
        panel={panel}
        meta={column.custom}
        value={value}
        refs={relationRefs(row, column.field)}
      />
    );
  if (column.kind === 'bool' && typeof value === 'boolean')
    return (
      <BoolValue
        value={value}
        yes={vi['admin.bool_yes']}
        no={vi['admin.bool_no']}
      />
    );
  if (
    isNumberKind(column.kind) &&
    typeof value === 'number' &&
    Number.isSafeInteger(value)
  )
    return <NumberValue value={value} money={column.kind === 'money'} />;
  if (column.kind === 'docref') {
    const text = formatAdminValue(column, row);
    if (text === '') return null;
    return text === vi['admin.no_access'] ? (
      text
    ) : (
      <span className="mono">{text}</span>
    );
  }
  return formatAdminValue(column, row);
}
/** Bằng… / Trống / Có giá trị for an int or money filter (flow C05 T29). */
function NumberFilter({
  field,
  onApply,
  onClose,
}: {
  field: Filter;
  onApply: (condition: Condition, value: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const money = field.kind === 'money';
  const htmlId = `number-filter-${field.field}`;
  return (
    <Dialog title={adminLabel(field.labelKey)} onClose={onClose}>
      <form
        className="number-filter"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = parseWholeNumber(text, { money });
          if (!parsed.ok || parsed.value === null) {
            setInvalid(true);
            return;
          }
          onApply(
            { eq: parsed.value },
            money ? formatMoney(parsed.value) : formatWholeNumber(parsed.value),
          );
        }}
      >
        <label htmlFor={htmlId}>{vi['admin.filter_equals']}</label>
        <Input
          id={htmlId}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={`${htmlId}-error`}
          onChange={(event) => {
            setText(event.target.value);
            setInvalid(false);
          }}
        />
        <p className="record-error" id={`${htmlId}-error`}>
          {invalid && vi[money ? 'admin.invalid_money' : 'admin.invalid_int']}
        </p>
        <Button tone="primary" type="submit">
          {vi['admin.filter_apply']}
        </Button>
      </form>
      <Button
        onClick={() => {
          onApply({ isNull: true }, vi['admin.filter_empty']);
        }}
      >
        {vi['admin.filter_empty']}
      </Button>
      <Button
        onClick={() => {
          onApply({ isNull: false }, vi['admin.filter_not_empty']);
        }}
      >
        {vi['admin.filter_not_empty']}
      </Button>
    </Dialog>
  );
}
const output = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          items: z.array(z.record(z.string(), z.unknown())),
          nextCursor: z.string().nullable(),
          total: z
            .object({ value: z.number(), capped: z.boolean() })
            .optional(),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});

/** Chip text for a condition read back from the URL (labels are not in the URL). */
function urlLabel(field: Filter, condition: Condition): string {
  const chip = (value: string) =>
    fill(vi['admin.filter_chip'], {
      field: adminLabel(field.labelKey),
      value,
    });
  if (condition.me) return vi['admin.mine'];
  if (condition.isNull !== undefined)
    return chip(
      vi[condition.isNull ? 'admin.filter_empty' : 'admin.filter_not_empty'],
    );
  if (field.kind === 'enum' && typeof condition.eq === 'string')
    return adminLabel(field.enumLabels?.[condition.eq]);
  if (field.kind === 'bool' && typeof condition.eq === 'boolean')
    return chip(vi[condition.eq ? 'admin.bool_yes' : 'admin.bool_no']);
  if (isNumberKind(field.kind) && typeof condition.eq === 'number')
    return chip(
      field.kind === 'money'
        ? formatMoney(condition.eq)
        : formatWholeNumber(condition.eq),
    );
  return adminLabel(field.labelKey);
}
const urlDefinition = (view: View): UrlDefinition => ({
  namedFilters: Object.keys(view.namedFilters ?? {}),
  filters: (view.filters ?? []).map((item) => ({
    field: item.field,
    kind: item.kind,
    ...(item.enumLabels ? { enumValues: Object.keys(item.enumLabels) } : {}),
  })),
  sorts: (view.sorts ?? []).map((item) => item.field),
});

/** ADR-026 §6.3: an edge whose action form the list asks its host to open. */
export interface RowAction {
  form: View;
  /** Id, target and source: filled by the admin, never shown. */
  fixed: Record<string, string>;
  row: Row;
  /** `titleField` value of the row, for the dialog's `{code}`/`{name}`. */
  title: string;
  onCancel: () => void;
  onSaved: (runId: string) => void;
}

export function CollectionList({
  workspaceId,
  owner,
  legacyOwner,
  extraColumns,
  view,
  memories,
  icon,
  createActions,
  onOpen,
  onQuick,
  onPeek,
  onBoard,
  schema,
  editForm,
  onOpenRecord,
  changed,
  canManageFields,
  onFields,
  renderAction,
}: {
  workspaceId: string;
  /** Account id for browser-only column settings; undefined keeps them in memory. */
  owner: string | undefined;
  /** C05-309: old email key, moved to `owner` on first load. */
  legacyOwner?: string | undefined;
  /** Detail-view columns; those missing from the list start hidden (T17). */
  extraColumns?: Column[] | undefined;
  view: View;
  icon?: ModuleIconName | undefined;
  memories: Map<string, ListMemory>;
  createActions?: readonly CreateAction[] | undefined;
  onOpen?: ((id: string) => void) | undefined;
  // C05-S17: from 768px the name cell opens the quick-view panel instead.
  onQuick?: ((id: string) => void) | undefined;
  // C16-S07: from 768px a read-only Relation cell opens its first linked record.
  onPeek?: ((entity: string, id: string) => void) | undefined;
  // C05-S11: the same entity has a board view.
  onBoard?: (() => void) | undefined;
  // C05-S18: the edit form whose command saves one cell (ADR-024 §1).
  schema?: WorkspaceSchema | undefined;
  editForm?: View | undefined;
  onOpenRecord?: ((entity: string, id: string) => void) | undefined;
  /** C05-S18: a cell saved or undone in the quick view; re-read that row. */
  changed?: { id: string; n: number } | undefined;
  /** C16-S05: holds `platform.manage_custom_fields` (the Chủ). */
  canManageFields?: boolean | undefined;
  /** C16-S09: opens the data fields page of this entity (the "…" menu). */
  onFields?: (() => void) | undefined;
  /** C05-S19: renders the action form of a status edge (ADR-026 §6.3). */
  renderAction?: ((action: RowAction) => ReactNode) | undefined;
}) {
  const key = `${workspaceId}/${view.entity}`;
  const [memory, setMemory] = useState<ListMemory>(
    () =>
      memories.get(key) ?? {
        search: '',
        rows: [],
        cursor: null,
        scroll: 0,
        loaded: false,
      },
  );
  // T3: a URL that carries view, filters or sort wins over the remembered list.
  const fromUrl = useMemo(
    () => decodeListUrl(window.location.search, urlDefinition(view)),
    [],
  );
  const [search, setSearch] = useState(memory.search);
  const [filter, setFilter] = useState<Record<string, Condition>>(
    fromUrl ? fromUrl.filter : (memory.filter ?? {}),
  );
  const [filterLabels, setFilterLabels] = useState<Record<string, string>>(
    fromUrl
      ? Object.fromEntries(
          Object.entries(fromUrl.filter).flatMap(([field, condition]) => {
            const spec = (view.filters ?? []).find(
              (item) => item.field === field,
            );
            return spec ? [[field, urlLabel(spec, condition)]] : [];
          }),
        )
      : (memory.filterLabels ?? {}),
  );
  const [namedFilter, setNamedFilter] = useState(
    fromUrl ? fromUrl.namedFilter : (memory.namedFilter ?? ''),
  );
  const [viewMenu, setViewMenu] = useState(false);
  const storageKey = prefsKey(owner, workspaceId, view.entity);
  const [prefs, setPrefs] = useState<GridPrefs>(() => {
    // C05-309: without an account id nothing is read, moved or saved.
    if (owner && legacyOwner) migrateLegacyPrefs(owner, legacyOwner);
    return loadPrefs(storageKey);
  });
  const [columnMenu, setColumnMenu] = useState(false);
  const [columnBox, setColumnBox] = useState<CSSProperties>();
  const columnButton = useRef<HTMLButtonElement>(null);
  const columnPopover = useRef<HTMLDivElement>(null);
  const [announce, setAnnounce] = useState('');
  const dragging = useRef<string | undefined>(undefined);
  const [picker, setPicker] = useState<Filter>();
  const [numberFilter, setNumberFilter] = useState<Filter>();
  const [sort, setSort] = useState<Sort | undefined>(
    fromUrl ? fromUrl.sort : memory.sort,
  );
  // '' lists every sortable field; a field name comes from its column title.
  const [sortPicker, setSortPicker] = useState<string>();
  const [choices, setChoices] = useState<{ id: string; label: string }[]>([]);
  const [choiceSearch, setChoiceSearch] = useState('');
  const [choiceError, setChoiceError] = useState(false);
  const [choiceBusy, setChoiceBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [skeleton, setSkeleton] = useState(false);
  const [selected, setSelected] = useState<Row>();
  const inDetail = useRef(false);
  const state = useRef(memory);
  const criteria = useRef({ filter, filterLabels, namedFilter, sort });
  criteria.current = { filter, filterLabels, namedFilter, sort };
  const sorts = view.sorts ?? [];
  const sortLabel = (value: Sort) =>
    vi['admin.sort_chip']
      .replace(
        '{field}',
        adminLabel(sorts.find((item) => item.field === value.field)?.labelKey),
      )
      .replace(
        '{direction}',
        vi[value.dir === 'asc' ? 'admin.sort_asc' : 'admin.sort_desc'],
      );
  const controller = useRef<AbortController | null>(null);
  // C16-S05: custom fields follow the declared columns (AC2: at the end).
  const customFields = useMemo(
    () =>
      schema?.modules.flatMap(
        (item) => item.customFields?.[view.entity] ?? [],
      ) ?? [],
    [schema, view.entity],
  );
  // C16-S09: a data type that does not accept custom fields has no manage paths.
  const manage =
    canManageFields === true &&
    schema !== undefined &&
    acceptsFields(schema, view.entity);
  const hasFieldsPage =
    schema !== undefined && acceptsFields(schema, view.entity);
  const [fieldUi, setFieldUi] = useState<FieldUi>();
  const focusNew = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusNew.current) return;
    const last = customFields.at(-1);
    const target =
      last &&
      document.querySelector<HTMLElement>(
        `[data-field-head="${CSS.escape(customFieldPath(last.key))}"]`,
      );
    if (target) {
      focusNew.current = false;
      target.focus();
    }
  }, [customFields]);
  const wide = useWide();
  // C05-309: phone cards use the default hidden columns, never the desktop choice.
  const columnPrefs: GridPrefs = wide
    ? prefs
    : { widths: prefs.widths, order: prefs.order };
  const resolved = resolveColumns<Column>(
    [...(view.columns ?? []), ...customFields.map(customColumn)],
    extraColumns ?? [],
    view.titleField,
    columnPrefs,
  );
  const columns = resolved.visible;
  const title = resolved.all[0];
  // C05-S18 (T6–T8): cells that edit, rows that left the conditions.
  const editing = schema
    ? cellEditing(view, resolved.all, editForm, wide)
    : undefined;
  // C05-S19: the status cell of a list that moves with a machine.
  const moves = schema ? rowMoves(view, wide) : undefined;
  const [action, setAction] = useState<{
    form: View;
    move: RowMove;
    row: Row;
    from: string;
    to: string;
  }>();
  const [outside, setOutside] = useState<ReadonlySet<string>>(new Set());
  const [moved, setMoved] = useState(false);
  const [problem, setProblem] = useState<CellProblem>();
  const [cellToast, setCellToast] = useState<{
    runId: string;
    id: string;
    text: string;
    name: string;
  }>();
  const changePrefs = (next: GridPrefs) => {
    setPrefs(next);
    savePrefs(storageKey, next);
  };
  const widthOf = (column: Column) =>
    columnWidth(prefs, column.field, column === title);
  const setWidth = (column: Column, value: number) => {
    changePrefs({
      ...prefs,
      widths: { ...prefs.widths, [column.field]: clampWidth(value) },
    });
  };
  const reorder = (field: string, delta: number) => {
    const names = resolved.all.map((item) => item.field);
    const next = moveField(names, field, delta);
    if (next === names) return;
    changePrefs({ ...prefs, order: next.slice(1) });
    const column = resolved.all.find((item) => item.field === field);
    setAnnounce(
      fill(vi['admin.column_moved'], {
        name: column ? columnName(column) : adminLabel(undefined),
        n: String(next.indexOf(field) + 1),
      }),
    );
  };
  const toggleColumn = (field: string) => {
    const hidden = new Set(
      resolved.all
        .filter((item) => resolved.isHidden(item.field))
        .map((item) => item.field),
    );
    if (!hidden.delete(field)) hidden.add(field);
    changePrefs({ ...prefs, hidden: [...hidden] });
  };
  const countText = !memory.loaded
    ? '…'
    : memory.total?.capped
      ? '10.000+'
      : String(memory.total?.value ?? memory.rows.length);
  const gridStyle = {
    '--grid-cols': columns
      .map((column) => `${String(widthOf(column))}px`)
      .concat(manage ? ['var(--kb-touch)'] : [])
      .join(' '),
  } as CSSProperties;
  async function load(term: string, append = false) {
    const { filter, filterLabels, namedFilter, sort } = criteria.current;
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setError(false);
    try {
      const body = output.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          signal: active.signal,
          body: JSON.stringify({
            queries: [
              {
                name: view.query,
                input: {
                  limit: 25,
                  ...(term.length >= 2 ? { q: term } : {}),
                  filter,
                  ...(namedFilter ? { namedFilter } : {}),
                  ...(sort ? { sort } : {}),
                  ...(append && state.current.cursor
                    ? { cursor: state.current.cursor }
                    : {}),
                  include: {
                    total: true,
                    refs: true,
                    ...(customFields.length ? { custom: true } : {}),
                    ...(Object.keys(view.namedFilters ?? {}).length
                      ? { matches: true }
                      : {}),
                  },
                },
              },
            ],
          }),
        }),
      );
      if (active.signal.aborted) return;
      const result = body.results[0];
      if (!result?.ok) throw new Error('query.failed');
      const next: ListMemory = {
        search: term,
        filter,
        filterLabels,
        namedFilter,
        ...(sort ? { sort } : {}),
        rows: append
          ? [...state.current.rows, ...result.data.items.map(flattenCustom)]
          : result.data.items.map(flattenCustom),
        cursor: result.data.nextCursor,
        ...(result.data.total ? { total: result.data.total } : {}),
        scroll: state.current.scroll,
        loaded: true,
      };
      state.current = next;
      memories.set(key, next);
      setMemory(next);
      // T8: a new read sorts and filters again; the notice goes.
      setOutside(new Set());
      setMoved(false);
    } catch {
      if (!active.signal.aborted) setError(true);
    } finally {
      if (!active.signal.aborted) setBusy(false);
    }
  }
  /** ADR-024 §1: after a cell save, read only that row; it stays in place. */
  async function rereadRow(id: string, shown: Row) {
    const { filter, namedFilter, sort } = criteria.current;
    let fresh = shown;
    let inside = true;
    const built = rowQueries(view, id, {
      q: state.current.search,
      filter,
      namedFilter,
    });
    const queries = customFields.length
      ? built.map((query, index) =>
          index === 0
            ? {
                ...query,
                input: {
                  ...query.input,
                  include: {
                    ...(query.input.include as Record<string, unknown>),
                    custom: true,
                  },
                },
              }
            : query,
        )
      : built;
    try {
      const body = output.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          body: JSON.stringify({ queries }),
        }),
      );
      const first = body.results[0];
      const item = first?.ok ? first.data.items[0] : undefined;
      if (item) fresh = flattenCustom(item);
      const second = body.results[1];
      if (second?.ok) inside = second.data.items.length > 0;
    } catch {
      // Keep the saved value on screen; the next refresh reads it again.
    }
    const next: ListMemory = {
      ...state.current,
      rows: state.current.rows.map((row) => (row.id === id ? fresh : row)),
    };
    state.current = next;
    memories.set(key, next);
    setMemory(next);
    setOutside((current) => {
      const updated = new Set(current);
      if (inside) updated.delete(id);
      else updated.add(id);
      return updated;
    });
    if (!inside || outOfOrder(view, sort, next.rows, id)) setMoved(true);
  }
  const changedN = changed?.n;
  const changedId = changed?.id;
  useEffect(() => {
    if (changedN === undefined || !changedId) return;
    const row = state.current.rows.find((item) => item.id === changedId);
    if (row) void rereadRow(changedId, row);
    // Only a new change counts; rereadRow reads the latest list state.
  }, [changedN]);
  const openRow = (row: Row) => {
    inDetail.current = true;
    state.current.scroll = window.scrollY;
    if (onOpen && typeof row.id === 'string') {
      onOpen(row.id);
      return;
    }
    setSelected(row);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    if (
      !state.current.loaded ||
      state.current.stale ||
      search !== state.current.search ||
      JSON.stringify(filter) !== JSON.stringify(state.current.filter ?? {}) ||
      namedFilter !== (state.current.namedFilter ?? '') ||
      JSON.stringify(sort) !== JSON.stringify(state.current.sort) ||
      controller.current?.signal.aborted
    ) {
      const timer = window.setTimeout(
        () => void load(search),
        search === state.current.search ? 0 : 300,
      );
      return () => {
        window.clearTimeout(timer);
      };
    }
    return undefined;
    // A view is mounted with a stable workspace/entity key.
  }, [search, filter, namedFilter, sort]);
  useEffect(() => {
    const text = encodeListUrl(
      { namedFilter, filter, sort },
      urlDefinition(view),
    );
    // C05-S17: the quick-view panel owns the `open` parameter; keep it.
    const open = new URLSearchParams(window.location.search).get('open');
    const params = new URLSearchParams(text);
    if (open) params.set('open', open);
    const next = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${next ? `?${next}` : ''}`,
    );
  }, [filter, namedFilter, sort]);
  useEffect(() => {
    if (!picker) return;
    const active = new AbortController();
    setChoices([]);
    setChoiceError(false);
    setChoiceBusy(true);
    setChoiceSearch('');
    void (async () => {
      const found = new Map<string, string>();
      if (picker.kind === 'member') {
        const members = z
          .object({
            active: z.array(
              z.object({ memberId: z.string(), email: z.string() }),
            ),
          })
          .parse(
            await request(`/api/w/${workspaceId}/members`, {
              signal: active.signal,
            }),
          );
        for (const member of members.active)
          found.set(
            member.memberId,
            member.email.split('@')[0] ?? member.email,
          );
      }
      let cursor: string | null = null;
      do {
        const body = output.parse(
          await request(`/api/w/${workspaceId}/queries`, {
            method: 'POST',
            signal: active.signal,
            body: JSON.stringify({
              queries: [
                {
                  name: picker.kind === 'member' ? view.query : picker.query,
                  input: {
                    limit: 100,
                    select: [
                      picker.kind === 'member'
                        ? picker.field
                        : picker.titleField,
                    ],
                    include: { refs: true },
                    ...(cursor ? { cursor } : {}),
                  },
                },
              ],
            }),
          }),
        );
        const result = body.results[0];
        if (!result?.ok) throw new Error('query.failed');
        for (const row of result.data.items) {
          if (picker.kind === 'member') {
            const parsed = memberRefEntry.safeParse(refsOf(row)[picker.field]);
            const member = parsed.success ? parsed.data : undefined;
            if (member && !member.hidden)
              found.set(
                member.id,
                member.inactive
                  ? vi['admin.left'].replace('{name}', member.title ?? '—')
                  : (member.title ?? '—'),
              );
          } else if (typeof row.id === 'string') {
            const label = row[picker.titleField ?? ''];
            found.set(row.id, typeof label === 'string' ? label : '—');
          }
        }
        cursor = result.data.nextCursor;
      } while (cursor && !active.signal.aborted);
      if (!active.signal.aborted)
        setChoices([...found].map(([id, label]) => ({ id, label })));
    })()
      .catch(() => {
        if (!active.signal.aborted) setChoiceError(true);
      })
      .finally(() => {
        if (!active.signal.aborted) setChoiceBusy(false);
      });
    return () => {
      active.abort();
    };
  }, [picker]);
  const clear = () => {
    setSearch('');
    setFilter({});
    setFilterLabels({});
    setNamedFilter('');
  };
  useEffect(() => {
    const refresh = (event: Event) => {
      if (
        event instanceof CustomEvent &&
        z.object({ workspaceId: z.string() }).safeParse(event.detail).data
          ?.workspaceId !== workspaceId
      )
        return;
      if (document.visibilityState === 'visible')
        void load(state.current.search);
    };
    const remember = () => {
      if (inDetail.current) return;
      state.current.scroll = window.scrollY;
      memories.set(key, state.current);
    };
    window.scrollTo(0, state.current.scroll);
    window.addEventListener('scroll', remember);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('workspace-metadata-invalidated', refresh);
    return () => {
      controller.current?.abort();
      window.removeEventListener('scroll', remember);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('workspace-metadata-invalidated', refresh);
    };
  }, []);
  useEffect(() => {
    if (!busy || memory.loaded) {
      setSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSkeleton(true);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [busy, memory.loaded]);
  // C05-309: the Cột menu is a non-modal popover anchored under its button.
  useLayoutEffect(() => {
    if (!columnMenu) return;
    const place = () => {
      const anchor = columnButton.current;
      const pop = columnPopover.current;
      if (!anchor || !pop) return;
      const margin = 8;
      const gap = 4;
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(pop.offsetWidth, window.innerWidth - margin * 2);
      const left = Math.max(
        margin,
        Math.min(rect.left, window.innerWidth - margin - width),
      );
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const flip = below < 160 && above > below;
      const maxHeight = Math.max(120, flip ? above : below);
      setColumnBox({
        position: 'fixed',
        top: flip
          ? Math.max(
              margin,
              rect.top - gap - Math.min(pop.offsetHeight, maxHeight),
            )
          : rect.bottom + gap,
        left,
        maxHeight,
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [columnMenu]);
  const placed = columnBox !== undefined;
  useEffect(() => {
    if (!columnMenu || !placed) return;
    columnPopover.current
      ?.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled])',
      )
      ?.focus();
  }, [columnMenu, placed]);
  useEffect(() => {
    if (!columnMenu) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (columnPopover.current?.contains(target)) return;
      if (columnButton.current?.contains(target)) return;
      setColumnMenu(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setColumnMenu(false);
      columnButton.current?.focus();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [columnMenu]);
  const columnPopoverKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const pop = columnPopover.current;
    if (!pop) return;
    const items = [
      ...pop.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.shiftKey ? index - 1 : index + 1;
    if (next < 0 || next >= items.length) {
      event.preventDefault();
      setColumnMenu(false);
      columnButton.current?.focus();
    }
  };
  if (selected)
    return (
      <section className="collection-page">
        <Button
          onClick={() => {
            inDetail.current = false;
            setSelected(undefined);
            window.requestAnimationFrame(() => {
              window.scrollTo(0, state.current.scroll);
            });
          }}
        >
          {vi['admin.back']}
        </Button>
        <h1>
          {title ? formatAdminValue(title, selected) : vi['admin.detail']}
        </h1>
        <dl>
          {columns.map((column) => (
            <div key={column.field}>
              <dt>{columnName(column)}</dt>
              <dd>
                <AdminValue column={column} row={selected} panel />
              </dd>
            </div>
          ))}
        </dl>
      </section>
    );
  return (
    <section className="collection-page">
      <div className="page-bar">
        {icon && <NavIcon name={icon} />}
        <h1>{adminLabel(view.labelKey)}</h1>
        {createActions?.map((action, index) => (
          <Button
            key={action.key ?? `new-${String(index)}`}
            tone={action.primary ? 'primary' : ''}
            onClick={action.onClick}
          >
            {action.label}
          </Button>
        ))}
        {hasFieldsPage && onFields && <PageMore onFields={onFields} />}
      </div>
      {problem && (
        <div className="record-banner" role="alert">
          {problem.kind === 'session' ? (
            <>
              <p>{vi['admin.session_error']}</p>
              <Button
                onClick={() => {
                  window.open('/login', '_blank', 'noopener');
                }}
              >
                {vi['admin.sign_in']}
              </Button>
            </>
          ) : (
            <p>{problem.text}</p>
          )}
        </div>
      )}
      <div
        className="collection-viewbar"
        aria-label={vi['admin.views']}
        role="group"
      >
        {Object.keys(view.namedFilters ?? {}).length ? (
          <Button
            aria-haspopup="menu"
            aria-label={`${
              namedFilter
                ? adminLabel(view.namedFilters?.[namedFilter]?.labelKey)
                : vi['admin.all']
            }, ${vi['admin.count'].replace('{count}', countText)}`}
            onClick={() => {
              setViewMenu(true);
            }}
          >
            {namedFilter
              ? adminLabel(view.namedFilters?.[namedFilter]?.labelKey)
              : vi['admin.all']}
            <span className="collection-count" aria-hidden="true">
              {countText}
            </span>
          </Button>
        ) : (
          <span className="collection-view-text">
            {vi['admin.all']}
            <span className="collection-count" aria-hidden="true">
              {countText}
            </span>
            <span className="visually-hidden">
              {`, ${vi['admin.count'].replace('{count}', countText)}`}
            </span>
          </span>
        )}
        <Button
          ref={columnButton}
          className="grid-only"
          aria-haspopup="dialog"
          aria-expanded={columnMenu}
          aria-controls="column-menu-popover"
          onClick={() => {
            setColumnMenu(!columnMenu);
          }}
        >
          {vi['admin.columns']}
        </Button>
      </div>
      {(moved || outside.size > 0) && (
        <div className="collection-stale" role="status">
          <p>{vi['admin.stale_notice']}</p>
          <Button disabled={busy} onClick={() => void load(search)}>
            {vi['admin.refresh']}
          </Button>
        </div>
      )}
      {viewMenu && (
        <Menu
          label={vi['admin.views']}
          onClose={() => {
            setViewMenu(false);
          }}
        >
          {[
            ['', vi['admin.all']] as const,
            ...Object.entries(view.namedFilters ?? {}).map(
              ([key, value]) => [key, adminLabel(value.labelKey)] as const,
            ),
          ].map(([key, label]) => (
            <Button
              key={key}
              role="menuitemradio"
              aria-checked={namedFilter === key}
              onClick={() => {
                setNamedFilter(key);
                setViewMenu(false);
              }}
            >
              {label}
            </Button>
          ))}
        </Menu>
      )}
      {columnMenu &&
        createPortal(
          <div
            ref={columnPopover}
            id="column-menu-popover"
            className="column-popover"
            role="dialog"
            aria-labelledby="column-menu-title"
            tabIndex={-1}
            style={
              columnBox ?? {
                position: 'fixed',
                top: 0,
                left: 0,
                visibility: 'hidden',
              }
            }
            onKeyDown={columnPopoverKeys}
          >
            <h2 id="column-menu-title" className="column-popover-title">
              {vi['admin.columns_title']}
            </h2>
            <p>{vi['admin.columns_hint']}</p>
            <ul className="column-menu">
              {resolved.all.map((column, index) => {
                const name = columnName(column);
                return (
                  <li
                    key={column.field}
                    draggable={index > 0}
                    onDragStart={() => {
                      dragging.current = column.field;
                    }}
                    onDragOver={(event) => {
                      if (index > 0) event.preventDefault();
                    }}
                    onDrop={() => {
                      const from = resolved.all.findIndex(
                        (item) => item.field === dragging.current,
                      );
                      if (
                        dragging.current &&
                        from > 0 &&
                        index > 0 &&
                        from !== index
                      )
                        reorder(dragging.current, index - from);
                      dragging.current = undefined;
                    }}
                  >
                    {index > 0 ? (
                      <button
                        type="button"
                        className="column-handle"
                        aria-label={fill(vi['admin.column_drag'], { name })}
                        onKeyDown={(event) => {
                          if (
                            event.key === 'ArrowUp' ||
                            event.key === 'ArrowDown'
                          ) {
                            event.preventDefault();
                            reorder(
                              column.field,
                              event.key === 'ArrowUp' ? -1 : 1,
                            );
                          }
                        }}
                      >
                        ⋮⋮
                      </button>
                    ) : (
                      <span className="column-handle" aria-hidden="true" />
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={!resolved.isHidden(column.field)}
                        disabled={index === 0}
                        onChange={() => {
                          toggleColumn(column.field);
                        }}
                      />
                      <FieldKindIcon kind={column.kind} />
                      {name}
                      {index === 0 && (
                        <small> ({vi['admin.column_fixed']})</small>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="visually-hidden" role="status" aria-live="polite">
              {announce}
            </p>
            {manage && (
              <Button
                onClick={() => {
                  setColumnMenu(false);
                  setFieldUi({ step: 'kind' });
                }}
              >
                {vi['admin.add_field']}
              </Button>
            )}
            <Button
              onClick={() => {
                changePrefs(emptyPrefs());
                setAnnounce('');
              }}
            >
              {vi['admin.columns_reset']}
            </Button>
            <Button
              onClick={() => {
                setColumnMenu(false);
                columnButton.current?.focus();
              }}
            >
              {vi['common.close']}
            </Button>
          </div>,
          document.body,
        )}
      <div className="collection-tools">
        {view.search && (
          <label>
            {vi['admin.search']}
            <Input
              aria-label={vi['admin.search']}
              value={search}
              onChange={(event) => {
                controller.current?.abort();
                setSearch(event.target.value);
              }}
            />
            <small>{vi['admin.search_hint']}</small>
          </label>
        )}
        <Button disabled={busy} onClick={() => void load(search)}>
          {vi['admin.refresh']}
        </Button>
        {!!sorts.length && (
          <Button
            onClick={() => {
              setSortPicker('');
            }}
          >
            {vi['admin.sort']}
          </Button>
        )}
        {onBoard && <Button onClick={onBoard}>{vi['admin.board']}</Button>}
      </div>
      {!!(
        (view.filters?.length ?? 0) +
        Object.keys(view.namedFilters ?? {}).length
      ) && (
        <div className="collection-filters" aria-label={vi['admin.filter']}>
          {(view.filters ?? []).map((field) =>
            field.kind === 'enum' ? (
              Object.entries(field.enumLabels ?? {}).map(([value, label]) => (
                <Button
                  key={`${field.field}/${value}`}
                  aria-pressed={filter[field.field]?.eq === value}
                  onClick={() => {
                    setFilter({ ...filter, [field.field]: { eq: value } });
                    setFilterLabels({
                      ...filterLabels,
                      [field.field]: adminLabel(label),
                    });
                  }}
                >
                  {adminLabel(label)}
                </Button>
              ))
            ) : field.kind === 'bool' ? (
              [true, false].map((value) => {
                const text = fill(vi['admin.filter_chip'], {
                  field: adminLabel(field.labelKey),
                  value: vi[value ? 'admin.bool_yes' : 'admin.bool_no'],
                });
                return (
                  <Button
                    key={`${field.field}/${String(value)}`}
                    aria-pressed={filter[field.field]?.eq === value}
                    onClick={() => {
                      setFilter({ ...filter, [field.field]: { eq: value } });
                      setFilterLabels({ ...filterLabels, [field.field]: text });
                    }}
                  >
                    {text}
                  </Button>
                );
              })
            ) : isNumberKind(field.kind) ? (
              <Button
                key={field.field}
                aria-pressed={filter[field.field] !== undefined}
                onClick={() => {
                  setNumberFilter(field);
                }}
              >
                {filterLabels[field.field] ?? adminLabel(field.labelKey)}
              </Button>
            ) : field.kind === 'member' ||
              (field.kind === 'ref' && field.query) ? (
              <Button
                key={field.field}
                onClick={() => {
                  setPicker(field);
                }}
              >
                {filterLabels[field.field] ??
                  (field.kind === 'member'
                    ? vi['admin.mine']
                    : adminLabel(field.labelKey))}
              </Button>
            ) : null,
          )}
          <Button onClick={clear}>{vi['admin.clear']}</Button>
        </div>
      )}
      {numberFilter && (
        <NumberFilter
          field={numberFilter}
          onClose={() => {
            setNumberFilter(undefined);
          }}
          onApply={(condition, value) => {
            setFilter({ ...filter, [numberFilter.field]: condition });
            setFilterLabels({
              ...filterLabels,
              [numberFilter.field]: fill(vi['admin.filter_chip'], {
                field: adminLabel(numberFilter.labelKey),
                value,
              }),
            });
            setNumberFilter(undefined);
          }}
        />
      )}
      {sort && (
        <div className="collection-sort">
          <span>{sortLabel(sort)}</span>
          <Button
            onClick={() => {
              setSort(undefined);
            }}
          >
            {vi['admin.sort_remove']}
          </Button>
        </div>
      )}
      {sortPicker !== undefined && (
        <Menu
          label={
            sortPicker
              ? adminLabel(
                  sorts.find((item) => item.field === sortPicker)?.labelKey,
                )
              : vi['admin.sort_by']
          }
          onClose={() => {
            setSortPicker(undefined);
          }}
        >
          {sorts
            .filter((item) => !sortPicker || item.field === sortPicker)
            .map((item, index) => (
              <Fragment key={item.field}>
                {!sortPicker && (
                  <>
                    {index > 0 && <hr />}
                    <b className="collection-sort-field">
                      {adminLabel(item.labelKey)}
                    </b>
                  </>
                )}
                {(['asc', 'desc'] as const).map((dir) => (
                  <Button
                    key={dir}
                    role="menuitemradio"
                    aria-label={sortLabel({ field: item.field, dir })}
                    aria-checked={
                      sort?.field === item.field && sort.dir === dir
                    }
                    onClick={() => {
                      setSort({ field: item.field, dir });
                      setSortPicker(undefined);
                    }}
                  >
                    {vi[dir === 'asc' ? 'admin.sort_asc' : 'admin.sort_desc']}
                  </Button>
                ))}
              </Fragment>
            ))}
        </Menu>
      )}
      {picker && (
        <Dialog
          title={adminLabel(picker.labelKey)}
          onClose={() => {
            setPicker(undefined);
          }}
        >
          <Input
            aria-label={vi['admin.search']}
            value={choiceSearch}
            onChange={(event) => {
              setChoiceSearch(event.target.value);
            }}
          />
          {picker.kind === 'member' && (
            <Button
              onClick={() => {
                setFilter({ ...filter, [picker.field]: { me: true } });
                setFilterLabels({
                  ...filterLabels,
                  [picker.field]: vi['admin.mine'],
                });
                setPicker(undefined);
              }}
            >
              {vi['admin.mine']}
            </Button>
          )}
          {choiceBusy && <p role="status">{vi['common.loading']}</p>}
          {choiceError && <p role="alert">{vi['admin.load_error']}</p>}
          {choices
            .filter((choice) =>
              choice.label
                .toLocaleLowerCase()
                .includes(choiceSearch.toLocaleLowerCase()),
            )
            .map((choice) => (
              <Button
                key={choice.id}
                onClick={() => {
                  setFilter({ ...filter, [picker.field]: { eq: choice.id } });
                  setFilterLabels({
                    ...filterLabels,
                    [picker.field]: choice.label,
                  });
                  setPicker(undefined);
                }}
              >
                {choice.label}
              </Button>
            ))}
        </Dialog>
      )}
      {manage && (
        <CustomFieldTools
          workspaceId={workspaceId}
          entity={view.entity}
          schema={schema}
          fields={customFields}
          ui={fieldUi}
          onUi={setFieldUi}
          onCreated={() => {
            focusNew.current = true;
          }}
          onArchived={(key) => {
            // AC6: a filter or sort on the archived field goes; the list reloads.
            const path = customFieldPath(key);
            const had =
              path in criteria.current.filter ||
              criteria.current.sort?.field === path;
            if (!had) return;
            setFilter(
              Object.fromEntries(
                Object.entries(criteria.current.filter).filter(
                  ([field]) => field !== path,
                ),
              ),
            );
            if (criteria.current.sort?.field === path) setSort(undefined);
          }}
        />
      )}
      <div className="collection-results" aria-busy={busy}>
        {busy && memory.loaded && (
          <div
            className="collection-progress"
            role="status"
            aria-label={vi['common.loading']}
          />
        )}
        {!memory.loaded && (
          <div
            className="collection-placeholder"
            role="status"
            aria-label={vi['common.loading']}
          >
            {skeleton &&
              [0, 1, 2].map((index) => (
                <div className="collection-skeleton" key={index} />
              ))}
          </div>
        )}
        {error && (
          <div role="alert">
            <p>{vi['admin.load_error']}</p>
            <Button onClick={() => void load(search)}>
              {vi['common.retry']}
            </Button>
          </div>
        )}
        {memory.loaded && (
          <p aria-live="polite">
            {vi['admin.count'].replace('{count}', countText)}
          </p>
        )}
        {memory.loaded && !memory.rows.length && !busy && !error && (
          <div className="collection-placeholder">
            {memory.search ||
            memory.namedFilter ||
            Object.keys(memory.filter ?? {}).length ? (
              <>
                <p>
                  {vi['admin.no_results'].replace(
                    '{conditions}',
                    [
                      memory.search,
                      memory.namedFilter
                        ? adminLabel(
                            view.namedFilters?.[memory.namedFilter]?.labelKey,
                          )
                        : '',
                      ...Object.values(memory.filterLabels ?? {}),
                    ]
                      .filter(Boolean)
                      .join(', '),
                  )}
                </p>
                <Button
                  onClick={() => {
                    clear();
                  }}
                >
                  {vi['admin.clear']}
                </Button>
              </>
            ) : (
              <>
                <h2>{vi['admin.empty']}</h2>
                {!!createActions?.length && <p>{vi['admin.empty_body']}</p>}
              </>
            )}
          </div>
        )}
        {!!memory.rows.length && (
          <>
            <div className="collection-grid" style={gridStyle}>
              <div
                className="collection-table-head"
                onKeyDown={(event) => {
                  // T14: End on the header row goes to the "+" cell.
                  if (event.key === 'End' && addButton.current) {
                    event.preventDefault();
                    addButton.current.focus();
                  }
                }}
              >
                {columns.map((column) => (
                  <span
                    key={column.field}
                    className={
                      isNumberKind(column.kind)
                        ? 'collection-number'
                        : undefined
                    }
                  >
                    <FieldKindIcon kind={column.kind} />
                    {column.field.startsWith('custom.') ? (
                      <CustomHead
                        column={column}
                        field={customFields.find(
                          (item) => customFieldPath(item.key) === column.field,
                        )}
                        manage={manage}
                        onMenu={(field, fieldId) => {
                          setFieldUi({ step: 'menu', field, fieldId });
                        }}
                      />
                    ) : sorts.some((item) => item.field === column.field) ? (
                      // T14: only `sorts` columns open the sort menu.
                      <button
                        type="button"
                        className="collection-head-button"
                        aria-haspopup="menu"
                        onClick={() => {
                          setSortPicker(column.field);
                        }}
                      >
                        {columnName(column)}
                      </button>
                    ) : (
                      <span aria-hidden="true">{columnName(column)}</span>
                    )}
                    <span
                      className="column-resize"
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={fill(vi['admin.resize_column'], {
                        field: columnName(column),
                      })}
                      aria-valuenow={widthOf(column)}
                      aria-valuemin={minColumnWidth}
                      aria-valuemax={maxColumnWidth}
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (
                          event.key === 'ArrowLeft' ||
                          event.key === 'ArrowRight'
                        ) {
                          event.preventDefault();
                          setWidth(
                            column,
                            widthOf(column) +
                              (event.key === 'ArrowLeft' ? -16 : 16),
                          );
                        }
                      }}
                      onPointerDown={(event) => {
                        event.preventDefault();
                        const handle = event.currentTarget;
                        handle.setPointerCapture(event.pointerId);
                        const startX = event.clientX;
                        const start = widthOf(column);
                        const grid =
                          handle.closest<HTMLElement>('.collection-grid');
                        const template = (width: number) =>
                          columns
                            .map((item) =>
                              item === column
                                ? `${String(clampWidth(width))}px`
                                : `${String(widthOf(item))}px`,
                            )
                            .join(' ');
                        const detach = () => {
                          handle.removeEventListener('pointermove', move);
                          handle.removeEventListener('pointerup', up);
                          handle.removeEventListener('pointercancel', cancel);
                          handle.removeEventListener(
                            'lostpointercapture',
                            cancel,
                          );
                        };
                        const move = (next: PointerEvent) => {
                          grid?.style.setProperty(
                            '--grid-cols',
                            template(start + next.clientX - startX),
                          );
                        };
                        const up = (next: PointerEvent) => {
                          detach();
                          const width = start + next.clientX - startX;
                          grid?.style.setProperty(
                            '--grid-cols',
                            template(width),
                          );
                          setWidth(column, width);
                        };
                        const cancel = () => {
                          detach();
                          grid?.style.setProperty(
                            '--grid-cols',
                            template(start),
                          );
                        };
                        handle.addEventListener('pointermove', move);
                        handle.addEventListener('pointerup', up);
                        handle.addEventListener('pointercancel', cancel);
                        handle.addEventListener('lostpointercapture', cancel);
                      }}
                    />
                  </span>
                ))}
                {manage && (
                  <div className="collection-add-column">
                    <button
                      type="button"
                      ref={addButton}
                      className="btn ghost"
                      aria-haspopup="dialog"
                      aria-label={vi['admin.add_field']}
                      onClick={() => {
                        setFieldUi({ step: 'kind' });
                      }}
                    >
                      +
                    </button>
                  </div>
                )}
              </div>
              <div className="collection-rows">
                {memory.rows.map((row, index) =>
                  (editing || moves) && schema ? (
                    <CellRow
                      key={typeof row.id === 'string' ? row.id : index}
                      workspaceId={workspaceId}
                      schema={schema}
                      canCreate={manage}
                      editing={editing}
                      moves={moves}
                      view={view}
                      columns={columns}
                      title={title}
                      row={row}
                      outside={
                        typeof row.id === 'string' && outside.has(row.id)
                      }
                      onActivate={() => {
                        // C05-S17 T5: the name cell (and Enter on it) opens
                        // the quick view; the cells are only for editing.
                        if (onQuick && typeof row.id === 'string') {
                          onQuick(row.id);
                          return;
                        }
                        openRow(row);
                      }}
                      onOpenPage={() => {
                        openRow(row);
                      }}
                      onSaved={async (runId, column, shown, doneKey) => {
                        const id = typeof row.id === 'string' ? row.id : '';
                        setProblem(undefined);
                        await rereadRow(id, shown);
                        const name = title
                          ? formatAdminValue(title, shown)
                          : '—';
                        setCellToast({
                          runId,
                          id,
                          // ADR-026 §6.8 C: a run-now status edge says its
                          // form's `doneKey`; a plain cell edit keeps the
                          // generic sentence.
                          text:
                            doneMessage(
                              doneKey,
                              title
                                ? formatAdminValue(title, shown)
                                : undefined,
                              vi,
                            ) ??
                            fill(vi['admin.cell_saved'], {
                              field: columnName(column),
                              name,
                            }),
                          name,
                        });
                      }}
                      onProblem={setProblem}
                      onForm={(move, from, to) => {
                        const form = schema.modules
                          .flatMap((module) => module.views)
                          .find(
                            (candidate) =>
                              candidate.kind === 'form' &&
                              candidate.entity === view.entity &&
                              candidate.formMode === 'action' &&
                              candidate.form?.key === move.form,
                          );
                        setProblem(undefined);
                        if (!form || !renderAction) {
                          setProblem({
                            kind: 'banner',
                            text: vi['admin.transition_denied'],
                          });
                          return;
                        }
                        setAction({ form, move, row, from, to });
                      }}
                      onOpen={(entity, id) => {
                        inDetail.current = true;
                        state.current.scroll = window.scrollY;
                        onOpenRecord?.(entity, id);
                      }}
                      onPeek={onPeek}
                    />
                  ) : (
                    <button
                      className="collection-row"
                      key={typeof row.id === 'string' ? row.id : index}
                      data-row-id={
                        typeof row.id === 'string' ? row.id : undefined
                      }
                      onClick={(event) => {
                        const relation = (
                          event.target as HTMLElement
                        ).closest<HTMLElement>('[data-relation-first]');
                        const relationId = relation?.dataset.relationFirst;
                        const relationEntity = relation?.dataset.relationTarget;
                        if (
                          wide &&
                          onPeek &&
                          relationId !== undefined &&
                          relationEntity !== undefined
                        ) {
                          onPeek(relationEntity, relationId);
                          return;
                        }
                        if (
                          onQuick &&
                          typeof row.id === 'string' &&
                          wide &&
                          // Name cell, or Enter on the focused row (detail 0).
                          (event.detail === 0 ||
                            (event.target as HTMLElement).closest(
                              '.collection-title',
                            ))
                        ) {
                          onQuick(row.id);
                          return;
                        }
                        openRow(row);
                      }}
                    >
                      {columns.map((column) => (
                        <span
                          key={column.field}
                          className={
                            column === title
                              ? 'collection-title'
                              : column.kind === 'enum'
                                ? 'collection-choice'
                                : isNumberKind(column.kind)
                                  ? 'collection-number'
                                  : undefined
                          }
                          {...relationPeekAttrs(column, row, schema, wide)}
                        >
                          <AdminValue column={column} row={row} />
                        </span>
                      ))}
                      {z
                        .array(z.string())
                        .safeParse(row.matches)
                        .data?.map((key) => (
                          <span
                            className="collection-choice collection-mark"
                            key={key}
                          >
                            ! {adminLabel(view.namedFilters?.[key]?.labelKey)}
                          </span>
                        ))}
                    </button>
                  ),
                )}
              </div>
            </div>
          </>
        )}
        {memory.cursor && (
          <Button disabled={busy} onClick={() => void load(search, true)}>
            {vi['admin.more']}
          </Button>
        )}
      </div>
      {action &&
        renderAction?.({
          form: action.form,
          fixed: edgeInput(
            action.move,
            typeof action.row.id === 'string' ? action.row.id : '',
            action.from,
            action.to,
          ),
          row: action.row,
          title: title ? formatAdminValue(title, action.row) : '',
          onCancel: () => {
            // Closing the form sends nothing; the row keeps its state and
            // focus goes back to its status cell once the dialog is gone.
            const id = action.row.id;
            setAction(undefined);
            if (typeof id === 'string')
              window.setTimeout(() => {
                document
                  .querySelector<HTMLElement>(
                    `[data-cell-id="${id}"][data-cell="${moves?.field ?? ''}"]`,
                  )
                  ?.focus();
              }, 0);
          },
          onSaved: (runId) => {
            const { row, to } = action;
            const id = typeof row.id === 'string' ? row.id : '';
            setAction(undefined);
            const shown = { ...row, [moves?.field ?? '']: to };
            void rereadRow(id, shown).then(() => {
              const status = view.columns?.find(
                (column) => column.field === moves?.field,
              );
              const name = title ? formatAdminValue(title, shown) : '—';
              setCellToast({
                runId,
                id,
                // ADR-026 §6.8 C: the edge's form may have its own sentence.
                text:
                  doneMessage(
                    action.form.form?.doneKey,
                    title ? formatAdminValue(title, shown) : undefined,
                    vi,
                  ) ??
                  fill(vi['admin.cell_saved'], {
                    field: adminLabel(status?.labelKey),
                    name,
                  }),
                name,
              });
            });
          },
        })}
      {cellToast && schema && (
        <SavedToast
          key={cellToast.runId}
          workspaceId={workspaceId}
          runId={cellToast.runId}
          schema={schema}
          text={cellToast.text}
          staleText={fill(vi['admin.undo_stale'], { name: cellToast.name })}
          invalidate={false}
          onClose={() => {
            setCellToast(undefined);
          }}
          onUndone={() => {
            const row = state.current.rows.find(
              (item) => item.id === cellToast.id,
            );
            if (row) void rereadRow(cellToast.id, row);
          }}
        />
      )}
    </section>
  );
}

/**
 * Title of a custom field column. With an `id` and the right to manage, it
 * opens the Sửa trường / Lưu trữ trường menu (T14); without, it is plain text.
 */
function CustomHead({
  column,
  field,
  manage,
  onMenu,
}: {
  column: Column;
  field: CustomFieldMeta | undefined;
  manage: boolean;
  onMenu: (field: CustomFieldMeta, fieldId: string) => void;
}) {
  const name = columnName(column);
  if (manage && field)
    return (
      <button
        type="button"
        className="collection-head-button"
        aria-haspopup="menu"
        data-field-head={column.field}
        onClick={() => {
          onMenu(field, field.id);
        }}
      >
        {name}
      </button>
    );
  return (
    <span tabIndex={-1} data-field-head={column.field}>
      {name}
    </span>
  );
}

/** One grid row whose cells edit in place (C05-S18, T5–T8; C05-S19). */
function CellRow({
  workspaceId,
  schema,
  canCreate,
  editing,
  moves,
  view,
  columns,
  title,
  row,
  outside,
  onActivate,
  onOpenPage,
  onSaved,
  onProblem,
  onForm,
  onOpen,
  onPeek,
}: {
  workspaceId: string;
  schema: WorkspaceSchema;
  /** C16-S06 T04: holds `platform.manage_custom_fields` (the owner). */
  canCreate?: boolean | undefined;
  editing: ReturnType<typeof cellEditing>;
  /** C05-S19: the status cell's moves (ADR-024 §2). */
  moves: ReturnType<typeof rowMoves>;
  view: View;
  columns: Column[];
  title: Column | undefined;
  row: Row;
  outside: boolean;
  /** Name cell click or Enter: quick view from 768px (C05-S17 T5). */
  onActivate: () => void;
  /** A click on the row outside its cells opens the full page (C05-S17). */
  onOpenPage: () => void;
  onSaved: (
    runId: string,
    column: Column,
    shown: Row,
    doneKey?: string,
  ) => Promise<void>;
  onProblem: (problem: CellProblem) => void;
  onForm: (move: RowMove, from: string, to: string) => void;
  onOpen: (entity: string, id: string) => void;
  onPeek?: ((entity: string, id: string) => void) | undefined;
}) {
  const mark = outside ? (
    <small className="collection-outside">{vi['admin.row_outside']}</small>
  ) : null;
  return (
    <div
      className="collection-row collection-row-cells"
      onClick={(event) => {
        // Cells stop their own clicks; only the row edge and read-only
        // cells reach here, as on the row button below 768px. Editors are
        // portals: their clicks bubble through React but not the DOM row.
        const target = event.target as HTMLElement;
        if (!event.currentTarget.contains(target)) return;
        if (target.closest('a, button, [role="button"]')) return;
        const relation = target.closest<HTMLElement>('[data-relation-first]');
        const relationId = relation?.dataset.relationFirst;
        const relationEntity = relation?.dataset.relationTarget;
        if (
          onPeek &&
          relationId !== undefined &&
          relationEntity !== undefined
        ) {
          onPeek(relationEntity, relationId);
          return;
        }
        onOpenPage();
      }}
    >
      {columns.map((column) => {
        // ADR-026 §6.8 D: a row outside `availableWhen` stays read-only.
        const field = rowFields(editing, row)?.get(column.field);
        const isTitle = column === title;
        const cls = isTitle
          ? 'collection-title'
          : column.kind === 'enum'
            ? 'collection-choice'
            : isNumberKind(column.kind)
              ? 'collection-number'
              : '';
        // ADR-024 §2: the machine's column changes only through its edges.
        if (moves && column.field === moves.field && !isTitle)
          return (
            <StatusCell
              key={column.field}
              workspaceId={workspaceId}
              moves={moves}
              row={row}
              label={adminLabel(column.labelKey)}
              text={formatAdminValue(column, row)}
              enumLabels={column.enumLabels ?? {}}
              className={cls}
              render={(shown) => <AdminValue column={column} row={shown} />}
              onSaved={(runId, shown, doneKey) =>
                onSaved(runId, column, shown, doneKey)
              }
              onProblem={onProblem}
              onForm={onForm}
            />
          );
        if (field && editing)
          return (
            <EditableCell
              key={column.field}
              workspaceId={workspaceId}
              schema={schema}
              editing={editing}
              field={field}
              row={row}
              label={columnName(column)}
              text={formatAdminValue(column, row)}
              className={cls}
              canCreate={canCreate}
              render={(shown) => <AdminValue column={column} row={shown} />}
              onActivate={isTitle ? onActivate : undefined}
              rowAnchor={isTitle}
              onSaved={(runId, shown) => onSaved(runId, column, shown)}
              onProblem={onProblem}
              onOpen={onOpen}
            >
              {isTitle && mark}
            </EditableCell>
          );
        return isTitle ? (
          <span key={column.field} className={cls}>
            <button
              type="button"
              className="collection-open"
              data-row-id={typeof row.id === 'string' ? row.id : undefined}
              onClick={(event) => {
                event.stopPropagation();
                onActivate();
              }}
            >
              <AdminValue column={column} row={row} />
            </button>
            {mark}
          </span>
        ) : (
          <span
            key={column.field}
            className={cls || undefined}
            {...relationPeekAttrs(column, row, schema, true)}
          >
            <AdminValue column={column} row={row} />
          </span>
        );
      })}
      {z
        .array(z.string())
        .safeParse(row.matches)
        .data?.map((key) => (
          <span className="collection-choice collection-mark" key={key}>
            ! {adminLabel(view.namedFilters?.[key]?.labelKey)}
          </span>
        ))}
    </div>
  );
}
