import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'playwright-report/**',
      'test-results/**',
      '.workflow-results/**',
      'docs/**',
      '.claude/**',
      '.codex/**',
      'apps/admin/src/i18n/vi.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        // The root project already includes every app, package and test.
        // Reuse one typed program instead of retaining overlapping package
        // projects, which exhaust the CI runner's default Node heap.
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname + '/../..',
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: [
      '**/commands/**/*.{ts,tsx}',
      'packages/platform/command/**/*.{ts,tsx}',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'fetch',
          message: 'Command handlers cannot call external services.',
        },
        'XMLHttpRequest',
        'WebSocket',
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[object.name=/^(globalThis|global|window)$/][property.name=/^(fetch|WebSocket|XMLHttpRequest)$/]',
          message: 'Command handlers cannot call external services.',
        },
        {
          selector: 'ImportExpression',
          message:
            'Use static imports so command I/O boundaries can be checked.',
        },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        module: 'readonly',
      },
    },
  },
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    ignores: ['packages/platform/tenancy/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'pg',
              message:
                'Use withWorkspace/withSystem from @kitbase/platform/tenancy.',
            },
            {
              name: 'kysely',
              importNames: ['Kysely', 'PostgresDialect'],
              allowTypeImports: true,
              message: 'Only tenancy may construct a database or pool.',
            },
          ],
          patterns: [
            {
              group: ['pg/*', '**/tenancy/internal/*'],
              message: 'Tenancy internals are private.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'packages/platform/query/**/*.{ts,tsx}',
      'packages/platform/registry/access.ts',
      'packages/modules/**/queries.{ts,tsx}',
      'packages/modules/**/queries/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[property.name="withSystem"], MemberExpression[property.value="withSystem"], Property[key.name="withSystem"], ImportSpecifier[imported.name="withSystem"]',
          message:
            'Query runners must use withWorkspace; withSystem is forbidden (ADR-009 §7).',
        },
      ],
    },
  },
);
