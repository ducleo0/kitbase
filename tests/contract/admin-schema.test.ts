import { expect, it } from 'vitest';
import {
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { catalogManifest } from '../../packages/modules/catalog/src/manifest.js';
import { inventoryManifest } from '../../packages/modules/inventory/src/manifest.js';

const fixture = (id: string) =>
  defineModule({
    id,
    version: '1.0.0',
    labelKey: 'admin.demo.records',
    dependsOn: {},
    permissions: ['first', 'second', 'screen'].map((key) => ({
      key: `${id}.${key}`,
      labelKey: 'admin.list',
    })),
    tables: Object.fromEntries(
      ['first', 'second'].map((key) => [
        key,
        {
          labelKey: key === 'first' ? 'admin.demo.records' : 'admin.demo.items',
          columns: { title: { kind: 'text' as const } },
        },
      ]),
    ),
    commands: [],
    events: [],
    migrations: './migrations',
    queries: ['first', 'second'].map((key) =>
      defineCollectionQuery({
        name: `${id}.${key}`,
        entity: `${id}.${key}`,
        permission: `${id}.${key}`,
        fields: ['title'],
        filters: [],
      }),
    ),
    admin: {
      views: ['first', 'second'].map((key) => ({
        entity: `${id}.${key}`,
        kind: 'list' as const,
        permission: `${id}.screen`,
        query: `${id}.${key}`,
        columns: ['title'],
      })),
    },
  });
it.each(['sample', 'another'])(
  'projects %s in manifest order, checks view and query permissions and omits technical release metadata',
  (id) => {
    const module = fixture(id);
    const actor = {
      kind: 'user' as const,
      accountId: crypto.randomUUID(),
      role: 'staff' as const,
      permissions: new Set([`${id}.screen`, `${id}.first`, `${id}.second`]),
    };
    const all = workspaceSchema([module], actor);
    expect(all.modules[0]?.views.map((view) => view.entity)).toEqual([
      `${id}.first`,
      `${id}.second`,
    ]);
    actor.permissions.delete(`${id}.second`);
    const one = workspaceSchema([module], actor);
    expect(one.modules[0]?.views.map((view) => view.entity)).toEqual([
      `${id}.first`,
    ]);
    expect(one.schemaHash).not.toBe(all.schemaHash);
    actor.permissions.delete(`${id}.screen`);
    expect(workspaceSchema([module], actor).modules[0]?.views).toEqual([]);
    expect(workspaceSchema([], actor).modules).toEqual([]);
    expect(JSON.stringify(all.modules)).not.toMatch(
      /version|Hash|permission|migrations/,
    );
  },
);

// K01-P1 AC1: int, money and bool joined the allowlist (ADR-026 §7).
it.each(['address', 'json'] as const)(
  'rejects unsupported displayed kind %s at manifest validation',
  (kind) => {
    const module = fixture('sample');
    expect(() =>
      validateModuleManifest({
        ...module,
        tables: {
          ...module.tables,
          first: { labelKey: 'admin.list', columns: { title: { kind } } },
        },
      }),
    ).toThrow(`unsupported admin kind ${kind}`);
  },
);

it('projects declared extends per target entity, typed and labelled, filtered by the extension permission', () => {
  const actorFor = (permissions: string[]) => ({
    kind: 'user' as const,
    accountId: crypto.randomUUID(),
    role: 'staff' as const,
    permissions: new Set(permissions),
  });
  const reader = workspaceSchema(
    [catalogManifest, inventoryManifest],
    actorFor(['catalog.view_products', 'inventory.view']),
  );
  expect(
    reader.modules.find((module) => module.id === 'inventory')?.extends,
  ).toEqual({
    'catalog.variant': [
      {
        namespace: 'inventory',
        table: 'stock_level',
        fields: [
          {
            field: 'on_hand',
            kind: 'int',
            labelKey: 'inventory.field.on_hand',
          },
          {
            field: 'reserved',
            kind: 'int',
            labelKey: 'inventory.field.reserved',
          },
          {
            field: 'available',
            kind: 'int',
            labelKey: 'inventory.field.available',
          },
          {
            field: 'stock_status',
            kind: 'enum',
            labelKey: 'inventory.field.stock_status',
            enumValues: ['ok', 'low', 'out'],
          },
        ],
      },
    ],
  });
  const withoutInventory = workspaceSchema(
    [catalogManifest, inventoryManifest],
    actorFor(['catalog.view_products']),
  );
  expect(
    withoutInventory.modules.find((module) => module.id === 'inventory')
      ?.extends,
  ).toBeUndefined();
});

it.each(['money', 'int', 'bool', 'address', 'json'] as const)(
  'accepts undisplayed %s data without expanding supported list kinds',
  (kind) => {
    const module = fixture('sample');
    expect(() =>
      validateModuleManifest({
        ...module,
        tables: {
          ...module.tables,
          first: {
            ...module.tables.first,
            columns: { title: { kind: 'text' }, value: { kind } },
          },
        },
      }),
    ).not.toThrow();
  },
);

it.each([
  'text',
  'longtext',
  'phone',
  'email',
  'enum',
  'date',
  'datetime',
  'ref',
  'member',
  'int',
  'money',
  'bool',
] as const)('accepts supported displayed list kind %s', (kind) => {
  const module = fixture('sample');
  expect(() =>
    validateModuleManifest({
      ...module,
      tables: {
        ...module.tables,
        first: {
          labelKey: 'admin.list',
          columns: {
            title: {
              kind,
              ...(kind === 'ref' ? { ref: 'sample.second' } : {}),
            },
          },
        },
      },
    }),
  ).not.toThrow();
});

it('does not apply list rendering restrictions to other view declarations', () => {
  const module = fixture('sample');
  expect(() =>
    validateModuleManifest({
      ...module,
      tables: {
        ...module.tables,
        first: {
          labelKey: 'admin.list',
          columns: { title: { kind: 'money' } },
        },
      },
      admin: {
        views: [{ ...module.admin.views[0], kind: 'detail' }],
      },
    }),
  ).not.toThrow();
});

it('projects declared enum keys and the title/search metadata without row data', () => {
  const module = fixture('sample');
  const schema = workspaceSchema(
    [
      {
        ...module,
        tables: {
          ...module.tables,
          first: {
            labelKey: 'admin.list',
            titleField: 'title',
            columns: {
              title: {
                kind: 'enum',
                enumValues: ['active'],
                labelKey: 'sample.first.title',
              },
            },
          },
        },
      },
    ],
    {
      kind: 'user',
      accountId: crypto.randomUUID(),
      role: 'owner',
      permissions: new Set(['sample.screen', 'sample.first']),
    },
  );
  expect(schema.modules[0]?.views[0]).toMatchObject({
    titleField: 'title',
    search: false,
    columns: [
      {
        field: 'title',
        kind: 'enum',
        enumLabels: { active: 'sample.first.title.active' },
      },
    ],
  });
});

it('C05-S13 projects admin.icon only when the manifest declares it', () => {
  const actor = {
    kind: 'user' as const,
    accountId: crypto.randomUUID(),
    role: 'staff' as const,
    permissions: new Set(['sample.screen', 'sample.first', 'sample.second']),
  };
  const plain = fixture('sample');
  const withIcon = {
    ...fixture('contacts'),
    admin: { ...plain.admin, icon: 'contact-round' as const },
  };
  const [first] = workspaceSchema([withIcon], {
    ...actor,
    permissions: new Set([
      'contacts.screen',
      'contacts.first',
      'contacts.second',
    ]),
  }).modules;
  const [second] = workspaceSchema([plain], actor).modules;
  expect(first?.icon).toBe('contact-round');
  expect(second).toBeDefined();
  expect(second && 'icon' in second).toBe(false);
});

it('C05-S16 offers only labelled sorts of the list query, with the query default', async () => {
  const { contactsManifest } =
    await import('../../packages/modules/contacts/src/manifest.js');
  const { tasksManifest } =
    await import('../../packages/modules/tasks/src/manifest.js');
  const schema = workspaceSchema([contactsManifest, tasksManifest], {
    kind: 'user',
    accountId: crypto.randomUUID(),
    role: 'owner',
    permissions: new Set(['contacts.view_contacts', 'tasks.view_tasks']),
  });
  const list = (module: string) =>
    schema.modules
      .find((candidate) => candidate.id === module)
      ?.views.find((view) => view.kind === 'list');
  expect(list('contacts')).toMatchObject({
    sorts: [
      { field: 'name', kind: 'text', labelKey: 'contacts.field.name' },
      { field: 'updated_at', kind: 'datetime', labelKey: 'admin.updated_at' },
    ],
    defaultSort: { field: 'updated_at', dir: 'desc' },
  });
  // queue_rank is the unlabelled default order, so it has no menu entry.
  expect(list('tasks')?.sorts).toEqual([
    { field: 'due_date', kind: 'date', labelKey: 'tasks.field.due_date' },
    { field: 'title', kind: 'text', labelKey: 'tasks.field.title' },
    { field: 'updated_at', kind: 'datetime', labelKey: 'admin.updated_at' },
  ]);
  for (const module of schema.modules)
    for (const view of module.views)
      if (view.kind !== 'list') expect(view).not.toHaveProperty('sorts');
});
