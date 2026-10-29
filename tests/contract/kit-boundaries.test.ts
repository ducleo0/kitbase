import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import {
  cruise,
  type IConfiguration,
  type ICruiseResult,
} from 'dependency-cruiser';
import { expect, it } from 'vitest';

it('rejects executable module imports from kits while permitting SDK and public contracts', async () => {
  const load = createRequire(import.meta.url);
  const config = load(
    '../../packages/config/dependency-cruiser.cjs',
  ) as IConfiguration;
  const rule = config.forbidden?.find(
    (r) => r.name === 'kits-only-import-sdk-and-contracts',
  );
  expect(rule).toBeDefined();
  if (
    !rule ||
    !('to' in rule) ||
    typeof rule.from.path !== 'string' ||
    typeof rule.to.pathNot !== 'string'
  )
    throw new Error('Missing kit boundary rule');
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), 'kitbase-kit-boundary-')),
  );
  try {
    for (const path of [
      'kits/probe',
      'modules/sample/src',
      'sdk/src',
      'platform/probe',
    ]) {
      await mkdir(join(directory, 'packages', path), { recursive: true });
    }
    for (const target of [
      'modules/sample/src/contract.ts',
      'modules/sample/src/runtime.ts',
      'modules/sample/manifest.ts',
      'sdk/src/index.ts',
      'platform/probe/index.ts',
    ]) {
      await writeFile(
        join(directory, 'packages', target),
        'export const value = 1;\n',
      );
      const kit = join(
        directory,
        'packages/kits/probe',
        target.replaceAll('/', '_'),
      );
      await writeFile(
        kit,
        `import { value } from '../../${target}';\nexport const kit = { value };\n`,
      );
      // Prefix the production rule with the disposable fixture root only.
      const prefix = (pattern: string) =>
        pattern.replace(
          '^packages/',
          `^(?:${directory}|${relative(process.cwd(), directory)})/packages/`,
        );
      const result = await cruise([kit], {
        ...config.options,
        ruleSet: {
          forbidden: [
            {
              ...rule,
              from: { ...rule.from, path: prefix(rule.from.path) },
              to: { ...rule.to, pathNot: prefix(rule.to.pathNot) },
            },
          ],
        },
        validate: true,
        outputType: 'json',
      });
      const report =
        typeof result.output === 'string'
          ? (JSON.parse(result.output) as ICruiseResult)
          : result.output;
      const violations = report.summary.violations.filter(
        (v) => v.rule.name === rule.name,
      );
      expect(violations.length, target).toBe(
        target.includes('/contract.') || target.startsWith('sdk/') ? 0 : 1,
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
