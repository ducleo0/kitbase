import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  defineCommand,
  type CommandBatch,
} from '../../../packages/platform/command/index.js';
import { workspaceCommandRoutes } from './commands.js';
const workspaceId = '0a30da9e-6fc0-4c92-8f34-26d77808e091';
const actor = {
  kind: 'user' as const,
  accountId: workspaceId,
  role: 'staff' as const,
  permissions: new Set(['probe.manage']),
};
const body = {
  commands: [{ name: 'probe.create_item', input: {} }],
  idempotencyKey: 'request-1',
};
const request = (data: unknown) =>
  new Request(`http://localhost/api/w/${workspaceId}/commands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
describe('workspace command entry point', () => {
  it('always takes actor and source from the server and refuses client security fields', async () => {
    const applyDirect = vi
      .fn<
        (batch: CommandBatch) => ReturnType<CommandBus<unknown>['applyDirect']>
      >()
      .mockResolvedValue({
        status: 'applied',
        runId: workspaceId,
        outputs: [],
      });
    const resolveActor = vi.fn().mockResolvedValue(actor);
    const app = workspaceCommandRoutes({ bus: { applyDirect }, resolveActor });
    for (const extra of [
      { actor },
      { source: { kind: 'system', job: 'admin' } },
      { permissions: ['probe.manage'] },
      { workspaceId },
    ])
      expect((await app.request(request({ ...body, ...extra }))).status).toBe(
        400,
      );
    expect(applyDirect).not.toHaveBeenCalled();
    const response = await app.request(request(body));
    expect(response.status).toBe(200);
    expect(applyDirect).toHaveBeenCalledWith({
      ...body,
      workspaceId,
      actor,
      source: { kind: 'admin' },
    });
    expect(resolveActor).toHaveBeenCalledTimes(5);
  });
  it('hides workspaces when membership is absent and re-resolves current permissions for every request', async () => {
    const tenancy = {
      // HTTP unit fixture: the real journal transaction is covered by tenancy/audit.test.ts.
      withWorkspace: vi.fn().mockResolvedValue(undefined),
    };
    const handler = vi.fn(() => Promise.resolve({}));
    const command = defineCommand({
      name: 'probe.create_item',
      permission: 'probe.manage',
      input: z.object({}),
      output: z.object({}),
      sources: ['admin'],
      visibility: 'public',
      risk: 'write',
      agent: 'propose',
      inverse: { kind: 'none', reason: 'probe.no_inverse' },
      emits: [],
      handler,
    });
    const resolveActor = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ ...actor, permissions: new Set() });
    const app = workspaceCommandRoutes({
      bus: new CommandBus({ tenancy, commands: () => [command] }),
      resolveActor,
    });
    expect((await app.request(request(body))).status).toBe(404);
    expect(tenancy.withWorkspace).not.toHaveBeenCalled();
    const forbidden = await app.request(request(body));
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({
      code: 'workspace.forbidden',
    });
    // AC6: denied authorization now persists rejected metadata independently.
    expect(tenancy.withWorkspace).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
  });
  it('denies account and agent application through the shared endpoint', async () => {
    const tenancy = {
      // HTTP unit fixture: the real journal transaction is covered by tenancy/audit.test.ts.
      withWorkspace: vi.fn().mockResolvedValue(undefined),
    };
    const handler = vi.fn(() => Promise.resolve({}));
    const account = defineCommand({
      name: 'identity.create_workspace',
      permission: 'account',
      input: z.object({}),
      output: z.object({}),
      sources: ['admin'],
      visibility: 'public',
      risk: 'write',
      agent: 'forbidden',
      inverse: { kind: 'none', reason: 'probe.no_inverse' },
      emits: [],
      handler,
    });
    const bus = new CommandBus({ tenancy, commands: () => [account] });
    const resolveActor = vi
      .fn()
      .mockResolvedValueOnce(actor)
      .mockResolvedValue({
        ...actor,
        via: {
          kind: 'agent',
          agentRunId: workspaceId,
          conversationId: workspaceId,
        },
      });
    const app = workspaceCommandRoutes({ bus, resolveActor });
    expect(
      (
        await app.request(
          request({ ...body, commands: [{ name: account.name, input: {} }] }),
        )
      ).status,
    ).toBe(403);
    const agent = await app.request(request(body));
    expect(agent.status).toBe(403);
    expect(await agent.json()).toMatchObject({
      code: 'command.agent_cannot_apply',
    });
    expect(tenancy.withWorkspace).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
  });
  it('returns the replay header and distinct conflict status without internal details', async () => {
    const applyDirect = vi
      .fn<
        (batch: CommandBatch) => ReturnType<CommandBus<unknown>['applyDirect']>
      >()
      .mockResolvedValueOnce({
        status: 'applied',
        runId: workspaceId,
        outputs: [],
        replayed: true,
      })
      .mockResolvedValueOnce({
        status: 'rejected',
        code: 'command.idempotency_conflict',
      })
      .mockResolvedValueOnce({
        status: 'failed',
        code: 'command.failed',
        traceId: workspaceId,
      });
    const app = workspaceCommandRoutes({
      bus: { applyDirect },
      resolveActor: () => Promise.resolve(actor),
    });
    expect(
      (await app.request(request(body))).headers.get('Idempotent-Replay'),
    ).toBe('true');
    expect((await app.request(request(body))).status).toBe(409);
    expect((await app.request(request(body))).status).toBe(500);
  });
});
