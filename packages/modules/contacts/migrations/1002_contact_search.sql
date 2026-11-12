ALTER TABLE contacts.contact ADD COLUMN search_text text
  GENERATED ALWAYS AS (platform.vn_search(ARRAY[name], ARRAY[phone])) STORED;
CREATE INDEX contact_search ON contacts.contact USING gin (search_text public.gin_trgm_ops);
CREATE INDEX contact_updated ON contacts.contact (workspace_id, updated_at);
