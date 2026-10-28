import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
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
import { inspectBusinessTables } from './business-catalog.js';
import { withUnscopedAppTransaction } from './internal/testing.js';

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
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const commands: RegisteredCommand<unknown>[] = [];
let key = 0;
const create = defineCommand({
  name: 'probe.create_item',
  input: z.object({
    id: z.uuid(),
    value: z.number().int(),
    secret: z.string().optional(),
  }),
  output: z.object({ id: z.uuid(), token: z.string() }),
  permission: 'probe.manage',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  audit: { input: ['id', 'value', 'secret'], output: ['id', 'token'] },
  inverse: { kind: 'none', reason: 'probe.no_inverse' },
  handler: async (ctx: CommandContext<unknown>, input) => {
    await sql`insert into audit_test.item(workspace_id,id,value,email,token) values (${ctx.workspaceId},${input.id},${input.value},'private@example.test',${input.secret ?? 'credential'})`.execute(
      ctx.db,
    );
    return { id: input.id, token: 'must-not-store' };
  },
});
function batch(
  calls: CommandBatch['commands'] = [
    {
      name: create.name,
      input: { id: crypto.randomUUID(), value: 1, secret: 'must-not-store' },
    },
  ],
  overrides: Partial<CommandBatch> = {},
): CommandBatch {
  return {
    workspaceId: workspaceA,
    actor,
    source: { kind: 'admin' },
    idempotencyKey: `audit-${String(key++)}`,
    commands: calls,
    ...overrides,
  };
}
const roleUrl = (url: string, role: string) => {
  const result = new URL(url);
  result.username = role;
  result.password = `${role}_test`;
  return result.toString();
};
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const appUrl = roleUrl(adminUrl, 'kitbase_app');
  const sysUrl = roleUrl(adminUrl, 'kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: adminUrl }),
    }),
  });
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema audit_test authorization kitbase_owner`.execute(tx);
    await sql`create table audit_test.item(workspace_id uuid not null, id uuid not null, value integer not null, email text, token text, payload jsonb, primary key(workspace_id,id))`.execute(
      tx,
    );
    await sql`select platform.register_business_table('audit_test.item'::regclass,'workspace_id',array['value'])`.execute(
      tx,
    );
  });
  // C01-S03 now owns the real workspace table. Seed the migrated shape;
  // bypass only command journaling for fixtures, keep deferred owner constraints.
  await admin.transaction().execute(async (tx) => {
    await sql`insert into auth."user" (id,name,email,"emailVerified") values (${accountId},'Fixture','audit@example.test',true)`.execute(
      tx,
    );
    for (const table of ['identity.workspace', 'identity.member']) {
      await sql`alter table ${sql.table(table)} disable trigger require_command`.execute(
        tx,
      );
      await sql`alter table ${sql.table(table)} disable trigger capture_change`.execute(
        tx,
      );
    }
    for (const [id, name] of [
      [workspaceA, 'A'],
      [workspaceB, 'B'],
    ] as const) {
      await sql`insert into identity.workspace(id,name,created_by) values (${id},${name},${accountId})`.execute(
        tx,
      );
      await sql`insert into identity.member(workspace_id,id,account_id,email,role) values (${id},${crypto.randomUUID()},${accountId},'audit@example.test','owner')`.execute(
        tx,
      );
    }
    await sql`set constraints all immediate`.execute(tx);
    for (const table of ['identity.workspace', 'identity.member']) {
      await sql`alter table ${sql.table(table)} enable trigger require_command`.execute(
        tx,
      );
      await sql`alter table ${sql.table(table)} enable trigger capture_change`.execute(
        tx,
      );
    }
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    appPoolSize: 1,
    logger: { info: () => undefined },
  });
  commands.push(create);
  bus = new CommandBus({ tenancy, commands: () => commands });
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container?.stop();
});
async function rows(table: string, workspaceId = workspaceA) {
  return tenancy.withWorkspace(
    workspaceId,
    actor,
    async (tx) =>
      (
        await sql<
          Record<string, unknown>
        >`select * from ${sql.table(table)}`.execute(tx)
      ).rows,
  );
}
async function runRows(table: string, runId: string) {
  return tenancy.withWorkspace(
    workspaceA,
    actor,
    async (tx) =>
      (
        await sql<
          Record<string, unknown>
        >`select * from ${sql.table(table)} where ${sql.id(table === 'platform.command_run' ? 'id' : 'command_run_id')}=${runId}`.execute(
          tx,
        )
      ).rows,
  );
}

describe('C03-S02 command journal and business table protection', () => {
  it('AC1/2: commits run, ordered nested items and changed columns for insert/update/delete atomically', async () => {
    const nested = defineCommand({
      ...create,
      name: 'probe.nested',
      visibility: 'internal',
    });
    const parent = defineCommand({
      ...create,
      name: 'probe.parent',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await ctx.execute({ name: nested.name, input });
        await sql`update audit_test.item set value=value+1 where id=${input.id}`.execute(
          ctx.db,
        );
        return { id: input.id, token: 'must-not-store' };
      },
    });
    const remove = defineCommand({
      ...create,
      name: 'probe.remove',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await sql`delete from audit_test.item where id=${input.id}`.execute(
          ctx.db,
        );
        return { id: input.id, token: 'must-not-store' };
      },
    });
    commands.push(nested, parent, remove);
    const id = crypto.randomUUID();
    const request = batch([
      { name: parent.name, input: { id, value: 3 } },
      { name: remove.name, input: { id, value: 0 } },
    ]);
    const result = await bus.applyDirect(request);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    expect(await runRows('platform.command_run', result.runId)).toMatchObject([
      {
        actor: { kind: 'user', accountId, role: 'owner' },
        source: { kind: 'admin' },
        status: 'applied',
      },
    ]);
    const items = (
      await runRows('platform.command_run_item', result.runId)
    ).sort((a, b) => Number(a.ordinal) - Number(b.ordinal));
    expect(
      items.map((i) => [i.name, i.ordinal, i.depth, i.parent_item_id]),
    ).toEqual([
      [parent.name, 0, 0, null],
      [nested.name, 1, 1, items[0]?.id],
      [remove.name, 2, 0, null],
    ]);
    const changes = await runRows('platform.audit_change', result.runId);
    expect(changes).toHaveLength(3);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          table_name: 'audit_test.item',
          row_id: id,
          op: 'insert',
          before: null,
          after: { value: 3 },
          command_run_item_id: items[1]?.id,
        }),
        expect.objectContaining({
          op: 'update',
          before: { value: 3 },
          after: { value: 4 },
          command_run_item_id: items[0]?.id,
        }),
        expect.objectContaining({
          op: 'delete',
          before: { value: 4 },
          after: null,
          command_run_item_id: items[2]?.id,
        }),
      ]),
    );
    expect(await bus.applyDirect(request)).toMatchObject({
      status: 'applied',
      runId: result.runId,
      replayed: true,
    });
    expect(await runRows('platform.audit_change', result.runId)).toHaveLength(
      3,
    );
  });
  it('AC2: rolls back business rows, run, items and audit together on business rejection', async () => {
    const fail = defineCommand({
      ...create,
      name: 'probe.fail',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await create.handler(ctx, input);
        return ctx.reject('probe.invalid_state');
      },
    });
    commands.push(fail);
    const before = await Promise.all(
      [
        'audit_test.item',
        'platform.command_run',
        'platform.command_run_item',
        'platform.audit_change',
      ].map((table) => rows(table)),
    );
    expect(
      await bus.applyDirect(
        batch([
          { name: create.name, input: { id: crypto.randomUUID(), value: 1 } },
          { name: fail.name, input: { id: crypto.randomUUID(), value: 2 } },
        ]),
      ),
    ).toEqual({ status: 'rejected', code: 'probe.invalid_state' });
    const after = await Promise.all(
      [
        'audit_test.item',
        'platform.command_run',
        'platform.command_run_item',
        'platform.audit_change',
      ].map((table) => rows(table)),
    );
    expect(after).toEqual(before);
  });
  it('AC3: denies insert/update/delete outside commands, including a fabricated or stale run id', async () => {
    const id = crypto.randomUUID();
    const result = await bus.applyDirect(
      batch([{ name: create.name, input: { id, value: 1 } }]),
    );
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    const items = await runRows('platform.command_run_item', result.runId);
    for (const statement of [
      sql`insert into audit_test.item(workspace_id,id,value) values (${workspaceA},${crypto.randomUUID()},1)`,
      sql`update audit_test.item set value=99 where id=${id}`,
      sql`delete from audit_test.item where id=${id}`,
    ]) {
      await expect(
        tenancy.withWorkspace(workspaceA, actor, (tx) => statement.execute(tx)),
      ).rejects.toThrow('active command');
    }
    for (const runId of [crypto.randomUUID(), result.runId])
      await expect(
        tenancy.withWorkspace(workspaceA, actor, async (tx) => {
          await sql`select set_config('app.command_run_id',${runId},true),set_config('app.command_run_item_id',${String(items[0]?.id)},true)`.execute(
            tx,
          );
          await sql`update audit_test.item set value=99 where id=${id}`.execute(
            tx,
          );
        }),
      ).rejects.toThrow('active command');
    expect(
      (await rows('audit_test.item')).find((row) => row.id === id)?.value,
    ).toBe(1);
  });
  it('AC4/5: registers RLS and both triggers; id scopes identity.workspace and workspace_id scopes module rows', async () => {
    expect(await inspectBusinessTables(admin)).toEqual([]);
    expect(
      (await rows('identity.workspace')).map(({ id, name }) => ({ id, name })),
    ).toEqual([{ id: workspaceA, name: 'A' }]);
    expect(
      (await rows('identity.workspace', workspaceB)).map(({ id, name }) => ({
        id,
        name,
      })),
    ).toEqual([{ id: workspaceB, name: 'B' }]);
    const update = defineCommand({
      ...create,
      name: 'probe.update_workspace',
      handler: async (ctx: CommandContext<unknown>, input) => {
        const changed =
          await sql`update identity.workspace set name='updated' where id=${input.id}`.execute(
            ctx.db,
          );
        return { id: input.id, token: String(changed.numAffectedRows) };
      },
    });
    commands.push(update);
    expect(
      await bus.applyDirect(
        batch([{ name: update.name, input: { id: workspaceB, value: 0 } }]),
      ),
    ).toMatchObject({
      status: 'applied',
      outputs: [{ id: workspaceB, token: '0' }],
    });
    const result = await bus.applyDirect(
      batch([{ name: update.name, input: { id: workspaceA, value: 0 } }]),
    );
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    expect(await runRows('platform.audit_change', result.runId)).toMatchObject([
      {
        workspace_id: workspaceA,
        row_id: workspaceA,
        table_name: 'identity.workspace',
      },
    ]);
    const crossInsert = defineCommand({
      ...create,
      name: 'probe.cross_insert',
      handler: async (ctx: CommandContext<unknown>) => {
        await sql`insert into identity.workspace(id,name,created_by) values (${workspaceB},'wrong',${accountId})`.execute(
          ctx.db,
        );
        return { id: workspaceB, token: '' };
      },
    });
    commands.push(crossInsert);
    expect(
      (
        await bus.applyDirect(
          batch([
            { name: crossInsert.name, input: { id: workspaceA, value: 0 } },
          ]),
        )
      ).status,
    ).toBe('failed');
  });
  it('AC6: persists rejected attempts independently with no business changes, no handler or raw inputs', async () => {
    const before = await rows('audit_test.item');
    const result = await bus.applyDirect(
      batch(undefined, { actor: { ...actor, permissions: new Set() } }),
    );
    expect(result).toEqual({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await rows('audit_test.item')).toEqual(before);
    const runs = (await rows('platform.command_run')).filter(
      (row) => row.status === 'rejected',
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      error_code: 'workspace.forbidden',
      actor: { accountId },
    });
    expect(await runRows('platform.audit_change', String(runs[0]?.id))).toEqual(
      [],
    );
    expect(
      await runRows('platform.command_run_item', String(runs[0]?.id)),
    ).toMatchObject([{ status: 'rejected', input: {}, output: {} }]);
  });
  it('AC6: rolls back the business transaction before independently saving a permission rejection', async () => {
    const deny = defineCommand({
      ...create,
      name: 'probe.deny_after_write',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await create.handler(ctx, input);
        return ctx.reject('workspace.forbidden');
      },
    });
    commands.push(deny);
    const beforeRows = await rows('audit_test.item');
    const beforeAudit = await rows('platform.audit_change');
    const beforeRuns = await rows('platform.command_run');
    expect(
      await bus.applyDirect(
        batch([
          { name: deny.name, input: { id: crypto.randomUUID(), value: 1 } },
        ]),
      ),
    ).toEqual({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await rows('audit_test.item')).toEqual(beforeRows);
    expect(await rows('platform.audit_change')).toEqual(beforeAudit);
    const runs = await rows('platform.command_run');
    expect(runs).toHaveLength(beforeRuns.length + 1);
    expect(
      runs.filter((row) => !beforeRuns.some((before) => before.id === row.id)),
    ).toMatchObject([
      { status: 'rejected', error_code: 'workspace.forbidden' },
    ]);
  });
  it('AC1/2: bounds nesting and skips no-op update audit', async () => {
    const recurse = defineCommand({
      ...create,
      name: 'probe.recurse',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await ctx.execute({ name: 'probe.recurse', input });
        return { id: input.id, token: '' };
      },
    });
    const noop = defineCommand({
      ...create,
      name: 'probe.noop',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await create.handler(ctx, input);
        await sql`update audit_test.item set value=value where id=${input.id}`.execute(
          ctx.db,
        );
        return { id: input.id, token: '' };
      },
    });
    commands.push(recurse, noop);
    expect(
      await bus.applyDirect(
        batch([
          { name: recurse.name, input: { id: crypto.randomUUID(), value: 1 } },
        ]),
      ),
    ).toEqual({ status: 'rejected', code: 'command.nesting_limit' });
    const result = await bus.applyDirect(
      batch([
        { name: noop.name, input: { id: crypto.randomUUID(), value: 1 } },
      ]),
    );
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    expect(await runRows('platform.audit_change', result.runId)).toHaveLength(
      1,
    );
  });
  it('cannot commit a rejection caught inside its own command handler', async () => {
    const selfReject = defineCommand({
      ...create,
      name: 'probe.catch_own_rejection',
      handler: async (ctx: CommandContext<unknown>, input) => {
        await create.handler(ctx, input);
        try {
          ctx.reject('probe.invalid_state');
        } catch {
          /* A reject always aborts the atomic batch. */
        }
        return { id: input.id, token: '' };
      },
    });
    commands.push(selfReject);
    const before = await rows('audit_test.item');
    const beforeAudit = await rows('platform.audit_change');
    expect(
      await bus.applyDirect(
        batch([
          {
            name: selfReject.name,
            input: { id: crypto.randomUUID(), value: 1 },
          },
        ]),
      ),
    ).toEqual({ status: 'rejected', code: 'probe.invalid_state' });
    expect(await rows('audit_test.item')).toEqual(before);
    expect(await rows('platform.audit_change')).toEqual(beforeAudit);
  });
  it('retries the whole batch with a fresh failure state after a caught nested deadlock', async () => {
    let attempts = 0;
    const child = defineCommand({
      ...create,
      name: 'probe.retry_child',
      visibility: 'internal',
      handler: async (ctx: CommandContext<unknown>, input) => {
        const output = await create.handler(ctx, input);
        if (++attempts === 1)
          throw Object.assign(new Error('retry whole batch'), {
            code: '40P01',
          });
        return output;
      },
    });
    const parent = defineCommand({
      ...create,
      name: 'probe.retry_parent',
      handler: async (ctx: CommandContext<unknown>, input) => {
        try {
          await ctx.execute({ name: child.name, input });
        } catch {
          /* Cannot override the bus retry decision. */
        }
        return { id: input.id, token: '' };
      },
    });
    commands.push(child, parent);
    const id = crypto.randomUUID();
    const result = await bus.applyDirect(
      batch([{ name: parent.name, input: { id, value: 1 } }]),
    );
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    expect(attempts).toBe(2);
    expect(
      (await rows('audit_test.item')).filter((row) => row.id === id),
    ).toHaveLength(1);
    expect(
      await runRows('platform.command_run_item', result.runId),
    ).toHaveLength(2);
    expect(await runRows('platform.audit_change', result.runId)).toHaveLength(
      1,
    );
  });
  it('AC7: catalog fails with explicit table/condition for unregistered tables, missing RLS or either trigger', async () => {
    await admin.transaction().execute(async (tx) => {
      await sql`set local role kitbase_owner`.execute(tx);
      await sql`create table audit_test.unregistered(id uuid not null,workspace_id uuid not null)`.execute(
        tx,
      );
    });
    expect(await inspectBusinessTables(admin)).toContainEqual({
      table: 'audit_test.unregistered',
      condition: 'business table not registered',
    });
    await sql`drop table audit_test.unregistered`.execute(admin);
    for (const [alter, restore, condition] of [
      [
        'disable row level security',
        'enable row level security',
        'RLS disabled',
      ],
      [
        'no force row level security',
        'force row level security',
        'RLS not forced',
      ],
      [
        'disable trigger require_command',
        'enable trigger require_command',
        'missing or disabled require_command trigger',
      ],
      [
        'disable trigger capture_change',
        'enable trigger capture_change',
        'missing or disabled capture_change trigger',
      ],
    ] as const) {
      await sql.raw(`alter table audit_test.item ${alter}`).execute(admin);
      expect(await inspectBusinessTables(admin)).toContainEqual({
        table: 'audit_test.item',
        condition,
      });
      await sql.raw(`alter table audit_test.item ${restore}`).execute(admin);
    }
    expect(await inspectBusinessTables(admin)).toEqual([]);
  });
  it('AC8: allowlists necessary fields, rejects sensitive registration, isolates all journal tables and clears pool context', async () => {
    const result = await bus.applyDirect(batch());
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    const logs = await Promise.all(
      [
        'platform.command_run',
        'platform.command_run_item',
        'platform.audit_change',
      ].map((table) => runRows(table, result.runId)),
    );
    const stored = JSON.stringify(logs);
    for (const secret of [
      'must-not-store',
      'private@example.test',
      'credential',
    ])
      expect(stored).not.toContain(secret);
    expect(logs[1]).toMatchObject([
      {
        input: { value: 1 },
        output: { id: (result.outputs[0] as { id: string }).id },
      },
    ]);
    for (const column of ['token', 'email', 'payload'])
      await expect(
        admin.transaction().execute(async (tx) => {
          await sql`set local role kitbase_owner`.execute(tx);
          await sql`select platform.register_business_table('audit_test.item'::regclass,'workspace_id',array[${column}])`.execute(
            tx,
          );
        }),
      ).rejects.toThrow('Unsafe or unknown');
    for (const table of [
      'platform.command_run',
      'platform.command_run_item',
      'platform.audit_change',
    ]) {
      expect(await rows(table, workspaceB)).toEqual([]);
      await tenancy.withWorkspace(workspaceB, actor, async (tx) => {
        expect(
          (
            await sql`update ${sql.table(table)} set workspace_id=${workspaceB} where workspace_id=${workspaceA}`.execute(
              tx,
            )
          ).numAffectedRows,
        ).toBe(0n);
        expect(
          (
            await sql`delete from ${sql.table(table)} where workspace_id=${workspaceA}`.execute(
              tx,
            )
          ).numAffectedRows,
        ).toBe(0n);
      });
      await expect(
        tenancy.withWorkspace(workspaceB, actor, async (tx) =>
          sql`insert into ${sql.table(table)} overriding system value select * from jsonb_populate_record(null::${sql.table(table)},${JSON.stringify(logs[['platform.command_run', 'platform.command_run_item', 'platform.audit_change'].indexOf(table)]?.[0])}::jsonb)`.execute(
            tx,
          ),
        ),
      ).rejects.toThrow(/row-level security/);
      await withUnscopedAppTransaction(tenancy, async (tx) => {
        expect(
          (await sql`select * from ${sql.table(table)}`.execute(tx)).rows,
        ).toEqual([]);
      });
    }
    const other = await bus.applyDirect(
      batch(undefined, { workspaceId: workspaceB }),
    );
    if (other.status !== 'applied') throw new Error(JSON.stringify(other));
    for (const table of [
      'platform.command_run',
      'platform.command_run_item',
      'platform.audit_change',
    ]) {
      const visible = await rows(table, workspaceA);
      expect(visible.every((row) => row.workspace_id === workspaceA)).toBe(
        true,
      );
      expect(
        visible.some(
          (row) => row.id === other.runId || row.command_run_id === other.runId,
        ),
      ).toBe(false);
      await expect(
        tenancy.withSystem('maintenance', (tx) =>
          sql`select * from ${sql.table(table)}`.execute(tx),
        ),
      ).rejects.toThrow(/permission denied/);
    }
    await tenancy.withWorkspace(workspaceA, actor, async (tx) => {
      const settings = await sql<{
        run: string | null;
        item: string | null;
      }>`select nullif(current_setting('app.command_run_id',true),'') as run,nullif(current_setting('app.command_run_item_id',true),'') as item`.execute(
        tx,
      );
      expect(settings.rows[0]).toEqual({ run: null, item: null });
    });
  });
});
