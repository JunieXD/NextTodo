-- When a folder was archived with all in it, if it is (docs/design.md#归档).
ALTER TABLE folders ADD COLUMN archived_at INTEGER;
