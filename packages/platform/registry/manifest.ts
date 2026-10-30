import { defineModule } from '../../sdk/src/module.js';
import { createModuleCommands, moduleLifecycleEvents } from './install.js';
import { platformPermissions } from './permissions.js';
import { createKitCommands, kitLifecycleEvents } from './kit-install.js';

// Runtime uses the same factory with its composition-owned registry.
export const platformManifest = defineModule({
  id: 'platform',
  version: '1.3.0',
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
  ],
  queries: [],
  events: [...moduleLifecycleEvents, ...kitLifecycleEvents],
  migrations: '../tenancy/migrations/sql',
});
