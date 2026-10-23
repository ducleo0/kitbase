import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { z } from 'zod';
import { withWorkspace, type Tx } from './db.ts';
import type { CommandCtx, Registry, Source } from './registry.ts';

export interface CommandCall {
  name: string;
  input: unknown;
}

export interface DiffEntry {
  table: string;
  rowId: string;
  op: 'INSERT' | 'UPDATE' | 'DELETE';
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Lỗi nội bộ để ROLLBACK transaction chạy thử mà vẫn mang kết quả ra ngoài. */
class DryRunDone extends Error {
  constructor(readonly payload: BatchResult) {
    super('dry run');
  }
}

interface BatchResult {
  results: unknown[];
  ids: string[];
  diff: DiffEntry[];
  hasExternal: boolean;
}

async function executeBatch(
  tx: Tx,
  reg: Registry,
  workspaceId: string,
  runId: string,
  calls: CommandCall[],
  opts: { source: Source; dryRun: boolean; replayIds?: string[] },
): Promise<BatchResult> {
  await sql`select set_config('app.command_run_id', ${runId}, true)`.execute(tx);
  const replay = [...(opts.replayIds ?? [])];
  const ids: string[] = [];
  let hasExternal = false;
  let depth = 0;

  const ctx: CommandCtx = {
    tx,
    workspaceId,
    runId,
    source: opts.source,
    dryRun: opts.dryRun,
    newId() {
      const id = replay.shift() ?? randomUUID();
      ids.push(id);
      return id;
    },
    async emit(type, payload) {
      await tx.insertInto('outbox_event').values({ workspace_id: workspaceId, command_run_id: runId, type, payload: JSON.stringify(payload) }).execute();
    },
    async exec(name, input) {
      return (await runOne(name, input)) as any;
    },
    async query(name, input) {
      const def = reg.query(name);
      if (!def) throw new CommandError('unknown_query', `Không có truy vấn ${name}`);
      return (await def.handler(tx, def.input.parse(input))) as any;
    },
  };

  async function runOne(name: string, input: unknown): Promise<unknown> {
    const def = reg.command(name);
    if (!def) throw new CommandError('unknown_command', `Không có lệnh ${name}`);
    if (opts.source === 'agent' && depth === 0 && def.agent === false) {
      throw new CommandError('forbidden', `Agent không được dùng lệnh ${name}`);
    }
    const parsed = def.input.safeParse(input);
    if (!parsed.success) {
      throw new CommandError('invalid_input', `Dữ liệu cho ${name} không hợp lệ: ${z.prettifyError(parsed.error)}`);
    }
    if (def.external) hasExternal = true;
    depth++;
    if (depth > 5) throw new CommandError('too_deep', 'Lệnh lồng quá sâu');
    try {
      return await def.handler(ctx, parsed.data);
    } finally {
      depth--;
    }
  }

  const results: unknown[] = [];
  for (const call of calls) results.push(await runOne(call.name, call.input));

  const rows = await tx
    .selectFrom('audit_log')
    .select(['table_name', 'row_id', 'op', 'before', 'after'])
    .where('command_run_id', '=', runId)
    .orderBy('id')
    .execute();
  const diff = rows.map((r) => ({ table: r.table_name, rowId: r.row_id, op: r.op, before: r.before, after: r.after }));
  return { results, ids, diff, hasExternal };
}

/** Dấu vân tay của dữ liệu mà bản nháp dựa vào: giá trị "trước" của các dòng bị sửa/xoá. */
function fingerprint(diff: DiffEntry[]): string {
  const basis = diff.filter((d) => d.op !== 'INSERT').map((d) => [d.table, d.rowId, d.op, d.before]);
  return createHash('sha256').update(JSON.stringify(basis)).digest('hex');
}

async function recordRejected(workspaceId: string, runId: string, calls: CommandCall[], source: Source, actor: string | undefined, err: unknown) {
  await withWorkspace(workspaceId, (tx) =>
    tx
      .insertInto('command_run')
      .values({ id: runId, workspace_id: workspaceId, source, actor, commands: JSON.stringify(calls), status: 'rejected', error: errorMessage(err) })
      .execute(),
  );
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Người (hoặc hệ thống) tự làm: áp dụng ngay, có nhật ký. */
export async function runCommands(
  reg: Registry,
  workspaceId: string,
  calls: CommandCall[],
  opts: { source: Exclude<Source, 'agent'>; actor?: string },
) {
  const runId = randomUUID();
  try {
    return await withWorkspace(workspaceId, async (tx) => {
      const r = await executeBatch(tx, reg, workspaceId, runId, calls, { source: opts.source, dryRun: false });
      await tx
        .insertInto('command_run')
        .values({ id: runId, workspace_id: workspaceId, source: opts.source, actor: opts.actor, commands: JSON.stringify(calls), status: 'applied' })
        .execute();
      return { runId, results: r.results, diff: r.diff };
    });
  } catch (err) {
    await recordRejected(workspaceId, runId, calls, opts.source, opts.actor, err);
    throw err;
  }
}

export interface Changeset {
  id: string;
  status: 'draft' | 'applied' | 'discarded' | 'stale' | 'failed';
  source: string;
  summary: string;
  commands: CommandCall[];
  diff: DiffEntry[];
  has_external: boolean;
  error: string | null;
  created_at: string;
  decided_at: string | null;
}

/** Agent chỉ được chạy thử: kết quả là bản nháp (ChangeSet) chờ người duyệt. */
export async function proposeChangeset(reg: Registry, workspaceId: string, calls: CommandCall[], opts: { source: Source; summary: string }): Promise<Changeset> {
  if (calls.length === 0) throw new CommandError('empty', 'Bản nháp không có thay đổi nào');
  let batch: BatchResult;
  try {
    await withWorkspace(workspaceId, async (tx) => {
      const r = await executeBatch(tx, reg, workspaceId, randomUUID(), calls, { source: opts.source, dryRun: true });
      throw new DryRunDone(r);
    });
    throw new Error('unreachable');
  } catch (err) {
    if (!(err instanceof DryRunDone)) throw err;
    batch = err.payload;
  }
  const id = randomUUID();
  return withWorkspace(workspaceId, async (tx) => {
    const row = await tx
      .insertInto('changeset')
      .values({
        id,
        workspace_id: workspaceId,
        status: 'draft',
        source: opts.source,
        summary: opts.summary,
        commands: JSON.stringify(calls),
        ids: JSON.stringify(batch.ids),
        diff: JSON.stringify(batch.diff),
        fingerprint: fingerprint(batch.diff),
        has_external: batch.hasExternal,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return row as Changeset;
  });
}

/** Duyệt: chạy lại thật với cùng ID. Dữ liệu đã đổi so với lúc xem nháp thì bắt duyệt lại (ADR-002). */
export async function applyChangeset(reg: Registry, workspaceId: string, changesetId: string, actor?: string): Promise<Changeset> {
  const cs = await withWorkspace(workspaceId, (tx) =>
    tx.selectFrom('changeset').selectAll().where('id', '=', changesetId).executeTakeFirst(),
  );
  if (!cs) throw new CommandError('not_found', 'Không tìm thấy bản nháp');
  if (cs.status !== 'draft') throw new CommandError('not_draft', 'Bản nháp này đã được xử lý');

  const runId = randomUUID();
  const calls = cs.commands as CommandCall[];
  try {
    return await withWorkspace(workspaceId, async (tx) => {
      const r = await executeBatch(tx, reg, workspaceId, runId, calls, { source: 'agent', dryRun: false, replayIds: cs.ids });
      if (fingerprint(r.diff) !== cs.fingerprint) throw new CommandError('stale', 'Dữ liệu đã thay đổi từ lúc soạn nháp, cần soạn và duyệt lại');
      await tx
        .insertInto('command_run')
        .values({ id: runId, workspace_id: workspaceId, source: 'agent', actor, changeset_id: cs.id, commands: JSON.stringify(calls), status: 'applied' })
        .execute();
      return (await tx
        .updateTable('changeset')
        .set({ status: 'applied', decided_at: sql`now()`, applied_run_id: runId, diff: JSON.stringify(r.diff) })
        .where('id', '=', cs.id)
        .returningAll()
        .executeTakeFirstOrThrow()) as Changeset;
    });
  } catch (err) {
    const status = err instanceof CommandError && err.code === 'stale' ? 'stale' : 'failed';
    await recordRejected(workspaceId, runId, calls, 'agent', actor, err);
    await withWorkspace(workspaceId, (tx) =>
      tx.updateTable('changeset').set({ status, error: errorMessage(err), decided_at: sql`now()` }).where('id', '=', cs.id).execute(),
    );
    throw err;
  }
}

export async function discardChangeset(workspaceId: string, changesetId: string): Promise<void> {
  await withWorkspace(workspaceId, (tx) =>
    tx.updateTable('changeset').set({ status: 'discarded', decided_at: sql`now()` }).where('id', '=', changesetId).where('status', '=', 'draft').execute(),
  );
}

export async function listChangesets(workspaceId: string, status?: string): Promise<Changeset[]> {
  return withWorkspace(workspaceId, async (tx) => {
    let q = tx.selectFrom('changeset').selectAll().orderBy('created_at', 'desc').limit(50);
    if (status) q = q.where('status', '=', status);
    return (await q.execute()) as Changeset[];
  });
}

export async function runQuery(reg: Registry, workspaceId: string, name: string, input: unknown) {
  const def = reg.query(name);
  if (!def) throw new CommandError('unknown_query', `Không có truy vấn ${name}`);
  const parsed = def.input.safeParse(input ?? {});
  if (!parsed.success) throw new CommandError('invalid_input', z.prettifyError(parsed.error));
  return withWorkspace(workspaceId, (tx) => def.handler(tx, parsed.data));
}

export async function listActivity(workspaceId: string) {
  return withWorkspace(workspaceId, async (tx) => {
    const runs = await tx.selectFrom('command_run').selectAll().orderBy('created_at', 'desc').limit(100).execute();
    const ids = runs.map((r) => r.id);
    const audit = ids.length
      ? await tx.selectFrom('audit_log').select(['command_run_id', 'table_name', 'row_id', 'op', 'before', 'after']).where('command_run_id', 'in', ids).orderBy('id').execute()
      : [];
    return runs.map((r) => ({ ...r, changes: audit.filter((a) => a.command_run_id === r.id) }));
  });
}
