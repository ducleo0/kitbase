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
