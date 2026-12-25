import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  contactEntity,
  contactsCommandNames,
  contactsEventNames,
  contactsPermissions,
  contactsRejections,
  updateContactInput,
  updateContactOutput,
  type UpdateContactInput,
  type UpdateContactOutput,
} from '../contract.js';
import {
  assertPhoneAvailable,
  contactRef,
  lockContact,
  saveSnapshot,
} from './shared.js';

export const updateContact = defineCommand<
  UpdateContactInput,
  UpdateContactOutput,
  DB
>({
  name: contactsCommandNames.update,
  permission: contactsPermissions.edit,
  input: updateContactInput,
  output: updateContactOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [contactsEventNames.updated],
  audit: { input: ['contactId'], output: ['contactId', 'snapshotId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: contactsCommandNames.restore,
        input: { contactId: output.contactId, snapshotId: output.snapshotId },
      },
    ],
  },
  async handler(ctx, input) {
    const current = await lockContact(ctx, input.contactId);
    if (!current)
      return ctx.reject(contactsRejections.contactNotFound, ['contactId']);
    const phone = input.phone === undefined ? current.phone : input.phone;
    if (phone && phone !== current.phone)
      await assertPhoneAvailable(ctx, phone, current.id);
    // ADR-021 §4: only sent keys change; archived fields' values stay.
    const custom =
      input.custom === undefined
        ? current.custom
        : (await ctx.customFields(contactEntity)).write(
            current.custom,
            input.custom,
          );
    const snapshotId = await saveSnapshot(ctx, current);
    await ctx.db
      .updateTable('contacts.contact')
      .set({
        name: input.name ?? current.name,
        phone,
        email: input.email === undefined ? current.email : input.email,
        note: input.note === undefined ? current.note : input.note,
        custom: JSON.stringify(custom),
        revision: current.revision + 1,
        updated_at: ctx.now(),
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(
      contactsEventNames.updated,
      { contactId: current.id },
      contactRef(current.id),
    );
    return { contactId: current.id, snapshotId };
  },
});
