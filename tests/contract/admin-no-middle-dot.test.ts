import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// C05-S20 (KV10): the admin never joins pieces of text with a middle dot.
// Counts are a small number label, secondary info is joined by commas.
const root = new URL('../../apps/admin/src', import.meta.url).pathname;

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|css)$/.test(name) ? [path] : [];
  });

const code = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');

it('has no middle dot used as a separator in apps/admin/src', () => {
  const found = files(root).filter((path) =>
    /\s·|·\s/.test(code(readFileSync(path, 'utf8'))),
  );
  expect(found).toEqual([]);
});
