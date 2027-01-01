//! The sync task: it reads in other devices' commits under the changes made here (unsent.rs), writes these as the next commit, and
//! keeps the drive cleared (docs/local/drive.md#运行).

use std::collections::{HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use nexttodo_core::i18n;
use nexttodo_core::model::{FileId, FileSize};
use nexttodo_core::tr;
use rusqlite::Connection;
use tokio::sync::{Notify, mpsc, watch};
use tokio::task::JoinSet;
use uuid::Uuid;

use super::commit::{self, Commit, Head, Item};
use super::encrypted::Keyring;
use super::place::{POINTER, Place};
use super::remote::{Created, Failed, Remote};
use super::request::{Request, Tried, try_out};
use super::setup::Making;
use super::unsent::{self, Coming, Wrong};
use super::uploads::{self, Going, Uploads};
use super::{
    AWAY_MS, BACKOFF, BACKOFF_MAX, BATCH, BIG_BACKOFF_MAX, CHECK_MS, COMPARED_AFTER, COMPARED_FOR, DAY_MS, HALFWAY_MS, KEPT_MS, LIST_MS,
    Looked, OPENING, POLL, READS, Reached, SOON, SPACING, Status, Syncing, Trouble, UNSEEN, USED, setup, snapshot,
};
use crate::crypto::DataKey;
use crate::error::ApiError;
use crate::files::Files;
use crate::rt::Instant;
use crate::{Clock, Db, Hub, ai, backup, db, store};

pub(super) struct Worker {
    pub(super) db: Db,
    pub(super) hub: Hub,
    pub(super) clock: Clock,
    pub(super) files: Arc<Files>,
    /// To turn itself off with, when it has to stop.
    pub(super) syncing: Arc<Syncing>,
    /// The data directory.
    pub(super) dir: PathBuf,
    pub(super) reached: watch::Receiver<Reached>,
    /// To go on in another generation by, where the history does.
    pub(super) reaches: Arc<watch::Sender<Reached>>,
    pub(super) user: String,
    /// The generation it syncs through, as `nexttodo.json` has it.
    pub(super) place: Place,
    /// Whether that was found to point there since the app started.
    pub(super) sure: bool,
    /// Where it says the history went on since.
    pub(super) elsewhere: Option<Place>,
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
    /// Whether it looks at the drive by itself, rather than only for who waits for it (docs/local/drive.md#自动同步).
    pub(super) auto: watch::Receiver<bool>,
    /// Told the last time it was asked to sync before it last read in all there was, or was held up.
    pub(super) looked: watch::Sender<Looked>,
    /// Set to stop: the task stops at the next request to the drive, or before the next thing it
    /// does, never as it writes here.
    pub(super) stop: watch::Receiver<bool>,
    /// Waiting to be made in the drive before they are here, in the order they came.
    pub(super) queue: VecDeque<Request>,
    /// How many changes made here are not in the drive yet, as last looked.
    pub(super) unsent: usize,
    /// Whether this device has numbers for tasks left, as last looked.
    pub(super) numbered: bool,
    /// When a commit was last sent.
    pub(super) wrote: Option<Instant>,
    /// No page is in sight any more, and what was made till then goes at once: the app may be stopped soon.
    pub(super) leaving: bool,
    /// The data here is not the drive's with the changes made here on top: it is to be made anew (docs/local/drive.md#自查).
    pub(super) astray: bool,
    /// A commit sent for the next number and not yet written here: in the drive there, or not.
    pub(super) sent: Option<Sent>,
    pub(super) uploads: Uploads,
    /// A snapshot on its way for a device that can't read a commit.
    pub(super) helping: JoinSet<()>,
    /// Every how many commits a snapshot is kept: `SNAPSHOT_EVERY`, fewer in tests.
    pub(super) every: i64,
    pub(super) comparing: Option<Comparing>,
    pub(super) carried: Option<Carried>,
}

/// What is in the generation the history is being moved to already.
pub(super) struct Carried {
    to: Reached,
    files: HashSet<FileId>,
    /// Those not in the drive as they were looked for: another device had yet to upload them.
    late: HashSet<FileId>,
    /// Those still to go.
    left: Vec<(FileId, FileSize)>,
}

impl Carried {
    /// File `id` went there, or was not in the drive to be had.
    fn went(&mut self, id: FileId, there: bool) {
        self.left.retain(|(left, _)| *left != id);
        if there { &mut self.files } else { &mut self.late }.insert(id);
    }
}

/// A copy of the data here as of a commit another device keeps a snapshot at, to be compared with that once it is there.
pub(super) struct Comparing {
    number: i64,
    copy: PathBuf,
    /// When it is looked for, and for how long it was waited till then.
    at: Instant,
    waited: Duration,
}

impl Drop for Comparing {
    fn drop(&mut self) {
        // Left there otherwise till the app starts again.
        let _ = std::fs::remove_file(&self.copy);
    }
}

pub(super) struct Sent {
    id: Uuid,
    body: Vec<u8>,
    requests: Vec<Request>,
    /// The drive said it is in: only whether the folder is still the one is open. Else it may be in, or not.
    written: bool,
}

/// What goes into the next commit: the changes made here, and what those asked for came to.
struct Next {
    items: Vec<Item>,
    /// Of each of those asked for; none where the changes made here fill it.
    tried: Option<Vec<Result<Tried, ApiError>>>,
    /// Numbers to set aside for this device, should few be left.
    numbers: Option<Item>,
}

/// A commit as read from the drive, none where there is none.
type Read = Result<Option<Vec<u8>>, Failed>;

impl Worker {
    pub(super) async fn run(
        mut self,
        mut requests: mpsc::UnboundedReceiver<Request>,
        wake: Arc<Notify>,
        made: Arc<Notify>,
        enabling: bool,
    ) {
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
        // Up to which time it was asked to sync it has looked at the drive for: some may still wait, for files.
        let mut heard = 0;
        loop {
            if *self.stop.borrow() {
                return self.end(requests);
            }
            // Reached another way, it may be another copy of the folder.
            if self.reached.has_changed().unwrap_or(false) {
                self.reached.mark_unchanged();
                self.uploads.anew();
                (self.helping, self.carried) = (JoinSet::new(), None);
                (self.free, self.near) = (None, false);
            }
            // Those asked by now are answered by what follows, which has the changes they wait for.
            let asked = self.asked.load(Ordering::SeqCst);
            self.awaited = asked != heard;
            if self.awaited {
                self.checked = None;
                self.free = None;
            }
            while let Ok(r) = requests.try_recv() {
                self.queue.push_back(r);
            }
            // Told they were not made.
            self.queue.retain(|r| !r.progress.given_up());
            if !self.wanted(asked) {
                // However long it rests, it starts as afresh then.
                (self.rested, backoff) = (Duration::ZERO, BACKOFF);
                if self.wait(&mut requests, &wake, &made, None, false).await {
                    continue;
                }
                return self.end(requests);
            }
            let stepped = match self.step().await {
                Err(Trouble::Moved(to)) => {
                    self.elsewhere = Some(to);
                    Ok(true)
                }
                Err(Trouble::Outdated) => {
                    let pointer = self.place.pointer();
                    self.call(move |r| r.replace(POINTER, &pointer)).await.map(|()| true)
                }
                stepped => stepped,
            };
            let now = self.clock.now();
            // The drive turned it away for asking too often.
            let limited = matches!(stepped, Err(Trouble::Drive(Failed::Limited(_))));
            self.held_up = matches!(stepped, Err(Trouble::Drive(_)));
            let (wait, problem) = match stepped {
                Ok(more) => {
                    self.answered = Some(now);
                    let here = self.reached.borrow().clone();
                    // A failure to read them is logged as it is made: they go with the next look.
                    let left = self.db.call(|c| Ok(uploads::left(c)?)).await.unwrap_or_default();
                    self.uploads.start(&here, left, self.carried.as_ref().map(|c| (&c.to, c.left.as_slice())));
                    let (done, problem) = (self.done(), self.uploads.problem());
                    self.report(|s| (s.problem, s.locked) = (problem.clone(), false));
                    backoff = BACKOFF;
                    if more {
                        busy = true;
                        continue;
                    }
                    if done {
                        self.report(|s| s.synced_at = Some(now));
                    }
                    quiet = if std::mem::take(&mut busy) { 0 } else { quiet + 1 };
                    // Files held up are tried again before that, and what waits for more to go with it goes.
                    let sooner = [self.uploads.wait(), if self.unsent > 0 { self.spacing() } else { None }];
                    (sooner.into_iter().flatten().fold(self.rest(quiet), Duration::min), problem)
                }
                Err(Trouble::Stopped) => return self.end(requests),
                Err(trouble @ (Trouble::Replaced | Trouble::Taken)) => return self.give_up(trouble, requests).await,
                Err(trouble) => {
                    tracing::warn!(?trouble, "sync with the drive held up");
                    let problem = trouble.message();
                    self.report(|s| (s.problem, s.locked) = (Some(problem.clone()), matches!(trouble, Trouble::Locked)));
                    let still = matches!(trouble, Trouble::NewerVersion | Trouble::Unreadable(_) | Trouble::Broken | Trouble::Locked);
                    let wait = if still { POLL } else { backoff };
                    backoff = (backoff * 2).min(BACKOFF_MAX);
                    (wait, Some(problem))
                }
            };
            self.report(|s| s.looked = Some(Instant::now()));
            heard = asked;
            // Not yet for the changes whose files are on their way.
            if problem.is_some() || self.done() {
                self.looked.send_replace((asked, problem));
            }
            self.rested = wait;
            if !self.wait(&mut requests, &wake, &made, Some(wait), limited).await {
                return self.end(requests);
            }
        }
    }

    /// Whether the drive is to be looked at: always, where that goes by itself; or else while someone waits for it, having asked to sync, for
    /// what is to be in the drive first, sent without an answer maybe, or for the history to be moved (docs/local/drive.md#自动同步).
    fn wanted(&self, asked: u64) -> bool {
        let waiting = || self.queue.iter().chain(self.sent.iter().flat_map(|s| &s.requests)).any(|r| !r.can_wait());
        let moving = || setup::kept(&self.dir).is_ok_and(|kept| kept.is_some_and(|kept| kept.moving().is_some()));
        *self.auto.borrow() || asked != self.looked.borrow().0 || waiting() || moving()
    }

    /// Waits for something to do, `wait` at most where it is given; no change is a reason to cut it short where the drive is `limited`, asking
    /// for it. Whether to go on: not once the task is to stop.
    async fn wait(
        &mut self,
        requests: &mut mpsc::UnboundedReceiver<Request>,
        wake: &Notify,
        made: &Notify,
        wait: Option<Duration>,
        limited: bool,
    ) -> bool {
        let stopping = self.stopping();
        let over = async {
            match wait {
                Some(wait) => crate::rt::sleep(wait).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            // Taken in at once, but where the drive asked for a wait: a change is no reason to cut it short.
            r = requests.recv(), if !limited => match r {
                Some(r) => self.queue.push_back(r),
                None => return false,
            },
            () = made.notified(), if !limited => self.used = Instant::now(),
            done = self.uploads.next(), if self.uploads.going() => match done {
                Some((Going::Over(id, _), there)) => {
                    if let Some(carried) = &mut self.carried {
                        carried.went(id, there);
                    }
                }
                Some((done, _)) => {
                    // A failure is logged as it is made: found in the drive then, it is not sent again.
                    let _ = self.db.call(move |c| Ok(uploads::forget(c, done)?)).await;
                }
                None => {}
            },
            () = wake.notified() => {
                (self.free, self.used) = (None, Instant::now());
                self.uploads.hurry();
            }
            // A page came in sight, or went: looked at now, and then as often as that has it.
            seen = self.sight.changed() => {
                seen.expect("held by the server's state");
                self.leaving = *self.sight.borrow() == 0;
            }
            // By itself again, it is looked at at once. An error: the handle is gone, and the task is to stop.
            _ = self.auto.changed() => self.free = None,
            () = stopping => return false,
            () = over => self.free = None,
        }
        true
    }

    /// How long the drive is left alone, `quiet` looks at it after something was read in or written
    /// (docs/local/drive.md#运行).
    fn rest(&self, quiet: usize) -> Duration {
        if *self.sight.borrow() == 0 {
            return UNSEEN;
        }
        let steady = if self.used.elapsed() < USED { self.reached.borrow().plain.often() } else { POLL };
        SOON.get(quiet).map_or(steady, |soon| steady.min(*soon))
    }

    /// Whether all made here is in the drive, with its files.
    fn done(&self) -> bool {
        self.unsent == 0 && self.queue.is_empty() && self.uploads.done()
    }

    /// How long the changes made here wait for more to go into the drive with them, one commit having gone just before; not with someone
    /// waiting for them.
    fn spacing(&self) -> Option<Duration> {
        if !self.queue.is_empty() || self.awaited || self.leaving {
            return None;
        }
        SPACING.checked_sub(self.wrote?.elapsed()).filter(|left| !left.is_zero())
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
        for mut r in self.queue.drain(..).chain(self.sent.take().into_iter().flat_map(|s| s.requests)) {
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
            let generation = self.place.id.clone();
            let _ = self.call(move |r| r.clear(&generation)).await;
        }
        if let Err(e) = setup::forget(&self.db, &self.dir, self.clock.now()).await {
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
            self.reached.borrow().plain.renew();
        }
        let noted;
        (self.unsent, self.numbered, [_, noted]) =
            self.db.call(|c| Ok((unsent::count(c)?, unsent::numbers_left(c)? > 0, Place::kept(c)?))).await?;
        // Before all else: this generation may be gone from the drive.
        if let Some(to) = noted {
            return self.follow(to, true).await;
        }
        if let Some(to) = self.elsewhere.clone() {
            return self.follow(to, false).await;
        }
        if let Some(number) = self.broken {
            return self.get_over(number).await;
        }
        if self.held_up {
            // One request to find out whether it is over, rather than several turned away.
            self.check().await?;
            self.held_up = false;
        }
        if self.astray {
            self.anew().await?;
            return Ok(true);
        }
        // All it needs to know of the drive is asked at once.
        let idle = self.sent.is_none() && !self.writes();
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
        // comes there any more, as if nothing was changed. One that writes asks as it does; but it may read what it wrote so before the
        // app stopped, which is not in the drive for that.
        let pointer = !self.sure || (idle && self.checked.is_none_or(|at| now - at >= CHECK_MS));
        let (listed, read) = self.ask(snapshots, commits, pointer).await?;
        if let Some(names) = listed {
            if let Some(number) = snapshot::numbers(&names).last().copied().filter(|n| *n >= self.applied + self.every) {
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
        if !self.writes() {
            self.leaving = false;
            return self.rest_of_it().await;
        }
        if self.spacing().is_some() {
            return Ok(false);
        }
        self.write(!known).await
    }

    /// Whether there is something for the next commit. With the app open and no number left for a task made in it, that is some: the first
    /// one is not to wait for the drive either (docs/local/drive.md#编号).
    fn writes(&self) -> bool {
        self.unsent > 0 || !self.queue.is_empty() || (!self.numbered && *self.sight.borrow() > 0)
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
        let (generation, from) = (self.place.id.clone(), self.applied + 1);
        let (names, read, pointed) = self
            .call(move |r| {
                let dir = format!("{generation}/snapshots");
                std::thread::scope(|s| {
                    let names = snapshots.then(|| s.spawn(|| r.list(&dir)));
                    let pointed = pointer.then(|| s.spawn(|| r.get(POINTER)));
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
        // One at least was asked for: those there, and what came in place of the next.
        let (mut commits, mut stopped) = (Vec::new(), None);
        for one in read.by_ref() {
            match one {
                Ok(Some(body)) => match parse(&body) {
                    Ok(commit) => commits.push(commit),
                    Err(trouble) => {
                        stopped = Some(Err(trouble));
                        break;
                    }
                },
                Ok(None) => {
                    stopped = Some(Ok(()));
                    break;
                }
                Err(f) => {
                    stopped = Some(Err(f.into()));
                    break;
                }
            }
        }
        // Asked for before another device wrote it, and one after it once that was: read alone next.
        let after = read.any(|r| matches!(r, Ok(Some(_))));
        let (some, over) = (!commits.is_empty(), commits.last().is_some_and(Commit::last));
        if some {
            self.contested = false;
        }
        while !commits.is_empty() {
            // Up to one a snapshot is kept at, by whoever wrote it.
            let upto = usize::try_from(self.every - self.applied % self.every).expect("few").min(commits.len());
            let rest = commits.split_off(upto);
            self.write_in(std::mem::replace(&mut commits, rest)).await?;
            if self.astray {
                return Ok(true);
            }
            if self.applied % self.every == 0 {
                self.keep_to_compare().await;
            }
        }
        if over {
            return Ok(true);
        }
        match stopped {
            // All there: likely more.
            None => {
                self.full = if several { READS.len() } else { self.full + 1 };
                Ok(true)
            }
            Some(Err(Trouble::Unreadable(why))) => {
                self.contested = false;
                self.unreadable(&why);
                Ok(true)
            }
            Some(Err(trouble)) if !some => Err(trouble),
            Some(Err(_)) => {
                self.full = 0;
                Ok(true)
            }
            Some(Ok(())) => {
                self.full = 0;
                if after {
                    return Ok(true);
                }
                if std::mem::take(&mut self.contested) {
                    // Written by another device, and not there: a folder deleted, say. Held off for a while,
                    // rather than asked again at once.
                    return Err(Failed::Unknown(tr!("网盘的回答前后矛盾")).into());
                }
                self.free = Some(Instant::now());
                Ok(false)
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
                let path = format!("{}/snapshots/{wanted}", self.place.id);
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
        let dir = format!("{}/snapshots", self.place.id);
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
        let remote = self.remote();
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

    /// Writes the changes made here as the next commit, and after them what is to be made in the drive first, on the latest data. On
    /// data not `just_read`, the drive turns away what they did, should there be newer; what did nothing, failed or only looked is tried
    /// again once the newer is read.
    async fn write(&mut self, just_read: bool) -> Result<bool, Trouble> {
        let asked: Vec<Request> = self.queue.drain(..self.queue.len().min(BATCH)).collect();
        let (now, files, bare) = (self.clock.now(), self.files.clone(), !self.numbered && asked.is_empty());
        let (asked, next) = self
            .db
            .call(move |c| {
                let next = next(c, &asked, &files, now)?;
                Ok((asked, next))
            })
            .await?;
        let Next { mut items, tried, numbers } = next;
        let Some(tried) = tried.filter(|_| !bare) else {
            self.requeue(asked);
            items.extend(numbers);
            // They came with the commits just read, if there are none to write now.
            return if items.is_empty() { Ok(true) } else { self.send(items, Vec::new()).await };
        };
        if !just_read && !tried.iter().all(|t| matches!(t, Ok(Tried::Made(..) | Tried::Before))) {
            self.free = None;
            self.requeue(asked);
            return Ok(true);
        }
        let mut kept = Vec::new();
        for (mut r, tried) in asked.into_iter().zip(tried) {
            match tried {
                Err(e) => r.fail(e),
                Ok(Tried::Preview(output)) => r.show(output),
                Ok(Tried::Moot) => r.moot(),
                Ok(Tried::Made(item, _)) => {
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
        items.extend(numbers);
        // Each is sent from now on, unless the one waiting gave up meanwhile: then made again
        // without it.
        if !kept.iter().all(|r| r.progress.send()) {
            self.requeue(kept);
            return Ok(true);
        }
        self.send(items, kept).await
    }

    /// Writes `items` as the next commit, which answers `requests`.
    async fn send(&mut self, items: Vec<Item>, requests: Vec<Request>) -> Result<bool, Trouble> {
        self.wrote = Some(Instant::now());
        let id = Uuid::now_v7();
        self.create(Sent { id, body: commit::pack(id, &items), requests, written: false }, false).await
    }

    /// Writes `sent` at the next number, unless another commit is there. Sent `again`, after one
    /// without an answer, it may be in already: nothing this write meets says otherwise, and it stays
    /// to settle.
    async fn create(&mut self, mut sent: Sent, again: bool) -> Result<bool, Trouble> {
        let path = commit::path(&self.place.id, self.applied + 1);
        let body = sent.body.clone();
        // Whether the folder is still the one is asked as the commit goes up, for no change to wait for two answers: made
        // anew, the commit is in the old generation, which no one reads and which is cleared, and syncing stops.
        let went = self.call(move |r| {
            Ok(std::thread::scope(|s| {
                let pointed = s.spawn(|| r.get(POINTER));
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
                // Should it not go in here, it is in the drive: with the next step.
                let body = sent.body.clone();
                self.apply(&body, sent).await?;
                self.free = Some(Instant::now());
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
        self.apply(&body, sent).await?;
        Ok(true)
    }

    /// Writes commit `body`, the next one, here: `sent`, or another device's in its place, on which what `sent` was to answer is tried
    /// again. Where it doesn't go in, `sent` is still to settle.
    async fn apply(&mut self, body: &[u8], sent: Sent) -> Result<(), Trouble> {
        let commit = match parse(body) {
            Ok(commit) => commit,
            Err(trouble) => {
                self.sent = Some(sent);
                let Trouble::Unreadable(why) = trouble else { return Err(trouble) };
                self.unreadable(&why);
                return Ok(());
            }
        };
        let (ours, last) = (commit.id == sent.id, commit.last());
        let (requests, went) = self.advance(vec![commit], sent.requests).await;
        let written = match went {
            Ok(written) => written,
            Err(trouble) => {
                self.sent = Some(Sent { requests, ..sent });
                return trouble.map_or(Ok(()), Err);
            }
        };
        if ours {
            self.wrote(requests, written, last).await
        } else {
            self.requeue(requests);
            Ok(())
        }
    }

    /// What follows a commit of this device's going in, here and in the drive: the answers, deleting the files it `cleared` from the
    /// drive, and every so many commits a snapshot; not at the `last` one, which a device reading the snapshot in its place would not see.
    async fn wrote(&mut self, requests: Vec<Request>, cleared: Vec<FileId>, last: bool) -> Result<(), Trouble> {
        self.answer(requests).await?;
        self.unstore(cleared).await;
        if self.applied % self.every == 0 && !last {
            self.keep_snapshot().await;
        }
        Ok(())
    }

    /// Takes a snapshot of the data at this number, and has it put into the drive meanwhile, and what
    /// is no longer needed there cleared after (docs/local/drive.md#网盘里的文件). When that fails, joining
    /// devices and those far behind read an earlier one.
    async fn keep_snapshot(&mut self) {
        let Some(bytes) = self.take_snapshot().await else { return };
        let (remote, generation, every) = (self.remote(), self.place.id.clone(), self.every);
        let (number, now) = (self.applied, self.clock.now());
        crate::spawn_blocking(move || {
            let kept = remote
                .create(&format!("{generation}/snapshots/{number}.db.gz"), &bytes)
                .and_then(|_| clear(remote.as_ref(), &generation, now, every));
            if let Err(f) = kept {
                tracing::warn!(error = f.message(), number, "keeping a snapshot in the drive");
            }
        });
    }

    /// The drive's data at this number, as a snapshot has it; none when it could not be taken, which is logged.
    async fn take_snapshot(&mut self) -> Option<Vec<u8>> {
        let (db, dir) = (self.db.clone(), self.dir.join("sync"));
        let taken = crate::spawn_blocking(move || snapshot::take(&db, &dir)).await.expect("taking a snapshot panicked");
        self.astray |= matches!(taken, Err(Wrong::Astray));
        taken.inspect_err(|e| tracing::error!("taking a snapshot: {e:?}")).ok()
    }

    /// Puts back requests that were not written, first in line; those given up on, told they may
    /// have been made, are not made after all.
    fn requeue(&mut self, requests: Vec<Request>) {
        for r in requests.into_iter().rev().filter(|r| r.progress.unsend()) {
            self.queue.push_front(r);
        }
    }

    /// Reads snapshot `number` in place of the commits up to it (docs/local/drive.md#运行).
    async fn swap(&mut self, number: i64, file: &str) -> Result<(), Trouble> {
        let path = format!("{}/snapshots/{file}", self.place.id);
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
        let swapped = match unpacked {
            Ok(()) => self.swap_in(copy.clone(), self.place.clone(), number).await,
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

    /// Puts the data of the database at `path`, the drive's up to commit `number` of the generation `place`, in place of the shared data
    /// here, under the changes made here.
    async fn swap_in(&self, path: PathBuf, place: Place, number: i64) -> Result<(), Trouble> {
        let (user, hub, files, now) = (self.user.clone(), self.hub.clone(), self.files.clone(), self.clock.now());
        self.db
            .call(move |c| {
                unsent::swap(c, &files, &path, &place, number, now)?;
                hub.changed(&user);
                Ok(())
            })
            .await?;
        Ok(())
    }

    /// Makes the data here anew from the drive's, up to where it was read in at least, under the changes made here
    /// (docs/local/drive.md#自查).
    async fn anew(&mut self) -> Result<(), Trouble> {
        tracing::error!(applied = self.applied, "the data here is not the drive's: made anew from it");
        let (here, place) = (self.reached.borrow().clone(), self.place.clone());
        self.read_anew(&here, &place, true).await?;
        self.astray = false;
        Ok(())
    }

    /// Puts all there is of the generation `place`, reached as `there`, in place of the shared data here, under the changes made here; what
    /// was here kept beside, to `keep` it.
    async fn read_anew(&mut self, there: &Reached, place: &Place, keep: bool) -> Result<(), Trouble> {
        let (generation, dir) = (there.generation.clone(), self.dir.join("sync"));
        let read = self.call_on(there.remote(), move |r| Ok(setup::read_all(r, &generation))).await??;
        let path = dir.join(format!("anew-{}.db", Uuid::now_v7()));
        let (to, at) = (path.clone(), place.clone());
        let made = crate::spawn_blocking(move || {
            std::fs::create_dir_all(&dir)?;
            setup::put_together(&to, &at, read)
        })
        .await
        .expect("putting the drive's data together panicked");
        let swapped = match made {
            Ok(number) => match if keep { self.keep_ours().await } else { Ok(()) } {
                Ok(()) => self.swap_in(path.clone(), place.clone(), number).await.map(|()| number),
                Err(trouble) => Err(trouble),
            },
            Err(e) => Err(Trouble::Unreadable(format!("{e:#}"))),
        };
        // What failed is what to tell.
        let _ = std::fs::remove_file(&path);
        (self.applied, self.free) = (swapped?, None);
        // What was sent is in what was read, or was never written: made again then.
        if let Some(sent) = self.sent.take() {
            self.requeue(sent.requests);
        }
        Ok(())
    }

    /// Goes on in generation `to`, where the history here does, or where it went on from there since (docs/local/drive.md#换一代): with the
    /// data as it is, all of this generation having been read in (`whole`), which that one begins with; else with what is there in place
    /// of the shared data here, under the changes made here.
    async fn follow(&mut self, mut to: Place, mut whole: bool) -> Result<bool, Trouble> {
        let here = self.reached.borrow().clone();
        match self.get(POINTER.into()).await?.map(|b| Place::read(&b)).transpose()? {
            Some(there) if there.id == to.id => {}
            Some(there) if there.from.contains(&to.id) => (to, whole) = (there, false),
            // Whoever moved it was cut short before `nexttodo.json` said so.
            Some(there) if to.from.contains(&there.id) => {
                let pointer = to.pointer();
                self.call(move |r| r.replace(POINTER, &pointer)).await?;
            }
            _ => return Err(Trouble::Replaced),
        }
        let there = Reached { generation: to.id.clone(), key: self.key(&to)?, ..here };
        // The files here that are not there: whoever moved it had not got them, or they came since.
        let (dir, files) = (format!("{}/files", to.id), self.files.clone());
        let names = self.call(move |r| r.list(&dir)).await?;
        self.db.call(move |c| uploads::missing(c, &files, &names)).await?;
        if whole {
            let (id, place) = (to.id.clone(), to.json());
            let there = "UPDATE sync_state SET generation = ?1, place = ?2, moved = NULL";
            self.db.call(move |c| Ok(c.execute(there, [id, place])?)).await?;
        } else {
            self.read_anew(&there, &to, false).await?;
        }
        self.reaches.send_modify(|r| (r.generation, r.key) = (there.generation, there.key));
        self.reached.mark_unchanged();
        self.uploads = Uploads::new(self.files.clone());
        (self.helping, self.comparing, self.carried) = (JoinSet::new(), None, None);
        (self.checked, self.free, self.near, self.listed, self.broken) = (Some(self.clock.now()), None, false, None, None);
        tracing::info!(encrypted = to.encrypted, whole, applied = self.applied, "the history goes on in another generation");
        (self.place, self.elsewhere) = (to, None);
        self.arrived()?;
        Ok(true)
    }

    /// Notes that this device is in its generation: those it came from, and one it was moving the history to when another device had it
    /// go here, are needed no more.
    fn arrived(&self) -> Result<(), Trouble> {
        let (id, until) = (self.place.id.clone(), self.clock.now() + setup::UNNEEDED_MS);
        let arrived = |kept: &mut setup::Kept| {
            kept.give_up(until);
            kept.unneeded.extend(self.place.from.iter().map(|g| (g.clone(), until)));
            kept.unneeded.remove(&id);
            kept.keys.retain(|generation, _| *generation == id);
        };
        Ok(setup::amend(&self.dir, arrived).map_err(setup::internal)?)
    }

    /// What the files of `place` are encrypted with, if they are.
    fn key(&self, place: &Place) -> Result<Option<DataKey>, Trouble> {
        if !place.encrypted {
            return Ok(None);
        }
        setup::key(&self.dir, &place.id).map_err(setup::internal)?.map(Some).ok_or(Trouble::Locked)
    }

    /// With nothing to read in or to write: moves the history on, where the settings asked for that; clears a generation no device needs
    /// any more; or checks the data here. Whether there is more to do at once.
    async fn rest_of_it(&mut self) -> Result<bool, Trouble> {
        let kept = setup::kept(&self.dir).map_err(setup::internal)?;
        let (making, unneeded) = kept.map(|kept| (kept.making, kept.unneeded)).unwrap_or_default();
        match making {
            Some(to) if to.place.from.last() == Some(&self.place.id) => return self.move_on(to).await,
            // There by now, or somewhere else, and stopped before that was noted.
            Some(_) => {
                self.arrived()?;
                return Ok(true);
            }
            None => self.carried = None,
        }
        let now = self.clock.now();
        if let Some(generation) = unneeded.into_iter().find(|(_, at)| *at <= now).map(|(generation, _)| generation) {
            // Again in an hour, should it fail or be cut short.
            let later = |kept: &mut setup::Kept| _ = kept.unneeded.insert(generation.clone(), now + LIST_MS);
            setup::amend(&self.dir, later).map_err(setup::internal)?;
            let (remote, dir) = (self.remote(), self.dir.clone());
            crate::spawn_blocking(move || {
                let cleared = remote.clear(&generation).map_err(|f| anyhow::anyhow!(f.message().to_owned()));
                if let Err(e) = cleared.and_then(|()| setup::amend(&dir, |kept| _ = kept.unneeded.remove(&generation))) {
                    tracing::warn!("clearing a generation no device needs any more: {e:#}");
                }
            });
        }
        self.compare().await
    }

    /// Moves the history to generation `to` (docs/local/drive.md#换一代): first the files, which go beside the syncing; then a snapshot as of
    /// now, and as the last commit here that it goes on there. Where another device's comes first, that is read in, and the snapshot taken
    /// again.
    async fn move_on(&mut self, Making { place: to, ring }: Making) -> Result<bool, Trouble> {
        if self.carried.as_ref().is_none_or(|c| c.to.generation != to.id) {
            let key = ring.as_ref().map(|ring| ring.key.clone());
            let there = Reached { generation: to.id.clone(), key, ..self.reached.borrow().clone() };
            let g = to.id.clone();
            let names = self.call(move |r| {
                for dir in [g.clone(), format!("{g}/log"), format!("{g}/files"), format!("{g}/snapshots")] {
                    r.mkdir(&dir)?;
                }
                r.list(&format!("{g}/files"))
            });
            let files = names.await?.iter().filter_map(|name| Uuid::parse_str(name).ok()?.try_into().ok()).collect();
            // Here once more should the drive be reached another way since: that may be a copy of the folder, without them.
            self.put_keys(ring, &to.id).await?;
            self.uploads.anew();
            self.carried = Some(Carried { to: there, files, late: HashSet::new(), left: Vec::new() });
        }
        let all = self.db.call(|c| Ok(store::shared_files(c)?)).await?;
        let carried = self.carried.as_mut().expect("there by now");
        let still = |(id, _): &(FileId, FileSize)| !carried.files.contains(id) && !carried.late.contains(id);
        let left: Vec<_> = all.iter().copied().filter(still).collect();
        let (done, late, there) = (all.len() - left.len(), carried.late.clone(), carried.to.clone());
        carried.left = left;
        self.report(|s| s.carried = (done, all.len()));
        if done < all.len() {
            return Ok(false);
        }
        if !late.is_empty() {
            let dir = format!("{}/files", self.place.id);
            let names: HashSet<String> = self.call(move |r| r.list(&dir)).await?.into_iter().collect();
            let late: HashSet<_> = late.into_iter().filter(|id| !names.contains(&id.to_string())).collect();
            let carried = self.carried.as_mut().expect("there still");
            if late.len() < carried.late.len() {
                carried.late = late;
                return Ok(true);
            }
        }
        let snapshot = self.take_snapshot().await.ok_or_else(|| Trouble::Here(ApiError::internal()))?;
        // Numbered as the last commit here is to be, which the numbers there go on from. Another device's may have that one: the snapshot
        // with what it did is another file then, which this one, should the drive be late with it, doesn't write over.
        let path = format!("{}/snapshots/{}.db.gz", there.generation, self.applied + 1);
        self.call_on(there.remote(), move |r| r.create(&path, &snapshot)).await?;
        // Called off meanwhile, or called off and another asked for, it stays as it is.
        let still = setup::kept(&self.dir).map_err(setup::internal)?.is_some_and(|kept| kept.moving().is_some_and(|now| now.id == to.id));
        if still { self.send(vec![Item::Moved(to)], Vec::new()).await } else { Ok(true) }
    }

    /// Has the drive keep the key of generation `g`, which is being made, as `ring` has it, if it is encrypted: before anything is.
    async fn put_keys(&self, ring: Option<Keyring>, g: &str) -> Result<(), Trouble> {
        let Some(ring) = ring else { return Ok(()) };
        let root = format!("{g}/");
        self.call(move |r| ring.put(r, &root)).await
    }

    /// Keeps the data here as it is, where the data a restore replaces is kept.
    async fn keep_ours(&self) -> Result<(), Trouble> {
        let (dir, now) = (self.dir.clone(), self.clock.now());
        let keep = move |c: &mut Connection| {
            let kept = backup::kept(&dir, now)?;
            std::fs::create_dir_all(&kept)?;
            db::copy(c, &kept.join(backup::DB_FILE)).map_err(|e| {
                tracing::error!("keeping the data before it is made anew: {e:#}");
                ApiError::internal()
            })
        };
        Ok(self.db.call(keep).await?)
    }

    /// Whether `nexttodo.json` points to this generation.
    async fn check(&mut self) -> Result<(), Trouble> {
        let found = self.get(POINTER.into()).await?;
        self.pointed(found)
    }

    /// The same, `nexttodo.json` having been read as `found`.
    fn pointed(&mut self, found: Option<Vec<u8>>) -> Result<(), Trouble> {
        match found.map(|b| Place::read(&b)).transpose()? {
            Some(place) if place.id == self.place.id => {
                (self.checked, self.sure, self.place) = (Some(self.clock.now()), true, place);
                Ok(())
            }
            Some(place) if place.follows(&self.reached.borrow()) => Err(Trouble::Moved(place)),
            Some(place) if self.place.from.contains(&place.id) => Err(Trouble::Outdated),
            _ => Err(Trouble::Replaced),
        }
    }

    /// Makes the first generation from the data here, unless it is there, the app having stopped before that was noted: other devices may
    /// be in it by now, have its key wrapped by another password, or have had the history go on in another.
    async fn enable(&mut self) -> Result<(), Trouble> {
        match self.get(POINTER.into()).await?.map(|b| Place::read(&b)).transpose()? {
            None => self.make().await?,
            Some(there) if there.id == self.place.id || there.from.contains(&self.place.id) => {}
            Some(_) => return Err(Trouble::Taken),
        }
        self.db.call(|c| Ok(c.execute("UPDATE sync_state SET made = 1", [])?)).await?;
        Ok(setup::amend(&self.dir, |kept| kept.making = None).map_err(setup::internal)?)
    }

    /// The first generation of the data here: its folders, snapshot 0, and last `nexttodo.json`, which makes it the one
    /// (docs/local/drive.md#开启). From the start of it this is this device's place in the drive's history, and the changes coming meanwhile
    /// and the files of the attachments go into it after; cut short, it goes on as the app starts again.
    async fn make(&mut self) -> Result<(), Trouble> {
        let g = self.place.id.clone();
        for dir in [String::new(), "tmp".into(), g.clone(), format!("{g}/log"), format!("{g}/files"), format!("{g}/snapshots")] {
            self.call(move |r| r.mkdir(&dir)).await?;
        }
        let ring = setup::kept(&self.dir).map_err(setup::internal)?.and_then(|kept| kept.making?.ring);
        self.put_keys(ring, &g).await?;
        // Organized from here on, they would be in no round the drive keeps track of (docs/local/drive.md#运行).
        let (hub, now, place, files) = (self.hub.clone(), self.clock.now(), self.place.clone(), self.files.clone());
        self.db
            .call(move |c| {
                if c.query_row("SELECT EXISTS (SELECT 1 FROM sync_state)", [], |r| r.get(0))? {
                    return Ok(());
                }
                ai::fail_running(c, &hub, || tr!("开启同步，整理中断"), now)?;
                let tx = c.transaction()?;
                setup::begin(&tx, &place, 0, false)?;
                // The first ones are in no commit: the snapshot has the next number past them.
                let numbers = unsent::numbers(&tx)?;
                unsent::set_aside(&tx, &numbers, &numbers.device)?;
                uploads::missing(&tx, &files, &[])?;
                Ok(tx.commit()?)
            })
            .await?;
        // What was here then: what was changed since is taken back in it.
        let snapshot = self.take_snapshot().await.ok_or_else(|| Trouble::Here(ApiError::internal()))?;
        let path = format!("{}/snapshots/0.db.gz", self.place.id);
        self.call(move |r| r.create(&path, &snapshot)).await?;
        let pointer = self.place.pointer();
        loop {
            let body = pointer.clone();
            match self.call(move |r| r.create(POINTER, &body)).await {
                Ok(Created::Written) => break,
                // Whose it is, if it is there, says whether this one was written.
                Ok(Created::Exists) | Err(Trouble::Drive(Failed::Unknown(_))) => match self.get(POINTER.into()).await {
                    Ok(Some(found)) if found == pointer => break,
                    Ok(Some(_)) => return Err(Trouble::Taken),
                    Ok(None) => {}
                    Err(Trouble::Stopped) => return Err(Trouble::Stopped),
                    Err(_) => self.pause(BACKOFF_MAX).await?,
                },
                Err(trouble) => return Err(trouble),
            }
        }
        (self.checked, self.sure) = (Some(self.clock.now()), true);
        Ok(())
    }

    /// Deletes the files a commit of this device's cleared from the drive, after every device reading
    /// it deleted their own. One that can't be deleted now stays there, unused.
    async fn unstore(&self, cleared: Vec<FileId>) {
        for id in cleared {
            let path = commit::file_path(&self.place.id, id);
            if let Err(trouble) = self.call(move |r| r.delete(&path)).await {
                tracing::warn!(?trouble, "deleting a cleared file from the drive");
                return;
            }
        }
    }

    /// Writes `commits`, the next ones, here, and tells the pages once of all of them.
    async fn write_in(&mut self, commits: Vec<Commit>) -> Result<(), Trouble> {
        let (_, written) = self.advance(commits, Vec::new()).await;
        written.map(drop).or_else(|trouble| trouble.map_or(Ok(()), Err))
    }

    /// Keeps a copy of the data as it is now, to be compared with the snapshot another device keeps at this number
    /// (docs/local/drive.md#自查).
    async fn keep_to_compare(&mut self) {
        let (db, number) = (self.db.clone(), self.applied);
        let copy = self.dir.join("sync").join(format!("compared-{}.db", Uuid::now_v7()));
        let comparing = Comparing { number, copy: copy.clone(), at: Instant::now() + COMPARED_AFTER, waited: COMPARED_AFTER };
        match crate::spawn_blocking(move || snapshot::copied(&db, &copy)).await.expect("copying the data panicked") {
            Ok(_) => self.comparing = Some(comparing),
            Err(Wrong::Astray) => self.astray = true,
            Err(Wrong::Here(e)) => tracing::warn!("copying the data to compare it: {e}"),
        }
    }

    /// Compares that copy with the snapshot, once it is time and that is there: where they differ, the data here is to be made anew.
    /// Whether it is.
    async fn compare(&mut self) -> Result<bool, Trouble> {
        let Some(number) = self.comparing.as_ref().filter(|c| c.at <= Instant::now()).map(|c| c.number) else { return Ok(false) };
        let found = self.get(format!("{}/snapshots/{number}.db.gz", self.place.id)).await?;
        let mut due = self.comparing.take().expect("due");
        let Some(snapshot) = found else {
            // It could not be taken there, or is still on its way: looked for ever later.
            due.waited *= 2;
            due.at = Instant::now() + due.waited;
            self.comparing = Some(due).filter(|c| c.waited <= COMPARED_FOR);
            return Ok(false);
        };
        match crate::spawn_blocking(move || snapshot::differing(&due.copy, &snapshot)).await.expect("comparing with a snapshot panicked") {
            Ok(tables) if tables.is_empty() => Ok(false),
            Ok(tables) => {
                tracing::error!(number, ?tables, "the data here is not as the snapshot in the drive has it");
                self.astray = true;
                Ok(true)
            }
            Err(e) if e.is::<db::Newer>() => Ok(false),
            Err(e) => {
                tracing::error!(number, "comparing the data here with a snapshot: {e:#}");
                Ok(false)
            }
        }
    }

    /// Writes `commits`, the next ones, here, under the changes made here (`unsent::advance`): `asked`, which they may answer, back, and
    /// the files they cleared; or what is in the way, none where the data here is to be made anew first.
    async fn advance(&mut self, commits: Vec<Commit>, asked: Vec<Request>) -> (Vec<Request>, Result<Vec<FileId>, Option<Trouble>>) {
        let number = self.applied + i64::try_from(commits.len()).expect("few");
        let (files, now) = (self.files.clone(), self.clock.now());
        let asked = Arc::new(Mutex::new(asked));
        let given = asked.clone();
        let written = self
            .db
            .call(move |c| {
                let asked = given.lock().unwrap_or_else(PoisonError::into_inner);
                let here = files.those_here(commits.iter().flat_map(|commit| &commit.items).flat_map(Item::attached))?;
                Ok(match unsent::advance(c, Coming { commits: &commits, number, here: &here, asked: &asked }, now) {
                    Ok(cleared) => {
                        for id in &cleared {
                            // One that can't be deleted now is left to the sweep.
                            let _ = files.remove(*id);
                        }
                        Some(cleared)
                    }
                    Err(Wrong::Here(e)) => return Err(e),
                    Err(Wrong::Astray) => None,
                })
            })
            .await;
        let asked = std::mem::take(&mut *asked.lock().unwrap_or_else(PoisonError::into_inner));
        let went = match written {
            Ok(Some(cleared)) => {
                (self.applied, self.free) = (number, None);
                self.hub.changed(&self.user);
                Ok(cleared)
            }
            Ok(None) => {
                self.astray = true;
                Err(None)
            }
            Err(e) => Err(Some(e.into())),
        };
        (asked, went)
    }

    /// Answers requests whose changes are here, as made.
    async fn answer(&self, requests: Vec<Request>) -> Result<(), Trouble> {
        self.db.call(move |c| requests.into_iter().try_for_each(|r| r.answer(c))).await?;
        Ok(())
    }

    async fn get(&self, path: String) -> Result<Option<Vec<u8>>, Trouble> {
        self.call(move |r| r.get(&path)).await
    }

    /// The drive, as this generation's files are read and written.
    fn remote(&self) -> Arc<dyn Remote> {
        self.reached.borrow().remote()
    }

    /// Makes request `f` to the drive, unless the task is to stop first.
    async fn call<T: Send + 'static>(&self, f: impl FnOnce(&dyn Remote) -> Result<T, Failed> + Send + 'static) -> Result<T, Trouble> {
        self.call_on(self.remote(), f).await
    }

    async fn call_on<T: Send + 'static>(
        &self,
        remote: Arc<dyn Remote>,
        f: impl FnOnce(&dyn Remote) -> Result<T, Failed> + Send + 'static,
    ) -> Result<T, Trouble> {
        let request = crate::spawn_blocking(move || f(remote.as_ref()));
        tokio::select! {
            done = request => {
                let done = done.expect("drive request panicked");
                // Reached another way meanwhile (docs/local/drive.md#修改账号): what the old way answered
                // may be stale, a folder no longer there say, and is asked again.
                if self.reached.has_changed().unwrap_or(false) {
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
pub(super) fn named_at(name: &str) -> Option<i64> {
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

/// Clears what generation `generation` of the drive, a snapshot kept every `every` commits, no longer needs, at `now`
/// (docs/local/drive.md#网盘里的文件).
pub(super) fn clear(r: &dyn Remote, generation: &str, now: i64, every: i64) -> Result<(), Failed> {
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
        // The commits it stands for, `every` at a time back to those cleared already. Each
        // lot's last goes last, so one there has its lot still to clear: cut short, or of a snapshot
        // that was never kept.
        let (mut last, mut there) = (number, head.is_some());
        while there {
            for n in last - every + 1..=last {
                r.delete(&commit::path(generation, n))?;
            }
            last -= every;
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
    // Only while this generation is the one: another may be newer than this device knows. Those its history was in before; and those made
    // halfway, once no device can still be at it.
    if let Some(place) = r.get(POINTER)?.and_then(|b| Place::read(&b).ok()).filter(|place| place.id == generation) {
        let abandoned = |name: &str| named_at(name).is_some_and(|at| now - at > HALFWAY_MS);
        for name in r.list("")? {
            if name != generation && (place.from.contains(&name) || abandoned(&name)) {
                r.clear(&name)?;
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

/// What goes into the next commit: the changes made here, and after them, where there is room, what `asked` do, tried out at `now`.
fn next(c: &mut Connection, asked: &[Request], files: &Files, now: i64) -> Result<Next, ApiError> {
    let items = unsent::first(c, BATCH)?;
    let room = unsent::count(c)? == items.len() && items.len() + asked.len() <= BATCH;
    let few = unsent::numbers_left(c)? < unsent::FEW_NUMBERS;
    // Rolled back: it is written here once it is in the drive.
    let mut tx = c.transaction()?;
    let tried = room.then(|| {
        // The numbers of what is in the drive first are the drive's next.
        tx.execute("DELETE FROM own_numbers", [])?;
        Ok(asked.iter().map(|r| i18n::answering_blocking(r.language, || try_out(&mut tx, r, files, now))).collect())
    });
    let tried = tried.transpose().map_err(|e: rusqlite::Error| ApiError::from(e))?;
    let numbers = if few { Some(Item::Numbers(unsent::numbers(&tx)?)) } else { None };
    Ok(Next { items, tried, numbers })
}
