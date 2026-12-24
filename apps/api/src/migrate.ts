import { runMigrationCli } from '../../../packages/platform/tenancy/index.js';
import { exitOnEnvironmentError } from '../../../packages/platform/env.js';
import { allowInstallAdmin } from '../../../packages/platform/identity/install-admin.js';
import {
  createProductRegistry,
  productModuleMigrations,
} from './composition.js';

try {
  await runMigrationCli({
    registry: createProductRegistry(),
    moduleMigrations: productModuleMigrations,
    argv: process.argv.slice(2),
    // ADR-022 §2 step 3, §6: the install admin may sign up without an
    // invitation. Required in production (config), optional in dev.
    async afterMigrate({ DATABASE_SYS_URL, KITBASE_ADMIN_EMAIL }) {
      if (!KITBASE_ADMIN_EMAIL) return;
      await allowInstallAdmin(DATABASE_SYS_URL, KITBASE_ADMIN_EMAIL);
      console.log('Install admin: on the signup allowlist');
    },
  });
} catch (error) {
  exitOnEnvironmentError(error);
}
