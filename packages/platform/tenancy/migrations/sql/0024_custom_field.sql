-- C16-S01 (ADR-021 §1, ADR-025 §1): field definitions a workspace adds to a
-- module table. Values never live here: they stay in the module's own row
-- (`custom jsonb`, later stories), so no DDL ever runs per workspace.

-- ADR-021 §1: admit both tables to the platform business-table exceptions,
-- the same way 0010_registry.sql did; every other check stays as it is.
DO $$
DECLARE
  definition text;
  updated text;
BEGIN
  SELECT pg_get_functiondef('platform.register_business_table(regclass,name,text[],name)'::regprocedure) INTO definition;
  updated := replace(definition,
    '''platform.workspace_overlay'')',
    '''platform.workspace_overlay'', ''platform.custom_field'', ''platform.custom_field_snapshot'')');
  IF updated = definition THEN
    RAISE EXCEPTION 'register_business_table platform exception list not found';
  END IF;
  EXECUTE updated;
END $$;

-- Labels and option lists are workspace data (never journal columns); undo
-- restores them from custom_field_snapshot. `key` is generated once from the
-- label and never changes; `kind`, `scale`, `target`, `multiple` neither.
CREATE TABLE platform.custom_field (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  entity text NOT NULL CHECK (entity ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  kind text NOT NULL CHECK (kind IN ('text', 'longtext', 'number', 'money', 'bool', 'date', 'datetime', 'enum', 'multi_select', 'phone', 'email', 'url', 'rating', 'relation')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  pii boolean NOT NULL,
  -- enum / multi_select: [{ value, label, archived, color }], 1-100 options.
  enum_values jsonb CHECK (enum_values IS NULL OR (jsonb_typeof(enum_values) = 'array' AND jsonb_array_length(enum_values) BETWEEN 1 AND 100)),
  scale smallint CHECK (scale BETWEEN 0 AND 4),
  target text CHECK (target ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  multiple boolean,
  position integer NOT NULL CHECK (position >= 0),
  status text NOT NULL CHECK (status IN ('active', 'archived')),
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, entity, key),
  CHECK ((kind = 'number') = (scale IS NOT NULL)),
  CHECK ((kind = 'relation') = (target IS NOT NULL AND multiple IS NOT NULL)),
  CHECK (kind = 'relation' OR (target IS NULL AND multiple IS NULL)),
  CHECK ((kind IN ('enum', 'multi_select')) = (enum_values IS NOT NULL))
);
CREATE INDEX custom_field_entity ON platform.custom_field (workspace_id, entity, status, position);
-- ADR-025 §1: reverse lookups from a relation target (S04 trigger, ctx.references).
CREATE INDEX custom_field_relation_target ON platform.custom_field (workspace_id, target) WHERE kind = 'relation';
SELECT platform.register_business_table('platform.custom_field'::regclass, 'workspace_id',
  ARRAY['entity', 'key', 'kind', 'status', 'revision', 'target', 'multiple', 'scale']);

-- Values a field had before an update or a reverted update. Fields are never
-- deleted, so every snapshot keeps its field.
CREATE TABLE platform.custom_field_snapshot (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  field_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  label text NOT NULL,
  pii boolean NOT NULL,
  enum_values jsonb,
  position integer NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, field_id) REFERENCES platform.custom_field (workspace_id, id)
);
CREATE INDEX custom_field_snapshot_field ON platform.custom_field_snapshot (workspace_id, field_id);
SELECT platform.register_business_table('platform.custom_field_snapshot'::regclass, 'workspace_id', ARRAY['field_id', 'revision']);
