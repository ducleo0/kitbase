CREATE SCHEMA orders;

-- K01-S06 (ADR-026 §1, §4, §6.1): the sales order header. Status, payment and
-- buyer start at the values the first story needs; money is integer đồng.
CREATE TABLE orders.sales_order (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  code text NOT NULL CHECK (code <> ''),
  status text NOT NULL DEFAULT 'new' CHECK (
    status = 'new' OR status = 'confirmed' OR status = 'shipping'
    OR status = 'completed' OR status = 'bounced' OR status = 'cancelled'
  ),
  payment text NOT NULL DEFAULT 'unpaid' CHECK (
    payment = 'unpaid' OR payment = 'partial' OR payment = 'paid'
    OR payment = 'refunded'
  ),
  buyer text NOT NULL DEFAULT 'walk_in' CHECK (buyer = 'walk_in'),
  -- Free-text note of the document; personal data, so never an audit column.
  note text,
  subtotal bigint NOT NULL CHECK (subtotal >= 0),
  total bigint NOT NULL CHECK (total >= 0),
  placed_at timestamptz NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, code)
);
SELECT platform.register_business_table('orders.sales_order'::regclass, 'workspace_id', ARRAY['code', 'status', 'payment', 'buyer', 'subtotal', 'total', 'placed_at', 'revision']);
ALTER TABLE orders.sales_order ADD COLUMN search_text text
  GENERATED ALWAYS AS (platform.vn_search(ARRAY[code], NULL)) STORED;
CREATE INDEX sales_order_search ON orders.sales_order USING gin (search_text public.gin_trgm_ops);
CREATE INDEX sales_order_code_sort ON orders.sales_order (workspace_id, code COLLATE "vi-x-icu", id);
CREATE INDEX sales_order_placed ON orders.sales_order (workspace_id, placed_at DESC, id);
CREATE INDEX sales_order_status ON orders.sales_order (workspace_id, status, placed_at);
CREATE INDEX sales_order_payment ON orders.sales_order (workspace_id, payment, placed_at);
CREATE INDEX sales_order_total ON orders.sales_order (workspace_id, total, id);

-- Each line keeps the name, SKU and price captured when the order was placed;
-- changing a product later does not change existing orders (K01-S06 AC2).
CREATE TABLE orders.order_line (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  order_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  item_name text NOT NULL CHECK (item_name <> ''),
  sku text CHECK (sku <> ''),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  amount bigint NOT NULL CHECK (amount >= 0),
  position integer NOT NULL CHECK (position >= 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, order_id) REFERENCES orders.sales_order (workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, variant_id) REFERENCES catalog.variant (workspace_id, id) ON DELETE RESTRICT
);
SELECT platform.register_business_table('orders.order_line'::regclass, 'workspace_id', ARRAY['order_id', 'variant_id', 'item_name', 'sku', 'quantity', 'unit_price', 'amount', 'position']);
CREATE INDEX order_line_order ON orders.order_line (workspace_id, order_id, position, id);
CREATE INDEX order_line_variant ON orders.order_line (workspace_id, variant_id);
CREATE INDEX order_line_position ON orders.order_line (workspace_id, position, id);

-- The note an order had before an edit, so undo can bring it back without the
-- note ever entering the journal (ADR-026 §3, personal data). No foreign key
-- to sales_order: only order_id is audited, and the rows outlive the order.
CREATE TABLE orders.order_snapshot (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  order_id uuid NOT NULL,
  note text,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
SELECT platform.register_business_table('orders.order_snapshot'::regclass, 'workspace_id', ARRAY['order_id']);
