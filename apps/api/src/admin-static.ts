import { serveStatic } from '@hono/node-server/serve-static';
import type { MiddlewareHandler } from 'hono';

/**
 * Production only (ADR-022 §1, ADR-001): the API serves the built admin from
 * the same origin. Every path outside `/api/*` and `/healthz` is a file from
 * `root`, otherwise `index.html` so client-side routes such as `/login` load.
 * Hashed bundles under `/assets/` are cached for a year and a missing one is a
 * plain 404 (never the HTML shell under a year-long cache); everything else,
 * `index.html` first, is revalidated on every load so a new release shows at
 * once.
 */
export function adminStaticHandlers(
  root: string,
): [MiddlewareHandler, MiddlewareHandler] {
  const files = serveStatic({ root });
  const shell = serveStatic({ root, path: 'index.html' });
  const isApi = (path: string) =>
    path === '/api' || path.startsWith('/api/') || path === '/healthz';
  const isAsset = (path: string) => path.startsWith('/assets/');
  const file: MiddlewareHandler = async (context, next) => {
    const path = context.req.path;
    if (isApi(path)) return next();
    context.header('Referrer-Policy', 'no-referrer');
    context.header('X-Content-Type-Options', 'nosniff');
    context.header(
      'Cache-Control',
      isAsset(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    return files(context, next);
  };
  const fallback: MiddlewareHandler = async (context, next) => {
    const path = context.req.path;
    if (isApi(path)) return next();
    if (isAsset(path)) {
      context.header('Cache-Control', 'no-store');
      return context.text('Not Found', 404);
    }
    return shell(context, next);
  };
  // Hono routes HEAD to GET handlers, so one GET registration covers both.
  return [file, fallback];
}
