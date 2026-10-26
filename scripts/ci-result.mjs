import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';
import { cli, command, isMain, jsonFile, resultDirectory } from './lib.mjs';

export function artifactsForAttempt(artifacts, attempt) {
  if (!attempt.run_started_at || !Number.isInteger(attempt.run_attempt))
    throw new Error(
      'Missing attempt metadata; refusing to guess artifact version.',
    );
  const start = Date.parse(attempt.run_started_at);
  const end = Date.parse(attempt.updated_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    throw new Error('Invalid attempt time window.');
  return artifacts.filter((artifact) => {
    const suffix = /-attempt-(\d+)$/.exec(artifact.name);
    return (
      !artifact.expired &&
      Date.parse(artifact.created_at) >= start &&
      Date.parse(artifact.created_at) <= end &&
      (!artifact.workflow_run || artifact.workflow_run.id === attempt.id) &&
      (!suffix || Number(suffix[1]) === attempt.run_attempt)
    );
  });
}
export function failureExcerpt(log) {
  return log
    .split('\n')
    .filter((line) => /Error:|FAIL|failed|✘|✗|✖/.test(line))
    .slice(0, 12)
    .join('\n')
    .slice(0, 2500);
}
async function downloadArtifact(repo, artifact, directory) {
  const path = join(directory, `artifact-${artifact.id}.zip`);
  const { stdout } = await promisify(execFile)(
    'gh',
    ['api', `repos/${repo}/actions/artifacts/${artifact.id}/zip`],
    {
      encoding: 'buffer',
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  await writeFile(path, stdout, { mode: 0o600 });
  // Retain the archive without extracting untrusted paths from CI artifacts.
  return { id: artifact.id, name: artifact.name, path };
}
function seconds(value, fallback) {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(number) || number < 1)
    throw new Error('Polling/timeout seconds must be positive integers.');
  return number;
}
export async function ciResult(options, deps = {}) {
  const run = deps.run ?? command;
  const sleep = deps.sleep ?? setTimeout;
  const now = deps.now ?? Date.now;
  const download = deps.download ?? downloadArtifact;
  if (
    !options.repo ||
    !/^[\w.-]+\/[\w.-]+$/.test(options.repo) ||
    !/^\d+$/.test(options.run ?? '')
  )
    throw new Error('Use --repo owner/repo --run NUMBER.');
  const interval = seconds(options['poll-seconds'], 15) * 1000;
  const deadline = now() + seconds(options['timeout-seconds'], 900) * 1000;
  const root = await run('git', ['rev-parse', '--show-toplevel']);
  const expectedSha =
    options.sha ?? (await run('git', ['rev-parse', 'HEAD'], { cwd: root }));
  const endpoint = `repos/${options.repo}/actions/runs/${options.run}`;
  let state;
  while (true) {
    state = JSON.parse(await run('gh', ['api', endpoint], { cwd: root }));
    if (state.head_sha !== expectedSha)
      throw new Error(
        'CI SHA differs from the requested commit; refusing to report this run as evidence.',
      );
    if (state.status === 'completed') break;
    if (options['no-wait'] || now() >= deadline)
      return {
        ok: false,
        pending: true,
        sha: state.head_sha,
        run: state.id,
        attempt: state.run_attempt,
        status: state.status,
        url: state.html_url,
      };
    await sleep(Math.min(interval, Math.max(0, deadline - now())));
  }
  const result = {
    ok: state.conclusion === 'success',
    sha: state.head_sha,
    run: state.id,
    attempt: state.run_attempt,
    conclusion: state.conclusion,
    url: state.html_url,
  };
  const directory = await resultDirectory(
    root,
    `ci-${state.id}-attempt-${state.run_attempt}`,
    options.output,
  );
  result.directory = directory;
  if (!result.ok) {
    result.evidenceErrors = [];
    try {
      const log = await run(
        'gh',
        [
          'run',
          'view',
          options.run,
          '--repo',
          options.repo,
          '--attempt',
          String(state.run_attempt),
          '--log-failed',
        ],
        { cwd: root },
      );
      await writeFile(join(directory, 'failed.log'), log, { mode: 0o600 });
      result.excerpt = failureExcerpt(log);
    } catch (error) {
      result.evidenceErrors.push(`Failed log: ${error.message}`);
    }
    try {
      const attempt = JSON.parse(
        await run('gh', ['api', `${endpoint}/attempts/${state.run_attempt}`], {
          cwd: root,
        }),
      );
      if (
        attempt.run_attempt !== state.run_attempt ||
        attempt.head_sha !== expectedSha ||
        attempt.id !== state.id
      )
        throw new Error(
          'Attempt metadata does not match the requested run/SHA.',
        );
      const pages = JSON.parse(
        await run(
          'gh',
          ['api', `${endpoint}/artifacts`, '--paginate', '--slurp'],
          { cwd: root },
        ),
      );
      const artifacts = artifactsForAttempt(
        pages.flatMap((page) => page.artifacts),
        attempt,
      );
      result.artifacts = [];
      for (const artifact of artifacts) {
        try {
          result.artifacts.push(
            await download(options.repo, artifact, directory),
          );
        } catch (error) {
          result.evidenceErrors.push(
            `Artifact ${artifact.id}: ${error.message}`,
          );
        }
      }
      if (!artifacts.length)
        result.evidenceErrors.push(
          'No artifact for this attempt; previous attempts were not used.',
        );
    } catch (error) {
      result.evidenceErrors.push(`Artifacts: ${error.message}`);
    }
  }
  await jsonFile(join(directory, 'summary.json'), result);
  return result;
}
if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      run: { type: 'string' },
      repo: { type: 'string' },
      sha: { type: 'string' },
      output: { type: 'string' },
      'poll-seconds': { type: 'string' },
      'timeout-seconds': { type: 'string' },
      'no-wait': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help)
    console.log(
      'pnpm ci:result --run NUMBER --repo owner/repo [--sha SHA] [--no-wait]\nPolls quietly until complete; timeout defaults to 900s. Exit: 0 success, 1 failure/error, 2 pending. On failure, stores logs and artifact archives for that attempt only.',
    );
  else await cli(() => ciResult(values));
}
