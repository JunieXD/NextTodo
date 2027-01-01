//! The files of attachments and plugins' packages on their way into the drive, a few at once, beside the changes that attach them
//! (docs/local/drive.md#附件): `to_upload` has those still to go. And those on their way into the next generation, as the history is moved
//! there (docs/local/drive.md#换一代).

use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;

use nexttodo_core::model::{FileId, FileSize};
use rusqlite::{Connection, params};
use tokio::task::JoinSet;

use super::commit;
use super::{BACKOFF, BIG_BACKOFF_MAX, Reached, Trouble};
use crate::error::ApiError;
use crate::files::Files;
use crate::rt::Instant;
use crate::store;

/// How many go at once: some photos in the time of one.
const AT_ONCE: usize = 3;
/// How many go before the drive's pace for many is kept to (`Remote::between_files`).
const AT_FIRST: u32 = 60;

/// Where a file has to go.
#[derive(Clone, Copy, Debug)]
pub(super) enum Going {
    /// From here into the drive.
    Up(FileId),
    /// From the drive once more: cleared (docs/local/drive.md#附件), it may have come there after it was deleted there.
    Out(FileId),
    /// Into the next generation.
    Over(FileId, FileSize),
}

impl Going {
    fn id(self) -> FileId {
        match self {
            Going::Up(id) | Going::Out(id) | Going::Over(id, _) => id,
        }
    }
}

/// Those to go into the drive or out of it. Not one whose change came to nothing: another device never has a use for it.
pub(super) fn left(c: &Connection) -> rusqlite::Result<Vec<Going>> {
    c.prepare_cached("SELECT id, purged FROM files WHERE id IN (SELECT file_id FROM to_upload) AND NOT staged ORDER BY id")?
        .query_map([], |r| Ok(if r.get(1)? { Going::Out(r.get(0)?) } else { Going::Up(r.get(0)?) }))?
        .collect()
}

/// Notes those of the files in use here that are not among `there`, the names of those in the drive, to go there.
pub(super) fn missing(c: &Connection, files: &Files, there: &[String]) -> Result<(), ApiError> {
    let there: HashSet<&str> = there.iter().map(String::as_str).collect();
    for (id, _) in store::shared_files(c)? {
        if !there.contains(id.to_string().as_str()) && files.is_here(id)? {
            c.execute("INSERT OR IGNORE INTO to_upload (file_id) VALUES (?1)", [id])?;
        }
    }
    Ok(())
}

/// `done` is, unless its file was cleared meanwhile.
pub(super) fn forget(c: &Connection, done: Going) -> rusqlite::Result<()> {
    c.execute(
        "DELETE FROM to_upload WHERE file_id = ?1 AND (SELECT purged FROM files WHERE id = ?1) = ?2",
        params![done.id(), matches!(done, Going::Out(_))],
    )?;
    Ok(())
}

pub(super) struct Uploads {
    files: Arc<Files>,
    /// Whether any is left to go into the drive or out of it, as last looked.
    left: bool,
    /// Whether one is to go once it may.
    waiting: bool,
    /// Each with the way it goes by, and whether it was anywhere to be had.
    going: JoinSet<(Going, usize, Result<bool, Trouble>)>,
    /// The files `going`.
    names: HashSet<FileId>,
    /// How many times where they go changed.
    way: usize,
    /// Why one did not go, and until when none is tried.
    held_up: Option<(String, Instant)>,
    backoff: Duration,
    /// The drive's pace for many, and up to when it is taken by those that went.
    pace: Duration,
    taken: Instant,
}

impl Uploads {
    pub(super) fn new(files: Arc<Files>) -> Uploads {
        Uploads {
            files,
            left: false,
            waiting: false,
            going: JoinSet::new(),
            names: HashSet::new(),
            way: 0,
            held_up: None,
            backoff: BACKOFF,
            pace: Duration::ZERO,
            taken: Instant::now(),
        }
    }

    /// Whether all are in the drive.
    pub(super) fn done(&self) -> bool {
        !self.left
    }

    pub(super) fn problem(&self) -> Option<String> {
        self.held_up.as_ref().map(|(why, _)| why.clone())
    }

    /// When the next one may go.
    fn free(&self) -> Option<Instant> {
        self.held_up.as_ref().map(|(_, until)| *until).max(self.taken.checked_sub(self.pace * AT_FIRST))
    }

    /// How long until one may go again; none while one is on its way.
    pub(super) fn wait(&self) -> Option<Duration> {
        (self.waiting && !self.going()).then(|| self.free().map_or(Duration::ZERO, |at| at.saturating_duration_since(Instant::now())))
    }

    /// Has those `left` go through the drive as it is reached `here`, and after them those to go `over`, into the generation given with
    /// them: as many as may at once.
    pub(super) fn start(&mut self, here: &Reached, left: Vec<Going>, over: Option<(&Reached, &[(FileId, FileSize)])>) {
        self.left = !left.is_empty();
        self.pace = here.plain.between_files();
        let over = over.into_iter().flat_map(|(to, files)| files.iter().map(move |&(id, size)| (Going::Over(id, size), to)));
        let mut all = left.into_iter().map(|one| (one, here)).chain(over).peekable();
        if all.peek().is_none() {
            self.held_up = None;
        }
        self.waiting = false;
        for (one, to) in all {
            // One after another, where one has to go to both.
            if self.names.contains(&one.id()) {
                continue;
            }
            let now = Instant::now();
            if self.going.len() == AT_ONCE || self.free().is_some_and(|at| at > now) {
                self.waiting = true;
                return;
            }
            self.names.insert(one.id());
            self.taken = self.taken.max(now) + self.pace;
            let (from, to, files, way) = (here.clone(), to.clone(), self.files.clone(), self.way);
            self.going.spawn(async move {
                let went = crate::spawn_blocking(move || go(&from, &to, &files, one)).await;
                (one, way, went.expect("moving a file panicked"))
            });
        }
    }

    pub(super) fn going(&self) -> bool {
        !self.going.is_empty()
    }

    /// Waits for one of those going: it, once it is done with, and whether it was anywhere to be had. Cancel safe.
    pub(super) async fn next(&mut self) -> Option<(Going, bool)> {
        let (one, way, went) = self.going.join_next().await?.expect("none is aborted");
        self.names.remove(&one.id());
        if way != self.way {
            return None;
        }
        match went {
            Ok(there) => {
                (self.held_up, self.backoff) = (None, BACKOFF);
                Some((one, there))
            }
            Err(trouble) => {
                tracing::warn!(?trouble, ?one, "a file did not go where it is to");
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

    /// Where they go is another now: the drive reached another way, which may be another copy of the folder. What is going there counts for
    /// nothing, and goes again once it has ended, for what is cleared not to come after it was deleted.
    pub(super) fn anew(&mut self) {
        self.way += 1;
        (self.held_up, self.backoff) = (None, BACKOFF);
    }
}

/// Does what `one` says, `to` being where it goes: whether its file was anywhere to be had. One there from an earlier try, whose answer was
/// lost, is left as it is.
fn go(from: &Reached, to: &Reached, files: &Files, one: Going) -> Result<bool, Trouble> {
    let path = commit::file_path(&to.generation, one.id());
    let bytes = match (one, files.here(one.id()).map_err(ApiError::from)?) {
        (Going::Out(_), _) => {
            to.plain.delete(&path)?;
            return Ok(true);
        }
        (_, Some(bytes)) => bytes,
        // Attached before, and there already.
        (Going::Up(_), None) => return Ok(true),
        (Going::Over(id, size), None) => match from.remote().get(&commit::file_path(&from.generation, id))? {
            Some(bytes) if bytes.len() == size.get() as usize => bytes,
            // Cut short there, it is of no use: whoever has it whole puts it there.
            Some(_) => return Ok(true),
            None => return Ok(false),
        },
    };
    to.remote().create(&path, &bytes)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drive::remote::memory::{Store, View};

    #[tokio::test]
    async fn a_file_to_go_to_both_generations_goes_to_one_after_the_other() {
        let dir = std::env::temp_dir().join(format!("nexttodo-uploads-{}", uuid::Uuid::now_v7()));
        let files = Arc::new(Files::new(dir.clone()));
        let ids = [(); 4].map(|()| FileId::try_from(uuid::Uuid::now_v7()).unwrap());
        for id in ids {
            files.write(id, b"a").unwrap();
        }
        let at =
            |generation: &str| Reached { plain: Arc::new(View::new(Arc::new(Store::default()))), generation: generation.into(), key: None };
        let (here, there) = (at("g"), at("h"));
        let over = ids.map(|id| (id, FileSize::try_from(1).unwrap()));
        let mut uploads = Uploads::new(files);
        let mut left: Vec<Going> = vec![Going::Up(ids[0])];
        let mut over = over.to_vec();
        let mut done = Vec::new();
        while !(left.is_empty() && over.is_empty()) {
            uploads.start(&here, left.clone(), Some((&there, &over)));
            assert!(uploads.going.len() <= AT_ONCE && uploads.going.len() == uploads.names.len(), "no file goes twice at once");
            let (one, _) = uploads.next().await.unwrap();
            left.retain(|up| !matches!((up, one), (Going::Up(a), Going::Up(b)) if *a == b));
            over.retain(|(id, _)| !matches!(one, Going::Over(done, _) if done == *id));
            done.push(one);
        }
        assert_eq!(done.len(), 5, "{done:?}");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
