import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql, type KyselyPlugin } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import type { UserActor } from '../../packages/sdk/src/command.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import { collectionLookup } from '../../packages/platform/query/collection.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';

const workspace = crypto.randomUUID();
const foreignWorkspace = crypto.randomUUID();
const actor: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(['records.view', 'targets.view', 'details.view']),
};
const list = defineCollectionQuery({
  name: 'records.list',
  entity: 'records.record',
  permission: 'records.view',
  fields: ['title', 'target_id', 'member_id', 'due_date'],
  filters: ['member_id', 'due_date'],
  sorts: ['due_date'],
});
const targets = defineCollectionQuery({
  name: 'targets.list',
  entity: 'targets.record',
  permission: 'targets.view',
  fields: ['title'],
  filters: [],
});
const base = {
  version: '1.0.0',
  labelKey: 'fixture',
  commands: [],
  events: [],
  migrations: './migrations',
};
const source = defineModule({
  ...base,
  id: 'records',
  dependsOn: { targets: '*' },
  permissions: [{ key: 'records.view', labelKey: 'fixture' }],
  queries: [list],
  tables: {
    record: {
      labelKey: 'fixture',
      titleField: 'title',
      columns: {
        title: { kind: 'text', pii: true },
        target_id: { kind: 'ref', ref: 'targets.record' },
        member_id: { kind: 'member' },
        due_date: { kind: 'date' },
      },
    },
  },
});
const target = defineModule({
  ...base,
  id: 'targets',
  dependsOn: {},
  permissions: [{ key: 'targets.view', labelKey: 'fixture' }],
  queries: [targets],
  tables: {
    record: {
      labelKey: 'fixture',
      titleField: 'title',
      columns: { title: { kind: 'text', pii: true } },
    },
  },
});
const details = defineModule({
  ...base,
  id: 'details',
  dependsOn: { records: '*' },
  permissions: [{ key: 'details.view', labelKey: 'fixture' }],
  queries: [],
  tables: {
    detail: {
      labelKey: 'fixture',
      columns: {
        record_id: { kind: 'ref', ref: 'records.record' },
        private_note: { kind: 'text', pii: true },
        date_value: { kind: 'date' },
        timestamp_value: { kind: 'datetime' },
      },
    },
  },
  extends: [
    {
      entity: 'records.record',
      table: 'detail',
      namespace: 'details',
      key: 'record_id',
      permission: 'details.view',
      fields: ['private_note', 'date_value', 'timestamp_value'],
    },
  ],
});
const registry = createModuleRegistry([source, target, details]);
const logger = { info: vi.fn() };
const access = createWorkspaceModuleAccess(() => registry, logger);
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const ids = Array.from({ length: 25 }, () => crypto.randomUUID());
const targetId = crypto.randomUUID();
const foreignId = crypto.randomUUID();
const memberId = crypto.randomUUID();
const removedId = crypto.randomUUID();
const output = z.object({
  results: z.array(
    z.object({
      ok: z.literal(true),
      data: z.object({ items: z.array(z.record(z.string(), z.unknown())) }),
    }),
  ),
});
const read = (input: unknown, who = actor) =>
  access.executeQueries(tenancy, workspace, who, [{ name: list.name, input }]);
const items = (result: unknown) =>
  output.parse(result).results[0]?.data.items ?? [];

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const url = container.getConnectionUri();
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(url) }),
  });
  await sql`create role kitbase_app login password 'app_test' noinherit;
    create role kitbase_sys login password 'sys_test' noinherit;
    create schema records; create schema targets; create schema details; create schema identity; create schema platform;
    create table records.record(workspace_id uuid not null,id uuid not null,title text,target_id uuid,member_id uuid,due_date date,primary key(workspace_id,id));
    create table targets.record(workspace_id uuid not null,id uuid not null,title text,primary key(workspace_id,id));
    create table details.detail(workspace_id uuid not null,record_id uuid not null,private_note text,date_value date,timestamp_value timestamptz,primary key(workspace_id,record_id));
    create table identity.member(workspace_id uuid not null,id uuid not null,account_id uuid,email text,status text,primary key(workspace_id,id));
    create table platform.module_install(workspace_id uuid,module_id text,version text,status text);
    create table platform.module_version(id text,version text,manifest jsonb);
    insert into platform.module_version values ('records','1.0.0','{"dependsOn":{}}'),('targets','1.0.0','{"dependsOn":{}}'),('details','1.0.0','{"dependsOn":{}}');
    grant usage on schema records,targets,details,identity,platform to kitbase_app;
    grant select on all tables in schema records,targets,details,identity,platform to kitbase_app`.execute(
    admin,
  );
  for (const table of [
    'records.record',
    'targets.record',
    'details.detail',
    'identity.member',
    'platform.module_install',
  ])
    await sql`alter table ${sql.table(table)} enable row level security; alter table ${sql.table(table)} force row level security; create policy tenant on ${sql.table(table)} using(workspace_id=current_setting('app.workspace_id')::uuid)`.execute(
      admin,
    );
  for (const ws of [workspace, foreignWorkspace]) {
    for (const module of ['records', 'targets', 'details'])
      await sql`insert into platform.module_install values (${ws},${module},'1.0.0','active')`.execute(
        admin,
      );
    await sql`insert into targets.record values (${ws},${targetId},${ws === workspace ? 'Local target' : 'Foreign target'})`.execute(
      admin,
    );
    for (const id of ids) {
      await sql`insert into records.record values (${ws},${id},'Main record',${targetId},${memberId},'2026-11-05')`.execute(
        admin,
      );
      await sql`insert into details.detail values (${ws},${id},${ws === workspace ? 'Local private note' : 'Foreign private note'},'2026-11-05','2026-11-05T16:30:00Z')`.execute(
        admin,
      );
    }
  }
  // Deliberately inconsistent links prove the read boundary without relying on write-time FKs.
  await sql`insert into targets.record values (${foreignWorkspace},${foreignId},'Foreign only')`.execute(
    admin,
  );
  await sql`insert into records.record values (${workspace},${foreignId},'Dangling record',${foreignId},${foreignId},null)`.execute(
    admin,
  );
  await sql`insert into details.detail values (${foreignWorkspace},${foreignId},'Foreign only extension',null,null)`.execute(
    admin,
  );
  await sql`insert into identity.member values (${workspace},${memberId},${actor.accountId},'owner@example.test','active'),(${workspace},${removedId},${crypto.randomUUID()},'departed@example.test','removed'),(${foreignWorkspace},${foreignId},${crypto.randomUUID()},'foreign@example.test','active')`.execute(
    admin,
  );
  const roleUrl = (name: string, password: string) => {
    const next = new URL(url);
    next.username = name;
    next.password = password;
    return next.toString();
  };
  tenancy = await createTenancy({
    appUrl: roleUrl('kitbase_app', 'app_test'),
    sysUrl: roleUrl('kitbase_sys', 'sys_test'),
    logger: { info: () => undefined },
  });
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

it('expands a whole page with a fixed SQL count and preserves private extension/date contracts', async () => {
  const definition = registry.get('records')?.queries[0]?.collection;
  if (!definition) throw new Error('Missing collection');
  for (const limit of [1, 25]) {
    let statements = 0;
    const plugin: KyselyPlugin = {
      transformQuery: ({ node }) => {
        statements++;
        return node;
      },
      transformResult: ({ result }) => Promise.resolve(result),
    };
    const result = await tenancy.withWorkspace(
      workspace,
      actor,
      async (db) =>
        collectionLookup(
          db.withPlugin(plugin),
          workspace,
          actor,
          registry.list(),
        )(definition, { ids, limit, include: { refs: true, ext: true } }),
      { readOnly: true },
    );
    expect(result.items).toHaveLength(limit);
    expect(statements).toBe(4); // page + one target + members + one auxiliary table
    expect(result.items[0]).toMatchObject({
      ext: {
        details: {
          private_note: 'Local private note',
          date_value: '2026-11-05',
          timestamp_value: '2026-11-05T16:30:00.000000Z',
        },
      },
      refs: {
        target_id: { id: targetId, title: 'Local target', hidden: false },
        member_id: { id: memberId, title: 'owner', hidden: false },
      },
    });
  }
  const result = await read({ ids, include: { ext: true, refs: true } });
  expect(items(result)).toHaveLength(25);
  expect(z.toJSONSchema(list.output)).toMatchObject({
    properties: {
      items: {
        items: {
          properties: {
            ext: {
              properties: {
                details: { properties: { private_note: { pii: true } } },
              },
            },
            refs: {
              properties: {
                member_id: { properties: { title: { pii: true } } },
              },
            },
          },
        },
      },
    },
  });
  expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(
    /Local private note|Local target|owner@example|private_note|2026-11-05/,
  );
});

it('omits extensions without permission or when disabled, preserving source rows and requested refs', async () => {
  const noDetails = {
    ...actor,
    permissions: new Set(['records.view', 'targets.view']),
  };
  expect(
    items(await read({ ids, include: { ext: true } }, noDetails)).every(
      (item) => !Object.hasOwn(item, 'ext'),
    ),
  ).toBe(true);
  expect(
    items(await read({ ids })).every((item) => !Object.hasOwn(item, 'ext')),
  ).toBe(true);
  await sql`update platform.module_install set status='disabled' where workspace_id=${workspace} and module_id='details'`.execute(
    admin,
  );
  try {
    const result = items(
      await read({ ids, include: { ext: true, refs: true } }),
    );
    expect(result).toHaveLength(25);
    expect(result.every((item) => !Object.hasOwn(item, 'ext'))).toBe(true);
    expect(result[0]).toHaveProperty('refs');
  } finally {
    await sql`update platform.module_install set status='active' where workspace_id=${workspace} and module_id='details'`.execute(
      admin,
    );
  }
});

it('hides target titles without permission and never expands another workspace', async () => {
  const noTargets = {
    ...actor,
    permissions: new Set(['records.view', 'details.view']),
  };
  expect(
    items(
      await read(
        { ids: [ids[0]], include: { refs: true, ext: true } },
        noTargets,
      ),
    )[0],
  ).toMatchObject({
    refs: { target_id: { id: targetId, title: null, hidden: true } },
    ext: { details: { private_note: 'Local private note' } },
  });
  const foreign = await read({
    ids: [foreignId],
    include: { refs: true, ext: true },
  });
  expect(items(foreign)[0]).toMatchObject({
    refs: {
      target_id: { id: foreignId, title: null, hidden: true },
      member_id: { id: foreignId, title: null, hidden: true },
    },
  });
  expect(items(foreign)[0]).not.toHaveProperty('ext');
  expect(JSON.stringify(foreign)).not.toMatch(/Foreign|foreign@example/);
  const definition = registry.get('records')?.queries[0]?.collection;
  if (!definition) throw new Error('Missing collection');
  const disabledTarget = await tenancy.withWorkspace(
    workspace,
    actor,
    (db) =>
      collectionLookup(
        db,
        workspace,
        actor,
        registry.list().filter((module) => module.id !== 'targets'),
      )(definition, {
        ids: [targetId, ...ids],
        limit: 25,
        include: { refs: true, ext: true },
      }),
    { readOnly: true },
  );
  expect(disabledTarget.items).toHaveLength(25);
  expect(
    disabledTarget.items.every((item) =>
      JSON.stringify(item.refs).includes('"title":null,"hidden":true'),
    ),
  ).toBe(true);
  expect(disabledTarget.items[0]).toHaveProperty('ext.details');
  await sql`update platform.module_install set status='disabled' where workspace_id=${workspace} and module_id='records'`.execute(
    admin,
  );
  try {
    expect(await read({ include: { ext: true, refs: true } })).toMatchObject({
      results: [{ ok: false, code: 'query.unavailable' }],
    });
  } finally {
    await sql`update platform.module_install set status='active' where workspace_id=${workspace} and module_id='records'`.execute(
      admin,
    );
  }
});

it('retains a removed member display name, normalizes me and uses the injected Vietnamese day boundary', async () => {
  await sql`update records.record set member_id=${removedId} where workspace_id=${workspace} and id=${ids[0]}`.execute(
    admin,
  );
  try {
    expect(
      items(await read({ ids: [ids[0]], include: { refs: true } }))[0],
    ).toMatchObject({
      refs: {
        member_id: {
          id: removedId,
          title: 'departed',
          hidden: false,
          inactive: true,
        },
      },
    });
    expect(
      items(await read({ filter: { member_id: { me: true } } })),
    ).toHaveLength(24);
    for (const [instant, expected] of [
      ['2026-11-05T16:30:00Z', 0],
      ['2026-11-05T17:10:00Z', 25],
    ] as const) {
      const reader = createWorkspaceModuleAccess(
        () => registry,
        logger,
        () => new Date(instant),
      );
      expect(
        items(
          await reader.executeQueries(tenancy, workspace, actor, [
            {
              name: list.name,
              input: { filter: { due_date: { lt: 'today' } } },
            },
          ]),
        ),
      ).toHaveLength(expected);
    }
    const definition = registry.get('records')?.queries[0]?.collection;
    if (!definition) throw new Error('Missing collection');
    await expect(
      tenancy.withWorkspace(workspace, actor, (db) =>
        collectionLookup(
          db,
          workspace,
          { kind: 'system', name: 'fixture' },
          registry.list(),
        )(definition, { limit: 25, filter: { member_id: { me: true } } }),
      ),
    ).rejects.toThrow('query.invalid_input');
  } finally {
    await sql`update records.record set member_id=${memberId} where workspace_id=${workspace} and id=${ids[0]}`.execute(
      admin,
    );
  }
});

it('rejects missing or invalid extension keys/permissions, duplicate namespaces and extension filters', async () => {
  const extension = details.extends[0];
  for (const override of [
    { key: undefined },
    { permission: undefined },
    { key: 'private_note' },
    { permission: 'details.unknown' },
  ])
    expect(() =>
      validateModuleManifest(
        { ...details, extends: [{ ...extension, ...override }] },
        { tableReferences: new Set(['records.record']) },
      ),
    ).toThrow(/extends/);
  expect(() =>
    validateModuleManifest(
      { ...details, extends: [extension, extension] },
      { tableReferences: new Set(['records.record']) },
    ),
  ).toThrow(/duplicate namespace/);
  expect(
    await read({
      filter: { 'ext.details.private_note': { eq: 'Local private note' } },
    }),
  ).toMatchObject({ results: [{ ok: false, code: 'query.invalid_input' }] });
  expect(
    await read({ sort: { field: 'ext.details.private_note', dir: 'asc' } }),
  ).toMatchObject({ results: [{ ok: false, code: 'query.invalid_input' }] });
});
