CREATE SCHEMA slip_sample;
CREATE TABLE slip_sample.item (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  price integer NOT NULL CHECK (price >= 0),
  cost integer NOT NULL DEFAULT 0 CHECK (cost >= 0),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX item_title ON slip_sample.item (workspace_id, title COLLATE "vi-x-icu", id);
SELECT platform.register_business_table('slip_sample.item'::regclass, 'workspace_id', ARRAY['price', 'active']);
CREATE TABLE slip_sample.slip (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  rush text NOT NULL DEFAULT 'no' CHECK (rush = 'no' OR rush = 'yes'),
  subtotal integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX slip_title ON slip_sample.slip (workspace_id, title COLLATE "vi-x-icu", id);
SELECT platform.register_business_table('slip_sample.slip'::regclass, 'workspace_id', ARRAY['rush', 'subtotal', 'total']);
CREATE TABLE slip_sample.slip_line (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  slip_id uuid NOT NULL,
  item_id uuid NOT NULL,
  quantity text NOT NULL CHECK (quantity <> ''),
  note text,
  position integer NOT NULL CHECK (position >= 0),
  item_title text NOT NULL,
  amount integer NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, slip_id) REFERENCES slip_sample.slip(workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, item_id) REFERENCES slip_sample.item(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX slip_line_slip ON slip_sample.slip_line (workspace_id, slip_id, position, id);
CREATE INDEX slip_line_item ON slip_sample.slip_line (workspace_id, item_id);
CREATE INDEX slip_line_position ON slip_sample.slip_line (workspace_id, position, id);
-- The note is free text a customer may have dictated: never journal it.
SELECT platform.register_business_table('slip_sample.slip_line'::regclass, 'workspace_id', ARRAY['slip_id', 'item_id', 'quantity', 'position', 'amount']);
