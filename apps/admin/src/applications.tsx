import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Button } from '../../../packages/ui/src/index.js';
import {
  applicationsSchema,
  type ApplicationKit,
} from '../../../packages/sdk/src/applications.js';
import { vi } from './i18n/vi.js';
import { request, RequestError } from './request.js';

const t = (key: string, args: Record<string, string> = {}) => {
  const text = (vi as Readonly<Record<string, string>>)[key];
  if (text === undefined) throw new Error(`Missing copy: ${key}`);
  return Object.entries(args).reduce<string>(
    (value, [name, replacement]) => value.replaceAll(`{${name}}`, replacement),
    text,
  );
};
const draftSchema = z.object({
  id: z.uuid(),
  status: z.enum(['draft', 'applied', 'discarded', 'superseded', 'expired']),
  createdAt: z.string(),
  expiresAt: z.string(),
  batch: z.object({ source: z.object({ kind: z.string() }) }),
  preview: z.object({
    results: z.array(
      z.object({
        ok: z.boolean(),
        output: z
          .object({
            changed: z.boolean(),
            staffGrants: z.array(z.string()),
            modules: z.array(
              z.object({ moduleId: z.string(), changed: z.boolean() }),
            ),
          })
          .optional(),
      }),
    ),
  }),
});
type Draft = z.infer<typeof draftSchema>;
const applySchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('applied') }),
  z.object({ status: z.literal('needs_reapproval'), changeSet: draftSchema }),
]);
function dateParts(value: string) {
  const date = new Date(value);
  return {
    date: date.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
    time: date.toLocaleTimeString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export function ApplicationsPage({
  workspaceId,
  workspaceName,
  canInstall,
}: {
  workspaceId: string;
  workspaceName: string;
  canInstall: boolean;
}) {
  const [data, setData] = useState<z.infer<typeof applicationsSchema>>();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'load' | 'preview' | 'apply'>();
  const [state, setState] = useState<
    'changed' | 'already' | 'denied' | 'expired' | 'superseded' | 'discarded'
  >();
  const [notice, setNotice] = useState(false);
  const previewKey = useRef<string | undefined>(undefined);
  const base = `/api/w/${workspaceId}`;
  const kit = data?.kits[0];
  const kitName = kit ? t(kit.labelKey) : '';
  const moduleNames = kit?.modules.map((m) => t(m.labelKey)).join(', ') ?? '';
  async function load(signal?: AbortSignal) {
    setError(undefined);
    try {
      setData(
        applicationsSchema.parse(
          await request(`${base}/applications`, signal ? { signal } : {}),
        ),
      );
    } catch (value) {
      if (!(value instanceof Error && value.name === 'AbortError'))
        setError('load');
    }
  }
  async function loadDraft(signal?: AbortSignal) {
    const id = /\/apps\/draft\/([^/]+)/.exec(window.location.pathname)?.[1];
    if (id)
      await request(`${base}/changesets/${id}`, signal ? { signal } : {})
        .then((value) => {
          setDraft(draftSchema.parse(value));
        })
        .catch((value: unknown) => {
          if (!(value instanceof Error && value.name === 'AbortError'))
            setError('load');
        });
  }
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    void loadDraft(controller.signal);
    return () => {
      controller.abort();
    };
    // The workspace key remounts this component on workspace changes.
  }, []);
  function showDraft(value: Draft) {
    setDraft(value);
    window.history.replaceState(
      {},
      '',
      `/w/${workspaceId}/apps/draft/${value.id}`,
    );
  }
  function back() {
    setDraft(undefined);
    setState(undefined);
    setError(undefined);
    window.history.replaceState({}, '', `/w/${workspaceId}/apps`);
    void load();
  }
  async function preview() {
    if (!kit || busy) return;
    setBusy(true);
    setError(undefined);
    previewKey.current ??= crypto.randomUUID();
    try {
      const value = draftSchema.parse(
        await request(`${base}/commands/dry-run`, {
          method: 'POST',
          body: JSON.stringify({
            commands: [
              {
                name: 'platform.install_kit',
                input: { kitId: kit.id, version: kit.version },
              },
            ],
            idempotencyKey: previewKey.current,
          }),
        }),
      );
      previewKey.current = undefined;
      setState(
        value.preview.results[0]?.output?.changed === false
          ? 'already'
          : undefined,
      );
      showDraft(value);
    } catch (value) {
      if (
        value instanceof RequestError &&
        ['workspace.forbidden', 'command.permission_denied'].includes(
          value.code,
        )
      )
        setState('denied');
      else setError('preview');
    } finally {
      setBusy(false);
    }
  }
  async function act(action: 'apply' | 'discard') {
    if (!draft || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const value: unknown = await request(
        `${base}/changesets/${draft.id}/${action}`,
        { method: 'POST', body: '{}' },
      );
      if (action === 'discard') {
        setState('discarded');
        setDraft({ ...draft, status: 'discarded' });
        return;
      }
      const result = applySchema.parse(value);
      if (result.status === 'applied') {
        back();
        setNotice(true);
      } else {
        // The replacement preview was computed from current workspace state.
        // Refresh its before-values rather than reusing the original catalog.
        await load();
        setState(
          result.changeSet.preview.results[0]?.output?.changed === false
            ? 'already'
            : 'changed',
        );
        setDraft(result.changeSet);
      }
    } catch (value) {
      if (value instanceof RequestError) {
        if (
          value.code.includes('permission') ||
          value.code === 'workspace.forbidden'
        )
          setState('denied');
        else if (value.code === 'command.draft_expired') setState('expired');
        else if (value.code === 'command.draft_superseded')
          setState('superseded');
        else if (value.code === 'command.draft_discarded')
          setState('discarded');
        else setError('apply');
      } else setError('apply');
    } finally {
      setBusy(false);
    }
  }
  const actualState =
    state ??
    (draft?.status === 'applied'
      ? 'already'
      : draft && draft.status !== 'draft'
        ? draft.status
        : undefined);
  const denied = !canInstall || actualState === 'denied';
  const terminal = actualState && actualState !== 'denied';
  function moduleList(value: ApplicationKit) {
    return (
      <ul className="apps-modules">
        {value.modules.map((module) => (
          <li key={module.id}>
            <div className="apps-module-head">
              <h3>{t(module.labelKey)}</h3>
              {value.installed && (
                <span
                  className={`apps-badge ${module.status === 'active' ? 'success' : ''}`}
                >
                  {module.status === 'active' ? '✓ ' : '⊘ '}
                  {t(
                    module.status === 'active'
                      ? 'apps.module.enabled'
                      : 'apps.module.disabled',
                  )}
                </span>
              )}
            </div>
            <p>{t(module.summaryKey)}</p>
            <p>
              {t(
                module.staffPermissionKeys.length
                  ? 'apps.module.staff_can'
                  : 'apps.module.staff_none',
                {
                  permissions: module.staffPermissionKeys
                    .map((key) => t(key))
                    .join(' · '),
                },
              )}
            </p>
            {module.status === 'disabled' && (
              <p>
                {t('apps.module.disabled_note', { module: t(module.labelKey) })}
              </p>
            )}
          </li>
        ))}
      </ul>
    );
  }
  const statusCopy: [string, string] =
    actualState === 'changed'
      ? ['commands.draft.changed', 'apps.draft.changed_body']
      : actualState === 'already'
        ? ['apps.error.already_installed', 'apps.error.already_installed_body']
        : actualState === 'superseded'
          ? ['commands.draft.replaced', 'apps.draft.replaced_body']
          : actualState === 'discarded'
            ? ['commands.draft.discarded', 'commands.draft.discarded_body']
            : ['commands.draft.expired', 'apps.draft.expired_body'];
  return (
    <section className="apps-page stack">
      <header>
        <h1>{t(draft ? 'commands.draft.title' : 'apps.title')}</h1>
        <p>
          {t(
            draft
              ? 'commands.draft.lead'
              : kit?.installed
                ? 'apps.lead_installed'
                : 'apps.lead_available',
          )}
        </p>
      </header>
      {error && (
        <div role="alert" className="workspace-panel stack">
          <h2>
            {t(
              error === 'load'
                ? 'apps.load_error'
                : `apps.error.${error === 'apply' ? 'apply' : 'preview'}_offline`,
            )}
          </h2>
          <p>
            {t(
              error === 'load'
                ? 'commands.draft.error_body'
                : `apps.error.${error === 'apply' ? 'apply' : 'preview'}_offline_body`,
            )}
          </p>
          <Button
            disabled={busy}
            onClick={() => {
              if (error === 'load') {
                void load();
                void loadDraft();
              } else if (error === 'apply') void act('apply');
              else void preview();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
      {notice && (
        <div role="status" className="workspace-panel">
          <h2>{t('apps.installed_toast', { kit: kitName })}</h2>
          <p>{t('apps.installed_toast_body', { modules: moduleNames })}</p>
        </div>
      )}
      {!data && !error ? (
        <div role="status" className="workspace-panel">
          {t('common.loading')}
        </div>
      ) : !kit ? (
        data && (
          <div className="workspace-panel">
            <h2>{t('apps.catalog_empty')}</h2>
            <p>{t('apps.catalog_empty_body')}</p>
          </div>
        )
      ) : terminal ? (
        <div className="workspace-panel stack" role="status">
          <h2>{t(statusCopy[0], { kit: kitName })}</h2>
          <p>{t(statusCopy[1])}</p>
          {actualState === 'changed' ? (
            <Button
              onClick={() => {
                if (draft) showDraft(draft);
                setState(undefined);
              }}
            >
              {t('commands.draft.open_new')}
            </Button>
          ) : actualState === 'superseded' ? (
            <Button onClick={() => void preview()} disabled={busy}>
              {t('commands.draft.open_new')}
            </Button>
          ) : (
            <Button onClick={back}>
              {t(
                actualState === 'already' ? 'apps.view_installed' : 'apps.back',
              )}
            </Button>
          )}
        </div>
      ) : draft ? (
        <>
          {denied && (
            <div role="alert" className="workspace-panel">
              <h2>{t('commands.draft.no_permission')}</h2>
              <p>{t('apps.draft.no_permission_body')}</p>
            </div>
          )}
          <div className="apps-warning">
            <h2>{t('commands.external.title')}</h2>
            <p>{t('apps.draft.no_undo_body')}</p>
          </div>
          <article className="workspace-panel apps-card">
            <header>
              <span className="apps-badge">
                {t(
                  denied
                    ? 'commands.draft.pending_other'
                    : 'commands.draft.pending',
                )}
              </span>
              <h2>{t('apps.draft.summary', { kit: kitName })}</h2>
              <p>
                {t(
                  draft.batch.source.kind === 'agent'
                    ? 'commands.history.source_agent'
                    : 'commands.draft.actor',
                )}
              </p>
              <p>{t('commands.draft.created', dateParts(draft.createdAt))}</p>
              <p>{t('commands.draft.expires', dateParts(draft.expiresAt))}</p>
            </header>
            {[
              { label: t('apps.draft.field_kit'), before: '—', after: kitName },
              ...kit.modules.map((m) => ({
                label: t(m.labelKey),
                before: t(
                  m.status === 'not_installed'
                    ? 'apps.module.not_installed'
                    : m.status === 'active'
                      ? 'apps.module.enabled'
                      : 'apps.module.disabled',
                ),
                after: t('apps.module.enabled'),
              })),
              {
                label: t('apps.draft.field_staff'),
                before: '—',
                after: kit.modules
                  .flatMap((m) => m.staffPermissionKeys)
                  .map((key) => t(key))
                  .join(' · '),
              },
            ].map((row) => (
              <div className="apps-diff" key={row.label}>
                <h3>{row.label}</h3>
                <div>
                  <span>{t('commands.draft.before')}</span>
                  <p>{row.before}</p>
                </div>
                <div>
                  <span>{t('commands.draft.after')}</span>
                  <p>{row.after}</p>
                </div>
              </div>
            ))}
          </article>
          <div className="workspace-panel">
            <h3>{t('commands.draft.events')}</h3>
            <p>{t('apps.draft.event', { modules: moduleNames })}</p>
          </div>
          <div className="apps-actions">
            {!denied && (
              <>
                <Button
                  tone="primary"
                  disabled={busy}
                  aria-busy={busy}
                  onClick={() => void act('apply')}
                >
                  {t(busy ? 'commands.draft.applying' : 'apps.draft.approve', {
                    kit: kitName,
                  })}
                </Button>
                <Button disabled={busy} onClick={() => void act('discard')}>
                  {t('commands.draft.discard')}
                </Button>
              </>
            )}
            <Button disabled={busy} onClick={back}>
              {t('commands.draft.later')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <article className="workspace-panel apps-card">
            <header>
              <p>{t('apps.kit.group')}</p>
              <h2>{kitName}</h2>
              <p>{t(kit.summaryKey)}</p>
              {kit.installed && (
                <>
                  <span className="apps-badge success">
                    ✓ {t('apps.kit.installed')}
                  </span>
                  {kit.installedAt && (
                    <p>
                      {t('apps.kit.installed_on', dateParts(kit.installedAt))}
                    </p>
                  )}
                </>
              )}
            </header>
            <p className="apps-group">
              {t(kit.installed ? 'apps.kit.includes' : 'apps.kit.will_add')}
            </p>
            {moduleList(kit)}
            {!kit.installed && !canInstall && (
              <footer>
                {t('apps.kit.owner_only', { name: workspaceName })}
              </footer>
            )}
          </article>
          {!kit.installed && canInstall && (
            <div className="apps-actions">
              <Button
                tone="primary"
                disabled={busy}
                aria-busy={busy}
                onClick={() => void preview()}
              >
                {t(busy ? 'commands.draft.loading' : 'apps.kit.preview')}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
