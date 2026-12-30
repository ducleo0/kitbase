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
  type CustomFieldMeta,
} from './custom-field.js';
import { CustomFieldTools, type FieldUi } from './custom-field-form.js';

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

interface FieldMenuItem {
  key: string;
  label: string;
  onPick: () => void;
}

/**
 * The "…" menu of an own active field (flow C05 T18). T03 adds Chuyển lên /
 * Chuyển xuống between Sửa trường and Lưu trữ trường.
 */
function fieldMenuItems(
  field: CustomFieldMeta,
  onUi: (next: FieldUi) => void,
): FieldMenuItem[] {
  return [
    {
      key: 'edit',
      label: vi['admin.field_edit'],
      onPick: () => {
        onUi({ step: 'edit', field, fieldId: field.id });
      },
    },
    {
      key: 'archive',
      label: vi['admin.field_archive'],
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
    void request<unknown>(`/api/w/${workspaceId}/queries`, {
      method: 'POST',
      body: JSON.stringify({
        queries: [{ name: 'platform.list_custom_fields', input: { entity } }],
      }),
      signal: controller.signal,
    })
      .then((response) => {
        const result = listResponse.parse(response).results[0];
        if (!result?.ok) throw new Error('field_list_failed');
        if (!controller.signal.aborted)
          setList({ state: 'ready', fields: result.data.fields });
      })
      .catch(() => {
        if (!controller.signal.aborted) setList({ state: 'error' });
      });
    return () => {
      controller.abort();
    };
  }, [workspaceId, entity, canManage, schema, reload]);
  const activeFields: readonly CustomFieldMeta[] =
    canManage && list.state === 'ready'
      ? list.fields.filter((field) => field.status === 'active')
      : metadata;
  const archivedFields =
    list.state === 'ready'
      ? list.fields.filter((field) => field.status === 'archived')
      : [];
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
          {fieldMenuItems(openMenu, setFieldUi).map((item) => (
            <Button
              key={item.key}
              role="menuitem"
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
    </section>
  );
}
