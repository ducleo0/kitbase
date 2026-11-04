CREATE SCHEMA contract_extra;
CREATE TABLE contract_extra.detail (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  value text,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, id) REFERENCES contract_base.record(workspace_id, id) ON DELETE RESTRICT
);
SELECT platform.register_business_table('contract_extra.detail'::regclass);
