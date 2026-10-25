import type { Kysely } from 'kysely';

// Only tenancy and its white-box integration tests may access this state.
export const appDatabases = new WeakMap<object, Kysely<unknown>>();
