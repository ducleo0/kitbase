import {
  bootstrapDatabase,
  listRelease,
  migrateDatabase,
  planDatabase,
  resetLocalDatabase,
  type MigrationOptions,
} from './runner.js';
import type { Deployment } from '../../registry/deployment.js';
import { loadMigrationConfig, type MigrationConfig } from '../../config.js';

export interface MigrationArguments {
  operation: 'migrate' | 'bootstrap' | 'reset' | 'plan' | 'list';
  /**
   * `--database <name>`: run against another database of the same server
   * (ADR-023 §7: `kitbase_restore`, `kitbase_drill_*`) with the same logins.
   */
  database?: string;
  confirmLocalReset: boolean;
}

const databaseName = /^[a-z][a-z0-9_]{0,62}$/;
const operations = new Set(['migrate', 'bootstrap', 'reset', 'plan', 'list']);

/** Pure: `migrate | bootstrap | plan [--database <name>] | reset [...] | list`. */
export function parseMigrationArguments(
  argv: readonly string[],
): MigrationArguments {
  const [operation, ...rest] = argv;
  if (!operation || !operations.has(operation))
    throw new Error('Unknown migration operation');
  const result: MigrationArguments = {
    operation: operation as MigrationArguments['operation'],
    confirmLocalReset: false,
  };
  const acceptsDatabase =
    operation === 'migrate' ||
    operation === 'bootstrap' ||
    operation === 'plan';
  for (let index = 0; index < rest.length; index++) {
    const argument = rest[index];
    if (argument === '--confirm-local-reset' && operation === 'reset') {
      result.confirmLocalReset = true;
    } else if (argument === '--database' && acceptsDatabase) {
      const name = rest[++index];
      if (name === undefined || !databaseName.test(name))
        throw new Error('Invalid --database name');
      result.database = name;
    } else {
      throw new Error('Unknown migration option');
    }
  }
  return result;
}

/** Same server, login and parameters; only the database name changes. */
export function withDatabase(url: string, name: string): string {
  const result = new URL(url);
  result.pathname = `/${name}`;
  return result.toString();
}

function targetConfig(
  config: MigrationConfig,
  name: string | undefined,
): MigrationConfig {
  if (!name) return config;
  return {
    ...config,
    MIGRATION_DATABASE_URL: withDatabase(config.MIGRATION_DATABASE_URL, name),
    DATABASE_APP_URL: withDatabase(config.DATABASE_APP_URL, name),
    DATABASE_SYS_URL: withDatabase(config.DATABASE_SYS_URL, name),
    ...(config.DATABASE_BACKUP_URL
      ? { DATABASE_BACKUP_URL: withDatabase(config.DATABASE_BACKUP_URL, name) }
      : {}),
  };
}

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
  const args = parseMigrationArguments(composition.argv);
  // `list` only names this build's migrations, modules and kits: no database,
  // no configuration required.
  if (args.operation === 'list') {
    console.log(
      JSON.stringify(
        await listRelease({
          ...(composition.moduleMigrations
            ? { moduleMigrations: composition.moduleMigrations }
            : {}),
          deployment: { registry: composition.registry },
        }),
      ),
    );
    return;
  }
  const env = targetConfig(
    loadMigrationConfig(composition.env ?? process.env),
    args.database,
  );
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
  if (args.operation === 'plan') {
    const plan = await planDatabase(options);
    console.log(JSON.stringify(plan));
    process.exitCode = plan.ok ? 0 : 3;
  } else if (args.operation === 'migrate') {
    const results = await migrateDatabase({ ...options, startupCheck: true });
    for (const result of results)
      console.log(`${result.migrationName}: ${result.status}`);
    if (!results.length) console.log('Database is up to date');
    await composition.afterMigrate?.(env);
  } else if (args.operation === 'bootstrap') {
    await bootstrapDatabase(options);
    console.log('Database bootstrapped');
  } else {
    await resetLocalDatabase(options, args.confirmLocalReset);
    console.log('Local database reset');
  }
}
