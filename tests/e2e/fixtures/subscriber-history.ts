import { createRequire } from 'node:module';
import type * as KyselyTypes from 'kysely';
import type * as ZodTypes from 'zod';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  defineCommand,
  type CommandContext,
} from '../../../packages/sdk/src/command.js';
import { defineModule } from '../../../packages/sdk/src/module.js';
import { createTenancy } from '../../../packages/platform/tenancy/index.js';
import { createPool } from '../../../packages/platform/tenancy/pool.js';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';
import { registerDeployment } from '../../../packages/platform/registry/deployment.js';
import { CommandBus } from '../../../packages/platform/command/index.js';
import {
  consumeEvent,
  createSubscriberBus,
} from '../../../packages/platform/events/consumer.js';

const require = createRequire(
  new URL('../../../packages/platform/package.json', import.meta.url),
);
const { Kysely, PostgresDialect, sql } =
  require('kysely') as typeof KyselyTypes;
const { z } = require('zod') as typeof ZodTypes;
export const historySubscriber =
  'historyfixture.receive_background_command_history';
const command = defineCommand({
  name: 'historyfixture.record',
  permission: 'historyfixture.manage',
  sources: ['system'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.object({}),
  output: z.object({}),
  inverse: { kind: 'none', reason: 'fixture' },
  handler: () => Promise.resolve({}),
});
const fixtureModule = defineModule({
  id: 'historyfixture',
  version: '1.0.0',
  labelKey: 'nav.settings',
  dependsOn: {},
  permissions: [{ key: 'historyfixture.manage', labelKey: 'nav.settings' }],
  tables: {},
  migrations: 'fixture',
  commands: [command],
  queries: [],
  events: [
    {
      type: 'historyfixture.changed',
      version: 1,
      aggregateType: 'record',
      payload: z.object({}),
    },
  ],
  subscriptions: [
    {
      id: historySubscriber,
      on: ['historyfixture.changed'],
      kind: 'internal',
      ordered: false,
      retry: 'internal',
      handler: async (ctx) => {
        await ctx.execute([{ name: command.name, input: {} }]);
      },
    },
  ],
});

/** Produce a real consumer/command journal row, without stubbing the history API. */
export async function seedSubscriberHistory(workspaceId: string) {
  const urls = z
    .object({ adminUrl: z.url(), appUrl: z.url(), sysUrl: z.url() })
    .parse(
      JSON.parse(
        await readFile(
          join(tmpdir(), 'kitbase-e2e-database-3001.json'),
          'utf8',
        ),
      ),
    );
  const admin = new Kysely<unknown>({
    dialect: new PostgresDialect({ pool: createPool(urls.adminUrl) }),
  });
  const tenancy = await createTenancy({
    ...urls,
    logger: { info: () => undefined },
  });
  const registry = createModuleRegistry([...platformModules, fixtureModule]);
  const actor = { kind: 'system' as const, name: 'e2e-fixture' };
  try {
    await registerDeployment(admin, {
      registry,
      build: 'e2e-history',
      actor: 'e2e-fixture',
    });
    const install = defineCommand({
      ...command,
      name: 'historyfixture.install',
      async handler(ctx: CommandContext<unknown>) {
        await sql`insert into platform.module_install(workspace_id,module_id,version,status) values (${ctx.workspaceId},'historyfixture','1.0.0','active') on conflict do nothing`.execute(
          ctx.db,
        );
        return {};
      },
    });
    const installed = await new CommandBus({
      tenancy,
      commands: () => [install],
    }).applyDirect({
      workspaceId,
      actor,
      source: { kind: 'system', job: 'fixture' },
      idempotencyKey: crypto.randomUUID(),
      commands: [{ name: install.name, input: {} }],
    });
    if (installed.status !== 'applied')
      throw new Error('Fixture module install failed');
    const eventId = crypto.randomUUID();
    await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,command_run_id,occurred_at) values (${eventId},${workspaceId},'historyfixture.changed',1,'record',${crypto.randomUUID()},1,'{}','{}',${crypto.randomUUID()},now())`.execute(
      admin,
    );
    await consumeEvent({
      tenancy,
      registry,
      bus: createSubscriberBus(tenancy, registry),
      subscriberId: historySubscriber,
      data: { workspaceId, eventId },
    });
  } finally {
    await tenancy.close();
    await admin.destroy();
  }
}
