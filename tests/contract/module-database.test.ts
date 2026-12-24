import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import type { DB as FixtureDB } from './fixtures/module-base/database.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import {
  collationRepairStatements,
  inspectCollationDrift,
} from '../../packages/platform/tenancy/collation.js';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';
import {
  assertModuleTypes,
  generateModuleTypes,
} from '../../packages/platform/tenancy/module-types.js';

const base = defineModule({
  id: 'contract_base',
  version: '1.0.0',
  labelKey: 'fixture',
  dependsOn: {},
  permissions: [],
  commands: [],
  queries: [],
  events: [],
  migrations: './migrations',
  tables: {
    record: {
      labelKey: 'fixture',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        value: { kind: 'int' },
      },
    },
  },
});
const extra = defineModule({
  ...base,
  id: 'contract_extra',
  permissions: [{ key: 'contract_extra.view', labelKey: 'fixture' }],
  dependsOn: { contract_base: '*' },
  tables: {
    detail: {
      labelKey: 'fixture',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'ref', ref: 'contract_base.record' },
        value: { kind: 'text' },
      },
    },
  },
  extends: [
    {
      entity: 'contract_base.record',
      table: 'detail',
      namespace: 'contract_extra',
      key: 'id',
      permission: 'contract_extra.view',
      fields: ['value'],
    },
  ],
});
let container: StartedPostgreSqlContainer;
let db: Kysely<unknown>;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (name: string) => {
    const url = new URL(adminUrl);
    url.username = name;
    url.password = `${name}_test`;
    return url.toString();
  };
  await migrateDatabase({
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
    moduleMigrations: [
      {
        manifest: base,
        directory: new URL('./fixtures/module-base/', import.meta.url),
      },
      {
        manifest: extra,
        directory: new URL('./fixtures/module-extra/', import.meta.url),
      },
    ],
  });
  db = new Kysely({
    dialect: new PostgresDialect({
      pool: createPool(adminUrl),
    }),
  });
});
afterAll(async () => {
  await db.destroy();
  await container.stop();
});

it('migrates and compares both schemas before any workspace installation', async () => {
  expect(
    (await sql`select * from platform.module_install`.execute(db)).rows,
  ).toEqual([]);
  for (const manifest of [base, extra])
    expect(await inspectModuleContract(db, manifest, [base, extra])).toEqual(
      [],
    );
});

it('checks indexed text/phone document inputs against searchable metadata', async () => {
  await db.transaction().execute(async (tx) => {
    await sql`alter table contract_base.record add column title text, add column phone text,
      add column search_text text generated always as (platform.vn_search(array[title], array[phone])) stored;
      create index record_search on contract_base.record using gin(search_text public.gin_trgm_ops)`.execute(
      tx,
    );
    const manifest = defineModule({
      ...base,
      queries: [
        defineCollectionQuery({
          name: 'contract_base.search',
          entity: 'contract_base.record',
          permission: 'contract_base.view',
          fields: ['title', 'phone'],
          search: true,
        }),
      ],
      tables: {
        record: {
          ...base.tables.record,
          columns: {
            ...base.tables.record.columns,
            title: { kind: 'text', searchable: true },
            phone: { kind: 'phone', pii: true, searchable: true },
          },
        },
      },
    });
    expect(await inspectModuleContract(tx, manifest)).toEqual([]);
    await sql`alter table contract_base.record drop column search_text;
      alter table contract_base.record add column search_text text generated always as (platform.vn_search(array[title,phone], null)) stored;
      create index record_search on contract_base.record using gin(search_text public.gin_trgm_ops)`.execute(
      tx,
    );
    expect(await inspectModuleContract(tx, manifest)).toEqual([
      expect.stringContaining('stored search sources'),
    ]);
    await sql`alter table contract_base.record drop column search_text, drop column title, drop column phone`.execute(
      tx,
    );
  });
});

it('checks collection indexes and exact generated searchable source columns on Postgres', async () => {
  await db.transaction().execute(async (tx) => {
    await sql`create extension if not exists pg_trgm`.execute(tx);
    await sql`create function contract_base.vn_fold(text) returns text language sql immutable strict as 'select lower($1)'`.execute(
      tx,
    );
    await sql`alter table contract_base.record add column title text, add column other text`.execute(
      tx,
    );
    const query = defineCollectionQuery({
      name: 'contract_base.list',
      entity: 'contract_base.record',
      permission: 'contract_base.view',
      fields: ['value', 'title', 'id'],
      filters: ['id'],
      sorts: ['value'],
      defaultSort: { field: 'value', dir: 'asc' },
      search: true,
    });
    const manifest = defineModule({
      ...base,
      queries: [query],
      tables: {
        record: {
          ...base.tables.record,
          columns: {
            ...base.tables.record.columns,
            title: { kind: 'text', searchable: true },
            other: { kind: 'text' },
          },
        },
      },
    });
    const errors = () => inspectModuleContract(tx, manifest);
    expect(await errors()).toEqual(
      expect.arrayContaining([
        expect.stringContaining('contract_base.record.value: requires btree'),
        expect.stringContaining('contract_base.record.search_text: stored'),
        expect.stringContaining(
          'contract_base.record.search_text: requires GIN',
        ),
      ]),
    );
    await sql`create index record_wrong_sort on contract_base.record (value, workspace_id)`.execute(
      tx,
    );
    expect(await errors()).toContain(
      'contract_base.record.value: requires btree index (workspace_id, value)',
    );
    await sql`create index record_sort on contract_base.record (workspace_id, value, id)`.execute(
      tx,
    );
    await sql`alter table contract_base.record add column search_text text generated always as (contract_base.vn_fold(title || ' ' || other)) stored`.execute(
      tx,
    );
    await sql`create index record_search on contract_base.record using gin (search_text gin_trgm_ops)`.execute(
      tx,
    );
    expect(await errors()).toEqual([
      expect.stringContaining('searchable (title)'),
    ]);
    await sql`alter table contract_base.record drop column search_text`.execute(
      tx,
    );
    await sql`alter table contract_base.record add column search_text text generated always as (contract_base.vn_fold(title)) stored`.execute(
      tx,
    );
    await sql`create index record_search on contract_base.record using gin (search_text gin_trgm_ops)`.execute(
      tx,
    );
    expect(await errors()).toEqual([]);
    await sql`alter table contract_base.record add column parent_id uuid`.execute(
      tx,
    );
    const refQuery = defineCollectionQuery({
      name: 'contract_base.refs',
      entity: 'contract_base.record',
      permission: 'contract_base.view',
      fields: ['parent_id', 'value'],
      filters: ['parent_id'],
      sorts: ['value'],
      defaultSort: { field: 'value', dir: 'asc' },
    });
    const refManifest = defineModule({
      ...manifest,
      queries: [refQuery],
      tables: {
        record: {
          ...manifest.tables.record,
          columns: {
            ...manifest.tables.record.columns,
            parent_id: { kind: 'ref', ref: 'contract_base.record' },
          },
        },
      },
    });
    expect(await inspectModuleContract(tx, refManifest)).toContain(
      'contract_base.record.parent_id: requires btree index (workspace_id, parent_id)',
    );
    await sql`create index record_ref on contract_base.record (workspace_id, parent_id)`.execute(
      tx,
    );
    expect(await inspectModuleContract(tx, refManifest)).not.toContain(
      'contract_base.record.parent_id: requires btree index (workspace_id, parent_id)',
    );
    await sql`alter table contract_base.record drop column parent_id`.execute(
      tx,
    );
    await sql`alter table contract_base.record drop column search_text, drop column title, drop column other`.execute(
      tx,
    );
    await sql`drop index contract_base.record_sort`.execute(tx);
    await sql`drop index contract_base.record_wrong_sort`.execute(tx);
    await sql`drop function contract_base.vn_fold(text)`.execute(tx);
  });
});
it('requires the vi-x-icu collation on indexes of sorted text columns (C05-S16 AC4)', async () => {
  await db
    .transaction()
    .execute(async (tx) => {
      await sql`alter table contract_base.record add column title text`.execute(
        tx,
      );
      const manifest = defineModule({
        ...base,
        queries: [
          defineCollectionQuery({
            name: 'contract_base.sorted',
            entity: 'contract_base.record',
            permission: 'contract_base.view',
            fields: ['title', 'value'],
            sorts: ['title', 'value'],
          }),
        ],
        tables: {
          record: {
            ...base.tables.record,
            columns: { ...base.tables.record.columns, title: { kind: 'text' } },
          },
        },
      });
      const missing =
        'contract_base.record.title: requires btree index (workspace_id, title COLLATE "vi-x-icu")';
      await sql`create index record_value on contract_base.record (workspace_id, value)`.execute(
        tx,
      );
      expect(await inspectModuleContract(tx, manifest)).toEqual([missing]);
      // Default and other ICU collations do not serve the Vietnamese order.
      await sql`create index record_title_default on contract_base.record (workspace_id, title, id)`.execute(
        tx,
      );
      await sql`create index record_title_c on contract_base.record (workspace_id, title collate "C")`.execute(
        tx,
      );
      await sql`create index record_title_und on contract_base.record (workspace_id, title collate "und-x-icu")`.execute(
        tx,
      );
      expect(await inspectModuleContract(tx, manifest)).toEqual([missing]);
      await sql`create index record_title on contract_base.record (workspace_id, title collate "vi-x-icu", id)`.execute(
        tx,
      );
      expect(await inspectModuleContract(tx, manifest)).toEqual([]);
      throw new Error('rollback');
    })
    .catch((error: unknown) => {
      if (!(error instanceof Error) || error.message !== 'rollback')
        throw error;
    });
});

it('reports collation version drift with the indexes to rebuild (C05-S16 AC5)', async () => {
  expect(await inspectCollationDrift(db)).toEqual([]);
  await db
    .transaction()
    .execute(async (tx) => {
      await sql`create table contract_base.drift_probe (workspace_id uuid, name text)`.execute(
        tx,
      );
      await sql`create index drift_probe_name on contract_base.drift_probe (workspace_id, name collate "vi-x-icu")`.execute(
        tx,
      );
      const actual = (
        await sql<{
          version: string;
        }>`select collversion as version from pg_collation where collname='vi-x-icu'`.execute(
          tx,
        )
      ).rows[0]?.version;
      // Simulates an image upgrade whose ICU differs from the one the index used.
      await sql`update pg_catalog.pg_collation set collversion='0.0.1' where collname='vi-x-icu'`.execute(
        tx,
      );
      const drift = await inspectCollationDrift(tx);
      expect(drift).toEqual([
        {
          kind: 'collation',
          collation: 'pg_catalog."vi-x-icu"',
          recorded: '0.0.1',
          actual,
          indexes: ['contract_base.drift_probe_name'],
        },
      ]);
      const repair = collationRepairStatements(drift);
      expect(repair).toEqual([
        'REINDEX INDEX contract_base.drift_probe_name;',
        'ALTER COLLATION pg_catalog."vi-x-icu" REFRESH VERSION;',
      ]);
      for (const statement of repair) await sql.raw(statement).execute(tx);
      expect(await inspectCollationDrift(tx)).toEqual([]);
      throw new Error('rollback');
    })
    .catch((error: unknown) => {
      if (!(error instanceof Error) || error.message !== 'rollback')
        throw error;
    });
  expect(await inspectCollationDrift(db)).toEqual([]);
});

it('reports exact table/column mismatches in both directions', async () => {
  const changed = {
    ...base,
    tables: {
      record: {
        ...base.tables.record,
        columns: {
          workspace_id: { kind: 'id' as const },
          id: { kind: 'id' as const },
          phantom: { kind: 'text' as const },
        },
      },
      phantom: base.tables.record,
    },
  };
  const errors = await inspectModuleContract(db, changed);
  expect(errors).toContain(
    'contract_base.record.value: missing column metadata',
  );
  expect(errors).toContain(
    'contract_base.record.phantom: missing database column',
  );
  expect(errors).toContain('contract_base.phantom: missing database table');
  expect(await inspectModuleContract(db, { ...base, tables: {} })).toContain(
    'contract_base.record: missing table metadata',
  );
});
it('requires a public extension entity, declared dependency and owned one-to-one FK', async () => {
  expect(
    await inspectModuleContract(db, { ...extra, dependsOn: {} }, [base]),
  ).toEqual(
    expect.arrayContaining([
      expect.stringContaining('undeclared dependency'),
      expect.stringContaining('public entity and dependency'),
    ]),
  );
  expect(await inspectModuleContract(db, extra, [])).toEqual(
    expect.arrayContaining([expect.stringContaining('public entity')]),
  );
  expect(
    await inspectModuleContract(
      db,
      {
        ...extra,
        extends: [{ ...extra.extends[0], table: 'contract_base.record' }],
      },
      [base],
    ),
  ).toEqual(expect.arrayContaining([expect.stringContaining('must belong')]));
  await db.transaction().execute(async (tx) => {
    await sql`alter table contract_extra.detail drop constraint detail_workspace_id_id_fkey`.execute(
      tx,
    );
    expect(await inspectModuleContract(tx, extra, [base])).toEqual(
      expect.arrayContaining([
        expect.stringContaining('one-to-one workspace foreign key'),
      ]),
    );
    // A workspace FK with NO ACTION still fails ADR-018's explicit RESTRICT contract.
    await sql`alter table contract_extra.detail add foreign key(workspace_id,id) references contract_base.record(workspace_id,id)`.execute(
      tx,
    );
    expect(await inspectModuleContract(tx, extra, [base])).toContain(
      'contract_extra.detail.id: ref requires indexed workspace/id RESTRICT foreign key',
    );
    await sql`alter table contract_extra.detail drop constraint detail_workspace_id_id_fkey`.execute(
      tx,
    );
    await sql`alter table contract_extra.detail add foreign key(workspace_id,id) references contract_base.record(workspace_id,id) on delete restrict`.execute(
      tx,
    );
    await sql`alter table contract_extra.detail drop constraint detail_pkey; alter table contract_extra.detail add primary key(id,workspace_id)`.execute(
      tx,
    );
    expect(await inspectModuleContract(tx, extra, [base])).toContain(
      'contract_extra.detail.id: requires btree index (workspace_id, id)',
    );
    await sql`alter table contract_extra.detail drop constraint detail_pkey; alter table contract_extra.detail add primary key(workspace_id,id)`.execute(
      tx,
    );
  });
});
it.each([
  [
    'alter table contract_base.record disable row level security',
    'RLS disabled',
  ],
  [
    'alter table contract_base.record no force row level security',
    'RLS not forced',
  ],
  [
    'drop policy tenant_isolation on contract_base.record',
    'missing tenant isolation',
  ],
  [
    'alter table contract_base.record disable trigger require_command',
    'require_command',
  ],
  [
    'alter table contract_base.record disable trigger capture_change',
    'capture_change',
  ],
])('detects a missing protection: %s', async (mutation, message) => {
  await expect(
    db.transaction().execute(async (tx) => {
      await sql.raw(mutation).execute(tx);
      expect(await inspectModuleContract(tx, base)).toEqual(
        expect.arrayContaining([expect.stringContaining(message)]),
      );
      throw new Error('rollback fixture');
    }),
  ).rejects.toThrow('rollback fixture');
});
it('uses the C03-S02 guard to reject a direct business write', async () => {
  await expect(
    db.transaction().execute(async (tx) => {
      await sql`set local role kitbase_app`.execute(tx);
      await sql`select set_config('app.workspace_id', ${crypto.randomUUID()}, true)`.execute(
        tx,
      );
      await sql`insert into contract_base.record(workspace_id,id,value) values(platform.current_workspace_id(),${crypto.randomUUID()},1)`.execute(
        tx,
      );
    }),
  ).rejects.toThrow('Business writes require an active command');
});
it('generates schema-scoped Kysely types and detects committed output drift', async () => {
  const generated = await generateModuleTypes(db, base.id);
  expect(generated).toContain("'contract_base.record'");
  expect(generated).not.toContain('contract_extra');
  expect(generated).not.toContain('identity');
  const committed = await readFile(
    new URL('./fixtures/module-base/database.d.ts', import.meta.url),
    'utf8',
  );
  expect(committed).toBe(generated);
  await expect(
    assertModuleTypes(db, base.id, committed),
  ).resolves.toBeUndefined();
  await expect(
    db.transaction().execute(async (tx) => {
      await sql`alter table contract_base.record add column new_value boolean`.execute(
        tx,
      );
      await expect(assertModuleTypes(tx, base.id, generated)).rejects.toThrow(
        'types are stale',
      );
      throw new Error('rollback fixture');
    }),
  ).rejects.toThrow('rollback fixture');
});

it.each([
  ['create table foreign_schema.item(id uuid)', 'outside owned schema'],
  [
    'alter table foreign_schema.item add column value text',
    'outside owned schema',
  ],
  ['create table item(id uuid)', 'schema-qualified'],
  [
    'create table contract_base.item(id uuid references other.item(id))',
    'undeclared dependency',
  ],
  ['create index contract_base.idx on other.item(id)', 'outside owned schema'],
  ['create index idx on other.item(id)', 'outside owned schema'],
  [
    'create table contract_base.item(id uuid references identity.account(id))',
    'undeclared dependency',
  ],
  [
    'create schema contract_base create table other.item(id uuid)',
    'owned schema',
  ],
  ['alter table contract_base.record set schema other', 'moving'],
  [
    "do $$ begin execute 'create table other.item(id uuid)'; end $$",
    'unsupported',
  ],
  [
    'create table contract_base.item as select * from other.item',
    'unsupported',
  ],
  [
    "select platform.register_business_table('other.item'::regclass)",
    'outside owned schema',
  ],
  ['drop table contract_base.record, other.item', 'one qualified object'],
])('rejects unsafe migration before execution: %s', (source, expected) => {
  expect(() => {
    validateModuleMigration(base, source);
  }).toThrow(expected);
});
it('accepts qualified DDL, owned indexes, dependency FKs and public identity references', () => {
  for (const source of [
    '/* other.table */ CREATE TABLE "contract_base"."item"(id uuid REFERENCES identity.workspace(id), value text DEFAULT \'other.fake;\');',
    'CREATE TABLE contract_extra.item(workspace_id uuid, id uuid, FOREIGN KEY(workspace_id,id) REFERENCES contract_base.record(workspace_id,id));',
    'CREATE UNIQUE INDEX contract_extra.idx ON contract_extra.item(workspace_id,id);',
    'CREATE INDEX idx ON contract_base.item(workspace_id,id);',
    'CREATE TABLE contract_base.item(workspace_id uuid, member_id uuid, FOREIGN KEY(workspace_id,member_id) REFERENCES identity.member(workspace_id,id));',
  ])
    expect(() => {
      validateModuleMigration(
        source.includes('contract_extra') ? extra : base,
        source,
      );
    }).not.toThrow();
});

// Compile-time guard: generated module DB has no dependency's private tables.
type HasForeignTable = 'contract_extra.detail' extends keyof FixtureDB
  ? true
  : false;
const hasForeignTable: HasForeignTable = false;
it('excludes dependency table keys at compile time', () => {
  expect(hasForeignTable).toBe(false);
});

it('accepts only the owned private search document trigram index (C06-S05 prerequisite)', () => {
  expect(() => {
    validateModuleMigration(
      base,
      'CREATE INDEX record_search ON contract_base.record USING gin (search_text public.gin_trgm_ops);',
    );
  }).not.toThrow();
  for (const source of [
    'CREATE INDEX record_search ON other.record USING gin (search_text public.gin_trgm_ops);',
    'CREATE INDEX record_search ON contract_base.record USING gin (name public.gin_trgm_ops);',
    'CREATE INDEX record_search ON contract_base.record USING gin (search_text other.gin_trgm_ops);',
    'CREATE INDEX record_search ON contract_base.record USING gin (platform.vn_fold(name) public.gin_trgm_ops);',
    'CREATE INDEX record_search ON contract_base.record USING gin (search_text public.gin_trgm_ops) WHERE other.run();',
  ])
    expect(() => {
      validateModuleMigration(base, source);
    }).toThrow();
});

it('rejects executable DEFAULT expressions that mutate another schema', async () => {
  await db.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create sequence identity.qa_foreign_sequence`.execute(tx);
    await sql`create table contract_base.qa_default_probe(id integer)`.execute(
      tx,
    );
    await sql`insert into contract_base.qa_default_probe values (1)`.execute(
      tx,
    );
    const migration =
      "alter table contract_base.qa_default_probe add column stolen bigint default pg_catalog.nextval('identity.qa_foreign_sequence'::regclass)";
    // Prove PostgreSQL executes this expression during migration, with the
    // same owner role as migrateDatabase, before checking the required gate.
    await sql.raw(migration).execute(tx);
    const sequence = await sql<{ is_called: boolean }>`
      select is_called from identity.qa_foreign_sequence
    `.execute(tx);
    expect(sequence.rows[0]?.is_called).toBe(true);
    expect(() => {
      validateModuleMigration(base, migration);
    }).toThrow();
  });
});

it.each([
  "alter table contract_base.qa_expression_probe add column stolen bigint default pg_catalog.nextval('identity.qa_expression_sequence'::regclass)",
  "create table contract_base.qa_new_probe(id bigint default nextval('identity.qa_expression_sequence'))",
  "alter table contract_base.qa_expression_probe alter column id set default (nextval('identity.qa_expression_sequence'))",
  "alter table contract_base.qa_expression_probe add check (pg_catalog.nextval('identity.qa_expression_sequence') > 0)",
  "create index contract_base.qa_expression_index on contract_base.qa_expression_probe ((pg_catalog.nextval('identity.qa_expression_sequence')))",
  "alter table contract_base.qa_expression_probe alter column id type bigint using pg_catalog.nextval('identity.qa_expression_sequence')",
  "create table contract_base.qa_new_probe(id bigint default 1 + pg_catalog.nextval('identity.qa_expression_sequence'))",
  "create table contract_base.qa_new_probe(id bigint default '1'::other.custom_type)",
  "alter table contract_base.qa_expression_probe add check (id > other.custom_type '1')",
])(
  'blocks executable expressions before their side effects: %s',
  async (migration) => {
    await db.transaction().execute(async (tx) => {
      await sql`set local role kitbase_owner`.execute(tx);
      await sql`create sequence identity.qa_expression_sequence`.execute(tx);
      await sql`create table contract_base.qa_expression_probe(id integer)`.execute(
        tx,
      );
      await sql`insert into contract_base.qa_expression_probe values (1)`.execute(
        tx,
      );
      await expect(async () => {
        validateModuleMigration(base, migration);
        await sql.raw(migration).execute(tx);
      }).rejects.toThrow('migration:');
      const sequence = await sql<{ is_called: boolean }>`
      select is_called from identity.qa_expression_sequence
    `.execute(tx);
      expect(sequence.rows[0]?.is_called).toBe(false);
      await sql`drop table contract_base.qa_expression_probe`.execute(tx);
      await sql`drop sequence identity.qa_expression_sequence`.execute(tx);
    });
  },
);

it.each([
  "create table contract_base.safe_defaults(id integer default -1, name text default 'nextval(''identity.sequence'')', enabled boolean default true, value integer default ((0)))",
  'alter table contract_base.record add column value numeric(12, 2) default 0 not null check (value >= 0)',
  'alter table contract_base.record alter column value set default 1',
  "select platform.register_business_table('contract_base.record'::regclass)",
])('retains safe literal defaults and registration: %s', (migration) => {
  expect(() => {
    validateModuleMigration(base, migration);
  }).not.toThrow();
});

it('rejects a literal DEFAULT invoking a foreign domain constraint', async () => {
  await db.transaction().execute(async (tx) => {
    await sql`set local role kitbase_owner`.execute(tx);
    await sql`create sequence identity.qa_domain_sequence`.execute(tx);
    await sql`create domain identity.qa_side_effect_domain as integer
      check (pg_catalog.nextval('identity.qa_domain_sequence'::regclass) > 0)`.execute(
      tx,
    );
    await sql`create table contract_base.qa_domain_probe(id integer)`.execute(
      tx,
    );
    await sql`insert into contract_base.qa_domain_probe values (1)`.execute(tx);
    const migration =
      'alter table contract_base.qa_domain_probe add column stolen identity.qa_side_effect_domain default 1';
    await sql.raw(migration).execute(tx);
    const sequence = await sql<{ is_called: boolean }>`
      select is_called from identity.qa_domain_sequence
    `.execute(tx);
    expect(sequence.rows[0]?.is_called).toBe(true);
    expect(() => {
      validateModuleMigration(base, migration);
    }).toThrow();
  });
});

it.each([
  'create table contract_base.qa_typed_probe(value identity.qa_implicit_domain default 1)',
  'create table contract_base.qa_typed_probe(id numeric(12, 2), value identity.qa_implicit_domain default 1)',
  'alter table contract_base.qa_typed_probe add value identity.qa_implicit_domain default 1',
  'alter table contract_base.qa_typed_probe add column if not exists value identity.qa_implicit_domain default 1',
  'alter table contract_base.qa_typed_probe add value text, add stolen identity.qa_implicit_domain default 1',
  'alter table contract_base.qa_typed_probe alter column id type identity.qa_implicit_domain',
  'alter table contract_base.qa_typed_probe alter id set data type identity.qa_implicit_domain',
  'alter table contract_base.qa_typed_probe alter column id type contract_base.qa_owned_domain',
  'alter table contract_base.qa_typed_probe add value identity.qa_implicit_domain[]',
])(
  'blocks implicit domain execution before side effects: %s',
  async (migration) => {
    await db.transaction().execute(async (tx) => {
      await sql`set local role kitbase_owner`.execute(tx);
      await sql`create sequence identity.qa_implicit_sequence`.execute(tx);
      await sql`create domain identity.qa_implicit_domain as integer
      check (pg_catalog.nextval('identity.qa_implicit_sequence'::regclass) > 0)`.execute(
        tx,
      );
      await sql`create domain contract_base.qa_owned_domain as integer
      check (pg_catalog.nextval('identity.qa_implicit_sequence'::regclass) > 0)`.execute(
        tx,
      );
      await sql`create table contract_base.qa_typed_probe(id integer)`.execute(
        tx,
      );
      await sql`insert into contract_base.qa_typed_probe values (1)`.execute(
        tx,
      );
      await expect(async () => {
        validateModuleMigration(base, migration);
        await sql.raw(migration).execute(tx);
      }).rejects.toThrow('unsupported column type');
      const sequence = await sql<{ is_called: boolean }>`
      select is_called from identity.qa_implicit_sequence
    `.execute(tx);
      expect(sequence.rows[0]?.is_called).toBe(false);
      await sql`drop table contract_base.qa_typed_probe`.execute(tx);
      await sql`drop domain identity.qa_implicit_domain`.execute(tx);
      await sql`drop domain contract_base.qa_owned_domain`.execute(tx);
      await sql`drop sequence identity.qa_implicit_sequence`.execute(tx);
    });
  },
);

it.each([
  'create table contract_base.safe_types(id pg_catalog.int4, value numeric(12, 2), label character varying(100), created_at timestamp(3) with time zone, tags text[])',
  'alter table contract_base.record add column value pg_catalog.int4 default 0, add label text',
  'alter table contract_base.record alter column value type bigint',
  'alter table contract_base.record alter value set data type numeric(12, 2)',
])('retains known built-in column types: %s', (migration) => {
  expect(() => {
    validateModuleMigration(base, migration);
  }).not.toThrow();
});
