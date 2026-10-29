import { expect, it } from 'vitest';
import { corePermissions, resolvePermissions } from './permissions.js';
it('gives owners core permissions and staff all-member or kit-granted permissions', () => {
  expect(resolvePermissions({ role: 'owner' }).size).toBe(6);
  expect(
    resolvePermissions({ role: 'owner' }).has('platform.manage_modules'),
  ).toBe(true);
  expect(
    resolvePermissions({
      role: 'staff',
      kitStaffGrants: ['platform.manage_modules'],
    }).has('platform.manage_modules'),
  ).toBe(false);
  expect([
    ...resolvePermissions({
      role: 'staff',
      kitStaffGrants: corePermissions.map((p) => p.key),
    }),
  ]).toEqual([
    'commands.view_history',
    'identity.view_workspace',
    'identity.view_members',
  ]);
  expect(
    resolvePermissions({ role: 'staff' }).has('commands.view_history'),
  ).toBe(false);
  expect(
    resolvePermissions({
      role: 'staff',
      declared: [{ key: 'probe.read', labelKey: 'probe', grant: 'kit' }],
      kitStaffGrants: ['probe.read'],
    }).has('probe.read'),
  ).toBe(true);
});
