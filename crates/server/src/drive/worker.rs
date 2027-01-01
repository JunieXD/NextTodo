//! The sync task: it reads in other devices' commits, makes the changes asked for here on the latest
//! data and writes them as the next commit, and keeps the drive cleared (docs/local/drive.md#运行).

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use nexttodo_core::board::Now;
use nexttodo_core::i18n;
use nexttodo_core::model::{FileId, Language, MutationId};
use nexttodo_core::tr;
use rusqlite::{Connection, Transaction};
use tokio::sync::{Notify, mpsc, watch};
use tokio::task::JoinSet;
use uuid::Uuid;

use super::commit::{self, Cleared, Commit, Head, Item, LogCleared, Made, Note};
use super::remote::{Created, Failed, Remote, remove};
use super::uploads::{self, Uploads};
use super::{
    AWAY_MS, BACKOFF, BACKOFF_MAX, BATCH, BIG_BACKOFF_MAX, CHECK_MS, DAY_MS, KEPT_MS, LIST_MS, Looked, OPENING, POLL, READS, Request,
    SNAPSHOT_EVERY, SOON, Status, Syncing, Trouble, UNSEEN, USED, Work, replay, send, setup, snapshot,
};
use crate::error::ApiError;
use crate::files::Files;
use crate::mutate;
use crate::rt::Instant;
use crate::tools::Output;
use crate::tools::write::{self, Attempt};
use crate::{Clock, Db, Hub, ai, attachments, backup, db, log, store};

pub(super) struct Worker {
    pub(super) db: Db,
    pub(super) hub: Hub,
    pub(super) clock: Clock,
    pub(super) files: Arc<Files>,
    /// To turn itself off with, when it has to stop.
    pub(super) syncing: Arc<Syncing>,
    /// The data directory.
    pub(super) dir: PathBuf,
    pub(super) remote: watch::Receiver<Arc<dyn Remote>>,
    pub(super) user: String,
    pub(super) generation: String,
    /// The number of the last commit written here.
    pub(super) applied: i64,
    /// When `nexttodo.json` was last found to point to this generation, unless asked to sync since.
    pub(super) checked: Option<i64>,
    /// Whether this device is known not to be far behind: the snapshots were listed since the drive last went a while
    /// without answering. Nothing is written before.
    pub(super) near: bool,
    /// When they were last listed.
    pub(super) listed: Option<i64>,
    /// When the next number was last found not there, or the one before it written by this device; none once the
    /// drive is to be looked at now.
    pub(super) free: Option<Instant>,
    /// Another device wrote the number this one tried: the next read is to find its commit.
    pub(super) contested: bool,
    /// A commit in the drive that can't be read, the next one here.
    pub(super) broken: Option<i64>,
    /// How many reads in a row found all the commits they asked for.
    pub(super) full: usize,
    /// Someone waits for what is new to be here: asked to sync.
    pub(super) awaited: bool,
    /// When the drive last answered.
    pub(super) answered: Option<i64>,
    /// How long it meant to leave the drive alone after.
    pub(super) rested: Duration,
    /// The last request to the drive came to nothing: the next goes alone.
    pub(super) held_up: bool,
    /// How many pages are in sight.
    pub(super) sight: watch::Receiver<usize>,
    /// When the app last came to the front here, or something was changed.
    pub(super) used: Instant,
    pub(super) status: Arc<Mutex<Status>>,
    pub(super) asked: Arc<AtomicU64>,
    /// Told the last time it was asked to sync before it last read in all there was, or was held up.
    pub(super) looked: watch::Sender<Looked>,
    /// Set to stop: the task stops at the next request to the drive, or before the next thing it
    /// does, never as it writes here.
    pub(super) stop: watch::Receiver<bool>,
    /// Waiting to be made, in the order they came.
    pub(super) queue: VecDeque<Request>,
    /// A commit sent for the next number and not yet written here: in the drive there, or not.
    pub(super) sent: Option<Sent>,
    pub(super) uploads: Uploads,
    /// A snapshot on its way for a device that can't read a commit.
    pub(super) helping: JoinSet<()>,
}

pub(super) struct Sent {
    id: Uuid,
    body: Vec<u8>,
    requests: Vec<Request>,
    /// The drive said it is in: only whether the folder is still the one is open. Else it may be in, or not.
    written: bool,
}

/// A commit read in: its id, and the files it cleared.
struct ReadIn {
    id: Uuid,
    cleared: Vec<FileId>,
}

/// A commit as read from the drive, none where there is none.
type Read = Result<Option<Vec<u8>>, Failed>;

impl Worker {
    pub(super) async fn run(mut self, mut requests: mpsc::UnboundedReceiver<Request>, wake: Arc<Notify>, enabling: bool) {
        if enabling {
            match self.enable().await {
                Ok(()) => self.report(|s| s.enabling = false),
                Err(Trouble::Stopped) => return self.end(requests),
                Err(trouble) => {
                    tracing::warn!(?trouble, "enabling sync failed");
                    return self.give_up(trouble, requests).await;
                }
            }
        }
        let mut backoff = BACKOFF;
        // How many looks at the drive ago something was read in or written.
        let mut quiet = SOON.len();
        // Something was read in or written since it last waited.
        let mut busy = false;
        loop {
            if *self.stop.borrow() {
                return self.end(requests);
            }
            // Reached another way, it may be another copy of the folder.
            if self.remote.has_changed().unwrap_or(false) {
                self.remote.mark_unchanged();
                self.uploads.forget();
                self.helping = JoinSet::new();
                (self.free, self.near) = (None, false);
            }
            // Those asked by now are answered by what follows, which has the changes they wait for.
            let asked = self.asked.load(Ordering::SeqCst);
            self.awaited = asked != self.looked.borrow().0;
            if self.awaited {
                self.checked = None;
                self.free = None;
            }
            while let Ok(r) = requests.try_recv() {
                self.used = Instant::now();
                self.queue.push_back(r);
            }
            // Told they were not made.
            self.queue.retain(|r| !r.progress.given_up());
            let stepped = self.step().await;
            let now = self.clock.now();
            // The drive turned it away for asking too often.
            let limited = matches!(stepped, Err(Trouble::Drive(Failed::Limited(_))));
            self.held_up = matches!(stepped, Err(Trouble::Drive(_)));
            let (wait, problem) = match stepped {
                Ok(more) => {
                    self.answered = Some(now);
                    let remote = self.remote.borrow().clone();
                    self.uploads.start(&remote);
                    let (done, problem) = (self.uploads.done(), self.uploads.problem());
                    self.report(|s| s.problem.clone_from(&problem));
                    backoff = BACKOFF;
                    if more {
                        busy = true;
                        continue;
                    }
                    if done {
                        self.report(|s| s.synced_at = Some(now));
                    }
                    quiet = if std::mem::take(&mut busy) { 0 } else { quiet + 1 };
                    let rest = self.rest(quiet);
                    // Files held up are tried again before that.
                    (self.uploads.wait().map_or(rest, |wait| wait.min(rest)), problem)
                }
                Err(Trouble::Stopped) => return self.end(requests),
                Err(trouble @ (Trouble::Replaced | Trouble::Taken)) => return self.give_up(trouble, requests).await,
                Err(trouble) => {
                    tracing::warn!(?trouble, "sync with the drive held up");
                    let problem = trouble.message();
                    self.report(|s| s.problem = Some(problem.clone()));
                    let wait =
                        if matches!(trouble, Trouble::NewerVersion | Trouble::Unreadable(_) | Trouble::Broken) { POLL } else { backoff };
                    backoff = (backoff * 2).min(BACKOFF_MAX);
                    (wait, Some(problem))
                }
            };
            self.report(|s| s.looked = Some(Instant::now()));
            // Not yet for the changes whose files are on their way.
            if problem.is_some() || self.uploads.done() {
                self.looked.send_replace((asked, problem));
            }
            self.rested = wait;
            let stopping = self.stopping();
            tokio::select! {
                // Taken in at once, but where the drive asked for a wait: a change is no reason to cut it short.
                r = requests.recv(), if !limited => match r {
                    Some(r) => {
                        self.used = Instant::now();
                        self.queue.push_back(r);
                    }
                    None => return self.end(requests),
                },
                ready = self.uploads.next(), if self.uploads.going() => {
                    for r in ready.into_iter().rev() {
                        self.queue.push_front(r);
                    }
                }
                () = wake.notified() => {
                    (self.free, self.used) = (None, Instant::now());
                    self.uploads.hurry();
                }
                // A page came in sight, or went: looked at now, and then as often as that has it.
                seen = self.sight.changed() => seen.expect("held by the server's state"),
                () = stopping => return self.end(requests),
                () = crate::rt::sleep(wait) => self.free = None,
            }
        }
    }

    /// How long the drive is left alone, `quiet` looks at it after something was read in or written
    /// (docs/local/drive.md#运行).
    fn rest(&self, quiet: usize) -> Duration {
        if *self.sight.borrow() == 0 {
            return UNSEEN;
        }
        let steady = if self.used.elapsed() < USED { self.remote.borrow().often() } else { POLL };
        SOON.get(quiet).map_or(steady, |soon| steady.min(*soon))
    }

    fn report(&self, change: impl FnOnce(&mut Status)) {
        change(&mut self.status.lock().unwrap_or_else(PoisonError::into_inner));
    }

    /// Done once the task is to stop.
    fn stopping(&self) -> impl Future<Output = ()> + use<> {
        let mut stop = self.stop.clone();
        async move {
            // An error: the handle is gone, and so is the reason to go on.
            let _ = stop.wait_for(|stop| *stop).await;
        }
    }

    /// Waits for `wait`, unless the task is to stop first.
    async fn pause(&self, wait: Duration) -> Result<(), Trouble> {
        tokio::select! {
            () = crate::rt::sleep(wait) => Ok(()),
            () = self.stopping() => Err(Trouble::Stopped),
        }
    }

    /// Ends the task: whatever waits for it gets a server error, the page sends its changes again.
    /// `Drive::stop` waits for the requests to close.
    fn end(mut self, mut requests: mpsc::UnboundedReceiver<Request>) {
        requests.close();
        while let Ok(r) = requests.try_recv() {
            self.queue.push_back(r);
        }
        for mut r in self.queue.drain(..).chain(self.sent.take().into_iter().flat_map(|s| s.requests)).chain(self.uploads.drain()) {
            r.fail(i18n::answering_blocking(r.language, ApiError::internal));
        }
    }

    /// Stops syncing for `trouble`: told in the settings until it is turned on again. What waits is
    /// answered once syncing is off, so that what is sent again is made directly.
    async fn give_up(self, trouble: Trouble, requests: mpsc::UnboundedReceiver<Request>) {
        let because = trouble.message();
        if matches!(trouble, Trouble::Taken) {
            // What it uploaded of its own generation; what is left is cleared with the generations
            // `nexttodo.json` does not point to.
            let generation = self.generation.clone();
            let _ = self.call(move |r| remove(r, &generation)).await;
        }
        if let Err(e) = setup::forget(&self.db, &self.dir).await {
            tracing::error!("forgetting the drive: {e}");
        }
        // Before syncing is off, after which it may be turned on again, with a drive of its own.
        self.files.set_origin(None);
        self.syncing.turn_off(Some(because)).await;
        self.end(requests);
    }

    /// Does the next thing: settles a commit sent without an answer, reads the next commits of other
    /// devices, or writes what is waiting. Whether there is more to do at once.
    async fn step(&mut self) -> Result<bool, Trouble> {
        let now = self.clock.now();
        // Set back meanwhile, the clock doesn't tell how long.
        let since = self.answered.map(|at| now - at).filter(|since| *since >= 0);
        let longer = |than: i64| since.is_none_or(|since| since > than);
        if longer(AWAY_MS) {
            (self.free, self.near) = (None, false);
        }
        let away = longer(AWAY_MS + i64::try_from(self.rested.as_millis()).expect("minutes"));
        if away {
            self.remote.borrow().renew();
        }
        if let Some(number) = self.broken {
            return self.get_over(number).await;
        }
        if self.held_up {
            // One request to find out whether it is over, rather than several turned away.
            self.check().await?;
            self.held_up = false;
        }
        // All it needs to know of the drive is asked at once.
        let idle = self.queue.is_empty() && self.sent.is_none();
        // Not there moments ago, the next number is not read again for each change: should another device have written
        // it since, this one's write is turned away.
        let known = self.free.is_some_and(|at| at.elapsed() < POLL);
        let commits = if known || self.sent.is_some() { 0 } else { self.ahead(away) };
        // Far behind, the latest snapshot is quicker to read than the commits since, and is there when they were
        // deleted, by a device whose clock says it is time: a number read as not there, or written, is one no
        // commit had. A look with nothing to write can wait to know.
        let snapshots = !self.near && (away || !idle || self.full > 0) || self.listed.is_none_or(|at| now - at >= LIST_MS);
        // Nothing is written into a generation that is no longer the one: on an object store, writing
        // into a folder deleted goes through. A device that only reads looks now and then: nothing new
        // comes there any more, as if nothing was changed. One that writes asks as it does.
        let pointer = idle && self.checked.is_none_or(|at| now - at >= CHECK_MS);
        let (listed, read) = self.ask(snapshots, commits, pointer).await?;
        if let Some(names) = listed {
            if let Some(number) = snapshot::numbers(&names).last().copied().filter(|n| *n >= self.applied + SNAPSHOT_EVERY) {
                self.swap(number, &format!("{number}.db.gz")).await?;
                // The snapshot has it, or it was never written: made again then.
                if let Some(sent) = self.sent.take() {
                    self.requeue(sent.requests);
                }
                return Ok(true);
            }
            // Not able to help now, its disk being full say, it is to look again in a minute, not in an hour.
            let listed = if self.help(&names).await { now } else { now - LIST_MS + AWAY_MS };
            (self.near, self.listed) = (true, Some(listed));
        }
        if let Some(sent) = self.sent.take() {
            return self.settle(sent).await;
        }
        if !read.is_empty() && self.take_in(read).await? {
            return Ok(true);
        }
        if self.queue.is_empty() {
            return Ok(false);
        }
        self.write(!known).await
    }

    /// How many commits the next read asks for at once: more each time they are all there; and a few where someone waits,
    /// or by a device that was `away` for a while.
    fn ahead(&self, away: bool) -> usize {
        let next = READS[self.full.min(READS.len() - 1)];
        if away || self.awaited { next.max(OPENING) } else { next }
    }

    /// Asks the drive at once for the names of the `snapshots`, the next `commits`, and whether the `pointer` still
    /// points to this generation, as far as asked for.
    async fn ask(&mut self, snapshots: bool, commits: usize, pointer: bool) -> Result<(Option<Vec<String>>, Vec<Read>), Trouble> {
        if !snapshots && commits == 0 && !pointer {
            return Ok((None, Vec::new()));
        }
        let (generation, from) = (self.generation.clone(), self.applied + 1);
        let (names, read, pointed) = self
            .call(move |r| {
                let dir = format!("{generation}/snapshots");
                std::thread::scope(|s| {
                    let names = snapshots.then(|| s.spawn(|| r.list(&dir)));
                    let pointed = pointer.then(|| s.spawn(|| r.get(setup::POINTER)));
                    let read = read_ahead(r, &generation, from, commits);
                    let names = names.map(|n| n.join().expect("drive request panicked")).transpose()?;
                    Ok((names, read, pointed.map(|p| p.join().expect("drive request panicked")).transpose()?))
                })
            })
            .await?;
        if let Some(found) = pointed {
            self.pointed(found)?;
        }
        Ok((names, read))
    }

    /// Writes the commits `read`, the next ones, here, up to the first not there or not read. Whether there may be
    /// more at once.
    async fn take_in(&mut self, read: Vec<Read>) -> Result<bool, Trouble> {
        let several = read.len() >= OPENING;
        let mut read = read.into_iter();
        let Some(body) = read.next().expect("one at least")? else {
            self.full = 0;
            if read.any(|r| matches!(r, Ok(Some(_)))) {
                // Asked for before another device wrote it, and one after it once that was: read alone next.
                return Ok(true);
            }
            if std::mem::take(&mut self.contested) {
                // Written by another device, and not there: a folder deleted, say. Held off for a while,
                // rather than asked again at once.
                return Err(Failed::Unknown(tr!("网盘的回答前后矛盾")).into());
            }
            self.free = Some(Instant::now());
            return Ok(false);
        };
        self.contested = false;
        // The pages are told once, of all read in.
        let (mut next, mut written) = (Some(body), Ok(()));
        let mut stopped = None;
        while let Some(body) = next.take() {
            written = self.write_in(&body, &[]).await.map(drop);
            if written.is_err() {
                break;
            }
            match read.next() {
                Some(Ok(Some(body))) => next = Some(body),
                end => stopped = end,
            }
        }
        self.hub.changed(&self.user);
        match written {
            Err(Trouble::Unreadable(why)) => {
                self.unreadable(&why);
                return Ok(true);
            }
            written => written?,
        }
        match stopped {
            // All there: likely more.
            None => {
                self.full = if several { READS.len() } else { self.full + 1 };
                Ok(true)
            }
            // The end, unless one after it is there, as above.
            Some(Ok(None)) if !read.any(|r| matches!(r, Ok(Some(_)))) => {
                (self.full, self.free) = (0, Some(Instant::now()));
                Ok(false)
            }
            Some(_) => {
                self.full = 0;
                Ok(true)
            }
        }
    }

    /// The next commit in the drive can't be read, for `why`: it stays the next one till something is in its place.
    fn unreadable(&mut self, why: &str) {
        tracing::error!(number = self.applied + 1, "a commit in the drive can't be read: {why}");
        self.broken = Some(self.applied + 1);
    }

    /// Gets over commit `number`, the next one here, which can't be read: a snapshot from after it has what it did, and a
    /// device that has it is asked for one (docs/local/drive.md#坏了的提交).
    async fn get_over(&mut self, number: i64) -> Result<bool, Trouble> {
        let (listed, read) = self.ask(true, 1, true).await?;
        let names = listed.expect("asked for");
        if let Some((newer, file)) = snapshot::past(&names, number) {
            self.swap(newer, &file).await?;
            if let Some(sent) = self.sent.take() {
                self.requeue(sent.requests);
            }
        } else if !read.into_iter().any(|r| matches!(r, Ok(Some(body)) if parse(&body).is_ok())) {
            let wanted = snapshot::wanted(number);
            if !names.contains(&wanted) {
                let path = format!("{}/snapshots/{wanted}", self.generation);
                self.call(move |r| r.create(&path, b"{}")).await?;
            }
            return Err(Trouble::Broken);
        }
        // Read whole this time, or in the snapshot.
        self.broken = None;
        Ok(true)
    }

    /// Puts a snapshot of the data at this number into the drive when a device asks for one, among `names`, for a commit
    /// it can't read and this one has: beside this device's own syncing, tried again ever later until it is there. False
    /// where it could not be taken.
    async fn help(&mut self, names: &[String]) -> bool {
        let asked: Vec<i64> = snapshot::asked_for(names).into_iter().filter(|n| *n <= self.applied).collect();
        let Some(&last) = asked.iter().max() else { return true };
        while self.helping.try_join_next().is_some() {}
        if !self.helping.is_empty() {
            return true;
        }
        let dir = format!("{}/snapshots", self.generation);
        // There already, should the device that kept it have been cut short before it took back what asked for it.
        let there = snapshot::past(names, last).is_some();
        tracing::info!(?asked, there, "a device can't read a commit: a snapshot for it");
        let kept = if there {
            None
        } else {
            let Some(bytes) = self.take_snapshot().await else { return false };
            Some((format!("{dir}/{}", snapshot::mended(self.applied)), bytes))
        };
        let put = Arc::new(move |r: &dyn Remote| {
            if let Some((path, bytes)) = &kept {
                r.create(path, bytes)?;
            }
            asked.iter().try_for_each(|n| r.delete(&format!("{dir}/{}", snapshot::wanted(*n))))
        });
        let remote = self.remote.borrow().clone();
        self.helping.spawn(async move {
            let mut backoff = BACKOFF;
            loop {
                let (remote, put) = (remote.clone(), put.clone());
                let went = crate::spawn_blocking(move || put(remote.as_ref())).await.expect("putting a snapshot panicked");
                let Err(f) = went else { return };
                tracing::warn!(error = f.message(), "a snapshot for a device that can't read a commit");
                crate::rt::sleep(backoff).await;
                backoff = (backoff * 2).min(BIG_BACKOFF_MAX);
            }
        });
        true
    }

    /// Makes the first changes waiting on the latest data, and writes what they did as the next
    /// commit. On data not `just_read`, the drive turns away what they did, should there be newer; what
    /// did nothing, failed or only looked is tried again once the newer is read.
    async fn write(&mut self, just_read: bool) -> Result<bool, Trouble> {
        let mut requests = Vec::new();
        while requests.len() < BATCH
            && let Some(r) = self.queue.pop_front()
        {
            // One whose files are not in the drive yet waits for them, out of the way of the others; but not one made
            // before, sent again for its answer.
            if self.uploads.ready(&r) || self.made(&r).await? { requests.push(r) } else { self.uploads.hold(r) }
        }
        if requests.is_empty() {
            return Ok(false);
        }
        let (now, files) = (self.clock.now(), self.files.clone());
        let (requests, tried) = self
            .db
            .call(move |c| {
                let mut tx = c.transaction()?;
                let tried: Vec<_> =
                    requests.iter().map(|r| i18n::answering_blocking(r.language, || try_out(&mut tx, r, &files, now))).collect();
                // Rolled back: it is written here once it is in the drive.
                drop(tx);
                Ok((requests, tried))
            })
            .await?;
        if !just_read && !tried.iter().all(|t| matches!(t, Ok(Tried::Made(_) | Tried::Before))) {
            self.free = None;
            self.requeue(requests);
            return Ok(true);
        }
        let (mut items, mut kept) = (Vec::new(), Vec::new());
        // For each item, its request's place in `kept`.
        let mut makers = Vec::new();
        for (mut r, tried) in requests.into_iter().zip(tried) {
            match tried {
                Err(e) => r.fail(e),
                Ok(Tried::Preview(output)) => r.show(output),
                Ok(Tried::Moot) => r.moot(),
                Ok(Tried::Made(item)) => {
                    makers.push(kept.len());
                    items.push(item);
                    kept.push(r);
                }
                // Here already, or one earlier in this commit.
                Ok(Tried::Before) => kept.push(r),
            }
        }
        if items.is_empty() {
            self.answer(kept).await?;
            return Ok(true);
        }
        match self.upload(&items).await {
            Ok(None) => {}
            Ok(Some(item)) => {
                let mut r = kept.remove(makers[item]);
                r.fail(i18n::answering_blocking(r.language, uploads::taken));
                // Made again without it: what they did may have rested on it.
                self.requeue(kept);
                return Ok(true);
            }
            Err(trouble) => {
                self.requeue(kept);
                return Err(trouble);
            }
        }
        // Each is sent from now on, unless the one waiting gave up meanwhile: then made again
        // without it.
        if !kept.iter().all(|r| r.progress.send()) {
            self.requeue(kept);
            return Ok(true);
        }
        let id = Uuid::now_v7();
        let sent = Sent { id, body: commit::pack(id, &items), requests: kept, written: false };
        self.create(sent, false).await
    }

    /// Whether the change of `r` is here already.
    async fn made(&self, r: &Request) -> Result<bool, Trouble> {
        let (maker, id) = (r.maker.clone(), r.id());
        Ok(self.db.call(move |c| Ok(id.map(|id| mutate::earlier(c, &maker.actor(), id)).transpose()?.flatten().is_some())).await?)
    }

    /// Writes `sent` at the next number, unless another commit is there. Sent `again`, after one
    /// without an answer, it may be in already: nothing this write meets says otherwise, and it stays
    /// to settle.
    async fn create(&mut self, mut sent: Sent, again: bool) -> Result<bool, Trouble> {
        let path = commit::path(&self.generation, self.applied + 1);
        let body = sent.body.clone();
        // Whether the folder is still the one is asked as the commit goes up, for no change to wait for two answers: made
        // anew, the commit is in the old generation, which no one reads and which is cleared, and syncing stops.
        let went = self.call(move |r| {
            Ok(std::thread::scope(|s| {
                let pointed = s.spawn(|| r.get(setup::POINTER));
                (r.create(&path, &body), pointed.join().expect("drive request panicked"))
            }))
        });
        let (created, pointed) = match went.await {
            Ok((created, pointed)) => (created.map_err(Trouble::from), Some(pointed)),
            Err(trouble) => (Err(trouble), None),
        };
        sent.written = matches!(created, Ok(Created::Written));
        // In the drive it is not made yet: only once the folder is known to be the one, asked again if it has to be.
        let pointed = match pointed {
            Some(Ok(found)) => self.pointed(found),
            Some(Err(f)) if created.is_ok() => Err(f.into()),
            Some(Err(_)) | None => Ok(()),
        };
        if let Err(trouble) = pointed {
            self.sent = Some(sent);
            return Err(trouble);
        }
        match created {
            Ok(Created::Written) => {
                let read = match self.apply(&sent.body, &sent.requests).await {
                    Ok(read) => read,
                    // It is in the drive: made here with the next step.
                    Err(trouble) => {
                        self.sent = Some(sent);
                        return Err(trouble);
                    }
                };
                self.free = Some(Instant::now());
                self.wrote(sent.requests, read.cleared).await?;
                Ok(true)
            }
            // There now, when it was not as it was read just before: the first, or another device's.
            Ok(Created::Exists) if again => {
                self.sent = Some(sent);
                Err(Failed::Unknown(tr!("网盘的回答前后矛盾")).into())
            }
            // Another device was first: read its commit, then try again on what it did.
            Ok(Created::Exists) => {
                self.contested = true;
                self.free = None;
                self.requeue(sent.requests);
                Ok(true)
            }
            Err(undone @ Trouble::Drive(Failed::Unsent(_) | Failed::Limited(_))) if !again => {
                self.requeue(sent.requests);
                Err(undone)
            }
            Err(trouble) => {
                self.sent = Some(sent);
                Err(trouble)
            }
        }
    }

    /// Finishes `sent`, once the folder is known to be the one: known to be in the drive, it is made here; else whatever is at
    /// its number says. When nothing is, the very same commit is sent again, so that the first one, should it still
    /// arrive, makes no difference.
    async fn settle(&mut self, sent: Sent) -> Result<bool, Trouble> {
        let read = match self.ask(false, usize::from(!sent.written), true).await {
            Ok((_, read)) => read.into_iter().next().transpose().map_err(Trouble::from),
            Err(trouble) => Err(trouble),
        };
        let body = match read {
            Ok(None) => sent.body.clone(),
            Ok(Some(Some(body))) => body,
            Ok(Some(None)) => return self.create(sent, true).await,
            Err(trouble) => {
                self.sent = Some(sent);
                return Err(trouble);
            }
        };
        match self.apply(&body, &sent.requests).await {
            Ok(read) if read.id == sent.id => self.wrote(sent.requests, read.cleared).await?,
            Ok(_) => self.requeue(sent.requests),
            Err(trouble) => {
                self.sent = Some(sent);
                let Trouble::Unreadable(why) = trouble else { return Err(trouble) };
                self.unreadable(&why);
            }
        }
        Ok(true)
    }

    /// What follows a commit of this device's going in, here and in the drive: the answers, deleting
    /// the files it cleared from the drive, and every so many commits a snapshot.
    async fn wrote(&self, requests: Vec<Request>, cleared: Vec<FileId>) -> Result<(), Trouble> {
        self.answer(requests).await?;
        self.unstore(cleared).await;
        if self.applied % SNAPSHOT_EVERY == 0 {
            self.keep_snapshot().await;
        }
        Ok(())
    }

    /// Takes a snapshot of the data at this number, and has it put into the drive meanwhile, and what
    /// is no longer needed there cleared after (docs/local/drive.md#网盘里的文件). When that fails, joining
    /// devices and those far behind read an earlier one.
    async fn keep_snapshot(&self) {
        let Some(bytes) = self.take_snapshot().await else { return };
        let (remote, generation, number, now) = (self.remote.borrow().clone(), self.generation.clone(), self.applied, self.clock.now());
        crate::spawn_blocking(move || {
            let kept = remote
                .create(&format!("{generation}/snapshots/{number}.db.gz"), &bytes)
                .and_then(|_| clear(remote.as_ref(), &generation, now));
            if let Err(f) = kept {
                tracing::warn!(error = f.message(), number, "keeping a snapshot in the drive");
            }
        });
    }

    /// The data at this number, as a snapshot has it; none when it could not be taken, which is logged.
    async fn take_snapshot(&self) -> Option<Vec<u8>> {
        let (db, dir) = (self.db.clone(), self.dir.join("sync"));
        let taken = crate::spawn_blocking(move || snapshot::take(&db, &dir)).await.expect("taking a snapshot panicked");
        taken.inspect_err(|e| tracing::error!("taking a snapshot: {e:#}")).ok()
    }

    /// Puts back requests that were not written, first in line; those given up on, told they may
    /// have been made, are not made after all.
    fn requeue(&mut self, requests: Vec<Request>) {
        for r in requests.into_iter().rev().filter(|r| r.progress.unsend()) {
            self.queue.push_front(r);
        }
    }

    /// Puts the files of the attachments `items` add into the drive, those here: one not here was
    /// attached before, and is there already. The item, if any, whose file another is there in place
    /// of.
    async fn upload(&mut self, items: &[Item]) -> Result<Option<usize>, Trouble> {
        for (i, item) in items.iter().enumerate() {
            for id in item.attached() {
                if self.uploads.has(id) {
                    continue;
                }
                let (files, generation) = (self.files.clone(), self.generation.clone());
                if !self.call(move |r| Ok(uploads::put(r, &files, &generation, id))).await?? {
                    return Ok(Some(i));
                }
                self.uploads.found(id);
            }
        }
        Ok(None)
    }

    /// Reads snapshot `number` in place of the commits up to it (docs/local/drive.md#运行).
    async fn swap(&mut self, number: i64, file: &str) -> Result<(), Trouble> {
        let path = format!("{}/snapshots/{file}", self.generation);
        // Deleted since it was listed: two newer ones were kept meanwhile.
        let bytes = self.get(path).await?.ok_or_else(|| Trouble::Drive(Failed::Unknown(tr!("网盘中的快照刚刚被清理"))))?;
        let dir = self.dir.join("sync");
        let copy = dir.join(format!("swap-{}.db", Uuid::now_v7()));
        let to = copy.clone();
        let unpacked = crate::spawn_blocking(move || {
            std::fs::create_dir_all(&dir)?;
            snapshot::unpack(&bytes, &to)?;
            backup::convert(&to, None)
        })
        .await
        .expect("unpacking a snapshot panicked");
        let (user, hub, from) = (self.user.clone(), self.hub.clone(), copy.clone());
        let swapped = match unpacked {
            Ok(()) => self
                .db
                .call(move |c| {
                    snapshot::swap(c, &from, number)?;
                    hub.changed(&user);
                    Ok(())
                })
                .await
                .map_err(Trouble::from),
            Err(e) if e.is::<db::Newer>() => Err(Trouble::NewerVersion),
            Err(e) => Err(Trouble::Unreadable(format!("{e:#}"))),
        };
        // What failed is what to tell.
        let _ = std::fs::remove_file(&copy);
        swapped?;
        tracing::info!(from = self.applied, to = number, "read the latest snapshot in place of the commits");
        self.applied = number;
        Ok(())
    }

    /// Whether `nexttodo.json` points to this generation.
    async fn check(&mut self) -> Result<(), Trouble> {
        let found = self.get(setup::POINTER.into()).await?;
        self.pointed(found)
    }

    /// The same, `nexttodo.json` having been read as `found`.
    fn pointed(&mut self, found: Option<Vec<u8>>) -> Result<(), Trouble> {
        match found.map(|b| setup::Pointer::read(&b)).transpose()? {
            Some(p) if p.id == self.generation => {
                self.checked = Some(self.clock.now());
                Ok(())
            }
            _ => Err(Trouble::Replaced),
        }
    }

    /// Makes the first generation from the data here, as the changes coming meanwhile wait: its
    /// folders, the files of the attachments, snapshot 0, and last `nexttodo.json`, which makes it the
    /// one (docs/local/drive.md#开启). Then it is this device's place in the drive's history.
    async fn enable(&mut self) -> Result<(), Trouble> {
        let g = self.generation.clone();
        for dir in [String::new(), "tmp".into(), g.clone(), format!("{g}/log"), format!("{g}/files"), format!("{g}/snapshots")] {
            self.call(move |r| r.mkdir(&dir)).await?;
        }
        // Organized from here on, they would be in no round the drive keeps track of (docs/local/drive.md#运行).
        let (hub, now) = (self.hub.clone(), self.clock.now());
        self.db.call(move |c| ai::fail_running(c, &hub, || tr!("开启同步，整理中断"), now)).await?;
        let (db, dir) = (self.db.clone(), self.dir.join("sync"));
        let taken = crate::spawn_blocking(move || snapshot::take(&db, &dir)).await.expect("taking a snapshot panicked");
        let snapshot = taken.map_err(|e| {
            tracing::error!("taking a snapshot: {e:#}");
            Trouble::Here(ApiError::internal())
        })?;
        // What the snapshot has: nothing changes the shared data meanwhile.
        let ids: Vec<FileId> = self
            .db
            .call(|c| {
                Ok(c.prepare("SELECT id FROM files WHERE NOT staged AND NOT purged")?
                    .query_map([], |r| r.get(0))?
                    .collect::<Result<_, _>>()?)
            })
            .await?;
        for some in ids.chunks(uploads::AT_ONCE) {
            let (some, files, g) = (some.to_vec(), self.files.clone(), g.clone());
            // A generation's first: whatever is there was put there by this device.
            let put = move |r: &dyn Remote| {
                std::thread::scope(|s| {
                    let (files, g) = (&files, &g);
                    let going: Vec<_> = some.iter().map(|&id| s.spawn(move || uploads::put(r, files, g, id))).collect();
                    going.into_iter().try_for_each(|went| went.join().expect("uploading a file panicked").map(drop))
                })
            };
            self.call(move |r| Ok(put(r))).await??;
        }
        let path = format!("{g}/snapshots/0.db.gz");
        self.call(move |r| r.create(&path, &snapshot)).await?;
        // Before `nexttodo.json` may point to it: cut short after, the next start syncs on with it, or
        // finds it is not the one and stops.
        let g = self.generation.clone();
        self.db.call(move |c| Ok(c.execute("INSERT INTO sync_state (id, generation, applied) VALUES (1, ?1, 0)", [g])?)).await?;
        let pointer = setup::pointer(&self.generation);
        loop {
            let body = pointer.clone();
            match self.call(move |r| r.create(setup::POINTER, &body)).await {
                Ok(Created::Written) => break,
                // Whose it is, if it is there, says whether this one was written.
                Ok(Created::Exists) | Err(Trouble::Drive(Failed::Unknown(_))) => match self.get(setup::POINTER.into()).await {
                    Ok(Some(found)) if found == pointer => break,
                    Ok(Some(_)) => return Err(Trouble::Taken),
                    Ok(None) => {}
                    Err(Trouble::Stopped) => return Err(Trouble::Stopped),
                    Err(_) => self.pause(BACKOFF_MAX).await?,
                },
                Err(trouble) => return Err(trouble),
            }
        }
        self.checked = Some(self.clock.now());
        Ok(())
    }

    /// Deletes the files a commit of this device's cleared from the drive, after every device reading
    /// it deleted their own. One that can't be deleted now stays there, unused.
    async fn unstore(&self, cleared: Vec<FileId>) {
        for id in cleared {
            let path = commit::file_path(&self.generation, id);
            if let Err(trouble) = self.call(move |r| r.delete(&path)).await {
                tracing::warn!(?trouble, "deleting a cleared file from the drive");
                return;
            }
        }
    }

    /// Writes commit `body`, the next one, here, and tells the pages.
    async fn apply(&mut self, body: &[u8], mine: &[Request]) -> Result<ReadIn, Trouble> {
        let read = self.write_in(body, mine).await?;
        self.hub.changed(&self.user);
        Ok(read)
    }

    /// Writes commit `body`, the next one, here. `mine` are the requests it may hold: their changes
    /// are logged with their tokens, and a tool's answer is kept with its change, as when made without
    /// a drive.
    async fn write_in(&mut self, body: &[u8], mine: &[Request]) -> Result<ReadIn, Trouble> {
        let commit = parse(body)?;
        let tokens: HashMap<MutationId, String> = mine.iter().filter_map(|r| Some((r.id()?, r.maker.token_id.clone()))).collect();
        // From the last: the first request with an id made its change, a retry in the same commit
        // gets its answer.
        let tools: HashMap<MutationId, (Option<Now>, Language)> = mine
            .iter()
            .rev()
            .filter_map(|r| match &r.work {
                Work::Tool { id, local, .. } => Some((*id, (local.clone(), r.language))),
                Work::Mutation { .. }
                | Work::Step { .. }
                | Work::Note { .. }
                | Work::AiSettings { .. }
                | Work::Purge { .. }
                | Work::ClearLog { .. } => None,
            })
            .collect();
        let (user, number, files, id) = (self.user.clone(), self.applied + 1, self.files.clone(), commit.id);
        let cleared = self
            .db
            .call(move |c| {
                let cleared = read_in(c, &user, commit, number, &tokens, &tools)?;
                for id in &cleared {
                    // One that can't be deleted now is left to the sweep.
                    let _ = files.remove(*id);
                }
                Ok(cleared)
            })
            .await?;
        self.applied = number;
        self.free = None;
        Ok(ReadIn { id, cleared })
    }

    /// Answers requests whose changes are here, as made.
    async fn answer(&self, requests: Vec<Request>) -> Result<(), Trouble> {
        const HERE: &str = "a change just written is here";
        self.db
            .call(move |c| {
                for mut r in requests {
                    i18n::answering_blocking(r.language, || {
                        let actor = r.maker.actor();
                        match &mut r.work {
                            Work::Mutation { mutation, answer, .. } => {
                                if let Some(run) = mutation.run {
                                    store::call_made(c, run, mutation.id)?;
                                }
                                send(answer, Ok(mutate::earlier(c, &actor, mutation.id)?.expect(HERE)))
                            }
                            Work::Tool { id, answer, .. } => send(answer, Ok(write::earlier(c, &actor, *id)?.expect(HERE))),
                            Work::Step { answer, .. } => send(answer, Ok(true)),
                            Work::Note { answer, .. }
                            | Work::AiSettings { answer, .. }
                            | Work::Purge { answer, .. }
                            | Work::ClearLog { answer, .. } => send(answer, Ok(())),
                        }
                        Ok::<_, ApiError>(())
                    })?;
                }
                Ok(())
            })
            .await?;
        Ok(())
    }

    async fn get(&self, path: String) -> Result<Option<Vec<u8>>, Trouble> {
        self.call(move |r| r.get(&path)).await
    }

    /// Makes request `f` to the drive, unless the task is to stop first.
    async fn call<T: Send + 'static>(&self, f: impl FnOnce(&dyn Remote) -> Result<T, Failed> + Send + 'static) -> Result<T, Trouble> {
        let remote = self.remote.borrow().clone();
        let asked = remote.clone();
        let request = crate::spawn_blocking(move || f(asked.as_ref()));
        tokio::select! {
            done = request => {
                let done = done.expect("drive request panicked");
                // Reached another way meanwhile (docs/local/drive.md#修改账号): what the old way answered
                // may be stale, a folder no longer there say, and is asked again.
                if !Arc::ptr_eq(&remote, &self.remote.borrow()) {
                    return Err(Failed::Unknown(tr!("网盘的设置已被修改")).into());
                }
                Ok(done?)
            }
            // Not waited for: should it write a commit, the other devices read it in, and here the
            // page sends the change again.
            () = self.stopping() => Err(Trouble::Stopped),
        }
    }
}

/// `n` commits of `generation` from number `from` on, read at once.
pub(super) fn read_ahead(r: &dyn Remote, generation: &str, from: i64, n: usize) -> Vec<Read> {
    std::thread::scope(|s| {
        let reads: Vec<_> = (from..).take(n).map(|number| s.spawn(move || r.get(&commit::path(generation, number)))).collect();
        reads.into_iter().map(|read| read.join().expect("drive request panicked")).collect()
    })
}

/// Whether `name` is that of a generation's folder, or of anything NextTodo names by a UUIDv7.
pub(super) fn generation(name: &str) -> bool {
    named_at(name).is_some()
}

/// When what NextTodo named `name` was made: its name is a UUIDv7.
fn named_at(name: &str) -> Option<i64> {
    Uuid::parse_str(name).ok().and_then(made_at)
}

/// When UUIDv7 `id` was made, in milliseconds. Other versions have times too, which no id of
/// NextTodo's is: a folder named so is someone else's.
fn made_at(id: Uuid) -> Option<i64> {
    if id.get_version_num() != 7 {
        return None;
    }
    let (secs, nanos) = id.get_timestamp()?.to_unix();
    Some(i64::try_from(secs).ok()? * 1000 + i64::from(nanos / 1_000_000))
}

/// Clears what generation `generation` of the drive no longer needs, at `now` (docs/local/drive.md#网盘里的文件).
pub(super) fn clear(r: &dyn Remote, generation: &str, now: i64) -> Result<(), Failed> {
    let names = r.list(&format!("{generation}/snapshots"))?;
    let (numbers, mends) = (snapshot::numbers(&names), snapshot::mends(&names));
    // The latest two stay; one before them goes with the commits before it, once old enough.
    for &number in &numbers[..numbers.len().saturating_sub(2)] {
        let head = r.get(&commit::path(generation, number))?;
        if head
            .as_deref()
            .and_then(|b| serde_json::from_slice::<Head>(b).ok())
            .and_then(|h| made_at(h.id))
            .is_some_and(|at| now - at < KEPT_MS)
        {
            break;
        }
        // The commits it stands for, `SNAPSHOT_EVERY` at a time back to those cleared already. Each
        // lot's last goes last, so one there has its lot still to clear: cut short, or of a snapshot
        // that was never kept.
        let (mut last, mut there) = (number, head.is_some());
        while there {
            for n in last - SNAPSHOT_EVERY + 1..=last {
                r.delete(&commit::path(generation, n))?;
            }
            last -= SNAPSHOT_EVERY;
            there = last > 0 && r.get(&commit::path(generation, last))?.is_some();
        }
        r.delete(&format!("{generation}/snapshots/{number}.db.gz"))?;
    }
    // Kept for a commit that can't be read: a later one of the usual has it too.
    for number in mends.into_iter().filter(|n| numbers.last().is_some_and(|last| last >= n)) {
        r.delete(&format!("{generation}/snapshots/{}", snapshot::mended(number)))?;
    }
    // Left by writes and by enabling cut short, or lost to another device.
    let stale = |name: &str| named_at(name).is_some_and(|at| now - at > DAY_MS);
    for name in r.list("tmp")? {
        if stale(&name) {
            r.delete(&format!("tmp/{name}"))?;
        }
    }
    // Only while this generation is the one: another may be newer than this device knows.
    let pointer = r.get(setup::POINTER)?.and_then(|b| setup::Pointer::read(&b).ok());
    if pointer.is_some_and(|p| p.id == generation) {
        for name in r.list("")? {
            if name != generation && stale(&name) {
                remove(r, &name)?;
            }
        }
    }
    Ok(())
}

/// A commit as read from the drive: one of a newer format, or one that does not parse, is not read.
pub(super) fn parse(body: &[u8]) -> Result<Commit, Trouble> {
    let head: Head = serde_json::from_slice(body).map_err(|e| Trouble::Unreadable(e.to_string()))?;
    if head.format > commit::FORMAT {
        return Err(Trouble::NewerVersion);
    }
    if head.format >= commit::PACKED {
        return commit::unpack(body).map_err(|e| Trouble::Unreadable(e.to_string()));
    }
    let unreadable = |e: serde_json::Error| Trouble::Unreadable(e.to_string());
    if head.format >= commit::PLUGINS {
        return serde_json::from_slice(body).map_err(unreadable);
    }
    let written: serde_json::Value = serde_json::from_slice(body).map_err(unreadable)?;
    let older: Vec<_> = written["items"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|item| item["mutation"]["effects"].as_array().map_or_else(Vec::new, |e| commit::older_switches(e)))
        .collect();
    let mut read: Commit = serde_json::from_value(written).map_err(unreadable)?;
    for (item, older) in read.items.iter_mut().zip(older) {
        if let Item::Mutation(m) = item {
            m.older = older;
        }
    }
    Ok(read)
}

/// Writes `commit`, number `number`, here in one transaction, as docs/local/drive.md#读入 has it, for `user`:
/// `tokens` and `tools` are what this device knows of the changes in it it made, their tokens and,
/// for a tool, the day it was made on and the language it was asked in, to answer with. Returns the
/// files it cleared.
pub(super) fn read_in(
    c: &mut Connection,
    user: &str,
    commit: Commit,
    number: i64,
    tokens: &HashMap<MutationId, String>,
    tools: &HashMap<MutationId, (Option<Now>, Language)>,
) -> Result<Vec<FileId>, ApiError> {
    let tx = c.transaction()?;
    let mut cleared = Vec::new();
    for item in commit.items {
        match item {
            Item::Mutation(m) => {
                let token_id = tokens.get(&m.id).map_or("", String::as_str);
                let reply = tools.get(&m.id).map(|(local, language)| (local.clone(), *language, m.ops.clone(), m.effects.clone()));
                let at = m.at;
                let seq = replay::mutation(&tx, user, token_id, m)?.seq;
                if let Some((local, language, ops, effects)) = reply {
                    i18n::answering_blocking(language, || write::reported(&tx, user, at, local, seq, &ops, &effects))?;
                }
            }
            Item::Note(n) => store::set_ai_note(&tx, user, n.folder_id, &n.text, n.at)?,
            Item::AiSettings(s) => ai::settings::keep_synced(&tx, user, s.as_ref())?,
            Item::Purge(gone) => {
                replay::purge(&tx, user, &gone)?;
                cleared.extend(gone.iter().map(|f| f.id));
            }
            Item::ClearLog(LogCleared { id, at }) => log::clear(&tx, user, id, at)?,
        }
    }
    tx.execute("UPDATE sync_state SET applied = ?1", [number])?;
    tx.commit()?;
    Ok(cleared)
}

/// What trying out a request came to.
enum Tried {
    /// What it did, kept in the transaction for the next ones to see.
    Made(Item),
    /// Its change was made before.
    Before,
    /// A tool that only shows what it would do.
    Preview(Output),
    /// A step that no longer applies.
    Moot,
}

fn try_out(tx: &mut Transaction, r: &Request, files: &Files, now: i64) -> Result<Tried, ApiError> {
    let actor = r.maker.actor();
    let point = tx.savepoint()?;
    let id = match &r.work {
        Work::Note { folder_id, text, .. } => {
            ai::notes::set_note(&point, actor.user, *folder_id, text, now)?;
            point.commit()?;
            return Ok(Tried::Made(Item::Note(Note { folder_id: *folder_id, text: text.clone(), at: now })));
        }
        Work::AiSettings { settings, .. } => {
            let kept = ai::settings::put_synced(&point, actor.user, settings.as_ref())?;
            point.commit()?;
            return Ok(Tried::Made(Item::AiSettings(kept)));
        }
        Work::Purge { before, .. } => {
            let cleared = purgeable(&point, *before)?;
            if cleared.is_empty() {
                return Ok(Tried::Moot);
            }
            replay::purge(&point, actor.user, &cleared)?;
            point.commit()?;
            return Ok(Tried::Made(Item::Purge(cleared)));
        }
        Work::Mutation { mutation, .. } => mutation.id,
        Work::Tool { id, .. } | Work::Step { id, .. } | Work::ClearLog { id, .. } => *id,
    };
    if mutate::earlier(&point, &actor, id)?.is_some() {
        return Ok(Tried::Before);
    }
    let actor = match &r.work {
        Work::Mutation { mutation, agent, .. } => mutate::maker(&point, &actor, mutation, agent.as_deref())?,
        _ => actor,
    };
    let (ops, done) = match &r.work {
        Work::Mutation { mutation, .. } => {
            (mutation.ops.clone(), mutate::run(&point, &actor, &mutation.ops, now, &mutate::local(mutation, now))?)
        }
        Work::Tool { build, local, .. } => match write::attempt(&point, &actor, files, now, local.clone(), build)? {
            Attempt::Preview(output) => return Ok(Tried::Preview(output)),
            Attempt::Made { ops, done } => (ops, done),
        },
        Work::Step { make, .. } => match make(&point, &actor, now)? {
            Some(made) => made,
            None => return Ok(Tried::Moot),
        },
        Work::ClearLog { .. } => {
            log::clear(&point, actor.user, id, now)?;
            point.commit()?;
            return Ok(Tried::Made(Item::ClearLog(LogCleared { id, at: now })));
        }
        Work::Note { .. } | Work::AiSettings { .. } | Work::Purge { .. } => unreachable!("made above"),
    };
    mutate::record(&point, &actor, id, &ops, &done, now)?;
    // For what comes after it in the same commit, the end of the round it was made in; here, as it is answered.
    if let Work::Mutation { mutation, .. } = &r.work
        && let Some(run) = mutation.run
    {
        store::call_made(&point, run, id)?;
    }
    point.commit()?;
    let plugin = actor.plugin.cloned();
    Ok(Tried::Made(Item::Mutation(Made {
        id,
        at: now,
        via: actor.via.map(str::to_owned),
        plugin,
        ops: done.ops(&ops),
        effects: done.effects(),
        older: Vec::new(),
    })))
}

/// The files nothing can need any more (`attachments::GONE`).
fn purgeable(c: &Connection, before: i64) -> rusqlite::Result<Vec<Cleared>> {
    c.prepare(&format!("SELECT id, type, size, created_at, unused_at FROM files WHERE {} AND NOT purged ORDER BY id", attachments::GONE))?
        .query_map([before], |r| {
            Ok(Cleared { id: r.get(0)?, media_type: r.get(1)?, size: r.get(2)?, created_at: r.get(3)?, unused_at: r.get(4)? })
        })?
        .collect()
}
