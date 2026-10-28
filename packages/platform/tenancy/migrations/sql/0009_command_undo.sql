ALTER TABLE platform.audit_change ADD COLUMN sequence bigint GENERATED ALWAYS AS IDENTITY;
GRANT USAGE ON SEQUENCE platform.audit_change_sequence_seq TO kitbase_app;
ALTER TABLE platform.command_run_item ADD COLUMN external_effects jsonb NOT NULL DEFAULT '[]';
ALTER TABLE platform.command_run_item ADD COLUMN inverse_reason text;
CREATE UNIQUE INDEX command_run_undo_once ON platform.command_run(workspace_id, undo_of_run_id) WHERE status = 'applied' AND undo_of_run_id IS NOT NULL;
