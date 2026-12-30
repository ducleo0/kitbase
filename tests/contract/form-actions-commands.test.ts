// K01-P4: what an action form and a form opened from a parent record send,
// through the production command layer on real Postgres (ADR-026 §6.3, §12).
// The command decides the state whatever the admin showed; undo from the
// toast restores; another workspace cannot act on the record.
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
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import {
  ticketCommands,
  ticketMigrations,
  ticketModule,
} from './fixtures/ticket-module.js';

const registry = createModuleRegistry([...platformModules, ticketModule]);
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
const REASON = 'Khách Nguyễn Thị Hồng 0987654321 đổi ý';
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const accountId = crypto.randomUUID();
const actor = (permissions: string[]): UserActor => ({
  kind: 'user',
  accountId,
  role: 'owner',
  permissions: new Set([...corePermissions.map((p) => p.key), ...permissions]),
});
const owner = actor([
  'ticket_sample.view',
  'ticket_sample.edit',
  'ticket_sample.void',
]);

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
    moduleMigrations: [{ manifest: ticketModule, directory: ticketMigrations }],
    deployment: { registry, build: 'form-actions-test', actor: 'test' },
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
      ...ticketCommands,
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents],
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${accountId},'Owner','owner.actions@example.test',true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

const apply = (
  workspaceId: string,
  name: string,
  input: unknown,
  by: UserActor = owner,
) =>
  bus.applyDirect({
    workspaceId,
    actor: by,
    source: { kind: 'admin' },
    commands: [{ name, input }],
    idempotencyKey: crypto.randomUUID(),
  });
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: {
        kind: 'account',
        accountId,
        email: 'owner.actions@example.test',
      },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Phiếu thử' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await apply(id, 'platform.install_module', {
      moduleId: 'ticket_sample',
      version: '1.0.0',
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function ticket(workspaceId: string, title = 'PX0001') {
  const result = await apply(workspaceId, 'ticket_sample.create_ticket', {
    title,
  });
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return z.object({ ticketId: z.uuid() }).parse(result.outputs[0]).ticketId;
}
const row = async (workspaceId: string, ticketId: string) =>
  (
    await sql<{
      state: string;
      carrier: string | null;
      tracking: string | null;
      void_reason: string | null;
    }>`select state,carrier,tracking,void_reason from ticket_sample.ticket where workspace_id=${workspaceId} and id=${ticketId}`.execute(
      admin,
    )
  ).rows[0];
async function undo(workspaceId: string, runId: string) {
  const draft = await bus.undo(workspaceId, owner, runId);
  if (draft.status !== 'draft') return draft;
  return bus.applyChangeSet(workspaceId, owner, draft.id);
}

describe('action form through the command layer (AC1, AC2)', () => {
  it('applies every field with the edge inputs the admin fills; undo restores', async () => {
    const w = await workspace();
    const id = await ticket(w);
    // Exactly what the admin sends for the board edge open → sent.
    const sent = await apply(w, 'ticket_sample.send_ticket', {
      ticketId: id,
      to: 'sent',
      from: 'open',
      carrier: 'Tự giao',
      tracking: null,
    });
    expect(sent).toMatchObject({ status: 'applied' });
    expect(await row(w, id)).toEqual({
      state: 'sent',
      carrier: 'Tự giao',
      tracking: null,
      void_reason: null,
    });
    if (sent.status !== 'applied') throw new Error('not applied');
    expect(await undo(w, sent.runId)).toMatchObject({ status: 'applied' });
    expect(await row(w, id)).toMatchObject({ state: 'open', carrier: null });
  });

  it('rejects a direct call whose state no longer matches (AC2)', async () => {
    const w = await workspace();
    const id = await ticket(w);
    await apply(w, 'ticket_sample.send_ticket', {
      ticketId: id,
      to: 'sent',
      from: 'open',
      carrier: 'GHN',
    });
    // A second send from a stale page: the command refuses, nothing changes.
    expect(
      await apply(w, 'ticket_sample.send_ticket', {
        ticketId: id,
        to: 'sent',
        from: 'open',
        carrier: 'GHTK',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'ticket_sample.error.state_changed',
    });
    expect(await row(w, id)).toMatchObject({ state: 'sent', carrier: 'GHN' });
    // availableWhen only hides the button: void on a done ticket is refused.
    await apply(w, 'ticket_sample.move_ticket', {
      ticketId: id,
      to: 'done',
      from: 'sent',
    });
    expect(
      await apply(w, 'ticket_sample.void_ticket', {
        ticketId: id,
        reason: REASON,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'ticket_sample.error.state_changed',
    });
    expect(await row(w, id)).toMatchObject({
      state: 'done',
      void_reason: null,
    });
  });

  it('refuses an actor without the command key (AC6)', async () => {
    const w = await workspace();
    const id = await ticket(w);
    const staff = actor(['ticket_sample.view', 'ticket_sample.edit']);
    expect(
      await apply(
        w,
        'ticket_sample.void_ticket',
        { ticketId: id, reason: REASON },
        staff,
      ),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
    expect(
      workspaceSchema(registry.list(), staff)
        .modules.flatMap((module) => module.views)
        .filter((view) => view.formMode === 'action')
        .map((view) => view.form?.key),
    ).toEqual(['send']);
    expect(await row(w, id)).toMatchObject({ state: 'open' });
  });
});

describe('form opened from the parent record (AC3)', () => {
  it('stores the child under the parent id the admin filled; undo removes it', async () => {
    const w = await workspace();
    const id = await ticket(w);
    const paid = await apply(w, 'ticket_sample.add_payment', {
      ticketId: id,
      amount: 150_000,
      note: null,
    });
    expect(paid).toMatchObject({ status: 'applied' });
    const payments = () =>
      sql<{
        ticket_id: string;
        amount: number;
      }>`select ticket_id, amount from ticket_sample.payment where workspace_id=${w}`.execute(
        admin,
      );
    expect((await payments()).rows).toEqual([
      { ticket_id: id, amount: 150_000 },
    ]);
    if (paid.status !== 'applied') throw new Error('not applied');
    expect(await undo(w, paid.runId)).toMatchObject({ status: 'applied' });
    expect((await payments()).rows).toEqual([]);
  });
});

describe('parent command guards the parent state (K01-P7 AC2)', () => {
  it('rejects a payment on a voided ticket called directly', async () => {
    const w = await workspace();
    const id = await ticket(w);
    await apply(w, 'ticket_sample.void_ticket', {
      ticketId: id,
      reason: 'fixture',
    });
    expect(
      await apply(w, 'ticket_sample.add_payment', {
        ticketId: id,
        amount: 1_000,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'ticket_sample.error.state_changed',
    });
  });
});

describe('workspace isolation (RLS)', () => {
  it('workspace B cannot act on, add to or read the tickets of A', async () => {
    const a = await workspace();
    const b = await workspace();
    const id = await ticket(a);
    expect(
      await apply(b, 'ticket_sample.send_ticket', {
        ticketId: id,
        to: 'sent',
        from: 'open',
        carrier: 'GHN',
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'ticket_sample.error.missing',
    });
    expect(
      await apply(b, 'ticket_sample.add_payment', {
        ticketId: id,
        amount: 1_000,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'ticket_sample.error.missing',
    });
    const read = await access.executeQueries(tenancy, b, owner, [
      { name: 'ticket_sample.tickets', input: { ids: [id] } },
    ]);
    expect(read.results[0]).toMatchObject({ ok: true, data: { items: [] } });
    expect(await row(a, id)).toMatchObject({ state: 'open', carrier: null });
  });

  it('never logs the free-text reason (rule 6)', async () => {
    const w = await workspace();
    const id = await ticket(w);
    await apply(w, 'ticket_sample.void_ticket', {
      ticketId: id,
      reason: REASON,
    });
    expect(await row(w, id)).toMatchObject({ state: 'void' });
    expect(JSON.stringify(logged)).not.toContain('0987654321');
  });
});
