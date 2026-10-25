import { expect, it } from 'vitest';
import { app } from './app.js';

it('serves the health endpoint', async () => {
  const response = await app.request('/healthz');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});
