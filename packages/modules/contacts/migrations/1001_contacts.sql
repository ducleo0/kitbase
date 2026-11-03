CREATE SCHEMA contacts;

-- Personal data (name, phone, email, note) is never an audit column: the journal
-- keeps only the revision, and undo restores values from contact_snapshot.
CREATE TABLE contacts.contact (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  name text NOT NULL CHECK (name <> ''),
  phone text,
  email text,
  note text,
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, phone)
);
SELECT platform.register_business_table('contacts.contact'::regclass, 'workspace_id', ARRAY['revision']);

-- Values a contact had before an update, a restore or an undone creation. Rows
-- outlive the contact so that undoing an undo can recreate it with the same ID.
CREATE TABLE contacts.contact_snapshot (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  contact_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name text NOT NULL,
  phone text,
  email text,
  note text,
  contact_created_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
SELECT platform.register_business_table('contacts.contact_snapshot'::regclass, 'workspace_id', ARRAY['contact_id', 'revision']);
