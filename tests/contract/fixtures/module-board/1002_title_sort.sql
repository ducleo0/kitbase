-- C05-S16: sorted text columns need the Vietnamese ICU collation index.
CREATE INDEX card_title_vi ON stage_sample.card (workspace_id, title COLLATE "vi-x-icu", id);
