-- C05-S16: tasks sort by title in Vietnamese order and by last update
-- (ADR-024 §3). Text sort indexes use the list query's ICU collation.
CREATE INDEX task_title ON tasks.task (workspace_id, title COLLATE "vi-x-icu", id);
CREATE INDEX task_updated ON tasks.task (workspace_id, updated_at, id);
