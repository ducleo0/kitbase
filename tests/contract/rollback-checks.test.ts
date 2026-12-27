import { spawnSync } from 'node:child_process';
import {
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
