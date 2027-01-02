import { sql, type Selectable } from 'kysely';
import type { CommandContext } from '@kitbase/sdk';
import type { DB, ContactsContact } from '../database.js';
import { contactAggregateType, contactsRejections } from '../contract.js';

export type ContactsContext = CommandContext<DB>;
export type ContactRow = Selectable<ContactsContact>;

export const contactRef = (id: string) => ({
  type: contactAggregateType,
  id,
});

export async function lockContact(
  ctx: ContactsContext,
  contactId: string,
): Promise<ContactRow | undefined> {
  return ctx.db
    .selectFrom('contacts.contact')
    .selectAll()
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', contactId)
    .forUpdate()
    .executeTakeFirst();
}

/**
 * Transaction-scoped lock on a normalized phone within the workspace. It
 * serializes concurrent writers of the same number so the second one either
 * gets a rejection or reuses the existing contact instead of a unique violation.
 */
export async function lockPhone(
  ctx: ContactsContext,
  phone: string,
): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`contacts.phone:${ctx.workspaceId}:${phone}`}, 0))`.execute(
    ctx.db,
  );
}

/**
 * Rejects when another contact of this workspace already uses the phone. The
 * transaction-scoped lock serializes concurrent writers of the same number so
 * the second one gets a rejection instead of a unique-constraint failure.
 */
export async function assertPhoneAvailable(
  ctx: ContactsContext,
  phone: string,
  contactId: string,
): Promise<void> {
  await lockPhone(ctx, phone);
  const holder = await ctx.db
    .selectFrom('contacts.contact')
    .select('id')
    .where('workspace_id', '=', ctx.workspaceId)
    .where('phone', '=', phone)
    .where('id', '<>', contactId)
    .executeTakeFirst();
  if (holder)
    ctx.reject(contactsRejections.phoneTaken, [
      'phone',
      `contacts.contact/${holder.id}`,
    ]);
}

/** Keeps the values a contact had so that undo can restore them without PII in the journal. */
export async function saveSnapshot(
  ctx: ContactsContext,
  row: ContactRow,
): Promise<string> {
  const id = ctx.newId();
  await ctx.db
    .insertInto('contacts.contact_snapshot')
    .values({
      workspace_id: ctx.workspaceId,
      id,
      contact_id: row.id,
      revision: row.revision,
      name: row.name,
      phone: row.phone,
      email: row.email,
      note: row.note,
      custom: JSON.stringify(row.custom),
      contact_created_at: row.created_at,
      created_at: ctx.now(),
    })
    .execute();
  return id;
}
