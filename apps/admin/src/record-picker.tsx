// C05-S10: picker for `ref` and `member` form fields (ADR-018 §2, §6; KO1, KO11).
// Reads only; the chosen id goes into the form payload and the command checks it.
import { useEffect, useId, useRef, useState } from 'react';
import { z } from 'zod';
import { Button, Dialog } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { request, RequestError } from './request.js';
import { vi } from './i18n/vi.js';

type Schema = WorkspaceSchema;
export interface Choice {
  id: string;
  label: string;
  /** A member who left: shown on the current value, never offered to pick. */
  left?: boolean;
  /** C16-S07: a Relation target the reader may not see (no title, never a chip). */
  hidden?: boolean;
}
export interface PickerField {
  kind: 'ref' | 'member';
  ref?: string | undefined;
  label: string;
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const members = z.object({
  active: z.array(
    z.object({
      memberId: z.string(),
      email: z.string(),
      isMe: z.boolean().optional(),
    }),
  ),
});
const lookup = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          items: z.array(z.record(z.string(), z.unknown())),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .toLocaleLowerCase();
export const choiceLabel = (choice: Choice) =>
  choice.left ? fill(vi['admin.left'], { name: choice.label }) : choice.label;

/** Where a `ref` field gets its choices; undefined when the actor cannot read the target. */
export function referenceSource(schema: Schema, entity: string | undefined) {
  if (!entity) return undefined;
  return schema.modules.find((module) => module.id === entity.split('.')[0])
    ?.references?.[entity];
}

/** How a picker's choices are coming along. */
export type PickerLoad =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'denied' }
  | { state: 'ready'; choices: Choice[] };

/**
 * C16-S07: choices of a `ref` or `member` picker (target list with q, limit
 * and a local filter when the query has no search; 403 → denied). Shared by
 * the form picker, the cell picker and the Relation editors.
 */
export function useRecordChoices({
  workspaceId,
  field,
  source,
  term,
}: {
  workspaceId: string;
  field: PickerField;
  source: { query: string; titleField: string } | undefined;
  term: string;
}): { load: PickerLoad; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<PickerLoad>({ state: 'loading' });
  const roster = useRef<Choice[] | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    const wait = window.setTimeout(
      () => {
        void (async () => {
          setLoad((previous) =>
            previous.state === 'ready' ? previous : { state: 'loading' },
          );
          if (field.kind === 'member') {
            if (!roster.current) {
              const result = members.parse(
                await request(`/api/w/${workspaceId}/members`, {
                  signal: controller.signal,
                }),
              );
              roster.current = result.active
                .map((member) => ({
                  id: member.memberId,
                  label: member.isMe
                    ? vi['admin.me']
                    : (member.email.split('@')[0] ?? member.email),
                  me: member.isMe === true,
                }))
                .sort((a, b) => Number(b.me) - Number(a.me))
                .map(({ id, label }) => ({ id, label }));
            }
            const needle = fold(term.trim());
            setLoad({
              state: 'ready',
              choices: roster.current.filter(
                (item) => !needle || fold(item.label).includes(needle),
              ),
            });
            return;
          }
          if (!source) return;
          const query = async (q: string | undefined) =>
            lookup.parse(
              await request(`/api/w/${workspaceId}/queries`, {
                method: 'POST',
                signal: controller.signal,
                body: JSON.stringify({
                  queries: [
                    {
                      name: source.query,
                      input: {
                        limit: q ? 25 : 100,
                        select: [source.titleField],
                        ...(q ? { q } : {}),
                      },
                    },
                  ],
                }),
              }),
            ).results[0];
          const text = term.trim();
          let result = await query(text.length >= 2 ? text : undefined);
          let filter = '';
          if (!result?.ok && text.length >= 2) {
            // Target list without search (S03): read the list, filter here.
            result = await query(undefined);
            filter = fold(text);
          }
          if (controller.signal.aborted) return;
          if (!result?.ok) throw new Error('picker.load_failed');
          setLoad({
            state: 'ready',
            choices: result.data.items.flatMap((row) => {
              const label = row[source.titleField];
              return typeof row.id === 'string' &&
                typeof label === 'string' &&
                (!filter || fold(label).includes(filter))
                ? [{ id: row.id, label }]
                : [];
            }),
          });
        })().catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setLoad(
            error instanceof RequestError && error.status === 403
              ? { state: 'denied' }
              : { state: 'error' },
          );
        });
      },
      term ? 250 : 0,
    );
    return () => {
      window.clearTimeout(wait);
      controller.abort();
    };
  }, [term, attempt]);

  return {
    load,
    retry: () => {
      setAttempt((value) => value + 1);
    },
  };
}

export function RecordPicker({
  workspaceId,
  schema,
  field,
  value,
  choice,
  htmlId,
  describedBy,
  invalid,
  required,
  onPick,
  buttonRef,
  fullScreen = false,
}: {
  workspaceId: string;
  schema: Schema;
  field: PickerField;
  value: string;
  choice: Choice | undefined;
  htmlId: string;
  describedBy: string;
  invalid: boolean;
  required: boolean;
  onPick: (next: Choice | undefined) => void;
  buttonRef: (element: HTMLButtonElement | null) => void;
  /** Whole-screen picker on phones (document lines, ADR-026 §6.6). */
  fullScreen?: boolean;
}) {
  const source =
    field.kind === 'ref' ? referenceSource(schema, field.ref) : undefined;
  const denied = field.kind === 'ref' && !source;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  // The dialog unmounts before it can restore focus, so return it here.
  useEffect(() => {
    if (wasOpen.current && !open) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);
  const deniedId = `${htmlId}-denied`;
  const name = value ? (choice ? choiceLabel(choice) : '—') : '';
  // C16-S07: a held record the reader may not see is never shown as a name.
  const concealed = value ? denied || choice?.hidden === true : false;
  return (
    <div className="record-picker">
      {value &&
        (concealed ? (
          <span className="relation-denied">{vi['admin.no_access']}</span>
        ) : (
          <span className="record-chip" data-testid={`${htmlId}-value`}>
            <span
              className={`record-mark${field.kind === 'member' ? ' member' : ''}`}
              aria-hidden="true"
            >
              {Array.from(name)[0] ?? ''}
            </span>
            <span>{name}</span>
          </span>
        ))}
      <div className="record-picker-actions">
        <button
          type="button"
          className="btn"
          id={htmlId}
          ref={(element) => {
            trigger.current = element;
            buttonRef(element);
          }}
          disabled={denied}
          aria-haspopup="dialog"
          aria-describedby={denied ? `${deniedId} ${describedBy}` : describedBy}
          aria-invalid={invalid ? true : undefined}
          aria-required={required ? true : undefined}
          onClick={() => {
            setOpen(true);
          }}
        >
          {fill(vi['admin.pick'], { field: field.label })}
        </button>
        {value && !denied && (
          <Button
            onClick={() => {
              onPick(undefined);
            }}
          >
            {vi['admin.remove_choice']}
          </Button>
        )}
      </div>
      {denied && (
        <p id={deniedId} className="record-hint">
          {vi['admin.pick_denied']}
        </p>
      )}
      {open && !denied && (
        <PickerDialog
          workspaceId={workspaceId}
          title={field.label}
          field={field}
          source={source}
          current={value}
          fullScreen={fullScreen}
          onClose={() => {
            setOpen(false);
          }}
          onPick={(next) => {
            setOpen(false);
            onPick(next);
          }}
        />
      )}
    </div>
  );
}

export function PickerDialog({
  workspaceId,
  title,
  field,
  source,
  current,
  onClose,
  onPick,
  onClear,
  fullScreen,
  error,
}: {
  workspaceId: string;
  title: string;
  field: PickerField;
  source: { query: string; titleField: string } | undefined;
  current: string;
  fullScreen: boolean;
  onClose: () => void;
  onPick: (choice: Choice) => void;
  /** C05-S18 (T6): a cell picker offers "Bỏ chọn" in the menu itself. */
  onClear?: (() => void) | undefined;
  /** C16-S07: a refusal about the chosen record, shown inside the picker. */
  error?: string | undefined;
}) {
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${String(index)}`;
  // C16-S07: no permission to read the target entity.
  const denied = field.kind === 'ref' && !source;
  const { load, retry } = useRecordChoices({
    workspaceId,
    field,
    source,
    term,
  });

  useEffect(() => {
    input.current?.focus();
  }, []);

  const choices = load.state === 'ready' ? load.choices : [];
  // KO11: typing again points at the first result.
  useEffect(() => {
    setActive(0);
  }, [term, load.state]);
  useEffect(() => {
    document.getElementById(optionId(active))?.scrollIntoView({
      block: 'nearest',
    });
  }, [active]);

  if (denied)
    return (
      <Dialog
        title={title}
        onClose={onClose}
        className={fullScreen ? 'sheet-full' : ''}
      >
        <div className="record-pick">
          <p role="alert">{vi['admin.pick_denied']}</p>
          <div className="actions">
            <Button onClick={onClose}>{vi['common.close']}</Button>
          </div>
        </div>
      </Dialog>
    );

  return (
    <Dialog
      title={title}
      onClose={onClose}
      className={fullScreen ? 'sheet-full' : ''}
    >
      <div className="record-pick">
        {error && (
          <p className="cell-editor-error" role="alert">
            {error}
          </p>
        )}
        <input
          ref={input}
          className="input"
          role="combobox"
          aria-label={vi['admin.search']}
          aria-expanded={choices.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={choices.length ? optionId(active) : undefined}
          autoComplete="off"
          value={term}
          onChange={(event) => {
            setTerm(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && choices.length) {
              event.preventDefault();
              setActive((index) => Math.min(index + 1, choices.length - 1));
            } else if (event.key === 'ArrowUp' && choices.length) {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const picked = choices[active];
              if (picked) onPick(picked);
            }
          }}
        />
        {load.state === 'loading' && (
          <p role="status">{vi['common.loading']}</p>
        )}
        {load.state === 'error' && (
          <div role="alert">
            <p>{vi['admin.load_error']}</p>
            <Button onClick={retry}>{vi['common.retry']}</Button>
          </div>
        )}
        {load.state === 'denied' && (
          <p role="alert">{vi['admin.pick_denied']}</p>
        )}
        {load.state === 'ready' && choices.length === 0 && (
          <p role="status">{vi['admin.pick_empty']}</p>
        )}
        <ul
          id={listId}
          className="record-options"
          role="listbox"
          aria-label={title}
          hidden={choices.length === 0}
        >
          {choices.map((item, index) => (
            <li
              key={item.id}
              id={optionId(index)}
              role="option"
              aria-selected={item.id === current}
              className={
                index === active ? 'record-option active' : 'record-option'
              }
              onClick={() => {
                onPick(item);
              }}
            >
              <span className="record-chip">
                <span
                  className={`record-mark${field.kind === 'member' ? ' member' : ''}`}
                  aria-hidden="true"
                >
                  {Array.from(item.label)[0] ?? ''}
                </span>
                <span>{item.label}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="actions">
          {onClear && current && (
            <Button onClick={onClear}>{vi['admin.remove_choice']}</Button>
          )}
          <Button onClick={onClose}>{vi['common.close']}</Button>
        </div>
      </div>
    </Dialog>
  );
}
