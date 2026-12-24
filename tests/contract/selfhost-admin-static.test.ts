import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createAuth } from '../../packages/platform/auth/index.js';
import { Kysely, PostgresDialect } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';

// C15-S02 / ADR-022 §1: in production the API serves the built admin from the
// same origin; API routes keep answering first.
const root = mkdtempSync(join(tmpdir(), 'kitbase-admin-'));
mkdirSync(join(root, 'assets'));
writeFileSync(join(root, 'index.html'), '<!doctype html><div id="root"></div>');
writeFileSync(join(root, 'assets', 'index-abc123.js'), 'console.log(1)');
writeFileSync(join(root, 'favicon.svg'), '<svg/>');
writeFileSync(join(tmpdir(), 'kitbase-outside.txt'), 'outside');

const origin = 'https://kitbase.example.vn';
const secret = 'admin-static-test-secret-at-least-32-chars';
// The auth handler is never reached by these requests; the pool never connects.
const auth = createAuth({
  database: new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: createPool('postgres://u:p@127.0.0.1:1/x'),
    }),
  }),
  origin,
  secret,
  mailer: { send: () => Promise.resolve() },
});
const app = createApp({ auth, origin, secret, adminRoot: root });

describe('admin static files (production)', () => {
  it('serves index.html for the root and for client-side routes, never cached', async () => {
    for (const path of ['/', '/login', '/w/123/contacts?x=1']) {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('text/html');
      expect(response.headers.get('Cache-Control')).toBe('no-cache');
      expect(await response.text()).toContain('<div id="root">');
    }
  });

  it('caches hashed assets for a year and other files not at all', async () => {
    const asset = await app.request('/assets/index-abc123.js');
    expect(asset.status).toBe(200);
    expect(asset.headers.get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(await asset.text()).toBe('console.log(1)');
    const icon = await app.request('/favicon.svg');
    expect(icon.headers.get('Cache-Control')).toBe('no-cache');
    expect(icon.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const missing = await app.request('/assets/index-gone.js');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('Cache-Control')).toBe('no-store');
  });

  it('keeps /healthz and /api/* on the API, unknown API paths are 404 not the shell', async () => {
    expect(await (await app.request('/healthz')).json()).toEqual({
      status: 'ok',
    });
    const unknown = await app.request('/api/nope');
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).not.toContain('<div id="root">');
    const auth = await app.request('/api/auth/unknown');
    expect(await auth.json()).toEqual({ code: 'NOT_FOUND' });
  });

  it('does not serve files outside the admin directory', async () => {
    for (const path of [
      '/../kitbase-outside.txt',
      '/%2e%2e/kitbase-outside.txt',
      '/assets/..%2f..%2fkitbase-outside.txt',
    ]) {
      const response = await app.request(path);
      expect(await response.text()).not.toBe('outside');
    }
  });

  it('is off unless an admin directory is given (dev keeps Vite)', async () => {
    const dev = createApp({ auth, origin, secret });
    expect((await dev.request('/login')).status).toBe(404);
  });
});
