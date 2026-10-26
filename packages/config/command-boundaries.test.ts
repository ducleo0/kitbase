import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  cruise,
  type IConfiguration,
  type ICruiseResult,
} from 'dependency-cruiser';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

describe('command I/O lint boundaries', () => {
  it('blocks global HTTP clients and dynamic imports in command directories', async () => {
    const eslint = new ESLint({
      overrideConfig: tseslint.configs.disableTypeChecked,
    });
    for (const source of [
      "fetch('https://example.test');",
      "globalThis.fetch('https://example.test');",
      "import('node:https');",
    ]) {
      const [result] = await eslint.lintText(source, {
        filePath: 'packages/modules/probe/commands/handler.ts',
      });
      expect(
        result?.messages.some((message) =>
          ['no-restricted-globals', 'no-restricted-syntax'].includes(
            message.ruleId ?? '',
          ),
        ),
      ).toBe(true);
    }
  });
});

describe('transitive command I/O dependency boundaries', () => {
  it('rejects external clients reached through ordinary helper modules before execution', async () => {
    const directory = await realpath(
      await mkdtemp(join(tmpdir(), 'kitbase-command-boundaries-')),
    );
    try {
      const load = createRequire(import.meta.url);
      const configuration = load('./dependency-cruiser.cjs') as IConfiguration;
      const commandDirectory = join(directory, 'commands');
      await mkdir(commandDirectory);
      for (const [label, target] of [
        ['http', 'node:http'],
        ['https', 'node:https'],
        ['http2', 'node:http2'],
        ['socket', 'node:net'],
        ['tls', 'node:tls'],
        ['subprocess', 'node:child_process'],
        ['worker', 'node:worker_threads'],
      ] as const) {
        const command = join(commandDirectory, `${label}.mjs`);
        await writeFile(
          command,
          "export { send } from '../ordinary-helper.mjs';\n",
        );
        await writeFile(
          join(directory, 'ordinary-helper.mjs'),
          "export { send } from './second-helper.mjs';\n",
        );
        await writeFile(
          join(directory, 'second-helper.mjs'),
          `import * as client from '${target}';\nexport function send() { return client; }\n`,
        );
        const result = await cruise([command], {
          ...configuration.options,
          ruleSet: configuration,
          validate: true,
          outputType: 'json',
        });
        const report =
          typeof result.output === 'string'
            ? (JSON.parse(result.output) as ICruiseResult)
            : result.output;
        const violation = report.summary.violations.find(
          (item) => item.rule.name === 'commands-have-no-external-clients',
        );
        expect(violation, target).toBeDefined();
        expect(violation?.from && resolve(violation.from)).toBe(command);
        const endpoint = target.slice('node:'.length);
        expect(violation?.to).toBe(endpoint);
        expect(
          violation?.via?.map((step) =>
            step.name === endpoint ? endpoint : resolve(step.name),
          ),
        ).toEqual([
          join(directory, 'ordinary-helper.mjs'),
          join(directory, 'second-helper.mjs'),
          endpoint,
        ]);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('rejects indirect platform mail, LLM and connector clients while allowing a pure helper', async () => {
    const directory = await realpath(
      await mkdtemp(join(tmpdir(), 'kitbase-command-boundaries-')),
    );
    try {
      const load = createRequire(import.meta.url);
      const configuration = load('./dependency-cruiser.cjs') as IConfiguration;
      await mkdir(join(directory, 'commands'));
      const command = join(directory, 'commands', 'send.mjs');
      await writeFile(
        command,
        "export { send } from '../ordinary-helper.mjs';\n",
      );
      for (const category of ['mail', 'llm', 'connectors', 'pure']) {
        await mkdir(join(directory, category));
        await writeFile(
          join(directory, category, 'client.mjs'),
          'export function send() { return 1; }\n',
        );
        await writeFile(
          join(directory, 'ordinary-helper.mjs'),
          `export { send } from './${category}/client.mjs';\n`,
        );
        const result = await cruise([command], {
          ...configuration.options,
          ruleSet: configuration,
          validate: true,
          outputType: 'json',
        });
        const report =
          typeof result.output === 'string'
            ? (JSON.parse(result.output) as ICruiseResult)
            : result.output;
        const violations = report.summary.violations.filter(
          (item) => item.rule.name === 'commands-have-no-external-clients',
        );
        expect(violations.length, category).toBe(category === 'pure' ? 0 : 1);
        if (category === 'pure') expect(report.summary.error).toBe(0);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
