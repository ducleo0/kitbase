import {
  installWorkerShutdownHandlers,
  startWorkersFromEnvironment,
} from './runtime.js';
import pino from 'pino';
import { createProductRegistry } from '../../api/src/composition.js';

// Same composition as the API and db:migrate so snapshots and subscribers match.
const runtime = await startWorkersFromEnvironment(createProductRegistry());
pino().info({ event: 'workers.ready' });

installWorkerShutdownHandlers(runtime);
