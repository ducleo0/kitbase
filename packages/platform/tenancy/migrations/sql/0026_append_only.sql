-- K01-S04 (ADR-026 §2.1): append-only guard. A module opts a business table
-- into append-only storage by attaching this trigger (`BEFORE UPDATE OR
-- DELETE`); the runtime role `kitbase_app` can then only INSERT. The migration
-- role (which owns the table) and every other role are unaffected, so module
-- migrations can still be reversed or rewritten. The exception message carries
-- no record, value or entity name.
CREATE FUNCTION platform.reject_row_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF current_user = 'kitbase_app' THEN
    RAISE EXCEPTION 'append_only' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION platform.reject_row_change() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.reject_row_change() TO kitbase_app;
