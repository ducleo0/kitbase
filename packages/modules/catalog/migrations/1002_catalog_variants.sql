-- K01-S02: variants by up to two options (for example Màu × Size).
-- Additive only: existing products keep their single hidden variant, which
-- reads as position 1, selling, without option values.

-- Option names of a product; none = a single hidden variant. The values live
-- on the variants, in variant order. `variant_count` is kept by the commands.
-- `option_mode` says whether the product has options ('options') or is a
-- single hidden variant ('single'); the commands keep it with `option1_name`
-- so the admin offers "Thêm thuộc tính" or "Sửa thuộc tính" (ADR-026 §6.7).
ALTER TABLE catalog.product
  ADD COLUMN option1_name text CHECK (option1_name <> ''),
  ADD COLUMN option2_name text CHECK (option2_name <> ''),
  ADD COLUMN option_mode text NOT NULL DEFAULT 'single' CHECK (option_mode = 'single' OR option_mode = 'options'),
  ADD COLUMN variant_count integer NOT NULL DEFAULT 1 CHECK (variant_count > 0),
  ADD CONSTRAINT product_option_order CHECK (option2_name IS NULL OR option1_name IS NOT NULL),
  ADD CONSTRAINT product_option_mode CHECK ((option_mode = 'options') = (option1_name IS NOT NULL));

-- `name` is the display name "Product (Value 1 / Value 2)" written by the
-- commands (copy catalog.variant_name), so pickers, search and references read
-- one column. Option keys are the values in lower case: "M" and "m" are the
-- same value of one option. `position` orders the variants of a product; the
-- first one is the variant the product row copies.
ALTER TABLE catalog.variant
  ADD COLUMN name text CHECK (name <> ''),
  ADD COLUMN option1 text CHECK (option1 <> ''),
  ADD COLUMN option1_key text CHECK (option1_key <> ''),
  ADD COLUMN option2 text CHECK (option2 <> ''),
  ADD COLUMN option2_key text CHECK (option2_key <> ''),
  ADD COLUMN position integer NOT NULL DEFAULT 1 CHECK (position > 0),
  ADD COLUMN status text NOT NULL DEFAULT 'selling' CHECK (status = 'selling' OR status = 'stopped'),
  ADD CONSTRAINT variant_option1_key CHECK ((option1 IS NULL) = (option1_key IS NULL)),
  ADD CONSTRAINT variant_option2_key CHECK ((option2 IS NULL) = (option2_key IS NULL)),
  ADD CONSTRAINT variant_option_order CHECK (option2 IS NULL OR option1 IS NOT NULL),
  ADD CONSTRAINT variant_options_unique UNIQUE (workspace_id, product_id, option1_key, option2_key) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE catalog.variant ADD COLUMN search_text text
  GENERATED ALWAYS AS (platform.vn_search(ARRAY[name, sku, barcode], NULL)) STORED;
CREATE INDEX variant_search ON catalog.variant USING gin (search_text public.gin_trgm_ops);
CREATE INDEX variant_name ON catalog.variant (workspace_id, name COLLATE "vi-x-icu", id);
CREATE INDEX variant_price ON catalog.variant (workspace_id, price, id);
CREATE INDEX variant_updated ON catalog.variant (workspace_id, updated_at, id);

-- Option names before a change of options, so undo can bring them back.
ALTER TABLE catalog.product_snapshot
  ADD COLUMN option1_name text,
  ADD COLUMN option2_name text;

-- Values of variants before an option change, a variant edit or a removal.
-- Rows of one change share `snapshot_id`; undo inputs carry only IDs, so cost
-- never enters the journal.
CREATE TABLE catalog.variant_snapshot (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  product_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name text,
  option1 text,
  option2 text,
  position integer NOT NULL CHECK (position > 0),
  status text NOT NULL CHECK (status = 'selling' OR status = 'stopped'),
  sku text,
  barcode text,
  price bigint NOT NULL,
  cost bigint,
  track_stock boolean NOT NULL,
  allow_backorder boolean NOT NULL,
  variant_created_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
SELECT platform.register_business_table('catalog.variant_snapshot'::regclass, 'workspace_id', ARRAY['snapshot_id', 'variant_id']);
CREATE INDEX variant_snapshot_snapshot ON catalog.variant_snapshot (workspace_id, snapshot_id);
