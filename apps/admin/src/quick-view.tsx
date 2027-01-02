// C05-S17 · flow C05 T5, ADR-024 §6: quick view of a record in a right-hand
// panel. It shows the entity's `detail` view with one read request, keeps the
// list mounted and writes only the record id to the URL.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { decodeOpen, withOpen, type OpenRecord } from './list-url.js';
import { RecordDetail } from './record-detail.js';
import { useWide } from './cell-editor.js';
import { vi } from './i18n/vi.js';

type View = WorkspaceSchema['modules'][number]['views'][number];

/** C05-S18: a cell saved or undone in the panel; the list re-reads that row. */
export type RowChange = { id: string; n: number };

export function QuickViewHost({
  workspaceId,
  entity,
  schema,
  onOpenFull,
  onEdit,
  onActed,
  onAddPage,
  revision = 0,
  children,
}: {
  workspaceId: string;
  /** Entity of the list this host wraps. */
  entity: string;
  schema: WorkspaceSchema;
  /** "Mở trang đầy đủ": the caller remembers the list URL to come back to. */
  onOpenFull: (entity: string, id: string) => void;
  onEdit: (entity: string, id: string) => void;
  /** ADR-026 §6 / K01-P4 ca 1: an action form saved inside the panel. */
  onActed?:
    | ((
        entity: string,
        id: string,
        done: { runId: string; text: string },
      ) => void)
    | undefined;
  /** A parent form with lines opens as a page (components/K01 §1). */
  onAddPage?:
    | ((
        entity: string,
        id: string,
        form: View,
        parent: { title: string; row: Record<string, unknown> },
      ) => void)
    | undefined;
  /** Bumped by the caller after a save or undo so the panel reads again. */
  revision?: number | undefined;
  children: (
    open: ((id: string) => void) | undefined,
    changed: RowChange | undefined,
    peek: (entity: string, id: string) => void,
  ) => ReactNode;
}) {
  const views = schema.modules.flatMap((module) => module.views);
  const detailOf = (target: string) =>
    views.find((view) => view.entity === target && view.kind === 'detail');
  const [open, setOpen] = useState<OpenRecord | undefined>(() =>
    decodeOpen(window.location.search),
  );
  const wide = useWide();
  const [changed, setChanged] = useState<RowChange>();
  const opener = useRef<string | undefined>(undefined);
  const write = useCallback((next: OpenRecord | undefined) => {
    const search = withOpen(window.location.search, next);
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}`,
    );
    setOpen(next);
  }, []);
  const target = open?.entity ?? entity;
  const view = open ? detailOf(target) : undefined;
  // ADR-026 §6.3, same rule as the full page: action forms of the entity and
  // create forms of child records whose parent is the entity.
  const actions = views.filter(
    (item) =>
      item.entity === target &&
      item.kind === 'form' &&
      item.formMode === 'action' &&
      item.form !== undefined &&
      item.form.parent === undefined,
  );
  const parents = views.filter(
    (item) =>
      item.kind === 'form' &&
      item.formMode === 'create' &&
      item.form?.parent?.entity === target,
  );
  const editView = views.find(
    (item) =>
      item.entity === target &&
      item.kind === 'form' &&
      item.formMode === 'edit',
  );
  const close = useCallback(() => {
    const id = opener.current;
    write(undefined);
    // Focus returns to the name cell the panel was opened from.
    window.requestAnimationFrame(() => {
      if (!id) return;
      document
        .querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)
        ?.focus();
    });
  }, [write]);
  const visible = wide && open !== undefined && view !== undefined;
  useEffect(() => {
    if (!visible) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // C05-S18: Esc in a cell editor, menu or dialog closes only that.
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('dialog, .cell-editor, .cell-editing')
      )
        return;
      close();
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
    };
  }, [visible, close]);
  const closeButton = useRef<HTMLButtonElement>(null);
  const openedId = open?.id;
  useEffect(() => {
    if (visible) closeButton.current?.focus();
  }, [visible, openedId]);
  // C16-S07: a relation chip opens the linked record in the panel from 768px.
  const peek = (target: string, id: string) => {
    if (detailOf(target))
      write({ entity: target === entity ? undefined : target, id });
    else onOpenFull(target, id);
  };
  return (
    <div className={visible ? 'quick-layout has-panel' : 'quick-layout'}>
      <div className="quick-main">
        {children(
          detailOf(entity)
            ? (id) => {
                opener.current = id;
                write({ entity: undefined, id });
              }
            : undefined,
          changed,
          peek,
        )}
      </div>
      {visible && (
        <aside
          className="quick-panel"
          aria-label={vi['admin.quick_view'].replace('{name}', '').trim()}
        >
          <div className="quick-bar">
            <Button
              onClick={() => {
                onOpenFull(target, open.id);
              }}
            >
              {vi['admin.open_full']}
            </Button>
            <button
              ref={closeButton}
              type="button"
              className="quick-close"
              aria-label={vi['admin.close_quick_view']}
              onClick={close}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <RecordDetail
            key={`${workspaceId}/${target}/${open.id}/${String(revision)}`}
            embedded
            workspaceId={workspaceId}
            id={open.id}
            view={view}
            schema={schema}
            editView={editView}
            onEdit={() => {
              onEdit(target, open.id);
            }}
            actions={actions}
            parents={parents}
            onActed={(done) => {
              onActed?.(target, open.id, done);
            }}
            onChanged={() => {
              if (target !== entity) return;
              setChanged((last) => ({ id: open.id, n: (last?.n ?? 0) + 1 }));
            }}
            onAddPage={(form, parent) => {
              onAddPage?.(target, open.id, form, parent);
            }}
            onBack={close}
            onOpen={(next, id) => {
              if (detailOf(next))
                write({ entity: next === entity ? undefined : next, id });
              else onOpenFull(next, id);
            }}
            onPeek={peek}
          />
        </aside>
      )}
    </div>
  );
}
