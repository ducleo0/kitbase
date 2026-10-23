CREATE TABLE shipment (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  order_id uuid NOT NULL,
  carrier text NOT NULL DEFAULT 'ghn',
  status text NOT NULL CHECK (status IN ('requested', 'created', 'picked', 'delivering', 'delivered', 'returned', 'failed')),
  tracking_code text,
  fee bigint,
  cod_amount bigint NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Một đơn chỉ có một vận đơn còn hiệu lực: bấm hai lần không tạo hai vận đơn (ADR-002 R7).
CREATE UNIQUE INDEX shipment_one_active ON shipment (workspace_id, order_id) WHERE status <> 'failed';
CREATE UNIQUE INDEX shipment_tracking ON shipment (workspace_id, tracking_code);
SELECT kb_business_table('shipment');
