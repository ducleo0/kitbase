// C16-S06 T04: Multi-select on a cell (flow C05 T22; ADR-025 §2, §4).
// One popover: search, toggle list, "Create option" for the owner, one save.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { z } from 'zod';
import { Button } from '../../../packages/ui/src/index.js';
import { normalizeLabel } from '../../../packages/platform/fields/definition.js';
import { runFieldCommand, type CustomFieldMeta } from './custom-field.js';
import {
  nextOptionColor,
  selectableOptions,
  type SelectableOption,
} from './custom-values.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

/** ADR-025 §2: a Multi-select holds at most 20 option values. */
export const MULTI_MAX = 20;

const listed = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          fields: z.array(
            z.object({
              id: z.string(),
              enumValues: z
                .array(
                  z.object({
                    value: z.string(),
                    label: z.string(),
                    color: z.number(),
                    archived: z.boolean(),
                  }),
                )
                .optional(),
            }),
          ),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});

type Definition = NonNullable<CustomFieldMeta['enumValues']>;

const sameText = (a: string, b: string) =>
  normalizeLabel(a).toLocaleLowerCase('vi') ===
  normalizeLabel(b).toLocaleLowerCase('vi');

/** Values in the order the field defines its options (T22). */
function ordered(
  options: readonly { value: string }[],
  selected: readonly string[],
): string[] {
  const chosen = new Set(selected);
  const known = options
    .filter((option) => chosen.has(option.value))
    .map((option) => option.value);
  const rest = selected.filter(
    (value) => !options.some((option) => option.value === value),
  );
  return [...known, ...rest];
}

const entryStyle = (active: boolean): CSSProperties => ({
  justifyContent: 'flex-start',
  textAlign: 'left',
  ...(active ? { outline: 'var(--kb-focus-width) solid var(--kb-focus)' } : {}),
});

type Entry =
  | { kind: 'option'; option: SelectableOption }
  | { kind: 'create'; name: string };

export function MultiSelectEditor({
  workspaceId,
  entity,
  meta,
  current,
  canCreate,
  onSave,
  onCancel,
  label,
}: {
  workspaceId: string;
  entity: string;
  meta: CustomFieldMeta;
  current: string[];
  canCreate: boolean;
  onSave: (values: string[] | null) => void;
  onCancel: () => void;
  label: string;
}) {
  const [selected, setSelected] = useState<string[]>(() => [...current]);
  const [created, setCreated] = useState<Definition>([]);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // The cell or button that opened the editor places the popover.
  const trigger = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
      ? document.activeElement
      : document.querySelector<HTMLElement>('.cell-edit.cell-editing'),
  );
  const [box, setBox] = useState<CSSProperties>({
    position: 'fixed',
    top: 8,
    left: 8,
  });
  const baseId = useId();
  const listId = `${baseId}-list`;

  const definition = useMemo<Definition>(() => {
    const base = meta.enumValues ?? [];
    const extra = created.filter(
      (option) => !base.some((item) => item.value === option.value),
    );
    return [...base, ...extra];
  }, [meta.enumValues, created]);

  const options = useMemo(
    () => selectableOptions({ ...meta, enumValues: definition }, selected),
    [meta, definition, selected],
  );
  const term = normalizeLabel(search).toLocaleLowerCase('vi');
  const shown = term
    ? options.filter((option) =>
        normalizeLabel(option.label).toLocaleLowerCase('vi').includes(term),
      )
    : options;
  const name = normalizeLabel(search);
  const duplicate = definition.some((option) => sameText(option.label, name));
  const offerCreate = canCreate && entity !== '' && name !== '' && !duplicate;
  const full = selected.length >= MULTI_MAX;
  const entries: Entry[] = [
    ...shown.map((option): Entry => ({ kind: 'option', option })),
    ...(offerCreate ? [{ kind: 'create' as const, name }] : []),
  ];
  const at = entries.length ? Math.min(active, entries.length - 1) : -1;
  const activeId = at >= 0 ? `${baseId}-item-${String(at)}` : undefined;

  useLayoutEffect(() => {
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(Math.max(rect.width, 260), window.innerWidth - 16);
      const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - width - 8),
      );
      const top = Math.min(
        rect.bottom + 4,
        Math.max(8, window.innerHeight - 360),
      );
      setBox({
        position: 'fixed',
        top,
        left,
        width,
        maxHeight: 'calc(100vh - 16px)',
        overflowY: 'auto',
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, []);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);
  useEffect(() => {
    setActive(0);
  }, [search, options.length]);

  const save = () => {
    const values = ordered(definition, selected);
    onSave(values.length ? values : null);
  };

  // Bấm ra ngoài lớp là lưu (T22).
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (root.current?.contains(target)) return;
      if (trigger.current?.contains(target)) return;
      const values = ordered(definition, selected);
      onSave(values.length ? values : null);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [definition, selected, onSave]);

  const toggle = (option: SelectableOption) => {
    setSelected((list) => {
      if (list.includes(option.value))
        return list.filter((item) => item !== option.value);
      if (option.archived || list.length >= MULTI_MAX) return list;
      return [...list, option.value];
    });
  };

  const create = async () => {
    if (!offerCreate || busy) return;
    const choice = name;
    const enumValues = [
      ...definition.map((option) => ({
        value: option.value,
        label: option.label,
        color: option.color,
        archived: option.archived,
      })),
      {
        label: choice,
        color: nextOptionColor(definition),
        archived: false,
      },
    ];
    setBusy(true);
    setError(undefined);
    try {
      const outcome = await runFieldCommand(
        workspaceId,
        'platform.update_custom_field',
        { fieldId: meta.id, enumValues },
        crypto.randomUUID(),
      );
      if (outcome.status !== 'applied') {
        setError(vi['admin.field_save_error']);
        return;
      }
      const body = listed.safeParse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          body: JSON.stringify({
            queries: [
              {
                name: 'platform.list_custom_fields',
                input: { entity },
              },
            ],
          }),
        }),
      );
      const first = body.success ? body.data.results[0] : undefined;
      const field =
        first?.ok === true
          ? first.data.fields.find((item) => item.id === meta.id)
          : undefined;
      const added = field?.enumValues?.find((option) =>
        sameText(option.label, choice),
      );
      if (!added) {
        setError(vi['admin.field_save_error']);
        return;
      }
      setCreated((list) =>
        list.some((option) => option.value === added.value)
          ? list
          : [...list, added],
      );
      setSelected((list) =>
        list.includes(added.value) || list.length >= MULTI_MAX
          ? list
          : [...list, added.value],
      );
      setSearch('');
      window.dispatchEvent(
        new CustomEvent('workspace-metadata-invalidated', {
          detail: { workspaceId },
        }),
      );
    } catch {
      setError(vi['admin.field_save_error']);
    } finally {
      setBusy(false);
    }
  };

  const move = (step: number) => {
    if (!entries.length) return;
    setActive((value) => {
      const base = Math.min(value, entries.length - 1);
      return (base + step + entries.length) % entries.length;
    });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      save();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    // Enter and arrows belong to the search box and the options; other
    // buttons (Huỷ, Lưu thay đổi, Tạo lựa chọn) keep their own key handling.
    const target = event.target as HTMLElement;
    const inPicker =
      target === searchRef.current || target.getAttribute('role') === 'option';
    if (!inPicker) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const entry = entries[at];
      if (!entry) return;
      if (entry.kind === 'create') void create();
      else toggle(entry.option);
    }
  };

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-label={label}
      className="cell-editor cell-editor-actions multi-select-editor"
      style={box}
      onKeyDown={onKeyDown}
    >
      <input
        ref={searchRef}
        className="input"
        type="text"
        autoComplete="off"
        aria-label={vi['admin.option_search']}
        aria-controls={listId}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
        }}
      />
      {full && (
        <p role="status" style={{ margin: 0, fontSize: 'var(--kb-text-sm)' }}>
          {fill(vi['admin.multi_max'], { max: String(MULTI_MAX) })}
        </p>
      )}
      {error && (
        <p className="cell-editor-error" role="alert">
          {error}
        </p>
      )}
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        aria-multiselectable="true"
        aria-activedescendant={activeId}
        style={{
          display: 'grid',
          gap: 'var(--kb-space-1)',
          maxHeight: '16rem',
          overflowY: 'auto',
        }}
      >
        {entries.map((entry, index) => {
          const id = `${baseId}-item-${String(index)}`;
          if (entry.kind === 'create')
            return (
              <Button
                key={`create-${entry.name}`}
                id={id}
                role="option"
                aria-selected={false}
                tabIndex={-1}
                style={entryStyle(index === at)}
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  void create();
                }}
              >
                {fill(vi['admin.option_create'], { name: entry.name })}
              </Button>
            );
          const option = entry.option;
          const checked = selected.includes(option.value);
          return (
            <Button
              key={option.value}
              id={id}
              role="option"
              aria-selected={checked}
              aria-disabled={option.archived || (full && !checked) || undefined}
              tabIndex={-1}
              style={entryStyle(index === at)}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                setActive(index);
                toggle(option);
              }}
            >
              <span aria-hidden="true">{checked ? '✓' : ' '}</span>
              <span
                className="custom-dot"
                data-color={String(option.color)}
                aria-hidden="true"
              />
              <span>
                {option.archived
                  ? fill(vi['admin.option_archived'], { name: option.label })
                  : option.label}
              </span>
            </Button>
          );
        })}
      </div>
      <div className="cell-editor-buttons">
        <Button onClick={onCancel}>{vi['admin.cancel']}</Button>
        <Button
          tone="primary"
          onClick={() => {
            save();
          }}
        >
          {vi['admin.cell_save']}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
