CREATE TABLE platform.command_run (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL,
  source jsonb NOT NULL,
  actor jsonb NOT NULL,
  via_agent_run_id uuid,
  approved_by uuid,
  changeset_id uuid,
  idempotency_key_hash text NOT NULL,
  depth integer NOT NULL DEFAULT 0 CHECK (depth BETWEEN 0 AND 3),
  status text NOT NULL CHECK (status IN ('applied', 'rejected', 'failed')),
  error_code text,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
  undo_of_run_id uuid,
  undone_by_run_id uuid,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, undo_of_run_id) REFERENCES platform.command_run(workspace_id, id),
  FOREIGN KEY (workspace_id, undone_by_run_id) REFERENCES platform.command_run(workspace_id, id)
);
SELECT platform.register_tenant_table('platform.command_run'::regclass);
CREATE INDEX command_run_history ON platform.command_run(workspace_id, started_at DESC, id DESC);

CREATE TABLE platform.command_run_item (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL,
  command_run_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  parent_item_id uuid,
  depth integer NOT NULL CHECK (depth BETWEEN 0 AND 3),
  name text NOT NULL,
  status text NOT NULL CHECK (status IN ('applied', 'rejected', 'failed')),
  input jsonb NOT NULL DEFAULT '{}',
  output jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, command_run_id, ordinal),
  UNIQUE (workspace_id, command_run_id, id),
  FOREIGN KEY (workspace_id, command_run_id) REFERENCES platform.command_run(workspace_id, id),
  FOREIGN KEY (workspace_id, command_run_id, parent_item_id) REFERENCES platform.command_run_item(workspace_id, command_run_id, id)
);
SELECT platform.register_tenant_table('platform.command_run_item'::regclass);

CREATE TABLE platform.audit_change (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  command_run_id uuid NOT NULL,
  command_run_item_id uuid NOT NULL,
  table_name text NOT NULL,
  row_id uuid NOT NULL,
  op text NOT NULL CHECK (op IN ('insert', 'update', 'delete')),
  before jsonb,
  after jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, command_run_id, command_run_item_id) REFERENCES platform.command_run_item(workspace_id, command_run_id, id)
);
SELECT platform.register_tenant_table('platform.audit_change'::regclass);
CREATE INDEX audit_change_run ON platform.audit_change(workspace_id, command_run_id, command_run_item_id);

CREATE FUNCTION platform.require_command() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF current_user = 'kitbase_owner' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM platform.command_run r
    JOIN platform.command_run_item i ON i.workspace_id = r.workspace_id AND i.command_run_id = r.id
    WHERE r.workspace_id = platform.current_workspace_id()
      AND r.id = NULLIF(current_setting('app.command_run_id', true), '')::uuid
      AND i.id = NULLIF(current_setting('app.command_run_item_id', true), '')::uuid
      AND r.status = 'applied' AND r.transaction_id = pg_current_xact_id()
  ) THEN
    RAISE EXCEPTION 'Business writes require an active command' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
REVOKE ALL ON FUNCTION platform.require_command() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.require_command() TO kitbase_app;

CREATE FUNCTION platform.capture_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  old_row jsonb;
  new_row jsonb;
  old_values jsonb;
  new_values jsonb;
  row_workspace uuid;
  changed_column text;
BEGIN
  -- Migration data fixes are explicitly exempt, not attributed to a user command.
  IF current_user = 'kitbase_owner' THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;
  row_workspace := (COALESCE(new_row, old_row) ->> TG_ARGV[0])::uuid;
  IF TG_OP <> 'INSERT' THEN old_values := '{}'::jsonb; END IF;
  IF TG_OP <> 'DELETE' THEN new_values := '{}'::jsonb; END IF;
  FOR changed_column IN SELECT jsonb_array_elements_text(TG_ARGV[2]::jsonb) LOOP
    IF TG_OP <> 'UPDATE' OR old_row -> changed_column IS DISTINCT FROM new_row -> changed_column THEN
      IF TG_OP <> 'INSERT' THEN old_values := old_values || jsonb_build_object(changed_column, old_row -> changed_column); END IF;
      IF TG_OP <> 'DELETE' THEN new_values := new_values || jsonb_build_object(changed_column, new_row -> changed_column); END IF;
    END IF;
  END LOOP;
  -- A no-op update has no data change to journal.
  IF TG_OP = 'UPDATE' AND old_row = new_row THEN RETURN NULL; END IF;
  INSERT INTO platform.audit_change(workspace_id, command_run_id, command_run_item_id, table_name, row_id, op, before, after)
    VALUES (row_workspace, current_setting('app.command_run_id')::uuid, current_setting('app.command_run_item_id')::uuid,
      TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, (COALESCE(new_row, old_row) ->> TG_ARGV[1])::uuid, lower(TG_OP), old_values, new_values);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION platform.capture_change() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.capture_change() TO kitbase_app;

-- Only migrations call this helper. Data fields are explicitly opted in; credentials
-- and structured/free-form payloads cannot be opted in accidentally.
CREATE FUNCTION platform.register_business_table(target regclass, workspace_column name DEFAULT 'workspace_id', audit_columns text[] DEFAULT '{}', id_column name DEFAULT 'id') RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  schema_name text;
  column_name text;
BEGIN
  SELECT n.nspname INTO schema_name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.oid = target AND c.relkind = 'r';
  IF schema_name IS NULL OR schema_name IN ('platform', 'auth', 'public', 'pg_catalog', 'information_schema') THEN
    RAISE EXCEPTION 'Not a business table: %', target;
  END IF;
  FOREACH column_name IN ARRAY ARRAY[workspace_column::text, id_column::text] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = target AND attname = column_name
      AND atttypid = 'uuid'::regtype AND attnotnull AND NOT attisdropped) THEN
      RAISE EXCEPTION 'Business table % requires % uuid NOT NULL', target, column_name;
    END IF;
  END LOOP;
  IF audit_columns IS NULL THEN RAISE EXCEPTION 'Audit columns must be explicit'; END IF;
  FOREACH column_name IN ARRAY audit_columns LOOP
    IF regexp_replace(lower(column_name), '[^a-z0-9]', '', 'g') ~ '(token|secret|password|credential|authorization|cookie|otp|email|phone|address|apikey|privatekey|accesskey|authkey|clientkey|signingkey|encryptionkey|sshkey)' OR NOT EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid = target AND attname = column_name AND NOT attisdropped
        AND atttypid NOT IN ('json'::regtype, 'jsonb'::regtype, 'bytea'::regtype)
    ) THEN RAISE EXCEPTION 'Unsafe or unknown audit column: %', column_name; END IF;
  END LOOP;
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', target);
  EXECUTE format('CREATE POLICY tenant_isolation ON %s TO kitbase_app USING (%I = (SELECT platform.current_workspace_id())) WITH CHECK (%I = (SELECT platform.current_workspace_id()))', target, workspace_column, workspace_column);
  EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, kitbase_sys', target);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO kitbase_app', schema_name);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO kitbase_app', target);
  EXECUTE format('DROP TRIGGER IF EXISTS require_command ON %s', target);
  EXECUTE format('CREATE TRIGGER require_command BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.require_command()', target);
  EXECUTE format('DROP TRIGGER IF EXISTS capture_change ON %s', target);
  EXECUTE format('CREATE TRIGGER capture_change AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.capture_change(%L, %L, %L)', target, workspace_column, id_column, to_jsonb(audit_columns)::text);
END;
$$;
REVOKE ALL ON FUNCTION platform.register_business_table(regclass, name, text[], name) FROM PUBLIC;
