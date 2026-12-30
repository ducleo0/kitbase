// K01-S06-T05: orders.search_orders performance at the 200,000 orders per
// workspace fixture ADR-026 §557 asks for, measured with the real runner SQL
// under kitbase_app with RLS and the workspace set (ADR-009 §8).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  CompiledQuery,
  Kysely,
  PostgresDialect,
  sql,
  type KyselyPlugin,
} from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { salesKit } from '../../packages/kits/sales/manifest.js';
import { ordersManifest } from '../../packages/modules/orders/src/manifest.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import {
  resolvePermissions,
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import { collectionLookup } from '../../packages/platform/query/collection.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../packages/platform/registry/kit-install.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import type {
  ApplyResult,
  CommandBatch,
  UserActor,
} from '../../packages/sdk/src/index.js';

const registry = createProductRegistry();
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;

beforeAll(async () => {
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
    moduleMigrations: productModuleMigrations,
    deployment: {
      registry,
      build: 'orders-search-perf-test',
      actor: 'test',
    },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: { info: () => undefined },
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
      ...createKitCommands(() => registry),
      ...productCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...kitLifecycleEvents,
      ...productEvents,
    ],
  });
  await sql`insert into auth."user"(id,name,email,"emailVerified") values (${ownerId},'Test',${`${ownerId}@example.test`},true)`.execute(
    admin,
  );
}, 180_000);

afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actor(workspaceId: string): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId: ownerId,
    role: 'owner',
    permissions: new Set(),
  };
  return {
    ...probe,
    permissions: resolvePermissions({
      role: 'owner',
      ...(await access.permissionPolicy(tenancy, workspaceId, probe)),
    }),
  };
}

async function workspace() {
  const id = crypto.randomUUID();
  const batch: CommandBatch = {
    workspaceId: id,
    actor: {
      kind: 'account',
      accountId: ownerId,
      email: `${ownerId}@example.test`,
    },
    source: { kind: 'admin' },
    commands: [
      { name: 'identity.create_workspace', input: { name: 'Tiệm perf' } },
    ],
    idempotencyKey: crypto.randomUUID(),
  };
  const created: ApplyResult = await bus.applyDirect(batch);
  if (created.status !== 'applied')
    throw new Error(`create workspace failed: ${JSON.stringify(created)}`);
  const installed = await bus.applyDirect({
    workspaceId: id,
    actor: await actor(id),
    source: { kind: 'admin' },
    commands: [
      {
        name: 'platform.install_kit',
        input: { kitId: salesKit.id, version: salesKit.version },
      },
    ],
    idempotencyKey: crypto.randomUUID(),
  });
  if (installed.status !== 'applied')
    throw new Error(`install kit failed: ${JSON.stringify(installed)}`);
  return id;
}

describe('orders.search_orders performance (K01-S06, ADR-026 §557, ADR-009 §8)', () => {
  it('measures code search q and exact code filter with 200,000 orders in one workspace', async () => {
    const bench = await workspace();
    const target = 'DH012345';
    // Fixture only: owner-side SQL insert with triggers off, like the other
    // performance fixtures (ADR-009 §8 / ADR-021 / ADR-025).
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`insert into orders.sales_order(
          workspace_id, id, code, status, payment, buyer, note,
          subtotal, total, placed_at, revision, created_at, updated_at)
        select ${bench}::uuid, gen_random_uuid(), 'DH' || lpad(i::text, 6, '0'),
          case when i % 10 = 0 then 'confirmed' else 'new' end,
          case when i % 7 = 0 then 'paid' else 'unpaid' end,
          'walk_in', null,
          (i % 20) * 50000, ((i % 20) * 50000)::bigint,
          now() - (i::text || ' minutes')::interval, 1, now(), now()
        from generate_series(1, 200000) i`.execute(tx);
    });
    await sql`analyze orders.sales_order`.execute(admin);
    const owner = await actor(bench);

    const search = ordersManifest.queries.find(
      (candidate) => candidate.name === 'orders.search_orders',
    );
    if (!search?.collection) throw new Error('search_orders');
    const collection = search.collection;
    // Capture the exact page SQL the runner builds under kitbase_app with the
    // workspace set and RLS on, as the other perf tests do.
    const capture = (input: Record<string, unknown>) =>
      tenancy.withWorkspace(
        bench,
        owner,
        async (tx) => {
          const executor = tx.getExecutor();
          const captured: CompiledQuery[] = [];
          const recorder: KyselyPlugin = {
            transformQuery: (args) => {
              captured.push(executor.compileQuery(args.node, args.queryId));
              return args.node;
            },
            transformResult: (args) => Promise.resolve(args.result),
          };
          const output = await collectionLookup(
            tx.withPlugin(recorder),
            bench,
            owner,
            [ordersManifest],
          )(
            collection,
            search.input.parse(input) as Parameters<
              ReturnType<typeof collectionLookup>
            >[1],
          );
          const page = captured.find((query) =>
            query.sql.includes('with anchor as'),
          );
          if (!page) throw new Error('page query not captured');
          return { page, output };
        },
        { readOnly: true, isolationLevel: 'repeatable read' },
      );

    const qCaptured = await capture({ q: target, limit: 25 });
    const eqCaptured = await capture({
      filter: { code: { eq: target } },
      limit: 25,
    });
    expect(qCaptured.output.items.map((item) => item.code)).toEqual([target]);
    expect(eqCaptured.output.items.map((item) => item.code)).toEqual([target]);

    const samples = 30;
    const measure = async (query: CompiledQuery) => {
      const times: number[] = [];
      await tenancy.withWorkspace(
        bench,
        owner,
        async (tx) => {
          await sql`set local statement_timeout = '3s'`.execute(tx);
          const run = () =>
            tx.executeQuery<{ items: { code: string }[] }>(
              CompiledQuery.raw(query.sql, [...query.parameters]),
            );
          for (let warm = 0; warm < 2; warm += 1) await run();
          for (let sample = 0; sample < samples; sample += 1) {
            const started = performance.now();
            const result = await run();
            times.push(performance.now() - started);
            const row = result.rows[0];
            if (!row || !row.items.some((item) => item.code === target))
              throw new Error('missing benchmark order');
          }
        },
        { readOnly: true, isolationLevel: 'repeatable read' },
      );
      times.sort((a, b) => a - b);
      return times[Math.ceil(times.length * 0.95) - 1] ?? Infinity;
    };

    const qP95 = await measure(qCaptured.page);
    const eqP95 = await measure(eqCaptured.page);
    // ADR-009 §8: p95 under 300 ms for a list query with filter + sort on the
    // 50,000-row fixture. Reported here for the 200,000-order fixture; the
    // q path scans the workspace under RLS (ADR-026 §557), so its number is
    // reported, never hidden behind a loosened threshold.
    const adr009TargetMs = 300;
    console.info(
      `orders.search_orders benchmark: rows/workspace=200000 samples=${String(samples)} q=${target} p95=${qP95.toFixed(1)}ms (ADR-009 §8 target <${String(adr009TargetMs)}ms: ${qP95 < adr009TargetMs ? 'met' : 'over'}), filter=code-eq p95=${eqP95.toFixed(1)}ms (target <150ms)`,
    );
    console.info(`orders.search_orders q SQL:\n${qCaptured.page.sql}`);
    expect(eqP95).toBeLessThan(150);
  }, 300_000);
});
