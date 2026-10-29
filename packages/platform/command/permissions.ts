import type { PermissionDeclaration } from '../../sdk/src/permission.js';

export const commandPermissions: readonly PermissionDeclaration[] = [
  {
    key: 'commands.view_history',
    grant: 'kit',
    labelKey: 'commands.history.title',
  },
];
