-- K01-S07 (ADR-026 §3.3, §3.4, §13.2; K01-S07 AC1-9): customer, recipient,
-- channel, discount and shipping fee on the order header, plus the pre-edit
-- header values on the snapshot for undo.
ALTER TABLE orders.sales_order
  ADD COLUMN contact_id uuid,
  ADD COLUMN channel text CHECK (
    channel = 'counter' OR channel = 'facebook' OR channel = 'zalo'
    OR channel = 'shopee' OR channel = 'tiktok' OR channel = 'website'
    OR channel = 'phone' OR channel = 'other'
  ),
  ADD COLUMN recipient_name text,
  ADD COLUMN recipient_phone text,
  ADD COLUMN address text,
  ADD COLUMN save_contact boolean NOT NULL DEFAULT false,
  ADD COLUMN discount text CHECK (discount = 'amount' OR discount = 'percent'),
  ADD COLUMN discount_value bigint NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  ADD COLUMN discount_amount bigint NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN shipping_fee bigint NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  ADD COLUMN assignee_member_id uuid,
  ADD COLUMN created_by_member_id uuid;
ALTER TABLE orders.sales_order ALTER COLUMN buyer DROP NOT NULL;
ALTER TABLE orders.sales_order
  ADD CONSTRAINT sales_order_contact_fk FOREIGN KEY (workspace_id, contact_id)
    REFERENCES contacts.contact (workspace_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT sales_order_assignee_fk
    FOREIGN KEY (workspace_id, assignee_member_id)
    REFERENCES identity.member (workspace_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT sales_order_created_by_fk
    FOREIGN KEY (workspace_id, created_by_member_id)
    REFERENCES identity.member (workspace_id, id) ON DELETE RESTRICT;
CREATE INDEX sales_order_contact ON orders.sales_order (workspace_id, contact_id);
CREATE INDEX sales_order_assignee ON orders.sales_order (workspace_id, assignee_member_id);
CREATE INDEX sales_order_created_by ON orders.sales_order (workspace_id, created_by_member_id);
CREATE INDEX sales_order_creator_placed ON orders.sales_order (workspace_id, created_by_member_id, placed_at DESC);
CREATE INDEX sales_order_contact_placed ON orders.sales_order (workspace_id, contact_id, placed_at DESC);

-- No foreign keys here: the journal audits only order_id and snapshot rows
-- outlive the order (K01-S06). Personal data stays out of the journal.
ALTER TABLE orders.order_snapshot
  ADD COLUMN header boolean NOT NULL DEFAULT false,
  ADD COLUMN contact_id uuid,
  ADD COLUMN channel text,
  ADD COLUMN recipient_name text,
  ADD COLUMN recipient_phone text,
  ADD COLUMN address text,
  ADD COLUMN discount text,
  ADD COLUMN discount_value bigint,
  ADD COLUMN discount_amount bigint,
  ADD COLUMN shipping_fee bigint,
  ADD COLUMN assignee_member_id uuid,
  ADD COLUMN buyer text;
