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
  // The kit a saved draft installs, read back from its first command (K01-S03:
  // the catalog can offer more than one kit).
  batch: z.object({
    source: z.object({ kind: z.string() }),
    commands: z.array(z.object({ input: z.unknown() })).optional(),
  }),
  preview: z.object({
    results: z.array(
      z.object({
        ok: z.boolean(),
        code: z.string().optional(),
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
const kitInput = z.object({ kitId: z.string() });
/** Kit id of a kit installation draft, when its first command names one. */
export function draftKitId(draft: ApplicationDraft): string | undefined {
  const parsed = kitInput.safeParse(draft.batch.commands?.[0]?.input);
  return parsed.success ? parsed.data.kitId : undefined;
}
export const applicationApplySchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('applied') }),
  z.object({
    status: z.literal('needs_reapproval'),
    changeSet: applicationDraftSchema,
  }),
]);
