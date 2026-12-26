// Inverse commands (ADR-002 §8): internal, only reachable from an approved undo
// batch. They take identifiers and read the values from contacts.contact_snapshot.
import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  contactEntity,
  contactsCommandNames,
  contactsEventNames,
  contactsPermissions,
  contactsRejections,
  restoreContactInput,
  restoreContactOutput,
  revertContactCreationInput,
  revertContactCreationOutput,
  type RestoreContactInput,
  type RestoreContactOutput,
  type RevertContactCreationInput,
  type RevertContactCreationOutput,
} from '../contract.js';
import {
  assertPhoneAvailable,
  contactRef,
  lockContact,
  saveSnapshot,
} from './shared.js';

export const restoreContact = defineCommand<
  RestoreContactInput,
  RestoreContactOutput,
  DB
>({
  name: contactsCommandNames.restore,
  permission: contactsPermissions.edit,
  input: restoreContactInput,
  output: restoreContactOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [contactsEventNames.created, contactsEventNames.updated],
  audit: {
    input: ['contactId', 'snapshotId'],
    output: ['contactId', 'snapshotId', 'recreated'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) =>
      output.recreated || !output.snapshotId
        ? [
            {
              name: contactsCommandNames.revertCreation,
              input: { contactId: output.contactId },
            },
          ]
        : [
            {
              name: contactsCommandNames.restore,
              input: {
                contactId: output.contactId,
                snapshotId: output.snapshotId,
              },
            },
          ],
  },
  async handler(ctx, input) {
    const snapshot = await ctx.db
      .selectFrom('contacts.contact_snapshot')
      .selectAll()
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.snapshotId)
      .where('contact_id', '=', input.contactId)
      .executeTakeFirst();
    if (!snapshot)
      return ctx.reject(contactsRejections.snapshotNotFound, ['snapshotId']);
    const current = await lockContact(ctx, input.contactId);
    if (snapshot.phone && snapshot.phone !== current?.phone)
      await assertPhoneAvailable(ctx, snapshot.phone, input.contactId);
    // ADR-025 §3.6: Relation ids the undo would link again are checked again.
    if (Object.keys(snapshot.custom ?? {}).length)
      await (
        await ctx.customFields(contactEntity)
      ).validateRestore(current?.custom ?? {}, snapshot.custom);
    const values = {
      name: snapshot.name,
      phone: snapshot.phone,
      email: snapshot.email,
      note: snapshot.note,
      custom: JSON.stringify(snapshot.custom),
    };
    if (!current) {
      // Undoing an undone creation: bring the contact back under the same ID.
      await ctx.db
        .insertInto('contacts.contact')
        .values({
          workspace_id: ctx.workspaceId,
          id: input.contactId,
          ...values,
          revision: snapshot.revision + 1,
          created_at: snapshot.contact_created_at,
          updated_at: ctx.now(),
        })
        .execute();
      ctx.emit(
        contactsEventNames.created,
        { contactId: input.contactId },
        contactRef(input.contactId),
      );
      return { contactId: input.contactId, snapshotId: null, recreated: true };
    }
    const snapshotId = await saveSnapshot(ctx, current);
    await ctx.db
      .updateTable('contacts.contact')
      .set({ ...values, revision: current.revision + 1, updated_at: ctx.now() })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(
      contactsEventNames.updated,
      { contactId: current.id },
      contactRef(current.id),
    );
    return { contactId: current.id, snapshotId, recreated: false };
  },
});

export const revertContactCreation = defineCommand<
  RevertContactCreationInput,
  RevertContactCreationOutput,
  DB
>({
  name: contactsCommandNames.revertCreation,
  permission: contactsPermissions.edit,
  input: revertContactCreationInput,
  output: revertContactCreationOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [contactsEventNames.removed],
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
    const referencedBy = await ctx.references({
      table: 'contacts.contact',
      id: current.id,
    });
    if (referencedBy.length)
      return ctx.reject(contactsRejections.contactInUse, undefined, {
        referencedBy,
      });
    const snapshotId = await saveSnapshot(ctx, current);
    await ctx.db
      .deleteFrom('contacts.contact')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(
      contactsEventNames.removed,
      { contactId: current.id },
      contactRef(current.id),
    );
    return { contactId: current.id, snapshotId };
  },
});
