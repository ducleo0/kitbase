import { createInterface } from 'node:readline';
import { filterLogs } from './report-filter.js';

// `report-filter [--max-bytes N] < logs.txt` (C14-S06, ADR-023 §8).
// Line 1 of stdout is the JSON summary, the remaining lines are the filtered
// logs. On failure only the fixed code is printed; input is never echoed.
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

function parseMaxBytes(args: string[]): number | null {
  let maxBytes = DEFAULT_MAX_BYTES;
  let index = 0;
  while (index < args.length) {
    const arg = args[index];
    index++;
    if (arg === undefined) return null;
    let raw: string | undefined;
    if (arg === '--max-bytes') {
      raw = args[index];
      index++;
    } else if (arg.startsWith('--max-bytes=')) {
      raw = arg.slice('--max-bytes='.length);
    } else {
      return null;
    }
    if (raw === undefined || !/^\d+$/.test(raw)) return null;
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed)) return null;
    maxBytes = parsed;
  }
  return maxBytes;
}

async function main(): Promise<number> {
  const maxBytes = parseMaxBytes(process.argv.slice(2));
  if (maxBytes === null) {
    console.error('report.filter_failed');
    return 1;
  }
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    const result = await filterLogs(input, maxBytes);
    process.stdout.write(`${JSON.stringify(result.summary)}\n`);
    for (const line of result.lines) process.stdout.write(`${line}\n`);
    return 0;
  } finally {
    input.close();
  }
}

try {
  process.exitCode = await main();
} catch {
  console.error('report.filter_failed');
  process.exitCode = 1;
}
