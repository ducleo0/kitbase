import { defineConfig } from 'vitest/config';
import { createRequire } from 'node:module';

const platformRequire = createRequire(
  new URL('../../packages/platform/package.json', import.meta.url),
);

export default defineConfig({
  resolve: {
    alias: ['kysely', 'pg', 'zod'].map((name) => ({
      find: new RegExp(`^${name}$`),
      replacement: platformRequire.resolve(name),
    })),
  },
  test: {
    include: ['tests/contract/**/*.test.ts'],
    hookTimeout: 120_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
