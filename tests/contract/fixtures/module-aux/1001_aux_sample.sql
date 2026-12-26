CREATE SCHEMA aux_sample;
CREATE TABLE aux_sample.level (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  item_key text NOT NULL CHECK (item_key <> ''),
  available integer NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, item_key)
);
SELECT platform.register_business_table('aux_sample.level'::regclass, 'workspace_id', ARRAY['item_key', 'available']);
CREATE TABLE aux_sample.party (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  code text NOT NULL CHECK (code <> ''),
  name text NOT NULL,
  phone text NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, code)
);
-- Name and phone are personal data: never journal them.
SELECT platform.register_business_table('aux_sample.party'::regclass, 'workspace_id', ARRAY['code']);
