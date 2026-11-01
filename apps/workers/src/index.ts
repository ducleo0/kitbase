import {
  installWorkerShutdownHandlers,
  startWorkersFromEnvironment,
} from './runtime.js';
import pino from 'pino';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';

const runtime = await startWorkersFromEnvironment(
  createModuleRegistry(platformModules),
);
pino().info({ event: 'workers.ready' });

installWorkerShutdownHandlers(runtime);
