import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  contactEntity,
  contactsCommandNames,
  contactsEventNames,
  contactsPermissions,
  createContactInput,
  createContactOutput,
  type CreateContactInput,
  type CreateContactOutput,
} from '../contract.js';
import { assertPhoneAvailable, contactRef } from './shared.js';

export const createContact = defineCommand<
  CreateContactInput,
  CreateContactOutput,
  DB
>({
  name: contactsCommandNames.create,
  permission: contactsPermissions.edit,
  input: createContactInput,
  output: createContactOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [contactsEventNames.created],
  // Name, phone, email and note stay out of the journal (rule 6).
  audit: { output: ['contactId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: contactsCommandNames.revertCreation,
        input: { contactId: output.contactId },
      },
    ],
  },
  async handler(ctx, input) {
    const contactId = ctx.newId();
    if (input.phone) await assertPhoneAvailable(ctx, input.phone, contactId);
    const custom =
      input.custom === undefined
        ? {}
        : await (await ctx.customFields(contactEntity)).write({}, input.custom);
    const now = ctx.now();
    await ctx.db
      .insertInto('contacts.contact')
      .values({
        workspace_id: ctx.workspaceId,
        id: contactId,
        name: input.name,
        phone: input.phone,
        email: input.email,
        note: input.note,
        custom: JSON.stringify(custom),
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    ctx.emit(contactsEventNames.created, { contactId }, contactRef(contactId));
    return { contactId };
  },
});
