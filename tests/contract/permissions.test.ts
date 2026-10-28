import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  validatePermissionManifest,
  type CommandDef,
  type PermissionDeclaration,
} from '../../packages/sdk/src/index.js';
import { defineQuery } from '../../packages/platform/query/index.js';
import {
  corePermissions,
  resolvePermissions,
} from '../../packages/platform/identity/permissions.js';
import { workspaceCommands } from '../../packages/platform/identity/commands/workspaces.js';
import {
  getAccountOverview,
  getWorkspaceContext,
  listMembers,
} from '../../packages/platform/identity/workspaces.js';

const identity = {
  id: 'identity',
  platform: true,
  permissions: corePermissions.filter((permission) =>
    permission.key.startsWith('identity.'),
  ),
  commands: workspaceCommands,
  queries: [getAccountOverview, getWorkspaceContext, listMembers],
};
const modulePermissions: PermissionDeclaration[] = [
  { key: 'probe.read', labelKey: 'probe.read' },
  { key: 'probe.manage', labelKey: 'probe.manage', grant: 'owner_only' },
];
const module = {
  id: 'probe',
  permissions: modulePermissions,
  commands: [],
  queries: [{ name: 'probe.list', permission: 'probe.read' }],
};

describe('S07 permission contracts', () => {
  it('AC1 validates every registered identity command and query', () => {
    expectTypeOf<CommandDef<unknown, unknown, unknown>>().toExtend<{
      permission: string;
    }>();
    expectTypeOf<Parameters<typeof defineQuery>[0]>().toExtend<{
      permission: string;
    }>();
    expect(() => {
      validatePermissionManifest(identity);
      validatePermissionManifest({
        id: 'commands',
        platform: true,
        permissions: corePermissions.filter((permission) =>
          permission.key.startsWith('commands.'),
        ),
        commands: [],
        queries: [],
      });
    }).not.toThrow();
    for (const definition of [...identity.commands, ...identity.queries]) {
      const missing = Object.fromEntries(
        Object.entries(definition).filter(([key]) => key !== 'permission'),
      );
      expect(() => {
        validatePermissionManifest({ ...identity, queries: [missing] });
      }).toThrow();
    }
  });
  it('rejects unknown, foreign and restricted account permissions and identity agent tools', () => {
    for (const permission of ['probe.missing', 'other.read', 'account']) {
      expect(() => {
        validatePermissionManifest({
          ...module,
          queries: [{ name: 'probe.list', permission }],
        });
      }).toThrow();
    }
    expect(() => {
      validatePermissionManifest({
        ...identity,
        commands: [
          {
            name: 'identity.rename_workspace',
            permission: 'identity.manage_workspace',
            agent: 'propose',
          },
        ],
      });
    }).toThrow();
    expect(() => {
      validatePermissionManifest({
        ...module,
        queries: [{ name: 'probe.public', permission: 'public' }],
      });
    }).not.toThrow();
  });
  it('forbids all_members in modules and kit grants of owner_only or unknown keys', () => {
    expect(() => {
      validatePermissionManifest({
        ...module,
        permissions: [{ ...modulePermissions[0], grant: 'all_members' }],
      });
    }).toThrow();
    for (const staffGrants of [['probe.manage'], ['probe.unknown']]) {
      expect(() => {
        validatePermissionManifest(module, { staffGrants });
      }).toThrow();
    }
    expect(() => {
      validatePermissionManifest(module, { staffGrants: ['probe.read'] });
    }).not.toThrow();
  });
  it('AC2/3 owner gets all declarations; staff gets only core and kit grants', () => {
    const declared = [...corePermissions, ...modulePermissions];
    expect([...resolvePermissions({ role: 'owner', declared })]).toEqual(
      declared.map((p) => p.key),
    );
    expect([
      ...resolvePermissions({
        role: 'staff',
        declared,
        kitStaffGrants: declared.map((p) => p.key).concat('unknown.key'),
      }),
    ]).toEqual([
      'commands.view_history',
      'identity.view_workspace',
      'identity.view_members',
      'probe.read',
    ]);
    expect([...resolvePermissions({ role: 'staff', declared })]).toEqual([
      'identity.view_workspace',
      'identity.view_members',
    ]);
  });
  it('AC1/5 query requires a valid permission and checks before parsing or running', async () => {
    let calls = 0;
    const definition = {
      name: 'probe.private',
      permission: 'probe.manage',
      input: z.object({}),
      output: z.boolean(),
      handler: () => {
        calls++;
        return Promise.resolve(true);
      },
    };
    const query = defineQuery(definition);
    const actor = {
      kind: 'user' as const,
      accountId: crypto.randomUUID(),
      role: 'staff' as const,
      permissions: new Set<string>(),
    };
    await expect(query.execute({ actor }, null)).rejects.toThrow(
      'workspace.forbidden',
    );
    expect(calls).toBe(0);
    await expect(
      query.execute(
        { actor: { ...actor, permissions: new Set(['probe.manage']) } },
        {},
      ),
    ).resolves.toBe(true);
    expect(calls).toBe(1);
    definition.permission = 'public';
    await expect(
      query.execute({ actor: { kind: 'customer' } }, {}),
    ).rejects.toThrow('workspace.forbidden');
    const missing = Object.fromEntries(
      Object.entries(definition).filter(([key]) => key !== 'permission'),
    );
    expect(() => defineQuery(missing as typeof definition)).toThrow();
    expect(() =>
      defineQuery({ ...definition, permission: 'invalid' }),
    ).toThrow();
    expect(() =>
      defineQuery({ ...definition, permission: 'account' }),
    ).toThrow();
  });
});
