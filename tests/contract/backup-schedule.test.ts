import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkInstallerConfig } from '../../packages/platform/config.js';
import { EnvironmentError } from '../../packages/platform/env.js';

// C14-S03 / ADR-023 §6: schedule arithmetic of the backup service script
// (Vietnam time, UTC+7) and the same configuration rules as check-config.
const script = fileURLToPath(
  new URL('../../infra/selfhost/kitbase-backup.sh', import.meta.url),
);

function run(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env },
  });
  return {
    status: result.status,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

const epoch = (iso: string) => String(Date.parse(iso) / 1000);
const isoOf = (seconds: string) =>
  new Date(Number(seconds) * 1000).toISOString().replace('.000Z', 'Z');

function nextSlot(now: string, env: Record<string, string> = {}) {
  const result = run(['next-slot', epoch(now)], env);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return isoOf(result.stdout);
}

function missed(from: string, to: string, env: Record<string, string> = {}) {
  const result = run(['missed-count', epoch(from), epoch(to)], env);
  expect(result.status).toBe(0);
  return Number(result.stdout);
}

describe('backup schedule (kitbase-backup.sh)', () => {
  it('runs at 03:00 Vietnam time (20:00 UTC) by default (AC1)', () => {
    expect(nextSlot('2026-12-24T19:59:59Z')).toBe('2026-12-24T20:00:00Z');
    expect(nextSlot('2026-12-24T20:00:00Z')).toBe('2026-12-25T20:00:00Z');
    // 00:00 on 25/12 in Vietnam is still 24/12 in UTC.
    expect(nextSlot('2026-12-24T17:00:00Z')).toBe('2026-12-24T20:00:00Z');
    expect(nextSlot('2026-12-31T21:00:00Z')).toBe('2027-01-01T20:00:00Z');
  });

  it('follows the configured hours (AC3)', () => {
    const env = { KITBASE_BACKUP_HOURS: '0,14' };
    expect(nextSlot('2026-12-24T16:59:59Z', env)).toBe('2026-12-24T17:00:00Z');
    expect(nextSlot('2026-12-24T17:00:00Z', env)).toBe('2026-12-25T07:00:00Z');
    expect(nextSlot('2026-12-25T07:00:00Z', env)).toBe('2026-12-25T17:00:00Z');
    expect(
      nextSlot('2026-12-24T16:00:00Z', { KITBASE_BACKUP_HOURS: '23' }),
    ).toBe('2026-12-25T16:00:00Z');
    expect(
      nextSlot('2026-12-24T10:00:00Z', { KITBASE_BACKUP_HOURS: '14,03' }),
    ).toBe('2026-12-24T20:00:00Z');
  });

  it('counts the scheduled times missed while the service was down (AC6)', () => {
    // Last run 03:00 on 21/12; back on 24/12 at 04:00: 22, 23, 24 missed.
    expect(missed('2026-12-20T20:00:00Z', '2026-12-23T21:00:00Z')).toBe(3);
    // Back before the next time: nothing missed.
    expect(missed('2026-12-23T20:00:00Z', '2026-12-24T19:59:59Z')).toBe(0);
    expect(missed('2026-12-23T20:00:00Z', '2026-12-24T20:00:00Z')).toBe(1);
    expect(missed('2026-12-23T20:00:00Z', '2026-12-23T20:00:00Z')).toBe(0);
    expect(
      missed('2026-12-24T20:00:00Z', '2026-12-25T21:00:00Z', {
        KITBASE_BACKUP_HOURS: '3,14',
      }),
    ).toBe(2);
  });

  // C14-S02 + S03: after ./kitbase restore, ops_run is the backup's history;
  // the times between the backup and the restore ran on the replaced data.
  it('counts missed times from the restore start after a restore (AC6, ADR-023 §7)', () => {
    const ref = (last: string, first: string, restored: string) => {
      const result = run(['missed-ref', last, first, restored]);
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      return result.stdout;
    };
    const lastRun = epoch('2026-12-10T20:00:00Z');
    const firstMigrate = epoch('2026-12-01T00:00:00Z');
    const restoreStart = epoch('2026-12-24T10:00:00Z');
    expect(ref(lastRun, firstMigrate, '')).toBe(lastRun);
    expect(ref('', firstMigrate, '')).toBe(firstMigrate);
    // A 14-day-old backup restored: not 14 missed, none before the restore.
    expect(ref(lastRun, firstMigrate, restoreStart)).toBe(restoreStart);
    expect(missed('2026-12-24T10:00:00Z', '2026-12-24T10:20:00Z')).toBe(0);
    // A scheduled run after an older restore stays the reference.
    const later = epoch('2026-12-25T20:00:00Z');
    expect(ref(later, firstMigrate, restoreStart)).toBe(later);
    expect(ref(lastRun, firstMigrate, 'garbage')).toBe(lastRun);
  });

  it.each([
    [{ KITBASE_BACKUP_HOURS: '24' }, 'KITBASE_BACKUP_HOURS: invalid_format'],
    [{ KITBASE_BACKUP_HOURS: '3,03' }, 'KITBASE_BACKUP_HOURS: invalid_value'],
    [{ KITBASE_BACKUP_KEEP: '0' }, 'KITBASE_BACKUP_KEEP: invalid_format'],
  ])('stops on a wrong value, naming it (AC3): %j', (env, problem) => {
    const result = run(['next-slot', '0'], env);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(`backup: backup.config: ${problem}`);
  });

  // check-config refuses to start the install with a value the service would
  // refuse; both must agree or the service would loop on restart.
  it.each([
    [
      'KITBASE_BACKUP_HOURS',
      [
        '3',
        '03',
        '0',
        '23',
        '3,14',
        '0,1,23',
        '',
        '24',
        '3,',
        ',3',
        '3,,4',
        '3 ',
        ' 3',
        '3;4',
        '3,3',
        '003',
        'x',
      ],
    ],
    [
      'KITBASE_BACKUP_KEEP',
      ['1', '14', '999', '', '0', '1000', '01', '-1', '1.5', '1e1', ' 14', 'x'],
    ],
  ])('script and check-config accept the same %s values', (name, values) => {
    const base = {
      KITBASE_DOMAIN: 'app.tiemlan.vn',
      KITBASE_ADMIN_EMAIL: 'lan@tiemlan.vn',
      SMTP_HOST: 'smtp.tiemlan.vn',
      SMTP_PORT: '587',
      SMTP_SECURITY: 'starttls',
      SMTP_USER: 'mailer@tiemlan.vn',
      SMTP_PASSWORD: 'smtp-password',
      MAIL_FROM_ADDRESS: 'no-reply@tiemlan.vn',
      POSTGRES_PASSWORD: 'a1'.repeat(32),
      KITBASE_APP_DB_PASSWORD: 'b2'.repeat(32),
      KITBASE_SYS_DB_PASSWORD: 'c3'.repeat(32),
      KITBASE_BACKUP_DB_PASSWORD: 'f6'.repeat(32),
      AUTH_SECRET: 'd4'.repeat(32),
      INVITATION_TOKEN_SECRET: 'e5'.repeat(32),
    };
    for (const value of values) {
      let config = true;
      try {
        checkInstallerConfig({ ...base, [name]: value });
      } catch (error) {
        if (!(error instanceof EnvironmentError)) throw error;
        config = false;
      }
      const service = run(['next-slot', '0'], { [name]: value }).status === 0;
      expect({ value, service }).toEqual({ value, service: config });
    }
  });
});
