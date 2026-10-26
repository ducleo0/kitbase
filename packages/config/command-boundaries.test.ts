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
