import { readFile, writeFile } from 'node:fs/promises';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { assertModuleTypes, generateModuleTypes } from './module-types.js';

const [moduleId, output, mode] = process.argv.slice(2);
if (!moduleId || !output || (mode && mode !== '--check'))
  throw new Error('Usage: db:types <module-id> <output-file> [--check]');
if (!process.env['DATABASE_URL']) throw new Error('DATABASE_URL is required');
const db = new Kysely<unknown>({
  dialect: new PostgresDialect({
    pool: new pg.Pool({ connectionString: process.env['DATABASE_URL'] }),
  }),
});
try {
  if (mode === '--check')
    await assertModuleTypes(db, moduleId, await readFile(output, 'utf8'));
  else await writeFile(output, await generateModuleTypes(db, moduleId));
} finally {
  await db.destroy();
}
