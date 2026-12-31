//! The files of attachments and plugins' packages on their way into the drive, a few at once, beside the changes that attach them
//! (docs/local/drive.md#附件): `to_upload` has those still to go.

use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;

use nexttodo_core::model::FileId;
use rusqlite::{Connection, params};
use tokio::task::JoinSet;

use super::commit;
use super::remote::Remote;
use super::{BACKOFF, BIG_BACKOFF_MAX, Trouble};
use crate::error::ApiError;
use crate::files::Files;
use crate::rt::Instant;

/// How many go at once: some photos in the time of one.
pub(super) const AT_ONCE: usize = 3;

/// A file here still to go into the drive; or, `cleared` since (docs/local/drive.md#附件), to go from it once more: it may have come there
/// after it was deleted there.
#[derive(Clone, Copy)]
pub(super) struct Left {
    id: FileId,
    pub cleared: bool,
}

/// Those there are. Not one whose change came to nothing: another device never has a use for it.
pub(super) fn left(c: &Connection) -> rusqlite::Result<Vec<Left>> {
    c.prepare_cached("SELECT id, purged FROM files WHERE id IN (SELECT file_id FROM to_upload) AND NOT staged ORDER BY id")?
        .query_map([], |r| Ok(Left { id: r.get(0)?, cleared: r.get(1)? }))?
        .collect()
}

/// `done` is, unless its file was cleared meanwhile.
pub(super) fn forget(c: &Connection, done: Left) -> rusqlite::Result<()> {
    c.execute(
        "DELETE FROM to_upload WHERE file_id = ?1 AND (SELECT purged FROM files WHERE id = ?1) = ?2",
        params![done.id, done.cleared],
    )?;
    Ok(())
}

pub(super) struct Uploads {
    files: Arc<Files>,
    generation: String,
    /// Whether any is left to go, as last looked.
    left: bool,
    /// Each with the way it goes by.
    going: JoinSet<(Left, usize, Result<(), Trouble>)>,
    /// The files `going`.
    names: HashSet<FileId>,
    /// How many times the drive was reached another way.
    way: usize,
    /// Why one did not go, and until when none is tried.
    held_up: Option<(String, Instant)>,
    backoff: Duration,
}

impl Uploads {
    pub(super) fn new(files: Arc<Files>, generation: String) -> Uploads {
        Uploads { files, generation, left: false, going: JoinSet::new(), names: HashSet::new(), way: 0, held_up: None, backoff: BACKOFF }
    }

    /// Whether all are in the drive.
    pub(super) fn done(&self) -> bool {
        !self.left
    }

    pub(super) fn problem(&self) -> Option<String> {
        self.held_up.as_ref().map(|(why, _)| why.clone())
    }

    /// How long until those held up are tried again; none while one is on its way.
    pub(super) fn wait(&self) -> Option<Duration> {
        let (_, until) = self.held_up.as_ref().filter(|_| !self.done() && !self.going())?;
        Some(until.saturating_duration_since(Instant::now()))
    }

    /// Has those `left` go through `remote`, as many as may at once.
    pub(super) fn start(&mut self, remote: &Arc<dyn Remote>, left: Vec<Left>) {
        self.left = !left.is_empty();
        if self.done() {
            self.held_up = None;
        }
        if self.held_up.as_ref().is_some_and(|(_, until)| *until > Instant::now()) {
            return;
        }
        for one in left {
            if self.going.len() == AT_ONCE {
                return;
            }
            if !self.names.insert(one.id) {
                continue;
            }
            let (remote, files, generation, way) = (remote.clone(), self.files.clone(), self.generation.clone(), self.way);
            self.going.spawn(async move {
                let went = crate::spawn_blocking(move || {
                    if one.cleared {
                        return Ok(remote.delete(&commit::file_path(&generation, one.id))?);
                    }
                    put(remote.as_ref(), &files, &generation, one.id)
                });
                (one, way, went.await.expect("uploading a file panicked"))
            });
        }
    }

    pub(super) fn going(&self) -> bool {
        !self.going.is_empty()
    }

    /// Waits for one of those going: it, once it is done with. Cancel safe.
    pub(super) async fn next(&mut self) -> Option<Left> {
        let (one, way, went) = self.going.join_next().await?.expect("none is aborted");
        self.names.remove(&one.id);
        if way != self.way {
            return None;
        }
        match went {
            Ok(()) => {
                (self.held_up, self.backoff) = (None, BACKOFF);
                Some(one)
            }
            Err(trouble) => {
                tracing::warn!(?trouble, "a file did not go into the drive");
                self.held_up = Some((trouble.message(), Instant::now() + self.backoff));
                self.backoff = (self.backoff * 2).min(BIG_BACKOFF_MAX);
                None
            }
        }
    }

    /// Tries those held up again now, as someone is there.
    pub(super) fn hurry(&mut self) {
        self.held_up = None;
    }

    /// The drive is reached another way: it may be another copy of the folder. What is going there counts for nothing, and goes again
    /// once it has ended, for what is cleared not to come after it was deleted.
    pub(super) fn anew(&mut self) {
        self.way += 1;
        (self.held_up, self.backoff) = (None, BACKOFF);
    }
}

/// Puts file `id` of `generation` into the drive, when it is here: one not here was attached before, and is there already. So is one there
/// from an earlier try, whose answer was lost.
pub(super) fn put(r: &dyn Remote, files: &Files, generation: &str, id: FileId) -> Result<(), Trouble> {
    if let Some(bytes) = files.here(id).map_err(ApiError::from)? {
        r.create(&commit::file_path(generation, id), &bytes)?;
    }
    Ok(())
}
