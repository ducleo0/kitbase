import { generate, PostgresDialect } from 'kysely-codegen';
import type { Kysely } from 'kysely';
import { format } from 'prettier';

/** Keep qualification in DB keys; no tables from a dependency leak into DB. */
export async function generateModuleTypes(
  db: Kysely<unknown>,
  moduleId: string,
) {
  if (!/^[a-z][a-z0-9_]*$/.test(moduleId)) throw new Error('Invalid module ID');
  const source = await generate({
    db,
    dialect: new PostgresDialect(),
    defaultSchemas: [],
    includePattern: `${moduleId}.*`,
    outFile: null,
  });
  return format(source, {
    parser: 'typescript',
    singleQuote: true,
    trailingComma: 'all',
  });
}

export async function assertModuleTypes(
  db: Kysely<unknown>,
  moduleId: string,
  committed: string,
) {
  if (committed !== (await generateModuleTypes(db, moduleId)))
    throw new Error(
      `Module ${moduleId}: database types are stale; regenerate db:types`,
    );
}
