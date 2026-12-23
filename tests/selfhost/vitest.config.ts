import { defineConfig } from 'vitest/config';
import base from '../../packages/config/vitest.config.js';

// Runs only from infra/selfhost/smoke.sh against a running install; not part
// of `pnpm test` (it needs the install's database). The include list is
// replaced, not merged, so the regular suite does not run again here.
export default defineConfig({
  ...base,
  test: { ...base.test, include: ['tests/selfhost/**/*.test.ts'] },
});
