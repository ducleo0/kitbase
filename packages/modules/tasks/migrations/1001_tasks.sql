CREATE SCHEMA tasks;
CREATE TABLE tasks.task (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  note text,
  due_date date,
  status text NOT NULL CHECK (status = 'todo' OR status = 'doing' OR status = 'done' OR status = 'cancelled'),
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
-- Never journal title/note. Revision detects all intervening writes for undo.
SELECT platform.register_business_table('tasks.task'::regclass, 'workspace_id', ARRAY['revision', 'status']);
CREATE TABLE tasks.task_snapshot (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  task_id uuid NOT NULL,
  title text NOT NULL,
  note text,
  due_date date,
  status text NOT NULL CHECK (status = 'todo' OR status = 'doing' OR status = 'done' OR status = 'cancelled'),
  revision integer NOT NULL CHECK (revision > 0),
  task_created_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
SELECT platform.register_business_table('tasks.task_snapshot'::regclass, 'workspace_id', ARRAY['task_id', 'revision']);
