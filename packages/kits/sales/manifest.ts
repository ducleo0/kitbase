import { defineKit } from '../../sdk/src/kit.js';
import { catalogPermissions } from '../../modules/catalog/src/contract.js';
import { inventoryPermissions } from '../../modules/inventory/src/contract.js';
import { contactsPermissions } from '../../modules/contacts/src/contract.js';
import { tasksPermissions } from '../../modules/tasks/src/contract.js';
import { ordersPermissions } from '../../modules/orders/src/contract.js';

// K01 "Quản lý bán hàng": data only (C02). Each later K01 story that merges a
// module adds it here with its version range, staff grants and configuration,
// and bumps the kit version (CHANGELOG.md). Module order follows the K01 flow:
// orders, products, stock, contacts, tasks (later modules join in flow order).
export const salesKit = defineKit({
  id: 'sales',
  version: '1.3.0',
  modules: {
    // K01-S06: orders first on the sidebar; catalog ^1.3.0 supplies the
    // sellable variant pick query; inventory ^1.0.0 supplies available counts.
    orders: '^2.0.0',
    catalog: '^1.3.0',
    inventory: '^1.0.0',
    contacts: '^1.0.0',
    tasks: '^4.0.0',
  },
  config: {
    // Brief K01: default low-stock threshold is 3.
    inventory: { lowThreshold: 3 },
    // Brief K01: order code prefix "DH" (e.g. DH000001).
    orders: { codePrefix: 'DH' },
  },
  roles: {
    // Brief K01 "Quyền mặc định": staff create and edit orders, see products,
    // stock and available numbers, never edit products or see cost, never
    // adjust stock; contacts and tasks as in the starter kit.
    staff: [
      ordersPermissions.view,
      ordersPermissions.edit,
      catalogPermissions.view,
      inventoryPermissions.view,
      contactsPermissions.view,
      contactsPermissions.edit,
      tasksPermissions.view,
      tasksPermissions.edit,
    ],
  },
});
