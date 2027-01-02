// C16-S07 T02: choose records for a Relation cell (flow C05 T27).
// One popover: chosen records first, search below, one save; no "Create".
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../../packages/ui/src/index.js';
import { MULTI_MAX } from './multi-select-editor.js';
import { useRecordChoices, type Choice } from './record-picker.js';
import { vi } from './i18n/vi.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const entryStyle = (active: boolean): CSSProperties => ({
  justifyContent: 'flex-start',
  textAlign: 'left',
  ...(active ? { outline: 'var(--kb-focus-width) solid var(--kb-focus)' } : {}),
});

export function RelationEditor({
  workspaceId,
  source,
  current,
  label,
  error,
  onSave,
  onCancel,
}: {
  workspaceId: string;
  source: { query: string; titleField: string } | undefined;
  /** Chosen records, named from the server refs; a missing ref reads `—`. */
  current: readonly Choice[];
  label: string;
  error?: string | undefined;
  onSave: (choices: Choice[]) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<Choice[]>(() => [...current]);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // The cell or pencil button that opened the editor places the popover.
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
  const denied = !source;
  const { load, retry } = useRecordChoices({
    workspaceId,
    field: { kind: 'ref', label },
    source,
    term: search,
  });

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
      // Keep the whole dialog inside the viewport: the 20-choice state with
      // its limit sentence must still show its save button.
      const maxHeight = Math.max(160, window.innerHeight - top - 8);
      setBox({
        position: 'fixed',
        top,
        left,
        width,
        maxHeight: `${String(maxHeight)}px`,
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

  const listed = load.state === 'ready' ? load.choices : [];
  const candidates = listed.filter(
    (item) => !selected.some((chosen) => chosen.id === item.id),
  );
  const full = selected.length >= MULTI_MAX;
  const entries = [
    ...selected.map((choice) => ({ choice, chosen: true })),
    ...candidates.map((choice) => ({ choice, chosen: false })),
  ];
  useEffect(() => {
    setActive(0);
  }, [search, load.state]);

  const at = entries.length ? Math.min(active, entries.length - 1) : -1;
  const activeId = at >= 0 ? `${baseId}-item-${String(at)}` : undefined;
  const entryAt = at >= 0 ? entries[at] : undefined;

  const save = () => {
    onSave(selected);
  };

  // Bấm ra ngoài lớp là lưu; chưa xem được đích thì không lưu.
  useEffect(() => {
    if (!source) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (root.current?.contains(target)) return;
      if (trigger.current?.contains(target)) return;
      onSave(selected);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [source, selected, onSave]);

  const toggle = (choice: Choice) => {
    setSelected((list) => {
      if (list.some((item) => item.id === choice.id))
        return list.filter((item) => item.id !== choice.id);
      if (list.length >= MULTI_MAX) return list;
      return [...list, choice];
    });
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
    // buttons (Huỷ, Lưu thay đổi, Đóng) keep their own key handling.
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
      if (!entryAt) return;
      if (!entryAt.chosen && full) return;
      toggle(entryAt.choice);
    }
  };

  if (denied)
    return createPortal(
      <div
        ref={root}
        role="dialog"
        aria-label={label}
        className="cell-editor cell-editor-actions multi-select-editor relation-editor"
        style={box}
      >
        <p role="alert">{vi['admin.pick_denied']}</p>
        <div className="cell-editor-buttons">
          <Button onClick={onCancel}>{vi['common.close']}</Button>
        </div>
      </div>,
      document.body,
    );

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-label={label}
      className="cell-editor cell-editor-actions multi-select-editor relation-editor"
      style={box}
      onKeyDown={onKeyDown}
    >
      <input
        ref={searchRef}
        className="input"
        type="text"
        autoComplete="off"
        aria-label={vi['admin.search']}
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
      {load.state === 'loading' && <p role="status">{vi['common.loading']}</p>}
      {load.state === 'error' && (
        <div role="alert">
          <p>{vi['admin.load_error']}</p>
          <Button onClick={retry}>{vi['common.retry']}</Button>
        </div>
      )}
      {load.state === 'denied' && <p role="alert">{vi['admin.pick_denied']}</p>}
      {load.state === 'ready' &&
        candidates.length === 0 &&
        (search.trim() !== '' || selected.length === 0) && (
          <p role="status">{vi['admin.pick_empty']}</p>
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
        {entries.map(({ choice, chosen }, index) => {
          const id = `${baseId}-item-${String(index)}`;
          const blocked = !chosen && full;
          return (
            <Button
              key={choice.id}
              id={id}
              role="option"
              aria-selected={chosen}
              aria-disabled={blocked || undefined}
              tabIndex={-1}
              style={entryStyle(index === at)}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                setActive(index);
                if (!blocked) toggle(choice);
              }}
            >
              <span aria-hidden="true">{chosen ? '✓' : ' '}</span>
              <span className="record-chip">
                <span className="record-mark" aria-hidden="true">
                  {Array.from(choice.label)[0] ?? ''}
                </span>
                <span>{choice.label}</span>
              </span>
            </Button>
          );
        })}
      </div>
      <div className="cell-editor-buttons">
        <Button onClick={onCancel}>{vi['admin.cancel']}</Button>
        <Button tone="primary" onClick={save}>
          {vi['admin.cell_save']}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
