import { expect, it } from 'vitest';
import { defineModule } from '../../packages/sdk/src/module.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { checkContractRelease } from '../../packages/platform/registry/contract-check.js';

it.each(['1.0.1', '1.1.0'])(
  'rejects a new required dependency in same-major release %s for existing installations',
  (version) => {
    const installed = defineModule({
      id: 'probe',
      version: '1.0.0',
      labelKey: 'fixture',
      dependsOn: {},
      permissions: [],
      tables: {},
      commands: [],
      queries: [],
      events: [],
      migrations: './migrations',
    });
    const next = { ...installed, version, dependsOn: { extra: '^1.0.0' } };
    // Existing workspaces have probe installed without extra. The runtime gate
    // checks code.dependsOn, so merely deploying this code blocks those shops.
    expect(
      checkContractRelease(
        snapshotModule(installed),
        snapshotModule(next),
        `## ${version}\n- Require extra module.\n`,
      ),
    ).not.toEqual([]);
  },
);
