import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, describe, expect, it } from 'vitest';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { inspectTenantCatalog } from '../contract/tenant-catalog.js';

// C15-S02 AC6/AC7 on the real database of a running self-host install, after
// infra/selfhost/smoke.sh created two workspaces through the HTTPS entry.
// The full C01-S09 suite runs separately in a scratch database on the same
// server (tests/contract/tenant-isolation.test.ts, KITBASE_ISOLATION_*).
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required (set by smoke.sh)`);
  return value;
}
const ownerUrl = required('KITBASE_INSTALL_DATABASE_URL');
const appUrl = required('KITBASE_INSTALL_APP_DATABASE_URL');
const [workspaceA = '', workspaceB = ''] = required(
  'KITBASE_INSTALL_WORKSPACES',
).split(',');
const expectedSnapshots = required('KITBASE_INSTALL_SNAPSHOTS')
  .split(',')
  .sort();

const owner = new Kysely<unknown>({
  dialect: new PostgresDialect({ pool: createPool(ownerUrl) }),
});
const app = new Kysely<unknown>({
  dialect: new PostgresDialect({ pool: createPool(appUrl) }),
});
afterAll(async () => {
  await owner.destroy();
  await app.destroy();
});

describe('self-host install database', () => {
  it('registers exactly the product modules and kits, no fixture', async () => {
    const rows = await sql<{ entry: string }>`
      select 'module:' || id || '@' || version as entry from platform.module_version
      union all
      select 'kit:' || id || '@' || version from platform.kit_version`.execute(
      owner,
    );
    expect(rows.rows.map(({ entry }) => entry).sort()).toEqual(
      expectedSnapshots,
    );
  });

  it('protects every tenant table of the install, module tables included', async () => {
    const { tables, violations } = await inspectTenantCatalog(owner);
    expect(violations).toEqual([]);
    expect(tables.some(({ name }) => name.startsWith('contacts.'))).toBe(true);
    expect(tables.some(({ name }) => name.startsWith('tasks.'))).toBe(true);
  });

  it('as workspace A, the runtime role sees no row of workspace B in any tenant table', async () => {
    expect(workspaceA).not.toBe(workspaceB);
    const { tables } = await inspectTenantCatalog(owner);
    let seenOwn = 0;
    for (const table of tables) {
      const counts = await app.transaction().execute(async (tx) => {
        await sql`select set_config('app.workspace_id', ${workspaceA}, true)`.execute(
          tx,
        );
        try {
          const result = await sql<{ own: string; foreign: string }>`
            select count(*) filter (where ${sql.ref(table.tenantColumn)} = ${workspaceA}) as own,
                   count(*) filter (where ${sql.ref(table.tenantColumn)} <> ${workspaceA}) as foreign
            from ${sql.table(table.name)}`.execute(tx);
          return result.rows[0];
        } catch (error) {
          // No SELECT grant for the runtime role: nothing readable at all.
          if ((error as { code?: string }).code === '42501') return undefined;
          throw error;
        }
      });
      if (!counts) continue;
      expect({ table: table.name, foreign: Number(counts.foreign) }).toEqual({
        table: table.name,
        foreign: 0,
      });
      seenOwn += Number(counts.own);
    }
    // The probe really read workspace A's data, so B's absence means something.
    expect(seenOwn).toBeGreaterThan(0);
    const b = await sql<{
      n: string;
    }>`select count(*) as n from identity.workspace where id = ${workspaceB}`.execute(
      owner,
    );
    expect(Number(b.rows[0]?.n)).toBe(1);
  });
});
