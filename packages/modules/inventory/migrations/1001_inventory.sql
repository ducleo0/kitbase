CREATE SCHEMA inventory;

-- K01-S04 (ADR-026 §2.1): one stock row per variant with movements. The row is
-- created on the first movement, and the variant's display data is a read-only
-- copy kept by inventory.sync_variant so the stock screen never reads catalog.
-- id = variant_id; the primary key is (workspace_id, variant_id) so the
-- extends declaration of catalog.variant is one-to-one (ADR-005 C3).
CREATE TABLE inventory.stock_level (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  variant_id uuid NOT NULL,
  product_id uuid NOT NULL,
  display_name text NOT NULL CHECK (display_name <> ''),
  sku text CHECK (sku <> ''),
  barcode text CHECK (barcode <> ''),
  sale_status text NOT NULL CHECK (sale_status = 'active' OR sale_status = 'stopped'),
  track_stock boolean NOT NULL,
  on_hand integer NOT NULL DEFAULT 0,
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  low_threshold integer NOT NULL CHECK (low_threshold >= 0),
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, variant_id),
  UNIQUE (workspace_id, id),
  CHECK (id = variant_id),
  FOREIGN KEY (workspace_id, variant_id) REFERENCES catalog.variant (workspace_id, id) ON DELETE RESTRICT
);
SELECT platform.register_business_table('inventory.stock_level'::regclass, 'workspace_id', ARRAY['revision']);
-- ADR-026 §2.1: derived columns, computed by Postgres (a generated column
-- cannot reference another generated column, so stock_status repeats the
-- difference instead of reading `available`).
ALTER TABLE inventory.stock_level ADD COLUMN available integer GENERATED ALWAYS AS (on_hand - reserved) STORED;
ALTER TABLE inventory.stock_level ADD COLUMN stock_status text GENERATED ALWAYS AS (CASE WHEN on_hand - reserved <= 0 THEN 'out' WHEN on_hand - reserved <= low_threshold THEN 'low' ELSE 'ok' END) STORED;
ALTER TABLE inventory.stock_level ADD COLUMN search_text text
  GENERATED ALWAYS AS (platform.vn_search(ARRAY[display_name, sku, barcode], NULL)) STORED;
CREATE INDEX stock_level_search ON inventory.stock_level USING gin (search_text public.gin_trgm_ops);
CREATE INDEX stock_level_name ON inventory.stock_level (workspace_id, display_name COLLATE "vi-x-icu", id);
CREATE INDEX stock_level_status ON inventory.stock_level (workspace_id, stock_status, id);
CREATE INDEX stock_level_product ON inventory.stock_level (workspace_id, product_id);
CREATE INDEX stock_level_available ON inventory.stock_level (workspace_id, available, id);
CREATE INDEX stock_level_updated ON inventory.stock_level (workspace_id, updated_at, id);

-- Append-only ledger. Each row records the change of one variant's on_hand or
-- reserved balances, the resulting balances, the reason and an optional
-- document reference (ADR-026 §5). The trigger blocks UPDATE and DELETE for the
-- runtime role; the migration role stays exempt (ADR-003).
CREATE TABLE inventory.stock_movement (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  stock_level_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  on_hand_delta integer NOT NULL,
  reserved_delta integer NOT NULL,
  on_hand_after integer NOT NULL,
  reserved_after integer NOT NULL,
  reason text NOT NULL CHECK (
    reason = 'opening' OR reason = 'receipt' OR reason = 'receipt_cancel'
    OR reason = 'reserve' OR reason = 'release' OR reason = 'ship'
    OR reason = 'counter' OR reason = 'bounced' OR reason = 'customer_return'
    OR reason = 'stocktake' OR reason = 'damaged' OR reason = 'lost'
    OR reason = 'internal' OR reason = 'other'
  ),
  source_entity text,
  source_id uuid,
  reverses_movement_id uuid,
  note text,
  actor_member_id uuid,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  CHECK (on_hand_delta <> 0 OR reserved_delta <> 0),
  CHECK ((source_entity IS NULL) = (source_id IS NULL)),
  UNIQUE (workspace_id, reverses_movement_id),
  FOREIGN KEY (workspace_id, stock_level_id) REFERENCES inventory.stock_level (workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, variant_id) REFERENCES catalog.variant (workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, reverses_movement_id) REFERENCES inventory.stock_movement (workspace_id, id) ON DELETE RESTRICT
);
SELECT platform.register_business_table('inventory.stock_movement'::regclass, 'workspace_id');
CREATE INDEX stock_movement_level ON inventory.stock_movement (workspace_id, stock_level_id, created_at DESC, id DESC);
CREATE INDEX stock_movement_variant ON inventory.stock_movement (workspace_id, variant_id);
CREATE INDEX stock_movement_source ON inventory.stock_movement (workspace_id, source_entity, source_id);
CREATE TRIGGER stock_movement_append_only BEFORE UPDATE OR DELETE ON inventory.stock_movement FOR EACH ROW EXECUTE FUNCTION platform.reject_row_change();
