-- Lõi nền tảng: workspace, Lớp lệnh (ADR-002), nhật ký, outbox (ADR-004), hội thoại agent.
-- Mọi bảng có workspace_id và RLS ép buộc (ADR-003).

CREATE OR REPLACE FUNCTION kb_ws() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.workspace_id', true), '')::uuid
$$;

CREATE TABLE workspace (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kit text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE command_run (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  source text NOT NULL CHECK (source IN ('user', 'agent', 'system', 'webhook', 'seed')),
  actor text,
  changeset_id uuid,
  commands jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('applied', 'rejected', 'failed')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  command_run_id uuid NOT NULL,
  table_name text NOT NULL,
  row_id text NOT NULL,
  op text NOT NULL,
  before jsonb,
  after jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_run ON audit_log (workspace_id, command_run_id);

CREATE TABLE changeset (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  status text NOT NULL CHECK (status IN ('draft', 'applied', 'discarded', 'stale', 'failed')),
  source text NOT NULL,
  summary text NOT NULL,
  commands jsonb NOT NULL,
  ids jsonb NOT NULL,
  diff jsonb NOT NULL,
  fingerprint text NOT NULL,
  has_external boolean NOT NULL DEFAULT false,
  error text,
  applied_run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX changeset_ws_status ON changeset (workspace_id, status, created_at DESC);

CREATE TABLE outbox_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  command_run_id uuid NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  last_error text
);
CREATE INDEX outbox_pending ON outbox_event (id) WHERE processed_at IS NULL;

CREATE TABLE agent_message (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspace(id),
  conversation_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_message_conv ON agent_message (workspace_id, conversation_id, id);

-- Ghi nhật ký và chặn mọi lối ghi không đi qua Lớp lệnh (ADR-002).
CREATE OR REPLACE FUNCTION kb_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  run text := current_setting('app.command_run_id', true);
BEGIN
  IF run IS NULL OR run = '' THEN
    RAISE EXCEPTION 'Ghi vào bảng % ngoài Lớp lệnh bị chặn', TG_TABLE_NAME;
  END IF;
  INSERT INTO audit_log (workspace_id, command_run_id, table_name, row_id, op, before, after)
  VALUES (
    coalesce(NEW.workspace_id, OLD.workspace_id), run::uuid, TG_TABLE_NAME,
    coalesce(NEW.id, OLD.id)::text, TG_OP,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
  );
  RETURN coalesce(NEW, OLD);
END $$;

-- Bật RLS ép buộc cho một bảng có workspace_id.
CREATE OR REPLACE FUNCTION kb_protect(tbl regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
  EXECUTE format('CREATE POLICY ws_isolation ON %s USING (workspace_id = kb_ws()) WITH CHECK (workspace_id = kb_ws())', tbl);
END $$;

-- Bảng dữ liệu nghiệp vụ: RLS + nhật ký + chặn ghi ngoài lệnh.
CREATE OR REPLACE FUNCTION kb_business_table(tbl regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM kb_protect(tbl);
  EXECUTE format('CREATE TRIGGER kb_audit AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION kb_audit()', tbl);
END $$;

ALTER TABLE workspace ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace FORCE ROW LEVEL SECURITY;
CREATE POLICY ws_isolation ON workspace USING (id = kb_ws());

SELECT kb_protect('command_run');
SELECT kb_protect('audit_log');
SELECT kb_protect('changeset');
SELECT kb_protect('outbox_event');
SELECT kb_protect('agent_message');

-- Hai hàm hệ thống chạy với quyền chủ sở hữu (thay cho role kitbase_sys ở bản xem trước):
-- liệt kê workspace cho màn chọn shop khi dev, và lấy outbox chờ xử lý của mọi workspace.
CREATE OR REPLACE FUNCTION kb_list_workspaces() RETURNS TABLE (id uuid, name text, kit text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, name, kit FROM workspace ORDER BY created_at
$$;

CREATE OR REPLACE FUNCTION kb_outbox_pending(lim int) RETURNS TABLE (id bigint, workspace_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, workspace_id FROM outbox_event
  WHERE processed_at IS NULL AND attempts < 8
  ORDER BY id LIMIT lim
$$;
