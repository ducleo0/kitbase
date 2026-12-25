// K01-P5 (#310): a prefilled value is only a first value. What the admin
// fills from the record it read goes through the production command layer on
// real Postgres; a value past the limit is refused with the input's path, so
// the admin shows the error under that input (ADR-026 §6.3, §6.5).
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
  billCommands,
  billMigrations,
  billModule,
} from './fixtures/bill-module.js';

const registry = createModuleRegistry([...platformModules, billModule]);
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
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
  'bill_sample.view',
  'bill_sample.edit',
  'bill_sample.cancel',
  'bill_sample.collect',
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
    moduleMigrations: [{ manifest: billModule, directory: billMigrations }],
    deployment: { registry, build: 'form-dialog-test', actor: 'test' },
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
      ...billCommands,
    ],
    events: [...workspaceEvents, ...moduleLifecycleEvents],
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${accountId},'Owner','owner.dialog@example.test',true)`.execute(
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
        email: 'owner.dialog@example.test',
      },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Phiếu thu thử' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await apply(id, 'platform.install_module', {
      moduleId: 'bill_sample',
      version: '1.0.0',
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function bill(workspaceId: string, total: number) {
  const result = await apply(workspaceId, 'bill_sample.create_bill', {
    code: 'PT0001',
    total,
  });
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return z.object({ billId: z.uuid() }).parse(result.outputs[0]).billId;
}
/** The bill as the detail page reads it (its query, by id). */
async function read(workspaceId: string, billId: string) {
  const result = await access.executeQueries(tenancy, workspaceId, owner, [
    { name: 'bill_sample.bills', input: { ids: [billId] } },
  ]);
  const first = result.results[0];
  if (!first?.ok) throw new Error('read failed');
  return z
    .object({ items: z.array(z.record(z.string(), z.unknown())) })
    .parse(first.data).items[0];
}
/** The admin's first values: `prefill` input -> column of the row read. */
function prefilled(key: string, row: Record<string, unknown> | undefined) {
  const form = workspaceSchema(registry.list(), owner)
    .modules.flatMap((module) => module.views)
    .find((view) => view.form?.key === key)?.form;
  return Object.fromEntries(
    Object.entries(form?.prefill ?? {}).map(([input, column]) => [
      input,
      row?.[column],
    ]),
  );
}

describe('prefilled values through the command layer (AC9)', () => {
  it('collects what is still due from the parent; more is refused on the input', async () => {
    const w = await workspace();
    const id = await bill(w, 500_000);
    const first = prefilled('collect', await read(w, id));
    expect(first).toEqual({ amount: 500_000 });
    // The user raises the prefilled amount past what is due.
    expect(
      await apply(w, 'bill_sample.collect_bill', {
        billId: id,
        amount: 500_001,
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'bill_sample.error.over',
      details: { paths: ['amount'] },
    });
    // The prefilled value as it is goes through.
    expect(
      await apply(w, 'bill_sample.collect_bill', {
        billId: id,
        ...first,
        amount: 200_000,
      }),
    ).toMatchObject({ status: 'applied' });
    expect(prefilled('collect', await read(w, id))).toEqual({
      amount: 300_000,
    });
  });

  it('refunds what was paid on a danger cancel; more is refused on the input', async () => {
    const w = await workspace();
    const id = await bill(w, 500_000);
    await apply(w, 'bill_sample.collect_bill', { billId: id, amount: 120_000 });
    const first = prefilled('cancel', await read(w, id));
    expect(first).toEqual({ refund: 120_000 });
    const cancel = (refund: number) =>
      apply(w, 'bill_sample.cancel_bill', {
        billId: id,
        to: 'void',
        from: 'open',
        reason: 'Khách đổi ý',
        refund,
      });
    expect(await cancel(120_001)).toMatchObject({
      status: 'rejected',
      code: 'bill_sample.error.over',
      details: { paths: ['refund'] },
    });
    expect(await read(w, id)).toMatchObject({ state: 'open', refunded: null });
    const done = await cancel(120_000);
    expect(done).toMatchObject({ status: 'applied' });
    expect(await read(w, id)).toMatchObject({
      state: 'void',
      refunded: 120_000,
    });
    if (done.status !== 'applied') throw new Error('not applied');
    const draft = await bus.undo(w, owner, done.runId);
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    expect(await bus.applyChangeSet(w, owner, draft.id)).toMatchObject({
      status: 'applied',
    });
    expect(await read(w, id)).toMatchObject({ state: 'open', refunded: null });
  });

  it('leaves the input blank when the row lacks the column', () => {
    expect(prefilled('cancel', {})).toEqual({ refund: undefined });
  });
});

describe('workspace isolation (RLS)', () => {
  it('workspace B cannot collect on or read the bills of A', async () => {
    const a = await workspace();
    const b = await workspace();
    const id = await bill(a, 10_000);
    expect(
      await apply(b, 'bill_sample.collect_bill', { billId: id, amount: 1_000 }),
    ).toMatchObject({ status: 'rejected', code: 'bill_sample.error.missing' });
    expect(await read(b, id)).toBeUndefined();
    expect(await read(a, id)).toMatchObject({ paid: 0, due: 10_000 });
  });
});
