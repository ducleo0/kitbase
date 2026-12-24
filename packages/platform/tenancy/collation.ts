import { sql, type Kysely } from 'kysely';

/**
 * A collation whose provider (ICU or libc in the Postgres image) now reports a
 * different version than the one recorded when its indexes were built. Text
 * indexes built under the old version may order rows differently, so sorted
 * lists and keyset pages can skip or repeat rows until they are rebuilt.
 */
export type CollationDrift =
  | {
      kind: 'collation';
      /** Qualified, quoted collation name, e.g. `pg_catalog."vi-x-icu"`. */
      collation: string;
      recorded: string;
      actual: string;
      /** Qualified, quoted names of the indexes that use this collation. */
      indexes: string[];
    }
  | {
      kind: 'database';
      /** Quoted database name. */
      database: string;
      recorded: string;
      actual: string;
    };

/**
 * Reports collation version drift after the Postgres image changes (ADR-024
 * §3, ADR-023). Only collations that an index uses are checked, plus the
 * database default. Run as the database owner or a superuser before migrating.
 */
export async function inspectCollationDrift(
  db: Kysely<unknown>,
): Promise<CollationDrift[]> {
  const collations = await sql<{
    name: string;
    recorded: string;
    actual: string | null;
    indexes: string[];
  }>`
    with used as (
      select distinct k.oid from pg_index i, unnest(i.indcollation::oid[]) k(oid)
    ), checked as (
      select c.oid, format('%I.%I', n.nspname, c.collname) as name,
        c.collversion as recorded, pg_collation_actual_version(c.oid) as actual
      from pg_collation c join used on used.oid=c.oid
      join pg_namespace n on n.oid=c.collnamespace
      where c.collversion is not null
    )
    select name, recorded, actual,
      array(select format('%I.%I', n.nspname, ix.relname) from pg_index i
        join pg_class ix on ix.oid=i.indexrelid join pg_namespace n on n.oid=ix.relnamespace
        where checked.oid = any(i.indcollation::oid[]) order by 1) as indexes
    from checked where actual is distinct from recorded order by name
  `.execute(db);
  const database = await sql<{
    database: string;
    recorded: string | null;
    actual: string | null;
  }>`
    select format('%I', datname) as database, datcollversion as recorded,
      pg_database_collation_actual_version(oid) as actual
    from pg_database where datname=current_database()
  `.execute(db);
  const drifts: CollationDrift[] = collations.rows.map((row) => ({
    kind: 'collation',
    collation: row.name,
    recorded: row.recorded,
    actual: row.actual ?? '',
    indexes: row.indexes,
  }));
  for (const row of database.rows)
    if (row.recorded !== null && row.actual !== row.recorded)
      drifts.push({
        kind: 'database',
        database: row.database,
        recorded: row.recorded,
        actual: row.actual ?? '',
      });
  return drifts;
}

/**
 * Statements that rebuild the affected indexes and then record the new
 * version. Rebuild first: refreshing the version alone would hide the drift.
 * `REINDEX DATABASE` cannot run inside a transaction block.
 */
export function collationRepairStatements(
  drifts: readonly CollationDrift[],
): string[] {
  return drifts.flatMap((drift) =>
    drift.kind === 'collation'
      ? [
          ...drift.indexes.map((index) => `REINDEX INDEX ${index};`),
          `ALTER COLLATION ${drift.collation} REFRESH VERSION;`,
        ]
      : [
          `REINDEX DATABASE ${drift.database};`,
          `ALTER DATABASE ${drift.database} REFRESH COLLATION VERSION;`,
        ],
  );
}
