import { afterEach, expect, it, vi } from 'vitest';
import { request } from '../../apps/admin/src/request.js';

afterEach(() => vi.unstubAllGlobals());
it.each([
  [
    '/api/w/a/queries',
    200,
    { results: [{ ok: false, code: 'query.unavailable' }] },
  ],
  [
    '/api/w/a/queries',
    200,
    { results: [{ ok: false, code: 'workspace.forbidden' }] },
  ],
  ['/api/w/a/commands', 403, { code: 'workspace.forbidden' }],
  ['/api/w/a/changesets/draft/apply', 200, { status: 'applied' }],
] as const)(
  'invalidates workspace metadata after %s status %s',
  async (path, status, body) => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })),
    );
    await request(path, { method: 'POST', body: '{}' }).catch(() => undefined);
    expect(dispatchEvent).toHaveBeenCalledOnce();
    const event = dispatchEvent.mock.calls[0]?.[0] as CustomEvent<{
      workspaceId: string;
    }>;
    expect(event.type).toBe('workspace-metadata-invalidated');
    expect(event.detail.workspaceId).toBe('a');
  },
);
it.each([
  ['/api/w/a/commands/dry-run', 400],
  ['/api/w/a/changesets/draft/apply', 409],
] as const)(
  'invalidates workspace metadata after denied command at %s',
  async (path, status) => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ status: 'rejected', code: 'workspace.forbidden' }),
            { status },
          ),
        ),
    );
    await expect(
      request(path, { method: 'POST', body: '{}' }),
    ).rejects.toMatchObject({ code: 'workspace.forbidden', status });
    expect(dispatchEvent).toHaveBeenCalledOnce();
    const event = dispatchEvent.mock.calls[0]?.[0] as CustomEvent<{
      workspaceId: string;
    }>;
    expect(event.type).toBe('workspace-metadata-invalidated');
    expect(event.detail.workspaceId).toBe('a');
  },
);
it('does not recursively invalidate a denied metadata refresh', async () => {
  const dispatchEvent = vi.fn();
  vi.stubGlobal('window', { dispatchEvent });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [{ ok: false, code: 'workspace.forbidden' }],
        }),
      ),
    ),
  );
  await request('/api/w/a/queries', {
    method: 'POST',
    body: JSON.stringify({
      queries: [{ name: 'platform.get_workspace_schema', input: {} }],
    }),
  });
  expect(dispatchEvent).not.toHaveBeenCalled();
});
