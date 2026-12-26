// K01-P6: multi-pick of items for a lines block (ADR-026 §6.8 A,
// components/K01.md §2). Reads the pick query of the module that owns the
// form; a tap adds one, the picker stays open (KO11), the submit button adds
// every picked item at once. Phone: whole-screen sheet; from 768px: dialog.
import { useEffect, useId, useRef, useState } from 'react';
import { z } from 'zod';
import { Button, Dialog, LineIcon } from '../../../packages/ui/src/index.js';
import { adminLabel } from './collection-list.js';
import { tapPicked, type PickedItem, type PickerMeta } from './form-lines.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const pickPage = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      values: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
    }),
  ),
  nextCursor: z.string().nullable(),
});
const pickResult = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true), data: pickPage }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
type PickRow = z.infer<typeof pickPage>['items'][number];
type Load =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; items: PickRow[]; next: string | null; q: string };

/** Pause after the last key before the pick query runs (ADR-026 §6.2). */
export const pickDelay = 300;
/** ADR-009 §5: `q` goes only with at least one word of two characters. */
export const searchTerm = (text: string): string | undefined => {
  const term = text.trim();
  return term.split(/\s+/).some((word) => Array.from(word).length >= 2)
    ? term
    : undefined;
};

/** One secondary column as `kind` shows it; null or missing: left out. */
export function pickColumnText(
  kind: PickerMeta['columns'][number]['kind'],
  value: string | number | null | undefined,
): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined;
    return new Intl.NumberFormat(
      'vi-VN',
      kind === 'money'
        ? { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }
        : { maximumFractionDigits: 0 },
    ).format(value);
  }
  return value;
}

export function LinePicker({
  workspaceId,
  picker,
  max,
  onClose,
  onSubmit,
}: {
  workspaceId: string;
  picker: PickerMeta;
  /** `lines.max`, for the copy when adding would pass it. */
  max: number;
  onClose: () => void;
  /** Adds the picked items; false when the form would pass `max`. */
  onSubmit: (picked: readonly PickedItem[]) => boolean;
}) {
  const [text, setText] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [more, setMore] = useState(false);
  const [picked, setPicked] = useState<PickedItem[]>([]);
  const [said, setSaid] = useState('');
  const [over, setOver] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const paging = useRef<AbortController>(undefined);
  /** Opening and Thử lại read at once; typing waits for the pause. */
  const immediate = useRef(true);
  const base = useId();
  const rowId = (index: number) => `${base}-${String(index)}`;
  const term = searchTerm(text);

  useEffect(() => {
    input.current?.focus();
  }, []);

  async function read(
    q: string | undefined,
    cursor: string | null,
    signal: AbortSignal,
  ) {
    const result = pickResult.parse(
      await request(`/api/w/${workspaceId}/queries`, {
        method: 'POST',
        signal,
        body: JSON.stringify({
          queries: [
            {
              name: picker.query,
              input: {
                limit: 25,
                ...(q ? { q } : {}),
                ...(cursor ? { cursor } : {}),
              },
            },
          ],
        }),
      }),
    ).results[0];
    if (!result?.ok) throw new Error('picker.load_failed');
    return result.data;
  }

  // On open at once, then 300 ms after the last key; a new request drops the
  // one still running, so at most one is in flight.
  useEffect(() => {
    const controller = new AbortController();
    paging.current?.abort();
    setMore(false);
    const wait = window.setTimeout(
      () => {
        setLoad((previous) =>
          previous.state === 'ready' ? previous : { state: 'loading' },
        );
        read(term, null, controller.signal)
          .then((page) => {
            if (controller.signal.aborted) return;
            setLoad({
              state: 'ready',
              items: page.items,
              next: page.nextCursor,
              q: term ?? '',
            });
            setActive(0);
            if (list.current) list.current.scrollTop = 0;
          })
          .catch(() => {
            if (!controller.signal.aborted) setLoad({ state: 'error' });
          });
      },
      immediate.current ? 0 : pickDelay,
    );
    immediate.current = false;
    return () => {
      window.clearTimeout(wait);
      controller.abort();
    };
  }, [term, attempt]);

  /** Scrolled to the end: the next page with `nextCursor`. */
  function readMore() {
    if (load.state !== 'ready' || !load.next || paging.current) return;
    const controller = new AbortController();
    paging.current = controller;
    setMore(true);
    const shown = load;
    read(shown.q || undefined, shown.next, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setLoad({
          ...shown,
          items: [
            ...shown.items,
            ...page.items.filter(
              (item) => !shown.items.some((seen) => seen.id === item.id),
            ),
          ],
          next: page.nextCursor,
        });
      })
      .catch(() => {
        // The rows already shown stay; reaching the end again retries.
      })
      .finally(() => {
        if (paging.current === controller) paging.current = undefined;
        setMore(false);
      });
  }
  useEffect(() => {
    const target = end.current;
    const root = list.current;
    if (!target || !root || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) readMore();
      },
      { root, rootMargin: '0px 0px 96px 0px' },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  });

  const items = load.state === 'ready' ? load.items : [];
  const total = picked.reduce((sum, item) => sum + item.count, 0);
  const countOf = (id: string) =>
    picked.find((item) => item.id === id)?.count ?? 0;
  function tap(item: PickRow) {
    const next = tapPicked(picked, item);
    setPicked(next);
    setOver(false);
    setSaid(
      fill(adminLabel(picker.keys.picked), {
        n: String(next.find((entry) => entry.id === item.id)?.count ?? 0),
      }),
    );
  }
  function submit() {
    if (total === 0) return;
    if (!onSubmit(picked)) setOver(true);
  }
  useEffect(() => {
    document.getElementById(rowId(active))?.scrollIntoView({
      block: 'nearest',
    });
  }, [active]);

  return (
    <Dialog
      title={adminLabel(picker.keys.title)}
      onClose={onClose}
      className="sheet-full line-picker"
    >
      <div className="line-pick">
        <input
          ref={input}
          className="input"
          type="search"
          aria-label={vi['admin.search']}
          aria-controls={`${base}-list`}
          aria-activedescendant={items.length ? rowId(active) : undefined}
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && items.length) {
              event.preventDefault();
              setActive((index) => Math.min(index + 1, items.length - 1));
            } else if (event.key === 'ArrowUp' && items.length) {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const item = items[active];
              if (item) tap(item);
            }
          }}
        />
        {load.state === 'loading' && (
          <ul className="line-pick-list" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <li key={index} className="line-pick-skeleton skeleton" />
            ))}
          </ul>
        )}
        {load.state === 'loading' && (
          <p role="status" className="visually-hidden">
            {vi['common.loading']}
          </p>
        )}
        {load.state === 'error' && (
          <div className="record-banner" role="alert">
            <p>{vi['admin.load_error']}</p>
            <Button
              onClick={() => {
                setLoad({ state: 'loading' });
                immediate.current = true;
                setAttempt((value) => value + 1);
              }}
            >
              {vi['common.retry']}
            </Button>
          </div>
        )}
        {load.state === 'ready' && items.length === 0 && (
          <div className="line-pick-empty" role="status">
            {load.q === '' && picker.keys.empty ? (
              <>
                <p>{adminLabel(picker.keys.empty)}</p>
                {picker.keys.emptyBody && (
                  <p className="record-hint">
                    {adminLabel(picker.keys.emptyBody)}
                  </p>
                )}
              </>
            ) : (
              <p>{vi['admin.pick_empty']}</p>
            )}
          </div>
        )}
        <ul
          ref={list}
          id={`${base}-list`}
          className="line-pick-list"
          aria-label={adminLabel(picker.keys.title)}
          hidden={items.length === 0}
          aria-busy={more || undefined}
        >
          {items.map((item, index) => {
            const count = countOf(item.id);
            const status = picker.status;
            const raw = status ? item.values[status.field] : undefined;
            const mark =
              status && typeof raw === 'string'
                ? status.values[raw]
                : undefined;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  id={rowId(index)}
                  className={
                    index === active ? 'line-pick-row active' : 'line-pick-row'
                  }
                  aria-pressed={count > 0}
                  onClick={() => {
                    setActive(index);
                    tap(item);
                  }}
                >
                  <span className="line-pick-main">
                    <span className="line-pick-title">{item.title}</span>
                    <span className="line-pick-values">
                      {picker.columns.map((column) => {
                        const shown = pickColumnText(
                          column.kind,
                          item.values[column.field],
                        );
                        if (shown === undefined) return null;
                        return (
                          <span
                            key={column.field}
                            data-column={column.field}
                            className={
                              column.kind === 'code'
                                ? 'line-pick-code'
                                : undefined
                            }
                          >
                            {shown}
                            {column.labelKey &&
                              ` ${adminLabel(column.labelKey)}`}
                          </span>
                        );
                      })}
                      {mark && (
                        <span
                          className={`line-pick-status ${mark.tone}`}
                          data-status={raw}
                        >
                          <LineIcon
                            kind={
                              mark.tone === 'warning' ? 'clock' : 'circle-alert'
                            }
                          />
                          {adminLabel(mark.key)}
                        </span>
                      )}
                    </span>
                  </span>
                  {count > 0 && (
                    <span className="line-pick-count">{count}</span>
                  )}
                </button>
              </li>
            );
          })}
          <li ref={end} className="line-pick-end" aria-hidden="true" />
        </ul>
        {more && (
          <p role="status" className="record-hint">
            {vi['common.loading']}
          </p>
        )}
        <p className="visually-hidden" aria-live="polite">
          {said}
        </p>
        <div className="record-error" role="alert">
          {over && (
            <p>
              <LineIcon kind="circle-alert" />
              {fill(vi['admin.lines_max'], { max: String(max) })}
            </p>
          )}
        </div>
        {total === 0 && (
          <p className="record-hint" id={`${base}-hint`}>
            {adminLabel(picker.keys.hint)}
          </p>
        )}
        <div className="actions line-pick-actions">
          <Button onClick={onClose}>{vi['common.close']}</Button>
          <Button
            tone="primary"
            aria-disabled={total === 0 || undefined}
            aria-describedby={total === 0 ? `${base}-hint` : undefined}
            onClick={submit}
          >
            {fill(adminLabel(picker.keys.submit), { n: String(total) })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
