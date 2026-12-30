// C16-S09 · Trang Trường dữ liệu của một loại dữ liệu (flow C05 T18, T19):
// nơi xem và quản lý trường ở mọi khổ. Nút "…" của đầu trang danh sách và
// bảng mở trang này; Chủ thêm, sửa và lưu trữ trường bằng CustomFieldTools.
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import {
  Button,
  FieldKindIcon,
  Menu,
  WorkspaceIcon,
} from '../../../packages/ui/src/index.js';
import {
  customFieldListOutput,
  type CustomFieldListItem,
  type WorkspaceSchema,
} from '../../../packages/sdk/src/workspace-schema.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';
import {
  fieldKinds,
  fieldLimit,
  hasOptions,
  moveField,
  placeRejection,
  runFieldCommand,
  type CustomFieldMeta,
} from './custom-field.js';
import { CustomFieldTools, type FieldUi } from './custom-field-form.js';
import { SavedToast } from './saved-toast.js';
import { customFieldCodes } from '../../../packages/platform/fields/definition.js';

type SchemaModule = WorkspaceSchema['modules'][number];
type SchemaView = SchemaModule['views'][number];
type SchemaColumn = NonNullable<SchemaView['columns']>[number];

const copy = vi as Readonly<Partial<Record<string, string>>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
/** Nhãn của một labelKey trong schema, cùng quy tắc với nhãn đầu cột. */
const labelOf = (key: string | undefined) =>
  copy[key ?? ''] ?? vi['admin.list'];

/**
 * ADR-021 §5: a data type accepts custom fields when a module publishes the
 * entity under `customFields` (an empty array still accepts them).
 */
export const acceptsFields = (schema: WorkspaceSchema, entity: string) =>
  schema.modules.some((module) => module.customFields?.[entity] !== undefined);

/** Tên schema của kiểu trường ứng với tên trong copy `admin.kind.*`. */
const kindAlias: Record<string, string> = {
  int: 'number',
  ref: 'relation',
  member: 'relation',
  tel: 'phone',
  textarea: 'longtext',
  choice: 'enum',
  status: 'enum',
  multi: 'multi_select',
  link: 'url',
};

/** Tên kiểu chỉ khi có tên trong `admin.kind.*`; không bao giờ chuỗi kind thô. */
function kindCopy(kind: string): string | undefined {
  const name = kindAlias[kind] ?? kind;
  const item = fieldKinds.find((entry) => entry.kind === name);
  return item ? vi[item.copy] : undefined;
}

const listResponse = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true), data: customFieldListOutput }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});

type ListState =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; fields: CustomFieldListItem[] };

interface ToastState {
  runId: string;
  text: string;
  staleText?: string | undefined;
}

/** `platform.list_custom_fields`: active fields by order, then archived. */
async function loadFieldList(
  workspaceId: string,
  entity: string,
  signal?: AbortSignal,
): Promise<CustomFieldListItem[]> {
  const response = await request<unknown>(`/api/w/${workspaceId}/queries`, {
    method: 'POST',
    body: JSON.stringify({
      queries: [{ name: 'platform.list_custom_fields', input: { entity } }],
    }),
    ...(signal ? { signal } : {}),
  });
  const result = listResponse.parse(response).results[0];
  if (!result?.ok) throw new Error('field_list_failed');
  return result.data.fields;
}

interface FieldMenuItem {
  key: string;
  label: string;
  disabled: boolean;
  onPick: () => void;
}

/**
 * The "…" menu of an own active field (flow C05 T18). C16-S09 T03 adds
 * Chuyển lên / Chuyển xuống between Sửa trường and Lưu trữ trường; a move
 * that has nowhere to go is hidden, not dimmed.
 */
function fieldMenuItems(
  field: CustomFieldMeta,
  onUi: (next: FieldUi) => void,
  move: {
    index: number;
    count: number;
    locked: boolean;
    onMove: (direction: 'up' | 'down') => void;
  },
): FieldMenuItem[] {
  const canUp = move.index > 0;
  const canDown = move.index >= 0 && move.index < move.count - 1;
  return [
    {
      key: 'edit',
      label: vi['admin.field_edit'],
      disabled: false,
      onPick: () => {
        onUi({ step: 'edit', field, fieldId: field.id });
      },
    },
    ...(canUp
      ? [
          {
            key: 'up',
            label: vi['admin.field_move_up'],
            disabled: move.locked,
            onPick: () => {
              move.onMove('up');
            },
          },
        ]
      : []),
    ...(canDown
      ? [
          {
            key: 'down',
            label: vi['admin.field_move_down'],
            disabled: move.locked,
            onPick: () => {
              move.onMove('down');
            },
          },
        ]
      : []),
    {
      key: 'archive',
      label: vi['admin.field_archive'],
      disabled: false,
      onPick: () => {
        onUi({ step: 'archive', field, fieldId: field.id });
      },
    },
  ];
}

/** Kind, personal-data mark and visible options under a field name. */
function FieldSub({ field }: { field: CustomFieldMeta }) {
  const kind = kindCopy(field.kind);
  const options = hasOptions(field.kind)
    ? (field.enumValues ?? []).filter((option) => !option.archived)
    : [];
  return (
    <span className="fields-sub">
      {kind && <span>{kind}</span>}
      {field.pii && <span className="fields-pii">{vi['admin.pii_badge']}</span>}
      {!!options.length && (
        <span>{options.map((option) => option.label).join(', ')}</span>
      )}
    </span>
  );
}

/** Nút "…" đầu trang danh sách và bảng (flow C05 T18), mọi vai. */
export function PageMore({ onFields }: { onFields: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        tone="ghost"
        className="icon"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={vi['admin.page_more']}
        onClick={() => {
          setOpen(true);
        }}
      >
        <span aria-hidden="true">…</span>
      </Button>
      {open && (
        <Menu
          label={vi['admin.page_more']}
          onClose={() => {
            setOpen(false);
          }}
        >
          <Button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onFields();
            }}
          >
            {vi['admin.fields_manage']}
          </Button>
        </Menu>
      )}
    </>
  );
}

export function FieldsPage({
  workspaceId,
  entity,
  schema,
  canManage,
  onBack,
}: {
  workspaceId: string;
  entity: string;
  schema: WorkspaceSchema;
  /** Holds `platform.manage_custom_fields` (the Chủ). */
  canManage: boolean;
  onBack: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const [fieldUi, setFieldUi] = useState<FieldUi>();
  const [openMenu, setOpenMenu] = useState<CustomFieldMeta>();
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<ListState>({ state: 'loading' });
  const [moving, setMoving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [alert, setAlert] = useState<string>();
  const [toast, setToast] = useState<ToastState>();
  // Remounts CustomFieldTools so its own toast/banner never shares the page
  // with this page's toast or alert (one toast at a time).
  const [toolsKey, setToolsKey] = useState(0);
  const [focusKey, setFocusKey] = useState<string>();
  const moreButtons = useRef(new Map<string, HTMLButtonElement>());
  const sending = useRef(false);
  const busy = moving || restoring;
  // Metadata keeps the active fields read-only and is what Nhân viên sees.
  const metadata = schema.modules.flatMap(
    (module) => module.customFields?.[entity] ?? [],
  );
  useEffect(() => {
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ workspaceId: string }>).detail;
      if (detail.workspaceId === workspaceId) setReload((value) => value + 1);
    };
    window.addEventListener('workspace-metadata-invalidated', refresh);
    return () => {
      window.removeEventListener('workspace-metadata-invalidated', refresh);
    };
  }, [workspaceId]);
  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    setList((current) =>
      current.state === 'ready' ? current : { state: 'loading' },
    );
    void loadFieldList(workspaceId, entity, controller.signal)
      .then((fields) => {
        if (!controller.signal.aborted) setList({ state: 'ready', fields });
      })
      .catch(() => {
        if (!controller.signal.aborted) setList({ state: 'error' });
      });
    return () => {
      controller.abort();
    };
  }, [workspaceId, entity, canManage, schema, reload]);
  // Any form or kind list of CustomFieldTools replaces this page's toast.
  useEffect(() => {
    if (fieldUi) setToast(undefined);
  }, [fieldUi]);
  // Focus returns to the "…" button of the moved field once the list is back.
  useEffect(() => {
    if (!focusKey || busy) return;
    const button = moreButtons.current.get(focusKey);
    if (!button) return;
    button.focus();
    setFocusKey(undefined);
  }, [focusKey, busy, list]);
  const activeFields: readonly CustomFieldMeta[] =
    canManage && list.state === 'ready'
      ? list.fields.filter((field) => field.status === 'active')
      : metadata;
  const archivedFields =
    list.state === 'ready'
      ? list.fields.filter((field) => field.status === 'archived')
      : [];
  /** Reads `platform.list_custom_fields` again and settles the state. */
  async function reloadList(): Promise<void> {
    try {
      const fields = await loadFieldList(workspaceId, entity);
      setList({ state: 'ready', fields });
    } catch {
      setList({ state: 'error' });
    }
  }
  const announce = () => {
    window.dispatchEvent(
      new CustomEvent('workspace-metadata-invalidated', {
        detail: { workspaceId },
      }),
    );
  };
  /**
   * T03: one reorder command for the whole shown list (never
   * `update_custom_field.position`). No optimistic update: the order changes
   * only when the fresh list arrives.
   */
  async function moveFieldTo(field: CustomFieldMeta, direction: 'up' | 'down') {
    if (sending.current || busy || fieldUi) return;
    const shown = activeFields.map((item) => item.id);
    const next = moveField(shown, field.id, direction);
    if (!next) return;
    sending.current = true;
    setMoving(true);
    setAlert(undefined);
    setToast(undefined);
    // Drops a CustomFieldTools toast or banner so only one shows at a time.
    setToolsKey((value) => value + 1);
    try {
      const outcome = await runFieldCommand(
        workspaceId,
        'platform.reorder_custom_fields',
        { entity, expectedFieldIds: shown, fieldIds: next },
        crypto.randomUUID(),
      );
      if (outcome.status === 'applied') {
        await reloadList();
        announce();
        setToast({
          runId: outcome.runId,
          text: fill(vi['admin.field_moved'], {
            name: field.label,
            n: String(next.indexOf(field.id) + 1),
          }),
          staleText: fill(vi['admin.field_undo_stale'], {
            name: field.label,
          }),
        });
        setFocusKey(field.key);
      } else if (
        outcome.status === 'rejected' &&
        outcome.codes.includes(customFieldCodes.orderChanged)
      ) {
        // Someone else changed the list: show the latest order, write nothing.
        await reloadList();
        announce();
        setAlert(vi['admin.field_order_changed']);
      } else if (outcome.status === 'session') {
        setAlert(vi['admin.session_error']);
      } else if (
        outcome.status === 'rejected' &&
        outcome.codes.includes('workspace.forbidden')
      ) {
        setAlert(vi['admin.field_owner_only']);
      } else {
        setAlert(fill(vi['admin.field_move_error'], { name: field.label }));
      }
    } finally {
      sending.current = false;
      setMoving(false);
    }
  }
  /** T03 AC5: Khôi phục trường from the archived block, with Hoàn tác. */
  async function restoreField(field: CustomFieldListItem) {
    if (sending.current || busy || fieldUi) return;
    sending.current = true;
    setRestoring(true);
    setAlert(undefined);
    setToast(undefined);
    setToolsKey((value) => value + 1);
    try {
      const outcome = await runFieldCommand(
        workspaceId,
        'platform.restore_custom_field',
        { fieldId: field.id },
        crypto.randomUUID(),
      );
      if (outcome.status === 'applied') {
        await reloadList();
        announce();
        setToast({
          runId: outcome.runId,
          text: fill(vi['admin.field_restored'], { name: field.label }),
        });
      } else if (outcome.status === 'session') {
        setAlert(vi['admin.session_error']);
      } else if (outcome.status === 'rejected') {
        setAlert(placeRejection(outcome.codes).text);
      } else {
        setAlert(placeRejection([]).text);
      }
    } finally {
      sending.current = false;
      setRestoring(false);
    }
  }
  const module = schema.modules.find(
    (entry) => entry.id === entity.split('.')[0],
  );
  const viewOf = (kind: 'list' | 'detail') =>
    module?.views.find(
      (entry) => entry.entity === entity && entry.kind === kind,
    );
  const builtin: SchemaColumn[] = [];
  const seen = new Set<string>();
  for (const column of [
    ...(viewOf('list')?.columns ?? []),
    ...(viewOf('detail')?.columns ?? []),
  ]) {
    if (column.field.startsWith('custom.') || seen.has(column.field)) continue;
    seen.add(column.field);
    builtin.push(column);
  }
  const titleText = fill(vi['admin.fields_title'], {
    entity: labelOf(module?.labelKey),
  });
  const countText = fill(vi['admin.field_count'], {
    count: String(activeFields.length),
    max: String(fieldLimit),
  });
  return (
    <section className="collection-page fields-page">
      <div className="page-bar">
        <Button tone="ghost" onClick={onBack}>
          {vi['admin.back']}
        </Button>
      </div>
      <div className="fields-head">
        <h1 className="fields-title" tabIndex={-1} ref={title}>
          {titleText}
        </h1>
        {canManage && (
          <Button
            tone="primary"
            onClick={() => {
              setFieldUi({ step: 'kind' });
            }}
          >
            <WorkspaceIcon kind="plus" />
            {vi['admin.add_field']}
          </Button>
        )}
      </div>
      {canManage ? (
        <p className="muted">{countText}</p>
      ) : (
        <p className="fields-note">{vi['admin.field_owner_only']}</p>
      )}
      {canManage && alert && (
        <p className="record-banner" role="alert">
          {alert}
        </p>
      )}
      <section className="fields-group">
        <h2>{vi['admin.fields_custom']}</h2>
        {activeFields.length ? (
          <div className="fields-list">
            {activeFields.map((field) => (
              <div
                className="fields-item"
                key={field.key}
                data-field={field.key}
              >
                <FieldKindIcon kind={field.kind} />
                <span className="fields-main">
                  <span className="fields-name">{field.label}</span>
                  <FieldSub field={field} />
                </span>
                {canManage && (
                  <Button
                    tone="ghost"
                    className="icon"
                    ref={(node) => {
                      if (node) moreButtons.current.set(field.key, node);
                      else moreButtons.current.delete(field.key);
                    }}
                    aria-haspopup="menu"
                    aria-expanded={openMenu?.key === field.key}
                    aria-label={fill(vi['admin.field_actions'], {
                      name: field.label,
                    })}
                    onClick={() => {
                      setOpenMenu(field);
                    }}
                  >
                    <span aria-hidden="true">…</span>
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="fields-empty">{vi['admin.fields_empty']}</p>
        )}
      </section>
      <section className="fields-group">
        <h2>{vi['admin.fields_builtin']}</h2>
        <div className="fields-list">
          {builtin.map((column) => {
            const kind = kindCopy(column.kind);
            return (
              <div
                className="fields-item"
                key={column.field}
                data-field={column.field}
              >
                <FieldKindIcon kind={column.kind} />
                <span className="fields-main">
                  <span className="fields-name">
                    {labelOf(column.labelKey)}
                  </span>
                  {kind && <span className="fields-sub">{kind}</span>}
                </span>
              </div>
            );
          })}
        </div>
      </section>
      {canManage && (
        <section className="fields-group">
          <h2>{vi['admin.fields_archived']}</h2>
          {list.state === 'loading' ? (
            <div
              className="collection-placeholder"
              role="status"
              aria-label={vi['common.loading']}
            >
              {[0, 1].map((index) => (
                <div className="collection-skeleton" key={index} />
              ))}
            </div>
          ) : list.state === 'error' ? (
            <div className="fields-error" role="alert">
              <p>{vi['admin.load_error']}</p>
              <Button
                onClick={() => {
                  setReload((value) => value + 1);
                }}
              >
                {vi['common.retry']}
              </Button>
            </div>
          ) : archivedFields.length ? (
            <div className="fields-list">
              {archivedFields.map((field) => (
                <div
                  className="fields-item"
                  key={field.key}
                  data-field={field.key}
                >
                  <FieldKindIcon kind={field.kind} />
                  <span className="fields-main">
                    <span className="fields-name">{field.label}</span>
                    <FieldSub field={field} />
                  </span>
                  <Button
                    tone="ghost"
                    disabled={busy}
                    onClick={() => {
                      void restoreField(field);
                    }}
                  >
                    {vi['admin.field_restore']}
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="fields-empty">{vi['admin.fields_archived_empty']}</p>
          )}
        </section>
      )}
      {canManage && openMenu && (
        <Menu
          label={fill(vi['admin.field_actions'], { name: openMenu.label })}
          onClose={() => {
            setOpenMenu(undefined);
          }}
        >
          {fieldMenuItems(openMenu, setFieldUi, {
            index: activeFields.findIndex((item) => item.key === openMenu.key),
            count: activeFields.length,
            locked: busy,
            onMove: (direction) => {
              void moveFieldTo(openMenu, direction);
            },
          }).map((item) => (
            <Button
              key={item.key}
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpenMenu(undefined);
                item.onPick();
              }}
            >
              {item.label}
            </Button>
          ))}
        </Menu>
      )}
      {canManage && (
        <CustomFieldTools
          key={toolsKey}
          workspaceId={workspaceId}
          entity={entity}
          schema={schema}
          fields={activeFields}
          ui={fieldUi}
          onUi={setFieldUi}
          onCreated={() => {
            // The list reads again on `workspace-metadata-invalidated`.
          }}
          onArchived={() => {
            // The archived block reads again on `workspace-metadata-invalidated`.
          }}
        />
      )}
      {canManage && toast && (
        <SavedToast
          key={toast.runId}
          workspaceId={workspaceId}
          runId={toast.runId}
          schema={schema}
          text={toast.text}
          {...(toast.staleText ? { staleText: toast.staleText } : {})}
          onUndone={() => {
            setAlert(undefined);
            setReload((value) => value + 1);
          }}
          onClose={() => {
            setToast(undefined);
          }}
        />
      )}
    </section>
  );
}
