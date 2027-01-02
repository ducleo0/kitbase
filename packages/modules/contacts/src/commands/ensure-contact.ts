import { defineCommand } from '@kitbase/sdk';
import type { DB } from '../database.js';
import {
  contactsCommandNames,
  contactsEventNames,
  contactsPermissions,
  ensureContactInput,
  ensureContactOutput,
  type EnsureContactInput,
  type EnsureContactOutput,
} from '../contract.js';
import { contactRef, lockPhone } from './shared.js';

// K01-S07 (ADR-026 §3.4): internal caller command that finds or creates a
// contact by phone for another module's command. The caller owns the inverse.
export const ensureContact = defineCommand<
  EnsureContactInput,
  EnsureContactOutput,
  DB
>({
  name: contactsCommandNames.ensure,
  permission: contactsPermissions.edit,
  input: ensureContactInput,
  output: ensureContactOutput,
  sources: ['admin', 'agent'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [contactsEventNames.created],
  // Name and phone stay out of the journal (rule 6).
  audit: { output: ['contactId', 'created'] },
  inverse: { kind: 'caller' },
  async handler(ctx, input) {
    await lockPhone(ctx, input.phone);
    const holder = await ctx.db
      .selectFrom('contacts.contact')
      .select('id')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('phone', '=', input.phone)
      .orderBy('id')
      .executeTakeFirst();
    if (holder) return { contactId: holder.id, created: false };
    const contactId = ctx.newId();
    const now = ctx.now();
    await ctx.db
      .insertInto('contacts.contact')
      .values({
        workspace_id: ctx.workspaceId,
        id: contactId,
        name: input.name,
        phone: input.phone,
        email: null,
        note: null,
        custom: JSON.stringify({}),
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    ctx.emit(contactsEventNames.created, { contactId }, contactRef(contactId));
    return { contactId, created: true };
  },
});
