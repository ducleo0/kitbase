import { defineModule } from '@kitbase/sdk';
import { resolveContacts, listContacts, searchContacts } from './queries.js';
import {
  contactAggregateType,
  contactEventPayload,
  contactsCommandNames,
  contactsEventNames,
  contactsPermissions,
  contactsQueryNames,
} from './contract.js';
import { createContact } from './commands/create-contact.js';
import { updateContact } from './commands/update-contact.js';
import { ensureContact } from './commands/ensure-contact.js';
import { restoreContact, revertContactCreation } from './commands/undo.js';

const personal = { pii: true } as const;
// Generated admin screens (C05 contract, ADR-019); no screen code in the module.
const formBindings = {
  name: 'name',
  phone: 'phone',
  email: 'email',
  note: 'note',
};
const view = {
  entity: 'contacts.contact',
  permission: contactsPermissions.view,
  query: searchContacts.name,
} as const;
const editable = {
  entity: 'contacts.contact',
  permission: contactsPermissions.edit,
} as const;

export const contactsManifest = defineModule({
  id: 'contacts',
  version: '1.10.0',
  labelKey: 'contacts.module.label',
  dependsOn: {},
  permissions: [
    {
      key: contactsPermissions.view,
      labelKey: 'permissions.contacts.view',
    },
    {
      key: contactsPermissions.edit,
      labelKey: 'permissions.contacts.edit',
    },
  ],
  tables: {
    contact: {
      titleField: 'name',
      labelKey: 'contacts.module.label',
      aggregateRoot: true,
      // ADR-021 §3: workspaces may add their own fields (C16).
      custom: true,
      // ADR-025 §3.1: Relation fields may link to a contact (C16-S04).
      relationTarget: { resolve: contactsQueryNames.resolve },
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
        updated_at: {
          kind: 'datetime',
          labelKey: 'admin.updated_at',
          readOnly: true,
        },
      },
    },
    contact_snapshot: {
      labelKey: 'contacts.module.label',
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
    ensureContact,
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
  admin: {
    icon: 'contact-round',
    views: [
      { ...view, kind: 'list', columns: ['name', 'phone', 'email'] },
      { ...view, kind: 'detail', columns: ['name', 'phone', 'email', 'note'] },
      {
        ...editable,
        kind: 'form',
        command: contactsCommandNames.create,
        fields: Object.keys(formBindings),
        form: {
          mode: 'create',
          bindings: formBindings,
          idOutput: 'contactId',
        },
      },
      {
        ...editable,
        query: searchContacts.name,
        kind: 'form',
        command: contactsCommandNames.update,
        fields: Object.keys(formBindings),
        form: {
          mode: 'edit',
          bindings: formBindings,
          idInput: 'contactId',
          idOutput: 'contactId',
        },
      },
    ],
    // Resolves the contact holding a duplicate phone and feeds the picker.
    referenceQueries: { 'contacts.contact': searchContacts.name },
  },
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
  ensureContact,
] as const;
export const contactsEvents = contactsManifest.events;
