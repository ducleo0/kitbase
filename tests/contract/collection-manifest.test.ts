import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineModule,
  defineQuery,
  defineCommand,
  validateModuleManifest,
  type CollectionDefinition,
  type ModuleManifest,
} from '../../packages/sdk/src/index.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';

function fixture(overrides: Partial<CollectionDefinition> = {}) {
  const query = defineCollectionQuery({
    name: 'sample.list',
    entity: 'sample.record',
    permission: 'sample.view',
    fields: ['title', 'stage', 'member_id', 'due_date', 'amount', 'secret'],
    filters: ['stage', 'member_id', 'due_date', 'amount', 'secret'],
    sorts: ['title', 'due_date'],
    defaultSort: { field: 'title', dir: 'asc' },
    countsBy: ['stage'],
    search: true,
    ...overrides,
  });
  const manifest = defineModule({
    id: 'sample',
    version: '1.0.0',
    labelKey: 'fixture',
    dependsOn: {},
    permissions: [{ key: 'sample.view', labelKey: 'fixture' }],
    commands: [],
    queries: [query],
    events: [],
    migrations: './migrations',
    tables: {
      record: {
        labelKey: 'fixture',
        columns: {
          title: { kind: 'text', searchable: true },
          stage: { kind: 'enum', enumValues: ['todo', 'done'] },
          member_id: { kind: 'member' },
          due_date: { kind: 'date' },
          amount: { kind: 'money' },
          secret: { kind: 'phone', pii: true },
        },
      },
    },
  });
  return { query, manifest };
}

describe('collection list declaration', () => {
  it('validates named filter conditions and exposes bounded input and PII matches (C05-S07)', () => {
    const { query } = fixture({
      namedFilters: {
        overdue: {
          labelKey: 'fixture',
          filter: { stage: { in: ['todo'] }, due_date: { lt: 'today' } },
          markRows: true,
        },
        private: {
          labelKey: 'fixture',
          filter: { secret: { eq: 'sensitive' } },
          markRows: true,
        },
      },
    });
    expect(
      query.input.safeParse({
        namedFilter: 'overdue',
        include: { matches: true },
      }).success,
    ).toBe(true);
    expect(query.input.safeParse({ namedFilter: 'missing' }).success).toBe(
      false,
    );
    expect(z.toJSONSchema(query.output)).toMatchObject({
      properties: {
        items: { items: { properties: { matches: { pii: true } } } },
      },
    });
    for (const filter of [
      { missing: { eq: 'x' } },
      { stage: { not: 'done' } },
      { stage: { eq: 'invalid' } },
      {},
    ])
      expect(() =>
        validateModuleManifest(
          fixture({ namedFilters: { bad: { labelKey: 'fixture', filter } } })
            .manifest,
        ),
      ).toThrow();
  });
  it('registers and hashes schemas including pii and list options', () => {
    const { query, manifest } = fixture();
    expect(validateModuleManifest(manifest).queries[0]?.name).toBe(
      'sample.list',
    );
    const output = JSON.stringify(z.toJSONSchema(query.output));
    const input = JSON.stringify(z.toJSONSchema(query.input));
    expect(output).toContain('"pii":true');
    expect(input).toContain('"pii":true');
    expect(snapshotModule(manifest).contractHash).not.toBe(
      snapshotModule(fixture({ search: false }).manifest).contractHash,
    );
    expect(
      query.input.parse({
        filter: {
          stage: { in: ['todo'] },
          member_id: { me: true },
          due_date: { lt: 'today' },
          amount: { gte: 10 },
        },
      }),
    ).toMatchObject({ limit: 25 });
  });

  it.each([
    { sorts: ['member_id'] },
    { filters: ['missing'] },
    { sorts: ['missing'] },
    { countsBy: ['title'] },
    { defaultSort: { field: 'secret', dir: 'asc' as const } },
    { fields: ['title', 'search_text'] },
  ])('rejects invalid declarations %j', (overrides) => {
    expect(() => validateModuleManifest(fixture(overrides).manifest)).toThrow();
  });
  it('rejects foreign ownership and missing permission', () => {
    expect(() => fixture({ entity: 'foreign.record' })).toThrow(/module/);
    expect(() => fixture({ permission: '' })).toThrow();
    const { manifest } = fixture();
    expect(() =>
      validateModuleManifest({ ...manifest, id: 'other' }),
    ).toThrow();
  });
  it.each([
    { filter: { member_id: { gt: 'x' } } },
    { filter: { due_date: { in: ['today'] } } },
    { filter: { stage: { eq: 'unknown' } } },
    { filter: { amount: { eq: 1.5 } } },
    { filter: { secret: { gt: 'x' } } },
    { filter: { due_date: { eq: '2026-02-30' } } },
    {
      filter: {
        member_id: {
          in: Array.from(
            { length: 51 },
            () => '00000000-0000-4000-8000-000000000001',
          ),
        },
      },
    },
    { q: 'x' },
    { select: ['search_text'] },
    { sort: { field: 'secret', dir: 'asc' } },
    { include: { countsBy: 'title' } },
    { workspaceId: 'x' },
    { limit: 101 },
  ])('rejects invalid operators, values and bounded input %j', (input) => {
    expect(fixture().query.input.safeParse(input).success).toBe(false);
  });
  it.each(['list', 'detail', 'kanban'] as const)(
    'validates %s view collection references',
    (kind) => {
      const { manifest } = fixture();
      const view = {
        entity: 'sample.record',
        kind,
        permission: 'sample.view',
        query: 'sample.list',
        columns: ['title'],
        filters: ['stage'],
        groupBy: 'stage',
        defaultSort: { title: 'asc' as const },
      };
      const check = (patch: object) =>
        validateModuleManifest({
          ...manifest,
          admin: { views: [{ ...view, ...patch }] },
        });
      expect(check({}).admin?.views).toHaveLength(1);
      for (const patch of [
        { query: undefined },
        { entity: 'sample.other' },
        { columns: ['amount_not_readable'] },
        { filters: ['title'] },
        { groupBy: 'title' },
        { defaultSort: { secret: 'asc' } },
        { related: ['record'] },
      ])
        expect(() => check(patch)).toThrow(/admin/);
    },
  );
  it('requires a command for forms and checks input fields', () => {
    const { manifest } = fixture();
    const command = defineCommand({
      name: 'sample.create',
      permission: 'sample.view',
      input: z.object({ title: z.string() }),
      output: z.object({}),
      sources: ['admin'],
      visibility: 'public',
      agent: 'propose',
      risk: 'write',
      emits: [],
      inverse: { kind: 'none', reason: 'fixture' },
      handler: () => Promise.resolve({}),
    });
    const valid = {
      ...manifest,
      commands: [command],
      admin: {
        views: [
          {
            entity: 'sample.record',
            kind: 'form' as const,
            permission: 'sample.view',
            command: 'sample.create',
            fields: ['title'],
          },
        ],
      },
    };
    expect(() => validateModuleManifest(valid)).not.toThrow();
    expect(() =>
      validateModuleManifest({
        ...valid,
        admin: { views: [{ ...valid.admin.views[0], fields: ['missing'] }] },
      }),
    ).toThrow(/fields/);
    expect(() =>
      validateModuleManifest({
        ...manifest,
        admin: {
          views: [
            {
              entity: 'sample.record',
              kind: 'form',
              permission: 'sample.view',
            },
          ],
        },
      }),
    ).toThrow(/command/);
  });
  it('rejects unmarked pii recursively on custom query outputs', () => {
    const { manifest } = fixture();
    const custom = (marked: boolean) =>
      defineQuery({
        name: 'sample.report',
        permission: 'sample.view',
        input: z.object({}),
        output: z.object({
          rows: z.array(
            z.object({
              secret: marked ? z.string().meta({ pii: true }) : z.string(),
            }),
          ),
        }),
        handler: () => Promise.resolve({ rows: [] }),
      });
    expect(() =>
      validateModuleManifest({ ...manifest, queries: [custom(false)] }),
    ).toThrow(/secret.*pii/);
    expect(() =>
      validateModuleManifest({ ...manifest, queries: [custom(true)] }),
    ).not.toThrow();
  });
  it('rejects unsupported filter kinds with the exact field', () => {
    const { manifest } = fixture();
    const invalid: ModuleManifest = {
      ...manifest,
      tables: {
        record: {
          ...manifest.tables.record,
          columns: {
            ...manifest.tables.record.columns,
            secret: { kind: 'json' },
          },
        },
      },
    };
    expect(() => validateModuleManifest(invalid)).toThrow(/filters.secret/);
  });
});
