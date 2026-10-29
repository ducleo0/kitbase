import type { PermissionDeclaration } from '../../sdk/src/index.js';

export const platformPermissions: readonly PermissionDeclaration[] = [
  {
    key: 'platform.manage_modules',
    grant: 'owner_only',
    labelKey: 'nav.settings',
  },
];
