-- ADR-023 §8: one row per operation run on the server (migrate, backup, ...).
-- Global, install-wide table. Codes and numbers only: never personal data,
-- record values, exception messages or secrets.
CREATE TABLE platform.ops_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('migrate', 'backup', 'upgrade', 'rollback', 'restore', 'drill', 'cleanup')),
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'failed', 'rolled_back')),
  code text CHECK (code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  kitbase_version text,
  build text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object')
);
CREATE INDEX ops_run_kind_finished ON platform.ops_run (kind, finished_at DESC);
REVOKE ALL ON platform.ops_run FROM PUBLIC, kitbase_app;
GRANT SELECT ON platform.ops_run TO kitbase_sys;
CREATE POLICY system_ops_run ON platform.ops_run FOR SELECT TO kitbase_sys USING (true);
-- The backup role (BYPASSRLS, ADR-023 §6) writes only its own run rows.
GRANT INSERT ON platform.ops_run TO kitbase_backup;
