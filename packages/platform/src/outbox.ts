import { sql } from 'kysely';
import { getDb, withWorkspace } from './db.ts';
import { errorMessage, runCommands } from './commands.ts';
import type { Registry } from './registry.ts';

/**
 * Bộ chuyển phát outbox tối giản cho bản xem trước: quét sự kiện chưa xử lý và gọi subscriber của module.
 * Bản thật dùng pg-boss trong tiến trình `workers` (ADR-004).
 */
export function startOutboxWorker(reg: Registry, opts: { intervalMs?: number; log?: (msg: string) => void } = {}) {
  const log = opts.log ?? ((m: string) => console.log(m));
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await drainOutbox(reg, log);
    } catch (err) {
      log(`[outbox] ${errorMessage(err)}`);
    } finally {
      busy = false;
    }
  }, opts.intervalMs ?? 500);
  return () => clearInterval(timer);
}

export async function drainOutbox(reg: Registry, log: (msg: string) => void = () => {}) {
  const pending = await sql<{ id: number; workspace_id: string }>`select * from kb_outbox_pending(20)`.execute(getDb());
  for (const { id, workspace_id: workspaceId } of pending.rows) {
    const ev = await withWorkspace(workspaceId, (tx) =>
      tx.selectFrom('outbox_event').selectAll().where('id', '=', id).where('processed_at', 'is', null).executeTakeFirst(),
    );
    if (!ev) continue;
    try {
      for (const sub of reg.subscribers(ev.type)) {
        await sub({ workspaceId, run: async (name, input) => (await runCommands(reg, workspaceId, [{ name, input }], { source: 'system' })).results[0] as any }, ev.payload);
      }
      await withWorkspace(workspaceId, (tx) => tx.updateTable('outbox_event').set({ processed_at: sql`now()` }).where('id', '=', id).execute());
    } catch (err) {
      log(`[outbox] ${ev.type} #${id}: ${errorMessage(err)}`);
      await withWorkspace(workspaceId, (tx) =>
        tx.updateTable('outbox_event').set({ attempts: sql`attempts + 1`, last_error: errorMessage(err) }).where('id', '=', id).execute(),
      );
    }
  }
}
