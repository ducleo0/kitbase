-- C16-S04 (ADR-025 §3): integrity of Relation custom field values without a
-- foreign key. Values live in the source row's `custom` jsonb; the core locks
-- targets while attaching, finds rows still pointing at a target, and refuses
-- deleting a target that is still linked.

-- ADR-025 §3.3 step 1: the lock a foreign key check takes. FOR KEY SHARE does
-- not block edits of the target, only its deletion until the attaching
-- transaction ends. Runs as the caller under RLS; ids not visible are absent.
CREATE FUNCTION platform.lock_relation_targets(target regclass, ids uuid[])
RETURNS uuid[] LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  locked uuid[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    WHERE t.tgrelid = target AND t.tgname = 'relation_target_guard' AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'Not a relation target' USING ERRCODE = '42501';
  END IF;
  EXECUTE format('SELECT coalesce(array_agg(s.id ORDER BY s.id), ''{}'') FROM (SELECT t.id FROM %s t WHERE t.workspace_id = platform.current_workspace_id() AND t.id = ANY($1) ORDER BY t.id FOR KEY SHARE) s', target)
    INTO locked USING ids;
  RETURN locked;
END;
$$;
REVOKE ALL ON FUNCTION platform.lock_relation_targets(regclass, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.lock_relation_targets(regclass, uuid[]) TO kitbase_app;

-- ADR-025 §3.4: source entities whose rows still link to `target_id` through a
-- Relation field of any status (archived fields and fields of a disabled
-- module keep their values). One scan per source entity: every Relation key
-- pointing at the target is checked in one condition (clarified 25/12/2026).
-- `(custom -> key) ? id` matches the stored string and the stored array alike.
-- A record linking to itself does not count.
CREATE FUNCTION platform.relation_referencing_entities(target regclass, workspace uuid, target_id uuid)
RETURNS text[] LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  target_name text;
  source record;
  source_table regclass;
  found boolean;
  entities text[] := ARRAY[]::text[];
BEGIN
  SELECT n.nspname || '.' || c.relname INTO target_name
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.oid = target;
  FOR source IN
    SELECT f.entity, array_agg(f.key ORDER BY f.key) AS keys
    FROM platform.custom_field f
    WHERE f.workspace_id = workspace AND f.kind = 'relation' AND f.target = target_name
    GROUP BY f.entity ORDER BY f.entity
  LOOP
    source_table := to_regclass(format('%I.%I', split_part(source.entity, '.', 1), split_part(source.entity, '.', 2)));
    CONTINUE WHEN source_table IS NULL;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s r WHERE r.workspace_id = $1 AND (%s)%s)',
      source_table,
      (SELECT string_agg(format('(r.custom -> %L) ? $2', key), ' OR ') FROM unnest(source.keys) key),
      CASE WHEN source_table = target THEN ' AND r.id <> $3' ELSE '' END)
      INTO found USING workspace, target_id::text, target_id;
    IF found THEN entities := array_append(entities, source.entity); END IF;
  END LOOP;
  RETURN entities;
END;
$$;
REVOKE ALL ON FUNCTION platform.relation_referencing_entities(regclass, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.relation_referencing_entities(regclass, uuid, uuid) TO kitbase_app;

-- ADR-018 §4 + ADR-025 §3.4: foreign keys, then Relation values. Replaces the
-- function of 0020 with the same signature and result.
CREATE OR REPLACE FUNCTION platform.referencing_entities(target regclass, target_id uuid)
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
  entities := entities || platform.relation_referencing_entities(target, platform.current_workspace_id(), target_id);
  RETURN ARRAY(SELECT DISTINCT unnest(entities) ORDER BY 1);
END;
$$;

-- ADR-025 §3.4: the last line in place of a foreign key, for every delete
-- path (including one that never asks ctx.references). 23503 is turned into
-- `command.reference_conflict` by the command layer (ADR-018 §4). The
-- message names no record, value or entity.
CREATE FUNCTION platform.guard_relation_target() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF cardinality(platform.relation_referencing_entities(TG_RELID::regclass, OLD.workspace_id, OLD.id)) > 0 THEN
    RAISE EXCEPTION 'Record is still linked by a relation field' USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION platform.guard_relation_target() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.guard_relation_target() TO kitbase_app;

-- Migration-only (ADR-025 §3.1): a module opens a business table declaring
-- `relationTarget` to Relation fields. Runtime roles cannot call it.
CREATE FUNCTION platform.register_relation_target(target regclass) RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    WHERE t.tgrelid = target AND t.tgname = 'require_command' AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'Not a business table: %', target;
  END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS relation_target_guard ON %s', target);
  EXECUTE format('CREATE TRIGGER relation_target_guard BEFORE DELETE ON %s FOR EACH ROW EXECUTE FUNCTION platform.guard_relation_target()', target);
END;
$$;
REVOKE ALL ON FUNCTION platform.register_relation_target(regclass) FROM PUBLIC;
