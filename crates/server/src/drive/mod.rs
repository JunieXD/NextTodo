//! Syncing devices in local mode through a cloud drive (docs/local/drive.md). The drive keeps a
//! numbered history of commits, and every device writes them into its database in that order. A change is made here first, on the data as
//! it is, and written into the drive after, as part of the next commit unless another device wrote that number first (unsent.rs); what
//! has to hold on every device before it is done, such as who organizes an AI job, is written there first, and here then.

mod commit;
pub mod dropped;
#[cfg(not(target_family = "wasm"))]
mod http;
pub(crate) mod remote;
mod replay;
mod request;
#[cfg(not(target_family = "wasm"))]
mod s3;
pub mod setup;
mod snapshot;
#[cfg(test)]
mod tests;
mod unsent;
mod uploads;
#[cfg(not(target_family = "wasm"))]
mod webdav;
mod worker;

use std::collections::VecDeque;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use crate::rt::Instant;
use nexttodo_core::board::Now;
use nexttodo_core::i18n;
use nexttodo_core::model::{FileId, FolderId, MutationId, NoteText};
use nexttodo_core::ops::Mutation;
use nexttodo_core::tr;
use rusqlite::Connection;
use tokio::sync::{Notify, mpsc, oneshot, watch};
use tokio::task::JoinSet;
use uuid::Uuid;

use crate::error::ApiError;
use crate::files::{Files, Origin};
use crate::mutate::Applied;
use crate::tools::{Output, WriteFn};
use crate::{AppState, Clock, Db, Hub, ai};
use remote::{Failed, Remote};
use request::{Answer, InLine, Progress, Queued, Request, Work};
pub(crate) use request::{Maker, StepFn};
use unsent::Here;
pub(crate) use unsent::out;
use uploads::Uploads;
use worker::Worker;

/// How long HTTP and tool requests wait for their change to go in (docs/local/drive.md#排定先后).
pub(crate) const WAIT: Duration = Duration::from_secs(15);
/// How often the drive is looked at for other devices' commits with a page in sight; sooner while the app is used
/// (`Remote::often`), and for a while after some were read in or this device's written (docs/local/drive.md#运行).
const POLL: Duration = Duration::from_secs(30);
const SOON: [Duration; 2] = [Duration::from_secs(10), Duration::from_secs(20)];
/// How often with no page in sight. What needs the latest then, a reminder about to ring or an agent reading, has it looked
/// at first; but this device may be locked or unlocked from another, which gives up after two minutes
/// (docs/design.md#远程锁定和解锁).
const UNSEEN: Duration = Duration::from_secs(60);
/// How long the app counts as used once it came to the front, or something was changed here.
const USED: Duration = Duration::from_secs(2 * 60);
/// At most this many commits are read at once, as when far behind.
const AHEAD: usize = 8;
/// How many are read at once, by how many reads in a row found all they asked for.
const READS: [usize; 5] = [1, 1, 2, 4, AHEAD];
/// How many by a device back from a while away, other devices' commits having likely piled up, or with someone waiting.
const OPENING: usize = 4;
/// Longer than this without the drive answering, over what was meant, the device was away: it slept, or had no network.
const AWAY_MS: i64 = 60 * 1000;
/// How often the snapshots are listed on the way, for a device asking for one (docs/local/drive.md#坏了的提交).
const LIST_MS: i64 = 3600 * 1000;
/// How long ago the drive may have been looked at for an agent to read what is here as it is, and how long it waits for it to be
/// looked at else.
const FRESH: Duration = POLL;
const FRESH_WAIT: Duration = Duration::from_secs(2);
/// How often a device that writes nothing finds out whether the drive still points to its generation
/// (docs/local/drive.md#运行).
const CHECK_MS: i64 = 10 * 60 * 1000;
/// At most this many items go in one commit.
const BATCH: usize = 50;
/// How long changes made here one after another wait for more to go into the drive with them, after a commit: an agent's go as they come,
/// and the drive counts requests (docs/local/drive.md#用量).
const SPACING: Duration = Duration::from_secs(3);
/// The wait after a request to the drive failed, doubling up to the longest.
const BACKOFF: Duration = Duration::from_secs(1);
const BACKOFF_MAX: Duration = Duration::from_secs(60);
/// The longest after a file or a snapshot did not go: a full drive would have it sent whole every minute.
const BIG_BACKOFF_MAX: Duration = Duration::from_secs(3600);
/// A snapshot is kept at every commit numbered a multiple of this; a device this many commits behind
/// reads the latest instead of them (docs/local/drive.md#网盘里的文件).
const SNAPSHOT_EVERY: i64 = 200;
/// How long after reading in the commit another device keeps one at it is compared with the data here, and how long it is waited for at
/// most where it isn't there by then, ever longer (docs/local/drive.md#自查).
const COMPARED_AFTER: Duration = Duration::from_secs(5 * 60);
const COMPARED_FOR: Duration = Duration::from_secs(12 * 3600);
const DAY_MS: i64 = 24 * 3600 * 1000;
/// How long the commits a snapshot stands for stay, for a device away as long to go on from where it was.
const KEPT_MS: i64 = 90 * DAY_MS;

/// Whether local mode syncs through a drive now, and through which: turned on and off while the server
/// runs. A change made directly holds `Route::Direct` as it is made, so that a drive turned on waits
/// for it, and has it in its first snapshot.
#[derive(Default)]
pub struct Syncing {
    drive: tokio::sync::RwLock<Option<Arc<Drive>>>,
    /// Why syncing stopped by itself, until it is turned on again.
    stopped: Mutex<Option<String>>,
    /// Held as it is turned on or off in the settings: one request at a time.
    setting: tokio::sync::Mutex<()>,
    /// How many times it was turned on since the server started: a round of AI organizing begun
    /// without a drive is over once it is (docs/local/drive.md#开启).
    turned_on: AtomicU64,
    /// How many of the pages connected are in sight.
    sight: watch::Sender<usize>,
}

/// How a change to the shared data is made now.
pub enum Route<'a> {
    /// Through the drive's sync task.
    Drive(Arc<Drive>),
    /// Directly, holding this meanwhile.
    Direct(tokio::sync::RwLockReadGuard<'a, Option<Arc<Drive>>>),
}

/// A page's connection, for how often the drive is looked at: in sight until it says otherwise, as one that can't say.
pub(crate) struct InSight {
    pages: watch::Sender<usize>,
    now: bool,
}

impl InSight {
    pub(crate) fn set(&mut self, now: bool) {
        if std::mem::replace(&mut self.now, now) != now {
            self.pages.send_modify(|n| if now { *n += 1 } else { *n -= 1 });
        }
    }
}

impl Drop for InSight {
    fn drop(&mut self) {
        self.set(false);
    }
}

impl Syncing {
    /// A page connected, until what it gives is dropped.
    pub(crate) fn page(&self) -> InSight {
        let mut page = InSight { pages: self.sight.clone(), now: false };
        page.set(true);
        page
    }

    /// Syncs through `drive` from now on, once the changes being made directly are in.
    async fn turn_on(&self, drive: Arc<Drive>) {
        let mut on = self.drive.write().await;
        *self.stopped.lock().unwrap_or_else(PoisonError::into_inner) = None;
        self.turned_on.fetch_add(1, Ordering::SeqCst);
        *on = Some(drive);
    }

    /// How many times it was turned on: the same as long as a `Route::Direct` is held.
    pub(crate) fn turned_on(&self) -> u64 {
        self.turned_on.load(Ordering::SeqCst)
    }

    /// No longer syncs: changes are made directly from now on. The sync task has ended by then.
    pub(crate) async fn turn_off(&self, because: Option<String>) {
        let mut on = self.drive.write().await;
        *self.stopped.lock().unwrap_or_else(PoisonError::into_inner) = because;
        *on = None;
    }

    /// The drive it syncs through now, if it does.
    pub async fn current(&self) -> Option<Arc<Drive>> {
        self.drive.read().await.clone()
    }

    /// Why syncing stopped by itself, if it did.
    pub(crate) fn stopped(&self) -> Option<String> {
        self.stopped.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    pub async fn route(&self) -> Route<'_> {
        let held = self.drive.read().await;
        match (*held).clone() {
            Some(drive) => Route::Drive(drive),
            None => Route::Direct(held),
        }
    }
}

/// How a request to sync now went (docs/local/drive.md#立即同步).
pub enum Synced {
    /// What was new in the drive is read in, and what waited here is written.
    Done,
    HeldUp(String),
    Stopped,
    /// Neither by the time given.
    Pending,
}

/// Up to which request to sync now the task has answered, and why it is held up, if it is.
type Looked = (u64, Option<String>);

/// The handle to syncing.
pub struct Drive {
    /// What is asked for, to be made here in the order it comes (`Here`).
    requests: mpsc::UnboundedSender<Request>,
    /// What is to be in the drive before it is made here.
    first: mpsc::UnboundedSender<Request>,
    look: Look,
    stop: watch::Sender<bool>,
    /// The local user.
    user: String,
    /// The drive as it is reached now: to sync through again, should stopping not go through.
    remote: watch::Sender<Arc<dyn Remote>>,
}

/// Has the sync task look at the drive now, and hears how that went.
#[derive(Clone)]
struct Look {
    wake: Arc<Notify>,
    /// How many times it was asked to sync now; the task says up to which of them it has, each time it
    /// has read in all there was and written what waited, or is held up.
    asked: Arc<AtomicU64>,
    looked: watch::Receiver<Looked>,
    status: Arc<Mutex<Status>>,
}

impl Look {
    fn status(&self) -> Status {
        self.status.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// Whether the drive was last looked at a while ago, as with no page in sight: what is here may be behind.
    fn stale(&self) -> bool {
        let status = self.status();
        !status.enabling && status.looked.is_none_or(|at| at.elapsed() >= FRESH)
    }

    /// Looks at the drive now, and waits up to `wait` until what is new there is read in and what was made
    /// here is written, or syncing is held up (docs/local/drive.md#立即同步): how far it got.
    async fn now(&self, wait: Duration) -> Synced {
        let asked = self.asked.fetch_add(1, Ordering::SeqCst) + 1;
        self.wake.notify_one();
        let mut looked = self.looked.clone();
        match crate::rt::timeout(wait, looked.wait_for(|(n, _)| *n >= asked)).await {
            Ok(Ok(looked)) => looked.1.clone().map_or(Synced::Done, Synced::HeldUp),
            // The task has ended.
            Ok(Err(_)) => Synced::Stopped,
            Err(_) => Synced::Pending,
        }
    }
}

/// Makes the changes asked for here, one after another, until the handle to syncing goes.
struct Making {
    db: Db,
    hub: Hub,
    files: Arc<Files>,
    clock: Clock,
    user: String,
    look: Look,
    first: mpsc::UnboundedSender<Request>,
    /// Told of each change made, to go into the drive.
    made: Arc<Notify>,
    /// How many changes are in line for the drive.
    in_line: Arc<AtomicUsize>,
    /// When the drive was last looked at for a change that didn't hold.
    looked: Option<Instant>,
}

impl Making {
    async fn run(mut self, mut requests: mpsc::UnboundedReceiver<Request>) {
        while let Some(r) = requests.recv().await {
            self.make(r).await;
        }
    }

    async fn make(&mut self, mut r: Request) {
        // From now on it is made, unless the one waiting gave up meanwhile.
        if !r.progress.send() {
            return;
        }
        loop {
            let (files, now) = (self.files.clone(), self.clock.now());
            // Where it fails, the error is logged as it is made, and whoever waits hears that the server failed.
            let Ok(here) = self.db.call(move |c| unsent::make(c, &files, r, now)).await else { return };
            match here {
                Here::Answered { made } => {
                    if made {
                        self.hub.changed(&self.user);
                        self.made.notify_one();
                    }
                    return;
                }
                Here::ToDrive(r) => return self.to_drive(r),
                // It may rest on one of those before it.
                Here::Failed(r, _) if self.in_line.load(Ordering::SeqCst) > 0 => return self.to_drive(r),
                // It may rest on what another device wrote and this one has not read in yet: looked for once for several in a row.
                Here::Failed(back, _) if self.looked.is_none_or(|at| at.elapsed() > FRESH_WAIT) && !self.look.status().enabling => {
                    self.look.now(FRESH_WAIT).await;
                    self.looked = Some(Instant::now());
                    r = back;
                }
                Here::Failed(mut r, e) => return r.fail(e),
            }
        }
    }

    fn to_drive(&self, mut r: Request) {
        r.progress.unsend();
        r.in_line = Some(InLine::new(&self.in_line));
        // Syncing has stopped: the page sends it again, to be made directly.
        if let Err(mpsc::error::SendError(mut r)) = self.first.send(r) {
            r.fail(ApiError::internal());
        }
    }
}

/// How syncing goes, as the settings show it.
#[derive(Clone, Default, serde::Serialize, ts_rs::TS)]
#[ts(export, rename = "DriveStatus")]
pub struct Status {
    /// The drive's first generation is still being made.
    pub enabling: bool,
    /// When it last read in all there was in the drive and wrote what waited, in milliseconds.
    pub synced_at: Option<i64>,
    /// Why syncing is held up, while it is.
    pub problem: Option<String>,
    /// When it last looked at the drive, whatever came of it.
    #[serde(skip)]
    #[ts(skip)]
    looked: Option<Instant>,
}

impl Drive {
    /// Syncs `st`'s data, whose place in the drive's history is in `sync_state`, through `remote` from
    /// now on; goes on making the first generation, should that have been cut short. `dir` is the data directory.
    pub(crate) async fn start(st: &AppState, dir: PathBuf, remote: Arc<dyn Remote>) -> anyhow::Result<()> {
        Self::resume(st, dir, remote, SNAPSHOT_EVERY).await
    }

    /// `start`, a snapshot being kept every `every` commits.
    async fn resume(st: &AppState, dir: PathBuf, remote: Arc<dyn Remote>, every: i64) -> anyhow::Result<()> {
        let now = st.clock.now();
        let (generation, applied, made): (String, i64, bool) = st
            .db
            .call(move |c| {
                // Where it fails, which is logged as it does, the app opens all the same, and is on it with each change (`unsent::make`).
                let _ = unsent::resume(c, now);
                Ok(c.query_row("SELECT generation, applied, made FROM sync_state", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?)
            })
            .await?;
        Self::spawn(st, dir, remote, generation, applied, !made, every).await
    }

    /// Makes `st`'s data the first generation in `remote`'s folder, and syncs through it then
    /// (docs/local/drive.md#开启). Should it fail, syncing stops.
    pub(crate) async fn enable(st: &AppState, dir: PathBuf, remote: Arc<dyn Remote>) -> anyhow::Result<()> {
        Self::spawn(st, dir, remote, Uuid::now_v7().to_string(), 0, true, SNAPSHOT_EVERY).await
    }

    /// Turns syncing on before the task runs: the changes being made directly are in when it begins,
    /// and it turns syncing off after, should it stop at once.
    async fn spawn(
        st: &AppState,
        dir: PathBuf,
        remote: Arc<dyn Remote>,
        generation: String,
        applied: i64,
        enabling: bool,
        every: i64,
    ) -> anyhow::Result<()> {
        // Copies of the data the app stopped in the middle of.
        if let Err(e) = std::fs::remove_dir_all(dir.join("sync"))
            && e.kind() != io::ErrorKind::NotFound
        {
            return Err(e.into());
        }
        let user: String = st.db.hold(|c| c.query_row("SELECT id FROM users", [], |r| r.get(0)))?;
        let (requests, asked_for) = mpsc::unbounded_channel();
        let (first, receiver) = mpsc::unbounded_channel();
        let (wake, made, (stop, stopping)) = (Arc::new(Notify::new()), Arc::new(Notify::new()), watch::channel(false));
        let (asked, (told, looked)) = (Arc::new(AtomicU64::new(0)), watch::channel((0, None)));
        let status = Arc::new(Mutex::new(Status { enabling, ..Status::default() }));
        let (remote, reached) = watch::channel(remote);
        st.files.set_origin(Some(Arc::new(InDrive { remote: remote.subscribe(), generation: generation.clone() })));
        let worker = Worker {
            db: st.db.clone(),
            hub: st.hub.clone(),
            clock: st.clock.clone(),
            files: st.files.clone(),
            syncing: st.drive.clone(),
            dir,
            remote: reached,
            user: user.clone(),
            uploads: Uploads::new(st.files.clone(), generation.clone()),
            generation,
            applied,
            checked: None,
            near: false,
            listed: None,
            free: None,
            contested: false,
            broken: None,
            full: 0,
            awaited: false,
            answered: None,
            rested: Duration::ZERO,
            held_up: false,
            sight: st.drive.sight.subscribe(),
            used: Instant::now(),
            status: status.clone(),
            asked: asked.clone(),
            looked: told,
            stop: stopping,
            queue: VecDeque::new(),
            unsent: 0,
            numbered: true,
            wrote: None,
            leaving: false,
            astray: false,
            sent: None,
            helping: JoinSet::new(),
            every,
            comparing: None,
        };
        let look = Look { wake: wake.clone(), asked, looked, status };
        let making = Making {
            db: st.db.clone(),
            hub: st.hub.clone(),
            files: st.files.clone(),
            clock: st.clock.clone(),
            user: user.clone(),
            look: look.clone(),
            first: first.clone(),
            made: made.clone(),
            in_line: Arc::default(),
            looked: None,
        };
        st.drive.turn_on(Arc::new(Drive { requests, first, look, stop, user, remote })).await;
        // In the process's language, as it changes, not that of the request turning it on.
        #[expect(clippy::disallowed_methods, reason = "they outlive the request turning it on")]
        {
            tokio::spawn(making.run(asked_for));
            tokio::spawn(worker.run(receiver, wake, made, enabling));
        }
        Ok(())
    }

    /// Stops the sync task, and waits for it to end: it writes nothing here after. What waits for it
    /// gets a server error: the page sends its changes again, to be made directly. Files are still
    /// fetched from the drive, until the origin is cleared.
    pub(crate) async fn stop(&self) {
        self.stop.send_replace(true);
        // Closed as the task ends.
        self.first.closed().await;
    }

    pub(crate) fn remote(&self) -> Arc<dyn Remote> {
        self.remote.borrow().clone()
    }

    /// Syncs on through `remote`, the same folder reached another way (docs/local/drive.md#修改账号).
    pub(crate) fn reach(&self, remote: Arc<dyn Remote>) {
        self.remote.send_replace(remote);
        self.look.wake.notify_one();
    }

    pub fn status(&self) -> Status {
        self.look.status()
    }

    /// Makes mutation `m`, answered once it is here, or turned down. With a `deadline`, it is given up then, should it have to go into
    /// the drive first: not made if it was not sent yet.
    pub(crate) fn mutate(
        &self,
        maker: Maker,
        mutation: Mutation,
        agent: Option<String>,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<Applied, ApiError>> + use<> {
        self.queue(maker, |answer| Work::Mutation { mutation, agent, answer }).answered(deadline)
    }

    /// Runs write tool `build` as change `id`, as `mutate` does: answered as the tool answers once its
    /// change is in, or with what it would do.
    pub(crate) fn tool(
        &self,
        maker: Maker,
        id: MutationId,
        build: WriteFn,
        local: Option<Now>,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<Output, ApiError>> + use<> {
        self.queue(maker, |answer| Work::Tool { id, build, local, answer }).answered(deadline)
    }

    /// Queues the change `make` works out, as change `id`, answered once it is in the drive and here.
    pub(crate) fn step(&self, maker: Maker, id: MutationId, make: StepFn) -> impl Future<Output = Result<bool, ApiError>> + use<> {
        self.queue(maker, |answer| Work::Step { id, make, answer }).answered(None)
    }

    /// Puts `text` in place of the note for `folder_id`, as `mutate` does.
    pub(crate) fn note(
        &self,
        maker: Maker,
        folder_id: Option<FolderId>,
        text: NoteText,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<(), ApiError>> + use<> {
        self.queue(maker, |answer| Work::Note { folder_id, text, answer }).answered(deadline)
    }

    /// Puts AI configs synced through the drive in place of `maker`'s, those without a key
    /// with the one kept for them then, or clears them with none, as `mutate` does.
    pub(crate) fn ai_settings(
        &self,
        maker: Maker,
        settings: Option<ai::settings::Synced>,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<(), ApiError>> + use<> {
        self.queue(maker, |answer| Work::AiSettings { settings, answer }).answered(deadline)
    }

    /// Queues clearing the log, on every device, answered once that is in the drive, or by `deadline`.
    pub(crate) fn clear_log(&self, maker: Maker, deadline: Option<Instant>) -> impl Future<Output = Result<(), ApiError>> + use<> {
        let id = MutationId(Uuid::now_v7());
        self.queue(maker, |answer| Work::ClearLog { id, answer }).answered(deadline)
    }

    /// Queues clearing the files nothing can need any more, those never attached unused since before `before`, on every device.
    pub(crate) fn purge(&self, before: i64) -> impl Future<Output = Result<(), ApiError>> + use<> {
        let maker = Maker { user: self.user.clone(), token_id: String::new(), via: None };
        self.queue(maker, |answer| Work::Purge { before, answer }).answered(None)
    }

    fn queue<T>(&self, maker: Maker, work: impl FnOnce(Answer<T>) -> Work) -> Queued<T> {
        let (answer, receiver) = oneshot::channel();
        let progress = Arc::new(Progress::default());
        let request = Request { maker, work: work(Some(answer)), progress: progress.clone(), language: i18n::speaking(), in_line: None };
        let id = request.id();
        let to = if request.drive_first() { &self.first } else { &self.requests };
        // Fails only once the task has stopped; the answer then says so.
        let _ = to.send(request);
        Queued { id, answer: receiver, progress, status: self.look.status.clone() }
    }

    /// Looks at the drive now, as when the app comes to the front.
    pub fn pull(&self) {
        self.look.wake.notify_one();
    }

    /// Has the drive looked at for an agent about to read or change what is here, when it was not for a while: what it names may be from
    /// another device. Not waited for long: it is what is here then.
    pub(crate) async fn fresh(&self) {
        if self.look.stale() {
            self.look.now(FRESH_WAIT).await;
        }
    }

    /// Looks at the drive now, and waits up to `wait` until what is new there is read in and what was made
    /// here is written, or syncing is held up (docs/local/drive.md#立即同步): how far it got.
    pub async fn sync(&self, wait: Duration) -> Synced {
        self.look.now(wait).await
    }
}

/// What was made here and is not in the drive yet: how many changes, and files of attachments and plugins.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Left {
    pub changes: usize,
    pub files: usize,
}

impl Left {
    pub(crate) fn load(c: &Connection) -> rusqlite::Result<Left> {
        Ok(Left { changes: unsent::count(c)?, files: uploads::left(c)?.iter().filter(|f| !f.cleared).count() })
    }

    pub(crate) fn none(self) -> bool {
        self.changes == 0 && self.files == 0
    }

    /// As said to the user, where there is some.
    pub(crate) fn said(self) -> String {
        match self {
            Left { changes, files: 0 } => tr!("{{count}} 项改动", count = changes),
            Left { changes: 0, files } => tr!("{{count}} 个附件", count = files),
            Left { changes, files } => {
                tr!("{{v1}}、{{v2}}", v1 = tr!("{{count}} 项改动", count = changes), v2 = tr!("{{count}} 个附件", count = files))
            }
        }
    }
}

/// Why the task can't go on for now.
#[derive(Debug)]
enum Trouble {
    Drive(Failed),
    Here(ApiError),
    /// Something in the drive a newer version of the app wrote: the folder, a commit or a snapshot.
    NewerVersion,
    /// Something in the drive that does not parse.
    Unreadable(String),
    /// A commit that does not: until another device puts a snapshot from after it into the drive.
    Broken,
    /// `nexttodo.json` no longer points to this generation: the folder was deleted, or made anew by
    /// another device. Syncing stops.
    Replaced,
    /// Another device made the first generation as this one did. Syncing stops.
    Taken,
    /// Syncing was stopped in the settings.
    Stopped,
}

impl Trouble {
    /// What the user is told of it.
    fn message(&self) -> String {
        match self {
            Trouble::Stopped => tr!("同步已停止"),
            Trouble::Drive(f) => f.message().to_owned(),
            Trouble::Here(e) => tr!("本机的数据出错：{{error}}", error = e),
            Trouble::NewerVersion => tr!("网盘中有更新版本的 NextTodo 写入的数据，请先更新 App"),
            Trouble::Unreadable(why) => tr!("网盘中的数据无法读取：{{why}}", why = why),
            Trouble::Broken => tr!("网盘中有一处改动损坏，请在其他设备上打开 NextTodo，由它们补上后自动恢复"),
            Trouble::Replaced => tr!("网盘中的文件夹已更换，请重新开启同步"),
            Trouble::Taken => tr!("其他设备刚刚开启了同步，请重新开启：将用网盘中的数据替换这台设备上的全部数据"),
        }
    }
}

impl From<Failed> for Trouble {
    fn from(f: Failed) -> Self {
        Trouble::Drive(f)
    }
}

impl From<ApiError> for Trouble {
    fn from(e: ApiError) -> Self {
        Trouble::Here(e)
    }
}

/// The files of attachments in the drive, for those not here yet.
struct InDrive {
    remote: watch::Receiver<Arc<dyn Remote>>,
    generation: String,
}

impl Origin for InDrive {
    fn fetch(&self, id: FileId) -> io::Result<Option<Vec<u8>>> {
        let remote = self.remote.borrow().clone();
        remote.get(&commit::file_path(&self.generation, id)).map_err(|f| io::Error::other(f.message().to_owned()))
    }
}
