import {
  defineCollectionQuery,
  defineQuery,
  type CommandContext,
} from '@kitbase/sdk';
import type { DB } from './database.js';
export const listContacts = defineCollectionQuery({
  name: 'contacts.list_contacts',
  entity: 'contacts.contact',
  permission: 'contacts.view_contacts',
  fields: ['name'],
});

export const searchContacts = defineCollectionQuery({
  name: 'contacts.search_contacts',
  entity: 'contacts.contact',
  permission: 'contacts.view_contacts',
  fields: ['name', 'phone', 'email', 'note', 'created_at', 'updated_at'],
  // Text sorts use the Vietnamese ICU collation (ADR-024 §3, C05-S16).
  sorts: ['name', 'updated_at'],
  defaultSort: { field: 'updated_at', dir: 'desc' },
  search: true,
});
import {
  contactsPermissions,
  contactsQueryNames,
  resolveContactsInput,
  resolveContactsOutput,
} from './contract.js';

export const resolveContacts = defineQuery({
  name: contactsQueryNames.resolve,
  permission: contactsPermissions.view,
  input: resolveContactsInput,
  output: resolveContactsOutput,
  async handler(
    ctx: Pick<CommandContext<DB>, 'actor' | 'db' | 'workspaceId'>,
    input,
  ) {
    return {
      items: await ctx.db
        .selectFrom('contacts.contact')
        .select(['id', 'name', 'phone'])
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', 'in', input.ids)
        .orderBy('id')
        .execute(),
    };
  },
});
