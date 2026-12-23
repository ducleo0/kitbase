import { z } from 'zod';
import {
  migrateDatabase,
  resetLocalDatabase,
  type MigrationOptions,
} from './runner.js';
import type { Deployment } from '../../registry/deployment.js';
import { parseEnvironment } from '../../env.js';

const migrationEnvironment = z.object({
  MIGRATION_DATABASE_URL: z.url(),
  DATABASE_APP_URL: z.url(),
  DATABASE_SYS_URL: z.url(),
  BUILD_SHA: z.string().min(1),
  DEPLOY_ACTOR: z.string().min(1),
});

/**
 * Deploy-time entry point. The composition root (apps) supplies the registry and
 * module migration directories; platform never imports a module (ADR-016 §1).
 */
export async function runMigrationCli(composition: {
  registry: Deployment['registry'];
  moduleMigrations: MigrationOptions['moduleMigrations'];
  argv: readonly string[];
  /** Defaults to `process.env`; throws `EnvironmentError` naming bad variables. */
  env?: Readonly<Record<string, string | undefined>>;
}): Promise<void> {
  const env = parseEnvironment(
    migrationEnvironment,
    composition.env ?? process.env,
  );
  const options: MigrationOptions = {
    adminUrl: env.MIGRATION_DATABASE_URL,
    appUrl: env.DATABASE_APP_URL,
    sysUrl: env.DATABASE_SYS_URL,
    deployment: {
      registry: composition.registry,
      build: env.BUILD_SHA,
      actor: env.DEPLOY_ACTOR,
    },
    ...(composition.moduleMigrations
      ? { moduleMigrations: composition.moduleMigrations }
      : {}),
  };
  const operation = composition.argv[0];
  if (operation === 'migrate') {
    const results = await migrateDatabase(options);
    for (const result of results)
      console.log(`${result.migrationName}: ${result.status}`);
    if (!results.length) console.log('Database is up to date');
  } else if (operation === 'reset') {
    await resetLocalDatabase(
      options,
      composition.argv.includes('--confirm-local-reset'),
    );
    console.log('Local database reset');
  } else {
    throw new Error('Unknown migration operation');
  }
}
