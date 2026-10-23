CREATE TABLE sales_order (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  code text NOT NULL,
  customer_id uuid NOT NULL REFERENCES customer(id),
  channel text NOT NULL CHECK (channel IN ('chat', 'web', 'manual')),
  status text NOT NULL CHECK (status IN ('new', 'confirmed', 'shipping', 'delivered', 'returned', 'cancelled')),
  payment text NOT NULL CHECK (payment IN ('cod', 'transfer')),
  paid boolean NOT NULL DEFAULT false,
  subtotal bigint NOT NULL,
  shipping_fee bigint NOT NULL DEFAULT 0,
  discount bigint NOT NULL DEFAULT 0,
  total bigint NOT NULL,
  ship_name text NOT NULL,
  ship_phone text NOT NULL,
  ship_address text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);
CREATE INDEX sales_order_ws_status ON sales_order (workspace_id, status, created_at DESC);
SELECT kb_business_table('sales_order');

CREATE TABLE order_line (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  order_id uuid NOT NULL REFERENCES sales_order(id),
  product_id uuid NOT NULL,
  name text NOT NULL,
  unit_price bigint NOT NULL,
  qty int NOT NULL CHECK (qty > 0)
);
CREATE INDEX order_line_order ON order_line (order_id);
SELECT kb_business_table('order_line');
