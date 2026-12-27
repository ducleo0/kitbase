import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';

// ADR-026 §2.1: `available = on_hand - reserved` and the `out`/`low`/`ok`
// threshold are derived columns, and `stock_movement` is append-only. The
// fixture is neutral: the validator never learns these names.
const fixture = {
  id: 'ledger_sample',
  dependsOn: {},
  tables: {
    level: {
      labelKey: 'fixture',
      columns: {
        on_hand: { kind: 'int' },
        reserved: { kind: 'int' },
        available: { kind: 'int', readOnly: true },
        status: {
          kind: 'enum',
          enumValues: ['out', 'low', 'ok'],
          readOnly: true,
        },
      },
    },
    entry: {
      labelKey: 'fixture',
      columns: {
        on_hand: { kind: 'int' },
        reserved: { kind: 'int' },
        available: { kind: 'int', derived: true },
        status: {
          kind: 'enum',
          enumValues: ['out', 'low', 'ok'],
          derived: true,
        },
      },
    },
  },
} satisfies Pick<ModuleManifest, 'id' | 'dependsOn' | 'tables'>;

const difference = `ALTER TABLE ledger_sample.level ADD COLUMN available integer GENERATED ALWAYS AS (on_hand - reserved) STORED`;
const threshold = `ALTER TABLE ledger_sample.level ADD COLUMN status text GENERATED ALWAYS AS (CASE WHEN on_hand - reserved <= 0 THEN 'out' WHEN on_hand - reserved < 5 THEN 'low' ELSE 'ok' END) STORED`;
const trigger = `CREATE TRIGGER level_append_only BEFORE UPDATE OR DELETE ON ledger_sample.level FOR EACH ROW EXECUTE FUNCTION platform.reject_row_change()`;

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
  // Runs every platform migration, 0027_append_only included, so the
  // `platform.reject_row_change()` guard and the roles exist.
  await migrateDatabase({
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  });
  db = new Kysely<unknown>({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
});
afterAll(async () => {
  await db.destroy();
  await container.stop();
});

it('accepts derived difference, threshold enum and append-only trigger', () => {
  validateModuleMigration(fixture, difference);
  validateModuleMigration(fixture, threshold);
  validateModuleMigration(fixture, trigger);
  // `derived: true` (rather than `readOnly`) is equally accepted on `entry`.
  validateModuleMigration(
    fixture,
    `ALTER TABLE ledger_sample.entry ADD COLUMN available integer GENERATED ALWAYS AS (on_hand - reserved) STORED`,
  );
  validateModuleMigration(
    fixture,
    `ALTER TABLE ledger_sample.entry ADD COLUMN status text GENERATED ALWAYS AS (CASE WHEN on_hand - reserved <= 0 THEN 'out' WHEN on_hand - reserved < 5 THEN 'low' ELSE 'ok' END) STORED`,
  );
});

it('computes the derived difference and threshold enum on Postgres', async () => {
  await sql`create schema ledger_sample`.execute(db);
  await sql`create table ledger_sample.level (on_hand integer, reserved integer)`.execute(
    db,
  );
  await sql.raw(difference).execute(db);
  await sql.raw(threshold).execute(db);
  const rows = await sql<{ available: number; status: string }>`
    insert into ledger_sample.level (on_hand, reserved) values
    (5, 2), (0, 0), (5, 0), (3, 0), (2, 4)
    returning available, status`.execute(db);
  expect(rows.rows.map((row) => row.available)).toEqual([3, 0, 5, 3, -2]);
  expect(rows.rows.map((row) => row.status)).toEqual([
    'low',
    'out',
    'ok',
    'low',
    'out',
  ]);
});

it('rejects update and delete for kitbase_app but allows other roles and insert', async () => {
  const entryTrigger = `CREATE TRIGGER entry_append_only BEFORE UPDATE OR DELETE ON ledger_sample.entry FOR EACH ROW EXECUTE FUNCTION platform.reject_row_change()`;
  validateModuleMigration(fixture, entryTrigger);
  await db.transaction().execute(async (tx) => {
    await sql`create schema if not exists ledger_sample`.execute(tx);
    await sql`grant usage on schema ledger_sample to kitbase_app`.execute(tx);
    await sql`create table ledger_sample.entry (id uuid primary key, on_hand integer, reserved integer)`.execute(
      tx,
    );
    await sql`grant insert, update, delete on ledger_sample.entry to kitbase_app`.execute(
      tx,
    );
    await sql.raw(entryTrigger).execute(tx);
    await sql`insert into ledger_sample.entry (id, on_hand, reserved) values (${crypto.randomUUID()}, 1, 0)`.execute(
      tx,
    );
  });
  // The migration owner (and any role other than kitbase_app) is unaffected.
  await db.transaction().execute(async (tx) => {
    await sql`update ledger_sample.entry set on_hand = 2`.execute(tx);
    await sql`delete from ledger_sample.entry`.execute(tx);
  });
  // kitbase_app may insert...
  await db.transaction().execute(async (tx) => {
    await sql`set local role kitbase_app`.execute(tx);
    await sql`insert into ledger_sample.entry (id, on_hand, reserved) values (${crypto.randomUUID()}, 3, 0)`.execute(
      tx,
    );
  });
  // ...but not update or delete.
  const updateError: unknown = await db
    .transaction()
    .execute(async (tx) => {
      await sql`set local role kitbase_app`.execute(tx);
      await sql`update ledger_sample.entry set on_hand = 4`.execute(tx);
    })
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(updateError).toMatchObject({ code: '42501' });
  expect((updateError as Error | null)?.message).toContain('append_only');
  const deleteError: unknown = await db
    .transaction()
    .execute(async (tx) => {
      await sql`set local role kitbase_app`.execute(tx);
      await sql`delete from ledger_sample.entry`.execute(tx);
    })
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(deleteError).toMatchObject({ code: '42501' });
  expect((deleteError as Error | null)?.message).toContain('append_only');
});

it.each([
  [
    'difference on a foreign schema',
    difference.replace('ledger_sample.level', 'foreign.level'),
  ],
  [
    'difference on an unknown table',
    difference.replace('ledger_sample.level', 'ledger_sample.unknown'),
  ],
  [
    'difference with an unknown target',
    difference.replace('available integer', 'missing integer'),
  ],
  [
    'difference with an unknown left column',
    difference.replace('(on_hand - reserved)', '(missing - reserved)'),
  ],
  [
    'difference with an unknown right column',
    difference.replace('(on_hand - reserved)', '(on_hand - missing)'),
  ],
  [
    'difference with the target as source',
    difference.replace('(on_hand - reserved)', '(available - reserved)'),
  ],
  [
    'difference with addition',
    difference.replace('(on_hand - reserved)', '(on_hand + reserved)'),
  ],
  [
    'difference with multiplication',
    difference.replace('(on_hand - reserved)', '(on_hand * reserved)'),
  ],
  [
    'enum on a foreign schema',
    threshold.replace('ledger_sample.level', 'foreign.level'),
  ],
  [
    'enum with an unknown target',
    threshold.replace('status text', 'missing text'),
  ],
  [
    'enum with an unknown int column',
    threshold.replace('on_hand - reserved', 'missing - reserved'),
  ],
  [
    'enum with an undeclared literal',
    threshold.replace("THEN 'out'", "THEN 'bogus'"),
  ],
  ['enum with >= operator', threshold.replace('<= 0', '>= 0')],
  [
    'enum with = operator',
    threshold.replace('on_hand - reserved <= 0', 'on_hand - reserved = 0'),
  ],
  [
    'enum with addition',
    threshold.replace('on_hand - reserved', 'on_hand + reserved'),
  ],
  [
    'enum with multiplication',
    threshold.replace('on_hand - reserved', 'on_hand * reserved'),
  ],
  ['enum with a negative threshold', threshold.replace('<= 0', '<= -1')],
  [
    'trigger on a foreign schema',
    trigger.replace('ledger_sample.level', 'foreign.level'),
  ],
  [
    'trigger on an undeclared table',
    trigger.replace('ledger_sample.level', 'ledger_sample.unknown'),
  ],
  [
    'trigger with a different function',
    trigger.replace('platform.reject_row_change', 'platform.evil'),
  ],
  [
    'after trigger',
    trigger.replace('BEFORE UPDATE OR DELETE', 'AFTER UPDATE OR DELETE'),
  ],
  [
    'insert trigger',
    trigger.replace('BEFORE UPDATE OR DELETE', 'BEFORE INSERT'),
  ],
  [
    'trigger on an unqualified table',
    trigger.replace('ledger_sample.level', 'level'),
  ],
])('rejects %s', (_label, source) => {
  expect(() => {
    validateModuleMigration(fixture, source);
  }).toThrow();
});

it('requires the target to be a declared read-only/derived column', () => {
  const withoutReadOnly = {
    ...fixture,
    tables: {
      ...fixture.tables,
      level: {
        ...fixture.tables.level,
        columns: {
          ...fixture.tables.level.columns,
          available: { kind: 'int' as const },
          status: { kind: 'enum' as const, enumValues: ['out', 'low', 'ok'] },
        },
      },
    },
  };
  expect(() => {
    validateModuleMigration(withoutReadOnly, difference);
  }).toThrow();
  expect(() => {
    validateModuleMigration(withoutReadOnly, threshold);
  }).toThrow();
  const wrongKind = {
    ...fixture,
    tables: {
      ...fixture.tables,
      level: {
        ...fixture.tables.level,
        columns: {
          ...fixture.tables.level.columns,
          available: { kind: 'text' as const, readOnly: true },
          status: { kind: 'int' as const, readOnly: true },
        },
      },
    },
  };
  expect(() => {
    validateModuleMigration(wrongKind, difference);
  }).toThrow();
  expect(() => {
    validateModuleMigration(wrongKind, threshold);
  }).toThrow();
});
