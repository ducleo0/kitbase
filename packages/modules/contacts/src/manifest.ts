import { defineModule } from '@kitbase/sdk';
import { resolveContacts, listContacts, searchContacts } from './queries.js';
import {
  contactAggregateType,
  contactEventPayload,
  contactsCommandNames,
  contactsEventNames,
  contactsPermissions,
} from './contract.js';
import { createContact } from './commands/create-contact.js';
import { updateContact } from './commands/update-contact.js';
import { restoreContact, revertContactCreation } from './commands/undo.js';

const personal = { pii: true } as const;

export const contactsManifest = defineModule({
  id: 'contacts',
  version: '1.2.0',
  labelKey: 'modules.contacts',
  dependsOn: {},
  permissions: [
    {
      key: contactsPermissions.view,
      labelKey: 'permissions.contacts.view_contacts',
    },
    {
      key: contactsPermissions.edit,
      labelKey: 'permissions.contacts.edit_contacts',
    },
  ],
  tables: {
    contact: {
      titleField: 'name',
      labelKey: 'contacts.entity.contact',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        name: {
          kind: 'text',
          labelKey: 'contacts.field.name',
          searchable: true,
          ...personal,
        },
        phone: {
          kind: 'phone',
          labelKey: 'contacts.field.phone',
          searchable: true,
          ...personal,
        },
        email: { kind: 'email', labelKey: 'contacts.field.email', ...personal },
        note: {
          kind: 'longtext',
          labelKey: 'contacts.field.note',
          ...personal,
        },
        revision: { kind: 'int', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
        updated_at: { kind: 'datetime', readOnly: true },
      },
    },
    contact_snapshot: {
      labelKey: 'contacts.entity.contact_snapshot',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        contact_id: { kind: 'id', readOnly: true },
        revision: { kind: 'int', readOnly: true },
        name: { kind: 'text', readOnly: true, ...personal },
        phone: { kind: 'phone', readOnly: true, ...personal },
        email: { kind: 'email', readOnly: true, ...personal },
        note: { kind: 'longtext', readOnly: true, ...personal },
        contact_created_at: { kind: 'datetime', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
  },
  commands: [
    createContact,
    updateContact,
    restoreContact,
    revertContactCreation,
  ],
  queries: [resolveContacts, listContacts, searchContacts],
  events: [
    {
      type: contactsEventNames.created,
      version: 1,
      aggregateType: contactAggregateType,
      payload: contactEventPayload,
    },
    {
      type: contactsEventNames.updated,
      version: 1,
      aggregateType: contactAggregateType,
      payload: contactEventPayload,
    },
    {
      type: contactsEventNames.removed,
      version: 1,
      aggregateType: contactAggregateType,
      payload: contactEventPayload,
    },
  ],
  migrations: '../migrations',
  agent: {
    tools: [
      { use: contactsCommandNames.create },
      { use: contactsCommandNames.update },
      { use: searchContacts.name },
    ],
  },
});

/** Composition roots pass this directory to the deploy-time migration runner. */
export const contactsMigrations = new URL('../migrations/', import.meta.url);

/** Command and event definitions for the composition root's CommandBus. */
export const contactsCommands = [
  createContact,
  updateContact,
  restoreContact,
  revertContactCreation,
] as const;
export const contactsEvents = contactsManifest.events;
