-- C16-S02 (ADR-021 §3, §8.3): values of fields a workspace adds to contacts.
-- Adding a NOT NULL column with a constant default only writes metadata; the
-- check is added NOT VALID then validated; no backfill, no business command.
-- Later releases never read or rewrite keys inside `custom`.
ALTER TABLE contacts.contact ADD COLUMN custom jsonb NOT NULL DEFAULT '{}';
ALTER TABLE contacts.contact ADD CONSTRAINT contact_custom_object CHECK (jsonb_typeof(custom) = 'object' AND octet_length(custom::text) <= 16384) NOT VALID;
ALTER TABLE contacts.contact VALIDATE CONSTRAINT contact_custom_object;
CREATE INDEX contact_custom ON contacts.contact USING gin (custom);
-- Undo restores custom values from the snapshot; older snapshots read '{}'.
ALTER TABLE contacts.contact_snapshot ADD COLUMN custom jsonb NOT NULL DEFAULT '{}';
