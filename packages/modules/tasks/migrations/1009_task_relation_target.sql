-- C16-S04 (ADR-025 §3.1, §3.4): Relation fields may link to a task. The core
-- trigger refuses deleting a task still linked from a `custom` value.
SELECT platform.register_relation_target('tasks.task'::regclass);
