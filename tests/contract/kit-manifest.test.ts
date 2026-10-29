import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  defineKit,
  validateKitManifest,
  type KitManifest,
  type KitModuleContract,
} from '../../packages/sdk/src/index.js';

function fixture() {
  const contract: KitModuleContract = {
    id: 'sample',
    permissions: [
      { key: 'sample.edit', labelKey: 'sample.edit' },
      { key: 'sample.admin', labelKey: 'sample.admin', grant: 'owner_only' },
    ],
    commands: [
      {
        name: 'sample.write',
        visibility: 'public',
        input: z.strictObject({ value: z.number() }),
        emits: ['sample.changed'],
      },
      {
        name: 'sample.private',
        visibility: 'internal',
        input: z.object({}),
        emits: [],
      },
      {
        name: 'sample.finish',
        visibility: 'public',
        input: z.object({}),
        emits: [],
      },
    ],
    queries: [{ name: 'sample.list' }],
    events: [{ type: 'sample.changed' }],
    rules: {
      triggers: ['sample.changed'],
      conditionFields: ['sample.record.value'],
      actions: ['sample.write', 'sample.finish'],
    },
    storefront: {
      sections: [
        {
          id: 'sample.card',
          queries: ['sample.list'],
          settings: z.strictObject({ count: z.number() }),
        },
      ],
    },
  };
  const kit = defineKit({
    id: 'sample_kit',
    version: '1.0.0',
    modules: { sample: '^1.0.0' },
    config: { sample: { label: 'Sample', optional: null } },
    roles: { staff: ['sample.edit'] },
    seed: [{ command: 'sample.write', input: { value: 1 } }],
    automations: [
      {
        id: 'finish',
        enabled: false,
        when: 'sample.changed',
        if: [{ field: 'sample.record.value', operator: 'eq', value: 1 }],
        then: [{ command: 'sample.finish', input: {} }],
        parameters: {},
      },
    ],
    storefront: {
      mood: 'quiet',
      fonts: ['sans'],
      accentColors: ['blue'],
      locked: [],
      pages: [
        {
          id: 'home',
          sections: [
            {
              section: 'sample.card',
              settings: { count: 2 },
              queries: ['sample.list'],
            },
          ],
        },
      ],
    },
    onboarding: {
      questions: [{ id: 'label', config: { module: 'sample', path: 'label' } }],
    },
    agent: {
      vocabulary: { example: 'meaning' },
      playbooks: [{ id: 'example', steps: ['Describe'] }],
    },
  });
  return { contract, kit };
}

describe('pure kit manifests', () => {
  it('accepts and preserves a complete inert kit and optional empty presets', () => {
    const { kit, contract } = fixture();
    expect(validateKitManifest(kit, [contract])).toEqual(kit);
    expect(JSON.parse(JSON.stringify(kit))).toEqual(kit);
    expect(
      validateKitManifest({ id: 'empty', version: '1.0.0', modules: {} }, []),
    ).toEqual({ id: 'empty', version: '1.0.0', modules: {} });
    expect(() =>
      validateKitManifest(
        {
          ...kit,
          seed: [],
          automations: [],
          storefront: {},
          onboarding: {},
          agent: {},
          roles: { staff: [] },
          config: {},
        },
        [contract],
      ),
    ).not.toThrow();
  });

  it.each([
    undefined,
    () => 1,
    NaN,
    Infinity,
    -0,
    1n,
    Symbol('value'),
    new Date(),
    new Map(),
    /value/,
    new Array<number>(2),
    Object.assign({}, { toJSON: () => ({}) }),
    Object.defineProperty({}, 'hidden', { value: 1 }),
    Object.defineProperty({}, 'read', { enumerable: true, get: () => 1 }),
    { [Symbol('hidden')]: 1 },
  ])('rejects values JSON cannot preserve at their path (%#)', (value) => {
    const { kit, contract } = fixture();
    expect(() =>
      validateKitManifest({ ...kit, config: { sample: { value } } }, [
        contract,
      ]),
    ).toThrow(/config.sample.value/);
  });

  it('rejects cycles without serializing or invoking getters', () => {
    const { kit, contract } = fixture();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() =>
      validateKitManifest({ ...kit, config: { sample: cyclic } }, [contract]),
    ).toThrow(/config.sample.self/);
    const get = vi.fn();
    expect(() =>
      validateKitManifest(
        Object.defineProperty({}, 'id', { get, enumerable: true }),
        [],
      ),
    ).toThrow(/id/);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    [
      'modules.missing',
      (k: KitManifest) => ({ ...k, modules: { missing: '*' } }),
    ],
    [
      'modules.sample',
      (k: KitManifest) => ({ ...k, modules: { sample: 'invalid' } }),
    ],
    ['config.missing', (k: KitManifest) => ({ ...k, config: { missing: {} } })],
    [
      'seed.0.command',
      (k: KitManifest) => ({
        ...k,
        seed: [{ command: 'sample.private', input: {} }],
      }),
    ],
    [
      'seed.0.command',
      (k: KitManifest) => ({
        ...k,
        seed: [{ command: 'sample.missing', input: {} }],
      }),
    ],
    [
      'seed.0.input',
      (k: KitManifest) => ({
        ...k,
        seed: [{ command: 'sample.write', input: { value: 'bad' } }],
      }),
    ],
    [
      'automations.0.when',
      (k: KitManifest) => ({
        ...k,
        automations: [{ id: 'a', when: 'sample.missing', then: [] }],
      }),
    ],
    [
      'automations.0.if.0.field',
      (k: KitManifest) => ({
        ...k,
        automations: [
          {
            id: 'a',
            when: 'sample.changed',
            if: [{ field: 'sample.record.missing', operator: 'eq', value: 1 }],
            then: [],
          },
        ],
      }),
    ],
    [
      'storefront.pages.0.sections.0.section',
      (k: KitManifest) => ({
        ...k,
        storefront: {
          pages: [{ id: 'home', sections: [{ section: 'sample.missing' }] }],
        },
      }),
    ],
    [
      'storefront.pages.0.sections.0.queries.0',
      (k: KitManifest) => ({
        ...k,
        storefront: {
          pages: [
            {
              id: 'home',
              sections: [
                { section: 'sample.card', queries: ['sample.missing'] },
              ],
            },
          ],
        },
      }),
    ],
    [
      'storefront.pages.0.sections.0.settings',
      (k: KitManifest) => ({
        ...k,
        storefront: {
          pages: [
            {
              id: 'home',
              sections: [
                { section: 'sample.card', settings: { count: 'bad' } },
              ],
            },
          ],
        },
      }),
    ],
  ])('reports the invalid reference path %s', (path, mutate) => {
    const { kit, contract } = fixture();
    expect(() => validateKitManifest(mutate(kit), [contract])).toThrow(path);
  });

  it.each([
    'sample.admin',
    'sample.missing',
    'account',
    'public',
    'sample.everyone',
  ])('refuses staff grants %s', (key) => {
    const { kit, contract } = fixture();
    expect(() =>
      validateKitManifest({ ...kit, roles: { staff: [key] } }, [contract]),
    ).toThrow(/roles.staff/);
  });

  it('rejects undeclared modules even when their contract is available and refuses role policy overrides', () => {
    const { kit, contract } = fixture();
    expect(() =>
      validateKitManifest({ ...kit, modules: {} }, [contract]),
    ).toThrow(/config.sample/);
    expect(() =>
      validateKitManifest({ ...kit, roles: { staff: [], manager: [] } }, [
        contract,
      ]),
    ).toThrow(/roles/);
    expect(() =>
      validateKitManifest({ ...kit, permissions: [] }, [contract]),
    ).toThrow();
    const allMembers = {
      ...contract,
      permissions: [
        {
          key: 'sample.everyone',
          labelKey: 'label',
          grant: 'all_members' as const,
        },
      ],
    };
    expect(() =>
      validateKitManifest({ ...kit, roles: { staff: ['sample.everyone'] } }, [
        allMembers,
      ]),
    ).toThrow(/roles.staff/);
  });

  it('finds direct and indirect cycles including disabled templates, without executing rules', () => {
    const { kit, contract } = fixture();
    expect(() =>
      validateKitManifest(
        {
          ...kit,
          automations: [
            {
              id: 'loop',
              enabled: false,
              when: 'sample.changed',
              then: [{ command: 'sample.write', input: { value: 1 } }],
            },
          ],
        },
        [contract],
      ),
    ).toThrow(/automations.*sample.changed.*sample.write.*sample.changed/);
    const other = {
      ...contract,
      commands: [
        ...contract.commands,
        {
          name: 'sample.second',
          visibility: 'public' as const,
          input: z.object({}),
          emits: ['sample.second_event'],
        },
      ],
      events: [...contract.events, { type: 'sample.second_event' }],
      rules: {
        conditionFields: contract.rules?.conditionFields ?? [],
        triggers: ['sample.changed', 'sample.second_event'],
        actions: ['sample.write', 'sample.second'],
      },
    };
    expect(() =>
      validateKitManifest(
        {
          ...kit,
          automations: [
            {
              id: 'first',
              when: 'sample.changed',
              then: [{ command: 'sample.second', input: {} }],
            },
            {
              id: 'second',
              when: 'sample.second_event',
              then: [{ command: 'sample.write', input: { value: 1 } }],
            },
          ],
        },
        [other],
      ),
    ).toThrow(/cycle/);
  });

  const invalid: KitManifest = {
    id: 'bad',
    version: '1.0.0',
    modules: {},
    // @ts-expect-error executable values cannot be declared in kit configuration
    config: { sample: { run: () => 1 } },
  };
  expect(invalid.id).toBe('bad');
});
