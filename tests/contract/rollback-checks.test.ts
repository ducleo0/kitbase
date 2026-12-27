import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// C14-S05 / ADR-023 §2 "Giới hạn của rollback": the read-only checks of
// ./kitbase rollback before anything changes. rollback_prepare is a shell
// function of infra/selfhost/kitbase; sourcing it with `help` keeps this test
// free of Docker and of a built install.
const script = fileURLToPath(
  new URL('../../infra/selfhost/kitbase', import.meta.url),
);

const OLD = '0.5.0';
const NEW = '0.6.0';
const BACKUP = `kitbase-20260101T0000Z-v${OLD}-pre-upgrade.dump`;
const BACKUP_JSON = `${BACKUP.slice(0, -'.dump'.length)}.json`;
const UPGRADED_AT = '2026-01-01T00:00:00Z';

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
  const dir = mkdtempSync(join(tmpdir(), 'kb-rollback-'));
  directories.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const release = (version: string) =>
  `${JSON.stringify(
    {
      version,
      build: 'test',
      migrations: [],
      modules: [],
      config: [],
    },
    null,
    2,
  )}\n`;

function record(
  fields: Partial<
    Record<'from' | 'to' | 'backup' | 'upgraded_at', string>
  > = {},
) {
  const value = {
    from: OLD,
    to: NEW,
    backup: BACKUP,
    upgraded_at: UPGRADED_AT,
    ...fields,
  };
  return `from=${value.from}\nto=${value.to}\nbackup=${value.backup}\nupgraded_at=${value.upgraded_at}\n`;
}

function meta(overrides: Record<string, unknown> = {}) {
  return `${JSON.stringify(
    {
      format: 1,
      file: BACKUP,
      kind: 'pre-upgrade',
      created_at: '2026-01-01T00:00:00Z',
      kitbase_version: OLD,
      build: 'test',
      data_version: OLD,
      last_migration: '0001_init.sql',
      postgres_version: '16.0',
      size: 5,
      sha256: 'a'.repeat(64),
      ...overrides,
    },
    null,
    2,
  )}\n`;
}

interface Fixture {
  dir: string;
  install: string;
  backups: string;
  prev: string;
  recordPath: string;
  envPath: string;
}

function makeInstall(): Fixture {
  const dir = tempDir();
  const install = join(dir, 'install');
  const backups = join(install, 'backups');
  const prev = join(install, 'previous', OLD);
  mkdirSync(prev, { recursive: true });
  mkdirSync(backups);
  const recordPath = join(install, 'previous', 'upgrade.record');
  const envPath = join(install, 'kitbase.env');
  writeFileSync(join(install, 'release.json'), release(NEW));
  writeFileSync(envPath, 'KITBASE_DOMAIN=example.test\n');
  writeFileSync(recordPath, record());
  writeFileSync(
    join(prev, 'compose.yaml'),
    [
      'services:',
      '  postgres:',
      '    image: postgres:16-alpine',
      '  caddy:',
      '    image: caddy:2.8-alpine',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(prev, 'Caddyfile'),
    'example.test {\n  reverse_proxy api:3000\n}\n',
  );
  writeFileSync(join(prev, 'kitbase'), '#!/usr/bin/env bash\n');
  writeFileSync(join(prev, 'release.json'), release(OLD));
  writeFileSync(join(backups, BACKUP), 'dump\n');
  writeFileSync(join(backups, BACKUP_JSON), meta());
  return { dir, install, backups, prev, recordPath, envPath };
}

type Snapshot = Record<string, { content: string; mode: number }>;

function snapshot(dir: string): Snapshot {
  const files: Snapshot = {};
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(dir, rel), {
      withFileTypes: true,
    }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        const full = join(dir, path);
        files[path] = {
          content: readFileSync(full).toString('base64'),
          mode: statSync(full).mode & 0o777,
        };
      }
    }
  };
  walk('');
  return files;
}

function runPrepare(install: string) {
  const before = snapshot(install);
  const result = bash(
    `
    script="$1"; install="$2"
    source "$script" help >/dev/null
    INSTALL="$install"
    rc=0
    rollback_prepare || rc=$?
    printf 'rc=%s\\nold=%s\\nnew=%s\\nbackup=%s\\nupgraded=%s\\n' \\
      "$rc" "$RB_OLD" "$RB_NEW" "$RB_BACKUP" "$RB_UPGRADED_AT"
    `,
    [install],
  );
  const after = snapshot(install);
  const fields: Record<string, string> = {};
  for (const line of result.stdout.split('\n')) {
    const at = line.indexOf('=');
    if (at > 0) fields[line.slice(0, at)] = line.slice(at + 1);
  }
  return { ...result, before, after, fields };
}

function expectRefused(
  result: ReturnType<typeof runPrepare>,
  code: string,
  ...fragments: string[]
) {
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(code);
  expect(result.stderr).toMatch(/; nothing was changed\s*$/);
  for (const fragment of fragments) expect(result.stderr).toContain(fragment);
  expect(result.after).toEqual(result.before);
}

describe('rollback_prepare (ADR-023 §2)', () => {
  it('accepts the previous release and its pre-upgrade backup', () => {
    const f = makeInstall();
    const result = runPrepare(f.install);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.fields.rc).toBe('0');
    expect(result.fields.old).toBe(OLD);
    expect(result.fields.new).toBe(NEW);
    expect(result.fields.backup).toBe(join(f.backups, BACKUP));
    expect(result.fields.upgraded).toBe(UPGRADED_AT);
    expect(result.after).toEqual(result.before);
  });

  it('accepts a backup name with the collision suffix', () => {
    const f = makeInstall();
    const suffixed = `kitbase-20260101T0000Z-v${OLD}-pre-upgrade-2.dump`;
    rmSync(join(f.backups, BACKUP));
    rmSync(join(f.backups, BACKUP_JSON));
    writeFileSync(join(f.backups, suffixed), 'dump\n');
    writeFileSync(
      join(f.backups, `${suffixed.slice(0, -'.dump'.length)}.json`),
      meta({ file: suffixed }),
    );
    writeFileSync(f.recordPath, record({ backup: suffixed }));
    const result = runPrepare(f.install);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.fields.backup).toBe(join(f.backups, suffixed));
  });

  it('refuses when there is no upgrade record', () => {
    const f = makeInstall();
    rmSync(f.recordPath);
    expectRefused(runPrepare(f.install), 'rollback.missing_previous');
  });

  it('refuses when the record is for a different running release', () => {
    const f = makeInstall();
    writeFileSync(f.recordPath, record({ to: '0.7.0' }));
    expectRefused(runPrepare(f.install), 'rollback.missing_previous');
  });

  it('prints nothing to do and returns 3 when already at the version before the upgrade', () => {
    const f = makeInstall();
    writeFileSync(f.recordPath, record({ from: NEW, to: '0.7.0' }));
    const result = runPrepare(f.install);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.fields.rc).toBe('3');
    expect(result.stdout).toContain(
      `Kitbase is already at version ${NEW} (the version before the upgrade): nothing to do.`,
    );
    expect(result.after).toEqual(result.before);
  });

  it('refuses when a file of the previous release is missing', () => {
    const f = makeInstall();
    rmSync(join(f.prev, 'Caddyfile'));
    expectRefused(
      runPrepare(f.install),
      'rollback.missing_previous',
      'Caddyfile',
    );
  });

  it('refuses a release name with a path in the record', () => {
    const f = makeInstall();
    writeFileSync(f.recordPath, record({ from: '../0.5.0' }));
    expectRefused(runPrepare(f.install), 'rollback.missing_previous');
  });

  it('refuses when the previous release is not older than the running one', () => {
    const f = makeInstall();
    writeFileSync(f.recordPath, record({ from: '0.7.0' }));
    expectRefused(runPrepare(f.install), 'rollback.missing_previous');
  });

  it('refuses when the previous compose.yaml needs kitbase-backup.sh and it is missing', () => {
    const f = makeInstall();
    writeFileSync(
      join(f.prev, 'compose.yaml'),
      'services:\n  backup:\n    volumes:\n      - ./kitbase-backup.sh:/opt/kitbase/kitbase-backup.sh:ro\n',
    );
    expectRefused(
      runPrepare(f.install),
      'rollback.missing_previous',
      'kitbase-backup.sh',
    );
    const withBackup = makeInstall();
    writeFileSync(
      join(withBackup.prev, 'compose.yaml'),
      'services:\n  backup:\n    volumes:\n      - ./kitbase-backup.sh:/opt/kitbase/kitbase-backup.sh:ro\n',
    );
    writeFileSync(
      join(withBackup.prev, 'kitbase-backup.sh'),
      '#!/usr/bin/env bash\n',
    );
    const ok = runPrepare(withBackup.install);
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);
  });

  it('refuses when the previous release.json names another version', () => {
    const f = makeInstall();
    writeFileSync(join(f.prev, 'release.json'), release('0.4.0'));
    expectRefused(runPrepare(f.install), 'rollback.missing_previous');
  });

  it('refuses when the pre-upgrade backup name is not valid', () => {
    const f = makeInstall();
    writeFileSync(f.recordPath, record({ backup: `../backups/${BACKUP}` }));
    expectRefused(runPrepare(f.install), 'rollback.missing_backup');
  });

  it('refuses when the .dump file is missing', () => {
    const f = makeInstall();
    rmSync(join(f.backups, BACKUP));
    expectRefused(runPrepare(f.install), 'rollback.missing_backup', BACKUP);
  });

  it('refuses when the .json file is missing', () => {
    const f = makeInstall();
    rmSync(join(f.backups, BACKUP_JSON));
    expectRefused(
      runPrepare(f.install),
      'rollback.missing_backup',
      BACKUP_JSON,
    );
  });

  it('refuses when the backup is not kind pre-upgrade', () => {
    const f = makeInstall();
    writeFileSync(join(f.backups, BACKUP_JSON), meta({ kind: 'manual' }));
    expectRefused(runPrepare(f.install), 'rollback.missing_backup');
  });

  it('refuses when the backup data_version is another release', () => {
    const f = makeInstall();
    writeFileSync(
      join(f.backups, BACKUP_JSON),
      meta({ data_version: '0.4.0' }),
    );
    expectRefused(runPrepare(f.install), 'rollback.missing_backup');
  });

  it('compares kitbase_version when data_version is null', () => {
    const f = makeInstall();
    writeFileSync(
      join(f.backups, BACKUP_JSON),
      meta({ data_version: null, kitbase_version: OLD }),
    );
    const ok = runPrepare(f.install);
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);
    expect(ok.fields.rc).toBe('0');

    const other = makeInstall();
    writeFileSync(
      join(other.backups, BACKUP_JSON),
      meta({ data_version: null, kitbase_version: '0.4.0' }),
    );
    expectRefused(runPrepare(other.install), 'rollback.missing_backup');
  });

  it('finds the backup through KITBASE_BACKUP_DIR in kitbase.env', () => {
    const f = makeInstall();
    const custom = join(f.dir, 'custom-backups');
    mkdirSync(custom);
    writeFileSync(join(custom, BACKUP), 'dump\n');
    writeFileSync(join(custom, BACKUP_JSON), meta());
    rmSync(f.backups, { recursive: true, force: true });
    writeFileSync(
      f.envPath,
      `KITBASE_DOMAIN=example.test\nKITBASE_BACKUP_DIR=${custom}\n`,
    );
    const result = runPrepare(f.install);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.fields.backup).toBe(join(custom, BACKUP));
    expect(result.after).toEqual(result.before);
  });

  it('does not look in the default backups folder when KITBASE_BACKUP_DIR is set', () => {
    const f = makeInstall();
    const custom = join(f.dir, 'custom-backups');
    mkdirSync(custom);
    writeFileSync(
      f.envPath,
      `KITBASE_DOMAIN=example.test\nKITBASE_BACKUP_DIR=${custom}\n`,
    );
    expectRefused(runPrepare(f.install), 'rollback.missing_backup', BACKUP);
  });
});

// C14-S05 T02 / ADR-023 §2: rollback_apply swaps the install back to the
// release in previous/<old> and to the data of the pre-upgrade backup. The
// shell function is run with the Docker-facing helpers replaced by fakes that
// record the command order and the release directory (HERE) they saw.
const OLD_KITBASE =
  '#!/usr/bin/env bash\nprintf \'old:%s\\n\' "${1:-}" >>"$KB_TRACE"\n';
const NEW_KITBASE =
  '#!/usr/bin/env bash\nprintf \'new:%s\\n\' "${1:-}" >>"$KB_TRACE"\n';
const OLD_IMAGE = `kitbase-${OLD}-image-amd64.tar.gz`;
const NEW_IMAGE = `kitbase-${NEW}-image-amd64.tar.gz`;

interface ApplyFixture extends Fixture {
  tmp: string;
  trace: string;
}

function makeApplyInstall(): ApplyFixture {
  const f = makeInstall();
  writeFileSync(join(f.prev, 'kitbase'), OLD_KITBASE);
  chmodSync(join(f.prev, 'kitbase'), 0o755);
  writeFileSync(
    join(f.prev, 'kitbase-restore.sh'),
    '#!/usr/bin/env bash\n# old\n',
  );
  writeFileSync(join(f.prev, OLD_IMAGE), 'old image\n');

  writeFileSync(
    join(f.install, 'compose.yaml'),
    'services:\n  api:\n    image: kitbase:0.6.0\n',
  );
  writeFileSync(join(f.install, 'Caddyfile'), 'new caddy\n');
  writeFileSync(join(f.install, 'kitbase'), NEW_KITBASE);
  chmodSync(join(f.install, 'kitbase'), 0o755);
  writeFileSync(
    join(f.install, 'kitbase-backup.sh'),
    '#!/usr/bin/env bash\n# new only\n',
  );
  writeFileSync(
    join(f.install, 'kitbase-restore.sh'),
    '#!/usr/bin/env bash\n# new\n',
  );
  writeFileSync(join(f.install, 'kitbase.env.example'), 'KITBASE_X=__GEN__\n');
  writeFileSync(join(f.install, 'HUONG-DAN-CAI.md'), 'new guide\n');
  writeFileSync(join(f.install, NEW_IMAGE), 'new image\n');

  const tmp = join(f.dir, 'tmp');
  mkdirSync(tmp);
  const trace = join(f.dir, 'trace.log');
  writeFileSync(trace, '');
  return { ...f, tmp, trace };
}

function topFiles(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isFile()) files[name] = readFileSync(full, 'utf8');
  }
  return files;
}

function rollbackLogs(install: string): string[] {
  const reports = join(install, 'reports');
  if (!existsSync(reports)) return [];
  return readdirSync(reports)
    .filter((name) => name.startsWith('rollback-') && name.endsWith('.log'))
    .sort();
}

function runApply(
  f: ApplyFixture,
  options: {
    fail?: 'backup' | 'migrate' | 'stop' | 'swap';
    skip?: boolean;
  } = {},
) {
  const fail = options.fail ?? '';
  const skip = options.skip ? '1' : '';
  const result = bash(
    `
    script="$1"; install="$2"; tmp="$3"; trace="$4"; fail="$5"
    skip_current="$6"; backups="$7"
    source "$script" help >/dev/null
    export KB_TRACE="$trace"
    INSTALL="$install"
    ROLLBACK_TMP="$tmp"
    RB_OLD="${OLD}"
    RB_NEW="${NEW}"
    RB_BACKUP="$backups/${BACKUP}"
    docker() {
      printf 'docker %s\\n' "$*" >>"$trace"
      if [[ "$1 $2" == "image inspect" && "$3" == "kitbase:${OLD}" ]]; then
        [[ -f "$tmp/image.loaded" ]]
        return
      fi
      if [[ "$1" == load ]]; then
        : >"$tmp/image.loaded"
      fi
      return 0
    }
    compose() {
      printf 'compose %s HERE=%s\\n' "$*" "$HERE" >>"$trace"
      if [[ "$fail" == stop && "$1" == stop ]]; then return 1; fi
      if [[ "$*" == *"backup pre-restore"* && "$fail" == backup ]]; then
        printf 'backup: disk full\\n'
        return 1
      fi
      if [[ "$*" == *"backup pre-restore"* ]]; then
        printf 'Backup created: %s/kitbase-20260102T0000Z-v${NEW}-pre-restore.dump\\n' "$backups"
      fi
      return 0
    }
    restore_step() {
      printf 'restore_step %s HERE=%s\\n' "$*" "$HERE" >>"$trace"
      if [[ "$fail" == swap && "$1" == swap ]]; then return 1; fi
      if [[ "$1" == swap ]]; then printf 'kept=%s\\n' "$3"; fi
      if [[ "$1" == revoke ]]; then printf 'sessions=0\\nlogin_codes=0\\n'; fi
      return 0
    }
    migrate_on() {
      printf 'migrate_on %s HERE=%s\\n' "$*" "$HERE" >>"$trace"
      if [[ "$fail" == migrate && "$1" == migrate ]]; then return 1; fi
      return 0
    }
    cmd_up() { printf 'cmd_up\\n' >>"$trace"; return 0; }
    rollback_apply
    `,
    [f.install, f.tmp, f.trace, fail, skip, f.backups],
  );
  return { ...result, trace: readFileSync(f.trace, 'utf8') };
}

function expectUntouched(
  f: ApplyFixture,
  before: Record<string, string>,
  result: ReturnType<typeof runApply>,
) {
  expect(result.status).toBe(1);
  expect(topFiles(f.install)).toEqual(before);
  expect(
    readdirSync(f.install).filter((name) => name.endsWith('.rollback-new')),
  ).toEqual([]);
  expect(existsSync(join(f.install, 'previous', OLD))).toBe(true);
  expect(result.trace).toContain('cmd_up');
  expect(result.trace).not.toContain('old:up');
  expect(result.trace).not.toContain('restore_step record rollback ok');
}

describe('rollback_apply (ADR-023 §2)', () => {
  it('goes back in order and leaves the previous release in place', () => {
    const f = makeApplyInstall();
    const result = runApply(f);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);

    const lines = result.trace.split('\n').filter(Boolean);
    const at = (needle: string) => {
      const index = lines.findIndex((line) => line.includes(needle));
      expect(index, needle).toBeGreaterThanOrEqual(0);
      return index;
    };
    const prev = join(f.install, 'previous', OLD);
    const stop = at('compose stop caddy api workers backup');
    const backup = at('backup backup pre-restore');
    const create = at('restore_step create kitbase_restore');
    const bootstrap = at('migrate_on bootstrap kitbase_restore');
    const load = at(`restore_step load kitbase_restore /restore/${BACKUP}`);
    const migrate = at('migrate_on migrate kitbase_restore');
    const revoke = at('restore_step revoke kitbase_restore');
    const swap = at(
      'restore_step swap kitbase_restore kitbase_before_restore_',
    );
    const up = at('old:up');
    const record = at('restore_step record rollback ok');
    const fresh = at('old:backup');
    expect(stop).toBeLessThan(backup);
    expect(backup).toBeLessThan(create);
    expect(create).toBeLessThan(bootstrap);
    expect(bootstrap).toBeLessThan(load);
    expect(load).toBeLessThan(migrate);
    expect(migrate).toBeLessThan(revoke);
    expect(revoke).toBeLessThan(swap);
    expect(swap).toBeLessThan(up);
    expect(up).toBeLessThan(record);
    expect(record).toBeLessThan(fresh);

    for (const line of [bootstrap, migrate].map((i) => lines[i])) {
      expect(line).toContain(`HERE=${prev}`);
    }
    for (const i of [stop, backup, create, load, revoke, swap, record]) {
      expect(lines[i]).toContain(`HERE=${f.install}`);
    }
    expect(result.trace).not.toContain('new:');
    expect(result.trace).not.toContain('cmd_up');

    // The install holds the previous release's files and script.
    expect(readFileSync(join(f.install, 'kitbase'), 'utf8')).toBe(OLD_KITBASE);
    expect(readFileSync(join(f.install, 'release.json'), 'utf8')).toBe(
      release(OLD),
    );
    expect(readFileSync(join(f.install, 'Caddyfile'), 'utf8')).toBe(
      'example.test {\n  reverse_proxy api:3000\n}\n',
    );
    expect(existsSync(join(f.install, OLD_IMAGE))).toBe(true);
    expect(existsSync(join(f.install, NEW_IMAGE))).toBe(false);
    expect(existsSync(join(f.install, 'kitbase-backup.sh'))).toBe(false);
    expect(existsSync(join(f.install, 'previous'))).toBe(false);

    const restoredAt = readFileSync(join(f.backups, '.restored-at'), 'utf8');
    expect(restoredAt.trim()).toMatch(/^[0-9]+$/);

    const logs = rollbackLogs(f.install);
    expect(logs).toHaveLength(1);
    expect(statSync(join(f.install, 'reports')).mode & 0o777).toBe(0o700);
    const logPath = join(f.install, 'reports', logs[0] ?? '');
    expect(statSync(logPath).mode & 0o777).toBe(0o600);
    const log = readFileSync(logPath, 'utf8');
    expect(log).toContain(`version_from=${NEW}`);
    expect(log).toContain(`version_to=${OLD}`);
    expect(log).toContain('started_at=');
    expect(log).toContain('step 1 prepare');
    expect(log).toContain('step 8 record');
    expect(log.trimEnd().split('\n').at(-1)).toBe('result=ok');
    expect(log).not.toContain('example.test');
    expect(log).not.toContain(BACKUP);

    expect(result.stdout).toContain(`Kitbase ${NEW} → ${OLD}`);
  });

  it('skips the current backup with --skip-current-backup', () => {
    const f = makeApplyInstall();
    const result = runApply(f, { skip: true });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.trace).not.toContain('pre-restore');
    const record = result.trace
      .split('\n')
      .find((line) => line.includes('restore_step record rollback ok'));
    expect(record).toContain('"pre_restore_file":null');
  });

  it('leaves everything as it was when migrate fails', () => {
    const f = makeApplyInstall();
    const before = topFiles(f.install);
    const result = runApply(f, { fail: 'migrate' });
    expect(result.stderr).toContain('rollback.failed:');
    expect(result.stderr).toContain('the current data is unchanged');
    expectUntouched(f, before, result);
    expect(result.trace).not.toContain('restore_step swap');

    const prev = join(f.install, 'previous', OLD);
    expect(result.trace).toContain(
      `migrate_on bootstrap kitbase_restore HERE=${prev}`,
    );
    expect(result.trace).toContain(
      `migrate_on migrate kitbase_restore HERE=${prev}`,
    );
    expect(result.trace).toContain('restore_step drop kitbase_restore');
    const log = readFileSync(
      join(f.install, 'reports', rollbackLogs(f.install)[0] ?? ''),
      'utf8',
    );
    expect(log).toContain('result=failed rollback.failed');
  });

  it('leaves everything as it was when the swap fails', () => {
    const f = makeApplyInstall();
    const before = topFiles(f.install);
    const result = runApply(f, { fail: 'swap' });
    expect(result.stderr).toContain('rollback.failed:');
    expect(result.stderr).toContain('the current data is unchanged');
    expectUntouched(f, before, result);
    expect(result.trace).toContain('restore_step swap kitbase_restore');
    expect(result.trace).toContain('restore_step drop kitbase_restore');
    const log = readFileSync(
      join(f.install, 'reports', rollbackLogs(f.install)[0] ?? ''),
      'utf8',
    );
    expect(log).toContain('result=failed rollback.failed');
  });

  it('leaves everything as it was when the current backup fails', () => {
    const f = makeApplyInstall();
    const before = topFiles(f.install);
    const result = runApply(f, { fail: 'backup' });
    expect(result.stderr).toContain('rollback.current_backup_failed');
    expect(result.stderr).toContain('--skip-current-backup');
    expectUntouched(f, before, result);
    expect(result.trace).not.toContain('restore_step swap');
    expect(result.trace).not.toContain('restore_step create');
    const log = readFileSync(
      join(f.install, 'reports', rollbackLogs(f.install)[0] ?? ''),
      'utf8',
    );
    expect(log).toContain('result=failed rollback.current_backup_failed');
  });
});
