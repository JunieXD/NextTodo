-- What a change was asked to do and what it did are kept in one, packed (docs/data-model.md#mutations): `packed()` and what reads it are
-- the server's (store/log.rs).
CREATE TABLE packed_mutations (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_id TEXT NOT NULL,
    actor TEXT,
    plugin TEXT,
    created_at INTEGER NOT NULL,
    hidden TEXT,
    -- both cleared once no one keeps the change; the row stays so the id is still recognised
    packed BLOB,
    -- what the tool that made the change answered, given again when the same call is retried
    reply TEXT
) STRICT;
INSERT INTO packed_mutations (seq, id, owner_id, token_id, actor, plugin, created_at, hidden, packed, reply)
    SELECT seq, id, owner_id, token_id, actor, plugin, created_at, hidden, packed(ops, effects), reply FROM mutations;
-- Numbers go on from the last one given, which may be past the last there.
DELETE FROM sqlite_sequence WHERE name = 'packed_mutations';
INSERT INTO sqlite_sequence (name, seq) SELECT 'packed_mutations', seq FROM sqlite_sequence WHERE name = 'mutations';
DROP TABLE mutations;
ALTER TABLE packed_mutations RENAME TO mutations;
CREATE INDEX mutations_owner ON mutations (owner_id, seq);

-- Packages plugins no longer keep, nothing bringing them back, go with the next clearing. An attachment's file says whose it was.
UPDATE files SET unused_at = 0 WHERE type = 'application/zip' AND old_of IS NULL AND unused_at > created_at AND NOT purged;
