GRANT DELETE ON platform.outbox_event TO kitbase_sys;
CREATE POLICY outbox_event_retention ON platform.outbox_event AS RESTRICTIVE
  FOR DELETE TO kitbase_sys USING (dispatched_at IS NOT NULL AND dispatched_at < now() - interval '90 days');
CREATE POLICY idempotency_key_retention ON platform.idempotency_key AS RESTRICTIVE
  FOR DELETE TO kitbase_sys USING (created_at < now() - interval '30 days');
CREATE INDEX outbox_event_retention ON platform.outbox_event(dispatched_at) WHERE dispatched_at IS NOT NULL;
CREATE INDEX processed_event_retention ON platform.processed_event(processed_at);
CREATE INDEX idempotency_key_retention ON platform.idempotency_key(created_at);
CREATE INDEX ops_alert_retention ON platform.ops_alert(resolved_at) WHERE resolved_at IS NOT NULL;
CREATE INDEX job_failure_retention ON platform.job_failure(resolved_at) WHERE resolved_at IS NOT NULL;
-- Provision the scheduler forwarding queue as well: runtime has no DDL rights.
SELECT pgboss.create_queue('__pgboss__send-it', '{"policy":"standard"}'::jsonb);
SELECT pgboss.create_queue('platform.cleanup', '{"policy":"standard","retryLimit":5,"retryDelay":5,"retryBackoff":true,"retryDelayMax":600,"expireInSeconds":120,"deleteAfterSeconds":604800}'::jsonb);
SELECT pgboss.create_queue('platform.outbox_lag', '{"policy":"standard","retryLimit":5,"retryDelay":5,"retryBackoff":true,"retryDelayMax":600,"expireInSeconds":120,"deleteAfterSeconds":604800}'::jsonb);
