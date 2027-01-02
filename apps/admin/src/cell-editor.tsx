// C05-S18: one value that edits in place (flow C05 T6, T7; ADR-024 §1).
// Used by the grid, the full record page and the quick-view panel. Every save
// is one command through the command layer; the parent re-reads the row.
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
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import {
  WIDE_MEDIA,
  cellCheck,
  cellInput,
  cellRejection,
  cellText,
  cellValue,
  nextAttempt,
  rejectionText,
  type Attempt,
  type CellEditing,
  type CellField,
} from './cell-edit.js';
import {
  PickerDialog,
  referenceSource,
  type Choice,
  type PickerField,
} from './record-picker.js';
import { selectableOptions } from './custom-values.js';
import type { CustomFieldMeta } from './custom-field.js';
import { MultiSelectEditor } from './multi-select-editor.js';
import { RelationEditor } from './relation-editor.js';
import { relationRefs } from './relation-refs.js';
import { vi } from './i18n/vi.js';

type Row = Record<string, unknown>;
const copy = vi as Readonly<Partial<Record<string, string>>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

/** True from 768px; follows the window when it is resized. */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_MEDIA).matches);
  useEffect(() => {
    const media = window.matchMedia(WIDE_MEDIA);
    const change = () => {
      setWide(media.matches);
    };
    media.addEventListener('change', change);
    return () => {
      media.removeEventListener('change', change);
    };
  }, []);
  return wide;
}

const commandResult = z.union([
  z.object({ status: z.literal('applied'), runId: z.string() }),
  z.object({
    status: z.literal('rejected'),
    code: z.string(),
    details: z
      .object({
        paths: z.array(z.string()).optional(),
        field: z.string().optional(),
        reference: z.object({ entity: z.string(), id: z.string() }).optional(),
        fieldCodes: z.record(z.string(), z.string()).optional(),
      })
      .optional(),
  }),
  z.object({ status: z.literal('failed') }),
]);

/** A problem the cell cannot show by itself (flow C05 branch table). */
export type CellProblem =
  { kind: 'session' } | { kind: 'banner'; text: string };

const typed = new Set([
  'text',
  'longtext',
  'phone',
  'email',
  'date',
  'datetime',
  'int',
  'money',
  'number',
  'url',
]);
// Typing a character on the cell starts the editor with it (T6).
const typeable = new Set([
  'text',
  'longtext',
  'phone',
  'email',
  'int',
  'money',
  'number',
  'url',
]);
// These editors carry their own Lưu thay đổi / Huỷ (flow C05 "Hiện và sửa").
const withActions = new Set(['longtext', 'date', 'datetime']);

type Mode =
  'idle' | 'text' | 'pick' | 'menu' | 'multi' | 'relations' | 'failed';

/** C16-S06 T04: the entity whose custom fields hold this field (no back-pointer). */
function customEntity(schema: WorkspaceSchema, meta: CustomFieldMeta): string {
  for (const module of schema.modules)
    for (const [entity, fields] of Object.entries(module.customFields ?? {}))
      if (fields.some((item) => item.id === meta.id)) return entity;
  return '';
}
interface Failure {
  text: string;
  reference?: { entity: string; id: string } | undefined;
}

export function EditableCell({
  workspaceId,
  schema,
  editing,
  field,
  row,
  label,
  text,
  render,
  className = '',
  panel = false,
  onActivate,
  rowAnchor = false,
  onSaved,
  onProblem,
  onOpen,
  canCreate = false,
  children,
}: {
  workspaceId: string;
  schema: WorkspaceSchema;
  editing: CellEditing;
  field: CellField;
  row: Row;
  /** Field label (copy) for errors, toast and the accessible name. */
  label: string;
  /** The value as plain text, for the accessible name. */
  text: string;
  render: (row: Row) => ReactNode;
  className?: string;
  /** Panel and full page: a value button with its field in the name. */
  panel?: boolean;
  /** Title cell: click and Enter open the record; F2 or typing edits (T5). */
  onActivate?: (() => void) | undefined;
  /** Name cell: the quick view returns focus here when it closes (C05-S17). */
  rowAnchor?: boolean;
  /** Applied: the parent re-reads the row; `shown` is the optimistic row. */
  onSaved: (runId: string, shown: Row) => Promise<void>;
  onProblem: (problem: CellProblem) => void;
  onOpen: (entity: string, id: string) => void;
  /** C16-S06 T04: holds `platform.manage_custom_fields` (the owner). */
  canCreate?: boolean | undefined;
  children?: ReactNode;
}) {
  const id = typeof row.id === 'string' ? row.id : '';
  const current = row[field.field];
  // C16-S07: a custom Relation field edits on the cell (one or many records).
  const relation = field.custom?.kind === 'relation' ? field.custom : undefined;
  const panelRelation = panel && relation !== undefined;
  const [mode, setMode] = useState<Mode>('idle');
  const [draft, setDraft] = useState('');
  const [choice, setChoice] = useState<Choice>();
  const [shown, setShown] = useState<Row>();
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [editorError, setEditorError] = useState<string>();
  const [box, setBox] = useState<CSSProperties>();
  const attempt = useRef<Attempt>(undefined);
  const anchor = useRef<HTMLSpanElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const sending = useRef(false);
  const errorId = `cell-error-${id}-${field.input}`;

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
    if (mode !== 'text' && mode !== 'failed') return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [mode]);
  useEffect(() => {
    if (mode === 'text') input.current?.focus();
    if (mode === 'failed')
      popover.current
        ?.querySelector<HTMLButtonElement>('.btn.primary')
        ?.focus();
  }, [mode, box]);

  /** Where focus goes back when the editor closes (T7; pencil in a panel). */
  function focusCell() {
    if (panelRelation) pencil.current?.focus();
    else anchor.current?.focus();
  }

  function closeEditor() {
    // C16-S07: closing after a refusal drops the unsaved change.
    if (editorError) {
      discard();
      return;
    }
    setMode('idle');
    focusCell();
  }

  /** The row as it will look once saved (T7: the new value + Đang lưu…). */
  const preview = (
    value: string,
    picked?: Choice,
    pickedList?: readonly Choice[],
  ): Row => {
    const change = cellValue(field, value, current);
    const next: Row = {
      ...row,
      [field.field]: change ? change.value : current,
    };
    if (field.kind === 'ref' || field.kind === 'member') {
      const refs = z.record(z.string(), z.unknown()).safeParse(row.refs);
      next.refs = {
        ...(refs.success ? refs.data : {}),
        [field.field]:
          change && typeof change.value === 'string'
            ? { id: change.value, title: picked?.label ?? null, hidden: false }
            : undefined,
      };
    }
    if (relation) {
      const refs = z.record(z.string(), z.unknown()).safeParse(row.refs);
      const copied = { ...(refs.success ? refs.data : {}) };
      const entries = relation.multiple
        ? (pickedList ?? []).map((item) => ({
            id: item.id,
            title: item.label,
            hidden: false,
          }))
        : change && typeof change.value === 'string' && change.value && picked
          ? [{ id: change.value, title: picked.label, hidden: false }]
          : [];
      if (entries.length)
        copied[field.field] = relation.multiple ? entries : entries[0];
      next.refs = entries.length
        ? copied
        : Object.fromEntries(
            Object.entries(copied).filter(([key]) => key !== field.field),
          );
    }
    return next;
  };

  function discard() {
    setMode('idle');
    setFailure(undefined);
    setEditorError(undefined);
    setUnsaved(false);
    setShown(undefined);
    setDraft('');
    focusCell();
  }

  function open(start?: string) {
    if (saving) return;
    setEditorError(undefined);
    if (field.kind === 'bool') {
      void commit(String(current !== true));
      return;
    }
    if (relation) {
      setMode(relation.multiple ? 'relations' : 'pick');
      return;
    }
    if (field.kind === 'ref' || field.kind === 'member') {
      setMode('pick');
      return;
    }
    if (field.kind === 'enum' || field.kind === 'rating') {
      setMode('menu');
      return;
    }
    if (field.kind === 'multi_select') {
      setMode('multi');
      return;
    }
    setDraft(start ?? (unsaved ? draft : cellText(field, current)));
    setMode('text');
  }

  function move(step: number) {
    const cells = [...document.querySelectorAll<HTMLElement>('[data-cell-id]')];
    const at = anchor.current ? cells.indexOf(anchor.current) : -1;
    cells[at + step]?.focus();
  }

  async function commit(
    value: string,
    picked?: Choice,
    step = 0,
    pickedList?: readonly Choice[],
  ) {
    if (sending.current) return;
    if (typed.has(field.kind)) {
      const local = cellCheck(field, value, label);
      if (local) {
        // Known before sending: the editor stays open, nothing is sent.
        setFailure({ text: local });
        setMode('text');
        return;
      }
    }
    const change = cellValue(field, value, current);
    if (!change) {
      setMode('idle');
      setFailure(undefined);
      setUnsaved(false);
      setShown(undefined);
      if (step) move(step);
      else focusCell();
      return;
    }
    const next = preview(value, picked, pickedList);
    const body = cellInput(editing, field, id, change.value);
    attempt.current = nextAttempt(
      attempt.current,
      JSON.stringify({ name: editing.command, input: body }),
      () => crypto.randomUUID(),
    );
    const sent = attempt.current;
    sending.current = true;
    setDraft(value);
    setChoice(picked);
    setShown(next);
    setSaving(true);
    setFailure(undefined);
    setEditorError(undefined);
    setMode('idle');
    if (step) move(step);
    else focusCell();
    const lost = (text: string) => {
      sent.unknown = true;
      setUnsaved(true);
      setFailure({ text });
      setMode(typed.has(field.kind) ? 'text' : 'failed');
    };
    try {
      let response: Response;
      try {
        response = await fetch(`/api/w/${workspaceId}/commands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commands: [{ name: editing.command, input: body }],
            idempotencyKey: sent.key,
          }),
        });
      } catch {
        lost(fill(vi['admin.cell_save_error'], { field: label }));
        return;
      }
      if (response.status === 401) {
        // Flow C05 "Hết phiên": banner, the cell keeps the value as unsaved.
        sent.unknown = true;
        setUnsaved(true);
        onProblem({ kind: 'session' });
        return;
      }
      const parsed = commandResult.safeParse(
        await response.json().catch(() => null),
      );
      if (!parsed.success || parsed.data.status === 'failed') {
        lost(fill(vi['admin.cell_save_error'], { field: label }));
        return;
      }
      const result = parsed.data;
      if (result.status === 'applied') {
        attempt.current = undefined;
        await onSaved(result.runId, next);
        setShown(undefined);
        setUnsaved(false);
        setDraft('');
        return;
      }
      if (result.code === 'workspace.forbidden') {
        // The metadata drops the edit form; the cell turns read-only.
        window.dispatchEvent(
          new CustomEvent('workspace-metadata-invalidated', {
            detail: { workspaceId },
          }),
        );
        setShown(undefined);
        onProblem({
          kind: 'banner',
          text: rejectionText(result.code) ?? vi['admin.save_error'],
        });
        return;
      }
      const placed = cellRejection(result, field, label, value);
      setUnsaved(true);
      if (placed.at === 'banner') {
        onProblem({ kind: 'banner', text: placed.text });
        return;
      }
      // C16-S07: a refused Relation choice reopens its picker with the
      // sentence, so the actor can choose again; the cell stays unsaved.
      if (relation) {
        setFailure({ text: placed.text });
        setEditorError(placed.text);
        setMode(relation.multiple ? 'relations' : 'pick');
        return;
      }
      setFailure({ text: placed.text, reference: placed.reference });
      setMode(typed.has(field.kind) ? 'text' : 'failed');
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  // Bấm ra ngoài là lưu (T6).
  useEffect(() => {
    if (mode !== 'text') return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !popover.current?.contains(target) &&
        !anchor.current?.contains(target)
      )
        void commit(input.current?.value ?? draft);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [mode, draft]);

  const linked = (entity: string) =>
    schema.modules.some((module) =>
      module.views.some(
        (view) => view.kind === 'detail' && view.entity === entity,
      ),
    );
  const failureBox = failure && (
    <div className="cell-editor-error" id={errorId} role="alert">
      <p>{failure.text}</p>
      {failure.reference &&
        (linked(failure.reference.entity) ? (
          <Button
            onClick={() => {
              const target = failure.reference;
              if (target) onOpen(target.entity, target.id);
            }}
          >
            {vi['admin.open_duplicate']}
          </Button>
        ) : (
          <p>{vi['admin.reference_unavailable']}</p>
        ))}
    </div>
  );
  const kind = field.kind;
  const editor =
    mode === 'text' && box
      ? createPortal(
          <div
            ref={popover}
            className={`cell-editor${withActions.has(kind) ? ' cell-editor-actions' : ''}`}
            style={box}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                discard();
              } else if (
                event.key === 'Enter' &&
                event.target === input.current &&
                (kind !== 'longtext' || event.metaKey || event.ctrlKey)
              ) {
                event.preventDefault();
                void commit(input.current.value);
              } else if (
                event.key === 'Tab' &&
                event.target === input.current &&
                kind !== 'longtext'
              ) {
                event.preventDefault();
                void commit(
                  input.current.value,
                  undefined,
                  event.shiftKey ? -1 : 1,
                );
              }
            }}
          >
            {kind === 'longtext' ? (
              <textarea
                ref={input}
                className="input"
                aria-label={label}
                aria-invalid={failure ? true : undefined}
                aria-describedby={errorId}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                }}
              />
            ) : (
              <input
                ref={input}
                className="input"
                aria-label={label}
                aria-invalid={failure ? true : undefined}
                aria-describedby={errorId}
                autoComplete="off"
                type={
                  kind === 'phone'
                    ? 'tel'
                    : kind === 'email'
                      ? 'email'
                      : kind === 'date'
                        ? 'date'
                        : kind === 'datetime'
                          ? 'datetime-local'
                          : 'text'
                }
                inputMode={
                  kind === 'phone'
                    ? 'tel'
                    : kind === 'email'
                      ? 'email'
                      : kind === 'int' || kind === 'money'
                        ? 'numeric'
                        : kind === 'number'
                          ? 'decimal'
                          : kind === 'url'
                            ? 'url'
                            : undefined
                }
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                }}
              />
            )}
            {failureBox}
            {withActions.has(kind) && (
              <div className="cell-editor-buttons">
                {(kind === 'date' || kind === 'datetime') &&
                  field.nullable &&
                  cellText(field, current) !== '' && (
                    <Button
                      onClick={() => {
                        void commit('');
                      }}
                    >
                      {vi['admin.remove_choice']}
                    </Button>
                  )}
                <Button onClick={discard}>{vi['admin.cancel']}</Button>
                <Button
                  tone="primary"
                  onClick={() => {
                    void commit(input.current?.value ?? draft);
                  }}
                >
                  {vi['admin.cell_save']}
                </Button>
              </div>
            )}
          </div>,
          document.body,
        )
      : null;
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
            {failureBox}
            <div className="cell-editor-buttons">
              <Button onClick={discard}>{vi['admin.cancel']}</Button>
              <Button
                tone="primary"
                onClick={() => {
                  void commit(draft, choice);
                }}
              >
                {vi['admin.cell_save']}
              </Button>
            </div>
          </div>,
          document.body,
        )
      : null;
  const source = relation
    ? referenceSource(schema, relation.target)
    : kind === 'ref'
      ? referenceSource(schema, field.ref)
      : undefined;
  const relationChoices: Choice[] = relation
    ? relationRefs(shown ?? row, field.field).map((ref) => ({
        id: ref.id,
        label: ref.hidden
          ? vi['admin.no_access']
          : ref.missing || ref.title === null
            ? '—'
            : ref.title,
      }))
    : [];
  const pickerField: PickerField | undefined = relation
    ? { kind: 'ref', ref: relation.target, label }
    : kind === 'ref' || kind === 'member'
      ? { kind, ref: field.ref, label }
      : undefined;
  const marker = saving ? (
    <small className="cell-saving">{vi['admin.saving']}</small>
  ) : unsaved ? (
    <small className="cell-unsaved">{vi['admin.cell_unsaved']}</small>
  ) : null;
  return (
    <span
      ref={anchor}
      className={`cell-edit${panel ? ' cell-edit-panel' : ''}${mode === 'text' || mode === 'multi' || mode === 'relations' ? ' cell-editing' : ''} ${className}`}
      data-cell-id={id}
      data-cell={field.field}
      data-row-id={rowAnchor ? id : undefined}
      role={panelRelation ? undefined : 'button'}
      tabIndex={panelRelation ? undefined : 0}
      aria-label={
        onActivate
          ? undefined
          : fill(vi['admin.filter_chip'], { field: label, value: text })
      }
      aria-busy={saving ? true : undefined}
      aria-invalid={unsaved ? true : undefined}
      aria-disabled={saving ? true : undefined}
      onClick={
        panelRelation
          ? undefined
          : (event) => {
              // Editors and menus are portals: their events still bubble here.
              const target = event.target as HTMLElement;
              if (!anchor.current?.contains(target)) return;
              // C16-S06 T24: a Link opens a new tab; click elsewhere edits.
              if (target.closest('a')) return;
              event.stopPropagation();
              if (mode !== 'idle') return;
              if (onActivate && !unsaved) onActivate();
              else open();
            }
      }
      onKeyDown={
        panelRelation
          ? undefined
          : (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'Enter' && onActivate && !unsaved) {
                event.preventDefault();
                onActivate();
              } else if (
                event.key === 'Enter' ||
                event.key === 'F2' ||
                (event.key === ' ' && kind === 'bool')
              ) {
                event.preventDefault();
                open();
              } else if (
                event.key.length === 1 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.altKey &&
                typeable.has(kind)
              ) {
                event.preventDefault();
                open(event.key);
              }
            }
      }
    >
      {render(shown ?? row)}
      {panelRelation && (
        <button
          ref={pencil}
          type="button"
          className="cell-pencil"
          aria-label={fill(vi['admin.edit_value'], { field: label })}
          aria-haspopup="dialog"
          disabled={saving}
          onClick={(event) => {
            event.stopPropagation();
            if (mode === 'idle') open();
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </button>
      )}
      {marker}
      {children}
      {mode === 'multi' && kind === 'multi_select' && field.custom && (
        <MultiSelectEditor
          workspaceId={workspaceId}
          entity={customEntity(schema, field.custom)}
          meta={field.custom}
          current={
            Array.isArray(current)
              ? current.filter(
                  (item): item is string => typeof item === 'string',
                )
              : []
          }
          canCreate={canCreate}
          label={label}
          onSave={(values) => {
            // Multi values travel as JSON text; cellValue parses them back.
            void commit(JSON.stringify(values ?? []));
          }}
          onCancel={closeEditor}
        />
      )}
      {mode === 'relations' && relation && (
        <RelationEditor
          workspaceId={workspaceId}
          source={source}
          current={relationChoices}
          label={label}
          error={editorError}
          onSave={(choices) => {
            // Multiple Relation ids travel as JSON text; cellValue parses them.
            void commit(
              JSON.stringify(choices.map((item) => item.id)),
              undefined,
              0,
              choices,
            );
          }}
          onCancel={closeEditor}
        />
      )}
      {editor}
      {failed}
      {mode === 'pick' &&
        pickerField &&
        createPortal(
          <PickerDialog
            workspaceId={workspaceId}
            title={label}
            field={pickerField}
            source={source}
            current={typeof current === 'string' ? current : ''}
            fullScreen={false}
            error={editorError}
            onClose={closeEditor}
            onPick={(next) => {
              void commit(next.id, next);
            }}
            onClear={
              relation || field.nullable
                ? () => {
                    void commit('');
                  }
                : undefined
            }
          />,
          document.body,
        )}
      {mode === 'menu' &&
        (kind === 'enum' || kind === 'rating') &&
        createPortal(
          <Menu
            label={label}
            onClose={() => {
              setMode('idle');
            }}
          >
            {field.custom && kind === 'enum'
              ? selectableOptions(field.custom, current).map((option) => (
                  <Button
                    key={option.value}
                    role="menuitemradio"
                    aria-checked={current === option.value}
                    aria-disabled={option.archived || undefined}
                    onClick={() => {
                      if (!option.archived) void commit(option.value);
                    }}
                  >
                    <span
                      className="custom-dot"
                      data-color={String(option.color)}
                      aria-hidden="true"
                    />
                    {option.archived
                      ? fill(vi['admin.option_archived'], {
                          name: option.label,
                        })
                      : option.label}
                  </Button>
                ))
              : field.custom && kind === 'rating'
                ? [5, 4, 3, 2, 1].map((n) => (
                    <Button
                      key={n}
                      role="menuitemradio"
                      aria-checked={current === n}
                      onClick={() => {
                        void commit(String(n));
                      }}
                    >
                      {fill(vi['admin.rating_star'], { n: String(n) })}
                    </Button>
                  ))
                : field.custom
                  ? null
                  : Object.entries(field.enumLabels ?? {}).map(
                      ([value, key]) => (
                        <Button
                          key={value}
                          role="menuitemradio"
                          aria-checked={current === value}
                          onClick={() => {
                            void commit(value);
                          }}
                        >
                          {copy[key] ?? value}
                        </Button>
                      ),
                    )}
            {field.custom && kind === 'enum'
              ? typeof current === 'string' &&
                current !== '' && (
                  <Button
                    role="menuitem"
                    onClick={() => {
                      void commit('');
                    }}
                  >
                    {vi['admin.remove_choice']}
                  </Button>
                )
              : field.custom && kind === 'rating'
                ? typeof current === 'number' && (
                    <Button
                      role="menuitem"
                      onClick={() => {
                        void commit('');
                      }}
                    >
                      {vi['admin.remove_choice']}
                    </Button>
                  )
                : !field.custom &&
                  field.nullable &&
                  typeof current === 'string' &&
                  current && (
                    <Button
                      role="menuitem"
                      onClick={() => {
                        void commit('');
                      }}
                    >
                      {vi['admin.remove_choice']}
                    </Button>
                  )}
          </Menu>,
          document.body,
        )}
    </span>
  );
}
