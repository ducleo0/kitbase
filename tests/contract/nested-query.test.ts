// K01-P6 (ADR-018 A3, ADR-026 §6.8 A): `query(name, input)` in the context
// of a module's own query. Only active modules are found, the viewer's
// permission applies, and nesting stops after a few levels.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Transaction } from 'kysely';
import { defineQuery } from '../../packages/sdk/src/index.js';
import type { NestedQuery } from '../../packages/sdk/src/query.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import type { CommandActor } from '../../packages/sdk/src/command.js';
import {
  nestedQuery,
  nestedQueryDepth,
} from '../../packages/platform/query/nested.js';

const echo = defineQuery({
  name: 'aux_sample.echo',
  permission: 'aux_sample.stock',
  input: z.strictObject({ n: z.number().int() }),
  output: z.object({ n: z.number().int(), workspaceId: z.string() }),
  handler: (context: { actor: CommandActor; workspaceId: string }, input) =>
    Promise.resolve({ n: input.n, workspaceId: context.workspaceId }),
});
// Reads itself again through its own context until the depth stops it.
const loop = defineQuery({
  name: 'aux_sample.loop',
  permission: 'aux_sample.stock',
  input: z.strictObject({}),
  output: z.object({ depth: z.number().int() }),
  async handler(context: { actor: CommandActor; query: NestedQuery }) {
    try {
      const inner = z
        .object({ depth: z.number().int() })
        .parse(await context.query('aux_sample.loop', {}));
      return { depth: inner.depth + 1 };
    } catch (error) {
      if (error instanceof Error && error.message === 'query.unavailable')
        return { depth: 0 };
      throw error;
    }
  },
});
const modules = [
  { id: 'aux_sample', queries: [echo, loop] },
] as unknown as ModuleManifest[];
const run = (permissions: string[], active = modules) =>
  nestedQuery({
    actor: {
      kind: 'user',
      accountId: '00000000-0000-4000-8000-000000000001',
      role: 'staff',
      permissions: new Set(permissions),
    },
    db: {} as Transaction<unknown>,
    workspaceId: 'w1',
    modules: active,
    collection: () => Promise.reject(new Error('not used')),
  });

describe('nestedQuery', () => {
  it('runs a query of an active module in the same workspace', async () => {
    await expect(
      run(['aux_sample.stock'])('aux_sample.echo', { n: 2 }),
    ).resolves.toEqual({ n: 2, workspaceId: 'w1' });
  });

  it('applies the permission of the viewer', async () => {
    await expect(run([])('aux_sample.echo', { n: 2 })).rejects.toThrow(
      'workspace.forbidden',
    );
  });

  it('finds no query of an inactive or unknown module', async () => {
    await expect(
      run(['aux_sample.stock'], [])('aux_sample.echo', { n: 2 }),
    ).rejects.toThrow('query.unavailable');
    await expect(
      run(['aux_sample.stock'])('aux_sample.gone', {}),
    ).rejects.toThrow('query.unavailable');
  });

  it('checks the input of the nested query', async () => {
    await expect(
      run(['aux_sample.stock'])('aux_sample.echo', { n: 'x' }),
    ).rejects.toBeInstanceOf(z.ZodError);
  });

  it(`stops after ${String(nestedQueryDepth)} levels`, async () => {
    await expect(
      run(['aux_sample.stock'])('aux_sample.loop', {}),
    ).resolves.toEqual({
      depth: nestedQueryDepth - 1,
    });
  });
});
