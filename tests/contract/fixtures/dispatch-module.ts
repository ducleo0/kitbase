import { z } from 'zod';
import { defineModule } from '../../../packages/sdk/src/module.js';
export const listener = defineModule({
  id: 'listener',
  version: '1.0.0',
  labelKey: 'listener.label',
  dependsOn: {},
  permissions: [],
  tables: {},
  commands: [],
  queries: [],
  migrations: './migrations',
  events: [
    {
      type: 'listener.changed',
      version: 1,
      aggregateType: 'record',
      payload: z.object({}),
    },
  ],
  subscriptions: [false, true].map((ordered) => ({
    id: ordered ? 'listener.ordered' : 'listener.receive',
    on: ['listener.changed'],
    ordered,
    kind: 'internal' as const,
    retry: 'internal' as const,
    handler: () => Promise.resolve(),
  })),
});
