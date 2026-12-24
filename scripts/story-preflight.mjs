import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  cli,
  command,
  compareInstructions,
  directoryInstructions,
  fingerprint,
  isMain,
  referenceInstructions,
  revision,
} from './lib.mjs';

export function storyConflicts(issue, prs, branch, continuing) {
  const code = /\b[A-Z]\d{2}-(?:S\d{2}|P\d+)\b/.exec(issue.title)?.[0];
  return prs.filter(
    (pr) =>
      (pr.headRefName === branch ||
        pr.closingIssuesReferences.some(
          (item) => item.number === issue.number,
        ) ||
        (code && pr.title.includes(code))) &&
      !(continuing && pr.headRefName === branch),
  );
}
export async function preflight(options, run = command) {
  if (options['instructions-from'] && options['instructions-ref'])
    throw new Error('Choose one instruction source.');
  if (
    !options.offline &&
    (!/^\d+$/.test(options.issue ?? '') ||
      !/^[\w.-]+\/[\w.-]+$/.test(options.repo ?? ''))
  )
    throw new Error('Use --issue NUMBER --repo owner/repo (or --offline).');
  const root = await run('git', ['rev-parse', '--show-toplevel']);
  const state = await revision(root, run);
  const branch = await run('git', ['branch', '--show-current'], { cwd: root });
  const actual = await directoryInstructions(root);
  const reference = options['instructions-from']
    ? {
        source: resolve(options['instructions-from']),
        files: await directoryInstructions(
          resolve(options['instructions-from']),
        ),
      }
    : {
        source: options['instructions-ref'] ?? 'origin/main',
        ...(await referenceInstructions(
          root,
          options['instructions-ref'] ?? 'origin/main',
          run,
        )),
      };
  const differences = compareInstructions(actual, reference.files);
  const errors = [];
  if (!branch || branch === 'main')
    errors.push('Use a named branch other than main.');
  if (state.status)
    errors.push(
      'Worktree has uncommitted files; commit or isolate them before delegation.',
    );
  for (const required of [
    'AGENTS.md',
    'CLAUDE.md',
    '.claude/agents/dev.md',
    '.claude/agents/qa.md',
    '.claude/skills/implement/SKILL.md',
    '.claude/skills/verify/SKILL.md',
  ])
    if (!actual[required]) errors.push(`Missing instruction: ${required}`);
  if (differences.length)
    errors.push(
      'Instruction versions differ; resolve the source before delegation.',
    );
  const runtime = { node: process.version };
  if (!options['skip-runtime']) {
    const pkg = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));
    for (const name of ['lint', 'typecheck', 'test', 'build', 'e2e'])
      if (!pkg.scripts?.[name]) errors.push(`Missing script: ${name}`);
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major !== 24 || minor < 11)
      errors.push('Node.js >=24.11 and <25 is required.');
    for (const [name, program, args] of [
      ['pnpm', 'pnpm', ['--version']],
      ['docker', 'docker', ['info', '--format', '{{.ServerVersion}}']],
    ]) {
      try {
        runtime[name] = await run(program, args, { cwd: root });
      } catch {
        errors.push(
          `${name} is unavailable; prepare the test runtime before handoff.`,
        );
      }
    }
    if (runtime.pnpm && `pnpm@${runtime.pnpm}` !== pkg.packageManager)
      errors.push(`pnpm version must match ${pkg.packageManager}.`);
    try {
      const { chromium } = await import('@playwright/test');
      await access(chromium.executablePath(), constants.X_OK);
      runtime.chromium = 'installed';
    } catch {
      errors.push(
        'Chromium is unavailable; run pnpm exec playwright install chromium.',
      );
    }
  }
  let issue;
  let conflicts = [];
  if (!options.offline) {
    if (!options.issue || !options.repo)
      throw new Error('--issue and --repo are required (or use --offline).');
    issue = JSON.parse(
      await run(
        'gh',
        [
          'issue',
          'view',
          options.issue,
          '--repo',
          options.repo,
          '--json',
          'number,title,state,labels,assignees',
        ],
        { cwd: root },
      ),
    );
    const labels = issue.labels.map((label) => label.name);
    if (
      issue.state !== 'OPEN' ||
      !(
        labels.includes('status:ready') ||
        (options.continue && labels.includes('status:in-progress'))
      )
    )
      errors.push(
        'Issue is not open/ready; continuing in-progress work requires --continue.',
      );
    const prs = JSON.parse(
      await run(
        'gh',
        [
          'pr',
          'list',
          '--repo',
          options.repo,
          '--state',
          'open',
          '--limit',
          '100',
          '--json',
          'number,title,headRefName,url,closingIssuesReferences',
        ],
        { cwd: root },
      ),
    );
    if (prs.length >= 100)
      errors.push('PR list is truncated; resolve duplicates manually.');
    conflicts = storyConflicts(issue, prs, branch, options.continue);
    if (conflicts.length)
      errors.push('An open PR already covers this story or branch.');
  }
  return {
    ok: errors.length === 0,
    readyForStory:
      errors.length === 0 && !options.offline && !options['skip-runtime'],
    checks: { github: !options.offline, runtime: !options['skip-runtime'] },
    root,
    sha: state.sha,
    branch,
    dirty: !!state.status,
    instructions: {
      source: reference.source,
      revision: reference.revision,
      fingerprint: fingerprint(actual),
      referenceFingerprint: fingerprint(reference.files),
      differences,
    },
    runtime,
    issue,
    conflicts,
    errors,
  };
}
if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      issue: { type: 'string' },
      repo: { type: 'string' },
      'instructions-ref': { type: 'string' },
      'instructions-from': { type: 'string' },
      offline: { type: 'boolean' },
      continue: { type: 'boolean' },
      'skip-runtime': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help)
    console.log(
      'pnpm story:preflight --issue N --repo owner/repo [--continue] [--instructions-ref origin/main | --instructions-from PATH]\n--offline skips GitHub; --skip-runtime skips runtime checks. Neither replaces QA checks. Read-only; fetch origin/main before use.',
    );
  else await cli(() => preflight(values));
}
