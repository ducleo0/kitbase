import { z } from 'zod';

const values = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
export const historyCursorSchema = z
  .object({
    // Preserve Postgres microseconds: JS Dates would lose ordering precision.
    startedAt: z.iso.datetime({ precision: 6 }),
    id: z.uuid(),
  })
  .strict();
export const historyInputSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(1000).optional(),
  })
  .strict();
export const historyRunSchema = z.object({
  id: z.uuid(),
  actor: z.object({ kind: z.string(), id: z.string().nullable() }),
  source: z.string(),
  status: z.enum(['applied', 'rejected', 'failed']),
  error_code: z.string().nullable(),
  started_at: z.string(),
  changeset_id: z.uuid().nullable(),
  undo_of_run_id: z.uuid().nullable(),
  undone_by_run_id: z.uuid().nullable(),
});
export const historyPageSchema = z.object({
  runs: z.array(historyRunSchema),
  nextCursor: z.string().nullable(),
});
export const historyDetailSchema = historyRunSchema.extend({
  changes: z.array(
    z.object({
      table_name: z.string(),
      row_id: z.uuid(),
      op: z.enum(['insert', 'update', 'delete']),
      before: values.nullable(),
      after: values.nullable(),
    }),
  ),
});
export const historyDraftSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  preview: z.object({
    changes: z.array(
      z.object({
        table: z.string(),
        rowId: z.uuid(),
        op: z.enum(['insert', 'update', 'delete']),
        before: values.nullable(),
        after: values.nullable(),
      }),
    ),
  }),
});
export type HistoryDraft = z.infer<typeof historyDraftSchema>;
export type HistoryRun = z.infer<typeof historyRunSchema>;
export type HistoryPage = z.infer<typeof historyPageSchema>;
export type HistoryDetail = z.infer<typeof historyDetailSchema>;
