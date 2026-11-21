import { expect, it } from 'vitest';
import { z } from 'zod';
import { defineCommand } from '../../packages/sdk/src/command.js';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';

it('projects detail fields, readable ref routes and related lists only with both view/query permissions', () => {
  const module = defineModule({
    id: 'sample',
    version: '1.0.0',
    labelKey: 'admin.list',
    dependsOn: {},
    permissions: ['read', 'related', 'detail', 'edit'].map((key) => ({
      key: `sample.${key}`,
      labelKey: 'admin.list',
    })),
    tables: {
      record: {
        labelKey: 'admin.demo.records',
        titleField: 'title',
        columns: {
          title: { kind: 'text' },
          target: { kind: 'ref', ref: 'sample.item' },
        },
      },
      item: {
        labelKey: 'admin.demo.items',
        titleField: 'title',
        columns: {
          title: { kind: 'text' },
          parent: { kind: 'ref', ref: 'sample.record' },
        },
      },
    },
    queries: [
      defineCollectionQuery({
        name: 'sample.records',
        entity: 'sample.record',
        permission: 'sample.read',
        fields: ['title', 'target'],
        filters: [],
      }),
      defineCollectionQuery({
        name: 'sample.items',
        entity: 'sample.item',
        permission: 'sample.related',
        fields: ['title', 'parent'],
        filters: ['parent'],
      }),
    ],
    commands: [
      defineCommand({
        name: 'sample.edit',
        permission: 'sample.edit',
        input: z.object({ recordId: z.uuid(), title: z.string().optional() }),
        output: z.object({ id: z.uuid() }),
        sources: ['admin'],
        visibility: 'public',
        agent: 'propose',
        risk: 'write',
        emits: [],
        inverse: { kind: 'none', reason: 'fixture' },
        handler: () => Promise.resolve({ id: crypto.randomUUID() }),
      }),
    ],
    events: [],
    migrations: './migrations',
    admin: {
      views: [
        {
          entity: 'sample.record',
          kind: 'detail',
          permission: 'sample.read',
          query: 'sample.records',
          columns: ['title', 'target'],
          related: ['item'],
        },
        {
          entity: 'sample.item',
          kind: 'list',
          permission: 'sample.detail',
          query: 'sample.items',
          columns: ['title'],
          defaultSort: { title: 'desc' },
        },
        {
          entity: 'sample.item',
          kind: 'detail',
          permission: 'sample.detail',
          query: 'sample.items',
          columns: ['title', 'parent'],
        },
        {
          entity: 'sample.record',
          kind: 'form',
          permission: 'sample.read',
          command: 'sample.edit',
          query: 'sample.records',
          fields: ['title'],
          form: {
            mode: 'edit',
            bindings: { title: 'title' },
            idInput: 'recordId',
            idOutput: 'id',
          },
        },
      ],
    },
  });
  const actor = {
    kind: 'user' as const,
    accountId: crypto.randomUUID(),
    role: 'staff' as const,
    permissions: new Set(['sample.read', 'sample.related', 'sample.detail']),
  };
  const get = () =>
    workspaceSchemaOutput.parse(workspaceSchema([module], actor)).modules[0]
      ?.views[0];
  expect(get()).toMatchObject({
    titleField: 'title',
    columns: [{ field: 'title' }, { field: 'target', ref: 'sample.item' }],
    related: [
      {
        entity: 'sample.item',
        query: 'sample.items',
        field: 'parent',
        titleField: 'title',
        sort: { field: 'title', dir: 'desc' },
      },
    ],
  });
  actor.permissions.delete('sample.related');
  expect(get()?.related).toEqual([]);
  expect(get()?.columns?.[1]).not.toHaveProperty('ref');
  actor.permissions.add('sample.related');
  actor.permissions.delete('sample.detail');
  expect(get()?.related).toEqual([]);
  expect(get()?.columns?.[1]).not.toHaveProperty('ref');
  expect(
    workspaceSchema([module], actor).modules[0]?.views.some(
      (view) => view.formMode === 'edit',
    ),
  ).toBe(false);
  actor.permissions.add('sample.edit');
  expect(
    workspaceSchema([module], actor).modules[0]?.views.find(
      (view) => view.formMode === 'edit',
    ),
  ).toMatchObject({ command: 'sample.edit', formMode: 'edit' });
});
