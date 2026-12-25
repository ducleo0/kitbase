import { defineModule } from '../../sdk/src/module.js';
import { createModuleCommands, moduleLifecycleEvents } from './install.js';
import { platformPermissions } from './permissions.js';
import { createKitCommands, kitLifecycleEvents } from './kit-install.js';
import {
  createCustomFieldCommands,
  customFieldEvents,
} from '../fields/commands.js';
import { listCustomFieldsQuery } from '../fields/list.js';

// Runtime uses the same factory with its composition-owned registry.
export const platformManifest = defineModule({
  id: 'platform',
  version: '1.5.0',
  core: true,
  labelKey: 'nav.settings',
  dependsOn: {},
  permissions: [...platformPermissions],
  tables: {},
  commands: [
    ...createModuleCommands(() => {
      throw new Error('Runtime registry must be supplied by composition');
    }),
    ...createKitCommands(() => {
      throw new Error('Runtime registry must be supplied by composition');
    }),
    ...createCustomFieldCommands(() => {
      throw new Error('Runtime registry must be supplied by composition');
    }),
  ],
  queries: [listCustomFieldsQuery],
  events: [
    ...moduleLifecycleEvents,
    ...kitLifecycleEvents,
    ...customFieldEvents,
  ],
  migrations: '../tenancy/migrations/sql',
});
