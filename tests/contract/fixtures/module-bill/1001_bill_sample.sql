CREATE SCHEMA bill_sample;
CREATE TABLE bill_sample.bill (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  code text NOT NULL CHECK (code <> ''),
  state text NOT NULL DEFAULT 'open' CHECK (state = 'open' OR state = 'done' OR state = 'void'),
  total integer NOT NULL CHECK (total >= 0),
  paid integer NOT NULL DEFAULT 0 CHECK (paid >= 0),
  due integer NOT NULL DEFAULT 0,
  refunded integer,
  memo text,
  cancel_reason text,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX bill_code ON bill_sample.bill (workspace_id, code COLLATE "vi-x-icu", id);
CREATE INDEX bill_state ON bill_sample.bill (workspace_id, state, id);
-- Memo and cancel reason are free text a customer may have dictated: never journal them.
SELECT platform.register_business_table('bill_sample.bill'::regclass, 'workspace_id', ARRAY['state', 'total', 'paid', 'due', 'refunded']);
CREATE TABLE bill_sample.payment (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  bill_id uuid NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, bill_id) REFERENCES bill_sample.bill(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX payment_bill ON bill_sample.payment (workspace_id, bill_id, id);
SELECT platform.register_business_table('bill_sample.payment'::regclass, 'workspace_id', ARRAY['bill_id', 'amount']);
