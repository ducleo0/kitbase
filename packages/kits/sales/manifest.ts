import { defineKit } from '../../sdk/src/kit.js';
import { catalogPermissions } from '../../modules/catalog/src/contract.js';
import { contactsPermissions } from '../../modules/contacts/src/contract.js';
import { tasksPermissions } from '../../modules/tasks/src/contract.js';

// K01 "Quản lý bán hàng": data only (C02). Each later K01 story that merges a
// module adds it here with its version range, staff grants and configuration,
// and bumps the kit version (CHANGELOG.md). Module order follows the K01 flow.
export const salesKit = defineKit({
  id: 'sales',
  version: '1.0.0',
  modules: { catalog: '^1.0.0', contacts: '^1.0.0', tasks: '^4.0.0' },
  roles: {
    // Brief K01 "Quyền mặc định": staff see products and prices, never edit
    // them or see cost; contacts and tasks as in the starter kit.
    staff: [
      catalogPermissions.view,
      contactsPermissions.view,
      contactsPermissions.edit,
      tasksPermissions.view,
      tasksPermissions.edit,
    ],
  },
});
