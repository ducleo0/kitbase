import { serve } from '@hono/node-server';
import { startOutboxWorker } from '@kitbase/platform';
import { app, registry } from './app.ts';

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`Kitbase API: http://localhost:${port}`));
// Bản xem trước chạy outbox trong cùng tiến trình; bản thật tách ra `workers` (ADR-001).
startOutboxWorker(registry);
