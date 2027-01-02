import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import {
  AuthLayout,
  Button,
  Input,
  Menu,
  NavIcon,
  WorkspaceIcon,
} from '../../../packages/ui/src/index.js';
import {
  normalizeWorkspaceName,
  workspaceNameError,
  workspaceNameLength,
} from '../../../packages/platform/identity/workspace-name.js';
import type {
  AccountOverview,
  WorkspaceContext,
} from '../../../packages/platform/identity/workspaces.js';
import { vi } from './i18n/vi.js';
import { request, RequestError } from './request.js';
import { MembersPage } from './members.js';
import { HistoryPage } from './history.js';
import { ApplicationsPage } from './applications.js';
import { z } from 'zod';
import {
  adminLabel,
  buildCreateActions,
  CollectionList,
  formatAdminValue,
  type ListMemory,
} from './collection-list.js';
import { dialogHeading, doneMessage, withRunNowEdges } from './form-actions.js';
import { permissionManageFields } from './custom-field.js';
import { acceptsFields, FieldsPage } from './fields-page.js';
import { RecordDetail } from './record-detail.js';
import { QuickViewHost } from './quick-view.js';
import { RecordForm, SavedToast } from './record-form.js';
import { RecordBoard } from './record-board.js';
import {
  workspaceSchemaOutput,
  type WorkspaceSchema,
} from '../../../packages/sdk/src/workspace-schema.js';
import { applicationsSchema } from '../../../packages/sdk/src/applications.js';
const copyTable = vi as Readonly<Partial<Record<string, string>>>;
// C05-309: the signed-in user id from `/api/auth/get-session`; an opaque string.
const sessionUserSchema = z.object({
  user: z
    .object({ id: z.string(), email: z.string().optional() })
    .nullable()
    .optional(),
});
const savedRows = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({ items: z.array(z.record(z.string(), z.unknown())) }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
/**
 * ADR-026 §6.8 C: title of the record a create (without parent) or edit form
 * saved, as its detail page reads it. Undefined when it cannot be read.
 */
async function savedTitle(
  workspaceId: string,
  detail: SchemaModule['views'][number] | undefined,
  id: string,
): Promise<string | undefined> {
  if (!detail?.query || !detail.titleField || !id) return undefined;
  try {
    const result = savedRows.parse(
      await request(`/api/w/${workspaceId}/queries`, {
        method: 'POST',
        body: JSON.stringify({
          queries: [
            {
              name: detail.query,
              input: { ids: [id], include: { refs: true } },
            },
          ],
        }),
      }),
    ).results[0];
    const row = result?.ok ? result.data.items[0] : undefined;
    if (!row) return undefined;
    const column = detail.columns?.find(
      (candidate) => candidate.field === detail.titleField,
    ) ?? { field: detail.titleField, kind: 'text' as const };
    return formatAdminValue(column, row);
  } catch {
    return undefined;
  }
}
const metadataLabel = (key: string) =>
  (vi as Readonly<Partial<Record<string, string>>>)[key] ?? vi['admin.list'];
type SchemaModule = WorkspaceSchema['modules'][number];
/**
 * Views that get a sidebar entry; a board without a list still gets one. An
 * entity with several readable lists (ADR-026 §1: with and without cost) gets
 * one entry, the first list, which is also the one its page opens.
 */
function navigationViews(module: SchemaModule) {
  return module.views.filter(
    (view, index) =>
      (view.kind === 'list' &&
        module.views.findIndex(
          (other) => other.kind === 'list' && other.entity === view.entity,
        ) === index) ||
      (view.kind === 'kanban' &&
        !module.views.some(
          (other) => other.kind === 'list' && other.entity === view.entity,
        )),
  );
}
const viewTarget = (view: SchemaModule['views'][number]) =>
  `collections/${view.entity}${view.kind === 'kanban' ? '/board' : ''}` as const;
/** C05-S14 AC4: same module in the new workspace, else its first module. */
function targetAfterSwitch(schema: WorkspaceSchema, moduleId: string | null) {
  const module =
    schema.modules.find(
      (entry) => entry.id === moduleId && navigationViews(entry).length,
    ) ?? schema.modules.find((entry) => navigationViews(entry).length);
  const view = module ? navigationViews(module)[0] : undefined;
  return view ? viewTarget(view) : ('home' as const);
}
/**
 * Page of a form opened from a record: `/add/<entity>[/<key>]` for a child
 * record (ADR-026 §6.3), `/act/<key>` for an action form with lines (§6.7).
 */
const formPageSuffix = (form: SchemaModule['views'][number]) =>
  form.formMode === 'action'
    ? `/act/${form.form?.key ?? ''}`
    : `/add/${form.entity}${form.form?.key ? `/${form.form.key}` : ''}`;
const t = (
  key: keyof typeof vi,
  values: Record<string, string | number> = {},
) =>
  Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    vi[key],
  );
export function WorkspaceApp({
  children,
  accountButton,
  onExpired,
}: {
  children: ReactNode;
  accountButton: ReactNode;
  onExpired: () => void;
}) {
  const [overview, setOverview] = useState<AccountOverview>();
  const [sessionUserId, setSessionUserId] = useState<string>();
  const [context, setContext] = useState<WorkspaceContext>();
  const [page, setPage] = useState<
    | 'home'
    | 'apps'
    | 'settings'
    | 'members'
    | 'history'
    | 'create'
    | `collections/${string}`
  >('home');
  const [schema, setSchema] = useState<WorkspaceSchema>();
  const listMemories = useRef(new Map<string, ListMemory>());
  // C05-S17: list URL (filters, sort, open panel) to restore after the full page.
  const listReturn = useRef<{ entity: string; search: string } | undefined>(
    undefined,
  );
  const [saved, setSaved] = useState<{
    workspaceId: string;
    runId: string;
    entity: string;
    id: string;
    created: boolean;
    /** Toast sentence; the generic "saved" when absent. */
    text?: string;
  }>();
  const [detailRevision, setDetailRevision] = useState(0);
  // ADR-026 §6.3: the parent a page form was opened from, as its detail page
  // read it: its title, and the row `prefill` reads (K01-P5).
  const parentTitle = useRef<{
    id: string;
    title: string;
    row: Record<string, unknown>;
  }>(undefined);
  const [navigationOpen, setNavigationOpen] = useState(true);
  const metadataRequest = useRef(0);
  async function loadSchema(
    id: string,
    controller: AbortController | null,
  ): Promise<WorkspaceSchema | undefined> {
    const revision = ++metadataRequest.current;
    const response = await request<{
      results: (
        { ok: true; data: WorkspaceSchema } | { ok: false; code: string }
      )[];
    }>(`/api/w/${id}/queries`, {
      method: 'POST',
      body: JSON.stringify({
        queries: [{ name: 'platform.get_workspace_schema', input: {} }],
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    const result = response.results[0];
    if (!result?.ok)
      throw new RequestError(
        result?.code ?? 'query.failed',
        result?.code === 'workspace.forbidden' ? 403 : 400,
      );
    if (
      selected.current === id &&
      metadataRequest.current === revision &&
      activeRequest.current === controller &&
      !controller?.signal.aborted
    ) {
      // ADR-026 §6.8 E: an edge whose form runs at once moves like an edge
      // without form, on the board and in the status cell.
      const parsed = withRunNowEdges(workspaceSchemaOutput.parse(result.data));
      setSchema(parsed);
      return parsed;
    }
    return undefined;
  }
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState('');
  const [removed, setRemoved] = useState<string>();
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [switcher, setSwitcher] = useState(false);
  // Kit line per workspace for the switcher (T11); undefined while unknown.
  const [kits, setKits] = useState<Record<string, string>>({});
  const kitRequests = useRef(new Set<string>());
  async function loadKit(id: string, force = false) {
    if (!force && kitRequests.current.has(id)) return;
    kitRequests.current.add(id);
    try {
      // Plain fetch: `request` re-emits metadata invalidation on 403, which
      // would loop back into this loader.
      const response = await fetch(`/api/w/${id}/applications`);
      if (!response.ok) throw new Error('kit.unavailable');
      const data = applicationsSchema.parse(await response.json());
      const kit = data.kits.find((entry) => entry.installed);
      const label = kit
        ? t('admin.kit_group', { kit: metadataLabel(kit.labelKey) })
        : t('apps.module.not_installed');
      setKits((current) => ({ ...current, [id]: label }));
    } catch {
      // The line stays empty; the switcher still works.
      kitRequests.current.delete(id);
    }
  }
  const closeSwitcher = useCallback(() => {
    setSwitcher(false);
  }, []);
  const activeRequest = useRef<AbortController | null>(null);
  const operationKey = useRef<string | null>(null);
  const selected = useRef<string | null>(null);
  const count = workspaceNameLength(name);
  function handleError(value: unknown) {
    if (value instanceof Error && value.name === 'AbortError') return;
    if (value instanceof RequestError && value.status === 401) {
      onExpired();
      return;
    }
    if (value instanceof RequestError && value.code === 'workspace.removed') {
      setContext(undefined);
      setRemoved(value.workspaceName ?? '');
      return;
    }
    if (value instanceof RequestError && value.status === 403) {
      setForbidden(true);
      return;
    }
    setError(
      t(value instanceof RequestError ? 'common.retry' : 'common.offline'),
    );
  }
  async function handleWorkspaceError(
    value: unknown,
    workspaceId: string,
    controller: AbortController | null,
  ) {
    if (
      selected.current !== workspaceId ||
      activeRequest.current !== controller
    )
      return;
    handleError(value);
    if (!(value instanceof RequestError) || value.status !== 403) return;
    // A denied operation may mean the role changed since this view was opened.
    // Refresh once; an old workspace response must never replace the active one.
    try {
      const refreshed = await request<WorkspaceContext>(
        `/api/w/${workspaceId}/me`,
        {
          ...(controller ? { signal: controller.signal } : {}),
        },
      );
      if (
        selected.current === workspaceId &&
        activeRequest.current === controller &&
        !controller?.signal.aborted
      )
        setContext(refreshed);
    } catch (refreshError) {
      if (
        selected.current === workspaceId &&
        activeRequest.current === controller
      )
        handleError(refreshError);
    }
  }
  async function openWorkspace(
    id: string,
    target:
      | 'home'
      | 'apps'
      | 'settings'
      | 'members'
      | 'history'
      | `collections/${string}` = 'home',
    remember = false,
    // Set when switching workspace: reopen this module id if the new one has it.
    switchFrom?: { moduleId: string | null },
  ) {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    selected.current = id;
    setContext(undefined);
    setSchema(undefined);
    setLoading(true);
    setError('');
    setFieldError('');
    setRemoved(undefined);
    setForbidden(false);
    setNotice('');
    setSwitcher(false);
    try {
      const result = await request<WorkspaceContext>(`/api/w/${id}/me`, {
        signal: controller.signal,
      });
      if (remember)
        await request('/api/me/last-workspace', {
          method: 'PUT',
          body: JSON.stringify({ workspaceId: id }),
          signal: controller.signal,
        });
      if (controller.signal.aborted) return;
      if (remember)
        setOverview((current) =>
          current ? { ...current, lastWorkspaceId: id } : current,
        );
      setContext(result);
      setName(result.workspace.name);
      if (!switchFrom) setPage(target);
      const loaded = await loadSchema(id, controller);
      if (switchFrom) {
        if (selected.current !== id || activeRequest.current !== controller)
          return;
        target = loaded
          ? targetAfterSwitch(loaded, switchFrom.moduleId)
          : 'home';
        setPage(target);
      }
      window.history.replaceState(
        {},
        '',
        (target === 'history' || target === 'apps') &&
          window.location.pathname.startsWith(`/w/${id}/${target}/`)
          ? window.location.pathname
          : `/w/${id}${target === 'home' ? '' : `/${target}`}${
              // C05-S15 T3: a pasted list URL keeps its view, filters and sort.
              target.startsWith('collections/') &&
              window.location.pathname === `/w/${id}/${target}`
                ? window.location.search
                : ''
            }`,
      );
    } catch (value) {
      if (!controller.signal.aborted)
        await handleWorkspaceError(value, id, controller);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  async function initialize() {
    setLoading(true);
    setError('');
    try {
      // C05-309: grid prefs are keyed by the account id, loaded with /api/me
      // before any list mounts so no pref is read or written under the email.
      const [result, session] = await Promise.all([
        request<AccountOverview>('/api/me'),
        request<unknown>('/api/auth/get-session').catch(() => undefined),
      ]);
      const parsedSession = sessionUserSchema.safeParse(session);
      const userId = parsedSession.success
        ? parsedSession.data.user?.id
        : undefined;
      if (userId) setSessionUserId(userId);
      setOverview(result);
      const route =
        /^\/w\/([^/]+)(\/(?:collections\/[^/]+(?:\/new\/[^/]+|\/[^/]+(?:\/edit(?:\/[^/]+)?)?)?|apps|settings|members|history))?(?:\/.*)?$/.exec(
          window.location.pathname,
        );
      const id = route?.[1] ?? result.lastWorkspaceId;
      if (id)
        await openWorkspace(
          id,
          route?.[2]?.startsWith('/collections/')
            ? (route[2].slice(1) as `collections/${string}`)
            : route?.[2] === '/apps'
              ? 'apps'
              : route?.[2] === '/history'
                ? 'history'
                : route?.[2] === '/members'
                  ? 'members'
                  : route?.[2] === '/settings'
                    ? 'settings'
                    : 'home',
        );
      else {
        setPage('create');
        setName('');
        window.history.replaceState({}, '', '/workspaces/new');
      }
    } catch (value) {
      handleError(value);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void initialize();
    return () => {
      activeRequest.current?.abort();
    };
  }, []);
  const currentWorkspace = context?.workspace.id;
  useEffect(() => {
    if (currentWorkspace) void loadKit(currentWorkspace);
  }, [currentWorkspace]);
  useEffect(() => {
    // The saved toast belongs to one workspace and collection; leaving either
    // drops it so undo never targets a run from another context.
    setSaved((current) =>
      current &&
      current.workspaceId === currentWorkspace &&
      (page === `collections/${current.entity}` ||
        page.startsWith(`collections/${current.entity}/`))
        ? current
        : undefined,
    );
  }, [currentWorkspace, page]);
  useEffect(() => {
    const restore = () => {
      const route =
        /^\/w\/([^/]+)\/(collections\/[^/]+(?:\/new\/[^/]+|\/[^/]+(?:\/edit(?:\/[^/]+)?)?)?)$/.exec(
          window.location.pathname,
        );
      if (route?.[1] === selected.current && route[2])
        setPage(route[2] as `collections/${string}`);
    };
    window.addEventListener('popstate', restore);
    return () => {
      window.removeEventListener('popstate', restore);
    };
  }, []);
  useEffect(() => {
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ workspaceId: string }>).detail;
      const controller = activeRequest.current;
      if (selected.current !== detail.workspaceId) return;
      void loadKit(detail.workspaceId, true);
      // Keep the current view mounted while reloading metadata. Its listener
      // refreshes rows for this same event and must not lose that request/state.
      void loadSchema(detail.workspaceId, controller).catch(
        (value: unknown) => {
          if (
            selected.current === detail.workspaceId &&
            activeRequest.current === controller
          )
            handleError(value);
        },
      );
    };
    window.addEventListener('workspace-metadata-invalidated', refresh);
    return () => {
      window.removeEventListener('workspace-metadata-invalidated', refresh);
    };
  }, []);
  function createNew() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
    selected.current = null;
    setSwitcher(false);
    setContext(undefined);
    setPage('create');
    setName('');
    setError('');
    setFieldError('');
    setNotice('');
    operationKey.current = null;
    window.history.replaceState({}, '', '/workspaces/new');
  }
  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    const invalid = workspaceNameError(name);
    if (invalid) {
      setFieldError(t(invalid));
      return;
    }
    if (busy) return;
    setBusy(true);
    setFieldError('');
    setError('');
    setNotice('');
    operationKey.current ??= crypto.randomUUID();
    const workspaceId = context?.workspace.id;
    const workspaceRequest = activeRequest.current;
    try {
      if (page === 'create') {
        const result = await request<{ workspaceId: string }>(
          '/api/workspaces',
          {
            method: 'POST',
            body: JSON.stringify({
              name: normalizeWorkspaceName(name),
              idempotencyKey: operationKey.current,
            }),
          },
        );
        operationKey.current = null;
        const next = await request<AccountOverview>('/api/me');
        setOverview(next);
        await openWorkspace(result.workspaceId);
      } else if (workspaceId) {
        await request(`/api/w/${workspaceId}/commands`, {
          method: 'POST',
          body: JSON.stringify({
            commands: [
              {
                name: 'identity.rename_workspace',
                input: { name: normalizeWorkspaceName(name) },
              },
            ],
            idempotencyKey: operationKey.current,
          }),
        });
        operationKey.current = null;
        // A response from an old workspace cannot update the newly selected view.
        if (selected.current !== workspaceId) return;
        const next = await request<AccountOverview>('/api/me');
        setOverview(next);
        await openWorkspace(workspaceId, 'settings');
        setNotice(t('workspace.settings.saved'));
      }
    } catch (value) {
      if (
        workspaceId &&
        (selected.current !== workspaceId ||
          activeRequest.current !== workspaceRequest)
      )
        return;
      if (
        value instanceof RequestError &&
        value.code.startsWith('workspace.create.error_')
      )
        setFieldError(t(value.code as keyof typeof vi));
      else {
        if (workspaceId)
          await handleWorkspaceError(value, workspaceId, workspaceRequest);
        else handleError(value);
      }
    } finally {
      setBusy(false);
    }
  }
  const can = (key: string) => context?.permissions.includes(key) ?? false;
  const canRename = can('identity.manage_workspace');
  // C05-309: never fall back to the email; no session id means no saved prefs.
  const gridOwner = sessionUserId;
  const field = (creating: boolean) => (
    <div className="field">
      <label htmlFor="workspace-name">
        {t(
          creating
            ? 'workspace.create.name_label'
            : 'workspace.settings.name_label',
        )}
      </label>
      <Input
        id="workspace-name"
        value={name}
        autoFocus={creating}
        placeholder={
          creating ? t('workspace.create.name_placeholder') : undefined
        }
        readOnly={!creating && !canRename}
        disabled={busy}
        aria-invalid={!!fieldError}
        aria-describedby="workspace-name-help workspace-name-error"
        onChange={(event) => {
          setName(event.target.value);
          setFieldError('');
          operationKey.current = null;
        }}
      />
      <div id="workspace-name-help" className="name-hint">
        <span>{t('workspace.name_hint')}</span>
        {count >= 64 && (
          <span className={count > 80 ? 'error' : ''}>
            {t('common.char_count', { count, max: 80 })}
          </span>
        )}
      </div>
      {fieldError && (
        <p id="workspace-name-error" className="error" role="alert">
          {fieldError}
        </p>
      )}
      {!creating && !canRename && (
        <p className="fine">{t('workspace.settings.owner_only')}</p>
      )}
    </div>
  );
  const feedback = (
    <>
      {error && (
        <div role="alert" className="notice">
          <p>{error}</p>
          <Button
            onClick={() => {
              void initialize();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="toast">
          {notice}
        </p>
      )}
      {children}
    </>
  );
  if (page === 'create' && !loading && !removed)
    return (
      <>
        <div className="onboarding-account">{accountButton}</div>
        <AuthLayout>
          <h1>{t('workspace.create.title')}</h1>
          <p className="lead">{t('workspace.create.subtitle')}</p>
          <form
            className="stack"
            noValidate
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            {field(true)}
            <Button
              type="submit"
              tone="primary"
              disabled={busy}
              aria-busy={busy}
            >
              {t(busy ? 'common.loading' : 'workspace.create.submit')}
            </Button>
          </form>
          {overview?.workspaces.length ? (
            <Button
              tone="ghost"
              onClick={() => {
                const id = overview.lastWorkspaceId;
                if (id) void openWorkspace(id);
              }}
            >
              {t('common.later')}
            </Button>
          ) : null}
          {feedback}
        </AuthLayout>
      </>
    );
  return (
    <div className="workspace-app">
      <aside className="workspace-sidebar">
        <div className="workspace-top">
          <Button
            className="workspace-switcher"
            aria-haspopup="menu"
            aria-expanded={switcher}
            aria-label={t('workspace.switcher.label')}
            disabled={busy}
            onClick={() => {
              if (!switcher)
                overview?.workspaces.forEach((workspace) => {
                  void loadKit(workspace.id);
                });
              setSwitcher(!switcher);
            }}
          >
            <span className="workspace-logo" aria-hidden="true">
              {context?.workspace.name.slice(0, 2).toLocaleUpperCase('vi-VN')}
            </span>
            <span className="workspace-switcher-text">
              <span className="workspace-switcher-name">
                {context?.workspace.name ?? t('workspace.switcher.label')}
              </span>
              {currentWorkspace && kits[currentWorkspace] && (
                <span className="workspace-switcher-kit">
                  {kits[currentWorkspace]}
                </span>
              )}
            </span>
            <WorkspaceIcon kind="updown" />
          </Button>
          <div className="workspace-account">{accountButton}</div>
        </div>
        <Button
          className="workspace-navigation-toggle"
          aria-expanded={navigationOpen}
          aria-controls="workspace-navigation"
          onClick={() => {
            setNavigationOpen(!navigationOpen);
          }}
        >
          {t('admin.navigation')}
        </Button>
        <nav
          id="workspace-navigation"
          className={navigationOpen ? '' : 'navigation-collapsed'}
          aria-label={t('commands.nav.label')}
        >
          <Button
            aria-current={page === 'home' ? 'page' : undefined}
            disabled={busy || !context}
            onClick={() => {
              if (context) void openWorkspace(context.workspace.id);
            }}
          >
            <NavIcon name="house" />
            {t('nav.home')}
          </Button>
          {schema?.modules.flatMap((module) =>
            navigationViews(module).map((view) => (
              <Button
                key={view.entity}
                aria-current={
                  page === `collections/${view.entity}` ||
                  page === `collections/${view.entity}/board`
                    ? 'page'
                    : undefined
                }
                disabled={busy || !context}
                onClick={() => {
                  if (context)
                    void openWorkspace(context.workspace.id, viewTarget(view));
                }}
              >
                {module.icon ? (
                  <NavIcon name={module.icon} />
                ) : (
                  <span className="nav-pad" aria-hidden="true" />
                )}
                {metadataLabel(view.labelKey)}
              </Button>
            )),
          )}
          <div className="nav-sep" role="presentation" />
          <Button
            aria-current={page === 'apps' ? 'page' : undefined}
            disabled={busy || !context}
            onClick={() => {
              if (context) void openWorkspace(context.workspace.id, 'apps');
            }}
          >
            <NavIcon name="layout-grid" />
            {t('nav.apps')}
          </Button>
          <Button
            aria-current={page === 'members' ? 'page' : undefined}
            disabled={busy || !context}
            onClick={() => {
              if (context) void openWorkspace(context.workspace.id, 'members');
            }}
          >
            <NavIcon name="users" />
            {t('members.title')}
          </Button>
          {can('commands.view_history') && (
            <Button
              aria-current={page === 'history' ? 'page' : undefined}
              disabled={busy || !context}
              onClick={() => {
                if (context)
                  void openWorkspace(context.workspace.id, 'history');
              }}
            >
              <span className="nav-pad" aria-hidden="true" />
              {t('commands.nav.history')}
            </Button>
          )}
          <Button
            aria-current={page === 'settings' ? 'page' : undefined}
            disabled={busy || !context}
            onClick={() => {
              if (context) void openWorkspace(context.workspace.id, 'settings');
            }}
          >
            <NavIcon name="settings" />
            {t('nav.settings')}
          </Button>
        </nav>
        <div className="sidebar-account">{overview?.email}</div>
      </aside>
      <main className="workspace-content">
        {loading ? (
          <p role="status">{t('common.loading')}</p>
        ) : removed !== undefined ? (
          <div className="empty-workspace">
            <h1>{t('workspace.removed.title', { name: removed })}</h1>
            <p>{t('workspace.removed.body')}</p>
            <Button
              onClick={() => {
                void initialize();
              }}
            >
              {t('workspace.removed.switch')}
            </Button>
          </div>
        ) : forbidden ? (
          <div className="empty-workspace">
            <span className="empty-icon" aria-hidden="true">
              <WorkspaceIcon kind="shield" />
            </span>
            <h1>{t('workspace.forbidden.title')}</h1>
            <p>
              {t('workspace.forbidden.body', {
                name: context?.workspace.name ?? '',
              })}
            </p>
            <Button
              onClick={() => {
                if (context) void openWorkspace(context.workspace.id);
              }}
            >
              {t('workspace.forbidden.home')}
            </Button>
          </div>
        ) : context ? (
          page.startsWith('collections/') ? (
            <section>
              {!schema ? (
                <p role="status">{t('common.loading')}</p>
              ) : (
                (() => {
                  const [entity = '', segment, action, formKey, childKey] = page
                    .slice('collections/'.length)
                    .split('/');
                  // ADR-026 §6.3: `<id>/add/<child entity>[/<key>]` opens a
                  // create form of a child record from its parent's page.
                  const adding = action === 'add' && !!formKey;
                  // ADR-026 §6.7: `<id>/act/<key>` opens an action form with
                  // lines as a page.
                  const actingPage = action === 'act' && !!formKey;
                  // ADR-026 §6.4: `new/<key>` and `<id>/edit/<key>` open a
                  // keyed form; without a key the unkeyed form opens.
                  const creating = segment === 'new' && !formKey;
                  const boarding = segment === 'board' && !action;
                  // C16-S09 (flow C05 T18): `collections/<entity>/fields` is
                  // the data fields page, not a record.
                  const fieldsPage = segment === 'fields' && !action;
                  const recordId =
                    creating || boarding || fieldsPage ? undefined : segment;
                  const module = schema.modules.find(
                    (entry) => entry.id === entity.split('.')[0],
                  );
                  const view = module?.views.find(
                    (entry) => entry.entity === entity && entry.kind === 'list',
                  );
                  const detail = module?.views.find(
                    (entry) =>
                      entry.entity === entity && entry.kind === 'detail',
                  );
                  const kanban = module?.views.find(
                    (entry) =>
                      entry.entity === entity &&
                      entry.kind === 'kanban' &&
                      entry.board !== undefined,
                  );
                  // A form with `parent` only opens from its parent's page.
                  const forms = module?.views.filter(
                    (entry) =>
                      entry.entity === entity &&
                      entry.kind === 'form' &&
                      entry.form !== undefined &&
                      entry.form.parent === undefined,
                  );
                  const pickForm = (mode: string, key: string | undefined) =>
                    forms?.find(
                      (entry) =>
                        entry.formMode === mode && entry.form?.key === key,
                    ) ??
                    (key === undefined
                      ? forms?.find((entry) => entry.formMode === mode)
                      : undefined);
                  const createForm = pickForm(
                    'create',
                    creating ? action : undefined,
                  );
                  const editForm = pickForm(
                    'edit',
                    action === 'edit' ? formKey : undefined,
                  );
                  // ADR-026 §6.3: action forms of this entity, and create forms
                  // of any module whose parent is this entity.
                  const actionForms = (forms ?? []).filter(
                    (entry) => entry.formMode === 'action',
                  );
                  const parentForms = schema.modules.flatMap((candidate) =>
                    candidate.views.filter(
                      (entry) =>
                        entry.kind === 'form' &&
                        entry.formMode === 'create' &&
                        entry.form?.parent?.entity === entity,
                    ),
                  );
                  const actForm = actingPage
                    ? actionForms.find((entry) => entry.form?.key === formKey)
                    : undefined;
                  const addForm = adding
                    ? parentForms.find(
                        (entry) =>
                          entry.entity === formKey &&
                          entry.form?.key === childKey,
                      )
                    : undefined;
                  const navigate = (
                    target: string,
                    id?: string,
                    suffix = '',
                    search = '',
                  ) => {
                    const path =
                      `collections/${target}${id ? `/${encodeURIComponent(id)}` : ''}${suffix}` as const;
                    setPage(path);
                    window.history.pushState(
                      {},
                      '',
                      `/w/${context.workspace.id}/${path}${search}`,
                    );
                    window.scrollTo(0, 0);
                  };
                  // K01-P7: one button per create form without a parent.
                  const createItems = buildCreateActions(forms ?? [], (key) => {
                    navigate(
                      entity,
                      undefined,
                      key === undefined
                        ? '/new'
                        : `/new/${encodeURIComponent(key)}`,
                    );
                  });
                  const stale = () => {
                    const memory = listMemories.current.get(
                      `${context.workspace.id}/${entity}`,
                    );
                    if (memory) memory.stale = true;
                  };
                  const toast = saved?.workspaceId === context.workspace.id &&
                    saved.entity === entity && (
                      <SavedToast
                        key={saved.runId}
                        workspaceId={context.workspace.id}
                        runId={saved.runId}
                        schema={schema}
                        {...(saved.text ? { text: saved.text } : {})}
                        onClose={() => {
                          setSaved(undefined);
                        }}
                        onUndone={() => {
                          stale();
                          if (saved.created) navigate(saved.entity);
                          else setDetailRevision((value) => value + 1);
                        }}
                      />
                    );
                  if (fieldsPage) {
                    // C16-S09: an entity without a list view or without
                    // custom fields has no data fields page.
                    if (!module || !view || !acceptsFields(schema, entity))
                      return (
                        <>
                          <h1>{t('workspace.forbidden.title')}</h1>
                          <p>{t('admin.denied')}</p>
                          <Button
                            onClick={() => {
                              navigate(entity);
                            }}
                          >
                            {t('admin.back')}
                          </Button>
                        </>
                      );
                    return (
                      <FieldsPage
                        key={`${context.workspace.id}/${entity}`}
                        workspaceId={context.workspace.id}
                        entity={entity}
                        schema={schema}
                        canManage={can(permissionManageFields)}
                        onBack={() => {
                          navigate(entity);
                        }}
                      />
                    );
                  }
                  if (actingPage && recordId) {
                    const idInput = actForm?.form?.idInput;
                    if (!actForm || !idInput)
                      return (
                        <>
                          <h1>{t('workspace.forbidden.title')}</h1>
                          <p>{t('admin.denied')}</p>
                          <Button
                            onClick={() => {
                              navigate(entity, recordId);
                            }}
                          >
                            {t('admin.back')}
                          </Button>
                        </>
                      );
                    return (
                      <RecordForm
                        key={`${context.workspace.id}/${page}`}
                        workspaceId={context.workspace.id}
                        view={actForm}
                        schema={schema}
                        fixed={{ [idInput]: recordId }}
                        {...(parentTitle.current?.id === recordId
                          ? {
                              source: {
                                row: parentTitle.current.row,
                                title: parentTitle.current.title,
                              },
                            }
                          : {})}
                        onCancel={() => {
                          navigate(entity, recordId);
                        }}
                        onDenied={() => {
                          setPage(page);
                        }}
                        onOpen={navigate}
                        onSaved={({ runId }) => {
                          stale();
                          setSaved({
                            workspaceId: context.workspace.id,
                            runId,
                            entity,
                            id: recordId,
                            created: false,
                            text:
                              doneMessage(
                                actForm.form?.doneKey,
                                parentTitle.current?.id === recordId
                                  ? parentTitle.current.title
                                  : undefined,
                                copyTable,
                              ) ?? t('admin.saved'),
                          });
                          navigate(entity, recordId);
                        }}
                      />
                    );
                  }
                  if (adding && recordId) {
                    const parentInput = addForm?.form?.parent?.input;
                    if (!addForm || !parentInput)
                      return (
                        <>
                          <h1>{t('workspace.forbidden.title')}</h1>
                          <p>{t('admin.denied')}</p>
                          <Button
                            onClick={() => {
                              navigate(entity, recordId);
                            }}
                          >
                            {t('admin.back')}
                          </Button>
                        </>
                      );
                    return (
                      <RecordForm
                        key={`${context.workspace.id}/${page}`}
                        workspaceId={context.workspace.id}
                        view={addForm}
                        schema={schema}
                        fixed={{ [parentInput]: recordId }}
                        {...(parentTitle.current?.id === recordId
                          ? {
                              source: {
                                row: parentTitle.current.row,
                                title: parentTitle.current.title,
                              },
                            }
                          : {})}
                        onCancel={() => {
                          navigate(entity, recordId);
                        }}
                        onDenied={() => {
                          setPage(page);
                        }}
                        onOpen={navigate}
                        onSaved={({ runId }) => {
                          const title =
                            parentTitle.current?.id === recordId
                              ? parentTitle.current.title
                              : undefined;
                          const done = doneMessage(
                            addForm.form?.doneKey,
                            title,
                            copyTable,
                          );
                          setSaved({
                            workspaceId: context.workspace.id,
                            runId,
                            entity,
                            id: recordId,
                            created: false,
                            ...(done
                              ? { text: done }
                              : title
                                ? {
                                    text: t('admin.parent_done', {
                                      parent: title,
                                    }),
                                  }
                                : {}),
                          });
                          navigate(entity, recordId);
                        }}
                      />
                    );
                  }
                  if (creating || action === 'edit') {
                    const formView = creating ? createForm : editForm;
                    if (!formView)
                      return (
                        <>
                          <h1>{t('workspace.forbidden.title')}</h1>
                          <p>{t('admin.denied')}</p>
                          <Button
                            onClick={() => {
                              navigate(entity);
                            }}
                          >
                            {t('admin.back')}
                          </Button>
                        </>
                      );
                    return (
                      <RecordForm
                        key={`${context.workspace.id}/${page}`}
                        workspaceId={context.workspace.id}
                        view={formView}
                        schema={schema}
                        id={recordId}
                        onCancel={() => {
                          if (recordId) navigate(entity, recordId);
                          else navigate(entity);
                        }}
                        onDenied={() => {
                          setPage(page);
                        }}
                        onOpen={navigate}
                        onSaved={({ id, runId }) => {
                          stale();
                          const workspaceId = context.workspace.id;
                          const toast = (text?: string) => {
                            setSaved({
                              workspaceId,
                              runId,
                              entity,
                              id,
                              created: creating,
                              ...(text ? { text } : {}),
                            });
                          };
                          if (detail) navigate(entity, id);
                          else navigate(entity);
                          // ADR-026 §6.8 C: the saved record's title, read
                          // after leaving the form so it cannot be sent twice.
                          const doneKey = formView.form?.doneKey;
                          if (!doneKey) {
                            toast();
                            return;
                          }
                          void savedTitle(workspaceId, detail, id).then(
                            (title) => {
                              toast(doneMessage(doneKey, title, copyTable));
                            },
                          );
                        }}
                      />
                    );
                  }
                  if (boarding)
                    return kanban ? (
                      <>
                        <RecordBoard
                          icon={module?.icon}
                          key={`${context.workspace.id}/${entity}/board`}
                          workspaceId={context.workspace.id}
                          view={kanban}
                          schema={schema}
                          memories={listMemories.current}
                          onOpen={
                            detail
                              ? (id) => {
                                  navigate(entity, id);
                                }
                              : undefined
                          }
                          createActions={createItems}
                          onList={
                            view
                              ? () => {
                                  navigate(entity);
                                }
                              : undefined
                          }
                          onFields={() => {
                            navigate(entity, undefined, '/fields');
                          }}
                        />
                        {toast}
                      </>
                    ) : (
                      <>
                        <h1>{t('workspace.forbidden.title')}</h1>
                        <p>{t('admin.denied')}</p>
                        <Button
                          onClick={() => {
                            navigate(entity);
                          }}
                        >
                          {t('admin.back')}
                        </Button>
                      </>
                    );
                  if (recordId)
                    return detail ? (
                      <>
                        {/* The toast stays outside QuickViewHost so React keeps
                            the same SavedToast mounted when undo moves between
                            the detail page and the list (C03 undo). */}
                        <QuickViewHost
                          key={`${context.workspace.id}/${entity}/${recordId}/quick`}
                          workspaceId={context.workspace.id}
                          entity={entity}
                          schema={schema}
                          onOpenFull={(target, id) => {
                            navigate(target, id);
                          }}
                          onEdit={(target, id) => {
                            navigate(target, id, '/edit');
                          }}
                          revision={detailRevision}
                          onActed={(_target, id, { runId, text }) => {
                            stale();
                            setSaved({
                              workspaceId: context.workspace.id,
                              runId,
                              entity,
                              id,
                              created: false,
                              text,
                            });
                            setDetailRevision((value) => value + 1);
                          }}
                          onAddPage={(target, id, form, parent) => {
                            parentTitle.current = { id, ...parent };
                            navigate(target, id, formPageSuffix(form));
                          }}
                        >
                          {(_open, _changed, peek) => (
                            <RecordDetail
                              key={`${context.workspace.id}/${entity}/${recordId}/${String(detailRevision)}`}
                              workspaceId={context.workspace.id}
                              id={recordId}
                              view={detail}
                              schema={schema}
                              actions={actionForms}
                              parents={parentForms}
                              onActed={({ runId, text }) => {
                                stale();
                                setSaved({
                                  workspaceId: context.workspace.id,
                                  runId,
                                  entity,
                                  id: recordId,
                                  created: false,
                                  text,
                                });
                                setDetailRevision((value) => value + 1);
                              }}
                              onAddPage={(form, parent) => {
                                parentTitle.current = {
                                  id: recordId,
                                  ...parent,
                                };
                                navigate(
                                  entity,
                                  recordId,
                                  formPageSuffix(form),
                                );
                              }}
                              editView={editForm}
                              onEdit={() => {
                                navigate(entity, recordId, '/edit');
                              }}
                              onBack={() => {
                                // C05-S17 AC3: back to the list as it was left,
                                // with its filters, sort and open panel.
                                const back = listReturn.current;
                                listReturn.current = undefined;
                                navigate(
                                  entity,
                                  undefined,
                                  '',
                                  back?.entity === entity ? back.search : '',
                                );
                              }}
                              onOpen={navigate}
                              onPeek={peek}
                            />
                          )}
                        </QuickViewHost>
                        {toast}
                      </>
                    ) : (
                      <>
                        <h1>{t('admin.missing')}</h1>
                        <Button
                          onClick={() => {
                            navigate(entity);
                          }}
                        >
                          {t('admin.back')}
                        </Button>
                      </>
                    );
                  return view ? (
                    <>
                      <QuickViewHost
                        key={`${context.workspace.id}/${entity}/quick`}
                        workspaceId={context.workspace.id}
                        entity={entity}
                        schema={schema}
                        onOpenFull={(target, id) => {
                          listReturn.current = {
                            entity,
                            search: window.location.search,
                          };
                          navigate(target, id);
                        }}
                        onEdit={(target, id) => {
                          navigate(target, id, '/edit');
                        }}
                        revision={detailRevision}
                        onActed={(_target, id, { runId, text }) => {
                          // The list under the panel reads again with its
                          // filters, sort and scroll (ADR-019 §3).
                          stale();
                          setSaved({
                            workspaceId: context.workspace.id,
                            runId,
                            entity,
                            id,
                            created: false,
                            text,
                          });
                          setDetailRevision((value) => value + 1);
                        }}
                        onAddPage={(target, id, form, parent) => {
                          listReturn.current = {
                            entity,
                            search: window.location.search,
                          };
                          parentTitle.current = { id, ...parent };
                          navigate(target, id, formPageSuffix(form));
                        }}
                      >
                        {(onQuick, changed, peek) => (
                          <CollectionList
                            icon={module?.icon}
                            key={`${context.workspace.id}/${entity}/${String(detailRevision)}/${gridOwner ?? ''}`}
                            workspaceId={context.workspace.id}
                            owner={gridOwner}
                            legacyOwner={overview?.email}
                            extraColumns={detail?.columns}
                            view={view}
                            memories={listMemories.current}
                            schema={schema}
                            editForm={editForm}
                            canManageFields={can(permissionManageFields)}
                            onFields={() => {
                              navigate(entity, undefined, '/fields');
                            }}
                            onOpenRecord={(target, id) => {
                              navigate(target, id);
                            }}
                            onPeek={peek}
                            changed={changed}
                            onOpen={
                              detail
                                ? (id) => {
                                    navigate(entity, id);
                                  }
                                : undefined
                            }
                            createActions={createItems}
                            onQuick={onQuick}
                            renderAction={(action) => (
                              // C05-S19, ADR-026 §6.3: a status edge with a
                              // form opens it with id, target and source set.
                              <RecordForm
                                workspaceId={context.workspace.id}
                                view={action.form}
                                schema={schema}
                                fixed={action.fixed}
                                source={{
                                  row: action.row,
                                  title: action.title,
                                }}
                                dialog={{
                                  ...dialogHeading(
                                    action.form.form,
                                    adminLabel,
                                    action.title,
                                  ),
                                  submit: adminLabel(
                                    action.form.form?.labelKey,
                                  ),
                                }}
                                onCancel={action.onCancel}
                                onOpen={(target, id) => {
                                  navigate(target, id);
                                }}
                                onDenied={action.onCancel}
                                onSaved={({ runId }) => {
                                  action.onSaved(runId);
                                }}
                              />
                            )}
                            onBoard={
                              kanban
                                ? () => {
                                    navigate(entity, 'board');
                                  }
                                : undefined
                            }
                          />
                        )}
                      </QuickViewHost>
                      {toast}
                    </>
                  ) : (
                    <>
                      <h1>
                        {t(
                          module
                            ? 'workspace.forbidden.title'
                            : 'admin.unavailable',
                        )}
                      </h1>
                      {module && <p>{t('admin.denied')}</p>}
                      <Button
                        onClick={() => void openWorkspace(context.workspace.id)}
                      >
                        {t('workspace.forbidden.home')}
                      </Button>
                    </>
                  );
                })()
              )}
            </section>
          ) : page === 'apps' ? (
            <ApplicationsPage
              key={context.workspace.id}
              workspaceId={context.workspace.id}
              workspaceName={context.workspace.name}
              canInstall={can('platform.manage_modules')}
            />
          ) : page === 'history' ? (
            <HistoryPage
              key={context.workspace.id}
              workspaceId={context.workspace.id}
            />
          ) : page === 'members' ? (
            <MembersPage
              key={context.workspace.id}
              workspaceId={context.workspace.id}
              workspaceName={context.workspace.name}
              canManage={can('identity.manage_members')}
              onRoleChanged={async () => {
                const id = context.workspace.id;
                const controller = activeRequest.current;
                const refreshed = await request<WorkspaceContext>(
                  `/api/w/${id}/me`,
                  {
                    ...(controller ? { signal: controller.signal } : {}),
                  },
                );
                if (
                  selected.current === id &&
                  activeRequest.current === controller &&
                  !controller?.signal.aborted
                )
                  setContext(refreshed);
              }}
              onError={(value) => {
                void handleWorkspaceError(
                  value,
                  context.workspace.id,
                  activeRequest.current,
                );
              }}
            />
          ) : page === 'settings' ? (
            <>
              <h1>{t('workspace.settings.title')}</h1>
              <form
                className="workspace-panel stack"
                noValidate
                onSubmit={(event) => {
                  void submit(event);
                }}
              >
                {field(false)}
                {canRename && (
                  <Button
                    tone="primary"
                    type="submit"
                    disabled={busy}
                    aria-busy={busy}
                  >
                    {t(busy ? 'common.loading' : 'workspace.settings.save')}
                  </Button>
                )}
              </form>
            </>
          ) : (
            <>
              <div className="workspace-home-empty">
                <span className="empty-icon" aria-hidden="true">
                  <WorkspaceIcon />
                </span>
                <h1 className="empty-title">
                  {t('workspace.home.empty_title', {
                    name: context.workspace.name,
                  })}
                </h1>
                <p>{t('workspace.home.empty_body_apps')}</p>
                <Button
                  tone="primary"
                  onClick={() =>
                    void openWorkspace(context.workspace.id, 'apps')
                  }
                >
                  {t('workspace.home.open_apps')}
                </Button>
              </div>
            </>
          )
        ) : null}
        {feedback}
      </main>
      {switcher && (
        <Menu label={t('workspace.switcher.label')} onClose={closeSwitcher}>
          <p>{t('workspace.switcher.label')}</p>
          {overview?.workspaces.map((workspace) => (
            <Button
              role="menuitemradio"
              aria-checked={workspace.id === context?.workspace.id}
              key={workspace.id}
              onClick={() => {
                if (workspace.id === context?.workspace.id) {
                  setSwitcher(false);
                  return;
                }
                const current = page.startsWith('collections/')
                  ? (page.split('/')[1]?.split('.')[0] ?? null)
                  : null;
                void openWorkspace(workspace.id, 'home', true, {
                  moduleId: current,
                });
              }}
            >
              <span className="workspace-logo" aria-hidden="true">
                {workspace.name.slice(0, 2).toLocaleUpperCase('vi-VN')}
              </span>
              <span className="workspace-menu-name">
                {workspace.name}
                {kits[workspace.id] && <small>{kits[workspace.id]}</small>}
                <small>{t(`workspace.role.${workspace.role}`)}</small>
              </span>
              {workspace.id === context?.workspace.id && (
                <WorkspaceIcon kind="check" />
              )}
            </Button>
          ))}
          <hr />
          <Button role="menuitem" onClick={createNew}>
            <WorkspaceIcon kind="plus" />
            {t('workspace.switcher.create')}
          </Button>
        </Menu>
      )}
    </div>
  );
}
