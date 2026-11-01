import { startWorkerRuntime } from '../../../packages/platform/worker-runtime.js';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';
import { listener } from './dispatch-module.js';

const databaseUrl = process.env.DISPATCH_DATABASE_URL;
const appDatabaseUrl = process.env.DISPATCH_APP_DATABASE_URL;
if (!databaseUrl || !appDatabaseUrl)
  throw new Error('Missing test database URL');
const url = new URL(databaseUrl);
url.searchParams.set(
  'application_name',
  `dispatch-test-${String(process.pid)}`,
);
await startWorkerRuntime({
  databaseUrl: url.toString(),
  appDatabaseUrl,
  registry: createModuleRegistry([...platformModules, listener]),
});
process.send?.('ready');
