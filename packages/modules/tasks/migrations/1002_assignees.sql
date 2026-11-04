ALTER TABLE tasks.task ADD COLUMN assignee_member_id uuid;
ALTER TABLE tasks.task ADD CONSTRAINT task_assignee_fk FOREIGN KEY (workspace_id, assignee_member_id) REFERENCES identity.member (workspace_id, id) ON DELETE RESTRICT;
CREATE INDEX task_assignee ON tasks.task (workspace_id, assignee_member_id);
ALTER TABLE tasks.task_snapshot ADD COLUMN assignee_member_id uuid;
ALTER TABLE tasks.task_snapshot ADD CONSTRAINT snapshot_assignee_fk FOREIGN KEY (workspace_id, assignee_member_id) REFERENCES identity.member (workspace_id, id) ON DELETE RESTRICT;
CREATE INDEX snapshot_assignee ON tasks.task_snapshot (workspace_id, assignee_member_id);
SELECT platform.register_business_table('tasks.task'::regclass, 'workspace_id', ARRAY['revision', 'status', 'assignee_member_id']);
