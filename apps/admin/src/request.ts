import { z } from 'zod';

const responseStatus = z.object({
  code: z.string().optional(),
  results: z
    .array(z.object({ ok: z.boolean(), code: z.string().optional() }))
    .optional(),
});
export class RequestError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly workspaceName?: string,
  ) {
    super(code);
  }
}
export async function request<Result>(
  path: string,
  options: RequestInit = {},
): Promise<Result> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...options, headers });
  const body: unknown = await response.json();
  const workspaceId = /^\/api\/w\/([^/]+)\//.exec(path)?.[1];
  const status = responseStatus.safeParse(body);
  const { code, results } = status.success
    ? status.data
    : { code: undefined, results: undefined };
  if (
    workspaceId &&
    (response.status === 403 ||
      [
        'workspace.forbidden',
        'query.not_found',
        'query.unavailable',
        'platform.module_unavailable',
      ].includes(code ?? '') ||
      results?.some(
        (result) =>
          !result.ok &&
          [
            'workspace.forbidden',
            'query.not_found',
            'query.unavailable',
          ].includes(result.code ?? ''),
      ) ||
      (response.ok &&
        options.method === 'POST' &&
        /\/(?:commands|changesets\/[^/]+\/apply)$/.test(path))) &&
    !(
      typeof options.body === 'string' &&
      options.body.includes('platform.get_workspace_schema')
    )
  ) {
    window.dispatchEvent(
      new CustomEvent('workspace-metadata-invalidated', {
        detail: { workspaceId },
      }),
    );
  }
  if (!response.ok) {
    const error = body as { code?: string; name?: string };
    throw new RequestError(
      error.code ?? 'common.retry',
      response.status,
      error.name,
    );
  }
  return body as Result;
}
