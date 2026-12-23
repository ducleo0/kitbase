import {
  exitOnEnvironmentError,
  installWorkerShutdownHandlers,
  startWorkersFromEnvironment,
  type WorkerRuntime,
} from './runtime.js';
import pino from 'pino';
import { createProductRegistry } from '../../api/src/composition.js';

// Same composition as the API and db:migrate so snapshots and subscribers match.
let runtime: WorkerRuntime;
try {
  runtime = await startWorkersFromEnvironment(createProductRegistry());
} catch (error) {
  exitOnEnvironmentError(error);
}
pino().info({ event: 'workers.ready' });

installWorkerShutdownHandlers(runtime);
