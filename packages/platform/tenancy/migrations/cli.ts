import {
  migrateDatabase,
  resetLocalDatabase,
  type MigrationOptions,
} from './runner.js';
import type { Deployment } from '../../registry/deployment.js';
import { loadMigrationConfig, type MigrationConfig } from '../../config.js';

/**
 * Deploy-time entry point. The composition root (apps) supplies the registry and
 * module migration directories; platform never imports a module (ADR-016 §1).
 */
export async function runMigrationCli(composition: {
  registry: Deployment['registry'];
  moduleMigrations: MigrationOptions['moduleMigrations'];
  argv: readonly string[];
  /**
   * Runs after a successful `migrate` (not `reset`), with the validated
   * configuration: the composition root adds the install admin here (ADR-022
   * §2 step 3), since platform tenancy does not depend on identity.
   */
  afterMigrate?: (config: MigrationConfig) => Promise<void>;
  /** Defaults to `process.env`; throws `EnvironmentError` naming bad variables. */
  env?: Readonly<Record<string, string | undefined>>;
}): Promise<void> {
  const env = loadMigrationConfig(composition.env ?? process.env);
  const options: MigrationOptions = {
    adminUrl: env.MIGRATION_DATABASE_URL,
    appUrl: env.DATABASE_APP_URL,
    sysUrl: env.DATABASE_SYS_URL,
    ...(env.DATABASE_BACKUP_URL ? { backupUrl: env.DATABASE_BACKUP_URL } : {}),
    ...(env.KITBASE_VERSION ? { kitbaseVersion: env.KITBASE_VERSION } : {}),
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
    await composition.afterMigrate?.(env);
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
