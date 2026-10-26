import { defineConfig } from 'vitest/config';
import { createRequire } from 'node:module';

// Contract tests live outside the pnpm packages; resolve the same platform
// dependencies as their production subjects instead of adding root dependencies.
const platformRequire = createRequire(
  new URL('../platform/package.json', import.meta.url),
);
export default defineConfig({
  resolve: {
    alias: ['kysely', 'pg', 'zod'].map((name) => ({
      find: new RegExp(`^${name}$`),
      replacement: platformRequire.resolve(name),
    })),
  },
  test: {
    include: [
      'apps/**/*.test.ts',
      'packages/**/*.test.ts',
      'tests/contract/**/*.test.ts',
    ],
    hookTimeout: 120_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
