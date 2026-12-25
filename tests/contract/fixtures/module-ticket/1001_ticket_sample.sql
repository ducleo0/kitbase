CREATE SCHEMA ticket_sample;
CREATE TABLE ticket_sample.ticket (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  state text NOT NULL DEFAULT 'open' CHECK (state = 'open' OR state = 'sent' OR state = 'done' OR state = 'void'),
  carrier text,
  tracking text,
  void_reason text,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX ticket_title ON ticket_sample.ticket (workspace_id, title COLLATE "vi-x-icu", id);
CREATE INDEX ticket_state ON ticket_sample.ticket (workspace_id, state, id);
-- The void reason is free text a customer may have dictated: never journal it.
SELECT platform.register_business_table('ticket_sample.ticket'::regclass, 'workspace_id', ARRAY['state', 'carrier', 'tracking']);
CREATE TABLE ticket_sample.payment (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  note text,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, ticket_id) REFERENCES ticket_sample.ticket(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX payment_ticket ON ticket_sample.payment (workspace_id, ticket_id, id);
CREATE INDEX payment_amount ON ticket_sample.payment (workspace_id, amount, id);
SELECT platform.register_business_table('ticket_sample.payment'::regclass, 'workspace_id', ARRAY['ticket_id', 'amount']);
