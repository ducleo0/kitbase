import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Button, Input } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
type Column = NonNullable<View['columns']>[number];
type Row = Record<string, unknown>;
export type ListMemory = {
  search: string;
  rows: Row[];
  cursor: string | null;
  total?: { value: number; capped: boolean };
  scroll: number;
  loaded: boolean;
};
export const adminLabel = (key: string | undefined) =>
  (vi as Readonly<Partial<Record<string, string>>>)[key ?? ''] ??
  vi['admin.list'];
export function formatAdminValue(column: Column, row: Row): string {
  const value = row[column.field];
  if (value === null || value === undefined || value === '') return '—';
  if (column.kind === 'ref' || column.kind === 'member') {
    const refs = z
      .record(
        z.string(),
        z.object({
          title: z.string().nullable(),
          hidden: z.boolean(),
          inactive: z.boolean().optional(),
        }),
      )
      .safeParse(row.refs);
    const ref = refs.success ? refs.data[column.field] : undefined;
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

export function CollectionList({
  workspaceId,
  view,
  memories,
  createView,
}: {
  workspaceId: string;
  view: View;
  memories: Map<string, ListMemory>;
  createView?: View | undefined;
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
  const [search, setSearch] = useState(memory.search);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [skeleton, setSkeleton] = useState(false);
  const [selected, setSelected] = useState<Row>();
  const [creating, setCreating] = useState(false);
  const inDetail = useRef(false);
  const state = useRef(memory);
  const controller = useRef<AbortController | null>(null);
  const columns = (view.columns ?? []).slice(0, 6);
  const title =
    columns.find((column) => column.field === view.titleField) ?? columns[0];
  async function load(term: string, append = false) {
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
                  ...(term ? { search: term } : {}),
                  ...(append && state.current.cursor
                    ? { cursor: state.current.cursor }
                    : {}),
                  include: { total: true, refs: true },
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
        rows: append
          ? [...state.current.rows, ...result.data.items]
          : result.data.items,
        cursor: result.data.nextCursor,
        ...(result.data.total ? { total: result.data.total } : {}),
        scroll: state.current.scroll,
        loaded: true,
      };
      state.current = next;
      memories.set(key, next);
      setMemory(next);
    } catch {
      if (!active.signal.aborted) setError(true);
    } finally {
      if (!active.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    if (
      !state.current.loaded ||
      search !== state.current.search ||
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
  }, [search]);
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
  if (selected || creating)
    return (
      <section className="collection-page">
        <Button
          onClick={() => {
            inDetail.current = false;
            setSelected(undefined);
            setCreating(false);
            window.requestAnimationFrame(() => {
              window.scrollTo(0, state.current.scroll);
            });
          }}
        >
          {vi['admin.back']}
        </Button>
        <h1>
          {creating
            ? vi['admin.create']
            : title && selected
              ? formatAdminValue(title, selected)
              : vi['admin.detail']}
        </h1>
        {selected && (
          <dl>
            {columns.map((column) => (
              <div key={column.field}>
                <dt>{adminLabel(column.labelKey)}</dt>
                <dd>{formatAdminValue(column, selected)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    );
  return (
    <section className="collection-page">
      <h1>{adminLabel(view.labelKey)}</h1>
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
        {createView && (
          <Button
            onClick={() => {
              setCreating(true);
            }}
          >
            {vi['admin.create']}
          </Button>
        )}
      </div>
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
            {vi['admin.count'].replace(
              '{count}',
              memory.total?.capped
                ? '10.000+'
                : String(memory.total?.value ?? memory.rows.length),
            )}
          </p>
        )}
        {memory.loaded && !memory.rows.length && !busy && !error && (
          <div className="collection-placeholder">
            {memory.search ? (
              <>
                <p>
                  {vi['admin.no_results'].replace(
                    '{conditions}',
                    memory.search,
                  )}
                </p>
                <Button
                  onClick={() => {
                    setSearch('');
                  }}
                >
                  {vi['admin.clear']}
                </Button>
              </>
            ) : (
              <>
                <h2>{vi['admin.empty']}</h2>
                {createView && <p>{vi['admin.empty_body']}</p>}
              </>
            )}
          </div>
        )}
        {!!memory.rows.length && (
          <>
            <div className="collection-table-head" aria-hidden="true">
              {columns.map((column) => (
                <span key={column.field}>{adminLabel(column.labelKey)}</span>
              ))}
            </div>
            <div className="collection-rows">
              {memory.rows.map((row, index) => (
                <button
                  className="collection-row"
                  key={typeof row.id === 'string' ? row.id : index}
                  onClick={() => {
                    inDetail.current = true;
                    state.current.scroll = window.scrollY;
                    setSelected(row);
                    window.scrollTo(0, 0);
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
                            : undefined
                      }
                    >
                      {formatAdminValue(column, row)}
                    </span>
                  ))}
                </button>
              ))}
            </div>
          </>
        )}
        {memory.cursor && (
          <Button disabled={busy} onClick={() => void load(search, true)}>
            {vi['admin.more']}
          </Button>
        )}
      </div>
    </section>
  );
}
