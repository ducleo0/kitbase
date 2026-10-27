CREATE TABLE identity.workspace (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  created_by uuid NOT NULL REFERENCES auth."user"(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
SELECT platform.register_business_table('identity.workspace'::regclass, 'id', ARRAY['name']);
GRANT USAGE ON SCHEMA identity TO kitbase_sys;
GRANT SELECT (id, name) ON identity.workspace TO kitbase_sys;
CREATE POLICY system_lookup ON identity.workspace FOR SELECT TO kitbase_sys USING (true);

CREATE TABLE identity.member (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES auth."user"(id),
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','staff')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  invited_by uuid REFERENCES auth."user"(id),
  joined_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, account_id)
);
COMMENT ON COLUMN identity.member.email IS 'pii: normalized account email';
CREATE INDEX member_active_account ON identity.member(account_id) WHERE status = 'active';
SELECT platform.register_business_table('identity.member'::regclass, 'workspace_id', ARRAY['account_id','role','status','joined_at','removed_at']);
GRANT SELECT ON identity.member TO kitbase_sys;
CREATE POLICY system_lookup ON identity.member FOR SELECT TO kitbase_sys USING (true);

-- Serialize membership changes on the workspace row before checking at commit.
-- This prevents two concurrent transactions from each removing a different owner.
CREATE FUNCTION identity.lock_member_workspace() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM id FROM identity.workspace WHERE id = COALESCE(NEW.workspace_id, OLD.workspace_id) FOR UPDATE;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER lock_member_workspace BEFORE INSERT OR UPDATE OR DELETE ON identity.member
  FOR EACH ROW EXECUTE FUNCTION identity.lock_member_workspace();
CREATE FUNCTION identity.require_active_owner() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE target uuid;
BEGIN
  IF TG_TABLE_NAME = 'workspace' THEN
    target := NEW.id;
  ELSE
    target := COALESCE(NEW.workspace_id, OLD.workspace_id);
  END IF;
  IF EXISTS (SELECT 1 FROM identity.workspace WHERE id = target)
     AND NOT EXISTS (SELECT 1 FROM identity.member WHERE workspace_id = target AND role = 'owner' AND status = 'active') THEN
    RAISE EXCEPTION 'Workspace requires an active owner' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION identity.lock_member_workspace(), identity.require_active_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.lock_member_workspace(), identity.require_active_owner() TO kitbase_app;
CREATE CONSTRAINT TRIGGER workspace_active_owner AFTER INSERT ON identity.workspace
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION identity.require_active_owner();
CREATE CONSTRAINT TRIGGER member_active_owner AFTER INSERT OR UPDATE OR DELETE ON identity.member
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION identity.require_active_owner();

CREATE TABLE identity.account_state (
  account_id uuid PRIMARY KEY REFERENCES auth."user"(id),
  last_workspace_id uuid REFERENCES identity.workspace(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON identity.account_state FROM PUBLIC, kitbase_app;
GRANT SELECT, INSERT, UPDATE ON identity.account_state TO kitbase_sys;
