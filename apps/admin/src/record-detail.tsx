import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Button } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { AdminValue, adminLabel, formatAdminValue } from './collection-list.js';
import { request } from './request.js';
import { vi } from './i18n/vi.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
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
  onBack,
  onOpen,
  onEdit,
  editView,
  embedded = false,
}: {
  workspaceId: string;
  id: string;
  view: View;
  onBack: () => void;
  onOpen: (entity: string, id: string) => void;
  editView?: View | undefined;
  onEdit?: (() => void) | undefined;
  /** C05-S17: shown inside the quick-view panel, no Back button, no page h1. */
  embedded?: boolean | undefined;
}) {
  const [record, setRecord] = useState<Record<string, unknown>>();
  const [related, setRelated] = useState<(Result | undefined)[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [paging, setPaging] = useState<number>();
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
                input: { ids: [id], include: { refs: true } },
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
      setRecord(first.data.items[0]);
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
  }, [workspaceId, id, view, revision]);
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
  const columns = view.columns ?? [];
  const title = columns.find((column) => column.field === view.titleField);
  const status = columns.find((column) => column.kind === 'enum');
  const Heading = embedded ? 'h2' : 'h1';
  return (
    <section className="collection-page record-detail">
      {!embedded && <Button onClick={onBack}>{vi['admin.back']}</Button>}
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
            <Heading>
              {title
                ? formatAdminValue(title, record)
                : view.titleField
                  ? formatAdminValue(
                      { field: view.titleField, kind: 'text' },
                      record,
                    )
                  : vi['admin.detail']}
            </Heading>
            {editView && (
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
              const ref = z
                .record(z.string(), z.object({ hidden: z.boolean() }))
                .safeParse(record.refs);
              const linked =
                column.kind === 'ref' &&
                typeof column.ref === 'string' &&
                typeof value === 'string' &&
                ref.success &&
                ref.data[column.field]?.hidden === false;
              const target = column.ref ?? '';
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
              return (
                <div key={column.field}>
                  <dt>{adminLabel(column.labelKey)}</dt>
                  <dd>
                    {linked ? (
                      <a
                        href={`/w/${workspaceId}/collections/${target}/${encodeURIComponent(value)}`}
                        onClick={(event) => {
                          event.preventDefault();
                          onOpen(target, value);
                        }}
                      >
                        {chip}
                      </a>
                    ) : (column.kind === 'ref' || column.kind === 'member') &&
                      text !== vi['admin.no_access'] &&
                      text !== '—' ? (
                      chip
                    ) : (
                      <AdminValue column={column} row={record} />
                    )}
                    {(column.kind === 'phone' || column.kind === 'email') &&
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
                <ul>
                  {related[index].items.map((row, n) => (
                    <li key={typeof row.id === 'string' ? row.id : n}>
                      <a
                        href={`/w/${workspaceId}/collections/${block.entity}/${typeof row.id === 'string' ? encodeURIComponent(row.id) : ''}`}
                        onClick={(event) => {
                          event.preventDefault();
                          if (typeof row.id === 'string')
                            onOpen(block.entity, row.id);
                        }}
                      >
                        {formatAdminValue(
                          { field: block.titleField, kind: 'text' },
                          row,
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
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
      <p role="status">{notice}</p>
    </section>
  );
}
