ALTER TABLE tasks.task ADD COLUMN contact_id uuid;
ALTER TABLE tasks.task ADD CONSTRAINT task_contact_fk FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts.contact (workspace_id, id) ON DELETE RESTRICT;
CREATE INDEX task_contact ON tasks.task (workspace_id, contact_id);
-- Snapshots retain historical identifiers; only live links block contact deletion.
ALTER TABLE tasks.task_snapshot ADD COLUMN contact_id uuid;
SELECT platform.register_business_table('tasks.task'::regclass, 'workspace_id', ARRAY['revision', 'status', 'assignee_member_id', 'contact_id']);
