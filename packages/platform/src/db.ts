import pg from 'pg';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';

// int8 (tiền, số đếm) trả về number thay vì string. Giá trị VND không vượt Number.MAX_SAFE_INTEGER.
pg.types.setTypeParser(20, (v) => Number(v));

export type DB = Kysely<any>;
export type Tx = Transaction<any>;

let db: DB | undefined;

export function getDb(): DB {
  if (!db) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('Thiếu DATABASE_URL');
    const pool = new pg.Pool({ connectionString, max: 10 });
    // Kết nối rảnh bị Postgres cắt (khởi động lại DB) không được làm sập tiến trình; pool tự mở kết nối mới.
    pool.on('error', (err) => console.error(`[db] ${err.message}`));
    db = new Kysely({ dialect: new PostgresDialect({ pool }) });
  }
  return db;
}

export async function closeDb(): Promise<void> {
  await db?.destroy();
  db = undefined;
}

/** Mọi truy cập dữ liệu shop đi qua đây: một transaction đã đặt workspace cho RLS (ADR-003). */
export function withWorkspace<T>(workspaceId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb()
    .transaction()
    .execute(async (tx) => {
      await sql`select set_config('app.workspace_id', ${workspaceId}, true)`.execute(tx);
      return fn(tx);
    });
}

export async function listWorkspaces(): Promise<{ id: string; name: string; kit: string }[]> {
  const r = await sql<{ id: string; name: string; kit: string }>`select * from kb_list_workspaces()`.execute(getDb());
  return r.rows;
}

export async function createWorkspace(id: string, name: string, kit: string): Promise<void> {
  await withWorkspace(id, (tx) => tx.insertInto('workspace').values({ id, name, kit }).execute());
}
