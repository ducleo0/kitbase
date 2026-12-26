-- C16-S04 (ADR-025 §3.1, §3.4): Relation fields may link to a contact. The
-- core trigger refuses deleting a contact still linked from a `custom` value.
SELECT platform.register_relation_target('contacts.contact'::regclass);
