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
