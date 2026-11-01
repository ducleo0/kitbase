import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/module.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';

const fixture = (id: string, dependsOn: Record<string, string> = {}) =>
  defineModule({
    id,
    version: '1.0.0',
    labelKey: `${id}.label`,
    dependsOn,
    permissions: [],
    tables: {},
    commands: [],
    queries: [],
    migrations: './migrations',
    events: [
      {
        type: `${id}.changed`,
        version: 1,
        aggregateType: 'record',
        payload: z.object({}),
      },
    ],
  });
const subscriber = (
  on: string[],
  kind: 'internal' | 'external' = 'internal',
) => ({
  id: 'listener.receive',
  on,
  kind,
  ordered: false,
  retry: 'internal' as const,
  handler: () => Promise.resolve(),
});

describe('C04-S02 subscription contracts', () => {
  it('accepts local events, direct dependencies and trusted core events', () => {
    const listener = {
      ...fixture('listener', { source: '^1.0.0' }),
      subscriptions: [
        subscriber([
          'listener.changed',
          'source.changed',
          'identity.workspace_created',
        ]),
      ],
    };
    expect(validateModuleManifest(listener).subscriptions).toHaveLength(1);
    expect(
      createModuleRegistry([
        ...platformModules,
        fixture('source'),
        listener,
      ]).get('listener'),
    ).toBeDefined();
  });
  it('rejects undeclared and transitive dependencies with subscriber and event names', () => {
    const listener = {
      ...fixture('listener', { middle: '*' }),
      subscriptions: [subscriber(['source.changed'])],
    };
    expect(() => validateModuleManifest(listener)).toThrow(
      /listener.receive.*source.changed/,
    );
    expect(() =>
      createModuleRegistry([
        fixture('source'),
        fixture('middle', { source: '*' }),
        listener,
      ]),
    ).toThrow(/listener.receive.*source.changed/);
  });
  it('checks referenced events exist in the complete registry', () => {
    const listener = {
      ...fixture('listener', { source: '*' }),
      subscriptions: [subscriber(['source.missing'])],
    };
    expect(validateModuleManifest(listener)).toBeDefined();
    expect(() => createModuleRegistry([fixture('source'), listener])).toThrow(
      /listener.receive.*source.missing/,
    );
  });
  it('does not grant core event privileges from the namespace alone', () => {
    const listener = {
      ...fixture('listener'),
      subscriptions: [subscriber(['identity.changed'])],
    };
    expect(() => createModuleRegistry([fixture('identity'), listener])).toThrow(
      /listener.receive.*identity.changed/,
    );
  });
  it('rejects external subscribers of ordinary modules even when platform option is supplied', () => {
    const listener = {
      ...fixture('listener'),
      subscriptions: [subscriber(['listener.changed'], 'external')],
    };
    expect(() => validateModuleManifest(listener)).toThrow(
      /listener.receive.*external/,
    );
    expect(() => validateModuleManifest(listener, { platform: true })).toThrow(
      /listener.receive.*external/,
    );
  });
  it('rejects unsupported event versions and names the event', () => {
    const listener = fixture('listener');
    expect(() =>
      createModuleRegistry([
        { ...listener, events: [{ ...listener.events[0], version: 2 }] },
      ]),
    ).toThrow(/listener.changed.*version/);
  });
});
