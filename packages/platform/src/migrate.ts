import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

/** Chạy file SQL theo thứ tự thư mục rồi theo tên file. Chạy bằng role chủ sở hữu, lúc deploy (ADR-005). */
export async function migrate(connectionString: string, dirs: { id: string; dir: string }[], log = console.log) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('create table if not exists schema_migration (id text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await client.query('select id from schema_migration')).rows.map((r) => r.id as string));
    for (const { id, dir } of dirs) {
      const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
      for (const f of files) {
        const key = `${id}/${f}`;
        if (done.has(key)) continue;
        const text = await readFile(join(dir, f), 'utf8');
        await client.query('begin');
        try {
          await client.query(text);
          await client.query('insert into schema_migration (id) values ($1)', [key]);
          await client.query('commit');
          log(`migrated ${key}`);
        } catch (err) {
          await client.query('rollback');
          throw new Error(`Migration ${key} lỗi: ${(err as Error).message}`);
        }
      }
    }
  } finally {
    await client.end();
  }
}
