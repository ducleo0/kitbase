// C16-S03: the generated list contract of a table accepting workspace custom
// fields, what agent tools see of it, and how releases classify it
// (ADR-021 §3, §5; ADR-025 §7.1; ADR-009 §9).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import {
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/module.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import {
  contractChange,
  customInputFragments,
} from '../../packages/platform/registry/contract-check.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';

const fixture = (options: {
  custom?: boolean;
  version?: string;
  sorts?: string[];
  fields?: string[];
}) => {
  const list = defineCollectionQuery({
    name: 'probe.list_records',
    entity: 'probe.record',
    permission: 'probe.view',
    fields: options.fields ?? ['title', 'stage'],
    filters: ['stage'],
    sorts: options.sorts ?? ['title'],
  });
  return defineModule({
    id: 'probe',
    version: options.version ?? '1.0.0',
    labelKey: 'fixture',
    dependsOn: {},
    permissions: [{ key: 'probe.view', labelKey: 'fixture' }],
    commands: [],
    queries: [list],
    events: [],
    migrations: './migrations',
    tables: {
      record: {
        labelKey: 'fixture',
        ...(options.custom ? { custom: true as const } : {}),
        columns: {
          title: { kind: 'text' },
          stage: { kind: 'enum', enumValues: ['todo', 'done'] },
        },
      },
    },
  });
};
const listOf = (module: ReturnType<typeof fixture>) => module.queries[0];

describe('generated input and output', () => {
  it('only a custom table accepts custom.<key> in filter, sort and include', () => {
    const custom = listOf(fixture({ custom: true }));
    const plain = listOf(fixture({}));
    const input = {
      filter: { stage: { eq: 'todo' }, 'custom.ngay_sinh': { isNull: true } },
      sort: { field: 'custom.ngay_sinh', dir: 'asc' },
      include: { custom: true },
    };
    expect(custom.input.safeParse(input).success).toBe(true);
    for (const variant of [
      { filter: { 'custom.ngay_sinh': { isNull: true } } },
      { sort: { field: 'custom.ngay_sinh', dir: 'asc' } },
      { include: { custom: true } },
    ])
      expect(plain.input.safeParse(variant).success).toBe(false);
    for (const variant of [
      { filter: { title: { eq: 'x' } } },
      { filter: { 'custom.Ngay': { eq: 'x' } } },
      { filter: { 'custom.ngay_sinh': { gt: 1 } } },
      { filter: { 'custom.ngay_sinh': { in: [] } } },
      { sort: { field: 'custom.', dir: 'asc' } },
    ])
      expect(
        custom.input.safeParse(variant).success,
        JSON.stringify(variant),
      ).toBe(false);
  });

  it('marks custom conditions and values as personal data in JSON Schema', () => {
    const custom = listOf(fixture({ custom: true }));
    const input = z.toJSONSchema(custom.input, {
      io: 'input',
    }) as unknown as {
      properties: {
        filter: { additionalProperties: { pii?: boolean } };
        include: { properties: Record<string, unknown> };
      };
    };
    expect(input.properties.filter.additionalProperties.pii).toBe(true);
    expect(input.properties.include.properties).toHaveProperty('custom');
    const output = z.toJSONSchema(custom.output) as unknown as {
      properties: {
        items: { items: { properties: { custom: { pii?: boolean } } } };
      };
    };
    expect(output.properties.items.items.properties.custom.pii).toBe(true);
    expect(
      custom.output.safeParse({
        items: [
          {
            id: crypto.randomUUID(),
            custom: { a: 'x', b: 1.5, c: true, d: ['vip'] },
          },
        ],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('a named filter in the manifest cannot use a custom field', () => {
    expect(() =>
      validateModuleManifest({
        ...fixture({ custom: true }),
        queries: [
          defineCollectionQuery({
            name: 'probe.list_named',
            entity: 'probe.record',
            permission: 'probe.view',
            fields: ['title'],
            filters: [],
            namedFilters: {
              vip: {
                labelKey: 'fixture',
                filter: { 'custom.hang': { eq: 'vip' } },
              },
            },
          }),
        ],
      }),
    ).toThrow(/named filter/);
  });

  it('agent read tools of contacts and tasks see the custom contract (ADR-021 §9)', () => {
    for (const [manifest, name] of [
      [contactsManifest, 'contacts.search_contacts'],
      [tasksManifest, 'tasks.list_tasks'],
      [tasksManifest, 'tasks.list_contact_tasks'],
    ] as const) {
      const query = manifest.queries.find((q) => q.name === name);
      const schema = JSON.stringify(
        z.toJSONSchema(query?.input ?? z.never(), { io: 'input' }),
      );
      expect(schema, name).toContain('^custom\\\\.[a-z][a-z0-9_]{0,39}$');
      expect(
        query?.input.safeParse({
          filter: { 'custom.ngay_sinh': { isNull: false } },
          include: { custom: true },
        }).success,
        name,
      ).toBe(true);
    }
  });
});

describe('release classification (contract-check)', () => {
  it('gaining the custom contract is minor, losing it is major', () => {
    const before = snapshotModule(fixture({}));
    const after = snapshotModule(fixture({ custom: true, version: '1.1.0' }));
    expect(after.contractHash).not.toBe(before.contractHash);
    expect(contractChange(before, after)).toBe('minor');
    expect(contractChange(after, before)).toBe('major');
  });

  it('later additive changes stay minor and removals stay major with custom', () => {
    const base = snapshotModule(fixture({ custom: true }));
    expect(
      contractChange(
        base,
        snapshotModule(fixture({ custom: true, sorts: ['title', 'stage'] })),
      ),
    ).toBe('minor');
    expect(
      contractChange(
        base,
        snapshotModule(fixture({ custom: true, sorts: [] })),
      ),
    ).toBe('major');
    expect(
      contractChange(base, snapshotModule(fixture({ custom: true }))),
    ).toBe('none');
  });

  it('a table without custom keeps its exact schema', () => {
    const input = JSON.stringify(
      z.toJSONSchema(listOf(fixture({})).input, { io: 'input' }),
    );
    expect(input).not.toContain('custom');
  });
});

describe('generated custom fragments', () => {
  const pinnedFilter =
    '{"additionalProperties":false,"pii":true,"properties":{"eq":{"type":["string","number","boolean"]},"in":{"items":{"type":["string","number"]},"maxItems":20,"minItems":1,"type":"array"},"isNull":{"type":"boolean"}},"type":"object"}';
  const pinnedSort =
    '{"pattern":"^custom\\\\.[a-z][a-z0-9_]{0,39}$","type":"string"}';

  it('pins the exact filter and sort fragments (ADR-021 §5)', () => {
    // Đổi mảnh này là đổi hợp đồng mọi bảng có custom: cập nhật contract-check để vẫn nhận dạng mảnh cũ (ADR-021 §5) trước khi sửa snapshot.
    expect(customInputFragments.filter).toBe(pinnedFilter);
    expect(customInputFragments.sort).toBe(pinnedSort);
  });

  it('a manifest carrying the pinned fragments stays compatible', () => {
    const current = snapshotModule(fixture({ custom: true }));
    const pinned = structuredClone(current);
    const queries = pinned.manifest.queries as unknown as Array<{
      input: {
        properties: {
          filter: { additionalProperties: unknown };
          sort: { properties: { field: { anyOf: unknown[] } } };
        };
      };
    }>;
    const [query] = queries;
    if (!query) throw new Error('missing query');
    query.input.properties.filter.additionalProperties = JSON.parse(
      pinnedFilter,
    ) as unknown;
    query.input.properties.sort.properties.field.anyOf[1] = JSON.parse(
      pinnedSort,
    ) as unknown;
    expect(contractChange(pinned, current)).not.toBe('major');
    expect(
      contractChange(
        pinned,
        snapshotModule(fixture({ custom: true, sorts: ['title', 'stage'] })),
      ),
    ).toBe('minor');
  });
});
