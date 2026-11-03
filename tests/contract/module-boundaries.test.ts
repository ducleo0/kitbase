import { execFileSync } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  realpath,
  symlink,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import {
  cruise,
  type IConfiguration,
  type ICruiseResult,
} from 'dependency-cruiser';
import { expect, it } from 'vitest';
import { registryArtifact } from '../../packages/platform/registry/artifact.js';

it('reports forbidden edges for modules, composition, platform, kits and connectors', async () => {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), 'kitbase-module-boundaries-')),
  );
  const put = async (path: string, content: string) => {
    await mkdir(join(directory, path, '..'), { recursive: true });
    await writeFile(join(directory, path), content);
  };
  try {
    for (const id of ['alpha', 'beta', 'undeclared']) {
      await put(
        `packages/modules/${id}/package.json`,
        JSON.stringify({
          name: `@kitbase/${id}`,
          type: 'module',
          exports: {
            './contract': './contract.ts',
            './manifest': './manifest.ts',
            './admin': './admin.ts',
            './storefront': './storefront.ts',
          },
          dependencies: id === 'alpha' ? { '@kitbase/beta': '^1.0.0' } : {},
        }),
      );
      for (const file of [
        'contract',
        'manifest',
        'internal',
        'admin',
        'storefront',
      ])
        await put(
          `packages/modules/${id}/${file}.ts`,
          'export const value = 1;',
        );
    }
    for (const target of [
      'packages/platform/helper.ts',
      'packages/sdk/helper.ts',
      'packages/connectors/probe/helper.ts',
      'packages/kits/probe/helper.ts',
    ])
      await put(target, 'export const value = 1;');
    const cases = [
      ['packages/modules/alpha/valid.ts', '../beta/contract.ts', false],
      ['packages/modules/alpha/cycle.ts', '../beta/cycle.ts', true],
      ['packages/modules/beta/cycle.ts', '../alpha/cycle.ts', true],
      ['packages/modules/alpha/private.ts', '../beta/internal.ts', true],
      [
        'packages/modules/alpha/manifest-import.ts',
        '../beta/manifest.ts',
        true,
      ],
      [
        'packages/modules/alpha/undeclared.ts',
        '../undeclared/contract.ts',
        true,
      ],
      ['apps/api/valid.ts', '../../packages/modules/beta/manifest.ts', false],
      ['apps/api/private.ts', '../../packages/modules/beta/internal.ts', true],
      ['apps/api/admin.ts', '../../packages/modules/beta/admin.ts', true],
      ['apps/admin/valid.ts', '../../packages/modules/beta/admin.ts', false],
      [
        'apps/storefront/valid.ts',
        '../../packages/modules/beta/storefront.ts',
        false,
      ],
      ['packages/platform/probe.ts', '../modules/beta/contract.ts', true],
      ['packages/platform/connector.ts', '../connectors/probe/helper.ts', true],
      ['packages/platform/kit.ts', '../kits/probe/helper.ts', true],
      ['packages/kits/probe/valid.ts', '../../modules/beta/contract.ts', false],
      ['packages/kits/probe/sdk.ts', '../../sdk/helper.ts', false],
      ['packages/kits/probe/bad.ts', '../../platform/helper.ts', true],
      [
        'packages/connectors/probe/valid.ts',
        '../../modules/beta/contract.ts',
        false,
      ],
      ['packages/connectors/probe/bad.ts', '../../platform/helper.ts', true],
      ['packages/modules/alpha/commands/bad.ts', 'node:https', true],
      // Declared npm packages (zod, kysely) are allowed; pnpm rejects undeclared ones.
      ['packages/modules/alpha/npm.ts', 'fake-lib', false],
    ] as const;
    await put(
      'node_modules/fake-lib/package.json',
      JSON.stringify({ name: 'fake-lib', main: 'index.js' }),
    );
    await put('node_modules/fake-lib/index.js', 'export const value = 1;');
    for (const [from, to] of cases)
      await put(from, `import { value } from '${to}'; export { value };`);
    // Load the production rule generator against this package inventory, then prefix
    // paths only; no separate fixture implementation of the boundary rules.
    const config = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          `console.log(JSON.stringify(require(${JSON.stringify(resolve('packages/config/dependency-cruiser.cjs'))})))`,
        ],
        { cwd: directory, encoding: 'utf8' },
      ),
    ) as IConfiguration;
    const ruleSet = JSON.parse(
      JSON.stringify(config),
      (key: string, value: unknown) =>
        (key === 'path' || key === 'pathNot') &&
        typeof value === 'string' &&
        value.startsWith('^')
          ? `^(?:${directory}|${relative(process.cwd(), directory)})/${value.slice(1)}`
          : value,
    ) as IConfiguration;
    const result = await cruise(
      cases.map(([from]) => join(directory, from)),
      { ...config.options, ruleSet, validate: true, outputType: 'json' },
    );
    const report = (
      typeof result.output === 'string'
        ? JSON.parse(result.output)
        : result.output
    ) as ICruiseResult;
    for (const [from, , forbidden] of cases) {
      const violations = report.summary.violations.filter(
        (edge) => resolve(edge.from) === join(directory, from),
      );
      expect(violations.length > 0, from).toBe(forbidden);
      if (forbidden)
        expect(violations.every((edge) => edge.to.length > 0)).toBe(true);
    }
    expect(
      report.summary.violations.some((edge) => edge.rule.name === 'no-cycles'),
    ).toBe(true);
    await mkdir(join(directory, 'node_modules/@kitbase'), { recursive: true });
    await symlink(
      join(directory, 'packages/modules/beta'),
      join(directory, 'node_modules/@kitbase/beta'),
      'dir',
    );
    const load = createRequire(join(directory, 'entry.mjs'));
    expect(load.resolve('@kitbase/beta/contract')).toBe(
      join(directory, 'packages/modules/beta/contract.ts'),
    );
    expect(() => load.resolve('@kitbase/beta/internal')).toThrow(
      /not defined by "exports"/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('checks package dependencies and rejects extra exports on neutral module fixtures', async () => {
  const root = process.cwd(),
    directory = await mkdtemp(join(tmpdir(), 'kitbase-package-manifest-'));
  try {
    await mkdir(join(directory, 'packages/platform/registry'), {
      recursive: true,
    });
    await writeFile(
      join(directory, 'packages/platform/registry/core.ts'),
      'export const platformModules = [];',
    );
    for (const id of ['alpha', 'beta']) {
      const path = join(directory, 'packages/modules', id);
      await mkdir(path, { recursive: true });
      await writeFile(join(path, 'contract.ts'), 'export {};');
      await writeFile(
        join(path, 'manifest.ts'),
        `import { defineModule } from '${join(root, 'packages/sdk/src/module.ts')}'; export const manifest = defineModule({id:'${id}', version:'1.0.0',labelKey:'fixture',dependsOn:${id === 'alpha' ? "{beta:'^1.0.0'}" : '{}'},permissions:[],tables:{},commands:[],queries:[],events:[],migrations:'./sql'});`,
      );
      await writeFile(
        join(path, 'package.json'),
        JSON.stringify({
          name: `@kitbase/${id}`,
          exports: {
            './manifest': './manifest.ts',
            './contract': './contract.ts',
            ...(id === 'alpha' ? { './internal': './manifest.ts' } : {}),
          },
          dependencies: {},
        }),
      );
    }
    const invalid = await registryArtifact(directory);
    expect(invalid.errors.join()).toContain('dependsOn differs');
    expect(invalid.errors.join()).toContain('exports');
    await writeFile(
      join(directory, 'packages/modules/alpha/package.json'),
      JSON.stringify({
        name: '@kitbase/alpha',
        exports: {
          './manifest': './manifest.ts',
          './contract': './contract.ts',
        },
        dependencies: { '@kitbase/beta': 'workspace:^1.0.0' },
      }),
    );
    expect((await registryArtifact(directory)).errors).toEqual([]);
    for (const [id, dependency] of [
      ['gamma', 'delta'],
      ['delta', 'gamma'],
    ] as const) {
      const path = join(directory, 'packages/modules', id);
      await mkdir(path, { recursive: true });
      await writeFile(join(path, 'contract.ts'), 'export {};');
      await writeFile(
        join(path, 'manifest.ts'),
        `import { defineModule } from '${join(root, 'packages/sdk/src/module.ts')}'; export const manifest = defineModule({id:'${id}',version:'1.0.0',labelKey:'fixture',dependsOn:{${dependency}:'^1.0.0'},permissions:[],tables:{},commands:[],queries:[],events:[],migrations:'./sql'});`,
      );
      await writeFile(
        join(path, 'package.json'),
        JSON.stringify({
          name: `@kitbase/${id}`,
          exports: {
            './manifest': './manifest.ts',
            './contract': './contract.ts',
          },
          dependencies: { [`@kitbase/${dependency}`]: '^1.0.0' },
        }),
      );
    }
    expect((await registryArtifact(directory)).errors.join()).toContain(
      'dependency cycle',
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
