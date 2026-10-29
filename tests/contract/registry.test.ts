import { describe, expect, it } from 'vitest';
import { defineModule } from '../../packages/sdk/src/module.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { mergeConfiguration } from '../../packages/platform/registry/workspace.js';
import { satisfies } from '../../packages/platform/registry/semver.js';
import { z } from 'zod';
import { defineQuery } from '../../packages/sdk/src/query.js';

export const registryFixture = (
  id = 'sample',
  version = '1.0.0',
  dependsOn: Record<string, string> = {},
) =>
  defineModule({
    id,
    version,
    labelKey: `${id}.label`,
    dependsOn,
    permissions: [],
    tables: {},
    commands: [],
    queries: [],
    events: [],
    migrations: './migrations',
    configDefaults: {
      nested: { kept: 1, value: 'default' },
      array: [1],
      nullable: 'default',
    },
  });

describe('C02-S03 registry', () => {
  it('resolves dependencies in stable order and looks up exact versions', () => {
    const registry = createModuleRegistry([
      registryFixture('consumer', '1.0.0', { sample: '^1.0.0' }),
      registryFixture(),
    ]);
    expect(registry.order().map((m) => m.id)).toEqual(['sample', 'consumer']);
    expect(registry.get('sample', '1.0.0')?.version).toBe('1.0.0');
    expect(registry.get('sample', '2.0.0')).toBeUndefined();
    expect(registry.snapshots()).toEqual(
      createModuleRegistry([
        registryFixture(),
        registryFixture('consumer', '1.0.0', { sample: '^1.0.0' }),
      ]).snapshots(),
    );
  });
  it('collects missing, mismatched, duplicate and cyclic dependencies atomically', () => {
    expect(() =>
      createModuleRegistry([
        registryFixture('a', '1.0.0', { b: '^2.0.0', missing: '*' }),
        registryFixture('b', '1.0.0', { a: '*' }),
        registryFixture('a', '1.0.0', {}),
      ]),
    ).toThrow(
      /(?=[\s\S]*missing)(?=[\s\S]*version)(?=[\s\S]*cycle)(?=[\s\S]*duplicate)/,
    );
  });
  it('deduplicates identical declarations and refuses changed content at one version', () => {
    expect(
      createModuleRegistry([registryFixture(), registryFixture()]).list(),
    ).toHaveLength(1);
    expect(() =>
      createModuleRegistry([
        registryFixture(),
        { ...registryFixture(), labelKey: 'changed' },
      ]),
    ).toThrow(/duplicate/);
  });
  it('merges recursively without mutating snapshots or overlay', () => {
    const defaults = registryFixture().configDefaults;
    const overlay = {
      nested: { value: 'overlay' },
      nullable: null,
      array: [3],
    };
    expect(
      mergeConfiguration(
        defaults,
        { nested: { value: 'kit', kit: true } },
        overlay,
      ),
    ).toEqual({
      nested: { kept: 1, value: 'overlay', kit: true },
      array: [3],
      nullable: null,
    });
    expect(defaults.nested.value).toBe('default');
    expect(overlay).toEqual({
      nested: { value: 'overlay' },
      nullable: null,
      array: [3],
    });
  });
  it('hashes public schemas deterministically and rejects unsupported schemas', () => {
    const query = (input: z.ZodType) =>
      defineQuery({
        name: 'sample.read',
        permission: 'sample.read',
        input,
        output: z.object({ value: z.string() }),
        handler: () => Promise.resolve({ value: 'hidden implementation' }),
      });
    const snapshot = (input: z.ZodType) =>
      createModuleRegistry([
        {
          ...registryFixture(),
          permissions: [{ key: 'sample.read', labelKey: 'sample.read' }],
          queries: [query(input)],
        },
      ]).snapshots()[0];
    const first = snapshot(z.object({ value: z.string() }));
    const second = snapshot(z.object({ value: z.number() }));
    expect(first?.contractHash).not.toBe(second?.contractHash);
    expect(JSON.stringify(first)).not.toContain('hidden implementation');
    expect(() => snapshot(z.object({ value: z.date() }))).toThrow();
  });
  it.each([
    ['1.2.3', '^1.0.0', true],
    ['2.0.0', '^1.0.0', false],
    ['0.2.9', '^0.2.3', true],
    ['0.3.0', '^0.2.3', false],
    ['1.3.0', '~1.2', false],
    ['1.2.9', '1.2.x', true],
    ['2.4.0', '1.2 - 2.3', false],
    ['2.3.9', '1.2 - 2.3', true],
    ['1.3.0', '>=1.0.0 <2.0.0 || ^3.0.0', true],
    ['1.0.0', '*', true],
    ['1.0.0', 'x', true],
    ['1.0.0', '=X', true],
    ['1.0.0', '<=*', true],
    ['1.0.0', '>=x', true],
    ['1.0.0', '~*', true],
    ['1.0.0', '^X', true],
    ['1.0.0', '<* || ^1.0.0', true],
    ['1.2.3-beta.1', '*', false],
    ['1.2.3-beta.2', '>=1.2.3-beta.1 <2.0.0', true],
  ])('matches %s against %s', (version, range, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });
});
