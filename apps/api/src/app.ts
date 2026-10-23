import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { agentMode, chat, listMessages } from '@kitbase/agent';
import { retailKit } from '@kitbase/kit-retail';
import {
  applyChangeset,
  CommandError,
  discardChangeset,
  listActivity,
  listChangesets,
  listWorkspaces,
  Registry,
  runCommands,
  runQuery,
} from '@kitbase/platform';

export const registry = new Registry(retailKit.modules);

const uuid = z.uuid();
const commandsBody = z.object({ commands: z.array(z.object({ name: z.string(), input: z.unknown() })).min(1) });
const chatBody = z.object({ conversationId: z.uuid().optional(), message: z.string().min(1).max(8000) });
const ghnHook = z.object({ trackingCode: z.string(), status: z.enum(['picked', 'delivering', 'delivered', 'returned']) });

const STATUS: Record<string, 400 | 404 | 409> = { not_found: 404, stale: 409, not_draft: 409, duplicate: 409 };

export const app = new Hono();

app.onError((err, c) => {
  if (err instanceof CommandError) return c.json({ error: { code: err.code, message: err.message } }, STATUS[err.code] ?? 400);
  if (err instanceof z.ZodError) return c.json({ error: { code: 'invalid_input', message: z.prettifyError(err) } }, 400);
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Lỗi hệ thống' } }, 500);
});

app.get('/api/health', (c) => c.json({ ok: true, agent: agentMode() }));

// Bản xem trước chưa có đăng nhập (ADR-006 làm ở E01): chọn shop bằng danh sách.
app.get('/api/workspaces', async (c) => c.json(await listWorkspaces()));

const w = new Hono<{ Variables: { ws: string } }>();
w.use('*', async (c, next) => {
  const ws = uuid.safeParse(c.req.param('ws'));
  if (!ws.success) throw new HTTPException(400, { message: 'workspace không hợp lệ' });
  c.set('ws', ws.data);
  await next();
});

w.get('/registry', (c) =>
  c.json({
    kit: { id: retailKit.id, title: retailKit.title },
    modules: registry.modules.map((m) => ({ id: m.id, title: m.title })),
    commands: registry.allCommands().map((d) => ({ name: d.name, title: d.title, external: !!d.external })),
    agent: agentMode(),
  }),
);
w.post('/queries/:name', async (c) => c.json(await runQuery(registry, c.get('ws'), c.req.param('name'), await c.req.json().catch(() => ({})))));
w.post('/commands', async (c) => {
  const body = commandsBody.parse(await c.req.json());
  return c.json(await runCommands(registry, c.get('ws'), body.commands, { source: 'user', actor: 'chu-shop' }));
});
w.get('/changesets', async (c) => c.json(await listChangesets(c.get('ws'), c.req.query('status'))));
w.post('/changesets/:id/apply', async (c) => c.json(await applyChangeset(registry, c.get('ws'), uuid.parse(c.req.param('id')), 'chu-shop')));
w.post('/changesets/:id/discard', async (c) => {
  await discardChangeset(c.get('ws'), uuid.parse(c.req.param('id')));
  return c.json({ ok: true });
});
w.post('/agent', async (c) => {
  const body = chatBody.parse(await c.req.json());
  return c.json(await chat({ reg: registry, kitNotes: retailKit.agentNotes }, c.get('ws'), body.conversationId, body.message));
});
w.get('/agent/:conversationId', async (c) => c.json(await listMessages(c.get('ws'), uuid.parse(c.req.param('conversationId')))));
w.get('/activity', async (c) => c.json(await listActivity(c.get('ws'))));

app.route('/api/w/:ws', w);

// Webhook GHN: mỗi shop một URL. Bản thật kiểm chữ ký và đi qua webhook_inbox (ADR-004).
app.post('/hooks/ghn/:ws', async (c) => {
  const ws = uuid.parse(c.req.param('ws'));
  const body = ghnHook.parse(await c.req.json());
  const r = await runCommands(registry, ws, [{ name: 'shipping.apply_carrier_status', input: body }], { source: 'webhook', actor: 'ghn' });
  return c.json(r.results[0]);
});
