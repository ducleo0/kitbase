import { z } from 'zod';
import { defineModule } from '../../sdk/src/module.js';
import {
  historyInputSchema,
  historyPageSchema,
  historyDetailSchema,
} from '../../sdk/src/history.js';
import { commandPermissions } from './permissions.js';

// Describes the existing endpoints; dispatch and authorization remain in CommandBus.
// Undo authorizes every original target command, rather than granting it via view_history.
export const commandManifest = defineModule({
  id: 'commands',
  version: '1.0.0',
  core: true,
  labelKey: 'commands.history.title',
  dependsOn: {},
  permissions: [...commandPermissions],
  tables: {},
  commands: [],
  queries: [],
  events: [],
  migrations: '../tenancy/migrations/sql',
  operationAdapters: [
    {
      name: 'commands.list_history',
      kind: 'query',
      target: 'CommandBus.listHistory',
      input: historyInputSchema,
      output: historyPageSchema,
      permission: 'commands.view_history',
      agent: 'forbidden',
    },
    {
      name: 'commands.get_history_run',
      kind: 'query',
      target: 'CommandBus.getHistoryRun',
      input: z.uuid(),
      output: historyDetailSchema.nullable(),
      permission: 'commands.view_history',
      agent: 'forbidden',
    },
    {
      name: 'commands.undo',
      kind: 'command',
      target: 'CommandBus.undo',
      input: z.uuid(),
      permissionFrom: 'target_commands',
      agent: 'forbidden',
      risk: 'write',
    },
  ],
});
