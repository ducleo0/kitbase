CREATE SCHEMA identity AUTHORIZATION kitbase_owner;
CREATE SCHEMA auth AUTHORIZATION kitbase_owner;
REVOKE ALL ON SCHEMA platform, identity, auth FROM PUBLIC;
GRANT USAGE ON SCHEMA platform TO kitbase_app, kitbase_sys;
GRANT USAGE ON SCHEMA identity TO kitbase_app;
GRANT USAGE ON SCHEMA auth TO kitbase_sys;

CREATE FUNCTION platform.current_workspace_id() RETURNS uuid
  LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog
  AS $$ SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION platform.current_workspace_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.current_workspace_id() TO kitbase_app, kitbase_sys;

-- Migration-only helper. Runtime roles cannot register or alter tables.
CREATE FUNCTION platform.register_tenant_table(target regclass) RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog
  AS $$
DECLARE
  schema_name text;
BEGIN
  SELECT n.nspname INTO schema_name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.oid = target AND c.relkind = 'r';
  IF schema_name IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = target
      AND attname = 'workspace_id' AND atttypid = 'uuid'::regtype
      AND attnotnull AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Tenant table % requires workspace_id uuid NOT NULL', target;
  END IF;
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', target);
  EXECUTE format('CREATE POLICY tenant_isolation ON %s TO kitbase_app USING (workspace_id = (SELECT platform.current_workspace_id())) WITH CHECK (workspace_id = (SELECT platform.current_workspace_id()))', target);
  EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, kitbase_sys', target);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO kitbase_app', schema_name);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO kitbase_app', target);
END;
$$;
REVOKE ALL ON FUNCTION platform.register_tenant_table(regclass) FROM PUBLIC;
