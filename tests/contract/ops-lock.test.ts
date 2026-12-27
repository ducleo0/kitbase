import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// ADR-023 §2: the fallback lock of infra/selfhost/kitbase on a host without
// flock. `command` is shadowed so the same branch runs on Linux CI.
const script = fileURLToPath(
  new URL('../../infra/selfhost/kitbase', import.meta.url),
);

function lock(dir: string) {
  return spawnSync(
    'bash',
    [
      '-c',
      `
      source "$1" help >/dev/null
      command() { [[ "$2" == flock ]] && return 1; builtin command "$@"; }
      HERE="$2"
      ops_lock
      cat "$HERE/.ops.lock.d/pid"
      echo "$$"
      `,
      'bash',
      script,
      dir,
    ],
    { encoding: 'utf8' },
  );
}

const directories: string[] = [];
function install(pid?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'kb-lock-'));
  directories.push(dir);
  if (pid !== undefined) {
    mkdirSync(join(dir, '.ops.lock.d'));
    if (pid) writeFileSync(join(dir, '.ops.lock.d', 'pid'), `${pid}\n`);
  }
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const deadPid = () => String(spawnSync('true').pid);

describe('ops lock without flock', () => {
  it('takes a free lock and writes its PID', () => {
    const result = lock(install());
    expect(result.status).toBe(0);
    const [held, own] = result.stdout.trim().split('\n');
    expect(held).toBe(own);
  });

  it('takes over the lock of a dead process and drops the guard', () => {
    const dir = install(deadPid());
    const result = lock(dir);
    expect(result.status).toBe(0);
    const [held, own] = result.stdout.trim().split('\n');
    expect(held).toBe(own);
    expect(existsSync(join(dir, '.ops.lock.takeover'))).toBe(false);
  });

  it('refuses a live lock and a lock whose PID is not written yet', () => {
    for (const pid of [String(process.pid), '']) {
      const dir = install(pid);
      const result = lock(dir);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('ops.busy');
      expect(existsSync(join(dir, '.ops.lock.d'))).toBe(true);
      expect(existsSync(join(dir, '.ops.lock.takeover'))).toBe(false);
    }
  });

  it('does not take over while another command is taking over', () => {
    const dir = install(deadPid());
    mkdirSync(join(dir, '.ops.lock.takeover'));
    const result = lock(dir);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('ops.busy');
    expect(existsSync(join(dir, '.ops.lock.d', 'pid'))).toBe(true);
  });
});
