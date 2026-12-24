import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  cli,
  command,
  isMain,
  jsonFile,
  loggedCommand,
  resultDirectory,
  revision,
} from './lib.mjs';

export const stages = [
  [
    'workflow',
    'node',
    [
      '--test',
      'scripts/workflow-tools.test.mjs',
      'scripts/resource-gate.test.mjs',
    ],
  ],
  ['i18n', 'node', ['apps/admin/scripts/generate-i18n.mjs', '--check']],
  ...['lint', 'typecheck', 'test', 'build', 'e2e'].map((name) => [
    name,
    'pnpm',
    [name],
  ]),
];
export async function verify(options = {}, deps = {}) {
  const run = deps.run ?? command;
  const execute = deps.execute ?? loggedCommand;
  const progress = deps.progress ?? console.error;
  const root = await run('git', ['rev-parse', '--show-toplevel']);
  const before = await revision(root, run);
  if (before.status && !options['allow-dirty'])
    throw new Error(
      'Commit the worktree before final verification; --allow-dirty is provisional only.',
    );
  const selected = options.only
    ? options.only.split(',')
    : stages.map(([name]) => name);
  if (
    !selected.length ||
    selected.some((name) => !stages.some(([stage]) => stage === name))
  )
    throw new Error('Unknown verification stage.');
  const directory = await resultDirectory(root, 'verify', options.output);
  const report = {
    ok: false,
    sha: before.sha,
    provisional: !!before.status,
    fullSuite: !options.only,
    evidenceValid: false,
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      pnpm: await run('pnpm', ['--version'], { cwd: root }),
      ci: process.env.CI === 'true',
    },
    startedAt: new Date().toISOString(),
    stages: [],
    directory,
  };
  for (const [name, program, args] of stages.filter(([name]) =>
    selected.includes(name),
  )) {
    const log = join(directory, `${name}.log`);
    const started = Date.now();
    progress(`${name}: RUN`);
    let result;
    try {
      result = await execute(program, args, root, log);
    } catch (error) {
      result = { code: 1, error: error.message };
    }
    const item = {
      name,
      command: [program, ...args],
      ...result,
      seconds: Math.round((Date.now() - started) / 1000),
      log,
    };
    report.stages.push(item);
    progress(
      `${name}: ${item.code === 0 ? 'PASS' : 'FAIL'} (${item.seconds}s)`,
    );
    if (item.code !== 0) {
      if (!item.error)
        item.excerpt = (await readFile(log, 'utf8'))
          .split('\n')
          .slice(-25)
          .join('\n')
          .slice(-4000);
      break;
    }
  }
  const after = await revision(root, run);
  report.changedDuringRun =
    after.sha !== before.sha || after.status !== before.status;
  report.ok =
    report.stages.every((item) => item.code === 0) && !report.changedDuringRun;
  report.evidenceValid = report.ok && report.fullSuite && !report.provisional;
  report.finishedAt = new Date().toISOString();
  await jsonFile(join(directory, 'summary.json'), report);
  return report;
}
if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      only: { type: 'string' },
      output: { type: 'string' },
      'allow-dirty': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help)
    console.log(
      'pnpm verify:story [--only workflow,lint,...] [--output PATH] [--allow-dirty]\nDefault runs all stages on a clean commit. Focused/dirty runs are provisional, not full QA evidence. Logs: .workflow-results/.',
    );
  else await cli(() => verify(values));
}
