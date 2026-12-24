import { sql, type Transaction } from 'kysely';
import type { RowChange, UserActor } from '../../sdk/src/index.js';

export class UndoRejection extends Error {
  constructor(
    readonly code: string,
    readonly paths?: string[],
  ) {
    super(code);
  }
}
export interface UndoItem {
  id: string;
  parent_item_id: string | null;
  depth: number;
  name: string;
  input: unknown;
  output: unknown;
  inverse_reason: string | null;
  external_effects: Array<{ connector: string; action: string }>;
}
export async function loadUndo<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  actor: UserActor,
  runId: string,
) {
  const {
    rows: [run],
  } = await sql<{
    status: string;
    actor: { accountId?: string };
    undone_by_run_id: string | null;
  }>`select status,actor,undone_by_run_id from platform.command_run where workspace_id=${workspaceId} and id=${runId} for update`.execute(
    tx,
  );
  if (!run || run.status !== 'applied')
    throw new UndoRejection('command.run_not_found');
  if (actor.role !== 'owner' && run.actor.accountId !== actor.accountId)
    throw new UndoRejection('workspace.forbidden');
  const { rows: items } =
    await sql<UndoItem>`select id,parent_item_id,depth,name,input,output,inverse_reason,external_effects from platform.command_run_item where workspace_id=${workspaceId} and command_run_id=${runId} order by ordinal desc`.execute(
      tx,
    );
  const { rows: changes } = await sql<{
    command_run_item_id: string;
    table_name: string;
    row_id: string;
    op: RowChange['op'];
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }>`select command_run_item_id,table_name,row_id,op,before,after from platform.audit_change where workspace_id=${workspaceId} and command_run_id=${runId} order by sequence`.execute(
    tx,
  );
  return { run, items, changes };
}
/** ADR-026 §3.1: columns of a table the conflict check skips (`derived`). */
export type IgnoredColumns = (table: string) => ReadonlySet<string>;
const none: ReadonlySet<string> = new Set();
export async function checkUndo<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  actor: UserActor,
  runId: string,
  ignored: IgnoredColumns = () => none,
) {
  const history = await loadUndo(tx, workspaceId, actor, runId);
  if (history.run.undone_by_run_id) return history;
  // Collapse intermediate writes: only the final value of each changed column
  // must match. Rows are locked in a stable order until inverse commands commit.
  const rows = new Map<
    string,
    { table: string; id: string; after: Record<string, unknown> | null }
  >();
  for (const change of history.changes) {
    const key = `${change.table_name}/${change.row_id}`;
    const previous = rows.get(key);
    rows.set(key, {
      table: change.table_name,
      id: change.row_id,
      after:
        change.after === null ? null : { ...previous?.after, ...change.after },
    });
  }
  for (const [, row] of [...rows].sort(([a], [b]) => a.localeCompare(b))) {
    if (!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(row.table))
      throw new Error('Invalid audit table');
    // register_business_table supports a custom primary ID column (workspace uses id).
    const {
      rows: [trigger],
    } = await sql<{
      args: string;
    }>`select encode(tgargs,'escape') as args from pg_trigger where tgrelid=${row.table}::regclass and tgname='capture_change'`.execute(
      tx,
    );
    const idColumn = trigger?.args.split('\\000')[1];
    if (!idColumn || !/^[a-z][a-z0-9_]*$/.test(idColumn))
      throw new Error('Missing audit registration');
    const {
      rows: [current],
    } = await sql<{
      value: Record<string, unknown>;
    }>`select to_jsonb(t) as value from ${sql.table(row.table)} as t where ${sql.id(idColumn)}=${row.id} for update`.execute(
      tx,
    );
    // Derived totals may have moved through other documents since; the
    // inverse applies the difference instead of restoring them (ADR-026 §3.1).
    const skipped = ignored(row.table);
    if (
      row.after === null
        ? !!current
        : !current ||
          Object.entries(row.after).some(
            ([key, value]) =>
              !skipped.has(key) &&
              JSON.stringify(current.value[key]) !== JSON.stringify(value),
          )
    )
      throw new UndoRejection('command.undo_conflict', [
        `${row.table}/${row.id}`,
      ]);
  }
  return history;
}
