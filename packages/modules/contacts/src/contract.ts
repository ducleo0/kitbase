// Public contract of the contacts module: names and schemas only (ADR-005 §6).
import { z } from 'zod';
import { customValuesInput, normalizePhone } from '@kitbase/sdk';
import {
  characterCount,
  EMAIL_MAX,
  NAME_MAX,
  normalizeText,
  NOTE_MAX,
} from './fields.js';

export const contactsPermissions = {
  view: 'contacts.view_contacts',
  edit: 'contacts.edit_contacts',
} as const;

export const contactsCommandNames = {
  create: 'contacts.create_contact',
  update: 'contacts.update_contact',
  restore: 'contacts.restore_contact',
  revertCreation: 'contacts.revert_contact_creation',
  ensure: 'contacts.ensure_contact',
} as const;

export const contactsEventNames = {
  created: 'contacts.contact_created',
  updated: 'contacts.contact_updated',
  removed: 'contacts.contact_removed',
} as const;

export const contactsRejections = {
  contactInUse: 'contacts.contact_in_use',
  phoneTaken: 'contacts.phone_taken',
  contactNotFound: 'contacts.contact_not_found',
  snapshotNotFound: 'contacts.snapshot_not_found',
} as const;

export const contactsQueryNames = {
  resolve: 'contacts.resolve_contacts',
} as const;
export const resolveContactsInput = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100),
});
export const resolveContactsOutput = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      // Optional additions keep older readers and the relation target check
      // compatible; the handler always returns them when known.
      name: z.string().optional().meta({ pii: true }),
      phone: z.string().nullable().optional().meta({ pii: true }),
    }),
  ),
});

export const contactAggregateType = 'contact';
/** Table accepting workspace custom fields (ADR-021 §3). */
export const contactEntity = 'contacts.contact';

// Every schema transforms through a pipe so that JSON Schema (io: input) still
// describes the accepted wire format for the contract hash.
const contactName = z
  .string()
  .transform(normalizeText)
  .refine((value) => value.length > 0, 'contacts.name_required')
  .refine(
    (value) => characterCount(value) <= NAME_MAX,
    'contacts.name_too_long',
  );

const contactPhoneValue = z
  .string()
  .max(64)
  .transform((raw, ctx) => {
    const phone = normalizePhone(raw);
    if (phone === undefined) {
      ctx.addIssue({ code: 'custom', message: 'contacts.invalid_phone' });
      return z.NEVER;
    }
    return phone;
  });
const contactPhone = contactPhoneValue.nullable();
const requiredPhone = contactPhoneValue.refine(
  (value): value is string => value !== null,
  'contacts.invalid_phone',
);

const contactEmail = z
  .string()
  .transform((raw, ctx) => {
    const email = raw.trim();
    if (!email) return null;
    if (email.length > EMAIL_MAX || !z.email().safeParse(email).success) {
      ctx.addIssue({ code: 'custom', message: 'contacts.invalid_email' });
      return z.NEVER;
    }
    return email;
  })
  .nullable();

const contactNote = z
  .string()
  .transform((raw, ctx) => {
    const note = normalizeText(raw);
    if (characterCount(note) > NOTE_MAX) {
      ctx.addIssue({ code: 'custom', message: 'contacts.note_too_long' });
      return z.NEVER;
    }
    return note || null;
  })
  .nullable();

const contactValues = {
  name: contactName,
  phone: contactPhone.optional().transform((value) => value ?? null),
  email: contactEmail.optional().transform((value) => value ?? null),
  note: contactNote.optional().transform((value) => value ?? null),
};

export const createContactInput = z.strictObject({
  ...contactValues,
  // ADR-021 §4: values of the workspace's own fields, checked by the core.
  custom: customValuesInput.optional(),
});
export type CreateContactInput = z.output<typeof createContactInput>;
export const createContactOutput = z.strictObject({ contactId: z.uuid() });
export type CreateContactOutput = z.output<typeof createContactOutput>;

// Internal command for another module's command (ADR-026 §3.4): same name and
// phone rules as create_contact, with a required phone.
export const ensureContactInput = z.strictObject({
  name: contactName,
  phone: requiredPhone,
});
export type EnsureContactInput = z.output<typeof ensureContactInput>;
export const ensureContactOutput = z.strictObject({
  contactId: z.uuid(),
  created: z.boolean(),
});
export type EnsureContactOutput = z.output<typeof ensureContactOutput>;

export const updateContactInput = z
  .strictObject({
    contactId: z.uuid(),
    name: contactName.optional(),
    phone: contactPhone.optional(),
    email: contactEmail.optional(),
    note: contactNote.optional(),
    custom: customValuesInput.optional(),
  })
  .refine(
    (input) =>
      ['name', 'phone', 'email', 'note'].some(
        (field) => input[field as keyof typeof input] !== undefined,
      ) || Object.keys(input.custom ?? {}).length > 0,
    { message: 'contacts.nothing_to_update' },
  );
export type UpdateContactInput = z.output<typeof updateContactInput>;
export const updateContactOutput = z.strictObject({
  contactId: z.uuid(),
  snapshotId: z.uuid(),
});
export type UpdateContactOutput = z.output<typeof updateContactOutput>;

// Internal undo-only operations. Their inputs carry identifiers, never values.
export const restoreContactInput = z.strictObject({
  contactId: z.uuid(),
  snapshotId: z.uuid(),
});
export const restoreContactOutput = z.strictObject({
  contactId: z.uuid(),
  snapshotId: z.uuid().nullable(),
  recreated: z.boolean(),
});
export type RestoreContactInput = z.output<typeof restoreContactInput>;
export type RestoreContactOutput = z.output<typeof restoreContactOutput>;
export const revertContactCreationInput = z.strictObject({
  contactId: z.uuid(),
});
export const revertContactCreationOutput = z.strictObject({
  contactId: z.uuid(),
  snapshotId: z.uuid(),
});
export type RevertContactCreationInput = z.output<
  typeof revertContactCreationInput
>;
export type RevertContactCreationOutput = z.output<
  typeof revertContactCreationOutput
>;

// Event payloads carry identifiers only (ADR-004 §2, Nghị định 13/2023).
export const contactEventPayload = z.strictObject({ contactId: z.uuid() });
export type ContactEventPayload = z.infer<typeof contactEventPayload>;
