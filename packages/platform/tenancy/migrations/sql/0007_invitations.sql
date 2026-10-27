CREATE TABLE identity.invitation (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  email text NOT NULL CHECK (email = lower(btrim(email))),
  role text NOT NULL CHECK (role IN ('owner', 'staff')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  send_seq int NOT NULL DEFAULT 1 CHECK (send_seq > 0),
  expires_at timestamptz NOT NULL,
  invited_by uuid NOT NULL REFERENCES auth."user"(id),
  accepted_account_id uuid REFERENCES auth."user"(id),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id)
);
COMMENT ON COLUMN identity.invitation.email IS 'pii: normalized invitation email';
CREATE UNIQUE INDEX invitation_pending_email ON identity.invitation(workspace_id, email) WHERE status = 'pending';
CREATE INDEX invitation_email_lookup ON identity.invitation(email) WHERE status = 'pending';
SELECT platform.register_business_table('identity.invitation'::regclass, 'workspace_id', ARRAY['role','status','send_seq','expires_at','invited_by','revoked_at','accepted_account_id','accepted_at']);
GRANT SELECT ON identity.invitation TO kitbase_sys;
CREATE POLICY system_lookup ON identity.invitation FOR SELECT TO kitbase_sys USING (true);
