import { defineKit } from '../../sdk/src/kit.js';
import { catalogPermissions } from '../../modules/catalog/src/contract.js';
import { inventoryPermissions } from '../../modules/inventory/src/contract.js';
import { contactsPermissions } from '../../modules/contacts/src/contract.js';
import { tasksPermissions } from '../../modules/tasks/src/contract.js';

// K01 "Quản lý bán hàng": data only (C02). Each later K01 story that merges a
// module adds it here with its version range, staff grants and configuration,
// and bumps the kit version (CHANGELOG.md). Module order follows the K01 flow:
// products, stock, contacts, tasks (orders and cash modules join later).
export const salesKit = defineKit({
  id: 'sales',
  version: '1.1.0',
  modules: {
    // catalog ^1.2.0: inventory reads variants through catalog.resolve_variants.
    catalog: '^1.2.0',
    inventory: '^1.0.0',
    contacts: '^1.0.0',
    tasks: '^4.0.0',
  },
  config: {
    // Brief K01: default low-stock threshold is 3.
    inventory: { lowThreshold: 3 },
  },
  roles: {
    // Brief K01 "Quyền mặc định": staff see products, stock and available
    // numbers, never edit products or see cost, never adjust stock; contacts
    // and tasks as in the starter kit.
    staff: [
      catalogPermissions.view,
      inventoryPermissions.view,
      contactsPermissions.view,
      contactsPermissions.edit,
      tasksPermissions.view,
      tasksPermissions.edit,
    ],
  },
});
