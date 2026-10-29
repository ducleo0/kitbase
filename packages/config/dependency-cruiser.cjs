module.exports = {
  forbidden: [
    {
      name: 'kits-only-import-sdk-and-contracts',
      severity: 'error',
      from: { path: '^packages/kits/' },
      to: {
        pathNot:
          '^packages/(sdk/|modules/[^/]+/(contract(?:/|[.]ts$)|src/contract(?:/|[.]ts$)))',
      },
    },
    {
      name: 'commands-have-no-external-clients',
      severity: 'error',
      from: {
        path: '(^|/)commands/|^packages/platform/command/',
        pathNot: '[.]test[.]ts$',
      },
      to: {
        // Check the whole import path, including ordinary intermediary helpers.
        reachable: true,
        path: '(^|/)(connectors?|llm|mail|auth)/|(^|/)node_modules/(nodemailer|undici|axios|got|openai|@anthropic-ai)/|^(node:)?(http|https|http2|net|tls|child_process|worker_threads)$',
      },
    },
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'no-unresolved',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'database-only-through-tenancy',
      severity: 'error',
      from: {
        path: '^(apps|packages)/',
        pathNot: '^packages/platform/tenancy/',
      },
      to: { path: '(^|/)node_modules/(pg|pg-pool)(/|$)' },
    },
    {
      name: 'tenancy-private-internals',
      severity: 'error',
      from: {
        path: '^(apps|packages)/',
        pathNot: '^packages/platform/tenancy/',
      },
      to: { path: '^packages/platform/tenancy/(?!index[.]ts$)' },
    },
    {
      name: 'platform-does-not-import-apps-or-modules',
      severity: 'error',
      from: { path: '^packages/(platform|sdk)/' },
      to: { path: '^(apps/|packages/modules/|packages/kits/)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'types', 'default'],
    },
  },
};
