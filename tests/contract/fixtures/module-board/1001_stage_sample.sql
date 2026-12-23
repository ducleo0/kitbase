CREATE SCHEMA stage_sample;
CREATE TABLE stage_sample.card (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (title <> ''),
  stage text NOT NULL CHECK (stage = 'todo' OR stage = 'doing' OR stage = 'review' OR stage = 'done'),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX card_title ON stage_sample.card (workspace_id, title, id);
CREATE INDEX card_stage ON stage_sample.card (workspace_id, stage);
-- Never journal the title; the stage is enough to detect intervening moves.
SELECT platform.register_business_table('stage_sample.card'::regclass, 'workspace_id', ARRAY['stage']);
