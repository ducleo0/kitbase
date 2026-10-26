CREATE TABLE platform.idempotency_key (
  workspace_id uuid NOT NULL,
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  request_hash text NOT NULL,
  command_run_id uuid NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, key)
);
SELECT platform.register_tenant_table('platform.idempotency_key'::regclass);
GRANT SELECT, DELETE ON platform.idempotency_key TO kitbase_sys;
CREATE POLICY system_maintenance ON platform.idempotency_key TO kitbase_sys USING (true);

CREATE TABLE platform.aggregate_seq (
  workspace_id uuid NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  seq bigint NOT NULL CHECK (seq > 0),
  PRIMARY KEY (workspace_id, aggregate_type, aggregate_id)
);
SELECT platform.register_tenant_table('platform.aggregate_seq'::regclass);

CREATE TABLE platform.outbox_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  workspace_id uuid NOT NULL,
  type text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  aggregate_seq bigint NOT NULL CHECK (aggregate_seq > 0),
  payload jsonb NOT NULL,
  source jsonb NOT NULL,
  actor_account_id uuid,
  command_run_id uuid NOT NULL,
  depth integer NOT NULL DEFAULT 0 CHECK (depth BETWEEN 0 AND 3),
  occurred_at timestamptz NOT NULL,
  dispatched_at timestamptz,
  UNIQUE (workspace_id, aggregate_type, aggregate_id, aggregate_seq)
);
SELECT platform.register_tenant_table('platform.outbox_event'::regclass);
GRANT USAGE ON SEQUENCE platform.outbox_event_id_seq TO kitbase_app;
CREATE INDEX outbox_event_pending ON platform.outbox_event (id) WHERE dispatched_at IS NULL;
CREATE INDEX outbox_event_workspace ON platform.outbox_event (workspace_id, command_run_id);
GRANT SELECT, UPDATE ON platform.outbox_event TO kitbase_sys;
CREATE POLICY outbox_dispatch ON platform.outbox_event TO kitbase_sys USING (true) WITH CHECK (true);
