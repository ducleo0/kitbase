import { defineModule } from '../../sdk/src/module.js';
import { identityManifest } from '../identity/manifest.js';
import { commandManifest } from '../command/manifest.js';

// Only these composition-owned objects carry platform trust. `core` is not a credential.
export const platformModules = Object.freeze([
  identityManifest,
  commandManifest,
  defineModule({
    id: 'platform',
    version: '1.0.0',
    core: true,
    labelKey: 'nav.settings',
    dependsOn: {},
    permissions: [],
    tables: {},
    commands: [],
    queries: [],
    events: [],
    migrations: '../tenancy/migrations/sql',
  }),
]);
const trusted = new WeakSet<object>(platformModules);
export const isPlatformModule = (value: object): boolean => trusted.has(value);
