//! Attachments and the files kept.

use super::{SUBTREE, all};
use nexttodo_core::model::{AiJobId, Attachment, AttachmentId, FileId, FileSize, FolderId, Holder, MediaType, PluginId, Release, TaskId};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

/// Attachments, with what their files are.
pub(super) const ATTACHMENTS: &str =
    "SELECT a.id, a.task_id, a.job_id, a.name, f.type, f.size, a.created_at, a.file_id FROM attachments a JOIN files f ON f.id = a.file_id";

pub(super) fn attachment_row(r: &Row) -> rusqlite::Result<Attachment> {
    // One of the two, as the table checks.
    let holder = match r.get::<_, Option<TaskId>>(1)? {
        Some(t) => Holder::Task(t),
        None => Holder::Job(r.get(2)?),
    };
    Ok(Attachment {
        id: r.get(0)?,
        holder,
        name: r.get(3)?,
        media_type: r.get(4)?,
        size: r.get(5)?,
        created_at: r.get(6)?,
        file: r.get(7)?,
    })
}

fn holder_columns(h: Holder) -> (Option<TaskId>, Option<AiJobId>) {
    match h {
        Holder::Task(t) => (Some(t), None),
        Holder::Job(j) => (None, Some(j)),
    }
}

pub fn load_attachment(c: &Connection, id: AttachmentId) -> rusqlite::Result<Option<Attachment>> {
    c.query_row(&format!("{ATTACHMENTS} WHERE a.id = ?1"), [id], attachment_row).optional()
}

/// The attachment that has file `id` now.
pub fn file_attachment(c: &Connection, id: FileId) -> rusqlite::Result<Option<Attachment>> {
    c.query_row(&format!("{ATTACHMENTS} WHERE a.file_id = ?1"), [id], attachment_row).optional()
}

/// The attachment file `id` is the content of: now, or before it was saved back, kept for undoing that.
pub fn file_holder(c: &Connection, id: FileId) -> rusqlite::Result<Option<Attachment>> {
    c.query_row(&format!("{ATTACHMENTS} WHERE a.file_id = ?1 OR a.id = (SELECT old_of FROM files WHERE id = ?1)"), [id], attachment_row)
        .optional()
}

/// A task's attachments, in the order they were added.
pub fn task_attachments(c: &Connection, task: TaskId) -> rusqlite::Result<Vec<Attachment>> {
    all(c, &format!("{ATTACHMENTS} WHERE a.task_id = ?1 ORDER BY a.id"), [task], attachment_row)
}

pub fn job_attachments(c: &Connection, job: AiJobId) -> rusqlite::Result<Vec<Attachment>> {
    all(c, &format!("{ATTACHMENTS} WHERE a.job_id = ?1 ORDER BY a.id"), [job], attachment_row)
}

/// The attachments of the tasks in the subtree rooted at `id`.
pub fn subtree_attachments(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<Attachment>> {
    all(
        c,
        &format!(
            "{SUBTREE} {ATTACHMENTS}
             WHERE a.task_id IN (SELECT id FROM tasks WHERE folder_id IN (SELECT id FROM sub)) ORDER BY a.id"
        ),
        [id],
        attachment_row,
    )
}

/// Attaches its file, which is then in use.
pub fn insert_attachment(c: &Connection, a: &Attachment) -> rusqlite::Result<()> {
    let (task, job) = holder_columns(a.holder);
    c.execute(
        "INSERT INTO attachments (id, file_id, task_id, job_id, name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![a.id, a.file, task, job, a.name, a.created_at],
    )?;
    in_use(c, a.file)
}

/// Updates attachment `before` to `after`. One whose file changed keeps the one it had from `now` on, as
/// one of the newest it had, for undoing that (docs/design/attachments.md#电脑上改了自动存回); older
/// ones are unused from then on, cleared next.
pub fn update_attachment(c: &Connection, before: &Attachment, after: &Attachment, now: i64) -> rusqlite::Result<()> {
    let (task, job) = holder_columns(after.holder);
    c.execute(
        "UPDATE attachments SET file_id = ?2, task_id = ?3, job_id = ?4, name = ?5 WHERE id = ?1",
        params![after.id, after.file, task, job, after.name],
    )?;
    if after.file != before.file {
        c.execute("UPDATE files SET unused_at = ?2, old_of = ?3 WHERE id = ?1", params![before.file, now, after.id])?;
        in_use(c, after.file)?;
        c.execute(
            "UPDATE files SET unused_at = 0 WHERE id IN (
                 SELECT id FROM files WHERE old_of = ?1 AND unused_at > 0 AND NOT purged ORDER BY unused_at DESC, id DESC LIMIT -1 OFFSET ?2
             )",
            params![after.id, OLD_FILES_KEPT],
        )?;
    }
    Ok(())
}

/// How many files an attachment had before are kept for undoing.
const OLD_FILES_KEPT: i64 = 3;

/// Attached here, a file uploaded while syncing through a drive is no longer this device's alone: syncing
/// stopped since. Through a drive the trial that attaches it is rolled back, and reading in the commit says so.
pub(super) fn in_use(c: &Connection, file: FileId) -> rusqlite::Result<()> {
    c.execute("UPDATE files SET unused_at = NULL, old_of = NULL, staged = 0 WHERE id = ?1", [file])?;
    Ok(())
}

/// A plugin's package no longer kept, cleared next: undoing leaves plugins as they are. Nor one to install as downloaded from
/// GitHub, so that a request to install it made while it was offered, put in after the blocklist had it dropped, is refused.
pub(super) fn unused(c: &Connection, file: FileId) -> rusqlite::Result<()> {
    c.execute("UPDATE files SET unused_at = 0, release = NULL WHERE id = ?1", [file])?;
    Ok(())
}

/// Deletes the attachment; its file is unused from `now` on, kept as the attachment's for undoing it.
pub fn delete_attachment(c: &Connection, a: &Attachment, now: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM attachments WHERE id = ?1", [a.id])?;
    c.execute("UPDATE files SET unused_at = ?2, old_of = ?3 WHERE id = ?1", params![a.file, now, a.id])?;
    Ok(())
}

/// A file uploaded, as recorded.
pub struct StoredFile {
    pub owner: String,
    pub media_type: MediaType,
    pub size: FileSize,
}

/// The file `id`, none once it was cleared through a drive (docs/local/drive.md#附件).
pub fn load_file(c: &Connection, id: FileId) -> rusqlite::Result<Option<StoredFile>> {
    c.query_row("SELECT owner_id, type, size FROM files WHERE id = ?1 AND NOT purged", [id], |r| {
        Ok(StoredFile { owner: r.get(0)?, media_type: r.get(1)?, size: r.get(2)? })
    })
    .optional()
}

/// Records a file just uploaded, not attached yet; `staged` on this device alone, syncing through a
/// drive, until it is attached in a commit.
pub fn insert_file(c: &Connection, id: FileId, f: &StoredFile, now: i64, staged: bool) -> rusqlite::Result<()> {
    c.execute(
        "INSERT INTO files (id, owner_id, type, size, created_at, unused_at, staged) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)",
        params![id, f.owner, f.media_type, f.size, now, staged],
    )?;
    Ok(())
}

/// A plugin's package the server downloaded from a release of GitHub repository `plugin`.
#[derive(Clone, Serialize, Deserialize)]
pub struct Fetched {
    pub plugin: PluginId,
    #[serde(flatten)]
    pub release: Release,
}

/// Records that file `id` is the package `fetched` says.
pub fn set_fetched(c: &Connection, id: FileId, fetched: &Fetched) -> rusqlite::Result<()> {
    c.execute("UPDATE files SET release = ?2 WHERE id = ?1", params![id, serde_json::to_string(fetched).expect("plain data")])?;
    Ok(())
}

/// Where file `id` was downloaded from, if the server downloaded it.
pub fn fetched(c: &Connection, id: FileId) -> rusqlite::Result<Option<Fetched>> {
    let release: Option<String> = c.query_row("SELECT release FROM files WHERE id = ?1", [id], |r| r.get(0)).optional()?.flatten();
    release
        .map(|s| {
            serde_json::from_str(&s).map_err(|e| rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e)))
        })
        .transpose()
}

/// Gives file `id` the type `media_type`, for what its bytes were uploaded without one.
pub fn set_file_type(c: &Connection, id: FileId, media_type: &MediaType) -> rusqlite::Result<()> {
    c.execute("UPDATE files SET type = ?2 WHERE id = ?1", params![id, media_type])?;
    Ok(())
}

/// The files not cleared, by id with their sizes: those in use, and those no longer, which undoing may
/// bring back until they are.
pub fn kept_files(c: &Connection) -> rusqlite::Result<Vec<(FileId, FileSize)>> {
    c.prepare("SELECT id, size FROM files WHERE NOT purged")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect()
}

/// Those of them the devices syncing through a drive share: not one uploaded here and not attached yet.
pub fn shared_files(c: &Connection) -> rusqlite::Result<Vec<(FileId, FileSize)>> {
    c.prepare("SELECT id, size FROM files WHERE NOT purged AND NOT staged ORDER BY id")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect()
}

/// Whether file `id` was cleared through a drive: its id can't be used again.
pub fn file_purged(c: &Connection, id: FileId) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM files WHERE id = ?1 AND purged)", [id], |r| r.get(0))
}

/// Whether file `id` is or was an attachment's: added with it, or having it now or before; or a plugin's
/// package now. A file is used once.
pub fn file_taken(c: &Connection, id: FileId) -> rusqlite::Result<bool> {
    c.query_row(
        "SELECT EXISTS (SELECT 1 FROM attachments WHERE id = ?1 OR file_id = ?1) OR EXISTS (SELECT 1 FROM files WHERE id = ?1 AND old_of IS NOT NULL)
             OR EXISTS (SELECT 1 FROM plugins WHERE ?1 IN (package ->> '$.file', package ->> '$.previous.file', package ->> '$.pending.file'))",
        [id],
        |r| r.get(0),
    )
}
