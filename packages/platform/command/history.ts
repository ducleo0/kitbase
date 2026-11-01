import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import {
  historyCursorSchema,
  historyInputSchema,
  type HistoryDetail,
  type HistoryRun,
} from '../../sdk/src/history.js';
import { journalFields } from './journal.js';

export function parseHistoryInput(input: unknown) {
  const parsed = historyInputSchema.parse(input);
  const cursor = parsed.cursor
    ? historyCursorSchema.parse(
        JSON.parse(Buffer.from(parsed.cursor, 'base64url').toString('utf8')),
      )
    : undefined;
  return { limit: parsed.limit, cursor };
}
// Commands whose approved audit input `name` is a business name (not a person)
// and may fill the {name} placeholder of the history summary sentence.
const summaryNameCommands = [
  'identity.create_workspace',
  'identity.rename_workspace',
] as const;
// The first top-level command names the run; its summary comes from copy.
const columns = sql`r.id, r.actor->>'kind' as actor_kind, r.actor->>'accountId' as actor_account_id,
  case when r.source->>'kind'='system' and r.source->>'job' like 'subscriber:%'
    then r.source->>'job' else r.source->>'kind' end as source,r.status,r.error_code,
  to_char(r.started_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as started_at,
  r.changeset_id,r.undo_of_run_id,r.undone_by_run_id,
  s.command as summary_command,
  case when s.command in (${sql.join(summaryNameCommands)}) then s.input->>'name' end as summary_name`;
const summaryJoin = sql`left join lateral (select i.name as command,i.input from platform.command_run_item i
  where i.workspace_id=r.workspace_id and i.command_run_id=r.id order by i.ordinal limit 1) s on true`;

// Names come from the workspace members' public contract, injected by the
// composition root so this module never reads identity tables itself.
export type ActorNameResolver<Database> = (
  tx: Transaction<Database>,
  workspaceId: string,
  accountIds: readonly string[],
) => Promise<ReadonlyMap<string, string>>;
interface RunRow {
  id: string;
  actor_kind: string | null;
  actor_account_id: string | null;
  source: string;
  status: HistoryRun['status'];
  error_code: string | null;
  started_at: string;
  changeset_id: string | null;
  undo_of_run_id: string | null;
  undone_by_run_id: string | null;
  summary_command: string | null;
  summary_name: string | null;
}
async function toRuns<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  rows: readonly RunRow[],
  resolve?: ActorNameResolver<Database>,
): Promise<HistoryRun[]> {
  const ids = [...new Set(rows.flatMap((row) => row.actor_account_id ?? []))];
  const names =
    resolve && ids.length
      ? await resolve(tx, workspaceId, ids)
      : new Map<string, string>();
  return rows.map((row) => ({
    id: row.id,
    actor: {
      kind: row.actor_kind ?? 'unknown',
      name: row.actor_account_id
        ? (names.get(row.actor_account_id) ?? null)
        : null,
    },
    summary: { command: row.summary_command, name: row.summary_name },
    source: row.source,
    status: row.status,
    error_code: row.error_code,
    started_at: row.started_at,
    changeset_id: row.changeset_id,
    undo_of_run_id: row.undo_of_run_id,
    undone_by_run_id: row.undone_by_run_id,
  }));
}

export async function readHistory<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  input: ReturnType<typeof parseHistoryInput>,
  resolve?: ActorNameResolver<Database>,
) {
  const { cursor, limit } = input;
  const { rows } =
    await sql<RunRow>`select ${columns} from platform.command_run r ${summaryJoin}
    where r.workspace_id=${workspaceId}
    ${cursor ? sql`and (r.started_at,r.id)<(${cursor.startedAt}::timestamptz,${cursor.id}::uuid)` : sql``}
    order by r.started_at desc,r.id desc limit ${limit + 1}`.execute(tx);
  const runs = await toRuns(tx, workspaceId, rows.slice(0, limit), resolve);
  const last = runs.at(-1);
  return {
    runs,
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(
            JSON.stringify({ startedAt: last.started_at, id: last.id }),
          ).toString('base64url')
        : null,
  };
}
export async function readHistoryDetail<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  id: string,
  resolve?: ActorNameResolver<Database>,
): Promise<HistoryDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const {
    rows: [row],
  } =
    await sql<RunRow>`select ${columns} from platform.command_run r ${summaryJoin} where r.workspace_id=${workspaceId} and r.id=${id}`.execute(
      tx,
    );
  if (!row) return null;
  const [run] = await toRuns(tx, workspaceId, [row], resolve);
  if (!run) return null;
  const { rows: changes } = await sql<
    HistoryDetail['changes'][number]
  >`select table_name,row_id,op,before,after from platform.audit_change where workspace_id=${workspaceId} and command_run_id=${id} order by sequence`.execute(
    tx,
  );
  // Defense in depth; never return nested payloads or credential-like fields.
  const safe = (value: Record<string, unknown> | null) =>
    value === null ? null : journalFields(value, Object.keys(value), ['email']);
  return {
    ...run,
    changes: changes.map((change) => ({
      ...change,
      before: safe(change.before),
      after: safe(change.after),
    })),
  };
}
