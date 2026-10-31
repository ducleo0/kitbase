-- Worker failure metadata contains fixed error codes only; never payloads,
-- exception messages or stacks (which may include personal information).
CREATE TABLE platform.job_failure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  failed_at timestamptz NOT NULL DEFAULT now(),
  queue text NOT NULL,
  job_type text NOT NULL,
  subscriber text,
  job_id text NOT NULL,
  related_workspace_id uuid,
  event_id uuid,
  aggregate_type text,
  aggregate_id uuid,
  ordered boolean NOT NULL DEFAULT false,
  error_code text NOT NULL,
  attempts integer NOT NULL CHECK (attempts > 0),
  resolution text,
  resolved_by text,
  resolved_at timestamptz,
  resolution_reason text,
  UNIQUE (queue, job_id)
);
CREATE INDEX job_failure_failed_at ON platform.job_failure (failed_at DESC);
CREATE INDEX job_failure_open ON platform.job_failure (failed_at DESC) WHERE resolved_at IS NULL;
REVOKE ALL ON platform.job_failure FROM PUBLIC, kitbase_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform.job_failure TO kitbase_sys;
CREATE POLICY system_job_failure ON platform.job_failure TO kitbase_sys USING (true) WITH CHECK (true);

CREATE TABLE platform.ops_alert (
  key text PRIMARY KEY,
  kind text NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  last_notified_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object')
);
REVOKE ALL ON platform.ops_alert FROM PUBLIC, kitbase_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform.ops_alert TO kitbase_sys;
CREATE POLICY system_ops_alert ON platform.ops_alert TO kitbase_sys USING (true) WITH CHECK (true);
