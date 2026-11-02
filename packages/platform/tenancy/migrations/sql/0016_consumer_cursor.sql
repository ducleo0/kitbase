CREATE TABLE platform.consumer_cursor (
  workspace_id uuid NOT NULL,
  subscriber text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  last_seq bigint NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  PRIMARY KEY (workspace_id, subscriber, aggregate_type, aggregate_id)
);
SELECT platform.register_tenant_table('platform.consumer_cursor'::regclass);
ALTER TABLE platform.processed_event DROP CONSTRAINT processed_event_outcome_check;
ALTER TABLE platform.processed_event ADD CONSTRAINT processed_event_outcome_check
  CHECK (outcome IN ('processed', 'skipped_inactive', 'skipped_stale', 'skipped_by_operator'));
ALTER TABLE platform.job_failure ADD COLUMN resolution_history jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(resolution_history) = 'array');
-- Keep blocked originals available throughout the supported operator recovery window.
UPDATE pgboss.queue SET retention_seconds=2592000 WHERE policy='key_strict_fifo';
UPDATE pgboss.job SET keep_until=created_on+interval '30 days' WHERE policy='key_strict_fifo';
UPDATE pgboss.job SET deletion_seconds=2592000 WHERE state='failed';
