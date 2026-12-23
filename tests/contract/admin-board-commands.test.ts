// C05-S11: what the board reads and sends, through the production query gate
// and command layer on real Postgres (ADR-009 §4, ADR-019 §2, gate 3).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  defineCommand,
  type CommandContext,
  type UserActor,
} from '../../packages/sdk/src/index.js';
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
import { workspaceCommandRoutes } from '../../apps/api/src/commands.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import {
  boardCommands,
  boardMigrations,
  boardModule,
} from './fixtures/board-module.js';

const registry = createModuleRegistry([...platformModules, boardModule]);
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
const TITLE = 'Gọi lại chị Ngọc Ánh về báo giá';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const accountId = crypto.randomUUID();
const ownerActor: UserActor = {
  kind: 'user',
  accountId,
  role: 'owner',
  permissions: new Set([
    ...corePermissions.map((p) => p.key),
    'stage_sample.view',
    'stage_sample.edit',
  ]),
};
const reader: UserActor = {
  ...ownerActor,
  role: 'staff',
  permissions: new Set(['identity.view_workspace', 'stage_sample.view']),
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
    moduleMigrations: [{ manifest: boardModule, directory: boardMigrations }],
    deployment: { registry, build: 'board-test', actor: 'test' },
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
      ...boardCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...boardModule.events,
    ],
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${accountId},'Owner','owner.board@example.test',true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function apply(workspaceId: string, name: string, input: unknown) {
  return bus.applyDirect({
    workspaceId,
    actor: ownerActor,
    source: { kind: 'admin' },
    commands: [{ name, input }],
    idempotencyKey: crypto.randomUUID(),
  });
}
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email: 'owner.board@example.test' },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Bảng thử' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await apply(id, 'platform.install_module', {
      moduleId: 'stage_sample',
      version: '1.0.0',
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function card(workspaceId: string, stage: string, title = TITLE) {
  const result = await apply(workspaceId, 'stage_sample.create_card', {
    title,
    stage,
  });
  if (result.status !== 'applied') throw new Error(result.status);
  return z.object({ cardId: z.uuid() }).parse(result.outputs[0]).cardId;
}
const route = (actor: UserActor) =>
  workspaceCommandRoutes({
    bus: {
      applyDirect: (input) => bus.applyDirect(input),
      undo: (...args) => bus.undo(...args),
      applyChangeSet: (...args) => bus.applyChangeSet(...args),
    },
    resolveActor: () => Promise.resolve(actor),
  });
async function post(
  workspaceId: string,
  path: string,
  body?: unknown,
  actor = ownerActor,
) {
  const response = await route(actor).request(`/api/w/${workspaceId}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown> & {
      runId?: string;
      id?: string;
      status?: string;
      code?: string;
    },
  };
}
/** Exactly what the admin sends for one move (ADR-019 §2). */
const move = (
  workspaceId: string,
  cardId: string,
  from: string,
  to: string,
  actor = ownerActor,
) =>
  post(
    workspaceId,
    '/commands',
    {
      commands: [
        {
          name: 'stage_sample.move_card',
          input: { cardId, stage: to, expectedStage: from },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
    actor,
  );
/**
 * Workspace overlay as a kit/owner would set it; C05 has no settings screen.
 * Business tables only accept command writes, so a test-only command sets it
 * on a bus without the module gate (as module-install.test.ts does).
 */
const configureCommand = defineCommand({
  name: 'fixture.configure_board',
  input: z.object({ reopen: z.boolean() }),
  output: z.object({}),
  permission: 'platform.manage_modules',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: CommandContext<unknown>, input) {
    const config = { stateMachines: { stage: { optional: input } } };
    await sql`insert into platform.workspace_overlay(workspace_id,module_id,config) values(${ctx.workspaceId},'stage_sample',${JSON.stringify(config)}::jsonb) on conflict(workspace_id,module_id) do update set config=excluded.config`.execute(
      ctx.db,
    );
    return {};
  },
});
async function configure(workspaceId: string, reopen: boolean) {
  const seed = new CommandBus({ tenancy, commands: () => [configureCommand] });
  expect(
    await seed.applyDirect({
      workspaceId,
      actor: ownerActor,
      source: { kind: 'admin' },
      commands: [{ name: configureCommand.name, input: { reopen } }],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
}
async function stageOf(workspaceId: string, cardId: string) {
  return (
    await sql<{
      stage: string;
    }>`select stage from stage_sample.card where workspace_id=${workspaceId} and id=${cardId}`.execute(
      admin,
    )
  ).rows[0]?.stage;
}
async function movedEvents(workspaceId: string) {
  return (
    await sql`select 1 from platform.outbox_event where workspace_id=${workspaceId} and type='stage_sample.card_moved'`.execute(
      admin,
    )
  ).rows.length;
}
/** The board's one request: a count query plus one page per column. */
async function readBoard(
  workspaceId: string,
  actor: UserActor,
  filter: Record<string, unknown> = {},
) {
  const columns = boardModule.tables.card.columns.stage.enumValues;
  const response = await access.executeQueries(tenancy, workspaceId, actor, [
    {
      name: 'stage_sample.cards',
      input: {
        limit: 1,
        select: ['id'],
        filter,
        include: { countsBy: 'stage' },
      },
    },
    ...columns.map((value) => ({
      name: 'stage_sample.cards',
      // As the admin does: the column narrows, never replaces, a stage filter.
      input: {
        limit: 20,
        filter: {
          ...filter,
          stage: { ...(filter.stage as object | undefined), in: [value] },
        },
      },
    })),
  ]);
  const pageSchema = z.object({
    items: z.array(z.object({ id: z.string() })),
    nextCursor: z.string().nullable(),
    counts: z
      .array(z.object({ value: z.string().nullable(), count: z.number() }))
      .optional(),
  });
  const [counts, ...pages] = response.results.map((result) => {
    if (!result.ok) throw new Error('query failed');
    return pageSchema.parse(result.data);
  });
  return {
    counts: Object.fromEntries(
      (counts?.counts ?? []).map((entry) => [entry.value ?? '', entry.count]),
    ),
    columns: Object.fromEntries(
      columns.map((value, index) => [value, pages[index]]),
    ),
  };
}
async function boardMetadata(workspaceId: string, actor: UserActor) {
  const response = await access.executeQueries(tenancy, workspaceId, actor, [
    { name: 'platform.get_workspace_schema', input: {} },
  ]);
  const result = response.results[0];
  if (!result?.ok) throw new Error('schema failed');
  return workspaceSchemaOutput
    .parse(result.data)
    .modules.find((module) => module.id === 'stage_sample')
    ?.views.find((view) => view.kind === 'kanban')?.board;
}

describe('board read (AC1, AC6; ADR-009 §4)', () => {
  it('loads counts and 20 cards per column in one batch, then more per column', async () => {
    const ws = await workspace();
    for (let index = 0; index < 25; index += 1)
      await card(ws, 'todo', `Việc ${String(index).padStart(2, '0')}`);
    await card(ws, 'doing');
    const board = await readBoard(ws, ownerActor);
    expect(board.counts).toEqual({ todo: 25, doing: 1 });
    expect(board.columns.todo?.items).toHaveLength(20);
    expect(board.columns.doing?.items).toHaveLength(1);
    expect(board.columns.review?.items).toEqual([]);
    expect(board.columns.done?.items).toEqual([]);
    // "Xem thêm" pages one column with its own cursor.
    const response = await access.executeQueries(tenancy, ws, ownerActor, [
      {
        name: 'stage_sample.cards',
        input: {
          limit: 20,
          filter: { stage: { in: ['todo'] } },
          cursor: board.columns.todo?.nextCursor,
        },
      },
    ]);
    const next = response.results[0];
    expect(next?.ok && (next.data as { items: unknown[] }).items).toHaveLength(
      5,
    );
    // The same filter narrows every column (AC6): stage eq plus column in.
    const narrowed = await readBoard(ws, ownerActor, {
      stage: { eq: 'doing' },
    });
    expect(narrowed.counts).toEqual({ doing: 1 });
    expect(narrowed.columns.todo?.items).toEqual([]);
    expect(narrowed.columns.doing?.items).toHaveLength(1);
  });

  it('keeps workspaces apart for reads and moves', async () => {
    const a = await workspace();
    const b = await workspace();
    const cardA = await card(a, 'todo');
    expect((await readBoard(b, ownerActor)).counts).toEqual({});
    expect((await move(b, cardA, 'todo', 'doing')).body).toMatchObject({
      status: 'rejected',
      code: 'stage_sample.card_not_found',
    });
    expect(await stageOf(a, cardA)).toBe('todo');
  });
});

describe('moving a card (AC2–AC5; gate 3)', () => {
  it('runs the declared command with source admin, journals it, counts follow, and undo restores', async () => {
    const ws = await workspace();
    const id = await card(ws, 'todo');
    const moved = await move(ws, id, 'todo', 'doing');
    expect(moved.status).toBe(200);
    expect(moved.body.status).toBe('applied');
    expect(await stageOf(ws, id)).toBe('doing');
    const journal = await sql<{
      source: { kind: string };
      name: string;
    }>`select r.source, i.name from platform.command_run r join platform.command_run_item i on i.workspace_id=r.workspace_id and i.command_run_id=r.id where r.workspace_id=${ws} and r.id=${moved.body.runId ?? ''}`.execute(
      admin,
    );
    expect(journal.rows).toEqual([
      { source: { kind: 'admin' }, name: 'stage_sample.move_card' },
    ]);
    expect(await movedEvents(ws)).toBe(1);
    expect((await readBoard(ws, ownerActor)).counts).toEqual({ doing: 1 });

    // Toast undo: the same C03 route the saved form uses.
    let undone = await post(ws, `/runs/${moved.body.runId ?? ''}/undo`);
    if (undone.body.status === 'draft')
      undone = await post(ws, `/changesets/${undone.body.id ?? ''}/apply`);
    expect(undone.body).toMatchObject({ status: 'applied' });
    expect(await stageOf(ws, id)).toBe('todo');
  });

  it('refuses an edge the machine does not declare, even when called directly', async () => {
    const ws = await workspace();
    const id = await card(ws, 'todo');
    expect((await move(ws, id, 'todo', 'done')).body).toMatchObject({
      status: 'rejected',
      code: 'stage_sample.transition_not_allowed',
    });
    expect(await stageOf(ws, id)).toBe('todo');
    expect(await movedEvents(ws)).toBe(0);
  });

  it('refuses a stale source even when the current state has the same edge', async () => {
    const ws = await workspace();
    const id = await card(ws, 'todo');
    // Someone else moved it todo → doing; doing → review is a valid edge.
    expect((await move(ws, id, 'todo', 'doing')).body.status).toBe('applied');
    expect((await move(ws, id, 'todo', 'review')).body).toMatchObject({
      status: 'rejected',
      code: 'stage_sample.stale_stage',
    });
    expect(await stageOf(ws, id)).toBe('doing');
  });

  it('keeps an optional transition off until the effective config turns it on', async () => {
    const ws = await workspace();
    const id = await card(ws, 'done');
    const reopen = (board: Awaited<ReturnType<typeof boardMetadata>>) =>
      board?.transitions.some((t) => t.from === 'done' && t.to === 'doing');
    expect(reopen(await boardMetadata(ws, ownerActor))).toBe(false);
    expect((await move(ws, id, 'done', 'doing')).body).toMatchObject({
      status: 'rejected',
      code: 'stage_sample.transition_not_allowed',
    });
    await configure(ws, true);
    expect(reopen(await boardMetadata(ws, ownerActor))).toBe(true);
    expect((await move(ws, id, 'done', 'doing')).body.status).toBe('applied');
    await configure(ws, false);
    expect((await move(ws, id, 'doing', 'review')).body.status).toBe('applied');
    expect((await move(ws, id, 'review', 'done')).body.status).toBe('applied');
    expect((await move(ws, id, 'done', 'doing')).body).toMatchObject({
      status: 'rejected',
      code: 'stage_sample.transition_not_allowed',
    });
  });

  it('gives a reader the columns without transitions and rejects a direct call (AC5)', async () => {
    const ws = await workspace();
    const id = await card(ws, 'todo');
    const board = await boardMetadata(ws, reader);
    expect(board?.columns.map((column) => column.value)).toEqual([
      'todo',
      'doing',
      'review',
      'done',
    ]);
    expect(board?.transitions).toEqual([]);
    expect((await readBoard(ws, reader)).counts).toEqual({ todo: 1 });
    const denied = await move(ws, id, 'todo', 'doing', reader);
    expect(denied.body).toMatchObject({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
    expect(await stageOf(ws, id)).toBe('todo');
  });

  it('logs no card title', () => {
    expect(JSON.stringify(logged)).not.toContain(TITLE);
  });
});
