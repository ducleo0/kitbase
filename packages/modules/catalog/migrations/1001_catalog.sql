CREATE SCHEMA catalog;

-- K01-S01: one-level product groups. `name_key` is the name folded by the
-- commands (lower case, no diacritics, single spaces) so "Ao" and "Áo" collide.
CREATE TABLE catalog.category (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  name_key text NOT NULL CHECK (name_key <> ''),
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, name_key)
);
SELECT platform.register_business_table('catalog.category'::regclass, 'workspace_id', ARRAY['revision']);
ALTER TABLE catalog.category ADD COLUMN search_text text
  GENERATED ALWAYS AS (platform.vn_search(ARRAY[name], NULL)) STORED;
CREATE INDEX category_search ON catalog.category USING gin (search_text public.gin_trgm_ops);
CREATE INDEX category_name ON catalog.category (workspace_id, name COLLATE "vi-x-icu", id);
CREATE INDEX category_updated ON catalog.category (workspace_id, updated_at, id);

-- A product always has at least one variant; orders, stock and receipts point
-- at variants (ADR-026 §1). While a product has a single hidden variant, the
-- product row carries a copy of that variant's code, prices and stock flags so
-- the generated list, search and form work on one table. Only catalog commands
-- write either row, in the same transaction.
CREATE TABLE catalog.product (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  category_id uuid,
  status text NOT NULL CHECK (status = 'selling' OR status = 'stopped'),
  sku text CHECK (sku <> ''),
  barcode text CHECK (barcode <> ''),
  price bigint NOT NULL CHECK (price >= 0),
  cost bigint CHECK (cost >= 0),
  track_stock boolean NOT NULL,
  allow_backorder boolean NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, category_id) REFERENCES catalog.category (workspace_id, id) ON DELETE RESTRICT
);
SELECT platform.register_business_table('catalog.product'::regclass, 'workspace_id', ARRAY['revision']);
ALTER TABLE catalog.product ADD COLUMN search_text text
  GENERATED ALWAYS AS (platform.vn_search(ARRAY[name, sku, barcode], NULL)) STORED;
CREATE INDEX product_search ON catalog.product USING gin (search_text public.gin_trgm_ops);
CREATE INDEX product_category ON catalog.product (workspace_id, category_id);
CREATE INDEX product_name ON catalog.product (workspace_id, name COLLATE "vi-x-icu", id);
CREATE INDEX product_price ON catalog.product (workspace_id, price, id);
CREATE INDEX product_updated ON catalog.product (workspace_id, updated_at, id);

-- SKU and barcode are unique per workspace when present (NULLs never collide).
-- SKUs compare without case ("at-01" is "AT-01"): `sku` keeps the code as
-- typed and `sku_key`, its lower-case form written by the commands, is unique.
CREATE TABLE catalog.variant (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  product_id uuid NOT NULL,
  sku text CHECK (sku <> ''),
  sku_key text CHECK (sku_key <> ''),
  barcode text CHECK (barcode <> ''),
  price bigint NOT NULL CHECK (price >= 0),
  cost bigint CHECK (cost >= 0),
  track_stock boolean NOT NULL,
  allow_backorder boolean NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  CHECK ((sku IS NULL) = (sku_key IS NULL)),
  UNIQUE (workspace_id, sku_key),
  UNIQUE (workspace_id, barcode),
  FOREIGN KEY (workspace_id, product_id) REFERENCES catalog.product (workspace_id, id) ON DELETE RESTRICT
);
SELECT platform.register_business_table('catalog.variant'::regclass, 'workspace_id', ARRAY['product_id', 'revision']);
CREATE INDEX variant_product ON catalog.variant (workspace_id, product_id);

-- Values a product and its variant had before an update, a restore or an
-- undone creation. Undo inputs carry only IDs, so cost never enters the journal.
-- Rows outlive the product so that undoing an undo recreates it with the same IDs.
CREATE TABLE catalog.product_snapshot (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  product_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name text NOT NULL,
  category_id uuid,
  status text NOT NULL CHECK (status = 'selling' OR status = 'stopped'),
  sku text,
  barcode text,
  price bigint NOT NULL,
  cost bigint,
  track_stock boolean NOT NULL,
  allow_backorder boolean NOT NULL,
  product_created_at timestamptz NOT NULL,
  variant_id uuid NOT NULL,
  variant_revision integer NOT NULL CHECK (variant_revision > 0),
  variant_created_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
SELECT platform.register_business_table('catalog.product_snapshot'::regclass, 'workspace_id', ARRAY['product_id', 'revision']);
