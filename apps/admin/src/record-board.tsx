// C05-S11: board grouped by an enum column (ADR-009 §4, ADR-019 §2; KP9,
// KR4, KTT7). One request loads the counts and the first 20 cards of every
// column; moves run the module's declared transition command with source
// admin and undo through C03.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { z } from 'zod';
import {
  Button,
  Dialog,
  Input,
  NavIcon,
} from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import {
  adminLabel,
  AdminValue,
  formatAdminValue,
  type CreateAction,
  type ListMemory,
} from './collection-list.js';
import {
  dialogHeading,
  doneMessage,
  edgeInput,
  type RunNowEdge,
} from './form-actions.js';
import { RecordForm, rejectionCopy, SavedToast } from './record-form.js';
import type { ModuleIconName } from '../../../packages/sdk/src/module.js';
import { request } from './request.js';
import { acceptsFields, PageMore } from './fields-page.js';
import { vi } from './i18n/vi.js';

type Schema = WorkspaceSchema;
type View = Schema['modules'][number]['views'][number];
type Transition = RunNowEdge;
type Row = Record<string, unknown>;
type Filter = NonNullable<ListMemory['filter']>;
interface Column {
  rows: Row[];
  cursor: string | null;
  count: number;
  capped: boolean;
  busy?: boolean;
}
type Columns = Record<string, Column>;
type Problem = { text: string; retry?: { id: string; to: string } };

const pageSize = 20;
const page = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
  nextCursor: z.string().nullable(),
  total: z.object({ value: z.number(), capped: z.boolean() }).optional(),
  counts: z
    .array(
      z.object({
        value: z.string().nullable(),
        count: z.number(),
        capped: z.boolean(),
      }),
    )
    .optional(),
});
const output = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true), data: page }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
const commandResult = z.union([
  z.object({ status: z.literal('applied'), runId: z.string() }),
  z.object({ status: z.literal('rejected'), code: z.string() }),
  z.object({ status: z.literal('failed') }),
]);
const countText = (column: Column | undefined) =>
  column?.capped ? '10.000+' : String(column?.count ?? 0);

export function RecordBoard({
  workspaceId,
  view,
  schema,
  memories,
  icon,
  onOpen,
  createActions,
  onList,
  onFields,
}: {
  workspaceId: string;
  view: View;
  schema: Schema;
  icon?: ModuleIconName | undefined;
  memories: Map<string, ListMemory>;
  onOpen?: ((id: string) => void) | undefined;
  createActions?: readonly CreateAction[] | undefined;
  onList?: (() => void) | undefined;
  /** C16-S09: opens the data fields page of this entity (the "…" menu). */
  onFields?: (() => void) | undefined;
}) {
  const board = view.board;
  const field = board?.field ?? '';
  const key = `${workspaceId}/${view.entity}`;
  // Search and filters are shared with the list of the same entity (AC6).
  const remembered = memories.get(key);
  const [search, setSearch] = useState(remembered?.search ?? '');
  const [filter, setFilter] = useState<Filter>(remembered?.filter ?? {});
  const [filterLabels, setFilterLabels] = useState(
    remembered?.filterLabels ?? {},
  );
  const [namedFilter, setNamedFilter] = useState(remembered?.namedFilter ?? '');
  const [columns, setColumns] = useState<Columns>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [skeleton, setSkeleton] = useState(false);
  const [menu, setMenu] = useState<Row>();
  const [dragging, setDragging] = useState<Row>();
  const [over, setOver] = useState<string>();
  const [denied, setDenied] = useState<string>();
  // ADR-026 §6.8 C: an edge with `form` says that form's `doneKey`.
  const [moved, setMoved] = useState<{ runId: string; text?: string }>();
  // ADR-026 §6.3: an edge with `form` opens that action form before moving.
  const [formMove, setFormMove] = useState<{
    row: Row;
    from: string;
    to: string;
    form: View;
    fixed: Record<string, string>;
  }>();
  const [problem, setProblem] = useState<Problem>();
  const columnsRef = useRef<Columns | undefined>(undefined);
  columnsRef.current = columns;
  const criteria = useRef({ search, filter, namedFilter });
  criteria.current = { search, filter, namedFilter };
  const controller = useRef<AbortController | null>(null);
  const moving = useRef(false);
  // C05 8a: one move in flight. `pending` is the card being saved; the lock
  // look (`lockShown`) appears after 300ms and stays at least 500ms.
  const [pending, setPending] = useState<string>();
  const [lockShown, setLockShown] = useState(false);
  const shownAt = useRef(0);
  const showTimer = useRef<number | undefined>(undefined);
  const releaseTimer = useRef<number | undefined>(undefined);
  const attempt = useRef<{ payload: string; key: string }>(undefined);
  const lastOver = useRef<string | undefined>(undefined);
  const root = useRef<HTMLElement>(null);
  /** Card whose state button gets focus back after its node is remounted. */
  const refocus = useRef<string | undefined>(undefined);
  const cardColumns = (view.columns ?? []).filter(
    (column) => column.field !== field,
  );
  const title =
    cardColumns.find((column) => column.field === view.titleField) ??
    cardColumns[0];
  const details = cardColumns.filter((column) => column !== title).slice(0, 3);
  /** `titleField` value of a card, for a dialog's `{code}`/`{name}` (K01-P5). */
  const cardTitle = (row: Row) => {
    const column = view.titleField
      ? ((view.columns ?? []).find(
          (candidate) => candidate.field === view.titleField,
        ) ?? { field: view.titleField, kind: 'text' })
      : title;
    return column ? formatAdminValue(column, row) : undefined;
  };
  const transitionsFrom = (from: string) =>
    (board?.transitions ?? []).filter((item) => item.from === from);
  const stateOf = (row: Row) =>
    typeof row[field] === 'string' ? row[field] : '';

  const baseInput = (value: string) => {
    const { search, filter, namedFilter } = criteria.current;
    return {
      ...(search.length >= 2 ? { q: search } : {}),
      ...(namedFilter ? { namedFilter } : {}),
      // Same conditions on every column; the column narrows its own value.
      filter: { ...filter, [field]: { ...filter[field], in: [value] } },
      include: {
        refs: true,
        ...(Object.keys(view.namedFilters ?? {}).length
          ? { matches: true }
          : {}),
      },
    };
  };

  /** Id of the board card holding focus, if any. */
  const focusedCard = () => {
    const active = document.activeElement;
    return active && root.current?.contains(active)
      ? (active.closest('.board-card')?.getAttribute('data-id') ?? undefined)
      : undefined;
  };

  async function load() {
    if (!board || !view.query) return;
    // A move in flight owns the snapshot; every move ends with a reload.
    if (moving.current) return;
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setError(false);
    const { search, filter, namedFilter } = criteria.current;
    try {
      // ADR-009 §4: one count query and one page per column, one request.
      const body = output.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          signal: active.signal,
          body: JSON.stringify({
            queries: [
              {
                name: view.query,
                input: {
                  limit: 1,
                  select: ['id'],
                  ...(search.length >= 2 ? { q: search } : {}),
                  ...(namedFilter ? { namedFilter } : {}),
                  filter,
                  include: { countsBy: field },
                },
              },
              ...board.columns.map((column) => ({
                name: view.query,
                input: { ...baseInput(column.value), limit: pageSize },
              })),
            ],
          }),
        }),
      );
      // move() aborts this read, so a stale answer never lands.
      if (active.signal.aborted) return;
      const [counts, ...pages] = body.results;
      if (!counts?.ok) throw new Error('query.failed');
      const next: Columns = {};
      board.columns.forEach((column, index) => {
        const result = pages[index];
        if (!result?.ok) throw new Error('query.failed');
        const count = counts.data.counts?.find(
          (entry) => entry.value === column.value,
        );
        next[column.value] = {
          rows: result.data.items,
          cursor: result.data.nextCursor,
          count: count?.count ?? 0,
          capped: count?.capped ?? false,
        };
      });
      refocus.current = focusedCard() ?? refocus.current;
      setColumns(next);
    } catch {
      if (!active.signal.aborted) setError(true);
    } finally {
      if (!active.signal.aborted) setBusy(false);
    }
  }

  async function more(value: string) {
    const column = columnsRef.current?.[value];
    if (!column?.cursor || column.busy || !view.query) return;
    setColumns((current) =>
      current ? { ...current, [value]: { ...column, busy: true } } : current,
    );
    try {
      const body = output.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          body: JSON.stringify({
            queries: [
              {
                name: view.query,
                input: {
                  ...baseInput(value),
                  limit: pageSize,
                  cursor: column.cursor,
                },
              },
            ],
          }),
        }),
      );
      const result = body.results[0];
      if (!result?.ok) throw new Error('query.failed');
      setColumns((current) => {
        const latest = current?.[value];
        if (!current || !latest) return current;
        const seen = new Set(latest.rows.map((row) => row.id));
        return {
          ...current,
          [value]: {
            ...latest,
            busy: false,
            rows: [
              ...latest.rows,
              ...result.data.items.filter((row) => !seen.has(row.id)),
            ],
            cursor: result.data.nextCursor,
          },
        };
      });
    } catch {
      setColumns((current) =>
        current?.[value]
          ? { ...current, [value]: { ...current[value], busy: false } }
          : current,
      );
      setError(true);
    }
  }

  useEffect(() => {
    const previous = memories.get(key);
    memories.set(key, {
      ...(previous ?? { rows: [], cursor: null, scroll: 0, loaded: false }),
      search,
      filter,
      filterLabels,
      namedFilter,
      // The list reloads with these conditions when it opens again.
      stale: true,
    });
    const timer = window.setTimeout(
      () => void load(),
      columnsRef.current ? 300 : 0,
    );
    return () => {
      window.clearTimeout(timer);
    };
    // The board is mounted with a stable workspace/entity key.
  }, [search, filter, namedFilter]);

  useEffect(() => {
    const refresh = (event: Event) => {
      if (
        event instanceof CustomEvent &&
        z.object({ workspaceId: z.string() }).safeParse(event.detail).data
          ?.workspaceId !== workspaceId
      )
        return;
      if (document.visibilityState === 'visible' && !moving.current)
        void load();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('workspace-metadata-invalidated', refresh);
    return () => {
      window.clearTimeout(showTimer.current);
      window.clearTimeout(releaseTimer.current);
      controller.current?.abort();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('workspace-metadata-invalidated', refresh);
    };
  }, []);

  // A card that changes column is a new node: keep focus on its state button
  // when the old node took the focus with it (design: menu returns focus).
  useEffect(() => {
    const id = refocus.current;
    refocus.current = undefined;
    if (!id) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const card = [
      ...(root.current?.querySelectorAll<HTMLElement>('.board-card') ?? []),
    ].find((node) => node.getAttribute('data-id') === id);
    card?.querySelector<HTMLButtonElement>('.board-move')?.focus();
  }, [columns, menu]);

  useEffect(() => {
    if (!busy || columns) {
      setSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSkeleton(true);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [busy, columns]);

  const revealLock = () => {
    window.clearTimeout(showTimer.current);
    if (shownAt.current) return;
    shownAt.current = Date.now();
    setLockShown(true);
  };

  /** Ends the lock once the look has been visible long enough. */
  const release = (after: () => void) => {
    window.clearTimeout(showTimer.current);
    const wait = shownAt.current
      ? Math.max(0, 500 - (Date.now() - shownAt.current))
      : 0;
    const done = () => {
      shownAt.current = 0;
      moving.current = false;
      setPending(undefined);
      setLockShown(false);
      after();
    };
    if (wait) releaseTimer.current = window.setTimeout(done, wait);
    else done();
  };

  /** Moves a card between two columns of a snapshot (counts follow). */
  const relocate = (
    current: Columns,
    row: Row,
    from: string,
    to: string,
  ): Columns => {
    const source = current[from];
    const target = current[to];
    if (!source || !target) return current;
    return {
      ...current,
      [from]: {
        ...source,
        rows: source.rows.filter((item) => item.id !== row.id),
        count: Math.max(0, source.count - 1),
      },
      [to]: {
        ...target,
        rows: [{ ...row, [field]: to }, ...target.rows],
        count: target.count + 1,
      },
    };
  };

  async function move(row: Row, to: string, keepFocus = false) {
    const id = typeof row.id === 'string' ? row.id : '';
    const from = stateOf(row);
    const transition: Transition | undefined = transitionsFrom(from).find(
      (item) => item.to === to,
    );
    if (!transition) {
      setProblem({ text: vi['admin.transition_denied'] });
      return;
    }
    if (transition.form !== undefined) {
      // The card stays in its column until the form is saved; closing the
      // form sends nothing (K01-P4 ca 4).
      const form = schema.modules
        .flatMap((module) => module.views)
        .find(
          (candidate) =>
            candidate.kind === 'form' &&
            candidate.entity === view.entity &&
            candidate.formMode === 'action' &&
            candidate.form?.key === transition.form,
        );
      if (!form || !id || moving.current) {
        if (!form) setProblem({ text: vi['admin.transition_denied'] });
        return;
      }
      setProblem(undefined);
      setMoved(undefined);
      setFormMove({
        row,
        from,
        to,
        form,
        fixed: edgeInput(transition, id, from, to),
      });
      return;
    }
    const before = columnsRef.current;
    if (moving.current || !before || !id) return;
    moving.current = true;
    shownAt.current = 0;
    setPending(id);
    setLockShown(false);
    showTimer.current = window.setTimeout(revealLock, 300);
    // An older read must not overwrite the optimistic snapshot.
    controller.current?.abort();
    setBusy(false);
    setMoved(undefined);
    setProblem(undefined);
    // KTT7: the card moves at once; a failure puts it back.
    if (keepFocus || focusedCard() === id) refocus.current = id;
    setColumns(relocate(before, row, from, to));
    const input = {
      [transition.idInput]: id,
      [transition.toInput]: to,
      [transition.expectedFromInput]: from,
    };
    const payload = JSON.stringify({ name: transition.command, input });
    // Keep the key only while the outcome of the same move is unknown (C03).
    if (attempt.current?.payload !== payload)
      attempt.current = { payload, key: crypto.randomUUID() };
    const idempotencyKey = attempt.current.key;
    let text: string = vi['admin.change_error'];
    try {
      const response = await fetch(`/api/w/${workspaceId}/commands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commands: [{ name: transition.command, input }],
          idempotencyKey,
        }),
      });
      const result = commandResult.safeParse(
        await response.json().catch(() => null),
      );
      if (result.success && result.data.status === 'applied') {
        attempt.current = undefined;
        // ADR-026 §6.8 C: a run-now edge says its form's `doneKey`.
        const text = doneMessage(transition.doneKey, cardTitle(row), vi);
        setMoved(
          text
            ? { runId: result.data.runId, text }
            : { runId: result.data.runId },
        );
        release(() => {
          window.dispatchEvent(
            new CustomEvent('workspace-metadata-invalidated', {
              detail: { workspaceId },
            }),
          );
        });
        return;
      }
      if (result.success && result.data.status === 'rejected') {
        // The server decided; a retry is a new attempt on fresh data.
        attempt.current = undefined;
        const code = result.data.code;
        text =
          code === 'workspace.forbidden'
            ? vi['workspace.forbidden.title']
            : code === 'command.invalid_input'
              ? vi['admin.change_error']
              : (rejectionCopy(code) ?? vi['admin.change_error']);
        if (code === 'workspace.forbidden')
          window.dispatchEvent(
            new CustomEvent('workspace-metadata-invalidated', {
              detail: { workspaceId },
            }),
          );
      }
    } catch {
      /* Network failure: keep the key so a retry cannot apply twice. */
    }
    if (focusedCard() === id || document.activeElement === document.body)
      refocus.current = id;
    setColumns(before);
    setProblem({ text, retry: { id, to } });
    release(() => void load());
  }

  function retry(target: { id: string; to: string }) {
    const row = Object.values(columnsRef.current ?? {})
      .flatMap((column) => column.rows)
      .find((item) => item.id === target.id);
    setProblem(undefined);
    // The retry button goes away with the toast; focus goes to the card.
    if (row) void move(row, target.to, true);
  }

  const clear = () => {
    setSearch('');
    setFilter({});
    setFilterLabels({});
    setNamedFilter('');
  };
  const conditions = [
    search,
    namedFilter ? adminLabel(view.namedFilters?.[namedFilter]?.labelKey) : '',
    ...Object.values(filterLabels),
  ].filter(Boolean);
  const total = Object.values(columns ?? {}).reduce(
    (sum, column) => sum + column.count,
    0,
  );

  if (!board) return null;
  const label = (value: string) =>
    adminLabel(
      board.columns.find((column) => column.value === value)?.labelKey,
    );
  return (
    <section ref={root} className="collection-page board-page">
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
        {onFields && acceptsFields(schema, view.entity) && (
          <PageMore onFields={onFields} />
        )}
      </div>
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
        <Button disabled={busy} onClick={() => void load()}>
          {vi['admin.refresh']}
        </Button>
        {onList && <Button onClick={onList}>{vi['admin.list']}</Button>}
      </div>
      {!!(
        (view.filters?.length ?? 0) +
        Object.keys(view.namedFilters ?? {}).length
      ) && (
        <div className="collection-filters" aria-label={vi['admin.filter']}>
          <Button aria-pressed={!conditions.length} onClick={clear}>
            {vi['admin.all']}
          </Button>
          {Object.entries(view.namedFilters ?? {}).map(([name, value]) => (
            <Button
              key={name}
              aria-pressed={namedFilter === name}
              onClick={() => {
                setNamedFilter(namedFilter === name ? '' : name);
              }}
            >
              {adminLabel(value.labelKey)}
            </Button>
          ))}
          {(view.filters ?? []).map((choice) =>
            choice.kind === 'enum' && choice.field !== field ? (
              Object.entries(choice.enumLabels ?? {}).map(([value, text]) => (
                <Button
                  key={`${choice.field}/${value}`}
                  aria-pressed={filter[choice.field]?.eq === value}
                  onClick={() => {
                    setFilter({ ...filter, [choice.field]: { eq: value } });
                    setFilterLabels({
                      ...filterLabels,
                      [choice.field]: adminLabel(text),
                    });
                  }}
                >
                  {adminLabel(text)}
                </Button>
              ))
            ) : choice.kind === 'member' ? (
              <Button
                key={choice.field}
                aria-pressed={filter[choice.field]?.me === true}
                onClick={() => {
                  setFilter({ ...filter, [choice.field]: { me: true } });
                  setFilterLabels({
                    ...filterLabels,
                    [choice.field]: vi['admin.mine'],
                  });
                }}
              >
                {vi['admin.mine']}
              </Button>
            ) : choice.field in filter ? (
              // A condition chosen on the list stays visible and applies here.
              <Button key={choice.field} aria-pressed="true">
                {filterLabels[choice.field] ?? adminLabel(choice.labelKey)}
              </Button>
            ) : null,
          )}
          <Button onClick={clear}>{vi['admin.clear']}</Button>
        </div>
      )}
      <div className="collection-results" aria-busy={busy}>
        {busy && columns && (
          <div
            className="collection-progress"
            role="status"
            aria-label={vi['common.loading']}
          />
        )}
        {!columns && !error && (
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
            <Button onClick={() => void load()}>{vi['common.retry']}</Button>
          </div>
        )}
        {columns && (
          <>
            <p className="board-live" aria-live="polite">
              {pending ? vi['admin.saving'] : ''}
            </p>
            <p aria-live="polite">
              {vi['admin.count'].replace('{count}', String(total))}
            </p>
            {!total && !!conditions.length && (
              <p>
                {vi['admin.no_results'].replace(
                  '{conditions}',
                  conditions.join(', '),
                )}
              </p>
            )}
            <div className="board-scroll" aria-label={vi['admin.board']}>
              <div className="board">
                {board.columns.map((column) => {
                  const state = columns[column.value];
                  const accepts =
                    !!dragging &&
                    transitionsFrom(stateOf(dragging)).some(
                      (item) => item.to === column.value,
                    );
                  const own = !!dragging && stateOf(dragging) === column.value;
                  return (
                    <section
                      key={column.value}
                      className={`board-column${over === column.value && accepts ? ' board-target' : ''}`}
                      data-state={column.value}
                      aria-labelledby={`board-${column.value}`}
                      onDragOver={(event) => {
                        lastOver.current = column.value;
                        // Only allowed targets accept a drop (AC3).
                        if (accepts) {
                          event.preventDefault();
                          setOver(column.value);
                          setDenied(undefined);
                        } else if (!own) setDenied(column.value);
                      }}
                      onDragLeave={() => {
                        setOver(undefined);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const row = dragging;
                        setDragging(undefined);
                        setOver(undefined);
                        setDenied(undefined);
                        lastOver.current = undefined;
                        if (row && accepts) void move(row, column.value);
                      }}
                    >
                      <h2 id={`board-${column.value}`} className="board-head">
                        <span className="board-dot" aria-hidden="true" />
                        <span>{label(column.value)}</span>{' '}
                        <span className="count" aria-hidden="true">
                          {countText(state)}
                        </span>
                      </h2>
                      {denied === column.value && (
                        <p className="board-denied" role="status">
                          {vi['admin.transition_denied']}
                        </p>
                      )}
                      {state?.rows.length ? (
                        state.rows.map((row, index) => {
                          const id =
                            typeof row.id === 'string' ? row.id : String(index);
                          const targets = transitionsFrom(stateOf(row));
                          const name = title
                            ? formatAdminValue(title, row)
                            : vi['admin.detail'];
                          return (
                            <article
                              key={id}
                              className={`board-card${dragging?.id === row.id ? ' board-dragging' : ''}`}
                              data-id={id}
                              draggable={targets.length > 0 && !pending}
                              aria-busy={pending === id || undefined}
                              onDragStart={(event) => {
                                event.dataTransfer.setData('text/plain', id);
                                event.dataTransfer.effectAllowed = 'move';
                                lastOver.current = undefined;
                                setDragging(row);
                                setProblem(undefined);
                              }}
                              onDragEnd={() => {
                                // Released over a column that refused it.
                                if (
                                  lastOver.current &&
                                  lastOver.current !== stateOf(row) &&
                                  !targets.some(
                                    (item) => item.to === lastOver.current,
                                  )
                                )
                                  setProblem({
                                    text: vi['admin.transition_denied'],
                                  });
                                lastOver.current = undefined;
                                setDragging(undefined);
                                setOver(undefined);
                                setDenied(undefined);
                              }}
                            >
                              {onOpen ? (
                                <button
                                  type="button"
                                  className="board-title"
                                  onClick={() => {
                                    onOpen(id);
                                  }}
                                >
                                  {name}
                                </button>
                              ) : (
                                <span className="board-title">{name}</span>
                              )}
                              {details.map((detail) => {
                                const text = formatAdminValue(detail, row);
                                return (detail.kind === 'ref' ||
                                  detail.kind === 'member') &&
                                  text !== '—' &&
                                  text !== vi['admin.no_access'] ? (
                                  <span
                                    key={detail.field}
                                    className="record-chip board-chip"
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`record-mark ${detail.kind}`}
                                    >
                                      {text[0]?.toLocaleUpperCase('vi')}
                                    </span>
                                    <span>{text}</span>
                                  </span>
                                ) : (
                                  <span
                                    key={detail.field}
                                    className="board-detail"
                                  >
                                    <AdminValue column={detail} row={row} />
                                  </span>
                                );
                              })}
                              {z
                                .array(z.string())
                                .safeParse(row.matches)
                                .data?.map((match) => (
                                  <span
                                    className="collection-choice"
                                    key={match}
                                  >
                                    !{' '}
                                    {adminLabel(
                                      view.namedFilters?.[match]?.labelKey,
                                    )}
                                  </span>
                                ))}
                              {targets.length > 0 && (
                                <Button
                                  className="board-move"
                                  id={
                                    lockShown && pending === id
                                      ? 'board-saving'
                                      : undefined
                                  }
                                  aria-label={`${lockShown && pending === id ? vi['admin.saving'] : vi['admin.change_state']}: ${name}`}
                                  aria-disabled={
                                    pending && lockShown ? 'true' : undefined
                                  }
                                  aria-describedby={
                                    lockShown && pending && pending !== id
                                      ? 'board-saving'
                                      : undefined
                                  }
                                  onClick={() => {
                                    if (moving.current) {
                                      revealLock();
                                      return;
                                    }
                                    setMenu(row);
                                  }}
                                >
                                  {lockShown && pending === id
                                    ? vi['admin.saving']
                                    : vi['admin.change_state']}
                                </Button>
                              )}
                            </article>
                          );
                        })
                      ) : (
                        <p className="board-empty">
                          {vi['admin.column_empty']}
                        </p>
                      )}
                      {state?.cursor && (
                        <Button
                          disabled={state.busy}
                          onClick={() => void more(column.value)}
                        >
                          {vi['admin.more']}
                        </Button>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
      {menu && (
        <StateMenu
          targets={transitionsFrom(stateOf(menu)).map((item) => ({
            value: item.to,
            label: label(item.to),
          }))}
          saving={pending ? lockShown : undefined}
          onBlocked={revealLock}
          onPick={(to) => {
            setMenu(undefined);
            void move(menu, to, true);
          }}
          onClose={() => {
            // The sheet does not hand focus back; return it to its opener.
            if (typeof menu.id === 'string') refocus.current = menu.id;
            setMenu(undefined);
          }}
        />
      )}
      {formMove && (
        <RecordForm
          workspaceId={workspaceId}
          view={formMove.form}
          schema={schema}
          fixed={formMove.fixed}
          // K01-P5: the card is the source record: title, tone, prefill.
          source={{ row: formMove.row, title: cardTitle(formMove.row) ?? '' }}
          dialog={{
            ...dialogHeading(
              formMove.form.form,
              adminLabel,
              cardTitle(formMove.row),
            ),
            submit: adminLabel(formMove.form.form?.labelKey),
          }}
          onCancel={() => {
            const { row, from } = formMove;
            if (typeof row.id === 'string') refocus.current = row.id;
            setFormMove(undefined);
            setProblem({
              text: vi['admin.board_reverted']
                .replace('{name}', title ? formatAdminValue(title, row) : '')
                .replace('{status}', label(from)),
            });
          }}
          onOpen={(entity, id) => {
            if (entity === view.entity) onOpen?.(id);
          }}
          onDenied={() => {
            setFormMove(undefined);
          }}
          onSaved={({ runId }) => {
            const { row, from, to } = formMove;
            if (typeof row.id === 'string') refocus.current = row.id;
            setFormMove(undefined);
            const current = columnsRef.current;
            if (current) setColumns(relocate(current, row, from, to));
            const text = doneMessage(
              formMove.form.form?.doneKey,
              cardTitle(row),
              vi,
            );
            setMoved(text ? { runId, text } : { runId });
            window.dispatchEvent(
              new CustomEvent('workspace-metadata-invalidated', {
                detail: { workspaceId },
              }),
            );
          }}
        />
      )}
      {moved && (
        <SavedToast
          key={moved.runId}
          workspaceId={workspaceId}
          runId={moved.runId}
          schema={schema}
          text={moved.text ?? vi['admin.changed']}
          onClose={() => {
            setMoved(undefined);
          }}
          onUndone={() => void load()}
        />
      )}
      {problem && (
        <div className="toast record-toast" role="alert">
          <p>{problem.text}</p>
          <div>
            {problem.retry && (
              <Button
                onClick={() => {
                  if (problem.retry) retry(problem.retry);
                }}
              >
                {vi['common.retry']}
              </Button>
            )}
            <Button
              tone="ghost"
              onClick={() => {
                setProblem(undefined);
              }}
            >
              {vi['common.close']}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** KO11 without search: the first allowed state is focused; arrows move. */
function StateMenu({
  targets,
  saving,
  onBlocked,
  onPick,
  onClose,
}: {
  targets: { value: string; label: string }[];
  /** Set while a move is in flight; true once the lock look shows. */
  saving?: boolean | undefined;
  onBlocked: () => void;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLButtonElement>('[role=option]')?.focus();
  }, []);
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const options = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>('[role=option]') ??
        []),
    ];
    const index = options.findIndex(
      (option) => option === document.activeElement,
    );
    const next =
      options[
        Math.max(
          0,
          Math.min(
            options.length - 1,
            index + (event.key === 'ArrowDown' ? 1 : -1),
          ),
        )
      ];
    next?.focus();
  };
  return (
    <Dialog title={vi['admin.change_state']} onClose={onClose}>
      <div
        ref={list}
        className="board-options"
        role="listbox"
        aria-label={vi['admin.change_state']}
        onKeyDown={step}
      >
        {saving && <p className="board-saving">{vi['admin.saving']}</p>}
        {targets.map((target) => (
          <button
            key={target.value}
            type="button"
            role="option"
            aria-selected="false"
            aria-disabled={saving === undefined ? undefined : 'true'}
            className="board-option"
            onClick={() => {
              if (saving !== undefined) {
                onBlocked();
                return;
              }
              onPick(target.value);
            }}
          >
            {target.label}
          </button>
        ))}
      </div>
      <Button tone="ghost" onClick={onClose}>
        {vi['common.close']}
      </Button>
    </Dialog>
  );
}
