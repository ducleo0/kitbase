import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import type { ServerOptions } from 'vite';
import react from '@vitejs/plugin-react';

type Source = Readonly<Record<string, string | undefined>>;
type ReadFile = (path: string) => string;

const readText: ReadFile = (path) => readFileSync(path, 'utf8');

// One private IPv4 address (10/8, 172.16/12, 192.168/16), never a wildcard.
const PRIVATE_IPV4 =
  /^(?:10\.(?:25[0-5]|2[0-4]\d|1?\d?\d)|172\.(?:1[6-9]|2\d|3[01])|192\.168)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){2}$/;

/**
 * Dev server options for the admin app.
 *
 * Default: loopback only, plain http, exactly as before LAN mode existed.
 * LAN mode (`pnpm dev:lan` sets `KITBASE_LAN_HOST` and `KITBASE_LAN_CERT_DIR`):
 * listen on that one address over HTTPS with the self-signed certificate kept
 * outside the repo. A LAN host without a readable certificate is a startup
 * error: the admin never serves plain http outside loopback, because the
 * session cookie would cross the Wi-Fi in clear text.
 */
export function adminServerOptions(
  env: Source,
  readFile: ReadFile = readText,
): ServerOptions {
  const base: ServerOptions = {
    headers: { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' },
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: env.API_PROXY_TARGET ?? 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  };
  const lanHost = env.KITBASE_LAN_HOST;
  if (lanHost === undefined || lanHost === '') return base;
  if (!PRIVATE_IPV4.test(lanHost))
    throw new Error(
      'KITBASE_LAN_HOST must be one private IPv4 address: start LAN mode with `pnpm dev:lan`.',
    );
  const certDir = env.KITBASE_LAN_CERT_DIR;
  if (certDir === undefined || certDir === '')
    throw new Error(
      'KITBASE_LAN_HOST is set but KITBASE_LAN_CERT_DIR is missing: start LAN mode with `pnpm dev:lan`; the admin never serves http outside loopback.',
    );
  let cert: string;
  let key: string;
  try {
    cert = readFile(join(certDir, 'cert.pem'));
    key = readFile(join(certDir, 'key.pem'));
  } catch {
    throw new Error(
      'KITBASE_LAN_HOST is set but the certificate in KITBASE_LAN_CERT_DIR cannot be read: start LAN mode with `pnpm dev:lan`; the admin never serves http outside loopback.',
    );
  }
  return {
    ...base,
    host: lanHost,
    https: { cert, key },
    // Safari may refuse wss to a self-signed origin; reload by hand instead.
    hmr: false,
    ws: false,
  };
}

export default defineConfig({
  plugins: [react()],
  server: adminServerOptions(process.env),
});
