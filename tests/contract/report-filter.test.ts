import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  filterLine,
  filterLogs,
  type FilterResult,
} from '../../packages/platform/ops/report-filter.js';

// C14-S06 / ADR-023 §8: the diagnostics report carries only allow-listed log
// keys; names, emails, phone numbers, addresses, tokens and raw messages never
// leave the server.
const NAME = 'Nguyễn Thị Lan';
const EMAIL = 'lan@tiemlan.vn';
const PHONE = '0901234567';
const INTL_PHONE = '+84901234567';
const ADDRESS = '12 Lê Lợi';
const SECRET = '9f8e7d6c'.repeat(8);
const PERSONAL = [
  NAME,
  EMAIL,
  PHONE,
  INTL_PHONE,
  ADDRESS,
  SECRET,
  '203.0.113.7',
];

const iso = (ms: number) => new Date(ms).toISOString();

function filteredLine(raw: string): Record<string, unknown> {
  const result = filterLine(raw);
  if (result === null) throw new Error('fixture line was dropped');
  return result;
}

function serialize(raw: string): string {
  return JSON.stringify(filteredLine(raw));
}

function parseLine(line: string | undefined): Record<string, unknown> {
  return JSON.parse(line ?? '') as Record<string, unknown>;
}

const fixture = [
  `api-1  | ${JSON.stringify({
    level: 30,
    time: 1735000000000,
    event: 'request.completed',
    code: 200,
    duration: 12.5,
    status: 201,
    reqId: 'req-1234',
    msg: `User ${NAME} <${EMAIL}> ${PHONE} / ${INTL_PHONE} at ${ADDRESS} token ${SECRET}`,
    email: EMAIL,
    name: NAME,
    body: `address ${ADDRESS}`,
    url: `https://app.tiemlan.vn/invite?token=${SECRET}`,
    req: { email: EMAIL, ip: '203.0.113.7' },
  })}`,
  `workers-1  | ${JSON.stringify({
    level: 50,
    time: 1735000001000,
    event: 'job.failed',
    purpose: '0901234567',
    err: {
      type: 'DatabaseError',
      code: '23505',
      message: `duplicate key: ${EMAIL} ${SECRET}`,
      detail: `Key (email)=(${EMAIL}) already exists.`,
      hint: `User ${NAME}`,
      stack: [
        `Error: Key (email)=(${EMAIL}) already exists. ${SECRET}`,
        '    at run (/app/packages/platform/events/dispatch.ts:42:9)',
        '    at Nguyen Van A (x:1:1)',
        '    at async Promise.all (node:internal/process/task_queues:95:5)',
      ].join('\n'),
    },
    error: {
      type: 'Error',
      message: `phone ${PHONE} token ${SECRET}`,
      stack: `Error: ${NAME} ${SECRET}`,
    },
  })}`,
];

describe('filterLine allow-list', () => {
  it('keeps only allowed keys and no personal value from the fixture', () => {
    const output = fixture.map(serialize).join('\n');
    for (const value of PERSONAL) expect(output).not.toContain(value);

    expect(filteredLine(fixture[0] ?? '')).toEqual({
      service: 'api',
      time: iso(1735000000000),
      level: 30,
      event: 'request.completed',
      code: 200,
      duration: 12.5,
      status: 201,
      reqId: 'req-1234',
    });
    expect(filteredLine(fixture[1] ?? '')).toEqual({
      service: 'workers',
      time: iso(1735000001000),
      level: 50,
      event: 'job.failed',
      err: {
        type: 'DatabaseError',
        code: '23505',
        stack: [
          '    at run (/app/packages/platform/events/dispatch.ts:42:9)',
          '    at async Promise.all (node:internal/process/task_queues:95:5)',
        ],
      },
      error: { type: 'Error' },
    });
  });

  it('drops allowed keys whose value fails the safe pattern', () => {
    const line = `api-1  | ${JSON.stringify({
      time: 1735000000000,
      alert: 'some.alert',
      subscriber: 'worker-1',
      code: 'Nguyễn Lan',
      event: 'lan@tiemlan.vn',
      purpose: '0901234567',
      queue: '+84901234567',
      module: '12 Lê Lợi',
      status: 99,
      statusCode: 600,
      reqId: '0901234567',
      requestId: '9'.repeat(9),
      duration: null,
      status2: 200,
    })}`;
    expect(filterLine(line)).toEqual({
      service: 'api',
      time: iso(1735000000000),
      alert: 'some.alert',
      subscriber: 'worker-1',
    });
  });

  it('restricts numeric code, level, durations and HTTP status', () => {
    expect(filterLine('api-1  | {"code":12}')).toEqual({
      service: 'api',
      code: 12,
    });
    expect(filterLine('api-1  | {"code":100000}')).toEqual({ service: 'api' });
    expect(filterLine('api-1  | {"code":1.5}')).toEqual({ service: 'api' });
    expect(filterLine('api-1  | {"level":"warn"}')).toEqual({
      service: 'api',
      level: 'warn',
    });
    expect(filterLine('api-1  | {"level":"LAN@example.com"}')).toEqual({
      service: 'api',
    });
    expect(filterLine('api-1  | {"status":404,"responseTime":3.5}')).toEqual({
      service: 'api',
      responseTime: 3.5,
      status: 404,
    });
  });

  it('drops non-JSON objects and lines from other services', () => {
    expect(filterLine('api-1  | plain text log line by ')).toBeNull();
    expect(filterLine(`api-1  | [${JSON.stringify(EMAIL)}]`)).toBeNull();
    expect(filterLine('api-1  | "text"')).toBeNull();
    expect(filterLine('api-1  | null')).toBeNull();
    expect(filterLine('postgres-1  | {"level":30}')).toBeNull();
    expect(filterLine(`no separator ${EMAIL}`)).toBeNull();
    expect(filterLine('  workers-3  | {"event":"tick"}')).toEqual({
      service: 'workers',
      event: 'tick',
    });
    for (const service of ['api', 'workers', 'migrate', 'backup']) {
      expect(filterLine(`${service}-12  | {"event":"ok"}`)).toEqual({
        service,
        event: 'ok',
      });
    }
  });

  it('keeps only stack frames pointing at the app or node internals', () => {
    const stack = [
      `Error: boom ${EMAIL} ${SECRET}`,
      '    at run (/app/packages/platform/x.ts:10:5)',
      '    at Nguyen Van A (x:1:1)',
      '    at file:///app/apps/api/src/index.ts:1:1',
      '    at node:internal/process/task_queues:95:5',
    ].join('\n');
    const result = filterLine(
      `api-1  | ${JSON.stringify({ err: { type: 'Error', stack } })}`,
    );
    expect(result).toEqual({
      service: 'api',
      err: {
        type: 'Error',
        stack: [
          '    at run (/app/packages/platform/x.ts:10:5)',
          '    at file:///app/apps/api/src/index.ts:1:1',
          '    at node:internal/process/task_queues:95:5',
        ],
      },
    });
  });

  it('caps the stack at 30 frames and drops errors with no safe field', () => {
    const frames = Array.from(
      { length: 35 },
      (_, index) =>
        `    at run (/app/packages/platform/x${String(index)}.ts:1:1)`,
    );
    const result = filteredLine(
      `api-1  | ${JSON.stringify({ err: { type: 'Error', stack: frames.join('\n') } })}`,
    );
    const error = result.err as { stack: string[] };
    expect(error.stack).toHaveLength(30);
    expect(
      filterLine(
        `api-1  | ${JSON.stringify({
          err: { type: NAME, code: '12 Lê Lợi', message: EMAIL, detail: EMAIL },
        })}`,
      ),
    ).toEqual({ service: 'api' });
  });

  it('keeps Caddy certificate loggers only and drops access logs', () => {
    expect(
      filterLine(
        `caddy-1  | ${JSON.stringify({
          level: 'info',
          ts: 1735000000.25,
          logger: 'tls.obtain',
          msg: `obtaining certificate for ${EMAIL} (${ADDRESS})`,
          status: 404,
        })}`,
      ),
    ).toEqual({
      service: 'caddy',
      time: iso(1735000000.25 * 1000),
      level: 'info',
      module: 'tls.obtain',
      status: 404,
    });
    expect(
      filterLine(
        `caddy-2  | ${JSON.stringify({
          ts: 1735000001,
          logger: 'acme.client',
          msg: EMAIL,
        })}`,
      ),
    ).toEqual({
      service: 'caddy',
      time: iso(1735000001000),
      module: 'acme.client',
    });
    expect(
      filterLine(
        `caddy-1  | ${JSON.stringify({
          level: 'info',
          ts: 1735000000.25,
          logger: 'http.log.access.log0',
          msg: `handled request ${EMAIL}`,
          request: { uri: `/invite/${SECRET}` },
        })}`,
      ),
    ).toBeNull();
    expect(
      filterLine(
        `caddy-1  | ${JSON.stringify({ ts: 1735000000, msg: EMAIL })}`,
      ),
    ).toBeNull();
  });

  it('normalizes time from milliseconds and Caddy ts seconds', () => {
    expect(filterLine('api-1  | {"time":1735000000000,"event":"a"}')).toEqual({
      service: 'api',
      time: iso(1735000000000),
      event: 'a',
    });
    expect(
      filterLine('api-1  | {"time":"2026-12-24T03:00:00.000Z","event":"a"}'),
    ).toEqual({
      service: 'api',
      time: '2026-12-24T03:00:00.000Z',
      event: 'a',
    });
    expect(filterLine(`api-1  | {"time":"${EMAIL}","event":"a"}`)).toEqual({
      service: 'api',
      event: 'a',
    });
    expect(filterLine('workers-1  | {"ts":1735000000,"event":"a"}')).toEqual({
      service: 'workers',
      event: 'a',
    });
  });
});

describe('filterLogs', () => {
  it('sorts by time, puts lines without time first and counts dropped lines', async () => {
    const result = await filterLogs(
      [
        'api-1  | {"time":2000,"event":"second"}',
        'postgres-1  | {"time":1000,"event":"ignored"}',
        'api-1  | not json',
        'api-1  | {"time":1000,"event":"first"}',
        'api-1  | {"event":"no-time"}\n',
      ],
      10_000,
    );
    expect(result.summary).toEqual({
      truncated: false,
      earliest: null,
      kept: 3,
      dropped: 2,
    });
    expect(result.lines.map(parseLine)).toEqual([
      { service: 'api', event: 'no-time' },
      { service: 'api', time: iso(1000), event: 'first' },
      { service: 'api', time: iso(2000), event: 'second' },
    ]);
  });

  it('truncates the oldest lines to fit maxBytes and reports earliest', async () => {
    const lines = [
      'api-1  | {"time":3000,"event":"e3"}',
      'api-1  | {"time":1000,"event":"e1"}',
      'api-1  | {"time":2000,"event":"e2"}',
    ];
    // serialized[0] is time 3000, [1] is 1000, [2] is 2000.
    const serialized = lines.map((line) => serialize(line));
    const bytes = (line: string) => Buffer.byteLength(line, 'utf8') + 1;
    const maxBytes = bytes(serialized[1] ?? '') * 2;
    const result = await filterLogs(lines, maxBytes);
    expect(result.summary).toEqual({
      truncated: true,
      earliest: iso(2000),
      kept: 2,
      dropped: 0,
    });
    expect(result.lines).toEqual([serialized[2], serialized[0]]);
    const allBytes = result.lines.reduce(
      (total, line) => total + bytes(line),
      0,
    );
    expect(allBytes).toBeLessThanOrEqual(maxBytes);
  });

  it('compacts while reading a large input and keeps the newest lines', async () => {
    const total = 500;
    async function* source(): AsyncGenerator<string> {
      await Promise.resolve();
      for (let index = 0; index < total; index++) {
        yield `api-1  | {"time":${String(1000 + index)},"event":"job.done"}`;
      }
    }
    const sample = serialize('api-1  | {"time":1000,"event":"job.done"}');
    const perLine = Buffer.byteLength(sample, 'utf8') + 1;
    const maxBytes = perLine * 3;
    const result: FilterResult = await filterLogs(source(), maxBytes);
    expect(result.summary).toEqual({
      truncated: true,
      earliest: iso(1000 + (total - 3)),
      kept: 3,
      dropped: 0,
    });
    expect(result.lines.map((line) => parseLine(line).time)).toEqual([
      iso(1000 + (total - 3)),
      iso(1000 + (total - 2)),
      iso(1000 + (total - 1)),
    ]);
  });
});

describe('report-filter CLI', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const cli = fileURLToPath(
    new URL(
      '../../packages/platform/ops/report-filter-cli.ts',
      import.meta.url,
    ),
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

  it('prints the summary then filtered lines without personal data', () => {
    const result = run([], `${fixture.join('\n')}\n`);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    for (const value of PERSONAL) expect(result.stdout).not.toContain(value);
    const [summary, ...logLines] = result.stdout.trim().split('\n');
    expect(JSON.parse(summary ?? '')).toEqual({
      truncated: false,
      earliest: null,
      kept: 2,
      dropped: 0,
    });
    expect(logLines.map(parseLine)).toEqual([
      filteredLine(fixture[0] ?? ''),
      filteredLine(fixture[1] ?? ''),
    ]);
  });

  it('honours --max-bytes and reports the earliest kept line', () => {
    const lines = [
      'api-1  | {"time":1000,"event":"one"}',
      'api-1  | {"time":2000,"event":"two"}',
      'api-1  | {"time":3000,"event":"three"}',
    ];
    const serialized = lines.map((line) => serialize(line));
    const bytes = (line: string) => Buffer.byteLength(line, 'utf8') + 1;
    const maxBytes = bytes(serialized[1] ?? '') + bytes(serialized[2] ?? '');
    const result = run(
      ['--max-bytes', String(maxBytes)],
      `${lines.join('\n')}\n`,
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    const [summary, ...logLines] = result.stdout.trim().split('\n');
    expect(JSON.parse(summary ?? '')).toEqual({
      truncated: true,
      earliest: iso(2000),
      kept: 2,
      dropped: 0,
    });
    expect(logLines).toEqual(serialized.slice(1));
  });

  it('prints only the fixed code on failure and exits 1', () => {
    const result = run(['--max-bytes', 'oops'], `${fixture[0] ?? ''}\n`);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe('report.filter_failed');
    for (const value of PERSONAL) expect(result.stderr).not.toContain(value);
  });
});
