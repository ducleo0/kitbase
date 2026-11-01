import { createRequire } from 'node:module';
import type * as KyselyTypes from 'kysely';
import type * as ZodTypes from 'zod';
import { defineCommand } from '../../../packages/sdk/src/command.js';
import { defineModule } from '../../../packages/sdk/src/module.js';
import {
  createTenancy,
  type Tenancy,
} from '../../../packages/platform/tenancy/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import {
  consumeEvent,
  createSubscriberBus,
} from '../../../packages/platform/events/consumer.js';

const require = createRequire(
  new URL('../../../packages/platform/package.json', import.meta.url),
);
const { sql } = require('kysely') as typeof KyselyTypes;
const { z } = require('zod') as typeof ZodTypes;

const mode = process.env.CONSUMER_CRASH_AT;
const pause = async () => {
  process.send?.('boundary');
  await new Promise<void>(() => undefined);
};
const write = defineCommand({
  name: 'consumer.write',
  permission: 'consumer.manage',
  sources: ['system'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.object({}),
  output: z.object({}),
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx) {
    await sql`insert into consumer.item(workspace_id,id,value) values (${ctx.workspaceId},${crypto.randomUUID()},1)`.execute(
      ctx.db,
    );
    return {};
  },
});
const registry = createModuleRegistry([
  ...platformModules,
  defineModule({
    id: 'dependency',
    version: '1.0.0',
    labelKey: 'nav.settings',
    dependsOn: {},
    permissions: [],
    tables: {},
    migrations: 'fixture',
    commands: [],
    queries: [],
    events: [],
  }),
  defineModule({
    id: 'consumer',
    version: '1.0.0',
    labelKey: 'nav.settings',
    dependsOn: {},
    permissions: [{ key: 'consumer.manage', labelKey: 'nav.settings' }],
    tables: {},
    migrations: 'fixture',
    commands: [write],
    queries: [],
    events: [
      {
        type: 'consumer.changed',
        version: 1,
        aggregateType: 'item',
        payload: z.object({}),
      },
    ],
    subscriptions: [
      {
        id: 'consumer.receive',
        on: ['consumer.changed'],
        kind: 'internal',
        ordered: false,
        retry: 'internal',
        async handler(ctx) {
          await ctx.execute([{ name: write.name, input: {} }]);
          if (mode === 'before_commit') await pause();
        },
      },
    ],
  }),
]);
const base = await createTenancy({
  appUrl: z.string().parse(process.env.CONSUMER_APP_URL),
  sysUrl: z.string().parse(process.env.CONSUMER_SYS_URL),
  logger: { info: () => undefined },
});
const tenancy: Tenancy<unknown> = {
  ...base,
  async withWorkspace(workspaceId, actor, fn, options) {
    const result = await base.withWorkspace(workspaceId, actor, fn, options);
    // COMMIT has completed; consumeEvent has not returned to the queue/ACK caller.
    if (mode === 'after_commit') await pause();
    return result;
  },
};
try {
  await consumeEvent({
    tenancy,
    registry,
    bus: createSubscriberBus(tenancy, registry),
    subscriberId: 'consumer.receive',
    data: {
      workspaceId: process.env.CONSUMER_WORKSPACE,
      eventId: process.env.CONSUMER_EVENT,
    },
  });
  process.send?.('complete');
} finally {
  await base.close();
  process.disconnect();
}
