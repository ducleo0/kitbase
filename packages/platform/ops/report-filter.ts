// Log filter for the diagnostics report (C14-S06, ADR-023 §8). Allow-list
// only: every key below is meant to leave the server, every value must pass
// the safe pattern, and anything unexpected is dropped (Nghị định 13/2023).

const SERVICES = new Set(['api', 'workers', 'migrate', 'backup', 'caddy']);

const SAFE_STRING = /^[A-Za-z0-9_.:/-]{1,120}$/;
const PHONE_LIKE = /^[+]?\d{7,}$/;
const LONG_DIGITS = /\d{9,}/;
const LEVEL_WORD = /^[a-z]{3,8}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T/;
const STACK_LINE =
  /^ {2,}at (?:async )?(?:new )?(?:[A-Za-z0-9_$.<>]+(?: \[as [A-Za-z0-9_$]+\])? \()?(?:file:\/\/\/app\/|\/app\/|node:)[A-Za-z0-9_.$/@+-]+:\d+:\d+\)?$/;

const DURATION_KEYS = ['duration', 'durationMs', 'responseTime'] as const;
const STATUS_KEYS = ['status', 'statusCode'] as const;
const REQUEST_ID_KEYS = ['reqId', 'requestId'] as const;
const ERROR_KEYS = ['err', 'error'] as const;
const STRING_KEYS = ['queue', 'subscriber', 'purpose'] as const;
const EVENT_KEYS = ['event', 'alert'] as const;

export interface FilterSummary {
  truncated: boolean;
  earliest: string | null;
  kept: number;
  dropped: number;
}

export interface FilterResult {
  summary: FilterSummary;
  lines: string[];
}

function safeString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (!SAFE_STRING.test(value)) return null;
  if (PHONE_LIKE.test(value) || LONG_DIGITS.test(value)) return null;
  return value;
}

function safeCode(value: unknown): string | number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 && value <= 99999
      ? value
      : null;
  }
  return safeString(value);
}

function safeLevel(value: unknown): string | number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && LEVEL_WORD.test(value)) return value;
  return null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function httpStatus(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 100 &&
    value <= 599
    ? value
    : null;
}

function isoTime(value: unknown, seconds: boolean): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const date = new Date(seconds ? value * 1000 : value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString();
  }
  if (!seconds && typeof value === 'string') {
    if (!SAFE_STRING.test(value) || PHONE_LIKE.test(value)) return null;
    if (!ISO_TIME.test(value)) return null;
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed)) return null;
    return new Date(parsed).toISOString();
  }
  return null;
}

function safeStack(value: unknown): string[] | null {
  if (typeof value !== 'string') return null;
  const frames = value.split(/\r?\n/).filter((frame) => STACK_LINE.test(frame));
  if (frames.length === 0) return null;
  return frames.slice(0, 30);
}

function safeError(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const source = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  const type = safeString(source.type);
  if (type !== null) output.type = type;
  const code = safeCode(source.code);
  if (code !== null) output.code = code;
  const stack = safeStack(source.stack);
  if (stack !== null) output.stack = stack;
  return Object.keys(output).length > 0 ? output : null;
}

export function filterLine(line: string): Record<string, unknown> | null {
  const bar = line.indexOf('|');
  if (bar < 0) return null;
  const service = line.slice(0, bar).trim().replace(/-\d+$/, '');
  if (!SERVICES.has(service)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line.slice(bar + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return null;
  const record = parsed as Record<string, unknown>;

  let moduleValue: unknown = record.module;
  if (service === 'caddy') {
    const logger = record.logger;
    if (typeof logger !== 'string') return null;
    if (!logger.startsWith('tls') && !logger.includes('acme')) return null;
    moduleValue = logger;
  }

  const output: Record<string, unknown> = { service };
  const time =
    isoTime(record.time, false) ??
    (service === 'caddy' ? isoTime(record.ts, true) : null);
  if (time !== null) output.time = time;
  const level = safeLevel(record.level);
  if (level !== null) output.level = level;
  for (const key of EVENT_KEYS) {
    const value = safeString(record[key]);
    if (value !== null) output[key] = value;
  }
  const code = safeCode(record.code);
  if (code !== null) output.code = code;
  const moduleName = safeString(moduleValue);
  if (moduleName !== null) output.module = moduleName;
  for (const key of STRING_KEYS) {
    const value = safeString(record[key]);
    if (value !== null) output[key] = value;
  }
  for (const key of DURATION_KEYS) {
    const value = finiteNumber(record[key]);
    if (value !== null) output[key] = value;
  }
  for (const key of STATUS_KEYS) {
    const value = httpStatus(record[key]);
    if (value !== null) output[key] = value;
  }
  for (const key of REQUEST_ID_KEYS) {
    const value = safeString(record[key]);
    if (value !== null) output[key] = value;
  }
  for (const key of ERROR_KEYS) {
    const value = safeError(record[key]);
    if (value !== null) output[key] = value;
  }
  return output;
}

interface Entry {
  json: string;
  bytes: number;
  time: string | null;
}

function compareEntries(left: Entry, right: Entry): number {
  const a = left.time ?? '';
  const b = right.time ?? '';
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export async function filterLogs(
  lines: AsyncIterable<string> | Iterable<string>,
  maxBytes: number,
): Promise<FilterResult> {
  const limit = Math.max(0, Math.floor(maxBytes));
  let entries: Entry[] = [];
  let buffered = 0;
  let dropped = 0;
  let truncated = false;

  const compact = (): boolean => {
    entries.sort(compareEntries);
    let start = 0;
    let freed = 0;
    while (start < entries.length && buffered - freed > limit) {
      const entry = entries[start];
      if (entry === undefined) break;
      freed += entry.bytes;
      start++;
    }
    if (start === 0) return false;
    entries = entries.slice(start);
    buffered -= freed;
    return true;
  };

  for await (const raw of lines) {
    const filtered = filterLine(raw.replace(/\r?\n$/, ''));
    if (filtered === null) {
      dropped++;
      continue;
    }
    const json = JSON.stringify(filtered);
    const time = typeof filtered.time === 'string' ? filtered.time : null;
    const entry: Entry = {
      json,
      time,
      bytes: Buffer.byteLength(json, 'utf8') + 1,
    };
    entries.push(entry);
    buffered += entry.bytes;
    if (buffered > limit * 2 && compact()) truncated = true;
  }
  if (compact()) truncated = true;

  const output = entries.map((entry) => entry.json);
  let earliest: string | null = null;
  if (truncated) {
    const first = entries.find((entry) => entry.time !== null);
    earliest = first?.time ?? null;
  }
  return {
    summary: {
      truncated,
      earliest,
      kept: output.length,
      dropped,
    },
    lines: output,
  };
}
