import { readFile, mkdir, writeFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../../../docs/design/copy/vi.md', import.meta.url),
  'utf8',
);
const entries = [...source.matchAll(/^\| `([^`]+)` \| (.*?) \|$/gm)].map(
  (match) => [match[1], match[2]],
);
if (!entries.length) throw new Error('No approved copy found');
if (new Set(entries.map(([key]) => key)).size !== entries.length)
  throw new Error('Duplicate copy key');
const output = new URL('../src/i18n/vi.ts', import.meta.url);
await mkdir(new URL('.', output), { recursive: true });
const result =
  '// Generated from docs/design/copy/vi.md; run pnpm i18n:generate.\nexport const vi = ' +
  JSON.stringify(Object.fromEntries(entries), null, 2) +
  ' as const;\n';
if (process.argv.includes('--check')) {
  if ((await readFile(output, 'utf8')) !== result)
    throw new Error('Stale i18n: run pnpm i18n:generate');
} else {
  await writeFile(output, result);
}
