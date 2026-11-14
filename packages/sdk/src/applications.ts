import { z } from 'zod';

export const applicationModuleSchema = z.object({
  id: z.string(),
  labelKey: z.string(),
  summaryKey: z.string(),
  status: z.enum(['active', 'disabled', 'not_installed']),
  staffPermissionKeys: z.array(z.string()),
});
export const applicationKitSchema = z.object({
  id: z.string(),
  version: z.string(),
  labelKey: z.string(),
  summaryKey: z.string(),
  installedAt: z.string().nullable(),
  installed: z.boolean(),
  modules: z.array(applicationModuleSchema),
});
export const applicationsSchema = z.object({
  kits: z.array(applicationKitSchema),
});
export type ApplicationKit = z.infer<typeof applicationKitSchema>;
export type Applications = z.infer<typeof applicationsSchema>;

/** Serialized C03 preview returned for a kit installation. */
export const applicationDraftSchema = z.object({
  id: z.uuid(),
  status: z.enum(['draft', 'applied', 'discarded', 'superseded', 'expired']),
  createdAt: z.string(),
  expiresAt: z.string(),
  batch: z.object({ source: z.object({ kind: z.string() }) }),
  preview: z.object({
    results: z.array(
      z.object({
        ok: z.boolean(),
        output: z
          .object({
            changed: z.boolean(),
            staffGrants: z.array(z.string()),
            modules: z.array(
              z.object({ moduleId: z.string(), changed: z.boolean() }),
            ),
          })
          .optional(),
      }),
    ),
  }),
});
export type ApplicationDraft = z.infer<typeof applicationDraftSchema>;
export const applicationApplySchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('applied') }),
  z.object({
    status: z.literal('needs_reapproval'),
    changeSet: applicationDraftSchema,
  }),
]);
