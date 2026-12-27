import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// C14-S05 T03 / ADR-023 §2, §6, §7: ./kitbase cleanup removes leftover
// databases and old backups after confirmation. The shell functions are
// sourced with `help` (no Docker needed); cmd_cleanup uses fake compose and
// restore_step helpers that write a trace.
const script = fileURLToPath(
  new URL('../../infra/selfhost/kitbase', import.meta.url),
);
const restoreScript = fileURLToPath(
  new URL('../../infra/selfhost/kitbase-restore.sh', import.meta.url),
);

function bash(body: string, args: string[] = [], input = '') {
  const result = spawnSync('bash', ['-c', body, 'bash', script, ...args], {
    encoding: 'utf8',
    input,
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
  const dir = mkdtempSync(join(tmpdir(), 'kb-cleanup-'));
  directories.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function meta(kind: string, createdAt: string) {
  return `${JSON.stringify(
    { format: 1, kind, created_at: createdAt },
    null,
    2,
  )}\n`;
}

function jsonName(dump: string) {
  return dump.endsWith('.dump')
    ? `${dump.slice(0, -'.dump'.length)}.json`
    : `${dump}.json`;
}

function addBackup(
  dir: string,
  name: string,
  kind: string,
  createdAt: string,
  options: { json?: boolean; dump?: boolean } = {},
) {
  if (options.dump !== false) writeFileSync(join(dir, name), 'dump\n');
  if (options.json !== false) {
    writeFileSync(join(dir, jsonName(name)), meta(kind, createdAt));
  }
  return name;
}

function lines(text: string) {
  return text.split('\n').filter(Boolean).sort();
}

function runBackups(dir: string, manual = '', protect = '') {
  return bash(
    `script="$1"; dir="$2"; manual="$3"; protect="$4"
source "$script" help >/dev/null
cleanup_backups "$dir" "$manual" "$protect"`,
    [dir, manual, protect],
  );
}

describe('cleanup_backups (ADR-023 §6)', () => {
  it('keeps the two newest pre-upgrade and pre-restore backups', () => {
    const dir = tempDir();
    const oldestUpgrade = addBackup(
      dir,
      'kitbase-20260101T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-01T01:00:00Z',
    );
    const olderUpgrade = addBackup(
      dir,
      'kitbase-20260102T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-02T01:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260103T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-03T01:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260104T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-04T01:00:00Z',
    );
    const oldestRestore = addBackup(
      dir,
      'kitbase-20260101T020000Z-v0.5.0-pre-restore.dump',
      'pre-restore',
      '2026-01-01T02:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260102T020000Z-v0.5.0-pre-restore.dump',
      'pre-restore',
      '2026-01-02T02:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260103T020000Z-v0.5.0-pre-restore.dump',
      'pre-restore',
      '2026-01-03T02:00:00Z',
    );
    for (const day of ['01', '02', '03']) {
      addBackup(
        dir,
        `kitbase-202601${day}T030000Z-v0.5.0-scheduled.dump`,
        'scheduled',
        `2026-01-${day}T03:00:00Z`,
      );
      addBackup(
        dir,
        `kitbase-202601${day}T040000Z-v0.5.0-manual.dump`,
        'manual',
        `2026-01-${day}T04:00:00Z`,
      );
    }
    const result = runBackups(dir);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(lines(result.stdout)).toEqual(
      [oldestUpgrade, olderUpgrade, oldestRestore].sort(),
    );
  });

  it('deletes old manual backups only with --manual and never scheduled', () => {
    const dir = tempDir();
    const oldestManual = addBackup(
      dir,
      'kitbase-20260101T040000Z-v0.5.0-manual.dump',
      'manual',
      '2026-01-01T04:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260102T040000Z-v0.5.0-manual.dump',
      'manual',
      '2026-01-02T04:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260103T040000Z-v0.5.0-manual.dump',
      'manual',
      '2026-01-03T04:00:00Z',
    );
    for (const day of ['01', '02', '03']) {
      addBackup(
        dir,
        `kitbase-202601${day}T030000Z-v0.5.0-scheduled.dump`,
        'scheduled',
        `2026-01-${day}T03:00:00Z`,
      );
    }
    const without = runBackups(dir);
    expect(without.status).toBe(0);
    expect(without.stdout).toBe('');
    const withManual = runBackups(dir, '1');
    expect(withManual.status).toBe(0);
    expect(lines(withManual.stdout)).toEqual([oldestManual]);
  });

  it('never deletes the protected backup even when it is the oldest', () => {
    const dir = tempDir();
    const protectedName = addBackup(
      dir,
      'kitbase-20260101T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-01T01:00:00Z',
    );
    const second = addBackup(
      dir,
      'kitbase-20260102T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-02T01:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260103T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-03T01:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260104T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-04T01:00:00Z',
    );
    const result = runBackups(dir, '', protectedName);
    expect(result.status).toBe(0);
    expect(lines(result.stdout)).toEqual([second]);
  });

  it('skips unreadable metadata, missing .dump files and bad names', () => {
    const dir = tempDir();
    const oldest = addBackup(
      dir,
      'kitbase-20260101T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-01T01:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260102T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-02T01:00:00Z',
    );
    addBackup(
      dir,
      'kitbase-20260103T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-03T01:00:00Z',
    );
    // A valid newer .json without a .dump file is not counted.
    writeFileSync(
      join(dir, 'kitbase-20260104T010000Z-v0.5.0-pre-upgrade.json'),
      meta('pre-upgrade', '2026-01-04T01:00:00Z'),
    );
    // Broken metadata and missing created_at are not counted either.
    writeFileSync(
      join(dir, 'kitbase-20260105T010000Z-v0.5.0-pre-upgrade.json'),
      '{ broken\n',
    );
    writeFileSync(
      join(dir, 'kitbase-20260105T010000Z-v0.5.0-pre-upgrade.dump'),
      'dump\n',
    );
    writeFileSync(
      join(dir, 'kitbase-20260106T010000Z-v0.5.0-pre-upgrade.json'),
      '{"kind":"pre-upgrade"}\n',
    );
    writeFileSync(
      join(dir, 'kitbase-20260106T010000Z-v0.5.0-pre-upgrade.dump'),
      'dump\n',
    );
    // A file name outside the backup name pattern is ignored.
    writeFileSync(
      join(dir, 'kitbase-bad name.json'),
      meta('pre-upgrade', '2026-01-07T01:00:00Z'),
    );
    writeFileSync(join(dir, 'kitbase-bad name.dump'), 'dump\n');
    const result = runBackups(dir);
    expect(result.status).toBe(0);
    expect(lines(result.stdout)).toEqual([oldest]);
  });
});

describe('cleanup_databases (ADR-023 §2, §7)', () => {
  it('lists only removable leftover database names', () => {
    const input = [
      'kitbase',
      'kitbase_pre_upgrade',
      'kitbase_failed_20260101_000000',
      'kitbase_before_restore_20260102_235959',
      'kitbase_drill_20260103_120000',
      'kitbase_restore',
      'kitbase_failed_x',
      'kitbase_failed_2026010_000000',
      'kitbase_failed_20260101_000000;drop database kitbase',
      ' kitbase_failed_20260101_000000',
      'kitbase_failed_20260101_000000 ',
      'kitbase_drill_20260101_000000 extra',
      'kitbase_restore_extra',
      'kitbase_before_restore_20260101_00000',
      '',
    ].join('\n');
    const result = bash(
      'source "$1" help >/dev/null; cleanup_databases',
      [],
      input,
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(
      [
        'kitbase_failed_20260101_000000',
        'kitbase_before_restore_20260102_235959',
        'kitbase_drill_20260103_120000',
        'kitbase_restore',
        '',
      ].join('\n'),
    );
  });
});

interface CleanupFixture {
  dir: string;
  install: string;
  backups: string;
  trace: string;
}

function makeCleanupInstall(): CleanupFixture {
  const dir = tempDir();
  const install = join(dir, 'install');
  const backups = join(install, 'backups');
  mkdirSync(backups, { recursive: true });
  writeFileSync(
    join(install, 'kitbase.env'),
    `KITBASE_DOMAIN=Example.Test\nKITBASE_BACKUP_DIR=${backups}\n`,
  );
  const trace = join(dir, 'trace.log');
  writeFileSync(trace, '');
  return { dir, install, backups, trace };
}

interface CleanupOptions {
  args?: string[];
  answer?: string;
  list?: string;
  listFail?: boolean;
  dropFail?: string;
}

function runCleanup(f: CleanupFixture, options: CleanupOptions = {}) {
  const body = `
script="$1"; install="$2"; trace="$3"; list="$4"; list_fail="$5"; drop_fail="$6"
shift 6
source "$script" help >/dev/null
HERE="$install"
ENV_FILE="$install/kitbase.env"
compose() {
  printf 'compose %s\\n' "$*" >>"$trace"
  if [[ "$1" == exec ]]; then
    if [[ "$list_fail" == 1 ]]; then
      printf 'psql: error\\n' >&2
      return 1
    fi
    printf '%s\\n' "$list"
    return 0
  fi
  return 0
}
wait_healthy() { printf 'wait_healthy %s\\n' "$*" >>"$trace"; }
show_logs() { :; }
restore_step() {
  printf 'restore_step %s\\n' "$*" >>"$trace"
  if [[ "$1" == drop && -n "$drop_fail" && "$2" == "$drop_fail" ]]; then
    return 1
  fi
  return 0
}
cmd_cleanup "$@"
`;
  const result = bash(
    body,
    [
      f.install,
      f.trace,
      options.list ?? '',
      options.listFail ? '1' : '',
      options.dropFail ?? '',
      ...(options.args ?? []),
    ],
    options.answer ?? '',
  );
  return { ...result, trace: readFileSync(f.trace, 'utf8') };
}

describe('cmd_cleanup (ADR-023 §2, §6, §7)', () => {
  it('prints Nothing to clean up and asks nothing when there is nothing to remove', () => {
    const f = makeCleanupInstall();
    const scheduled = addBackup(
      f.backups,
      'kitbase-20260101T030000Z-v0.6.0-scheduled.dump',
      'scheduled',
      '2026-01-01T03:00:00Z',
    );
    const manual = addBackup(
      f.backups,
      'kitbase-20260101T040000Z-v0.6.0-manual.dump',
      'manual',
      '2026-01-01T04:00:00Z',
    );
    const result = runCleanup(f, {
      list: 'kitbase\nkitbase_pre_upgrade\n',
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Nothing to clean up.');
    expect(result.stdout).not.toContain('Type the domain');
    expect(result.trace).toContain('compose up --detach postgres');
    expect(result.trace).toContain('wait_healthy postgres');
    expect(result.trace).not.toContain('restore_step');
    expect(existsSync(join(f.backups, scheduled))).toBe(true);
    expect(existsSync(join(f.backups, manual))).toBe(true);
  });

  it('deletes nothing when the domain is not confirmed', () => {
    const f = makeCleanupInstall();
    const db = 'kitbase_failed_20260101_000000';
    const backup = addBackup(
      f.backups,
      'kitbase-20260101T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-01T01:00:00Z',
    );
    addBackup(
      f.backups,
      'kitbase-20260102T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-02T01:00:00Z',
    );
    addBackup(
      f.backups,
      'kitbase-20260103T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-03T01:00:00Z',
    );
    const result = runCleanup(f, {
      list: `kitbase\nkitbase_pre_upgrade\n${db}\n`,
      answer: 'wrong.test\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'cleanup.not_confirmed: not confirmed, nothing was changed',
    );
    expect(result.stdout).toContain(db);
    expect(result.stdout).toContain(backup);
    expect(result.stdout).toContain('example.test');
    expect(result.trace).not.toContain('restore_step drop');
    expect(result.trace).not.toContain('restore_step record');
    expect(existsSync(join(f.backups, backup))).toBe(true);
    expect(existsSync(join(f.backups, jsonName(backup)))).toBe(true);
  });

  it('removes the confirmed leftovers, records ok and keeps protected backups', () => {
    const f = makeCleanupInstall();
    mkdirSync(join(f.install, 'previous'), { recursive: true });
    const protectedName = addBackup(
      f.backups,
      'kitbase-20260101T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-01T01:00:00Z',
    );
    const droppedUpgrade = addBackup(
      f.backups,
      'kitbase-20260102T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-02T01:00:00Z',
    );
    const keptUpgradeNewer = addBackup(
      f.backups,
      'kitbase-20260103T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-03T01:00:00Z',
    );
    const keptUpgradeNewest = addBackup(
      f.backups,
      'kitbase-20260104T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-04T01:00:00Z',
    );
    writeFileSync(
      join(f.install, 'previous', 'upgrade.record'),
      `from=0.5.0\nto=0.6.0\nbackup=${protectedName}\nupgraded_at=2026-01-04T00:00:00Z\n`,
    );
    const droppedManual = addBackup(
      f.backups,
      'kitbase-20260101T040000Z-v0.5.0-manual.dump',
      'manual',
      '2026-01-01T04:00:00Z',
    );
    const keptManualNewer = addBackup(
      f.backups,
      'kitbase-20260102T040000Z-v0.5.0-manual.dump',
      'manual',
      '2026-01-02T04:00:00Z',
    );
    const keptManualNewest = addBackup(
      f.backups,
      'kitbase-20260103T040000Z-v0.5.0-manual.dump',
      'manual',
      '2026-01-03T04:00:00Z',
    );
    const drops = [
      'kitbase_failed_20260101_000000',
      'kitbase_before_restore_20260102_000000',
      'kitbase_drill_20260103_000000',
      'kitbase_restore',
    ];
    const list = [
      'kitbase',
      'kitbase_pre_upgrade',
      ...drops,
      'kitbase_failed_x',
    ].join('\n');
    const result = runCleanup(f, {
      args: ['--manual'],
      list: `${list}\n`,
      answer: '  EXAMPLE.test  \n',
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');

    const dropLines = result.trace
      .split('\n')
      .filter((line) => line.startsWith('restore_step drop '));
    expect(dropLines).toEqual(drops.map((db) => `restore_step drop ${db}`));
    expect(result.trace).not.toContain('restore_step drop kitbase\n');
    expect(result.trace).not.toContain('restore_step drop kitbase_pre_upgrade');

    const recordLine = result.trace
      .split('\n')
      .find((line) => line.startsWith('restore_step record cleanup ok '));
    expect(recordLine).toBeDefined();
    const details = JSON.parse(
      (recordLine ?? '').slice((recordLine ?? '').indexOf('{')),
    ) as { databases: number; backup_files: number; duration_ms: number };
    expect(details.databases).toBe(drops.length);
    expect(details.backup_files).toBe(2);
    expect(details.duration_ms).toBeGreaterThanOrEqual(0);

    const remaining = readdirSync(f.backups).sort();
    const expectedRemaining = [
      protectedName,
      jsonName(protectedName),
      keptUpgradeNewer,
      jsonName(keptUpgradeNewer),
      keptUpgradeNewest,
      jsonName(keptUpgradeNewest),
      keptManualNewer,
      jsonName(keptManualNewer),
      keptManualNewest,
      jsonName(keptManualNewest),
    ].sort();
    expect(remaining).toEqual(expectedRemaining);
    expect(existsSync(join(f.backups, droppedUpgrade))).toBe(false);
    expect(existsSync(join(f.backups, jsonName(droppedUpgrade)))).toBe(false);
    expect(existsSync(join(f.backups, droppedManual))).toBe(false);
    expect(existsSync(join(f.backups, jsonName(droppedManual)))).toBe(false);
    expect(result.stdout).toContain('Removed 4 database(s) and 2 backup(s).');
    expect(existsSync(join(f.install, '.ops.lock.d'))).toBe(false);
  });

  it('stops before deleting anything when the database list cannot be read', () => {
    const f = makeCleanupInstall();
    const backup = addBackup(
      f.backups,
      'kitbase-20260101T010000Z-v0.5.0-pre-upgrade.dump',
      'pre-upgrade',
      '2026-01-01T01:00:00Z',
    );
    const result = runCleanup(f, { listFail: true });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cleanup.failed:');
    expect(result.stderr).toContain('nothing was changed');
    expect(result.trace).not.toContain('restore_step');
    expect(existsSync(join(f.backups, backup))).toBe(true);
  });

  it('warns, continues and records cleanup.failed when an item cannot be removed', () => {
    const f = makeCleanupInstall();
    const failing = 'kitbase_failed_20260101_000000';
    const other = 'kitbase_drill_20260102_000000';
    const result = runCleanup(f, {
      list: `${failing}\n${other}\n`,
      answer: 'example.test\n',
      dropFail: failing,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`could not remove the database ${failing}`);
    expect(result.stderr).toContain('cleanup.failed:');
    const dropLines = result.trace
      .split('\n')
      .filter((line) => line.startsWith('restore_step drop '));
    expect(dropLines).toEqual([
      `restore_step drop ${failing}`,
      `restore_step drop ${other}`,
    ]);
    expect(result.trace).toContain(
      'restore_step record cleanup failed cleanup.failed ',
    );
    expect(result.trace).not.toContain('restore_step record cleanup ok');
  });

  it('rejects options other than --manual', () => {
    const f = makeCleanupInstall();
    const result = runCleanup(f, { args: ['--bogus'] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('usage: ./kitbase cleanup [--manual]');
    expect(result.trace).toBe('');
  });
});

describe('cmd_drop (kitbase-restore.sh)', () => {
  function runRestore(args: string[], bin: string) {
    const result = spawnSync('bash', [restoreScript, ...args], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      },
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  function fakeBin(): string {
    const bin = join(tempDir(), 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'psql'), '#!/usr/bin/env bash\nexit 0\n');
    chmodSync(join(bin, 'psql'), 0o755);
    return bin;
  }

  it('accepts a before_restore name for drop only', () => {
    const bin = fakeBin();
    const name = 'kitbase_before_restore_20260102_235959';
    expect(runRestore(['drop', name], bin).status).toBe(0);
    expect(runRestore(['drop', 'kitbase_restore'], bin).status).toBe(0);
    const bad = runRestore(['drop', 'kitbase'], bin);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('restore.usage');
    const created = runRestore(['create', name], bin);
    expect(created.status).toBe(1);
    expect(created.stderr).toContain('restore.usage');
  });
});
