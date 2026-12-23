import { runMigrationCli } from '../../../packages/platform/tenancy/index.js';
import { exitOnEnvironmentError } from '../../../packages/platform/env.js';
import {
  createProductRegistry,
  productModuleMigrations,
} from './composition.js';

try {
  await runMigrationCli({
    registry: createProductRegistry(),
    moduleMigrations: productModuleMigrations,
    argv: process.argv.slice(2),
  });
} catch (error) {
  exitOnEnvironmentError(error);
}
