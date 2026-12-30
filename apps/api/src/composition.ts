// Composition root for the product build (ADR-005 §6, ADR-016 §1): the only
// place that names concrete modules. Platform receives them as data.
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';
import { starterKit } from '../../../packages/kits/starter/manifest.js';
import { salesKit } from '../../../packages/kits/sales/manifest.js';
import {
  contactsCommands,
  contactsEvents,
  contactsManifest,
  contactsMigrations,
} from '../../../packages/modules/contacts/src/manifest.js';

import {
  tasksCommands,
  tasksEvents,
  tasksManifest,
  tasksMigrations,
} from '../../../packages/modules/tasks/src/manifest.js';
import {
  catalogCommands,
  catalogEvents,
  catalogManifest,
  catalogMigrations,
} from '../../../packages/modules/catalog/src/manifest.js';
import {
  inventoryCommands,
  inventoryEvents,
  inventoryManifest,
  inventoryMigrations,
} from '../../../packages/modules/inventory/src/manifest.js';
import {
  ordersCommands,
  ordersEvents,
  ordersManifest,
  ordersMigrations,
} from '../../../packages/modules/orders/src/manifest.js';

export const productModules = [
  contactsManifest,
  tasksManifest,
  catalogManifest,
  inventoryManifest,
  ordersManifest,
] as const;

export const productModuleMigrations = [
  { manifest: contactsManifest, directory: contactsMigrations },
  { manifest: tasksManifest, directory: tasksMigrations },
  { manifest: catalogManifest, directory: catalogMigrations },
  { manifest: inventoryManifest, directory: inventoryMigrations },
  { manifest: ordersManifest, directory: ordersMigrations },
];

export const productCommands = [
  ...contactsCommands,
  ...tasksCommands,
  ...catalogCommands,
  ...inventoryCommands,
  ...ordersCommands,
];

export const productEvents = [
  ...contactsEvents,
  ...tasksEvents,
  ...catalogEvents,
  ...inventoryEvents,
  ...ordersEvents,
];

// Existing snapshots retain their original label keys. Resolve their approved
// copy aliases at the product boundary without changing immutable manifests.
export const productApplicationLabels: Readonly<Record<string, string>> = {
  'modules.contacts': 'contacts.module.label',
  'permissions.contacts.view_contacts': 'permissions.contacts.view',
  'permissions.contacts.edit_contacts': 'permissions.contacts.edit',
};

export function createProductRegistry() {
  return createModuleRegistry(
    [...platformModules, ...productModules],
    [starterKit, salesKit],
  );
}
