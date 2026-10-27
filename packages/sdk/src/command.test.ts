import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineCommand, type CommandDef } from './command.js';
const definition = (): CommandDef<
  { value: string },
  { value: string },
  Record<string, never>
> => ({
  name: 'probe.create_item',
  input: z.object({ value: z.string() }),
  output: z.object({ value: z.string() }),
  permission: 'probe.manage',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  inverse: { kind: 'none', reason: 'probe.no_inverse' },
  handler: (_ctx, input) => Promise.resolve(input),
});
describe('command declarations', () => {
  it('restricts PII history declarations to the three approved invitation commands', () => {
    expect(() =>
      defineCommand({
        ...definition(),
        audit: { input: ['email'], piiInput: ['email'] },
      }),
    ).toThrow('PII history');
  });
  it('requires all safety declarations at registration time', () => {
    for (const key of [
      'name',
      'input',
      'output',
      'permission',
      'sources',
      'visibility',
      'risk',
      'agent',
      'emits',
      'inverse',
      'handler',
    ]) {
      const def = Object.fromEntries(
        Object.entries(definition()).filter(([field]) => field !== key),
      );
      expect(() =>
        defineCommand(def as ReturnType<typeof definition>),
      ).toThrow();
    }
    expect(() => defineCommand({ ...definition(), sources: [] })).toThrow();
  });
  it('allows only the two platform account commands with the fixed policy', () => {
    expect(() =>
      defineCommand({ ...definition(), permission: 'account' }),
    ).toThrow();
    expect(() =>
      defineCommand({
        ...definition(),
        name: 'identity.create_workspace',
        permission: 'account',
        agent: 'forbidden',
      }),
    ).not.toThrow();
    expect(() =>
      defineCommand({
        ...definition(),
        name: 'identity.accept_invitation',
        permission: 'account',
        agent: 'forbidden',
        sources: ['admin', 'system'],
      }),
    ).toThrow();
    expect(() =>
      defineCommand({ ...definition(), name: 'identity.rename_workspace' }),
    ).toThrow();
  });
  it('requires external effect declarations and immutable policy arrays', () => {
    expect(() =>
      defineCommand({ ...definition(), risk: 'external' }),
    ).toThrow();
    const def = definition();
    const command = defineCommand(def);
    def.sources.push('agent');
    expect(command.sources).toEqual(['admin']);
    expect(Object.isFrozen(command)).toBe(true);
  });
});
