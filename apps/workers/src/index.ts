import { startWorkersFromEnvironment } from './runtime.js';
import pino from 'pino';

const runtime = await startWorkersFromEnvironment();
pino().info({ event: 'workers.ready' });

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void runtime.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
