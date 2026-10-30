import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  defineCommand,
  type CommandContext,
} from '../../packages/platform/command/index.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { journalFields } from '../../packages/platform/command/journal.js';

const actor = {
  kind: 'user' as const,
  accountId: 'e1839728-ae4b-4ed4-b885-858c0a5f8557',
  role: 'owner' as const,
  permissions: new Set(['qa.manage']),
};
let container: StartedPostgreSqlContainer | undefined;
let admin: Kysely<unknown> | undefined;
let tenancy: Tenancy<unknown> | undefined;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const appUrl = roleUrl('kitbase_app');
  const sysUrl = roleUrl('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create schema qa_nested authorization kitbase_owner`.execute(tx);
    await sql`create table qa_nested.item(workspace_id uuid not null, id uuid not null, value integer not null, primary key(workspace_id,id))`.execute(
      tx,
    );
    await sql`select platform.register_business_table('qa_nested.item'::regclass, 'workspace_id', array['value'])`.execute(
      tx,
    );
  });
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
});

afterAll(async () => {
  await tenancy?.close();
  await admin?.destroy();
  await container?.stop();
});

it.each(['qa.child_rejected', 'workspace.forbidden', 'handler_error'])(
  'rolls back the whole batch when a parent catches nested %s',
  async (failure) => {
    if (!tenancy) throw new Error('Missing tenancy fixture');
    const workspaceId = crypto.randomUUID();
    const child = defineCommand({
      name: 'qa.child',
      input: z.object({ id: z.uuid() }),
      output: z.object({}),
      permission: 'qa.manage',
      sources: ['admin'],
      visibility: 'internal',
      risk: 'write',
      agent: 'propose',
      inverse: { kind: 'none', reason: 'qa.no_inverse' },
      emits: [],
      handler: async (ctx: CommandContext<unknown>, input) => {
        await sql`insert into qa_nested.item(workspace_id,id,value) values (${ctx.workspaceId},${input.id},1)`.execute(
          ctx.db,
        );
        if (failure === 'handler_error') throw new Error('qa.handler_failed');
        return ctx.reject(failure);
      },
    });
    const parent = defineCommand({
      ...child,
      name: 'qa.parent',
      visibility: 'public',
      handler: async (ctx: CommandContext<unknown>, input) => {
        try {
          await ctx.execute({ name: child.name, input });
        } catch {
          // A rejected nested command must poison this atomic batch even if
          // its parent attempts recovery. There is no partial-apply contract.
        }
        return {};
      },
    });
    const bus = new CommandBus({
      tenancy,
      commands: () => [parent, child],
    });
    const result = await bus.applyDirect({
      workspaceId,
      actor,
      source: { kind: 'admin' },
      commands: [{ name: parent.name, input: { id: crypto.randomUUID() } }],
      idempotencyKey: crypto.randomUUID(),
    });
    const persisted = await tenancy.withWorkspace(
      workspaceId,
      actor,
      async (tx) => ({
        business: (await sql`select * from qa_nested.item`.execute(tx)).rows,
        runs: (await sql`select * from platform.command_run`.execute(tx)).rows,
        items: (await sql`select * from platform.command_run_item`.execute(tx))
          .rows,
        audit: (await sql`select * from platform.audit_change`.execute(tx))
          .rows,
      }),
    );
    if (failure === 'handler_error') {
      expect
        .soft(result)
        .toMatchObject({ status: 'failed', code: 'command.failed' });
    } else {
      expect.soft(result).toEqual({ status: 'rejected', code: failure });
    }
    expect.soft(persisted.business).toEqual([]);
    expect.soft(persisted.audit).toEqual([]);
    if (failure === 'workspace.forbidden') {
      expect
        .soft(persisted.runs)
        .toMatchObject([
          { status: 'rejected', error_code: 'workspace.forbidden' },
        ]);
      expect
        .soft(persisted.items)
        .toMatchObject([{ status: 'rejected', input: {}, output: {} }]);
    } else {
      expect.soft(persisted.runs).toEqual([]);
      expect.soft(persisted.items).toEqual([]);
    }
  },
);

it('excludes API keys and private keys even when opted into command history', () => {
  expect(
    journalFields(
      {
        id: 'public-row-id',
        apiKey: 'qa-api-credential',
        api_key: 'qa-api-credential',
        private_key: 'qa-private-credential',
      },
      ['id', 'apiKey', 'api_key', 'private_key'],
    ),
  ).toEqual({ id: 'public-row-id' });
});

it('rejects credential columns when registering business audit fields', async () => {
  if (!admin) throw new Error('Missing admin fixture');
  await admin.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`alter table qa_nested.item add column api_key text`.execute(tx);
  });
  await expect(
    admin.transaction().execute(async (tx) => {
      await sql`set local role kitbase_owner`.execute(tx);
      await sql`select platform.register_business_table('qa_nested.item'::regclass, 'workspace_id', array['api_key'])`.execute(
        tx,
      );
    }),
  ).rejects.toThrow('Unsafe or unknown audit column');
});
