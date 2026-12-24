// K01-P3: what a document form with lines sends and reads, through the
// production command layer and query gate on real Postgres (ADR-026 §6.1,
// §6.2, §6.5, §12). The neutral fixture shares one calculation between its
// quote and its commands.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommandBus } from '../../packages/platform/command/index.js';
import type { UserActor } from '../../packages/sdk/src/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { corePermissions } from '../../packages/platform/identity/permissions.js';
import {
  rushFee,
  type SlipQuote,
  slipCommands,
  slipMigrations,
  slipModule,
} from './fixtures/slip-module.js';

const registry = createModuleRegistry([...platformModules, slipModule]);
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
const NOTE = 'Giao cho chị Ngọc Ánh 0912345678';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const accountId = crypto.randomUUID();
const owner: UserActor = {
  kind: 'user',
  accountId,
  role: 'owner',
  permissions: new Set([
    ...corePermissions.map((p) => p.key),
    'slip_sample.view',
    'slip_sample.edit',
  ]),
};

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const options = {
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  };
  await migrateDatabase({
    ...options,
    moduleMigrations: [{ manifest: slipModule, directory: slipMigrations }],
    deployment: { registry, build: 'form-lines-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: {
      info: (fields, message) => {
        logged.push([fields, message]);
      },
    },
  });
  bus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    aggregates: workspaceAggregates,
    moduleAccess: access.commandGate,
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...slipCommands,
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents],
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${accountId},'Owner','owner.lines@example.test',true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

const apply = (workspaceId: string, name: string, input: unknown) =>
  bus.applyDirect({
    workspaceId,
    actor: owner,
    source: { kind: 'admin' },
    commands: [{ name, input }],
    idempotencyKey: crypto.randomUUID(),
  });
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email: 'owner.lines@example.test' },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Phiếu thử' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await apply(id, 'platform.install_module', {
      moduleId: 'slip_sample',
      version: '1.0.0',
    }),
  ).toMatchObject({ status: 'applied' });
  const item = async (title: string, price: number, active = true) => {
    const result = await apply(id, 'slip_sample.create_item', {
      title,
      price,
      cost: 1_000,
      active,
    });
    if (result.status !== 'applied') throw new Error(result.status);
    return z.object({ itemId: z.uuid() }).parse(result.outputs[0]).itemId;
  };
  return {
    id,
    shirt: await item('Áo thun', 120_000),
    hat: await item('Mũ', 50_000),
    stopped: await item('Khăn', 30_000, false),
  };
}
const queries = (
  workspaceId: string,
  requests: { name: string; input: unknown }[],
  actor: UserActor = owner,
) => access.executeQueries(tenancy, workspaceId, actor, requests);
async function quote(workspaceId: string, input: unknown, actor = owner) {
  const result = (
    await queries(
      workspaceId,
      [{ name: 'slip_sample.quote_slip', input }],
      actor,
    )
  ).results[0];
  if (!result?.ok) throw new Error(JSON.stringify(result));
  return result.data as SlipQuote;
}
async function stored(workspaceId: string, slipId: string) {
  const slip = (
    await sql<{
      subtotal: number;
      total: number;
      rush: string;
      title: string;
    }>`select subtotal,total,rush,title from slip_sample.slip where workspace_id=${workspaceId} and id=${slipId}`.execute(
      admin,
    )
  ).rows[0];
  const lines = (
    await sql<{
      id: string;
      item_id: string;
      quantity: string;
      amount: number;
      position: number;
    }>`select id,item_id,quantity,amount,position from slip_sample.slip_line where workspace_id=${workspaceId} and slip_id=${slipId} order by position`.execute(
      admin,
    )
  ).rows;
  return { slip, lines };
}
const slipIdOf = (result: Awaited<ReturnType<typeof apply>>) => {
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return z.object({ slipId: z.uuid() }).parse(result.outputs[0]).slipId;
};

describe('create with lines (AC2) and quote = command (AC5)', () => {
  it('stores every line from one command, with the totals the quote showed', async () => {
    const w = await workspace();
    const input = {
      title: 'Phiếu A',
      rush: 'yes',
      lines: [
        { itemId: w.shirt, quantity: '2', note: NOTE },
        { itemId: w.hat, quantity: '3' },
      ],
    };
    const shown = await quote(w.id, input);
    expect(shown.values).toEqual({
      subtotal: 390_000,
      total: 390_000 + rushFee,
    });
    const slipId = slipIdOf(
      await apply(w.id, 'slip_sample.create_slip', input),
    );
    const saved = await stored(w.id, slipId);
    expect(saved.slip).toMatchObject(shown.values);
    expect(saved.lines.map((line) => line.amount)).toEqual(
      shown.lines.map((line) => line.values.amount),
    );
    expect(saved.lines.map((line) => line.position)).toEqual([0, 1]);
  });

  it('agrees with the command on random slips (one shared calculation)', async () => {
    const w = await workspace();
    const items = [w.shirt, w.hat];
    for (let round = 0; round < 8; round += 1) {
      const lines = Array.from({ length: 1 + (round % 3) }, (_, index) => ({
        itemId: items[(round + index) % 2] ?? w.shirt,
        quantity: String(1 + ((round * 7 + index * 3) % 9)),
      }));
      const input = {
        title: `Phiếu ${String(round)}`,
        rush: round % 2 ? 'yes' : 'no',
        lines,
      };
      const shown = await quote(w.id, input);
      const saved = await stored(
        w.id,
        slipIdOf(await apply(w.id, 'slip_sample.create_slip', input)),
      );
      expect(saved.slip).toMatchObject(shown.values);
      expect(saved.lines.map((line) => line.amount)).toEqual(
        shown.lines.map((line) => line.values.amount),
      );
    }
  });

  it('rejects a line the quote flagged, at the line input path (AC6)', async () => {
    const w = await workspace();
    const input = {
      title: 'Phiếu B',
      lines: [
        { itemId: w.shirt, quantity: '1' },
        { itemId: w.stopped, quantity: '1' },
      ],
    };
    expect((await quote(w.id, input)).issues).toEqual([
      { code: 'slip_sample.error.item_unavailable', field: 'lines.1.itemId' },
    ]);
    expect(await apply(w.id, 'slip_sample.create_slip', input)).toMatchObject({
      status: 'rejected',
      code: 'slip_sample.error.item_unavailable',
      details: { field: 'lines.1.itemId', paths: ['lines.1.itemId'] },
    });
  });

  it('reports schema errors of a line with line paths and line field codes', async () => {
    const w = await workspace();
    expect(
      await apply(w.id, 'slip_sample.create_slip', {
        title: 'Phiếu C',
        lines: [
          { itemId: w.shirt, quantity: '1' },
          { itemId: w.hat, quantity: '0' },
        ],
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['lines.1.quantity'],
        fieldCodes: {
          lines: 'slip_sample.error.quantity',
          'lines.1.quantity': 'slip_sample.error.quantity',
        },
      },
    });
  });
});

describe('edit (AC3)', () => {
  async function seeded() {
    const w = await workspace();
    const slipId = slipIdOf(
      await apply(w.id, 'slip_sample.create_slip', {
        title: 'Phiếu sửa',
        lines: [
          { itemId: w.shirt, quantity: '1' },
          { itemId: w.hat, quantity: '1' },
          { itemId: w.shirt, quantity: '4' },
        ],
      }),
    );
    return { ...w, slipId, before: await stored(w.id, slipId) };
  }
  const journal = async (workspaceId: string, runId: string) =>
    (
      await sql<{
        table_name: string;
        op: string;
        row_id: string;
      }>`select table_name, op, row_id from platform.audit_change where workspace_id=${workspaceId} and command_run_id=${runId} order by table_name, op, row_id`.execute(
        admin,
      )
    ).rows;

  it('loads header and lines in one batch, lines filtered by the parent column', async () => {
    const w = await seeded();
    const response = await queries(w.id, [
      {
        name: 'slip_sample.slips',
        input: { ids: [w.slipId], select: ['title', 'rush'] },
      },
      {
        name: 'slip_sample.slip_lines',
        input: {
          filter: { slip_id: { eq: w.slipId } },
          limit: 100,
          select: ['id', 'item_id', 'quantity', 'note'],
          include: { refs: true },
        },
      },
    ]);
    const lines = response.results[1];
    expect(lines?.ok).toBe(true);
    if (!lines?.ok) return;
    const data = lines.data as {
      items: { id: string; refs: Record<string, { title: string }> }[];
      nextCursor: string | null;
    };
    expect(data.items.map((item) => item.id)).toEqual(
      w.before.lines.map((line) => line.id),
    );
    expect(data.items[0]?.refs.item_id?.title).toBe('Áo thun');
    expect(data.nextCursor).toBeNull();
  });

  it('a header-only patch keeps every line', async () => {
    const w = await seeded();
    const result = await apply(w.id, 'slip_sample.update_slip', {
      slipId: w.slipId,
      rush: 'yes',
    });
    expect(result.status).toBe('applied');
    const after = await stored(w.id, w.slipId);
    expect(after.lines).toEqual(w.before.lines);
    expect(after.slip?.total).toBe((w.before.slip?.subtotal ?? 0) + rushFee);
    if (result.status !== 'applied') return;
    expect(
      (await journal(w.id, result.runId)).map((row) => row.table_name),
    ).toEqual(['slip_sample.slip']);
  });

  it('the whole array: kept lines by id, new lines without id, absent lines removed, one journal row per changed line', async () => {
    const w = await seeded();
    const [first, second, third] = w.before.lines;
    if (!first || !second || !third) throw new Error('seed');
    const input = {
      slipId: w.slipId,
      lines: [
        { lineId: third.id, itemId: w.shirt, quantity: '4' },
        { lineId: first.id, itemId: w.shirt, quantity: '5' },
        { itemId: w.hat, quantity: '2' },
      ],
    };
    const shown = await quote(w.id, input);
    const result = await apply(w.id, 'slip_sample.update_slip', input);
    expect(result.status).toBe('applied');
    const after = await stored(w.id, w.slipId);
    expect(after.slip).toMatchObject(shown.values);
    expect(after.lines.map((line) => [line.id, line.quantity])).toEqual([
      [third.id, '4'],
      [first.id, '5'],
      [expect.any(String), '2'],
    ]);
    if (result.status !== 'applied') return;
    const rows = (await journal(w.id, result.runId)).filter(
      (row) => row.table_name === 'slip_sample.slip_line',
    );
    const added = after.lines[2]?.id;
    expect(rows).toHaveLength(4);
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          table_name: 'slip_sample.slip_line',
          op: 'delete',
          row_id: second.id,
        },
        { table_name: 'slip_sample.slip_line', op: 'insert', row_id: added },
        { table_name: 'slip_sample.slip_line', op: 'update', row_id: first.id },
        { table_name: 'slip_sample.slip_line', op: 'update', row_id: third.id },
      ]),
    );
  });

  it('rejects a line id of another slip at its element path', async () => {
    const w = await seeded();
    const other = slipIdOf(
      await apply(w.id, 'slip_sample.create_slip', {
        title: 'Phiếu khác',
        lines: [{ itemId: w.hat, quantity: '1' }],
      }),
    );
    const foreign = (await stored(w.id, other)).lines[0]?.id;
    expect(
      await apply(w.id, 'slip_sample.update_slip', {
        slipId: w.slipId,
        lines: [
          { itemId: w.hat, quantity: '1' },
          { lineId: foreign, itemId: w.hat, quantity: '1' },
        ],
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'slip_sample.error.unknown_line',
      details: { paths: ['lines.1.lineId'] },
    });
  });
});

describe('quote is a read (AC5, ADR-026 §6.2, §12)', () => {
  it('writes nothing, makes no draft, returns no cost, is marked pii', async () => {
    const w = await workspace();
    const count = async () =>
      (
        await sql<{
          runs: number;
          sets: number;
          slips: number;
        }>`select (select count(*)::int from platform.command_run where workspace_id=${w.id}) as runs, (select count(*)::int from platform.changeset where workspace_id=${w.id}) as sets, (select count(*)::int from slip_sample.slip where workspace_id=${w.id}) as slips`.execute(
          admin,
        )
      ).rows[0];
    const before = await count();
    const shown = await quote(w.id, {
      title: 'Phiếu',
      lines: [{ itemId: w.shirt }],
    });
    expect(await count()).toEqual(before);
    expect(JSON.stringify(shown)).not.toContain('cost');
    expect(shown.lines[0]?.defaults).toEqual({ quantity: '1' });
    const json = z.toJSONSchema(
      slipModule.queries.find((q) => q.name === 'slip_sample.quote_slip')
        ?.output ?? z.never(),
    ) as { pii?: boolean };
    expect(json.pii).toBe(true);
    expect(JSON.stringify(logged)).not.toContain('Ngọc Ánh');
  });

  it('is denied without the view permission and isolated per workspace', async () => {
    const a = await workspace();
    const b = await workspace();
    const stranger: UserActor = {
      ...owner,
      permissions: new Set(['identity.view_workspace']),
    };
    expect(
      await queries(
        a.id,
        [{ name: 'slip_sample.quote_slip', input: { lines: [] } }],
        stranger,
      ),
    ).toEqual({ results: [{ ok: false, code: 'workspace.forbidden' }] });
    // Workspace B cannot price A's item: it is unknown there.
    const shown = await quote(b.id, {
      lines: [{ itemId: a.shirt, quantity: '1' }],
    });
    expect(shown.values.subtotal).toBe(0);
    expect(shown.issues[0]?.code).toBe('slip_sample.error.item_unavailable');
    // Nor read or write A's lines.
    const slipId = slipIdOf(
      await apply(a.id, 'slip_sample.create_slip', {
        title: 'A',
        lines: [{ itemId: a.shirt, quantity: '1' }],
      }),
    );
    const read = (
      await queries(b.id, [
        {
          name: 'slip_sample.slip_lines',
          input: { filter: { slip_id: { eq: slipId } } },
        },
      ])
    ).results[0];
    expect(read).toMatchObject({ ok: true, data: { items: [] } });
    expect(
      await apply(b.id, 'slip_sample.update_slip', {
        slipId,
        lines: [{ itemId: b.shirt, quantity: '1' }],
      }),
    ).toMatchObject({ status: 'rejected', code: 'slip_sample.error.missing' });
  });

  it('p95 under 150 ms for 20 lines', async () => {
    const w = await workspace();
    const input = {
      title: 'Phiếu lớn',
      lines: Array.from({ length: 20 }, (_, index) => ({
        itemId: index % 2 ? w.shirt : w.hat,
        quantity: String(1 + index),
      })),
    };
    const times: number[] = [];
    for (let round = 0; round < 40; round += 1) {
      const started = performance.now();
      await quote(w.id, input);
      times.push(performance.now() - started);
    }
    times.sort((x, y) => x - y);
    const p95 = times[Math.floor(times.length * 0.95) - 1] ?? Infinity;
    expect(p95).toBeLessThan(150);
  });
});
