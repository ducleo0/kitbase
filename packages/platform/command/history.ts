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
const columns = sql`id, jsonb_build_object('kind',actor->>'kind','id',coalesce(actor->>'accountId',actor->>'name')) as actor,
  source->>'kind' as source,status,error_code,
  to_char(started_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as started_at,
  changeset_id,undo_of_run_id,undone_by_run_id`;

export async function readHistory<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  input: ReturnType<typeof parseHistoryInput>,
) {
  const { cursor, limit } = input;
  const { rows } =
    await sql<HistoryRun>`select ${columns} from platform.command_run
    where workspace_id=${workspaceId}
    ${cursor ? sql`and (started_at,id)<(${cursor.startedAt}::timestamptz,${cursor.id}::uuid)` : sql``}
    order by platform.command_run.started_at desc,id desc limit ${limit + 1}`.execute(
      tx,
    );
  const runs = rows.slice(0, limit);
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
): Promise<HistoryDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const {
    rows: [run],
  } =
    await sql<HistoryRun>`select ${columns} from platform.command_run where workspace_id=${workspaceId} and id=${id}`.execute(
      tx,
    );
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
