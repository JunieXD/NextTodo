//! The files of attachments on their way into the drive, a few at once, and the changes waiting for them: the
//! others go on meanwhile (docs/local/drive.md#附件).

use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;

use nexttodo_core::i18n;
use nexttodo_core::model::FileId;
use nexttodo_core::tr;
use tokio::task::JoinSet;

use super::commit;
use super::remote::{Created, Remote};
use super::{BACKOFF, BIG_BACKOFF_MAX, Request, Trouble};
use crate::error::ApiError;
use crate::files::Files;
use crate::rt::Instant;

/// How many go at once: some photos in the time of one.
pub(super) const AT_ONCE: usize = 3;

pub(super) struct Uploads {
    files: Arc<Files>,
    generation: String,
    /// Found in the drive as they are here, or put there: not sent again as a commit is tried again.
    there: HashSet<FileId>,
    /// The changes waiting for their files, in the order they came.
    waiting: Vec<Request>,
    going: JoinSet<(FileId, Result<bool, Trouble>)>,
    /// The files `going`.
    names: HashSet<FileId>,
    /// Why one did not go, and until when none is tried.
    held_up: Option<(String, Instant)>,
    backoff: Duration,
}

impl Uploads {
    pub(super) fn new(files: Arc<Files>, generation: String) -> Uploads {
        Uploads {
            files,
            generation,
            there: HashSet::new(),
            waiting: Vec::new(),
            going: JoinSet::new(),
            names: HashSet::new(),
            held_up: None,
            backoff: BACKOFF,
        }
    }

    /// Whether file `id` is known to be in the drive.
    pub(super) fn has(&self, id: FileId) -> bool {
        self.there.contains(&id)
    }

    /// File `id` was put into the drive, or found there.
    pub(super) fn found(&mut self, id: FileId) {
        self.there.insert(id);
    }

    /// Keeps `r` until its files are in the drive.
    pub(super) fn hold(&mut self, r: Request) {
        self.waiting.push(r);
    }

    /// Whether the files of `r` are known to be there.
    pub(super) fn ready(&self, r: &Request) -> bool {
        r.files().iter().all(|id| self.there.contains(id))
    }

    /// Whether no change waits for its files.
    pub(super) fn done(&self) -> bool {
        self.waiting.is_empty()
    }

    pub(super) fn problem(&self) -> Option<String> {
        self.held_up.as_ref().map(|(why, _)| why.clone())
    }

    /// How long until those held up are tried again; none while one is on its way.
    pub(super) fn wait(&self) -> Option<Duration> {
        let (_, until) = self.held_up.as_ref().filter(|_| !self.done() && !self.going())?;
        Some(until.saturating_duration_since(Instant::now()))
    }

    /// Has the files the changes wait for go through `remote`, as many as may at once.
    pub(super) fn start(&mut self, remote: &Arc<dyn Remote>) {
        self.waiting.retain(|r| !r.progress.given_up());
        if self.done() {
            self.held_up = None;
        }
        if self.held_up.as_ref().is_some_and(|(_, until)| *until > Instant::now()) {
            return;
        }
        for id in self.waiting.iter().flat_map(Request::files) {
            if self.going.len() == AT_ONCE {
                return;
            }
            if self.there.contains(&id) || !self.names.insert(id) {
                continue;
            }
            let (remote, files, generation) = (remote.clone(), self.files.clone(), self.generation.clone());
            self.going.spawn(async move {
                let went = crate::spawn_blocking(move || put(remote.as_ref(), &files, &generation, id)).await;
                (id, went.expect("uploading a file panicked"))
            });
        }
    }

    pub(super) fn going(&self) -> bool {
        !self.going.is_empty()
    }

    /// Waits for one of those going: the changes whose files are all in the drive then. Cancel safe.
    pub(super) async fn next(&mut self) -> Vec<Request> {
        let Some(went) = self.going.join_next().await else { return Vec::new() };
        let (id, went) = went.expect("none is aborted");
        self.names.remove(&id);
        match went {
            Ok(true) => {
                self.there.insert(id);
                (self.held_up, self.backoff) = (None, BACKOFF);
            }
            // Another device's file is there under this id.
            Ok(false) => {
                for mut r in self.waiting.extract_if(.., |r| r.files().contains(&id)) {
                    r.fail(i18n::answering_blocking(r.language, taken));
                }
            }
            Err(trouble) => {
                tracing::warn!(?trouble, "a file did not go into the drive");
                self.held_up = Some((trouble.message(), Instant::now() + self.backoff));
                self.backoff = (self.backoff * 2).min(BIG_BACKOFF_MAX);
            }
        }
        let there = &self.there;
        self.waiting.extract_if(.., |r| r.files().iter().all(|id| there.contains(id))).collect()
    }

    /// Tries those held up again now, as someone is there.
    pub(super) fn hurry(&mut self) {
        self.held_up = None;
    }

    /// The drive is reached another way: it may be another copy of the folder. What is going there counts for nothing.
    pub(super) fn forget(&mut self) {
        self.there.clear();
        self.names.clear();
        self.going = JoinSet::new();
        (self.held_up, self.backoff) = (None, BACKOFF);
    }

    /// The changes waiting, as syncing ends.
    pub(super) fn drain(&mut self) -> impl Iterator<Item = Request> + '_ {
        self.waiting.drain(..)
    }
}

/// What a change adding a file under an id another device's file has is told.
pub(super) fn taken() -> ApiError {
    ApiError::conflict(tr!("网盘中已有另一个文件使用了该附件 ID"))
}

/// Puts file `id` of `generation` into the drive, when it is here: one not here was attached before, and is there
/// already. Whether what is there is it.
pub(super) fn put(r: &dyn Remote, files: &Files, generation: &str, id: FileId) -> Result<bool, Trouble> {
    let Some(bytes) = files.here(id).map_err(ApiError::from)? else { return Ok(true) };
    let path = commit::file_path(generation, id);
    Ok(match r.create(&path, &bytes)? {
        Created::Written => true,
        // There from an earlier try, or another device's file under the same id.
        Created::Exists => r.get(&path)?.is_some_and(|there| there == bytes),
    })
}
