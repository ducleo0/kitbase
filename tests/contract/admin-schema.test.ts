import { expect, it } from 'vitest';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';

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
