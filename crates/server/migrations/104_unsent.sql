-- Syncing through a drive, a change is made here first and goes into the drive after (docs/local/drive.md#先存本机).

-- What is taken back for others' changes to go in under it is found by its key.
CREATE TABLE keyed_ai_notes (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- '' the root's
    folder_id TEXT NOT NULL,
    text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, folder_id)
) STRICT, WITHOUT ROWID;
INSERT INTO keyed_ai_notes SELECT user_id, ifnull(folder_id, ''), text, updated_at FROM ai_notes;
DROP TABLE ai_notes;
ALTER TABLE keyed_ai_notes RENAME TO ai_notes;

-- The changes made here and not in the drive yet, in the order they were made (drive/unsent.rs).
CREATE TABLE unsent (
    n INTEGER PRIMARY KEY,
    -- as it goes into a commit, packed
    item BLOB NOT NULL,
    -- what it was made from besides, for making it again, the day and time say: JSON
    made_from TEXT NOT NULL,
    token_id TEXT NOT NULL,
    -- its number in the log, and what the tool that made it answered
    seq INTEGER,
    reply TEXT,
    -- what takes it back: a changeset of SQLite's
    undo BLOB NOT NULL
) STRICT;

-- The numbers for tasks set aside for this device: from `next` up to `until`.
CREATE TABLE own_numbers (
    until INTEGER PRIMARY KEY,
    next INTEGER NOT NULL
) STRICT;
-- The numbers tasks were given before, only as changes are made again.
CREATE TABLE given_numbers (
    task_id TEXT PRIMARY KEY,
    number INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- The files here still to go into the drive.
CREATE TABLE to_upload (
    file_id TEXT PRIMARY KEY
) STRICT, WITHOUT ROWID;

-- The numbers changes had in the log before they were made again, which tools have told.
CREATE TABLE renumbered (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL
) STRICT;

-- The changes made here that came to nothing, made again: what each was, as it was to go into the drive, and why.
CREATE TABLE dropped (
    n INTEGER PRIMARY KEY,
    -- the change's id, and the last number it had in the log, if it was in it
    id TEXT,
    seq INTEGER,
    item BLOB NOT NULL,
    why TEXT NOT NULL,
    dropped_at INTEGER NOT NULL,
    -- whether the user was told
    told INTEGER NOT NULL DEFAULT 0
) STRICT;

-- By which the numbers set aside for this device are known as its own.
ALTER TABLE sync_state ADD COLUMN device TEXT NOT NULL DEFAULT '';
UPDATE sync_state SET device = lower(hex(randomblob(16)));
-- Whether the first generation is in the drive whole; and whether the changes of `unsent` are taken back now, to be made again.
ALTER TABLE sync_state ADD COLUMN made INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sync_state ADD COLUMN aside INTEGER NOT NULL DEFAULT 0;
-- This generation as nexttodo.json has it, which says where its history was before; and where that goes on, once the last commit of this
-- generation said so.
ALTER TABLE sync_state ADD COLUMN place TEXT;
ALTER TABLE sync_state ADD COLUMN moved TEXT;
