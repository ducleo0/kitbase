export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data?.error?.code ?? 'http', data?.error?.message ?? `Lỗi ${res.status}`);
  return data as T;
}

export interface Workspace {
  id: string;
  name: string;
  kit: string;
}

export interface DiffEntry {
  table: string;
  rowId: string;
  op: 'INSERT' | 'UPDATE' | 'DELETE';
  before: Record<string, any> | null;
  after: Record<string, any> | null;
}

export interface Changeset {
  id: string;
  status: 'draft' | 'applied' | 'discarded' | 'stale' | 'failed';
  summary: string;
  diff: DiffEntry[];
  has_external: boolean;
  error: string | null;
  created_at: string;
}

export interface AgentReply {
  conversationId: string;
  text: string;
  changesets: Changeset[];
  mode: 'llm' | 'demo';
}

export function api(ws: string) {
  const base = `/api/w/${ws}`;
  return {
    query: <T>(name: string, input: unknown = {}) => req<T>('POST', `${base}/queries/${name}`, input),
    run: (name: string, input: unknown) => req<{ results: unknown[] }>('POST', `${base}/commands`, { commands: [{ name, input }] }),
    registry: () => req<{ kit: { title: string }; agent: 'llm' | 'demo'; commands: { name: string; title: string; external: boolean }[] }>('GET', `${base}/registry`),
    changesets: (status?: string) => req<Changeset[]>('GET', `${base}/changesets${status ? `?status=${status}` : ''}`),
    apply: (id: string) => req<Changeset>('POST', `${base}/changesets/${id}/apply`),
    discard: (id: string) => req<{ ok: true }>('POST', `${base}/changesets/${id}/discard`),
    chat: (message: string, conversationId?: string) => req<AgentReply>('POST', `${base}/agent`, { message, conversationId }),
    messages: (conversationId: string) => req<{ id: number; role: 'user' | 'assistant'; content: { text: string; changesetIds?: string[] } }[]>('GET', `${base}/agent/${conversationId}`),
    activity: () => req<any[]>('GET', `${base}/activity`),
    ghn: (trackingCode: string, status: string) => req<unknown>('POST', `/hooks/ghn/${ws}`, { trackingCode, status }),
  };
}

export type Api = ReturnType<typeof api>;
export const listWorkspaces = () => req<Workspace[]>('GET', '/api/workspaces');
