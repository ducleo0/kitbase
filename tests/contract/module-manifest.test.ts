import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  defineCommand,
  defineModule,
  defineQuery,
  defineCollectionQuery,
} from '../../packages/sdk/src/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { validateModuleManifest } from '../../packages/sdk/src/module.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { corePermissions } from '../../packages/platform/identity/permissions.js';
import { workspaceCommands } from '../../packages/platform/identity/workspaces.js';

function fixture() {
  const handler = vi.fn(() => Promise.resolve({}));
  const command = (name: string, external = false) =>
    defineCommand({
      name,
      input: z.object({}),
      output: z.object({}),
      permission: 'sample.manage',
      sources: ['admin', 'agent'],
      visibility: 'public',
      agent: 'propose',
      risk: external ? 'external' : 'write',
      emits: ['sample.changed'],
      ...(external
        ? { external: [{ connector: 'test', action: 'send', costly: false }] }
        : {}),
      inverse: { kind: 'none', reason: 'fixture' },
      handler,
    });
  const query = defineCollectionQuery({
    name: 'sample.list',
    permission: 'sample.manage',
    entity: 'sample.record',
    fields: ['value'],
    filters: [],
  });
  return {
    handler,
    manifest: defineModule({
      id: 'sample',
      version: '1.0.0',
      labelKey: 'sample.label',
      dependsOn: {},
      permissions: [{ key: 'sample.manage', labelKey: 'sample.manage' }],
      tables: {
        record: {
          labelKey: 'sample.record',
          columns: { workspace_id: { kind: 'id' }, value: { kind: 'money' } },
        },
      },
      commands: [command('sample.write'), command('sample.send', true)],
      queries: [query],
      events: [
        {
          type: 'sample.changed',
          version: 1,
          aggregateType: 'record',
          payload: z.object({ id: z.uuid() }),
        },
      ],
      migrations: './migrations',
      subscriptions: [
        {
          id: 'sample.on_change',
          on: ['sample.changed'],
          ordered: false,
          kind: 'internal',
          retry: 'internal',
          handler,
        },
      ],
      admin: {
        views: [
          {
            entity: 'sample.record',
            kind: 'list',
            permission: 'sample.manage',
            query: 'sample.list',
            // Money remains queryable; this registry fixture does not render it.
            columns: [],
          },
        ],
      },
      storefront: {
        sections: [
          {
            id: 'sample.section',
            component: './storefront#Section',
            settings: z.object({}),
            queries: ['sample.list'],
          },
        ],
      },
      agent: {
        descriptionFile: './agent.md',
        tools: [
          { use: 'sample.list' },
          { use: 'sample.write' },
          { use: 'sample.send' },
        ],
      },
    }),
  };
}

describe('module public manifests', () => {
  it('validates table references across the complete declaration set', () => {
    const { manifest } = fixture();
    const extension = {
      ...manifest,
      dependsOn: { other: '^1.0.0' },
      tables: {
        record: {
          ...manifest.tables.record,
          columns: { value: { kind: 'ref', ref: 'other.record' } },
        },
      },
      extends: [
        {
          entity: 'other.record',
          table: 'record',
          namespace: 'sample',
          key: 'value',
          permission: 'sample.manage',
          fields: ['value'],
        },
      ],
    };
    const other = {
      id: 'other',
      version: '1.0.0',
      labelKey: 'other.label',
      dependsOn: {},
      permissions: [],
      tables: {
        ...manifest.tables,
        record: { ...manifest.tables.record, titleField: 'value' },
      },
      commands: [],
      queries: [],
      events: [],
      migrations: './migrations',
    };
    expect(() => createModuleRegistry([extension, other])).not.toThrow();
    expect(() =>
      createModuleRegistry([{ ...extension, dependsOn: {} }, other]),
    ).toThrow(/direct dependency/);
    expect(() => createModuleRegistry([extension])).toThrow(
      /sample.*ref.*other.record/s,
    );
    expect(() =>
      createModuleRegistry([{ ...extension, tables: manifest.tables }]),
    ).toThrow(/sample.*extends.entity.*other.record/s);
    expect(() =>
      createModuleRegistry([
        {
          ...extension,
          tables: manifest.tables,
          extends: [{ ...extension.extends[0], entity: 'sample.missing' }],
        },
      ]),
    ).toThrow(/sample.*extends.entity.*sample.missing/s);
  });
  it('accepts state machine metadata and checks view references without running it', () => {
    const { manifest, handler } = fixture();
    expect(() =>
      createModuleRegistry([{ ...manifest, stateMachines: {} }]),
    ).not.toThrow();
    // A detail view does not move: its machine stays inert metadata. Since
    // ADR-024 §2 a list moving with it makes it active (C05-S19).
    const withMachine = {
      ...manifest,
      stateMachines: { status: { description: 'declaration only' } },
      admin: {
        views: [
          {
            ...manifest.admin.views[0],
            kind: 'detail' as const,
            moveWith: 'stateMachine:status',
          },
        ],
      },
    };
    expect(() => createModuleRegistry([withMachine])).not.toThrow();
    expect(() =>
      createModuleRegistry([
        {
          ...withMachine,
          admin: {
            views: [
              { ...manifest.admin.views[0], moveWith: 'stateMachine:status' },
            ],
          },
        },
      ]),
    ).toThrow(/sample.*stateMachines\.status.*invalid state machine/s);
    expect(() =>
      createModuleRegistry([{ ...withMachine, stateMachines: {} }]),
    ).toThrow(/sample.*moveWith.*status/s);
    expect(() =>
      createModuleRegistry([{ ...manifest, stateMachines: { status: null } }]),
    ).toThrow(/sample.*stateMachines/s);
    expect(handler).not.toHaveBeenCalled();
  });
  it('registers metadata without running consumers and derives tool risk', () => {
    const { manifest, handler } = fixture();
    const registry = createModuleRegistry([manifest]);
    expect(registry.get('sample')).toEqual(manifest);
    expect(registry.get('sample')?.commands[0]).toBe(manifest.commands[0]);
    expect(Object.isFrozen(registry.get('sample')?.permissions)).toBe(true);
    expect(registry.tools('sample').map((t) => t.risk)).toEqual([
      'read',
      'write',
      'external',
    ]);
    expect(handler).not.toHaveBeenCalled();
    expect(manifest.tables.record.columns.value.kind).toBe('money');
  });
  it.each([
    ['id', { id: 'BAD' }],
    ['version', { version: '1.0' }],
    [
      'commands',
      {
        commands: [
          fixture().manifest.commands[0],
          fixture().manifest.commands[0],
        ],
      },
    ],
    [
      'events',
      {
        events: [
          {
            type: 'other.changed',
            version: 1,
            payload: z.object({}),
            aggregateType: 'record',
          },
        ],
      },
    ],
    [
      'events',
      { events: [{ type: 'sample.changed', aggregateType: 'record' }] },
    ],
    [
      'queries',
      {
        queries: [
          {
            name: 'other.list',
            permission: 'sample.manage',
            input: z.object({}),
            output: z.object({}),
          },
        ],
      },
    ],
    ['permissions', { permissions: [{ key: 'other.manage', labelKey: 'x' }] }],
    ['permissions', { permissions: [] }],
    [
      'permissions',
      {
        permissions: [
          { key: 'sample.manage', labelKey: 'x', grant: 'all_members' },
        ],
      },
    ],
    ['agent', { agent: { tools: [{ use: 'sample.missing' }] } }],
    ['agent', { agent: { tools: [{ use: 'sample.send', risk: 'read' }] } }],
    [
      'admin',
      {
        admin: {
          views: [
            {
              entity: 'sample.missing',
              kind: 'list',
              permission: 'sample.manage',
            },
          ],
        },
      },
    ],
    [
      'subscriptions',
      {
        subscriptions: [
          {
            id: 'sample.on_change',
            on: ['sample.missing'],
            kind: 'internal',
            retry: 'internal',
            ordered: false,
            handler: async () => {},
          },
        ],
      },
    ],
  ])('rejects invalid %s with module and field diagnostics', (field, patch) => {
    expect(() =>
      createModuleRegistry([{ ...fixture().manifest, ...patch }]),
    ).toThrow(/sample|BAD/);
    expect(() =>
      createModuleRegistry([{ ...fixture().manifest, ...patch }]),
    ).toThrow(new RegExp(field));
  });
  it('validates dependency version ranges without resolving dependencies', () => {
    const { manifest } = fixture();
    for (const version of [
      '^1.2.3',
      '>=1.0.0 <2.0.0',
      '1.2.x',
      '1.0.0 - 2.0.0',
      '*',
      '~1.2 || ^2.0.0',
    ])
      expect(
        validateModuleManifest({
          ...manifest,
          dependsOn: { catalog: version },
        }).dependsOn,
      ).toEqual({ catalog: version });
    for (const version of ['latest', 'banana', '1.2.3.4', '||', '^'])
      expect(() =>
        createModuleRegistry([
          { ...manifest, dependsOn: { catalog: version } },
        ]),
      ).toThrow(/sample.*dependsOn/s);
    expect(() =>
      createModuleRegistry([
        {
          ...manifest,
          agent: { tools: [{ use: 'sample.list' }, { use: 'sample.list' }] },
        },
      ]),
    ).toThrow(/sample.*agent.tools.*duplicate/);
  });
  it('rejects forged commands, inverse omissions, missing emitted events and forbidden tools', () => {
    const { manifest } = fixture();
    for (const patch of [
      { inverse: undefined },
      { inverse: { kind: 'none', reason: '' } },
      { emits: ['sample.missing'] },
    ])
      expect(() =>
        createModuleRegistry([
          { ...manifest, commands: [{ ...manifest.commands[0], ...patch }] },
        ]),
      ).toThrow(/sample.*commands/);
    const forbidden = defineCommand({
      ...manifest.commands[0],
      agent: 'forbidden',
    });
    expect(() =>
      createModuleRegistry([
        { ...manifest, commands: [forbidden, manifest.commands[1]] },
      ]),
    ).toThrow(/sample.*agent/);
    const badEvent = defineCommand({
      ...manifest.commands[0],
      emits: ['sample.missing'],
    });
    expect(() =>
      createModuleRegistry([
        { ...manifest, commands: [badEvent, manifest.commands[1]] },
      ]),
    ).toThrow(/sample.*commands/);
  });
  it('accepts the exact core contracts and compatibility permission facade', () => {
    const registry = createModuleRegistry(platformModules);
    expect(registry.get('identity')?.commands).toEqual(workspaceCommands);
    expect(platformModules.flatMap((m) => m.permissions)).toEqual(
      expect.arrayContaining([...corePermissions]),
    );
    expect(
      registry
        .get('commands')
        ?.permissions.find((p) => p.key === 'commands.view_history')?.grant,
    ).toBe('kit');
    expect(
      registry.get('identity')?.commands.every((c) => c.agent === 'forbidden'),
    ).toBe(true);
    expect(registry.tools('identity')).toEqual([]);
    expect(() => createModuleRegistry([{ ...platformModules[0] }])).toThrow(
      /trusted/,
    );
    expect(() =>
      createModuleRegistry([{ ...fixture().manifest, core: true }]),
    ).toThrow(/trusted/);
  });
  it('uses the shared permission rules for ordinary account and identity operations', () => {
    const { manifest } = fixture();
    const otherQuery = defineQuery({
      name: 'other.list',
      permission: 'public',
      input: z.object({}),
      output: z.object({}),
      handler: () => Promise.resolve({}),
    });
    expect(() =>
      createModuleRegistry([{ ...manifest, queries: [otherQuery] }]),
    ).toThrow(/sample.*queries.*other.list/);
    const accountCommand = workspaceCommands.find(
      (c) => c.name === 'identity.create_workspace',
    );
    expect(() =>
      createModuleRegistry([
        {
          ...manifest,
          id: 'identity',
          permissions: [],
          commands: [accountCommand],
          queries: [],
          events: [],
          agent: undefined,
          admin: undefined,
          subscriptions: undefined,
          storefront: undefined,
        },
      ]),
    ).toThrow(/identity.*permissions/);
    expect(() =>
      defineCommand({
        ...manifest.commands[0],
        name: 'identity.test',
        agent: 'propose',
      }),
    ).toThrow(/Identity commands forbid agents/);
    expect(() =>
      defineQuery({
        name: 'sample.account',
        permission: 'account',
        input: z.object({}),
        output: z.object({}),
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/Invalid query permission/);
  });
});
