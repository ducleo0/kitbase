CREATE TABLE platform.changeset (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('draft', 'applied', 'discarded', 'superseded', 'expired')),
  batch jsonb NOT NULL,
  id_allocations jsonb NOT NULL,
  preview jsonb NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  created_by jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  CHECK (expires_at = created_at + interval '7 days')
);
SELECT platform.register_tenant_table('platform.changeset'::regclass);
GRANT SELECT, UPDATE ON platform.changeset TO kitbase_sys;
CREATE POLICY draft_maintenance ON platform.changeset TO kitbase_sys USING (true) WITH CHECK (true);
CREATE INDEX changeset_pending ON platform.changeset(workspace_id, expires_at) WHERE status = 'draft';
