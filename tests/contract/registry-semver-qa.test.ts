import { expect, it } from 'vitest';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { satisfies } from '../../packages/platform/registry/semver.js';
import { defineModule } from '../../packages/sdk/src/module.js';

it.each(['<*', '>*', '<x', '>X'])(
  'rejects the unsatisfiable dependency range %s atomically',
  (range) => {
    expect.soft(satisfies('1.0.0', range)).toBe(false);
    const module = (id: string, dependsOn: Record<string, string>) =>
      defineModule({
        id,
        version: '1.0.0',
        labelKey: `${id}.label`,
        dependsOn,
        permissions: [],
        tables: {},
        commands: [],
        queries: [],
        events: [],
        migrations: './migrations',
      });
    expect(() =>
      createModuleRegistry([
        module('base', {}),
        module('consumer', { base: range }),
      ]),
    ).toThrow(/Registry rejected/);
  },
);
