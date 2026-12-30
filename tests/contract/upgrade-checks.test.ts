import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// C14 #350 / ADR-023 §1, §2, §4: upgrade log names that never overwrite an
// existing file, and the migration list comparison of upgrade.version_mismatch.
// Both are shell functions of infra/selfhost/kitbase; sourcing it with `help`
// keeps this test free of Docker and of a built install.
const script = fileURLToPath(
  new URL('../../infra/selfhost/kitbase', import.meta.url),
);

function bash(body: string, args: string[] = []) {
  const result = spawnSync('bash', ['-c', body, 'bash', script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const directories: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kb-upgrade-'));
  directories.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe('upgrade log names', () => {
  it('names logs to the second and adds -2, -3 instead of overwriting', () => {
    const dir = tempDir();
    const reports = join(dir, 'reports');
    mkdirSync(reports);
    const existing = join(reports, 'upgrade-20260101T000000Z.log');
    writeFileSync(existing, 'keep\n');
    chmodSync(existing, 0o600);
    const result = bash(
      `
      script="$1"; dir="$2"
      source "$script" help >/dev/null
      INSTALL="$dir"
      UP_OLD="0.0.0-smoke"
      UP_NEW="0.0.1-smoke"
      UP_STARTED_ISO="2026-01-01T00:00:00Z"
      date() { printf "20260101T000000Z"; }
      upgrade_log_open
      printf "%s\\n" "$UPGRADE_LOG"
      upgrade_log_open
      printf "%s\\n" "$UPGRADE_LOG"
      `,
      [dir],
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const [first, second] = result.stdout.trim().split('\n');
    expect(first).toBe(join(reports, 'upgrade-20260101T000000Z-2.log'));
    expect(second).toBe(join(reports, 'upgrade-20260101T000000Z-3.log'));
    expect(readFileSync(existing, 'utf8')).toBe('keep\n');
    expect(readFileSync(first ?? '', 'utf8')).toContain(
      'version_from=0.0.0-smoke',
    );
    expect(readFileSync(second ?? '', 'utf8')).toContain(
      'started_at=2026-01-01T00:00:00Z',
    );
    expect(statSync(first ?? '').mode & 0o777).toBe(0o600);
    expect(statSync(second ?? '').mode & 0o777).toBe(0o600);
    expect(statSync(reports).mode & 0o777).toBe(0o700);
  });
});

describe('files created with sudo', () => {
  it('gives reports back to the owner of the install folder when run as root', () => {
    const dir = tempDir();
    const { uid, gid } = statSync(dir);
    const owner = `${String(uid)}:${String(gid)}`;
    const result = bash(
      `
      script="$1"; dir="$2"
      source "$script" help >/dev/null
      id() { echo 0; }
      chown() { printf "%s\\n" "$*" >>"$dir/chown.log"; }
      HERE="$dir"
      INSTALL="$dir"
      ops_log_open upgrade upgrade.log_unwritable
      upgrade_exit
      `,
      [dir],
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const lines = readFileSync(join(dir, 'chown.log'), 'utf8')
      .trim()
      .split('\n');
    expect(lines.some((line) => line.startsWith(`-hR ${owner} `))).toBe(true);
    expect(lines.some((line) => line.endsWith(join(dir, 'reports')))).toBe(
      true,
    );
  });

  it('leaves permissions alone when not run as root', () => {
    const dir = tempDir();
    const result = bash(
      `
      script="$1"; dir="$2"
      source "$script" help >/dev/null
      id() { echo 1000; }
      chown() { printf "%s\\n" "$*" >>"$dir/chown.log"; }
      HERE="$dir"
      INSTALL="$dir"
      ops_log_open upgrade upgrade.log_unwritable
      upgrade_exit
      `,
      [dir],
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(existsSync(join(dir, 'chown.log'))).toBe(false);
  });
});

describe('migration list comparison (ADR-023 §4)', () => {
  const release = (names: string[] | null) =>
    JSON.stringify(
      {
        version: '0.6.0',
        build: 'abc',
        migrations: names,
        modules: [],
        config: [],
      },
      null,
      2,
    );
  const plan = (appliedNames: string[]) =>
    JSON.stringify({
      ok: true,
      applied: appliedNames.length,
      appliedNames,
      pending: 0,
      pendingNames: [],
    });

  function match(planLine: string, releaseText: string): number {
    const dir = tempDir();
    const releaseFile = join(dir, 'release.json');
    writeFileSync(releaseFile, `${releaseText}\n`);
    const result = bash(
      `
      script="$1"; plan_line="$2"; release_file="$3"
      source "$script" help >/dev/null
      migration_lists_match "$plan_line" "$release_file"
      `,
      [planLine, releaseFile],
    );
    expect(result.stderr).toBe('');
    return result.status ?? -1;
  }

  it('accepts the same names in the same order', () => {
    const names = ['0001_init.sql', '0002_contacts.sql'];
    expect(match(plan(names), release(names))).toBe(0);
  });

  it('rejects a different name with the same count', () => {
    expect(
      match(
        plan(['0001_init.sql', '0002_contacts.sql']),
        release(['0001_init.sql', '0002_renamed.sql']),
      ),
    ).toBe(1);
  });

  it('rejects a different order or count', () => {
    expect(
      match(
        plan(['0001_init.sql', '0002_contacts.sql']),
        release(['0002_contacts.sql', '0001_init.sql']),
      ),
    ).toBe(1);
    expect(
      match(
        plan(['0001_init.sql']),
        release(['0001_init.sql', '0002_contacts.sql']),
      ),
    ).toBe(1);
  });

  it('reports both lists as unreadable when a field is missing', () => {
    expect(match('{"ok":true,"applied":0}', release([]))).toBe(2);
    expect(match(plan([]), JSON.stringify({ version: '0.6.0' }, null, 2))).toBe(
      2,
    );
  });
});
