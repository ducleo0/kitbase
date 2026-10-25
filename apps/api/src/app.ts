import { Hono } from 'hono';

export const app = new Hono().get('/healthz', (context) =>
  context.json({ status: 'ok' }),
);
