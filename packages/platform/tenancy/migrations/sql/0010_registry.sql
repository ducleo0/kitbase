CREATE TABLE platform.module_version (
  id text NOT NULL, version text NOT NULL,
  manifest_hash text NOT NULL, contract_hash text NOT NULL,
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object'),
  build text NOT NULL, registered_by text NOT NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, version)
);
CREATE TABLE platform.kit_version (LIKE platform.module_version INCLUDING ALL);
REVOKE ALL ON platform.module_version, platform.kit_version FROM PUBLIC, kitbase_app, kitbase_sys;
GRANT SELECT ON platform.module_version, platform.kit_version TO kitbase_app;
CREATE FUNCTION platform.immutable_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Registry snapshots are immutable' USING ERRCODE='42501'; END;
$$;
CREATE TRIGGER immutable_snapshot BEFORE UPDATE OR DELETE OR TRUNCATE ON platform.module_version FOR EACH STATEMENT EXECUTE FUNCTION platform.immutable_snapshot();
CREATE TRIGGER immutable_snapshot BEFORE UPDATE OR DELETE OR TRUNCATE ON platform.kit_version FOR EACH STATEMENT EXECUTE FUNCTION platform.immutable_snapshot();

-- ADR-016 permits exactly these workspace business tables in platform. Preserve
-- all existing C03 registration checks, guards and audit behavior.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_functiondef('platform.register_business_table(regclass,name,text[],name)'::regprocedure) INTO definition;
  definition := replace(definition,
    'schema_name IN (''platform'', ''auth'', ''public'', ''pg_catalog'', ''information_schema'')',
    '(schema_name IN (''auth'', ''public'', ''pg_catalog'', ''information_schema'') OR (schema_name = ''platform'' AND target::text NOT IN (''platform.module_install'', ''platform.kit_install'', ''platform.workspace_overlay'')))');
  EXECUTE definition;
END $$;
CREATE TABLE platform.module_install (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
  module_id text NOT NULL, version text NOT NULL, status text NOT NULL CHECK (status IN ('active','disabled')),
  PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,module_id),
  FOREIGN KEY(module_id,version) REFERENCES platform.module_version(id,version)
);
CREATE TABLE platform.kit_install (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
  kit_id text NOT NULL, version text NOT NULL,
  PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id),
  FOREIGN KEY(kit_id,version) REFERENCES platform.kit_version(id,version)
);
CREATE TABLE platform.workspace_overlay (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
  module_id text NOT NULL, config jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(config)='object'),
  PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,module_id),
  FOREIGN KEY(workspace_id,module_id) REFERENCES platform.module_install(workspace_id,module_id)
);
SELECT platform.register_business_table('platform.module_install', 'workspace_id', ARRAY['module_id','version','status']);
SELECT platform.register_business_table('platform.kit_install', 'workspace_id', ARRAY['kit_id','version']);
SELECT platform.register_business_table('platform.workspace_overlay');
