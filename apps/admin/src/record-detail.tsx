import { useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { Button, Menu } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import {
  AdminValue,
  adminLabel,
  docRefOf,
  formatAdminValue,
} from './collection-list.js';
import { RelatedBlock } from './related-block.js';
import { enumLabelKey } from '../../../packages/platform/registry/enum-label.js';
import {
  customColumn,
  permissionManageFields,
  type CustomFieldMeta,
} from './custom-field.js';
import { CustomValue } from './custom-value.js';
import { flattenCustom } from './custom-values.js';
import { relationRefs } from './relation-refs.js';
import {
  arrangeActions,
  availableFor,
  detailActions,
  dialogHeading,
  doneMessage,
  runsNow,
  withMenuEdit,
  type DetailAction,
} from './form-actions.js';
import { RecordForm, rejectionCopy } from './record-form.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';
import { cellEditing, rowFields } from './cell-edit.js';
import { EditableCell, useWide, type CellProblem } from './cell-editor.js';
import { SavedToast } from './saved-toast.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const copyTable = vi as Readonly<Partial<Record<string, string>>>;
/** C16-S07: one `row.refs[field]` entry, unaffected by other fields' shapes. */
const refsOf = (row: Record<string, unknown>): Record<string, unknown> => {
  const refs = z.record(z.string(), z.unknown()).safeParse(row.refs);
  return refs.success ? refs.data : {};
};
const refEntry = z.object({ hidden: z.boolean() });
const applied = z.object({ status: z.literal('applied'), runId: z.string() });
const rejected = z.object({ status: z.literal('rejected'), code: z.string() });

type View = WorkspaceSchema['modules'][number]['views'][number];
type SchemaColumn = NonNullable<View['columns']>[number];
type Column = SchemaColumn & { label?: string; custom?: CustomFieldMeta };
const rows = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
  nextCursor: z.string().nullable(),
});
const response = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true), data: rows }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
type Result = z.infer<typeof rows>;
export function RecordDetail({
  workspaceId,
  id,
  view,
  schema,
  onBack,
  onOpen,
  onPeek,
  onEdit,
  editView,
  embedded = false,
  actions = [],
  parents = [],
  onActed,
  onAddPage,
  onChanged,
}: {
  workspaceId: string;
  id: string;
  view: View;
  schema?: WorkspaceSchema | undefined;
  onBack: () => void;
  onOpen: (entity: string, id: string) => void;
  /** C16-S07: from 768px a relation chip opens the linked record in a panel. */
  onPeek?: ((entity: string, id: string) => void) | undefined;
  editView?: View | undefined;
  onEdit?: (() => void) | undefined;
  /** C05-S17: shown inside the quick-view panel, no Back button, no page h1. */
  embedded?: boolean | undefined;
  /** ADR-026 §6.3: action forms of this entity the actor may run. */
  actions?: readonly View[] | undefined;
  /** ADR-026 §6.3: create forms of child records whose parent is this entity. */
  parents?: readonly View[] | undefined;
  /** A form saved: the toast text and run to undo. */
  onActed?: ((done: { runId: string; text: string }) => void) | undefined;
  /** A parent or action form with lines opens as a page (components/K01 §1, §8). */
  onAddPage?:
    | ((
        form: View,
        parent: { title: string; row: Record<string, unknown> },
      ) => void)
    | undefined;
  /** C05-S18: a cell was saved or undone here; the list under the panel re-reads its row. */
  onChanged?: (() => void) | undefined;
}) {
  // The record as the button saw it: a metadata reload re-reads the page
  // but must not reset the open form (K01-P4 ca 5).
  const [acting, setActing] = useState<
    DetailAction & { record: Record<string, unknown> }
  >();
  const [menuOpen, setMenuOpen] = useState(false);
  const [record, setRecord] = useState<Record<string, unknown>>();
  const [related, setRelated] = useState<(Result | undefined)[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [paging, setPaging] = useState<number>();
  // ADR-026 §6.8 E: a form that runs at once; its key while it runs, and the
  // banner of a rejection.
  const [running, setRunning] = useState<DetailAction>();
  const [refused, setRefused] = useState<string[]>();
  const runLock = useRef(false);
  const customFields = useMemo(
    () =>
      schema?.modules.flatMap(
        (module) => module.customFields?.[view.entity] ?? [],
      ) ?? [],
    [schema, view.entity],
  );
  const hasCustom = customFields.length > 0;
  const extensions = useMemo(
    () =>
      schema?.modules.flatMap((module) =>
        (module.extends?.[view.entity] ?? []).map((extension) => ({
          moduleId: module.id,
          moduleLabelKey: module.labelKey,
          extension,
        })),
      ) ?? [],
    [schema, view.entity],
  );
  const hasExt = extensions.length > 0;
  // C16-S06 T04: "Tạo lựa chọn" is for the owner (permissionManageFields).
  const [canManageFields, setCanManageFields] = useState(false);
  useEffect(() => {
    if (!hasCustom) return;
    let alive = true;
    void request(`/api/w/${workspaceId}/me`)
      .then((value) => {
        const parsed = z
          .object({ permissions: z.array(z.string()) })
          .safeParse(value);
        if (alive && parsed.success)
          setCanManageFields(
            parsed.data.permissions.includes(permissionManageFields),
          );
      })
      .catch(() => {
        // The create item stays hidden; editing still works.
      });
    return () => {
      alive = false;
    };
  }, [workspaceId, hasCustom]);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError(false);
    setDenied(false);
    setRecord(undefined);
    setRelated([]);
    void (async () => {
      const result = response.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            queries: [
              {
                name: view.query,
                input: {
                  ids: [id],
                  include: {
                    refs: true,
                    ...(hasExt ? { ext: true } : {}),
                    ...(hasCustom ? { custom: true } : {}),
                  },
                },
              },
              ...(view.related ?? []).map((block) => ({
                name: block.query,
                input: {
                  filter: { [block.field]: { eq: id } },
                  ...(block.sort ? { sort: block.sort } : {}),
                  limit: 25,
                  include: { refs: true },
                },
              })),
            ],
          }),
        }),
      );
      if (controller.signal.aborted) return;
      const first = result.results[0];
      if (!first?.ok) {
        if (first?.code === 'workspace.forbidden') {
          setDenied(true);
          return;
        }
        throw new Error('detail.failed');
      }
      setRecord(
        first.data.items[0] ? flattenCustom(first.data.items[0]) : undefined,
      );
      setRelated(
        result.results
          .slice(1)
          .map((entry) => (entry.ok ? entry.data : undefined)),
      );
    })()
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      controller.abort();
    };
  }, [workspaceId, id, view, revision, hasCustom, hasExt]);
  async function more(index: number) {
    const block = view.related?.[index];
    const current = related[index];
    if (!block || !current?.nextCursor) return;
    setPaging(index);
    try {
      const result = response.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          body: JSON.stringify({
            queries: [
              {
                name: block.query,
                input: {
                  filter: { [block.field]: { eq: id } },
                  ...(block.sort ? { sort: block.sort } : {}),
                  cursor: current.nextCursor,
                  limit: 25,
                  include: { refs: true },
                },
              },
            ],
          }),
        }),
      ).results[0];
      if (!result?.ok) throw new Error('detail.failed');
      setRelated((all) =>
        all.map((entry, i) =>
          i === index
            ? {
                ...result.data,
                items: [...current.items, ...result.data.items],
              }
            : entry,
        ),
      );
    } catch {
      setNotice(vi['admin.load_error']);
    } finally {
      setPaging(undefined);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(vi['admin.copied']);
    } catch {
      setNotice(vi['admin.load_error']);
    }
  }
  const columns: Column[] = [
    ...(view.columns ?? []),
    ...customFields.map(customColumn),
  ];
  const title = columns.find((column) => column.field === view.titleField);
  const columnLabel = (column: Column) =>
    column.label ?? adminLabel(column.labelKey);
  const wide = useWide();
  const editing = schema
    ? cellEditing(view, columns, editView, wide)
    : undefined;
  const [problem, setProblem] = useState<CellProblem>();
  const [toast, setToast] = useState<{
    runId: string;
    text: string;
    name: string;
  }>();
  /** ADR-024 §1: after a save, read only this record again. */
  async function reread(shown: Record<string, unknown>) {
    let fresh = shown;
    try {
      const result = response.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          body: JSON.stringify({
            queries: [
              {
                name: view.query,
                input: {
                  ids: [id],
                  include: {
                    refs: true,
                    ...(hasExt ? { ext: true } : {}),
                    ...(hasCustom ? { custom: true } : {}),
                  },
                },
              },
            ],
          }),
        }),
      ).results[0];
      const item = result?.ok ? result.data.items[0] : undefined;
      if (item) fresh = flattenCustom(item);
    } catch {
      // Keep the saved value on screen; opening the page again reads it.
    }
    setRecord(fresh);
    onChanged?.();
  }
  const status = columns.find((column) => column.kind === 'enum');
  const parsedExt = z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .safeParse(record?.ext);
  const extValues = parsedExt.success ? parsedExt.data : undefined;
  const Heading = embedded ? 'h2' : 'h1';
  const titleOf = (row: Record<string, unknown>) =>
    title
      ? formatAdminValue(title, row)
      : view.titleField
        ? formatAdminValue({ field: view.titleField, kind: 'text' }, row)
        : vi['admin.detail'];
  /** `{code}`/`{name}` of a done sentence: the title, never a stand-in. */
  const doneTitle = (row: Record<string, unknown>) =>
    view.titleField ? titleOf(row) : undefined;
  // ADR-026 §6.8 D: an edit form with `placement: 'menu'` sits in "…".
  const editInMenu = editView?.form?.placement === 'menu';
  const order = schema?.modules.flatMap((module) => module.views) ?? [];
  const offered = record
    ? detailActions(
        record,
        withMenuEdit(actions, editInMenu ? editView : undefined, order),
        parents,
      )
    : [];
  const editLink =
    editView !== undefined &&
    !editInMenu &&
    record !== undefined &&
    availableFor(editView.form, record);
  // K01-P5: a danger form is never primary; it closes the "…" menu.
  const { primary, more: others, danger } = arrangeActions(offered);
  const menu = [...others, ...danger];
  const label = (action: DetailAction) =>
    action.view.formMode === 'edit' && !action.view.form?.labelKey
      ? vi['admin.edit']
      : adminLabel(action.view.form?.labelKey);
  const keyOf = (action: DetailAction) =>
    `${action.view.entity}:${action.view.formMode ?? ''}:${action.view.form?.key ?? ''}`;
  /**
   * ADR-026 §6.8 E: no field, no lines, no sentence, no tone: the command
   * runs at once with the fixed inputs. A second press sends nothing.
   */
  async function runNow(action: DetailAction, shown: Record<string, unknown>) {
    const command = action.view.command;
    if (runLock.current || !command) return;
    runLock.current = true;
    setRunning(action);
    setRefused(undefined);
    try {
      let body: unknown;
      try {
        const response = await fetch(`/api/w/${workspaceId}/commands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commands: [{ name: command, input: action.fixed }],
            idempotencyKey: crypto.randomUUID(),
          }),
        });
        body = response.status === 401 ? null : await response.json();
        if (response.status === 401) {
          setProblem({ kind: 'session' });
          return;
        }
      } catch {
        setRefused([vi['admin.save_error']]);
        return;
      }
      const done = applied.safeParse(body);
      if (done.success) {
        window.dispatchEvent(
          new CustomEvent('workspace-metadata-invalidated', {
            detail: { workspaceId },
          }),
        );
        onActed?.({
          runId: done.data.runId,
          text:
            doneMessage(
              action.view.form?.doneKey,
              doneTitle(shown),
              copyTable,
            ) ?? vi['admin.saved'],
        });
        return;
      }
      const refusal = rejected.safeParse(body);
      if (!refusal.success) {
        setRefused([vi['admin.save_error']]);
        return;
      }
      if (refusal.data.code === 'workspace.forbidden')
        window.dispatchEvent(
          new CustomEvent('workspace-metadata-invalidated', {
            detail: { workspaceId },
          }),
        );
      const said =
        refusal.data.code === 'workspace.forbidden'
          ? vi['admin.action_denied']
          : (rejectionCopy(refusal.data.code) ?? vi['admin.save_error']);
      const moved = await conflict(action, shown).catch(() => undefined);
      setRefused(moved ? [said, moved] : [said]);
    } finally {
      runLock.current = false;
      setRunning(undefined);
    }
  }
  function start(action: DetailAction) {
    setMenuOpen(false);
    if (action.view.formMode === 'edit') {
      onEdit?.();
      return;
    }
    if (runsNow(action.view)) {
      if (record) void runNow(action, record);
      return;
    }
    // ADR-026 §6.3, §6.7: a parent or action form with lines is a page.
    const form = action.view.form;
    if (
      (form?.lines || form?.valueLines) &&
      (action.view.formMode === 'create' || action.view.formMode === 'action')
    )
      onAddPage?.(
        action.view,
        record
          ? { title: titleOf(record), row: record }
          : { title: '', row: {} },
      );
    else if (record) setActing({ ...action, record });
  }
  /**
   * ADR-026 §6.3 (ca 5): after a rejection, read the record again; when the
   * state the button depended on moved, say where it went.
   */
  async function conflict(
    action: DetailAction,
    record: Record<string, unknown>,
  ) {
    const form = action.view.form;
    const watched = [
      ...(form?.availableWhen ? [form.availableWhen.field] : []),
      ...(form?.transitions ?? []).map((edge) => edge.field),
    ];
    if (!watched.length || !view.query) return undefined;
    const fresh = response.parse(
      await request(`/api/w/${workspaceId}/queries`, {
        method: 'POST',
        body: JSON.stringify({
          queries: [{ name: view.query, input: { ids: [id] } }],
        }),
      }),
    ).results[0];
    const row = fresh?.ok ? fresh.data.items[0] : undefined;
    const field = watched.find((name) => row && row[name] !== record[name]);
    const column = columns.find((candidate) => candidate.field === field);
    if (!row || !column) return undefined;
    return fill(vi['admin.action_conflict'], {
      name: titleOf(record),
      status: formatAdminValue(column, row),
    });
  }
  return (
    <section className="collection-page record-detail">
      {!embedded && <Button onClick={onBack}>{vi['admin.back']}</Button>}
      {problem && (
        <div className="record-banner" role="alert">
          {problem.kind === 'session' ? (
            <>
              <p>{vi['admin.session_error']}</p>
              <Button
                onClick={() => {
                  window.open('/login', '_blank', 'noopener');
                }}
              >
                {vi['admin.sign_in']}
              </Button>
            </>
          ) : (
            <p>{problem.text}</p>
          )}
        </div>
      )}
      {refused && (
        <div className="record-banner" role="alert">
          {refused.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      )}
      {busy ? (
        <p role="status">{vi['common.loading']}</p>
      ) : denied ? (
        <p role="alert">{vi['admin.denied']}</p>
      ) : error ? (
        <div role="alert">
          <p>{vi['admin.load_error']}</p>
          <Button
            onClick={() => {
              setRevision((value) => value + 1);
            }}
          >
            {vi['common.retry']}
          </Button>
        </div>
      ) : !record ? (
        <Heading>{vi['admin.missing']}</Heading>
      ) : (
        <>
          <header className="record-header">
            <Heading>{titleOf(record)}</Heading>
            {(primary !== undefined || menu.length > 0) && (
              <div className="record-commands">
                {primary && (
                  <Button
                    tone="primary"
                    aria-disabled={running ? true : undefined}
                    onClick={() => {
                      if (!running) start(primary);
                    }}
                  >
                    {running && keyOf(running) === keyOf(primary)
                      ? vi['admin.saving']
                      : label(primary)}
                  </Button>
                )}
                {menu.length > 0 && (
                  <Button
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-disabled={running ? true : undefined}
                    onClick={() => {
                      if (!running) setMenuOpen(true);
                    }}
                  >
                    {running && (!primary || keyOf(running) !== keyOf(primary))
                      ? vi['admin.saving']
                      : vi['admin.page_more']}
                  </Button>
                )}
              </div>
            )}
            {editLink && (
              <a
                className="record-edit"
                href={`/w/${workspaceId}/collections/${view.entity}/${encodeURIComponent(id)}/edit`}
                onClick={(event) => {
                  if (!onEdit) return;
                  event.preventDefault();
                  onEdit();
                }}
              >
                {vi['admin.edit']}
              </a>
            )}
          </header>
          {status && (
            <p className="record-status">
              <span aria-hidden="true">○</span>
              <span>{formatAdminValue(status, record)}</span>
            </p>
          )}
          <dl>
            {columns.map((column) => {
              const value = record[column.field];
              const text = formatAdminValue(column, record);
              const ref = refEntry.safeParse(refsOf(record)[column.field]);
              const linked =
                column.kind === 'ref' &&
                typeof column.ref === 'string' &&
                typeof value === 'string' &&
                ref.success &&
                !ref.data.hidden;
              const docRef =
                column.kind === 'docref'
                  ? docRefOf(record, column.field)
                  : undefined;
              const docEntity = docRef?.entity;
              // ADR-026 §5: open the document's detail page when its entity
              // has a detail view this actor may read.
              const docLinked =
                column.kind === 'docref' &&
                typeof value === 'string' &&
                docRef !== undefined &&
                !docRef.hidden &&
                docEntity !== undefined &&
                (schema?.modules.some((module) =>
                  module.views.some(
                    (candidate) =>
                      candidate.kind === 'detail' &&
                      candidate.entity === docEntity,
                  ),
                ) ??
                  false);
              const target = column.ref ?? '';
              // C16-S07: Relation chips open the linked record when its detail
              // view is in the schema (wide: the panel; narrow: the page).
              const relationTarget =
                column.custom?.kind === 'relation' && column.custom.target
                  ? column.custom.target
                  : undefined;
              const relationLinked =
                relationTarget !== undefined &&
                (schema?.modules.some((module) =>
                  module.views.some(
                    (candidate) =>
                      candidate.kind === 'detail' &&
                      candidate.entity === relationTarget,
                  ),
                ) ??
                  false);
              const relationOpen = relationLinked
                ? (relationId: string) => {
                    if (wide && onPeek) onPeek(relationTarget, relationId);
                    else onOpen(relationTarget, relationId);
                  }
                : undefined;
              const relationHref = relationLinked
                ? (relationId: string) =>
                    `/w/${workspaceId}/collections/${relationTarget}/${encodeURIComponent(relationId)}`
                : undefined;
              const chip = (
                <span className="record-chip">
                  <span
                    aria-hidden="true"
                    className={`record-mark ${column.kind}`}
                  >
                    {text[0]?.toLocaleUpperCase('vi')}
                  </span>
                  <span>{text}</span>
                </span>
              );
              // ADR-026 §6.8 D: outside `availableWhen` the values are read-only.
              const field = rowFields(editing, record)?.get(column.field);
              const show = (row: Record<string, unknown>) => {
                if (column.custom)
                  return (
                    <CustomValue
                      panel
                      meta={column.custom}
                      value={row[column.field]}
                      refs={relationRefs(row, column.field)}
                      {...(relationOpen
                        ? { onOpenRelation: relationOpen }
                        : {})}
                      {...(relationHref ? { hrefFor: relationHref } : {})}
                    />
                  );
                const shown = formatAdminValue(column, row);
                return (column.kind === 'ref' || column.kind === 'member') &&
                  shown !== vi['admin.no_access'] &&
                  shown !== '—' ? (
                  <span className="record-chip">
                    <span
                      aria-hidden="true"
                      className={`record-mark ${column.kind}`}
                    >
                      {shown[0]?.toLocaleUpperCase('vi')}
                    </span>
                    <span>{shown}</span>
                  </span>
                ) : (
                  <AdminValue column={column} row={row} />
                );
              };
              return (
                <div key={column.field}>
                  <dt>{columnLabel(column)}</dt>
                  <dd>
                    {field && editing && schema ? (
                      <>
                        <EditableCell
                          panel
                          workspaceId={workspaceId}
                          schema={schema}
                          editing={editing}
                          field={field}
                          row={record}
                          label={columnLabel(column)}
                          text={text}
                          canCreate={canManageFields}
                          render={show}
                          onSaved={async (runId, shown) => {
                            setProblem(undefined);
                            await reread(shown);
                            setToast({
                              runId,
                              text: fill(vi['admin.cell_saved'], {
                                field: columnLabel(column),
                                name: titleOf(shown),
                              }),
                              name: titleOf(shown),
                            });
                          }}
                          onProblem={setProblem}
                          onOpen={onOpen}
                        />
                        {linked && (
                          <a
                            className="record-open-ref"
                            href={`/w/${workspaceId}/collections/${target}/${encodeURIComponent(value)}`}
                            onClick={(event) => {
                              event.preventDefault();
                              onOpen(target, value);
                            }}
                          >
                            {fill(vi['admin.open_reference'], { name: text })}
                          </a>
                        )}
                      </>
                    ) : linked ? (
                      <a
                        href={`/w/${workspaceId}/collections/${target}/${encodeURIComponent(value)}`}
                        onClick={(event) => {
                          event.preventDefault();
                          onOpen(target, value);
                        }}
                      >
                        {chip}
                      </a>
                    ) : !column.custom &&
                      (column.kind === 'ref' || column.kind === 'member') &&
                      text !== vi['admin.no_access'] &&
                      text !== '—' ? (
                      chip
                    ) : !column.custom && column.kind === 'docref' ? (
                      docLinked ? (
                        <a
                          className="mono"
                          href={`/w/${workspaceId}/collections/${docRef.entity}/${encodeURIComponent(docRef.id)}`}
                          onClick={(event) => {
                            event.preventDefault();
                            onOpen(docRef.entity, docRef.id);
                          }}
                        >
                          {text}
                        </a>
                      ) : (
                        <AdminValue column={column} row={record} />
                      )
                    ) : column.custom ? (
                      <CustomValue
                        panel
                        meta={column.custom}
                        value={record[column.field]}
                        refs={relationRefs(record, column.field)}
                        {...(relationOpen
                          ? { onOpenRelation: relationOpen }
                          : {})}
                        {...(relationHref ? { hrefFor: relationHref } : {})}
                      />
                    ) : (
                      <AdminValue column={column} row={record} />
                    )}
                    {!column.custom &&
                      (column.kind === 'phone' || column.kind === 'email') &&
                      typeof value === 'string' &&
                      value && (
                        <div className="record-actions">
                          <a
                            href={
                              column.kind === 'phone'
                                ? `tel:${value.replace(/[^+\d]/g, '')}`
                                : `mailto:${value}`
                            }
                          >
                            {
                              vi[
                                column.kind === 'phone'
                                  ? 'admin.call'
                                  : 'admin.email'
                              ]
                            }
                          </a>
                          <Button onClick={() => void copy(value)}>
                            {vi['admin.copy']}
                          </Button>
                        </div>
                      )}
                  </dd>
                </div>
              );
            })}
          </dl>
          {extensions.map(({ moduleId, moduleLabelKey, extension }) => {
            const values = extValues?.[extension.namespace];
            if (!values) return null;
            const tableEntity = `${moduleId}.${extension.table}`;
            return (
              <section
                key={`${moduleId}:${extension.namespace}`}
                aria-label={adminLabel(moduleLabelKey)}
              >
                <h2>{adminLabel(moduleLabelKey)}</h2>
                <dl>
                  {extension.fields.map((field) => {
                    const column: Column = {
                      field: field.field,
                      kind: field.kind,
                      ...(field.labelKey ? { labelKey: field.labelKey } : {}),
                      ...(field.enumValues
                        ? {
                            enumLabels: Object.fromEntries(
                              field.enumValues.map((value) => [
                                value,
                                enumLabelKey(tableEntity, field.field, value),
                              ]),
                            ),
                          }
                        : {}),
                    };
                    return (
                      <div key={field.field}>
                        <dt>
                          {field.labelKey
                            ? adminLabel(field.labelKey)
                            : field.field}
                        </dt>
                        <dd>
                          <AdminValue column={column} row={values} />
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            );
          })}
          {(view.related ?? []).map((block, index) => (
            <section key={block.entity} aria-label={adminLabel(block.labelKey)}>
              <h2>
                {vi['admin.related']}: {adminLabel(block.labelKey)}
              </h2>
              {!related[index] ? (
                <p role="alert">{vi['admin.load_error']}</p>
              ) : related[index].items.length === 0 ? (
                <p>{vi['admin.related_empty']}</p>
              ) : (
                <RelatedBlock
                  block={block}
                  rows={related[index].items}
                  workspaceId={workspaceId}
                  onOpen={onOpen}
                />
              )}
              {related[index]?.nextCursor && (
                <Button
                  disabled={paging !== undefined}
                  onClick={() => void more(index)}
                >
                  {vi['admin.more']}
                </Button>
              )}
            </section>
          ))}
        </>
      )}
      {menuOpen && (
        <Menu
          label={vi['admin.page_more']}
          onClose={() => {
            setMenuOpen(false);
          }}
        >
          {others.map((action) => (
            <Button
              key={keyOf(action)}
              role="menuitem"
              onClick={() => {
                start(action);
              }}
            >
              {label(action)}
            </Button>
          ))}
          {others.length > 0 && danger.length > 0 && (
            <hr className="menu-separator" />
          )}
          {danger.map((action) => (
            <Button
              key={keyOf(action)}
              role="menuitem"
              className="menu-danger"
              onClick={() => {
                start(action);
              }}
            >
              {label(action)}
            </Button>
          ))}
        </Menu>
      )}
      {acting && schema && (
        <RecordForm
          workspaceId={workspaceId}
          view={acting.view}
          schema={schema}
          fixed={acting.fixed}
          source={{ row: acting.record, title: titleOf(acting.record) }}
          dialog={{
            ...dialogHeading(
              acting.view.form,
              adminLabel,
              titleOf(acting.record),
            ),
            submit: label(acting),
            conflict: () => conflict(acting, acting.record),
          }}
          onCancel={() => {
            setActing(undefined);
          }}
          onOpen={onOpen}
          onDenied={() => {
            setActing(undefined);
          }}
          onSaved={({ runId }) => {
            const parent = acting.view.formMode === 'create';
            setActing(undefined);
            onActed?.({
              runId,
              // ADR-026 §6.8 C: the form's own sentence with the source title.
              text:
                doneMessage(
                  acting.view.form?.doneKey,
                  doneTitle(acting.record),
                  copyTable,
                ) ??
                (parent
                  ? fill(vi['admin.parent_done'], {
                      parent: titleOf(acting.record),
                    })
                  : vi['admin.saved']),
            });
          }}
        />
      )}
      <p role="status">{notice}</p>
      {toast && schema && (
        <SavedToast
          key={toast.runId}
          workspaceId={workspaceId}
          runId={toast.runId}
          schema={schema}
          text={toast.text}
          staleText={fill(vi['admin.undo_stale'], { name: toast.name })}
          invalidate={false}
          onClose={() => {
            setToast(undefined);
          }}
          onUndone={() => {
            if (record) void reread(record);
          }}
        />
      )}
    </section>
  );
}
