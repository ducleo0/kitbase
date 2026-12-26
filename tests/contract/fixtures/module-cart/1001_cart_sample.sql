CREATE SCHEMA cart_sample;
CREATE TABLE cart_sample.item (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  sku text,
  price integer NOT NULL CHECK (price >= 0),
  active boolean NOT NULL DEFAULT true,
  tracked boolean NOT NULL DEFAULT true,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX item_title ON cart_sample.item (workspace_id, title COLLATE "vi-x-icu", id);
SELECT platform.register_business_table('cart_sample.item'::regclass, 'workspace_id', ARRAY['price', 'active', 'tracked']);
CREATE TABLE cart_sample.cart (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  party_code text,
  buyer text,
  phone text,
  channel text CHECK (channel = 'counter' OR channel = 'website'),
  state text NOT NULL DEFAULT 'open' CHECK (state = 'open' OR state = 'locked' OR state = 'void'),
  total integer NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX cart_title ON cart_sample.cart (workspace_id, title COLLATE "vi-x-icu", id);
CREATE INDEX cart_state ON cart_sample.cart (workspace_id, state, id);
-- Buyer and phone are personal data: never journal them.
SELECT platform.register_business_table('cart_sample.cart'::regclass, 'workspace_id', ARRAY['title', 'channel', 'state', 'total']);
CREATE TABLE cart_sample.cart_line (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  cart_id uuid NOT NULL,
  item_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  position integer NOT NULL CHECK (position >= 0),
  item_title text NOT NULL,
  amount integer NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, cart_id) REFERENCES cart_sample.cart(workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, item_id) REFERENCES cart_sample.item(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX cart_line_cart ON cart_sample.cart_line (workspace_id, cart_id, position, id);
CREATE INDEX cart_line_item ON cart_sample.cart_line (workspace_id, item_id);
CREATE INDEX cart_line_position ON cart_sample.cart_line (workspace_id, position, id);
SELECT platform.register_business_table('cart_sample.cart_line'::regclass, 'workspace_id', ARRAY['cart_id', 'item_id', 'quantity', 'unit_price', 'position', 'amount']);
