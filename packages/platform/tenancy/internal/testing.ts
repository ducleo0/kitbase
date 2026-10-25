import type { Transaction } from 'kysely';
import type { Tenancy } from '../index.js';
import { appDatabases } from './state.js';

// Deliberately absent from package exports; import boundaries forbid app access.
export async function withUnscopedAppTransaction<Database, Result>(
  tenancy: Tenancy<Database>,
  fn: (tx: Transaction<Database>) => Promise<Result>,
): Promise<Result> {
  const database = appDatabases.get(tenancy);
  if (!database) throw new Error('Unknown tenancy context');
  return database
    .transaction()
    .execute((tx) => fn(tx as Transaction<Database>));
}
