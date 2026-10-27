export type PermissionGrant = 'kit' | 'owner_only' | 'all_members';
export interface PermissionDeclaration {
  key: string;
  grant?: PermissionGrant;
  labelKey: string;
}
export const corePermissions: readonly PermissionDeclaration[] = [
  {
    key: 'identity.view_workspace',
    grant: 'all_members',
    labelKey: 'workspace.switcher.label',
  },
  {
    key: 'identity.view_members',
    grant: 'all_members',
    labelKey: 'members.title',
  },
  {
    key: 'identity.manage_workspace',
    grant: 'owner_only',
    labelKey: 'workspace.settings.title',
  },
  {
    key: 'identity.manage_members',
    grant: 'owner_only',
    labelKey: 'members.title',
  },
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
