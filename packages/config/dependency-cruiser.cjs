const { readdirSync, existsSync, readFileSync } =
  process.getBuiltinModule('fs');
const modules = existsSync('packages/modules')
  ? readdirSync('packages/modules', { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : [];
const descriptors = new Map(
  modules.map((id) => [
    id,
    JSON.parse(readFileSync(`packages/modules/${id}/package.json`, 'utf8')),
  ]),
);
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exported = (id, key) => {
  const target = descriptors.get(id).exports?.[key];
  return typeof target === 'string'
    ? `modules/${id}/${target.replace(/^\.\//, '')}`
    : undefined;
};
const publicEntries = (ids, key) =>
  ids
    .map((id) => exported(id, key))
    .filter(Boolean)
    .map(escape);
const contracts = publicEntries(modules, './contract');
const contractsPath = contracts.length
  ? `(?:${contracts.join('|')})$`
  : 'modules/[^/]+/(?:src/)?contract(?:/|[.]ts$)';
const entryPath = (key, fallback) => {
  const paths = publicEntries(modules, key);
  return paths.length ? `^packages/(?:${paths.join('|')})$` : fallback;
};

module.exports = {
  forbidden: [
    ...modules.map((id) => {
      const pkg = descriptors.get(id);
      const dependencies = modules.filter((target) => {
        const other = descriptors.get(target);
        return Object.hasOwn(pkg.dependencies ?? {}, other.name);
      });
      return {
        name: `module-${id}-only-public-dependencies`,
        severity: 'error',
        from: { path: `^packages/modules/${id}/` },
        to: {
          // npm packages are allowed: pnpm strict mode already rejects undeclared ones.
          pathNot: `^(?:node_modules/|packages/(modules/${escape(id)}/|platform/|sdk/${dependencies.length ? `|(?:${publicEntries(dependencies, './contract').join('|')})$` : ''}))`,
        },
      };
    }),
    ...modules.map((id) => ({
      name: `module-${id}-private-internals`,
      severity: 'error',
      from: { pathNot: `^packages/modules/${id}/` },
      to: {
        path: `^packages/modules/${escape(id)}/`,
        pathNot: `^packages/(?:${['./contract', './manifest', './admin', './storefront'].flatMap((key) => publicEntries([id], key)).join('|')})$`,
      },
    })),
    {
      name: 'module-manifests-only-at-composition',
      severity: 'error',
      from: { pathNot: '^apps/' },
      to: {
        path: entryPath(
          './manifest',
          '^packages/modules/[^/]+/(?:src/)?manifest[.]ts$',
        ),
      },
    },
    {
      name: 'module-admin-only-in-admin',
      severity: 'error',
      from: { pathNot: '^apps/admin/' },
      to: {
        path: entryPath(
          './admin',
          '^packages/modules/[^/]+/(?:src/)?admin(?:/|[.]ts$)',
        ),
      },
    },
    {
      name: 'module-storefront-only-in-storefront',
      severity: 'error',
      from: { pathNot: '^apps/storefront/' },
      to: {
        path: entryPath(
          './storefront',
          '^packages/modules/[^/]+/(?:src/)?storefront(?:/|[.]ts$)',
        ),
      },
    },
    {
      name: 'connectors-only-import-sdk-and-contracts',
      severity: 'error',
      from: { path: '^packages/connectors/' },
      to: {
        pathNot: `^packages/(sdk/|${contractsPath})`,
      },
    },
    {
      name: 'kits-only-import-sdk-and-contracts',
      severity: 'error',
      from: { path: '^packages/kits/' },
      to: {
        pathNot: `^packages/(sdk/|${contractsPath})`,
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
      to: {
        path: '^(apps/|packages/modules/|packages/kits/|packages/connectors/)',
      },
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
