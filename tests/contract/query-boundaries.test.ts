import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, it } from 'vitest';

it('blocks withSystem in list runners and module query handlers', async () => {
  const eslint = new ESLint({
    overrideConfig: tseslint.configs.disableTypeChecked,
  });
  for (const filePath of [
    'packages/platform/query/probe.ts',
    'packages/modules/sample/src/queries.ts',
    'packages/modules/sample/queries/handler.ts',
  ]) {
    for (const code of [
      'tenancy.withSystem("probe", handler);',
      'tenancy["withSystem"]("probe", handler);',
      'const { withSystem: bypass } = tenancy;',
      'import { withSystem as bypass } from "@kitbase/platform/tenancy";',
    ]) {
      const [result] = await eslint.lintText(code, { filePath });
      expect(
        result?.messages.some(
          (message) => message.ruleId === 'no-restricted-syntax',
        ),
      ).toBe(true);
    }
  }
});
