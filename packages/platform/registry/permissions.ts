import type { PermissionDeclaration } from '../../sdk/src/index.js';

export const platformPermissions: readonly PermissionDeclaration[] = [
  {
    key: 'platform.manage_modules',
    grant: 'owner_only',
    labelKey: 'nav.settings',
  },
  {
    // ADR-021 §6: changes the shared data structure; kits cannot grant it.
    key: 'platform.manage_custom_fields',
    grant: 'owner_only',
    labelKey: 'admin.fields_manage',
  },
];
