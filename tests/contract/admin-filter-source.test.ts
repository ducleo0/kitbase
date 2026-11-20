import { expect, it } from 'vitest';
import {
  defineCollectionQuery,
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/index.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';

function fixture(
  options: { list?: boolean; title?: boolean; permission?: boolean } = {},
) {
  const lookup = defineCollectionQuery({
    name: 'sample.lookup',
    entity: 'sample.target',
    permission: 'sample.view',
    fields: ['title'],
  });
  const targets = defineCollectionQuery({
    name: 'sample.targets',
    entity: 'sample.target',
    permission: options.permission === false ? 'sample.private' : 'sample.view',
    fields: options.title === false ? ['code'] : ['title'],
    filters: [],
  });
  const records = defineCollectionQuery({
    name: 'sample.records',
    entity: 'sample.record',
    permission: 'sample.view',
    fields: ['title', 'target_id'],
    filters: ['target_id'],
  });
  const manifest = validateModuleManifest(
    defineModule({
      id: 'sample',
      version: '1.0.0',
      labelKey: 'fixture',
      dependsOn: {},
      permissions: [
        { key: 'sample.view', labelKey: 'fixture' },
        { key: 'sample.private', labelKey: 'fixture' },
      ],
      commands: [],
      queries:
        options.list === false ? [lookup, records] : [lookup, targets, records],
      events: [],
      migrations: './migrations',
      tables: {
        target: {
          labelKey: 'fixture',
          titleField: 'title',
          columns: { title: { kind: 'text' }, code: { kind: 'text' } },
        },
        record: {
          labelKey: 'fixture',
          titleField: 'title',
          columns: {
            title: { kind: 'text' },
            target_id: { kind: 'ref', ref: 'sample.target' },
          },
        },
      },
      admin: {
        views: [
          {
            entity: 'sample.record',
            kind: 'list',
            permission: 'sample.view',
            query: 'sample.records',
            columns: ['title'],
            filters: ['target_id'],
          },
        ],
      },
    }),
  );
  const schema = workspaceSchema([manifest], {
    kind: 'user',
    role: 'owner',
    accountId: '00000000-0000-4000-8000-000000000001',
    permissions: new Set(['sample.view']),
  });
  return { manifest, filter: schema.modules[0]?.views[0]?.filters?.[0] };
}

it('C05-S07 reference picker skips legacy lookup and accepts its paged request', () => {
  const { manifest, filter } = fixture();
  const chosen = manifest.queries.find((query) => query.name === filter?.query);
  expect(filter).toMatchObject({
    query: 'sample.targets',
    titleField: 'title',
  });
  expect(
    chosen?.input.safeParse({
      limit: 100,
      select: ['title'],
      include: { refs: true },
    }).success,
  ).toBe(true);
});

it.each([{ list: false }, { title: false }, { permission: false }])(
  'does not advertise an unusable reference picker source: %j',
  (options) => {
    const { filter } = fixture(options);
    expect(filter).toMatchObject({ field: 'target_id', kind: 'ref' });
    expect(filter).not.toHaveProperty('query');
    expect(filter).not.toHaveProperty('titleField');
  },
);
