-- ADR-026 §4: document number series per workspace, issued by ctx.nextNumber
-- (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`). Tenant table with RLS and
-- no audit trigger (ADR-002 §7): a number is not business data, and an undone
-- document leaves its number unused. Additive only: no existing table changes,
-- no backfill; backups include it with the platform schema (ADR-023).
CREATE TABLE platform.document_sequence (
  workspace_id uuid NOT NULL,
  series text NOT NULL CHECK (series ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  last_value bigint NOT NULL CHECK (last_value > 0),
  PRIMARY KEY (workspace_id, series)
);
SELECT platform.register_tenant_table('platform.document_sequence'::regclass);
