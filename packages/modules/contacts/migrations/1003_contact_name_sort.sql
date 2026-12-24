-- C05-S16: contacts sort by name in Vietnamese order (ADR-024 §3). The index
-- uses the same ICU collation as the list query, or it cannot serve the sort.
CREATE INDEX contact_name ON contacts.contact (workspace_id, name COLLATE "vi-x-icu", id);
