import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig({
  testDir: '../../tests/e2e',
  outputDir: '../../test-results',
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Workers share one API, database and 127.0.0.1; the e2e server raises
  // Better Auth's per-IP ceilings for that (packages/config/e2e-server.ts).
  // E2E_WORKERS=1 reproduces the old serial run when debugging.
  workers: Number(process.env.E2E_WORKERS ?? 4),
  timeout: 30_000,
  globalTimeout: 600_000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5174',
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    {
      name: 'mobile',
      use: {
        viewport: { width: 360, height: 800 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      name: 'API',
      command: 'pnpm exec tsx packages/config/e2e-server.ts',
      cwd: root,
      timeout: 120_000,
      url: 'http://127.0.0.1:3001/healthz',
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      name: 'Admin',
      command: 'pnpm --filter @kitbase/admin dev --port 5174 --strictPort',
      env: { API_PROXY_TARGET: 'http://127.0.0.1:3001' },
      cwd: root,
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
