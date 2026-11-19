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
          titleField: z.string().optional(),
          search: z.boolean().optional(),
          columns: z
            .array(
              z.object({
                field: z.string(),
                kind: z.string(),
                labelKey: z.string().optional(),
                enumLabels: z.record(z.string(), z.string()).optional(),
              }),
            )
            .optional(),
        }),
      ),
      screens: z.array(z.object({ id: z.string(), labelKey: z.string() })),
    }),
  ),
});
export type WorkspaceSchema = z.infer<typeof workspaceSchemaOutput>;
