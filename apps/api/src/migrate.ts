import { runMigrationCli } from '../../../packages/platform/tenancy/index.js';
import {
  createProductRegistry,
  productModuleMigrations,
} from './composition.js';

await runMigrationCli({
  registry: createProductRegistry(),
  moduleMigrations: productModuleMigrations,
  argv: process.argv.slice(2),
});
