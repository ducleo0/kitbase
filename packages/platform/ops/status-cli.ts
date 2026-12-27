import { text } from 'node:stream/consumers';
import { buildStatus, parseFacts, renderText } from './status.js';

// `kitbase-image status-render [--json] < facts.tsv` (C14-S06, ADR-023 §8).
// Exits 0 even when there are warnings: the warnings are the output.
async function main(): Promise<number> {
  let json = false;
  for (const arg of process.argv.slice(2)) {
    if (arg === '--json') {
      json = true;
    } else {
      console.error('Usage: kitbase-image status-render [--json]');
      return 64;
    }
  }
  try {
    const status = buildStatus(parseFacts(await text(process.stdin)));
    const output = json ? JSON.stringify(status) : renderText(status);
    process.stdout.write(`${output}\n`);
    return 0;
  } catch {
    console.error('status.render_failed');
    return 1;
  }
}

process.exitCode = await main();
