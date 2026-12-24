import { useEffect, useRef, useState } from 'react';
import { Button, HistoryIcon } from '../../../packages/ui/src/index.js';
import {
  historyDetailSchema,
  historyDraftSchema,
  historyPageSchema,
  type HistoryDetail,
  type HistoryPage,
  type HistoryRun,
  type HistoryDraft,
} from '../../../packages/sdk/src/history.js';
import { request, RequestError } from './request.js';
import { vi } from './i18n/vi.js';

const t = (key: keyof typeof vi) => vi[key];
const date = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
function Diff({ changes }: { changes: HistoryDetail['changes'] }) {
  return (
    <div className="stack">
      {changes.map((change, index) => (
        <section
          className="history-diff"
          key={`${change.row_id}-${String(index)}`}
        >
          <h3>
            <span>{change.table_name}</span>{' '}
            <span className="history-mono">{change.row_id}</span>
          </h3>
          <p>{change.op}</p>
          {Array.from(
            new Set([
              ...Object.keys(change.before ?? {}),
              ...Object.keys(change.after ?? {}),
            ]),
          ).map((field) => (
            <div className="history-field" key={field}>
              <strong>{field}</strong>
              <div>
                <span>{t('commands.draft.before')}</span>
                <del>{JSON.stringify(change.before?.[field] ?? null)}</del>
              </div>
              <div>
                <span>{t('commands.draft.after')}</span>
                <span>{JSON.stringify(change.after?.[field] ?? null)}</span>
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
// Summary sentences come from copy; commands without one use the fallback.
const summaryKeys = new Map<string, keyof typeof vi>([
  ['identity.create_workspace', 'commands.history.workspace_created'],
  ['identity.rename_workspace', 'commands.history.rename_workspace'],
  ['identity.invite_member', 'commands.history.invite_member'],
  ['identity.resend_invitation', 'commands.history.resend_invitation'],
  ['identity.revoke_invitation', 'commands.history.revoke_invitation'],
  ['identity.accept_invitation', 'commands.history.accept_invitation'],
  ['identity.change_member_role', 'commands.history.change_member_role'],
  ['identity.remove_member', 'commands.history.remove_member'],
]);
function summaryText(run: HistoryRun) {
  const key = run.summary.command
    ? summaryKeys.get(run.summary.command)
    : undefined;
  if (!key) return t('commands.history.unknown');
  const text = t(key);
  if (!text.includes('{name}')) return text;
  return run.summary.name
    ? text.replace('{name}', run.summary.name)
    : t('commands.history.unknown');
}
function actorName(run: HistoryRun) {
  return run.actor.kind === 'system'
    ? t('commands.history.actor_system')
    : run.actor.kind === 'agent'
      ? t('commands.history.actor_agent')
      : (run.actor.name ?? t('commands.history.actor_unknown'));
}
const statusKey = (run: HistoryRun) =>
  run.undone_by_run_id
    ? 'commands.history.undone'
    : (`commands.history.${run.status}` as const);
const sourceKey = (run: HistoryRun) =>
  run.source === 'agent'
    ? 'commands.history.source_agent'
    : run.source === 'undo'
      ? 'commands.history.source_undo'
      : 'commands.history.source_admin';
function Meta({ run }: { run: HistoryRun }) {
  return (
    <span className="history-meta">
      <span>{actorName(run)}</span>
      <span>{date(run.started_at)}</span>
      <span>
        {run.source.startsWith('subscriber:') ? run.source : t(sourceKey(run))}
      </span>
      <span className="history-mono">
        {t('commands.history.run').replace('{id}', run.id)}
      </span>
      {run.error_code && (
        <span className="history-mono">
          {t('commands.history.reason_code').replace('{code}', run.error_code)}
        </span>
      )}
    </span>
  );
}
const failed = (run: HistoryRun) =>
  run.status === 'rejected' || run.status === 'failed';
// L1 row: state icon, small state, bold summary, meta, arrow.
function RunRow({ run, onOpen }: { run: HistoryRun; onOpen: () => void }) {
  return (
    <button
      type="button"
      id={`history-${run.id}`}
      className="history-row"
      onClick={onOpen}
      aria-label={`${t('commands.history.view')} ${run.id}`}
    >
      <span className={`history-icon${failed(run) ? ' danger' : ''}`}>
        <HistoryIcon
          kind={
            failed(run) ? 'alert' : run.source === 'undo' ? 'undo' : 'applied'
          }
        />
      </span>
      <span className="history-body">
        <span className="history-state">{t(statusKey(run))}</span>
        <strong className="history-summary">{summaryText(run)}</strong>
        <Meta run={run} />
      </span>
      <span className="history-arrow">
        <HistoryIcon kind="next" />
      </span>
    </button>
  );
}
// L2 header: state badge, bold summary, meta.
function RunHead({ run }: { run: HistoryRun }) {
  return (
    <header className="history-head">
      <span className={`history-badge${failed(run) ? ' danger' : ''}`}>
        <HistoryIcon
          kind={
            failed(run) ? 'alert' : run.undone_by_run_id ? 'undo' : 'applied'
          }
        />
        {t(statusKey(run))}
      </span>
      <h2>{summaryText(run)}</h2>
      <Meta run={run} />
    </header>
  );
}
export function HistoryPage({ workspaceId }: { workspaceId: string }) {
  const [list, setList] = useState<HistoryPage>();
  const listRef = useRef<HistoryPage | undefined>(undefined);
  const [run, setRun] = useState<HistoryDetail>();
  const [draft, setDraft] = useState<HistoryDraft>();
  const [target, setTarget] = useState(
    () => window.location.pathname.split('/history/')[1] ?? '',
  );
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<'error' | 'denied' | 'missing'>();
  const [notice, setNotice] = useState('');
  const [moreError, setMoreError] = useState(false);
  const [retry, setRetry] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | undefined>(undefined);
  const alive = useRef(true);
  const base = `/api/w/${workspaceId}`;
  const failure = (value: unknown) => {
    setError(
      value instanceof RequestError && value.status === 403
        ? 'denied'
        : value instanceof RequestError && value.status === 404
          ? 'missing'
          : 'error',
    );
  };
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    setRun(undefined);
    setDraft(undefined);
    const load = async () => {
      try {
        if (target.startsWith('draft/'))
          setDraft(
            historyDraftSchema.parse(
              await request(`${base}/changesets/${target.slice(6)}`, {
                signal: controller.signal,
              }),
            ),
          );
        else if (target)
          setRun(
            historyDetailSchema.parse(
              await request(`${base}/history/${target}`, {
                signal: controller.signal,
              }),
            ),
          );
        else if (!listRef.current) {
          const page = historyPageSchema.parse(
            await request(`${base}/history`, { signal: controller.signal }),
          );
          listRef.current = page;
          setList(page);
        }
      } catch (value) {
        if (!controller.signal.aborted) failure(value);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          content.current?.focus();
        }
      }
    };
    void load();
    return () => {
      alive.current = false;
      controller.abort();
    };
  }, [base, target, retry]);
  useEffect(() => {
    const id = focusRow.current;
    if (!id) return;
    focusRow.current = undefined;
    document.getElementById(`history-${id}`)?.focus({ preventScroll: true });
  }, [list]);
  useEffect(() => {
    const pop = () => {
      setTarget(window.location.pathname.split('/history/')[1] ?? '');
    };
    window.addEventListener('popstate', pop);
    return () => {
      window.removeEventListener('popstate', pop);
    };
  }, []);
  function open(id = '') {
    window.history.pushState(
      {},
      '',
      `/w/${workspaceId}/history${id ? `/${id}` : ''}`,
    );
    setTarget(id);
    setNotice('');
  }
  async function loadMore() {
    if (!list?.nextCursor || more) return;
    setMore(true);
    setMoreError(false);
    try {
      const page = historyPageSchema.parse(
        await request(
          `${base}/history?cursor=${encodeURIComponent(list.nextCursor)}`,
        ),
      );
      if (!alive.current) return;
      const combined = {
        runs: [...list.runs, ...page.runs],
        nextCursor: page.nextCursor,
      };
      const firstNew = page.runs[0];
      // Focus after React commits the new rows; an animation frame can run
      // before that render and find no row (#59).
      if (!page.nextCursor && firstNew) focusRow.current = firstNew.id;
      listRef.current = combined;
      setList(combined);
      setNotice(t('commands.history.more_done'));
    } catch (value) {
      if (alive.current) {
        if (
          value instanceof RequestError &&
          (value.status === 403 || value.status === 404)
        ) {
          setList(undefined);
          listRef.current = undefined;
          failure(value);
        } else setMoreError(true);
      }
    } finally {
      if (alive.current) setMore(false);
    }
  }
  return (
    <div className="stack history-page" ref={content} tabIndex={-1}>
      <h1>
        {t(
          draft
            ? 'commands.draft.title'
            : target
              ? 'commands.history.detail'
              : 'commands.history.title',
        )}
      </h1>
      <p>{t('commands.history.lead')}</p>
      {target && (
        <Button
          onClick={() => {
            open();
          }}
        >
          {t('commands.history.back')}
        </Button>
      )}
      <p role="status">{notice}</p>
      {loading ? (
        <p role="status">{t('common.loading')}</p>
      ) : error ? (
        <section role="alert">
          <h2>{t(`commands.history.${error}`)}</h2>
          <p>{t(`commands.history.${error}_body`)}</p>
          {error === 'error' && (
            <Button
              onClick={() => {
                setRetry((value) => value + 1);
              }}
            >
              {t('common.retry')}
            </Button>
          )}
        </section>
      ) : draft ? (
        <section className="workspace-panel stack">
          <p className="history-meta">
            <span className="history-mono">{draft.id}</span>
            <span>{draft.status}</span>
          </p>
          <Diff
            changes={draft.preview.changes.map((change) => ({
              table_name: change.table,
              row_id: change.rowId,
              op: change.op,
              before: change.before,
              after: change.after,
            }))}
          />
        </section>
      ) : run ? (
        <section className="history-card stack">
          <RunHead run={run} />
          <h2>{t('commands.history.fields')}</h2>
          <Diff changes={run.changes} />
          {run.changeset_id && (
            <Button
              onClick={() => {
                open(`draft/${run.changeset_id ?? ''}`);
              }}
            >
              {t('commands.history.draft_link')}
            </Button>
          )}
          {run.undo_of_run_id && (
            <Button
              onClick={() => {
                open(run.undo_of_run_id ?? '');
              }}
            >
              {t('commands.undo.original')}
            </Button>
          )}
          {run.undone_by_run_id && (
            <Button
              onClick={() => {
                open(run.undone_by_run_id ?? '');
              }}
            >
              {t('commands.history.view_undo')}
            </Button>
          )}
        </section>
      ) : !list?.runs.length ? (
        <section className="empty-workspace">
          <h2>{t('commands.history.empty')}</h2>
          <p>{t('commands.history.empty_body')}</p>
        </section>
      ) : (
        <>
          <ol className="history-list">
            {list.runs.map((item) => (
              <li key={item.id}>
                <RunRow
                  run={item}
                  onOpen={() => {
                    open(item.id);
                  }}
                />
              </li>
            ))}
          </ol>
          {moreError && <p role="alert">{t('commands.history.error_body')}</p>}
          {list.nextCursor && (
            <Button
              disabled={more}
              aria-busy={more}
              onClick={() => {
                void loadMore();
              }}
            >
              {t(
                more
                  ? 'commands.history.loading_more'
                  : 'commands.history.more',
              )}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
