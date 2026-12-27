// Self-host status model (C14-S06, ADR-023 §8). Pure functions: raw facts
// collected by infra/selfhost/kitbase are parsed, checked and rendered as
// text or JSON. Never touches the network or the database; a missing part is
// reported as "cannot be read" instead of failing the whole command.

export const UNREADABLE = 'unreadable' as const;
export type Unreadable = typeof UNREADABLE;

export type ServiceName = 'api' | 'workers' | 'postgres' | 'caddy' | 'backup';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const CERT_WARNING_DAYS = 14;
const DRILL_INTERVAL_DAYS = 35;
const DISK_MARGIN_BYTES = 1_073_741_824;
const GUIDE = 'HUONG-DAN-CAI.md, "Khi gặp lỗi"';
const DEFAULT_BACKUP_HOURS = [3];

const SERVICE_DEFS: readonly { name: ServiceName; label: string }[] = [
  { name: 'api', label: 'web and API (api)' },
  { name: 'workers', label: 'background jobs (workers)' },
  { name: 'postgres', label: 'database (postgres)' },
  { name: 'caddy', label: 'HTTPS (caddy)' },
  { name: 'backup', label: 'backup service (backup)' },
];

function isServiceName(value: string): value is ServiceName {
  return (
    value === 'api' ||
    value === 'workers' ||
    value === 'postgres' ||
    value === 'caddy' ||
    value === 'backup'
  );
}

export interface ServiceFact {
  status: string;
  health: string | null;
  exitCode: number;
  restarts: number;
}

export interface BackupFileFact {
  kind: string | null;
  createdAt: string;
  size: number | null;
}

export interface PendingFact {
  outcome: string;
  code: string | null;
  finishedAt: string;
  details: Record<string, unknown>;
}

export interface OpRunFact {
  kind: string | null;
  finishedAt: string | null;
  outcome: string | null;
  code: string | null;
  version: string | null;
  details: Record<string, unknown>;
}

export interface AlertFact {
  key: string;
  kind: string;
  openedAt: string | null;
}

export interface JobFailureFact {
  queue: string;
  jobType: string;
  count: number;
}

export interface DatabaseFact {
  name: string;
  bytes: number;
}

export interface DbFacts {
  migrate: OpRunFact | null;
  upgrade: OpRunFact | null;
  backupOk: OpRunFact | null;
  backupFailed: OpRunFact | null;
  backupMissed: OpRunFact | null;
  drill: OpRunFact | null;
  alerts: AlertFact[];
  jobFailures: JobFailureFact[];
  databases: DatabaseFact[];
}

export interface RawFacts {
  now: number | null;
  version: string | null;
  build: string | null;
  services: Partial<Record<ServiceName, ServiceFact>>;
  certNotAfter: string | null;
  diskFreeKb: number | null;
  backupHours: string | null;
  offsite: string | null;
  backupFiles: BackupFileFact[];
  pending: PendingFact[];
  db: DbFacts | null;
}

export interface StatusMessage {
  code: string;
  message: string;
}

export interface ServiceStatus {
  name: ServiceName;
  label: string;
  present: boolean;
  status: string;
  health: string | null;
  exitCode: number | Unreadable;
  restarts: number | Unreadable;
}

export interface OpRunSummary {
  kind: string | null;
  finishedAt: string | null;
  outcome: string | null;
  code: string | null;
  version: string | null;
  details: Record<string, unknown>;
}

export interface BackupRecord {
  source: 'database' | 'pending' | 'file';
  kind: string | null;
  outcome: string | null;
  code: string | null;
  finishedAt: string | null;
  size: number | null;
}

export interface CertificateStatus {
  notAfter: string;
  daysLeft: number | Unreadable;
}

export interface OperationsStatus {
  migration: OpRunSummary | Unreadable | null;
  upgrade: OpRunSummary | Unreadable | null;
}

export interface BackupsStatus {
  lastOk: BackupRecord | Unreadable | null;
  lastFailed: BackupRecord | Unreadable | null;
  lastMissed: BackupRecord | Unreadable | null;
  latestSizeBytes: number | Unreadable;
  diskFreeKb: number | Unreadable;
  scheduleHours: number[];
  offsiteDeclared: boolean;
  lastDrill: OpRunSummary | Unreadable | null;
}

export interface Status {
  generatedAt: string;
  version: string;
  build: string;
  services: ServiceStatus[];
  certificate: CertificateStatus;
  operations: OperationsStatus;
  backups: BackupsStatus;
  alerts: AlertFact[] | Unreadable;
  jobFailures: JobFailureFact[] | Unreadable;
  databases: DatabaseFact[] | Unreadable;
  warnings: StatusMessage[];
  reminders: StatusMessage[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function stringField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseDateMs(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

// Allow-list of detail keys whose string values may be shown: versions,
// backup kind and schedule slot. Installer-chosen file names (backup_file,
// pre_restore_file, file) and unknown notes stay out of the report.
const DETAIL_STRING_KEYS = new Set([
  'from_version',
  'to_version',
  'backup_kind',
  'slot',
]);

function sanitizeDetails(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    const parsed = parseJson(value);
    return isRecord(parsed) ? sanitizeDetails(parsed) : {};
  }
  if (!isRecord(value)) return {};
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === '__proto__') continue;
    if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(key)) continue;
    if (typeof item === 'number' && Number.isFinite(item)) {
      output[key] = item;
    } else if (typeof item === 'boolean' || item === null) {
      output[key] = item;
    } else if (
      DETAIL_STRING_KEYS.has(key) &&
      typeof item === 'string' &&
      /^[A-Za-z0-9_.:+-]{1,200}$/.test(item)
    ) {
      output[key] = item;
    }
  }
  return output;
}

function parseServiceValue(value: string): ServiceFact | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const tokens = trimmed.split(/\s+/);
  if (tokens.length !== 4) return null;
  const [status, health, exitCodeRaw, restartsRaw] = tokens;
  if (
    status === undefined ||
    health === undefined ||
    exitCodeRaw === undefined ||
    restartsRaw === undefined
  ) {
    return null;
  }
  if (!/^[A-Za-z][A-Za-z_-]*$/.test(status)) return null;
  if (!/^(?:-|[A-Za-z][A-Za-z_-]*)$/.test(health)) return null;
  const exitCode = parseNonNegativeInt(exitCodeRaw);
  const restarts = parseNonNegativeInt(restartsRaw);
  if (exitCode === null || restarts === null) return null;
  return {
    status,
    health: health === '-' ? null : health,
    exitCode,
    restarts,
  };
}

function parseBackupFile(rest: string): BackupFileFact | null {
  const parsed = parseJson(rest);
  if (!isRecord(parsed)) return null;
  const createdAt = stringField(parsed.created_at);
  if (createdAt === null || parseDateMs(createdAt) === null) return null;
  const size = finiteNumber(parsed.size);
  return {
    kind: stringField(parsed.kind),
    createdAt,
    size: size !== null && size >= 0 ? Math.floor(size) : null,
  };
}

function parsePending(rest: string): PendingFact | null {
  const parts = rest.split('\t');
  if (parts.length < 5) return null;
  const [outcomeRaw, codeRaw, startedRaw, finishedRaw, ...detailParts] = parts;
  if (
    outcomeRaw === undefined ||
    codeRaw === undefined ||
    startedRaw === undefined ||
    finishedRaw === undefined
  ) {
    return null;
  }
  const outcome = outcomeRaw.trim();
  if (outcome === '') return null;
  const finishedAt =
    finishedRaw.trim() === '' ? startedRaw.trim() : finishedRaw.trim();
  if (parseDateMs(finishedAt) === null) return null;
  const code = codeRaw.trim() === '' ? null : codeRaw.trim();
  return {
    outcome,
    code,
    finishedAt,
    details: sanitizeDetails(detailParts.join('\t')),
  };
}

function parseOpRun(value: unknown): OpRunFact | null {
  if (!isRecord(value)) return null;
  return {
    kind: stringField(value.kind),
    finishedAt: stringField(value.finished_at),
    outcome: stringField(value.outcome),
    code: stringField(value.code),
    version: stringField(value.version),
    details: sanitizeDetails(value.details),
  };
}

function parseAlerts(value: unknown): AlertFact[] {
  if (!Array.isArray(value)) return [];
  const output: AlertFact[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const key = stringField(item.key);
    const kind = stringField(item.kind);
    if (key === null || kind === null) continue;
    output.push({
      key,
      kind,
      openedAt: stringField(item.opened_at),
    });
  }
  return output;
}

function parseJobFailures(value: unknown): JobFailureFact[] {
  if (!Array.isArray(value)) return [];
  const output: JobFailureFact[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const queue = stringField(item.queue);
    const jobType = stringField(item.job_type);
    const count = finiteNumber(item.count);
    if (queue === null || jobType === null || count === null) continue;
    output.push({
      queue,
      jobType,
      count: Math.max(0, Math.floor(count)),
    });
  }
  return output;
}

function parseDatabases(value: unknown): DatabaseFact[] {
  if (!Array.isArray(value)) return [];
  const output: DatabaseFact[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const name = stringField(item.name);
    const bytes = finiteNumber(item.bytes);
    if (name === null || bytes === null) continue;
    output.push({ name, bytes: Math.max(0, Math.floor(bytes)) });
  }
  return output;
}

function parseDb(text: string): DbFacts | null {
  const parsed = parseJson(text);
  if (!isRecord(parsed)) return null;
  return {
    migrate: parseOpRun(parsed.migrate),
    upgrade: parseOpRun(parsed.upgrade),
    backupOk: parseOpRun(parsed.backupOk),
    backupFailed: parseOpRun(parsed.backupFailed),
    backupMissed: parseOpRun(parsed.backupMissed),
    drill: parseOpRun(parsed.drill),
    alerts: parseAlerts(parsed.alerts),
    jobFailures: parseJobFailures(parsed.jobFailures),
    databases: parseDatabases(parsed.databases),
  };
}

export function parseFacts(text: string): RawFacts {
  const facts: RawFacts = {
    now: null,
    version: null,
    build: null,
    services: {},
    certNotAfter: null,
    diskFreeKb: null,
    backupHours: null,
    offsite: null,
    backupFiles: [],
    pending: [],
    db: null,
  };
  for (const line of text.split(/\r?\n/)) {
    if (line === '') continue;
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const name = line.slice(0, tab);
    const rest = line.slice(tab + 1);
    switch (name) {
      case 'now': {
        const value = parseNonNegativeInt(rest);
        if (value !== null) facts.now = value;
        break;
      }
      case 'version': {
        const value = stringField(rest);
        if (value !== null) facts.version = value;
        break;
      }
      case 'build': {
        const value = stringField(rest);
        if (value !== null) facts.build = value;
        break;
      }
      case 'service': {
        const nextTab = rest.indexOf('\t');
        const serviceName = nextTab < 0 ? rest : rest.slice(0, nextTab);
        const value = nextTab < 0 ? '' : rest.slice(nextTab + 1);
        if (!isServiceName(serviceName)) break;
        const parsed = parseServiceValue(value);
        if (parsed !== null) facts.services[serviceName] = parsed;
        break;
      }
      case 'cert_not_after': {
        const value = stringField(rest);
        if (value !== null && parseDateMs(value) !== null) {
          facts.certNotAfter = value;
        }
        break;
      }
      case 'disk_free_kb': {
        const value = parseNonNegativeInt(rest);
        if (value !== null) facts.diskFreeKb = value;
        break;
      }
      case 'backup_hours': {
        const value = stringField(rest);
        if (value !== null) facts.backupHours = value;
        break;
      }
      case 'offsite': {
        const value = stringField(rest);
        if (value !== null) facts.offsite = value;
        break;
      }
      case 'backup_file': {
        const parsed = parseBackupFile(rest);
        if (parsed !== null) facts.backupFiles.push(parsed);
        break;
      }
      case 'pending': {
        const parsed = parsePending(rest);
        if (parsed !== null) facts.pending.push(parsed);
        break;
      }
      case 'db': {
        facts.db = parseDb(rest);
        break;
      }
      default:
        break;
    }
  }
  return facts;
}

function parseScheduleHours(raw: string | null): number[] {
  const hours: number[] = [];
  if (raw !== null) {
    for (const token of raw.split(',')) {
      const trimmed = token.trim();
      if (!/^\d{1,2}$/.test(trimmed)) continue;
      const value = Number(trimmed);
      if (value < 0 || value > 23 || hours.includes(value)) continue;
      hours.push(value);
    }
  }
  if (hours.length === 0) return [...DEFAULT_BACKUP_HOURS];
  hours.sort((left, right) => left - right);
  return hours;
}

function staleWindowHours(hours: number[]): number {
  const gaps: number[] = [];
  for (let index = 0; index < hours.length; index++) {
    const current = hours[index] ?? 0;
    const next =
      index + 1 < hours.length ? (hours[index + 1] ?? 0) : (hours[0] ?? 0) + 24;
    gaps.push(next - current);
  }
  let longest = 0;
  for (let index = 0; index < gaps.length; index++) {
    const first = gaps[index] ?? 0;
    const second = gaps[(index + 1) % gaps.length] ?? 0;
    longest = Math.max(longest, first + second);
  }
  return longest;
}

function toIso(value: string | null): string | null {
  const ms = parseDateMs(value);
  return ms === null ? null : new Date(ms).toISOString();
}

function sizeFromDetails(details: Record<string, unknown>): number | null {
  const value = details.size;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

function toOpRunSummary(fact: OpRunFact): OpRunSummary {
  return {
    kind: fact.kind,
    finishedAt: toIso(fact.finishedAt),
    outcome: fact.outcome,
    code: fact.code,
    version: fact.version,
    details: fact.details,
  };
}

function backupFromRun(
  fact: OpRunFact,
  source: BackupRecord['source'],
): BackupRecord {
  return {
    source,
    kind: fact.kind,
    outcome: fact.outcome,
    code: fact.code,
    finishedAt: toIso(fact.finishedAt),
    size: sizeFromDetails(fact.details),
  };
}

function backupFromFile(file: BackupFileFact): BackupRecord {
  return {
    source: 'file',
    kind: file.kind,
    outcome: 'ok',
    code: null,
    finishedAt: toIso(file.createdAt),
    size: file.size,
  };
}

function backupFromPending(pending: PendingFact): BackupRecord {
  return {
    source: 'pending',
    kind: 'backup',
    outcome: pending.outcome,
    code: pending.code,
    finishedAt: toIso(pending.finishedAt),
    size: sizeFromDetails(pending.details),
  };
}

function newestPending(
  pending: readonly PendingFact[],
  predicate: (item: PendingFact) => boolean,
): PendingFact | null {
  let best: PendingFact | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const item of pending) {
    if (!predicate(item)) continue;
    const ms = parseDateMs(item.finishedAt) ?? Number.NEGATIVE_INFINITY;
    if (ms > bestMs) {
      bestMs = ms;
      best = item;
    }
  }
  return best;
}

export function buildStatus(facts: RawFacts): Status {
  const nowSec = facts.now ?? Math.floor(Date.now() / 1000);
  const nowMs = nowSec * 1000;
  const db = facts.db;
  const readable = db !== null;

  const services: ServiceStatus[] = SERVICE_DEFS.map((definition) => {
    const fact = facts.services[definition.name];
    if (fact === undefined) {
      return {
        name: definition.name,
        label: definition.label,
        present: false,
        status: UNREADABLE,
        health: UNREADABLE,
        exitCode: UNREADABLE,
        restarts: UNREADABLE,
      };
    }
    return {
      name: definition.name,
      label: definition.label,
      present: true,
      status: fact.status,
      health: fact.health,
      exitCode: fact.exitCode,
      restarts: fact.restarts,
    };
  });

  const certMs = parseDateMs(facts.certNotAfter);
  const certDaysLeft =
    certMs === null ? null : Math.floor((certMs - nowMs) / DAY_MS);

  let newestFile: BackupFileFact | null = null;
  let newestFileMs = Number.NEGATIVE_INFINITY;
  for (const file of facts.backupFiles) {
    const ms = parseDateMs(file.createdAt);
    if (ms === null) continue;
    if (ms > newestFileMs) {
      newestFileMs = ms;
      newestFile = file;
    }
  }

  const scheduleHours = parseScheduleHours(facts.backupHours);
  const windowHours = staleWindowHours(scheduleHours);

  let lastOk: BackupRecord | Unreadable | null;
  let lastFailed: BackupRecord | Unreadable | null;
  let lastMissed: BackupRecord | Unreadable | null;
  if (db !== null) {
    lastOk =
      db.backupOk === null ? null : backupFromRun(db.backupOk, 'database');
    lastFailed =
      db.backupFailed === null
        ? null
        : backupFromRun(db.backupFailed, 'database');
    lastMissed =
      db.backupMissed === null
        ? null
        : backupFromRun(db.backupMissed, 'database');
  } else {
    lastOk = newestFile === null ? UNREADABLE : backupFromFile(newestFile);
    const failed = newestPending(
      facts.pending,
      (item) => item.outcome === 'failed' && item.code !== 'backup.missed',
    );
    const missed = newestPending(
      facts.pending,
      (item) => item.outcome === 'failed' && item.code === 'backup.missed',
    );
    lastFailed = failed === null ? UNREADABLE : backupFromPending(failed);
    lastMissed = missed === null ? UNREADABLE : backupFromPending(missed);
  }

  const operations: OperationsStatus =
    db === null
      ? { migration: UNREADABLE, upgrade: UNREADABLE }
      : {
          migration: db.migrate === null ? null : toOpRunSummary(db.migrate),
          upgrade: db.upgrade === null ? null : toOpRunSummary(db.upgrade),
        };

  const lastDrill: OpRunSummary | Unreadable | null =
    db === null
      ? UNREADABLE
      : db.drill === null
        ? null
        : toOpRunSummary(db.drill);

  const alerts: AlertFact[] | Unreadable = db === null ? UNREADABLE : db.alerts;
  const jobFailures: JobFailureFact[] | Unreadable =
    db === null ? UNREADABLE : db.jobFailures;
  const databases: DatabaseFact[] | Unreadable =
    db === null ? UNREADABLE : db.databases;

  const offsiteDeclared = (facts.offsite ?? '').trim().toLowerCase() === 'yes';
  const latestSizeBytes =
    newestFile === null || newestFile.size === null
      ? UNREADABLE
      : newestFile.size;

  const warnings: StatusMessage[] = [];

  for (const service of services) {
    const healthy =
      service.present &&
      service.status === 'running' &&
      (service.health === null || service.health === 'healthy');
    if (!healthy) {
      warnings.push({
        code: 'status.service_down',
        message: `${service.label} is not running. Next: ./kitbase logs ${service.name} --tail 100 (${GUIDE}).`,
      });
    }
  }

  if (!readable) {
    warnings.push({
      code: 'status.database_unreadable',
      message: `The database cannot be read. Next: ./kitbase logs postgres --tail 100 (${GUIDE}).`,
    });
  }

  const caddy = services.find((service) => service.name === 'caddy');
  const caddyRunning =
    caddy !== undefined && caddy.present && caddy.status === 'running';
  if (caddyRunning && certMs === null) {
    warnings.push({
      code: 'status.https_down',
      message: `The HTTPS certificate cannot be read while HTTPS (caddy) is running. Next: ./kitbase logs caddy --tail 100 (${GUIDE}).`,
    });
  }

  if (
    certMs !== null &&
    certDaysLeft !== null &&
    certDaysLeft < CERT_WARNING_DAYS
  ) {
    warnings.push({
      code: 'status.cert_expiring',
      message: `HTTPS certificate expires in ${String(certDaysLeft)} days. Renew the certificate and check ${GUIDE}.`,
    });
  }

  let backupFresh = false;
  if (lastOk !== null && lastOk !== UNREADABLE) {
    const lastOkMs = parseDateMs(lastOk.finishedAt);
    if (lastOkMs !== null && nowMs - lastOkMs <= windowHours * HOUR_MS) {
      backupFresh = true;
    }
  }
  if (!backupFresh) {
    warnings.push({
      code: 'status.backup_stale',
      message: `No successful backup in the last ${String(windowHours)} hours (schedule: ${scheduleHours.join(', ')}). Next: run ./kitbase backup and check ${GUIDE}.`,
    });
  }

  // Safe level (ADR-023 §6): 2 × latest backup + 1 GB, 1 GB before the first.
  if (facts.diskFreeKb !== null) {
    const freeBytes = facts.diskFreeKb * 1024;
    const safeBytes = 2 * (newestFile?.size ?? 0) + DISK_MARGIN_BYTES;
    if (freeBytes < safeBytes) {
      warnings.push({
        code: 'status.disk_low',
        message: `Free space in the backup folder is low (${String(Math.floor(freeBytes / 1_048_576))} MB free, need more than ${String(Math.floor(safeBytes / 1_048_576))} MB). Free disk space and check ${GUIDE}.`,
      });
    }
  }

  if (db !== null) {
    for (const alert of db.alerts) {
      if (alert.kind === 'custom.scale') {
        warnings.push({
          code: 'custom.scale',
          message: `${alert.key}: a workspace has more rows than the supported size in a table with custom fields. No data is damaged; filtering and sorting by custom fields on that table may get slower. Send the ./kitbase report file to your provider (${GUIDE}).`,
        });
      } else {
        warnings.push({
          code: `alert.${alert.kind}`,
          message: `${alert.key}: open alert of kind ${alert.kind}. See ${GUIDE}.`,
        });
      }
    }
  }

  const reminders: StatusMessage[] = [];
  if (!offsiteDeclared) {
    reminders.push({
      code: 'status.offsite_not_declared',
      message:
        'Off-site backups are not declared. Copy a backup off the server, then set KITBASE_OFFSITE_CONFIGURED=yes in kitbase.env.',
    });
  }
  if (db !== null) {
    const drillMs = db.drill === null ? null : parseDateMs(db.drill.finishedAt);
    const drillDue =
      drillMs === null || nowMs - drillMs > DRILL_INTERVAL_DAYS * DAY_MS;
    if (drillDue) {
      reminders.push({
        code: 'status.drill_due',
        message:
          'No restore drill in the last 35 days. Run ./kitbase restore --drill <file> to check that a backup restores.',
      });
    }
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    version: facts.version === null ? UNREADABLE : facts.version,
    build: facts.build === null ? UNREADABLE : facts.build,
    services,
    certificate: {
      notAfter: certMs === null ? UNREADABLE : new Date(certMs).toISOString(),
      daysLeft: certDaysLeft === null ? UNREADABLE : certDaysLeft,
    },
    operations,
    backups: {
      lastOk,
      lastFailed,
      lastMissed,
      latestSizeBytes,
      diskFreeKb: facts.diskFreeKb === null ? UNREADABLE : facts.diskFreeKb,
      scheduleHours,
      offsiteDeclared,
      lastDrill,
    },
    alerts,
    jobFailures,
    databases,
    warnings,
    reminders,
  };
}

function formatVnMs(ms: number): string {
  const date = new Date(ms + 7 * HOUR_MS);
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = String(date.getUTCFullYear());
  const hour = String(date.getUTCHours()).padStart(2, '0');
  const minute = String(date.getUTCMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function formatVnDate(value: string | null): string {
  const ms = parseDateMs(value);
  if (ms === null) return 'cannot be read';
  const date = new Date(ms + 7 * HOUR_MS);
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = String(date.getUTCFullYear());
  return `${day}/${month}/${year}`;
}

function formatVnTime(value: string | null): string {
  const ms = parseDateMs(value);
  return ms === null ? 'cannot be read' : formatVnMs(ms);
}

function readableText(value: string): string {
  return value === UNREADABLE ? 'cannot be read' : value;
}

function serviceStateText(service: ServiceStatus): string {
  if (!service.present || service.status === UNREADABLE) {
    return 'cannot be read';
  }
  let text = service.status;
  if (service.health !== null && service.health !== UNREADABLE) {
    text += ` ${service.health}`;
  }
  if (service.status !== 'running' && service.exitCode !== UNREADABLE) {
    text += ` (exit ${String(service.exitCode)})`;
  }
  return text;
}

function formatOpRun(
  run: OpRunSummary | Unreadable | null,
  includeRange: boolean,
): string {
  if (run === UNREADABLE) return 'cannot be read';
  if (run === null) return 'none';
  const outcome = run.outcome ?? 'cannot be read';
  const time =
    run.finishedAt === null ? 'cannot be read' : formatVnTime(run.finishedAt);
  const code = run.code ?? 'none';
  const label = run.kind === 'rollback' ? 'rollback ' : '';
  if (includeRange) {
    const from = detailsValue(run.details, 'from_version');
    const to = detailsValue(run.details, 'to_version');
    if (from !== null && to !== null) {
      return `${label}${outcome} at ${time} (from ${from} to ${to}, code ${code})`;
    }
  }
  return `${label}${outcome} at ${time} (code ${code})`;
}

function detailsValue(
  details: Record<string, unknown>,
  key: string,
): string | null {
  const value = details[key];
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function formatBackup(
  record: BackupRecord | Unreadable | null,
  withCode: boolean,
): string {
  if (record === UNREADABLE) return 'cannot be read';
  if (record === null) return 'none';
  const state = record.outcome ?? record.kind ?? 'cannot be read';
  const at =
    record.finishedAt === null
      ? 'cannot be read'
      : formatVnTime(record.finishedAt);
  if (!withCode) return `${state} at ${at}`;
  return `${state} at ${at} (code ${record.code ?? 'none'})`;
}

export function renderText(status: Status): string {
  const lines: string[] = [];
  lines.push(
    `Kitbase status at ${formatVnMs(Date.parse(status.generatedAt))} (Vietnam time)`,
  );

  if (status.warnings.length > 0) {
    lines.push('WARNINGS');
    for (const warning of status.warnings) {
      lines.push(`  ! ${warning.code}: ${warning.message}`);
    }
  } else {
    lines.push('No warnings.');
  }

  lines.push('Reminders');
  if (status.reminders.length === 0) {
    lines.push('  none');
  } else {
    for (const reminder of status.reminders) {
      lines.push(`  - ${reminder.code}: ${reminder.message}`);
    }
  }

  lines.push(
    `Version: ${readableText(status.version)} (build ${readableText(status.build)})`,
  );

  lines.push('Services');
  for (const service of status.services) {
    const restarts =
      service.restarts === UNREADABLE
        ? 'cannot be read'
        : String(service.restarts);
    lines.push(
      `  ${service.label}: ${serviceStateText(service)}, restarts ${restarts}`,
    );
  }

  const certificate = status.certificate;
  if (
    certificate.notAfter === UNREADABLE ||
    certificate.daysLeft === UNREADABLE
  ) {
    lines.push('HTTPS certificate: cannot be read');
  } else {
    lines.push(
      `HTTPS certificate: expires ${formatVnDate(certificate.notAfter)} (in ${String(certificate.daysLeft)} days)`,
    );
  }

  lines.push('Operations');
  lines.push(
    `  Last migration: ${formatOpRun(status.operations.migration, false)}`,
  );
  lines.push(`  Last upgrade: ${formatOpRun(status.operations.upgrade, true)}`);

  lines.push('Backups');
  lines.push(
    `  Last successful: ${formatBackup(status.backups.lastOk, false)}`,
  );
  lines.push(`  Last failed: ${formatBackup(status.backups.lastFailed, true)}`);
  lines.push(`  Last missed: ${formatBackup(status.backups.lastMissed, true)}`);
  lines.push(
    status.backups.diskFreeKb === UNREADABLE
      ? '  Free space: cannot be read'
      : `  Free space: ${String(Math.floor(status.backups.diskFreeKb / 1024))} MB`,
  );
  lines.push(
    `  Off-site: ${status.backups.offsiteDeclared ? 'declared' : 'not declared'}`,
  );
  lines.push(
    `  Last restore drill: ${formatOpRun(status.backups.lastDrill, false)}`,
  );

  lines.push('Open alerts');
  if (status.alerts === UNREADABLE) {
    lines.push('  cannot be read');
  } else if (status.alerts.length === 0) {
    lines.push('  none');
  } else {
    for (const alert of status.alerts) {
      const opened =
        alert.openedAt === null
          ? 'cannot be read'
          : formatVnTime(alert.openedAt);
      lines.push(`  ${alert.key}: ${alert.kind} (opened ${opened})`);
    }
  }

  lines.push('Unresolved background job failures');
  if (status.jobFailures === UNREADABLE) {
    lines.push('  cannot be read');
  } else if (status.jobFailures.length === 0) {
    lines.push('  none');
  } else {
    for (const failure of status.jobFailures) {
      lines.push(
        `  ${failure.queue}/${failure.jobType}: ${String(failure.count)}`,
      );
    }
  }

  lines.push('Retained databases');
  if (status.databases === UNREADABLE) {
    lines.push('  cannot be read');
  } else if (status.databases.length === 0) {
    lines.push('  none');
  } else {
    for (const database of status.databases) {
      lines.push(
        `  ${database.name}: ${String(Math.floor(database.bytes / 1_048_576))} MB`,
      );
    }
  }

  return lines.join('\n');
}
