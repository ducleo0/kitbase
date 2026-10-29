import type { PermissionDeclaration } from '../../sdk/src/index.js';
import { commandPermissions } from '../command/permissions.js';
import { platformPermissions } from '../registry/permissions.js';
export type {
  PermissionGrant,
  PermissionDeclaration,
} from '../../sdk/src/index.js';
export const identityPermissions: readonly PermissionDeclaration[] = [
  {
    key: 'identity.view_workspace',
    grant: 'all_members',
    labelKey: 'permissions.identity.view_workspace',
  },
  {
    key: 'identity.view_members',
    grant: 'all_members',
    labelKey: 'permissions.identity.view_members',
  },
  {
    key: 'identity.manage_workspace',
    grant: 'owner_only',
    labelKey: 'permissions.identity.manage_workspace',
  },
  {
    key: 'identity.manage_members',
    grant: 'owner_only',
    labelKey: 'permissions.identity.manage_members',
  },
];
// Compatibility facade: each namespace has one canonical declaration source.
export const corePermissions: readonly PermissionDeclaration[] = [
  ...commandPermissions,
  ...identityPermissions,
  ...platformPermissions,
];
export function resolvePermissions(input: {
  role: 'owner' | 'staff';
  declared?: readonly PermissionDeclaration[];
  kitStaffGrants?: readonly string[];
}): Set<string> {
  return new Set(
    (input.declared ?? corePermissions)
      .filter(
        (permission) =>
          input.role === 'owner' ||
          permission.grant === 'all_members' ||
          ((permission.grant ?? 'kit') === 'kit' &&
            input.kitStaffGrants?.includes(permission.key)),
      )
      .map((permission) => permission.key),
  );
}
