CREATE TABLE platform.processed_event (
  workspace_id uuid NOT NULL,
  subscriber text NOT NULL,
  event_id uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL DEFAULT 'processed' CHECK (outcome IN ('processed', 'skipped_inactive')),
  PRIMARY KEY (workspace_id, subscriber, event_id)
);
SELECT platform.register_tenant_table('platform.processed_event'::regclass);
GRANT SELECT, DELETE ON platform.processed_event TO kitbase_sys;
CREATE POLICY system_maintenance ON platform.processed_event TO kitbase_sys USING (true);
CREATE POLICY processed_event_retention ON platform.processed_event AS RESTRICTIVE
  FOR DELETE TO kitbase_sys USING (processed_at < now() - interval '30 days');
