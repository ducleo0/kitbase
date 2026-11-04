-- ADR-018: catalog-driven checks run as the caller, with workspace RLS.
CREATE FUNCTION platform.referencing_entities(target regclass, target_id uuid)
RETURNS text[] LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  fk record;
  found boolean;
  entities text[] := ARRAY[]::text[];
BEGIN
  FOR fk IN
    SELECT sn.nspname AS schema_name, s.relname AS table_name,
      sa.attname AS reference_column
    FROM pg_constraint c
    JOIN pg_class s ON s.oid = c.conrelid
    JOIN pg_namespace sn ON sn.oid = s.relnamespace
    JOIN pg_attribute sw ON sw.attrelid = c.conrelid AND sw.attnum = c.conkey[1]
    JOIN pg_attribute sa ON sa.attrelid = c.conrelid AND sa.attnum = c.conkey[2]
    JOIN pg_attribute tw ON tw.attrelid = c.confrelid AND tw.attnum = c.confkey[1]
    JOIN pg_attribute ti ON ti.attrelid = c.confrelid AND ti.attnum = c.confkey[2]
    WHERE c.contype = 'f' AND c.confrelid = target
      AND cardinality(c.conkey) = 2 AND sw.attname = 'workspace_id'
      AND tw.attname = 'workspace_id' AND ti.attname = 'id'
    ORDER BY sn.nspname, s.relname
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE workspace_id = current_setting(''app.workspace_id'')::uuid AND %I = $1)', fk.schema_name, fk.table_name, fk.reference_column)
      INTO found USING target_id;
    IF found THEN entities := array_append(entities, fk.schema_name || '.' || fk.table_name); END IF;
  END LOOP;
  RETURN ARRAY(SELECT DISTINCT unnest(entities) ORDER BY 1);
END;
$$;
REVOKE ALL ON FUNCTION platform.referencing_entities(regclass, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.referencing_entities(regclass, uuid) TO kitbase_app;
