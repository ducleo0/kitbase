import { z } from 'zod';
import { migrateDatabase, resetLocalDatabase } from './runner.js';

const env = z
  .object({
    MIGRATION_DATABASE_URL: z.url(),
    DATABASE_APP_URL: z.url(),
    DATABASE_SYS_URL: z.url(),
  })
  .parse(process.env);
const options = {
  adminUrl: env.MIGRATION_DATABASE_URL,
  appUrl: env.DATABASE_APP_URL,
  sysUrl: env.DATABASE_SYS_URL,
};
const operation = process.argv[2];
if (operation === 'migrate') {
  const results = await migrateDatabase(options);
  for (const result of results)
    console.log(`${result.migrationName}: ${result.status}`);
  if (!results.length) console.log('Database is up to date');
} else if (operation === 'reset') {
  await resetLocalDatabase(
    options,
    process.argv.includes('--confirm-local-reset'),
  );
  console.log('Local database reset');
} else {
  throw new Error('Unknown migration operation');
}
