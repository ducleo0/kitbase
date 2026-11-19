import { z } from 'zod';

export const workspaceSchemaOutput = z.object({
  schemaHash: z.string(),
  modules: z.array(
    z.object({
      id: z.string(),
      labelKey: z.string(),
      views: z.array(
        z.object({
          entity: z.string(),
          kind: z.enum(['list', 'detail', 'form', 'kanban']),
          labelKey: z.string(),
          query: z.string().optional(),
          command: z.string().optional(),
        }),
      ),
      screens: z.array(z.object({ id: z.string(), labelKey: z.string() })),
    }),
  ),
});
export type WorkspaceSchema = z.infer<typeof workspaceSchemaOutput>;
