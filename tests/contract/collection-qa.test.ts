import { expect, it } from 'vitest';
import {
  defineCollectionQuery,
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/index.js';

it.each(['list', 'detail', 'kanban'] as const)(
  'rejects a legacy ID lookup as the collection of a %s admin view',
  (kind) => {
    const lookup = defineCollectionQuery({
      name: 'qa_sample.lookup',
      entity: 'qa_sample.record',
      permission: 'qa_sample.view',
      fields: ['title'],
    });
    expect(lookup.input.safeParse({}).success).toBe(false);
    const manifest = defineModule({
      id: 'qa_sample',
      version: '1.0.0',
      labelKey: 'fixture',
      dependsOn: {},
      permissions: [{ key: 'qa_sample.view', labelKey: 'fixture' }],
      commands: [],
      queries: [lookup],
      events: [],
      migrations: './migrations',
      tables: {
        record: {
          labelKey: 'fixture',
          columns: { title: { kind: 'text' } },
        },
      },
      admin: {
        views: [
          {
            entity: 'qa_sample.record',
            kind,
            permission: 'qa_sample.view',
            query: 'qa_sample.lookup',
            columns: ['title'],
          },
        ],
      },
    });
    expect(() => validateModuleManifest(manifest)).toThrow(/admin.views.query/);
  },
);
