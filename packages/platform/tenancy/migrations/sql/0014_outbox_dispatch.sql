-- ADR-017: dispatcher reads only module activity metadata across workspaces.
GRANT SELECT (workspace_id, module_id, status) ON platform.module_install TO kitbase_sys;
CREATE POLICY module_install_dispatch ON platform.module_install TO kitbase_sys USING (true);

CREATE TABLE platform.dispatch_cursor (
  workspace_id uuid NOT NULL,
  subscriber text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  last_seq bigint NOT NULL CHECK (last_seq > 0),
  PRIMARY KEY (workspace_id, subscriber, aggregate_type, aggregate_id)
);
ALTER TABLE platform.dispatch_cursor ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.dispatch_cursor FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON platform.dispatch_cursor TO kitbase_app
  USING (workspace_id = (SELECT platform.current_workspace_id()))
  WITH CHECK (workspace_id = (SELECT platform.current_workspace_id()));
REVOKE ALL ON platform.dispatch_cursor FROM PUBLIC, kitbase_app;
GRANT SELECT, INSERT, UPDATE ON platform.dispatch_cursor TO kitbase_sys;
CREATE POLICY system_dispatch_cursor ON platform.dispatch_cursor TO kitbase_sys USING (true) WITH CHECK (true);

CREATE FUNCTION platform.notify_outbox_event() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog
  AS $$ BEGIN
    PERFORM pg_notify('outbox_event', '');
    RETURN NULL;
  END; $$;
REVOKE ALL ON FUNCTION platform.notify_outbox_event() FROM PUBLIC;
CREATE TRIGGER outbox_event_notify AFTER INSERT ON platform.outbox_event
  FOR EACH STATEMENT EXECUTE FUNCTION platform.notify_outbox_event();
