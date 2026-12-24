import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from './pool.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  defineCommand,
  type CommandBatch,
  type CommandContext,
  type RegisteredCommand,
} from '../command/index.js';
import { createTenancy, type Tenancy } from './index.js';
import { migrateDatabase } from './migrations/runner.js';
import { smtpMailer } from '../mail/index.js';
interface Database {
  'command_test.item': { id: string; workspace_id: string; value: number };
}
const workspaceA = '0a30da9e-6fc0-4c92-8f34-26d77808e091';
const workspaceB = 'af8e74d4-a001-4c58-a004-1f58d22441ce';
const accountId = '7f0bd02f-df35-41a5-bad0-8753d749d0d6';
const actor = {
  kind: 'user' as const,
  accountId,
  role: 'owner' as const,
  permissions: new Set(['probe.manage']),
};
let container: StartedPostgreSqlContainer | undefined;
let admin: Kysely<Database> | undefined;
let tenancy: Tenancy<Database>;
let bus: CommandBus<Database>;
let calls = 0;
let key = 0;
const commands: RegisteredCommand<Database>[] = [];
const inputSchema = z.object({
  id: z.uuid().optional(),
  value: z.number().int(),
  fail: z.boolean().optional(),
});
const create = defineCommand({
  name: 'probe.create_item',
  input: inputSchema,
  output: z.object({ id: z.uuid() }),
  permission: 'probe.manage',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: ['probe.item_created'],
  inverse: { kind: 'none', reason: 'probe.no_inverse' },
  handler: async (ctx: CommandContext<Database>, input) => {
    calls++;
    const id = input.id ?? ctx.newId();
    await ctx.db
      .insertInto('command_test.item')
      .values({ id, workspace_id: ctx.workspaceId, value: input.value })
      .execute();
    ctx.emit('probe.item_created', { itemId: id }, { type: 'item', id });
    if (input.fail) ctx.reject('probe.invalid_state');
    return { id };
  },
});
function batch(overrides: Partial<CommandBatch> = {}): CommandBatch {
  return {
    workspaceId: workspaceA,
    actor,
    source: { kind: 'admin' },
    idempotencyKey: `key-${String(key++)}`,
    commands: [{ name: create.name, input: { value: 1 } }],
    ...overrides,
  };
}
function roleUrl(url: string, role: string) {
  const result = new URL(url);
  result.username = role;
  result.password = `${role}_test`;
  return result.toString();
}
beforeAll(async () => {
  const adminUrl =
    process.env.TEST_DATABASE_URL ??
    (container = await new PostgreSqlContainer(
      'postgres:18',
    ).start()).getConnectionUri();
  const appUrl = roleUrl(adminUrl, 'kitbase_app');
  const sysUrl = roleUrl(adminUrl, 'kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema command_test authorization kitbase_owner`.execute(
      tx,
    );
    await sql`create table command_test.item (id uuid primary key, workspace_id uuid not null, value integer not null)`.execute(
      tx,
    );
    await sql`select platform.register_tenant_table('command_test.item'::regclass)`.execute(
      tx,
    );
  });
  tenancy = await createTenancy<Database>({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
  commands.push(create);
  bus = new CommandBus({
    tenancy,
    commands: () => commands,
    aggregates: [{ type: 'item', table: 'command_test.item' }],
    events: [
      {
        type: 'probe.item_created',
        version: 1,
        aggregateType: 'item',
        payload: z.object({ itemId: z.uuid() }).strict(),
      },
    ],
  });
});
afterAll(async () => {
  await tenancy.close();
  if (admin) {
    await sql`drop schema if exists command_test cascade`.execute(admin);
    await admin.destroy();
  }
  await container?.stop();
});
async function count(table: string, runId: string) {
  return tenancy.withWorkspace(
    workspaceA,
    actor,
    async (tx) =>
      (
        await sql<{
          count: string;
        }>`select count(*) as count from ${sql.table(table)} where command_run_id=${runId}`.execute(
          tx,
        )
      ).rows[0]?.count,
  );
}
describe('direct command transactions', () => {
  it('commits the batch with versioned outbox envelopes and transaction context', async () => {
    const result = await bus.applyDirect(
      batch({
        commands: [
          { ref: 'first', name: create.name, input: { value: 1 } },
          { name: create.name, input: { value: 2 } },
        ],
      }),
    );
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.outputs).toHaveLength(2);
    expect(await count('platform.outbox_event', result.runId)).toBe('2');
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      const events = await sql<{
        version: number;
        source: unknown;
        actor_account_id: string;
        depth: number;
        aggregate_seq: string;
      }>`select * from platform.outbox_event where command_run_id=${result.runId}`.execute(
        tx,
      );
      expect(
        events.rows.every(
          (event) =>
            event.version === 1 &&
            event.actor_account_id === accountId &&
            event.depth === 0 &&
            event.aggregate_seq === '1',
        ),
      ).toBe(true);
      expect(events.rows[0]?.source).toEqual({ kind: 'admin' });
    });
  });
  it('rolls back all rows, outbox and idempotency reservation on business rejection', async () => {
    const id = 'd6dbba93-7e01-457e-9616-a430c0c1e102';
    const request = batch({
      commands: [
        { name: create.name, input: { value: 1, id } },
        { name: create.name, input: { value: 2, fail: true } },
      ],
    });
    expect(await bus.applyDirect(request)).toEqual({
      status: 'rejected',
      code: 'probe.invalid_state',
    });
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      expect(
        await tx
          .selectFrom('command_test.item')
          .selectAll()
          .where('id', '=', id)
          .execute(),
      ).toEqual([]);
      expect(
        (
          await sql`select * from platform.idempotency_key where key=${request.idempotencyKey}`.execute(
            tx,
          )
        ).rows,
      ).toEqual([]);
    });
    const fixed = {
      ...request,
      commands: [{ name: create.name, input: { value: 1, id } }],
    };
    expect((await bus.applyDirect(fixed)).status).toBe('applied');
  });
  it('serializes simultaneous duplicates, replays the first response, rejects changed content', async () => {
    const request = batch();
    const before = calls;
    const results = await Promise.all([
      bus.applyDirect(request),
      bus.applyDirect(request),
      bus.applyDirect(request),
    ]);
    expect(calls - before).toBe(1);
    expect(results.every((result) => result.status === 'applied')).toBe(true);
    const runs = results.map((result) =>
      result.status === 'applied' ? result.runId : '',
    );
    expect(new Set(runs).size).toBe(1);
    expect(
      results.filter(
        (result) => result.status === 'applied' && result.replayed,
      ),
    ).toHaveLength(2);
    expect(
      await bus.applyDirect({
        ...request,
        commands: [{ name: create.name, input: { value: 99 } }],
      }),
    ).toEqual({ status: 'rejected', code: 'command.idempotency_conflict' });
  });
  it('checks every top-level permission and source before running any handler, including replay', async () => {
    const before = calls;
    for (const change of [
      { actor: { ...actor, permissions: new Set<string>() } },
      { source: { kind: 'storefront' as const } },
      { source: { kind: 'agent' as const } },
      {
        actor: {
          ...actor,
          via: {
            kind: 'agent' as const,
            agentRunId: workspaceA,
            conversationId: workspaceB,
          },
        },
      },
    ]) {
      expect((await bus.applyDirect(batch(change))).status).toBe('rejected');
    }
    expect(calls).toBe(before);
    const request = batch();
    await bus.applyDirect(request);
    expect(
      await bus.applyDirect({
        ...request,
        actor: { ...actor, permissions: new Set() },
      }),
    ).toEqual({ status: 'rejected', code: 'workspace.forbidden' });
  });
  it('cannot read or write another workspace or its outbox/idempotency records', async () => {
    const request = batch();
    const result = await bus.applyDirect(request);
    expect(result.status).toBe('applied');
    await tenancy.withWorkspace(workspaceB, actor, async (tx) => {
      expect(
        (
          await sql`select * from platform.idempotency_key where workspace_id=${workspaceA}`.execute(
            tx,
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await sql`select * from platform.outbox_event where workspace_id=${workspaceA}`.execute(
            tx,
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await sql`select * from platform.aggregate_seq where workspace_id=${workspaceA}`.execute(
            tx,
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await tx
            .updateTable('command_test.item')
            .set({ value: 100 })
            .where('workspace_id', '=', workspaceA)
            .executeTakeFirst()
        ).numUpdatedRows,
      ).toBe(0n);
    });
    await expect(
      tenancy.withWorkspace(workspaceB, actor, async (tx) =>
        sql`insert into platform.aggregate_seq values (${workspaceA},'item',${workspaceA},1)`.execute(
          tx,
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(
      (await bus.applyDirect({ ...request, workspaceId: workspaceB })).status,
    ).toBe('applied');
  });
  it('supports account commands only for account actors and rejects them for workspace users', async () => {
    const account = defineCommand({
      ...create,
      name: 'identity.create_workspace',
      permission: 'account',
      agent: 'forbidden',
    });
    commands.push(account);
    const request = batch({
      commands: [{ name: account.name, input: { value: 1 } }],
    });
    expect(await bus.applyDirect(request)).toEqual({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
    expect(
      (
        await bus.applyDirect({
          ...request,
          actor: { kind: 'account', accountId, email: 'member@example.test' },
        })
      ).status,
    ).toBe('applied');
  });
  it('validates schema, refs and outputs and never returns internal error text', async () => {
    expect(
      await bus.applyDirect(
        batch({
          commands: [{ name: create.name, input: { value: 'invalid' } }],
        }),
      ),
    ).toMatchObject({
      status: 'rejected',
      code: 'command.invalid_input',
      details: { paths: ['value'] },
    });
    expect(
      await bus.applyDirect(
        batch({
          commands: [
            { name: create.name, input: { value: { $ref: 'missing.id' } } },
          ],
        }),
      ),
    ).toEqual({ status: 'rejected', code: 'command.invalid_reference' });
    const invalid = defineCommand({
      ...create,
      name: 'probe.bad_output',
      output: z.object({ id: z.uuid() }).refine(() => false),
      inverse: { kind: 'none', reason: 'probe.no_inverse' },
      handler: async (ctx: CommandContext<Database>, input) => {
        await create.handler(ctx, input);
        throw new Error('private@example.test db secret');
      },
    });
    commands.push(invalid);
    const result = await bus.applyDirect(
      batch({ commands: [{ name: invalid.name, input: { value: 1 } }] }),
    );
    expect(result).toMatchObject({ status: 'failed', code: 'command.failed' });
    expect(JSON.stringify(result)).not.toContain('private');
  });
  it('resolves previous outputs and locks aggregates in the same transaction', async () => {
    const update = defineCommand({
      ...create,
      name: 'probe.update_item',
      input: z.object({ id: z.uuid(), value: z.number() }),
      handler: async (ctx: CommandContext<Database>, input) => {
        await ctx.lock({ type: 'item', id: input.id });
        await ctx.db
          .updateTable('command_test.item')
          .set({ value: input.value })
          .where('id', '=', input.id)
          .execute();
        ctx.emit(
          'probe.item_created',
          { itemId: input.id },
          { type: 'item', id: input.id },
        );
        return { id: input.id };
      },
    });
    commands.push(update);
    const result = await bus.applyDirect(
      batch({
        commands: [
          { ref: 'created', name: create.name, input: { value: 1 } },
          {
            name: update.name,
            input: { id: { $ref: 'created.id' }, value: 9 },
          },
        ],
      }),
    );
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      const rows = await sql<{
        aggregate_seq: string;
      }>`select aggregate_seq from platform.outbox_event where command_run_id=${result.runId} order by id`.execute(
        tx,
      );
      expect(rows.rows.map((row) => row.aggregate_seq)).toEqual(['1', '2']);
    });
  });
  it('holds aggregate row locks until commit and serializes competing changes', async () => {
    const id = '40f543ef-e07e-47d2-b082-6c2c5e320b2c';
    expect(
      (
        await bus.applyDirect(
          batch({ commands: [{ name: create.name, input: { id, value: 0 } }] }),
        )
      ).status,
    ).toBe('applied');
    const increment = defineCommand({
      ...create,
      name: 'probe.increment_item',
      inverse: { kind: 'none', reason: 'probe.no_inverse' },
      input: z.object({ id: z.uuid() }),
      handler: async (ctx: CommandContext<Database>, input) => {
        await ctx.lock({ type: 'item', id: input.id });
        const settings = await sql<{
          isolation: string;
          statement: string;
          lock: string;
          run: string;
        }>`select current_setting('transaction_isolation') as isolation, current_setting('statement_timeout') as statement, current_setting('lock_timeout') as lock, current_setting('app.command_run_id') as run`.execute(
          ctx.db,
        );
        expect(settings.rows[0]).toMatchObject({
          isolation: 'read committed',
          statement: '5s',
          lock: '3s',
        });
        expect(settings.rows[0]?.run).toMatch(/^[0-9a-f-]{36}$/);
        const row = await ctx.db
          .selectFrom('command_test.item')
          .selectAll()
          .where('id', '=', input.id)
          .executeTakeFirstOrThrow();
        await sql`select pg_sleep(0.04)`.execute(ctx.db);
        await ctx.db
          .updateTable('command_test.item')
          .set({ value: row.value + 1 })
          .where('id', '=', input.id)
          .execute();
        return { id: input.id };
      },
    });
    commands.push(increment);
    const request = () =>
      batch({ commands: [{ name: increment.name, input: { id } }] });
    expect(
      (
        await Promise.all([
          bus.applyDirect(request()),
          bus.applyDirect(request()),
        ])
      ).every((result) => result.status === 'applied'),
    ).toBe(true);
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      expect(
        (
          await tx
            .selectFrom('command_test.item')
            .selectAll()
            .where('id', '=', id)
            .executeTakeFirstOrThrow()
        ).value,
      ).toBe(2);
    });
  });
  it('applies input schema transformations once and exposes no agent apply method', async () => {
    const id = '4ac8aad3-2a94-4586-a53b-c291af3650d3';
    const transformed = defineCommand({
      ...create,
      name: 'probe.transformed_item',
      input: z.object({
        id: z.uuid(),
        value: z.number().transform((value) => value + 1),
      }),
    });
    commands.push(transformed);
    expect(
      (
        await bus.applyDirect(
          batch({
            commands: [{ name: transformed.name, input: { id, value: 1 } }],
          }),
        )
      ).status,
    ).toBe('applied');
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      expect(
        (
          await tx
            .selectFrom('command_test.item')
            .selectAll()
            .where('id', '=', id)
            .executeTakeFirstOrThrow()
        ).value,
      ).toBe(2);
    });
    expect(bus.forAgent()).not.toHaveProperty('applyDirect');
    expect(Object.isFrozen(bus.forAgent())).toBe(true);
  });
  it('reuses UUIDv7 allocations and time across transaction retries', async () => {
    const ids: string[] = [];
    const times: number[] = [];
    const retry = defineCommand({
      ...create,
      name: 'probe.retry_item',
      handler: (ctx: CommandContext<Database>) => {
        ids.push(ctx.newId());
        times.push(ctx.now().getTime());
        if (ids.length === 1)
          throw Object.assign(new Error('retry'), { code: '40P01' });
        return Promise.resolve({ id: ids[ids.length - 1] ?? '' });
      },
    });
    commands.push(retry);
    const result = await bus.applyDirect(
      batch({ commands: [{ name: retry.name, input: { value: 1 } }] }),
    );
    expect(result.status).toBe('applied');
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(times[0]).toBe(times[1]);
    expect(ids[0]?.[14]).toBe('7');
  });
  it('blocks fetch and email before external work occurs inside a handler', async () => {
    const blocked: string[] = [];
    for (const [name, effect] of [
      [
        'probe.http_effect',
        () => fetch('http://127.0.0.1:1/should-never-connect'),
      ],
      [
        'probe.email_effect',
        () =>
          smtpMailer({
            host: '127.0.0.1',
            port: 1,
            security: 'plain',
            from: { name: 'Kitbase', address: 'no-reply@kitbase.local' },
          }).send({
            to: 'private@example.test',
            subject: 'test',
            text: 'test',
            html: 'test',
          }),
      ],
    ] as const) {
      const command = defineCommand({
        ...create,
        name,
        handler: async (ctx: CommandContext<Database>, input) => {
          await create.handler(ctx, input);
          try {
            await effect();
          } catch (error) {
            blocked.push(error instanceof Error ? error.message : 'unknown');
            throw error;
          }
          return { id: accountId };
        },
      });
      commands.push(command);
      expect(
        await bus.applyDirect(
          batch({ commands: [{ name, input: { value: 1 } }] }),
        ),
      ).toMatchObject({ status: 'failed', code: 'command.failed' });
    }
    expect(blocked).toEqual([
      'External effects are forbidden in command handlers',
      'External effects are forbidden in command handlers',
    ]);
  });
});
