// Composition root for the product build (ADR-005 §6, ADR-016 §1): the only
// place that names concrete modules. Platform receives them as data.
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';
import {
  contactsCommands,
  contactsEvents,
  contactsManifest,
  contactsMigrations,
} from '../../../packages/modules/contacts/src/manifest.js';

export const productModules = [contactsManifest] as const;

export const productModuleMigrations = [
  { manifest: contactsManifest, directory: contactsMigrations },
];

export const productCommands = [...contactsCommands];

export const productEvents = [...contactsEvents];

export function createProductRegistry() {
  return createModuleRegistry([...platformModules, ...productModules]);
}
