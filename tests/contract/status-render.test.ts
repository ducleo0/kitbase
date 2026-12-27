import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildStatus,
  parseFacts,
  renderText,
  UNREADABLE,
  type ServiceName,
  type Status,
} from '../../packages/platform/ops/status.js';

// C14-S06 / ADR-023 §8: the status renderer turns the raw facts collected by
// ./kitbase status into warnings, reminders and readable sections. Missing
// parts say "cannot be read" instead of failing the command.

const DAY_SECONDS = 86_400;
const HOUR_SECONDS = 3_600;
const NOW = Date.UTC(2026, 11, 27, 0, 0, 0) / 1000;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const SERVICE_ORDER: readonly ServiceName[] = [
  'api',
  'workers',
  'postgres',
  'caddy',
  'backup',
];

function opensslDate(ms: number): string {
  const date = new Date(ms);
  const month = MONTHS[date.getUTCMonth()] ?? 'Jan';
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');
  return `${month} ${day} ${hours}:${minutes}:${seconds} ${String(date.getUTCFullYear())} GMT`;
}

function isoSecondsAgo(seconds: number): string {
  return new Date((NOW - seconds) * 1000).toISOString();
}

function opRun(
  kind: string,
  secondsBefore: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    kind,
    finished_at: isoSecondsAgo(secondsBefore),
    outcome: 'ok',
    code: null,
    version: '1.4.0',
    details: {},
    ...overrides,
  };
}

function healthyDb(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    migrate: opRun('migrate', 5 * HOUR_SECONDS),
    upgrade: opRun('upgrade', 2 * DAY_SECONDS, {
      details: { from_version: '1.3.0', to_version: '1.4.0' },
    }),
    backupOk: opRun('backup', 4 * HOUR_SECONDS, {
      details: { size: 1_000_000 },
    }),
    backupFailed: null,
    backupMissed: null,
    drill: opRun('drill', 5 * DAY_SECONDS),
    alerts: [],
    jobFailures: [],
    databases: [],
    ...overrides,
  };
}

const DEFAULT_BACKUP_FILES: Array<Record<string, unknown>> = [
  {
    kind: 'scheduled',
    created_at: isoSecondsAgo(4 * HOUR_SECONDS),
    size: 1_000_000,
    file: '/var/lib/kitbase/backups/kitbase-a.dump',
  },
];

interface FixtureOptions {
  version?: string | null;
  build?: string | null;
  services?: Partial<Record<ServiceName, string | null>>;
  certNotAfter?: string | null;
  diskFreeKb?: number | null;
  backupHours?: string | null;
  offsite?: string | null;
  backupFiles?: Array<Record<string, unknown>>;
  pendingRest?: string[];
  db?: unknown;
}

function fixtureText(options: FixtureOptions = {}): string {
  const lines: string[] = [`now\t${String(NOW)}`];
  const version = options.version === undefined ? '1.4.0' : options.version;
  if (version !== null) lines.push(`version\t${version}`);
  const build = options.build === undefined ? 'abc1234' : options.build;
  if (build !== null) lines.push(`build\t${build}`);

  const serviceDefaults: Record<ServiceName, string> = {
    api: 'running healthy 0 0',
    workers: 'running - 0 0',
    postgres: 'running healthy 0 0',
    caddy: 'running - 0 0',
    backup: 'running - 0 0',
  };
  for (const name of SERVICE_ORDER) {
    const override = options.services?.[name];
    const value = override === undefined ? serviceDefaults[name] : override;
    if (value === null) {
      lines.push(`service\t${name}\t`);
    } else {
      lines.push(`service\t${name}\t${value}`);
    }
  }

  const certNotAfter =
    options.certNotAfter === undefined
      ? opensslDate(NOW * 1000 + 20 * DAY_SECONDS * 1000)
      : options.certNotAfter;
  lines.push(`cert_not_after\t${certNotAfter === null ? '' : certNotAfter}`);

  const diskFreeKb =
    options.diskFreeKb === undefined ? 10 * 1024 * 1024 : options.diskFreeKb;
  lines.push(`disk_free_kb\t${diskFreeKb === null ? '' : String(diskFreeKb)}`);

  const backupHours =
    options.backupHours === undefined ? '3,14' : options.backupHours;
  lines.push(`backup_hours\t${backupHours === null ? '' : backupHours}`);

  const offsite = options.offsite === undefined ? 'yes' : options.offsite;
  lines.push(`offsite\t${offsite === null ? '' : offsite}`);

  for (const file of options.backupFiles ?? DEFAULT_BACKUP_FILES) {
    lines.push(`backup_file\t${JSON.stringify(file)}`);
  }
  for (const pending of options.pendingRest ?? []) {
    lines.push(`pending\t${pending}`);
  }

  if (options.db === undefined) {
    lines.push(`db\t${JSON.stringify(healthyDb())}`);
  } else if (options.db !== null) {
    lines.push(
      `db\t${typeof options.db === 'string' ? options.db : JSON.stringify(options.db)}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

function statusFrom(options: FixtureOptions = {}): Status {
  return buildStatus(parseFacts(fixtureText(options)));
}

function warningCodes(status: Status): string[] {
  return status.warnings.map((warning) => warning.code);
}

function pendingLine(
  outcome: string,
  code: string,
  secondsBefore: number,
  details = '{}',
): string {
  const at = isoSecondsAgo(secondsBefore);
  return [outcome, code, at, at, details].join('\t');
}

function dbWithBackupOk(secondsBefore: number): Record<string, unknown> {
  return healthyDb({ backupOk: opRun('backup', secondsBefore) });
}

describe('parseFacts and buildStatus', () => {
  it('reports no warnings when every service, certificate, backup and disk is healthy', () => {
    const status = statusFrom();
    expect(status.warnings).toEqual([]);
    expect(status.reminders).toEqual([]);
    const text = renderText(status);
    expect(text).toContain('Kitbase status at 27/12/2026 07:00 (Vietnam time)');
    expect(text).toContain('No warnings.');
    expect(text).not.toContain('WARNINGS');
    expect(text).toContain('Version: 1.4.0 (build abc1234)');
    expect(text).toContain('web and API (api): running healthy, restarts 0');
    expect(text).toContain('database (postgres): running healthy, restarts 0');
    expect(text).toContain('HTTPS certificate: expires');
    expect(text).toContain('from 1.3.0 to 1.4.0');
    expect(text).toContain('Last successful: ok at 27/12/2026 03:00');
    expect(text).toContain('Off-site: declared');
    expect(text).toContain('Open alerts');
    expect(text).toContain('Unresolved background job failures');
    expect(text).toContain('Retained databases');
  });

  it('warns when a service is down and points to the troubleshooting guide', () => {
    const status = statusFrom({ services: { workers: 'exited - 137 2' } });
    const down = status.warnings.filter(
      (warning) => warning.code === 'status.service_down',
    );
    expect(down).toHaveLength(1);
    expect(down[0]?.message).toContain('background jobs (workers)');
    expect(down[0]?.message).toContain('Khi gặp lỗi');
    expect(down[0]?.message).toContain('./kitbase logs workers --tail 100');
    const text = renderText(status);
    expect(text).toContain('  ! status.service_down:');
    expect(text).toContain(
      'background jobs (workers): exited (exit 137), restarts 2',
    );
    expect(text.indexOf('WARNINGS')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('WARNINGS')).toBeLessThan(text.indexOf('Version:'));
  });

  it('treats running starting and missing containers as down', () => {
    const status = statusFrom({
      services: { api: 'running starting 0 0', backup: null },
    });
    const down = status.warnings.filter(
      (warning) => warning.code === 'status.service_down',
    );
    expect(down.map((warning) => warning.message)).toEqual([
      expect.stringContaining('web and API (api)'),
      expect.stringContaining('backup service (backup)'),
    ]);
    const text = renderText(status);
    expect(text).toContain('web and API (api): running starting, restarts 0');
    expect(text).toContain(
      'backup service (backup): cannot be read, restarts cannot be read',
    );
  });

  it('renders when the database cannot be read and falls back to backup files and pending rows', () => {
    const status = statusFrom({
      db: null,
      backupFiles: [
        {
          kind: 'scheduled',
          created_at: isoSecondsAgo(30 * HOUR_SECONDS),
          size: 500,
          file: 'kitbase-old.dump',
        },
        {
          kind: 'scheduled',
          created_at: isoSecondsAgo(5 * HOUR_SECONDS),
          size: 700,
          file: 'kitbase-new.dump',
        },
      ],
      pendingRest: [
        pendingLine('failed', 'backup.dump_failed', 6 * HOUR_SECONDS),
        pendingLine('failed', 'backup.dump_failed', 2 * HOUR_SECONDS),
        pendingLine('failed', 'backup.missed', 1 * HOUR_SECONDS),
        pendingLine('ok', '', 30 * 60),
      ],
    });
    expect(warningCodes(status)).toContain('status.database_unreadable');
    const unreadable = status.warnings.find(
      (warning) => warning.code === 'status.database_unreadable',
    );
    expect(unreadable?.message).toContain('./kitbase logs postgres --tail 100');
    expect(unreadable?.message).toContain('Khi gặp lỗi');
    expect(status.operations.migration).toBe(UNREADABLE);
    expect(status.backups.lastOk).toMatchObject({
      source: 'file',
      finishedAt: isoSecondsAgo(5 * HOUR_SECONDS),
      size: 700,
    });
    expect(status.backups.latestSizeBytes).toBe(700);
    expect(status.backups.lastFailed).toMatchObject({
      source: 'pending',
      code: 'backup.dump_failed',
      finishedAt: isoSecondsAgo(2 * HOUR_SECONDS),
    });
    expect(status.backups.lastMissed).toMatchObject({
      source: 'pending',
      code: 'backup.missed',
      finishedAt: isoSecondsAgo(1 * HOUR_SECONDS),
    });
    const text = renderText(status);
    expect(text).toContain('WARNINGS');
    expect(text).toContain('status.database_unreadable');
    expect(text).toContain('Last successful: ok at 27/12/2026 02:00');
    expect(text).toContain('code backup.dump_failed');
    expect(text).toContain('code backup.missed');
  });

  it('marks backup history unreadable when the database is unreadable and no files exist', () => {
    const status = statusFrom({ db: null, backupFiles: [] });
    expect(status.backups.lastOk).toBe(UNREADABLE);
    expect(status.backups.lastFailed).toBe(UNREADABLE);
    expect(status.backups.lastMissed).toBe(UNREADABLE);
    expect(status.backups.latestSizeBytes).toBe(UNREADABLE);
    const text = renderText(status);
    expect(text).toContain('Last successful: cannot be read');
    expect(text).toContain('Last failed: cannot be read');
    expect(text).toContain('Last missed: cannot be read');
  });

  it('warns about the certificate below 14 days and not at 14 or 15 days', () => {
    const thirteen = statusFrom({
      certNotAfter: opensslDate(NOW * 1000 + 13 * DAY_SECONDS * 1000),
    });
    expect(warningCodes(thirteen)).toContain('status.cert_expiring');
    const fourteen = statusFrom({
      certNotAfter: opensslDate(NOW * 1000 + 14 * DAY_SECONDS * 1000),
    });
    expect(warningCodes(fourteen)).not.toContain('status.cert_expiring');
    const fifteen = statusFrom({
      certNotAfter: opensslDate(NOW * 1000 + 15 * DAY_SECONDS * 1000),
    });
    expect(warningCodes(fifteen)).not.toContain('status.cert_expiring');
  });

  it('warns when caddy is running but the certificate cannot be read', () => {
    const status = statusFrom({ certNotAfter: null });
    expect(warningCodes(status)).toContain('status.https_down');
    expect(status.certificate.notAfter).toBe(UNREADABLE);
    expect(renderText(status)).toContain('HTTPS certificate: cannot be read');
  });

  it('uses two consecutive schedule intervals as the backup stale window', () => {
    const singleOk = statusFrom({
      backupHours: '3',
      db: dbWithBackupOk(47 * HOUR_SECONDS),
    });
    expect(warningCodes(singleOk)).not.toContain('status.backup_stale');
    const singleStale = statusFrom({
      backupHours: '3',
      db: dbWithBackupOk(49 * HOUR_SECONDS),
    });
    expect(warningCodes(singleStale)).toContain('status.backup_stale');

    const twiceOk = statusFrom({
      backupHours: '3,14',
      db: dbWithBackupOk(23 * HOUR_SECONDS),
    });
    expect(warningCodes(twiceOk)).not.toContain('status.backup_stale');
    const twiceStale = statusFrom({
      backupHours: '3,14',
      db: dbWithBackupOk(25 * HOUR_SECONDS),
    });
    expect(warningCodes(twiceStale)).toContain('status.backup_stale');

    const thriceOk = statusFrom({
      backupHours: '0,8,16',
      db: dbWithBackupOk(15 * HOUR_SECONDS),
    });
    expect(warningCodes(thriceOk)).not.toContain('status.backup_stale');
    const thriceStale = statusFrom({
      backupHours: '0,8,16',
      db: dbWithBackupOk(17 * HOUR_SECONDS),
    });
    expect(warningCodes(thriceStale)).toContain('status.backup_stale');
  });

  it('warns about stale backups when no successful backup exists', () => {
    const status = statusFrom({
      db: healthyDb({ backupOk: null }),
      backupFiles: [],
    });
    expect(warningCodes(status)).toContain('status.backup_stale');
  });

  it('warns just below the disk safety threshold and not at the threshold', () => {
    // Default newest backup file is 1,000,000 bytes.
    const thresholdBytes = 2 * 1_000_000 + 1_073_741_824;
    const belowKb = Math.floor((thresholdBytes - 1) / 1024);
    const atKb = Math.ceil(thresholdBytes / 1024);
    const below = statusFrom({ diskFreeKb: belowKb });
    expect(warningCodes(below)).toContain('status.disk_low');
    const at = statusFrom({ diskFreeKb: atKb });
    expect(warningCodes(at)).not.toContain('status.disk_low');
  });

  it('renders custom.scale and other open alerts as warnings', () => {
    const status = statusFrom({
      db: healthyDb({
        alerts: [
          {
            key: 'custom.scale:sales.orders',
            kind: 'custom.scale',
            opened_at: isoSecondsAgo(HOUR_SECONDS),
          },
          {
            key: 'backup.failed',
            kind: 'backup.failed',
            opened_at: isoSecondsAgo(2 * HOUR_SECONDS),
          },
        ],
      }),
    });
    const scale = status.warnings.find(
      (warning) => warning.code === 'custom.scale',
    );
    expect(scale?.message).toBe(
      'custom.scale:sales.orders: a workspace has more rows than the supported size in a table with custom fields. No data is damaged; filtering and sorting by custom fields on that table may get slower. Send the ./kitbase report file to your provider (HUONG-DAN-CAI.md, "Khi gặp lỗi").',
    );
    const other = status.warnings.find(
      (warning) => warning.code === 'alert.backup.failed',
    );
    expect(other?.message).toContain('backup.failed');
    expect(other?.message).toContain('Khi gặp lỗi');
    const text = renderText(status);
    expect(text).toContain('  ! custom.scale:');
    expect(text).toContain('backup.failed: backup.failed (opened');
  });

  it('reminds about off-site backups and restore drills', () => {
    const status = statusFrom({
      offsite: '',
      db: healthyDb({ drill: null }),
    });
    expect(status.warnings).toEqual([]);
    expect(status.reminders.map((reminder) => reminder.code)).toEqual([
      'status.offsite_not_declared',
      'status.drill_due',
    ]);
    expect(status.reminders[0]?.message).toContain(
      'KITBASE_OFFSITE_CONFIGURED=yes',
    );
    expect(status.reminders[1]?.message).toContain(
      './kitbase restore --drill <file>',
    );
    const recent = statusFrom({
      offsite: 'yes',
      db: healthyDb({ drill: opRun('drill', 34 * DAY_SECONDS) }),
    });
    expect(recent.reminders).toEqual([]);
    const old = statusFrom({
      offsite: 'no',
      db: healthyDb({ drill: opRun('drill', 36 * DAY_SECONDS) }),
    });
    expect(old.reminders.map((reminder) => reminder.code)).toEqual([
      'status.offsite_not_declared',
      'status.drill_due',
    ]);
    const unreadable = statusFrom({ db: null, offsite: 'yes' });
    expect(unreadable.reminders).toEqual([]);
  });

  it('drops installer-chosen file names and unknown detail keys but keeps versions', () => {
    const unsafeDetails = {
      backup_file: 'backup-NguyenVanA.dump',
      pre_restore_file: 'backup-NguyenVanA.dump',
      file: 'backup-NguyenVanA.dump',
      note: 'NguyenVanA',
    };
    const options: FixtureOptions = {
      db: healthyDb({
        drill: opRun('drill', 5 * DAY_SECONDS, { details: unsafeDetails }),
        upgrade: opRun('upgrade', 2 * DAY_SECONDS, {
          details: {
            ...unsafeDetails,
            from_version: '1.3.0',
            to_version: '1.4.0',
          },
        }),
        backupOk: opRun('backup', 4 * HOUR_SECONDS, {
          details: {
            ...unsafeDetails,
            size: 1_000_000,
            backup_kind: 'manual',
            slot: '2026-12-27T03:00:00+00:00',
          },
        }),
        backupFailed: opRun('backup', 5 * HOUR_SECONDS, {
          outcome: 'failed',
          code: 'backup.dump_failed',
          details: unsafeDetails,
        }),
      }),
      pendingRest: [
        pendingLine(
          'failed',
          'backup.dump_failed',
          6 * HOUR_SECONDS,
          JSON.stringify(unsafeDetails),
        ),
      ],
    };
    const facts = parseFacts(fixtureText(options));
    expect(facts.db?.drill?.details).toEqual({});
    expect(facts.db?.upgrade?.details).toEqual({
      from_version: '1.3.0',
      to_version: '1.4.0',
    });
    expect(facts.db?.backupOk?.details).toEqual({
      size: 1_000_000,
      backup_kind: 'manual',
      slot: '2026-12-27T03:00:00+00:00',
    });
    expect(facts.db?.backupFailed?.details).toEqual({});
    expect(facts.pending[0]?.details).toEqual({});

    const status = statusFrom(options);
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain('NguyenVanA');
    const text = renderText(status);
    expect(text).not.toContain('NguyenVanA');
    expect(serialized).toContain('1.3.0');
    expect(serialized).toContain('1.4.0');
    expect(text).toContain('from 1.3.0 to 1.4.0');
  });

  it('renders each unresolved job failure queue/job type pair with its count', () => {
    const status = statusFrom({
      db: healthyDb({
        jobFailures: [
          { queue: 'emails', job_type: 'send', count: 3 },
          { queue: 'webhooks', job_type: 'deliver', count: 7 },
        ],
      }),
    });
    expect(status.jobFailures).toEqual([
      { queue: 'emails', jobType: 'send', count: 3 },
      { queue: 'webhooks', jobType: 'deliver', count: 7 },
    ]);
    const text = renderText(status);
    expect(text).toContain('  emails/send: 3');
    expect(text).toContain('  webhooks/deliver: 7');
    const serialized = JSON.stringify(status);
    expect(serialized).toContain('"count":3');
    expect(serialized).toContain('"count":7');
  });

  it('ignores malformed lines without throwing', () => {
    const text = [
      'garbage without tab',
      '\tvalue-without-name',
      'service\tapi\tsomething weird',
      'service\tunknown\trunning - 0 0',
      'backup_file\t{not json',
      'backup_file\t{"kind":"x","created_at":"not a date","size":"big"}',
      'pending\tbroken',
      'pending\tonly\tthree\tfields',
      'db\t{broken',
      'disk_free_kb\tmany',
      'cert_not_after\tnever',
      'now\tnot-a-number',
      'backup_hours\tzz',
    ].join('\n');
    const facts = parseFacts(text);
    expect(facts.db).toBeNull();
    expect(facts.services).toEqual({});
    const status = buildStatus(facts);
    const rendered = renderText(status);
    expect(rendered).toContain('Kitbase status at');
    expect(rendered).toContain('cannot be read');
    expect(status.warnings.map((warning) => warning.code)).toContain(
      'status.database_unreadable',
    );
  });
});

describe('status-render CLI', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const cli = fileURLToPath(
    new URL('../../packages/platform/ops/status-cli.ts', import.meta.url),
  );
  const run = (args: string[], input: string) => {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', cli, ...args],
      {
        encoding: 'utf8',
        input,
        cwd: root,
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
      },
    );
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };

  it('renders the text form and exits 0 even with warnings', () => {
    const input = fixtureText({
      db: null,
      services: { workers: 'exited - 1 0' },
    });
    const result = run([], input);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('WARNINGS');
    expect(result.stdout).toContain('status.database_unreadable');
    expect(result.stdout).toContain('status.service_down');
    expect(result.stdout.indexOf('WARNINGS')).toBeLessThan(
      result.stdout.indexOf('Version:'),
    );
  });

  it('prints a single valid JSON object without system file paths', () => {
    const result = run(['--json'], fixtureText());
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(typeof parsed).toBe('object');
    expect(parsed['version']).toBe('1.4.0');
    expect(parsed['warnings']).toEqual([]);
    expect(result.stdout).not.toContain('/var/lib/kitbase');
  });

  it('uses the string "unreadable" for missing data in JSON', () => {
    const result = run(
      ['--json'],
      fixtureText({ db: null, backupFiles: [], certNotAfter: null }),
    );
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout) as {
      backups: { lastOk: unknown; lastFailed: unknown };
      operations: { migration: unknown };
      certificate: { notAfter: unknown };
    };
    expect(parsed.backups.lastOk).toBe('unreadable');
    expect(parsed.backups.lastFailed).toBe('unreadable');
    expect(parsed.operations.migration).toBe('unreadable');
    expect(parsed.certificate.notAfter).toBe('unreadable');
  });
});
