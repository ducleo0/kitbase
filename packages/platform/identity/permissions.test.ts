import { expect, it } from 'vitest';
import { corePermissions, resolvePermissions } from './permissions.js';
it('gives owners every core permission and staff only all-member permissions', () => {
  expect(resolvePermissions({ role: 'owner' }).size).toBe(4);
  expect([
    ...resolvePermissions({
      role: 'staff',
      kitStaffGrants: corePermissions.map((p) => p.key),
    }),
  ]).toEqual(['identity.view_workspace', 'identity.view_members']);
  expect(
    resolvePermissions({
      role: 'staff',
      declared: [{ key: 'probe.read', labelKey: 'probe', grant: 'kit' }],
      kitStaffGrants: ['probe.read'],
    }).has('probe.read'),
  ).toBe(true);
});
