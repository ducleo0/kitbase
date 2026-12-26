// C05-S19: change a row's state from its status cell (ADR-024 §2; flow C05
// T6). The menu holds the current state and the edges leaving it; picking
// one runs that edge's command through the command layer, or opens its
// action form first (ADR-026 §6.3). The parent re-reads the row.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { z } from 'zod';
import { Button, Menu } from '../../../packages/ui/src/index.js';
import {
  moveDenied,
  movesFrom,
  nextAttempt,
  rejectionText,
  type Attempt,
  type RowMove,
  type RowMoves,
} from './cell-edit.js';
import type { CellProblem } from './cell-editor.js';
import { edgeInput, type RunNowEdge } from './form-actions.js';
import { vi } from './i18n/vi.js';

type Row = Record<string, unknown>;
const copy = vi as Readonly<Partial<Record<string, string>>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const commandResult = z.union([
  z.object({ status: z.literal('applied'), runId: z.string() }),
  z.object({
    status: z.literal('rejected'),
    code: z.string(),
    details: z
      .object({
        paths: z.array(z.string()).optional(),
        field: z.string().optional(),
        fieldCodes: z.record(z.string(), z.string()).optional(),
      })
      .optional(),
  }),
  z.object({ status: z.literal('failed') }),
]);

type Mode = 'idle' | 'menu' | 'failed';

export function StatusCell({
  workspaceId,
  moves,
  row,
  label,
  text,
  enumLabels,
  render,
  className = '',
  onSaved,
  onProblem,
  onForm,
}: {
  workspaceId: string;
  moves: RowMoves;
  row: Row;
  /** Field label (copy) for errors, toast and the accessible name. */
  label: string;
  /** The value as plain text, for the accessible name. */
  text: string;
  /** State value → copy key, in enum order. */
  enumLabels: Readonly<Record<string, string>>;
  render: (row: Row) => ReactNode;
  className?: string;
  /** Applied: the parent re-reads the row; `shown` is the optimistic row. */
  onSaved: (runId: string, shown: Row, doneKey?: string) => Promise<void>;
  onProblem: (problem: CellProblem) => void;
  /** ADR-026 §6.3: the edge needs more input; the parent opens its form. */
  onForm: (move: RowMove, from: string, to: string) => void;
}) {
  const id = typeof row.id === 'string' ? row.id : '';
  const field = moves.field;
  const current = typeof row[field] === 'string' ? row[field] : '';
  const [mode, setMode] = useState<Mode>('idle');
  const [target, setTarget] = useState<string>();
  const [shown, setShown] = useState<Row>();
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [box, setBox] = useState<CSSProperties>();
  const attempt = useRef<Attempt>(undefined);
  const anchor = useRef<HTMLSpanElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const errorId = `cell-error-${id}-${field}`;
  const name = (value: string) => {
    const key = enumLabels[value];
    return (key === undefined ? undefined : copy[key]) ?? value;
  };
  const targets = movesFrom(moves, current);

  const place = () => {
    const rect = anchor.current?.getBoundingClientRect();
    if (rect)
      setBox({
        position: 'fixed',
        top: rect.top,
        left: rect.left,
        minWidth: rect.width,
        minHeight: rect.height,
      });
  };
  useLayoutEffect(() => {
    if (mode !== 'failed') return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [mode]);
  useEffect(() => {
    if (mode === 'failed')
      popover.current
        ?.querySelector<HTMLButtonElement>('.btn.primary')
        ?.focus();
  }, [mode, box]);

  function discard() {
    setMode('idle');
    setFailure(undefined);
    setUnsaved(false);
    setShown(undefined);
    setTarget(undefined);
    anchor.current?.focus();
  }

  function open() {
    // AC4 (#197): one move in flight per row; the locked cell opens nothing.
    if (saving || sending.current) return;
    setMode('menu');
  }

  function pick(to: string) {
    if (to === current) {
      // The current state is in the menu to show it; choosing it is no change.
      setMode('idle');
      setFailure(undefined);
      return;
    }
    const move = targets.find((candidate) => candidate.to === to);
    if (!move) return;
    if (move.form !== undefined) {
      // The row keeps its state until the form is saved (K01-P4 ca 4).
      setMode('idle');
      setFailure(undefined);
      onForm(move, current, to);
      return;
    }
    void commit(move, current, to);
  }

  async function commit(move: RowMove, from: string, to: string) {
    if (sending.current) return;
    const input = edgeInput(move, id, from, to);
    attempt.current = nextAttempt(
      attempt.current,
      JSON.stringify({ name: move.command, input }),
      () => crypto.randomUUID(),
    );
    const sent = attempt.current;
    const next: Row = { ...row, [field]: to };
    sending.current = true;
    setTarget(to);
    setShown(next);
    setSaving(true);
    setFailure(undefined);
    setMode('idle');
    anchor.current?.focus();
    const lost = () => {
      // Unknown outcome: keep the key and the chosen state to retry (C03).
      sent.unknown = true;
      setUnsaved(true);
      setFailure(fill(vi['admin.cell_save_error'], { field: label }));
      setMode('failed');
    };
    try {
      let response: Response;
      try {
        response = await fetch(`/api/w/${workspaceId}/commands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commands: [{ name: move.command, input }],
            idempotencyKey: sent.key,
          }),
        });
      } catch {
        lost();
        return;
      }
      if (response.status === 401) {
        sent.unknown = true;
        setUnsaved(true);
        onProblem({ kind: 'session' });
        return;
      }
      const parsed = commandResult.safeParse(
        await response.json().catch(() => null),
      );
      if (!parsed.success || parsed.data.status === 'failed') {
        lost();
        return;
      }
      const result = parsed.data;
      if (result.status === 'applied') {
        attempt.current = undefined;
        // ADR-026 §6.8 C: a run-now edge carries its form's `doneKey`.
        await onSaved(result.runId, next, (move as RunNowEdge).doneKey);
        setShown(undefined);
        setUnsaved(false);
        setTarget(undefined);
        return;
      }
      // The server decided: a new choice is a new attempt.
      attempt.current = undefined;
      setShown(undefined);
      setUnsaved(false);
      setTarget(undefined);
      if (result.code === 'workspace.forbidden') {
        // The metadata drops the edges; the cell turns read-only.
        window.dispatchEvent(
          new CustomEvent('workspace-metadata-invalidated', {
            detail: { workspaceId },
          }),
        );
        onProblem({
          kind: 'banner',
          text: rejectionText(result.code) ?? vi['admin.save_error'],
        });
        return;
      }
      if (moveDenied(result, move)) {
        // AC3: the cell is back on the state it showed, with the reason; the
        // menu opens again on that state.
        setFailure(vi['admin.transition_denied']);
        setMode('menu');
        return;
      }
      onProblem({
        kind: 'banner',
        text: rejectionText(result.code) ?? vi['admin.change_error'],
      });
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  const retry = () => {
    const to = target;
    const move = targets.find((candidate) => candidate.to === to);
    if (to && move) void commit(move, current, to);
  };
  const failed =
    mode === 'failed' && box
      ? createPortal(
          <div
            ref={popover}
            className="cell-editor cell-editor-actions"
            style={box}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                discard();
              }
            }}
          >
            <div className="cell-editor-error" id={errorId} role="alert">
              <p>{failure}</p>
            </div>
            <div className="cell-editor-buttons">
              <Button onClick={discard}>{vi['admin.cancel']}</Button>
              <Button tone="primary" onClick={retry}>
                {vi['admin.cell_save']}
              </Button>
            </div>
          </div>,
          document.body,
        )
      : null;
  const marker = saving ? (
    <small className="cell-saving">{vi['admin.saving']}</small>
  ) : unsaved ? (
    <small className="cell-unsaved">{vi['admin.cell_unsaved']}</small>
  ) : null;
  return (
    <span
      ref={anchor}
      className={`cell-edit${mode === 'menu' ? ' cell-editing' : ''} ${className}`}
      data-cell-id={id}
      data-cell={field}
      role="button"
      tabIndex={0}
      aria-haspopup="menu"
      aria-label={fill(vi['admin.filter_chip'], { field: label, value: text })}
      aria-busy={saving ? true : undefined}
      aria-invalid={unsaved ? true : undefined}
      // AC4 (#197): aria-disabled, not disabled, so focus stays on the cell.
      aria-disabled={saving ? true : undefined}
      aria-describedby={failure ? errorId : undefined}
      onClick={(event) => {
        // Menus and popovers are portals: their events still bubble here.
        if (!anchor.current?.contains(event.target as Node)) return;
        event.stopPropagation();
        if (mode !== 'idle') return;
        if (unsaved) setMode('failed');
        else open();
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === 'F2' || event.key === ' ') {
          event.preventDefault();
          if (unsaved) setMode('failed');
          else open();
        }
      }}
    >
      {render(shown ?? row)}
      {marker}
      {failed}
      {mode === 'menu' &&
        createPortal(
          <Menu
            label={label}
            onClose={() => {
              setMode('idle');
              setFailure(undefined);
            }}
          >
            {failure && (
              <p className="cell-editor-error" id={errorId} role="alert">
                {failure}
              </p>
            )}
            {[current, ...targets.map((move) => move.to)].map((value) => (
              <Button
                key={value}
                role="menuitemradio"
                aria-checked={value === current}
                onClick={() => {
                  pick(value);
                }}
              >
                {name(value)}
              </Button>
            ))}
          </Menu>,
          document.body,
        )}
    </span>
  );
}
