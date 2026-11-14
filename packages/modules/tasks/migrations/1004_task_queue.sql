-- Date inputs use four-digit calendar years. A complete date range fits below
-- 4,000,000, so every unfinished task precedes every terminal task.
ALTER TABLE tasks.task ADD COLUMN queue_rank integer GENERATED ALWAYS AS (
  (CASE WHEN status IN ('todo', 'doing') THEN 0 ELSE 4000000 END)
  + COALESCE(due_date - DATE '0001-01-01', 3999999)
) STORED;
CREATE INDEX task_queue ON tasks.task (workspace_id, queue_rank, id);
CREATE INDEX task_due_date ON tasks.task (workspace_id, due_date, id);
