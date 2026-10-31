import {
  installWorkerShutdownHandlers,
  startWorkersFromEnvironment,
} from './runtime.js';
import pino from 'pino';

const runtime = await startWorkersFromEnvironment();
pino().info({ event: 'workers.ready' });

installWorkerShutdownHandlers(runtime);
