import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Workers share one API, database and 127.0.0.1; the e2e server raises
// Better Auth's per-IP ceilings for that (packages/config/e2e-server.ts).
// 3 is the measured ceiling on the CI runner: 4 pushed slow tests past the
// 30 s test timeout through CPU contention (issue #174).
// E2E_WORKERS=1 reproduces the old serial run when debugging.
const workers = Number(process.env.E2E_WORKERS) || 3;

export default defineConfig({
  testDir: '../../tests/e2e',
  outputDir: '../../test-results',
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers,
  timeout: 30_000,
  // ~2x the measured run incl. both real 60 s OTP cooldown waits (email-login
  // AC8): ~4.5 min with 3 workers, ~6-8 min serial.
  globalTimeout: workers === 1 ? 900_000 : 600_000,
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
