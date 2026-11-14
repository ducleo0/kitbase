import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { expect, it } from 'vitest';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';

const fixture = {
  id: 'scheduling',
  dependsOn: {},
  tables: {
    appointment: {
      labelKey: 'fixture',
      columns: {
        priority: { kind: 'int', readOnly: true },
        phase: { kind: 'enum', enumValues: ['Pending', "O'Brien", 'closed'] },
        scheduled_day: { kind: 'date' },
      },
    },
  },
} satisfies Pick<ModuleManifest, 'id' | 'dependsOn' | 'tables'>;
const expression = `ALTER TABLE scheduling.appointment ADD COLUMN priority integer GENERATED ALWAYS AS (
  (CASE WHEN phase IN ('Pending', 'O''Brien') THEN 17 ELSE 2000000 END)
  + COALESCE(scheduled_day - DATE '2000-01-01', 1999999)
) STORED;`;

it('accepts a neutral module with distinct names, enum members, epoch and offsets on Postgres', async () => {
  validateModuleMigration(fixture, expression);
  const container = await new PostgreSqlContainer('postgres:18').start();
  const db = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: createPool(container.getConnectionUri()),
    }),
  });
  try {
    await sql`create schema scheduling`.execute(db);
    await sql`create table scheduling.appointment (phase text, scheduled_day date)`.execute(
      db,
    );
    await sql.raw(expression).execute(db);
    const result = await sql<{ priority: number }>`
      insert into scheduling.appointment (phase, scheduled_day) values
      ('Pending', '2000-01-02'), ('O''Brien', null), ('closed', '2000-01-01')
      returning priority`.execute(db);
    expect(result.rows.map((row) => row.priority)).toEqual([
      18, 2000016, 2000000,
    ]);
  } finally {
    await db.destroy();
    await container.stop();
  }
});

it.each([
  [
    'foreign schema',
    expression.replace('scheduling.appointment', 'foreign.appointment'),
  ],
  [
    'unknown table',
    expression.replace('scheduling.appointment', 'scheduling.unknown'),
  ],
  ['unknown target', expression.replace('priority integer', 'unknown integer')],
  ['unknown enum column', expression.replace('phase IN', 'unknown IN')],
  ['unknown date column', expression.replace('scheduled_day -', 'unknown -')],
  ['undeclared literal', expression.replace("'Pending'", "'unlisted'")],
  [
    'function',
    expression.replace('scheduled_day -', 'public.evil(scheduled_day) -'),
  ],
  ['volatile date', expression.replace("DATE '2000-01-01'", 'current_date')],
  ['cast', expression.replace('scheduled_day -', 'scheduled_day::date -')],
  [
    'subquery',
    expression.replace('scheduled_day -', '(select scheduled_day) -'),
  ],
  ['external column', expression.replace('phase IN', 'foreign.phase IN')],
  ['extra token', expression.replace(') STORED', ') STORED evil')],
  ['extra statement', `${expression} SELECT public.evil();`],
  ['nested call', expression.replace('THEN 17', 'THEN abs(17)')],
  ['int overflow', expression.replace('THEN 17', 'THEN 2147483648')],
  ['invalid calendar date', expression.replace('2000-01-01', '2023-02-29')],
  ['non-ISO calendar date', expression.replace('2000-01-01', '2000-1-1')],
])('rejects %s in generated integer migrations', (_label, source) => {
  expect(() => {
    validateModuleMigration(fixture, source);
  }).toThrow();
});

it('requires metadata for the target, enum members and date source', () => {
  for (const columns of [
    {
      ...fixture.tables.appointment.columns,
      priority: { kind: 'int' as const },
    },
    {
      ...fixture.tables.appointment.columns,
      priority: { kind: 'text' as const, readOnly: true },
    },
    { ...fixture.tables.appointment.columns, phase: { kind: 'text' as const } },
    { ...fixture.tables.appointment.columns, phase: { kind: 'enum' as const } },
    {
      ...fixture.tables.appointment.columns,
      scheduled_day: { kind: 'datetime' as const },
    },
  ]) {
    expect(() => {
      validateModuleMigration(
        {
          ...fixture,
          tables: { appointment: { labelKey: 'fixture', columns } },
        },
        expression,
      );
    }).toThrow();
  }
  expect(() => {
    validateModuleMigration({ id: fixture.id, dependsOn: {} }, expression);
  }).toThrow();
});
