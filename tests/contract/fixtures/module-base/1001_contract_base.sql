CREATE SCHEMA contract_base;
CREATE TABLE contract_base.record (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  value integer NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, id)
);
SELECT platform.register_business_table('contract_base.record'::regclass, 'workspace_id', ARRAY['value']);
