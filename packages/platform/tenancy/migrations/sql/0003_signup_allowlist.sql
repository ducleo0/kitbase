-- Global identity configuration, intentionally no workspace_id (ADR-014 §4).
CREATE TABLE identity.signup_allowlist (
  email text PRIMARY KEY CHECK (email = lower(btrim(email))),
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON identity.signup_allowlist FROM PUBLIC, kitbase_app;
GRANT USAGE ON SCHEMA identity TO kitbase_sys;
GRANT SELECT, INSERT, DELETE ON identity.signup_allowlist TO kitbase_sys;
