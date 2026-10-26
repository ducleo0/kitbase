import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, lstat, writeFile } from 'node:fs/promises';
import { openSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export async function command(program, args, options = {}) {
  const { stdout } = await exec(program, args, {
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  return stdout.trim();
}
export const digest = (value) =>
  createHash('sha256').update(value).digest('hex');
export const instructionPaths = [
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/agents',
  '.claude/skills',
  '.codex/agents',
];
const isInstruction = (path) =>
  instructionPaths.slice(0, 2).includes(path) ||
  (instructionPaths.slice(2).some((dir) => path.startsWith(`${dir}/`)) &&
    /\.(md|toml)$/.test(path));

export async function directoryInstructions(root) {
  const files = {};
  async function visit(path) {
    let stat;
    try {
      stat = await lstat(join(root, path));
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`Instruction symlink: ${path}`);
    if (stat.isDirectory()) {
      for (const entry of (await readdir(join(root, path))).sort())
        await visit(`${path}/${entry}`);
    } else if (isInstruction(path)) {
      files[path] = digest(await readFile(join(root, path)));
    }
  }
  for (const path of instructionPaths) await visit(path);
  return files;
}
export async function referenceInstructions(root, ref, run = command) {
  const revision = await run(
    'git',
    ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
    { cwd: root },
  );
  const paths = await run(
    'git',
    ['ls-tree', '-r', '--name-only', revision, '--', ...instructionPaths],
    { cwd: root },
  );
  const files = {};
  for (const path of paths.split('\n').filter(isInstruction)) {
    // Preserve trailing newlines when hashing, just as directoryInstructions does.
    const { stdout } = await exec('git', ['show', `${revision}:${path}`], {
      cwd: root,
      encoding: 'buffer',
      maxBuffer: 8 * 1024 * 1024,
    });
    files[path] = digest(stdout);
  }
  return { revision, files };
}
export function compareInstructions(actual, expected) {
  return [...new Set([...Object.keys(actual), ...Object.keys(expected)])]
    .sort()
    .filter((path) => actual[path] !== expected[path]);
}
export function fingerprint(files) {
  return digest(
    JSON.stringify(
      Object.entries(files).sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}
export async function revision(root, run = command) {
  return {
    sha: await run('git', ['rev-parse', 'HEAD'], { cwd: root }),
    status: await run(
      'git',
      ['status', '--porcelain', '--untracked-files=all'],
      { cwd: root },
    ),
  };
}
export async function resultDirectory(root, kind, custom) {
  const path = custom
    ? resolve(custom)
    : join(
        root,
        '.workflow-results',
        `${kind}-${Date.now()}-${randomUUID().slice(0, 8)}`,
      );
  await mkdir(path, { recursive: true, mode: 0o700 });
  return path;
}
export async function jsonFile(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}
export async function loggedCommand(program, args, cwd, log) {
  const fd = openSync(log, 'w', 0o600);
  try {
    return await new Promise((resolveResult, reject) => {
      const child = spawn(program, args, { cwd, stdio: ['ignore', fd, fd] });
      const forward = (signal) => child.kill(signal);
      const interrupt = () => forward('SIGINT');
      const terminate = () => forward('SIGTERM');
      process.once('SIGINT', interrupt);
      process.once('SIGTERM', terminate);
      function cleanup() {
        process.removeListener('SIGINT', interrupt);
        process.removeListener('SIGTERM', terminate);
      }
      child.once('error', (error) => {
        cleanup();
        reject(error);
      });
      child.once('close', (code, signal) => {
        cleanup();
        resolveResult({ code: code ?? 1, signal });
      });
    });
  } finally {
    closeSync(fd);
  }
}
export const isMain = (url) =>
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === url;
export async function cli(action) {
  try {
    const result = await action();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : result.pending ? 2 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
