//! Syncing devices in local mode through a cloud drive (docs/local/drive.md). The drive keeps a
//! numbered history of commits, and every device writes them into its database in that order. Every
//! change to the shared data goes through the one task here: it runs the change on the latest data,
//! writes what it did as the next commit unless another device wrote that number first, and only then
//! writes it here, the same way as the commits of other devices.

mod commit;
#[cfg(not(target_family = "wasm"))]
mod http;
pub(crate) mod remote;
mod replay;
#[cfg(not(target_family = "wasm"))]
mod s3;
pub mod setup;
mod snapshot;
#[cfg(test)]
mod tests;
mod uploads;
#[cfg(not(target_family = "wasm"))]
mod webdav;
mod worker;

use std::collections::VecDeque;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use crate::rt::Instant;
use nexttodo_core::board::Now;
use nexttodo_core::i18n;
use nexttodo_core::model::{FileId, FolderId, Language, MutationId, NoteText};
use nexttodo_core::ops::{Mutation, Op};
use nexttodo_core::tr;
use rusqlite::Connection;
use tokio::sync::{Notify, mpsc, oneshot, watch};
use tokio::task::JoinSet;
use uuid::Uuid;

use crate::auth::Auth;
use crate::error::ApiError;
use crate::files::Origin;
use crate::mutate::{Actor, Applied, Done};
use crate::tools::{Output, WriteFn};
use crate::{AppState, ai};
use remote::{Failed, Remote};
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
/// The wait after a request to the drive failed, doubling up to the longest.
const BACKOFF: Duration = Duration::from_secs(1);
const BACKOFF_MAX: Duration = Duration::from_secs(60);
/// The longest after a file or a snapshot did not go: a full drive would have it sent whole every minute.
const BIG_BACKOFF_MAX: Duration = Duration::from_secs(3600);
/// A snapshot is kept at every commit numbered a multiple of this; a device this many commits behind
/// reads the latest instead of them (docs/local/drive.md#网盘里的文件).
const SNAPSHOT_EVERY: i64 = 200;
const DAY_MS: i64 = 24 * 3600 * 1000;
/// How long the commits a snapshot stands for stay, for a device away as long to go on from where it was.
const KEPT_MS: i64 = 90 * DAY_MS;

/// What one told that their change is not made hears: why syncing is held up, if it is.
fn not_made(status: &Mutex<Status>) -> String {
    match &status.lock().unwrap_or_else(PoisonError::into_inner).problem {
        Some(problem) => tr!("{{problem}}；改动未生效", problem = problem),
        None => tr!("暂时无法连接网盘，改动未生效"),
    }
}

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

/// The handle to the sync task.
pub struct Drive {
    requests: mpsc::UnboundedSender<Request>,
    wake: Arc<Notify>,
    /// How many times it was asked to sync now; the task says up to which of them it has, each time it
    /// has read in all there was and written what waited, or is held up.
    asked: Arc<AtomicU64>,
    looked: watch::Receiver<Looked>,
    stop: watch::Sender<bool>,
    status: Arc<Mutex<Status>>,
    /// The local user.
    user: String,
    /// The drive as it is reached now: to sync through again, should stopping not go through.
    remote: watch::Sender<Arc<dyn Remote>>,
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

/// Who makes a change: `Actor`, owned.
#[derive(Clone)]
pub(crate) struct Maker {
    pub user: String,
    pub token_id: String,
    pub via: Option<String>,
}

impl Maker {
    pub(crate) fn actor(&self) -> Actor<'_> {
        Actor { user: &self.user, token_id: &self.token_id, via: self.via.as_deref(), plugin: None }
    }
}

impl From<Auth> for Maker {
    fn from(auth: Auth) -> Self {
        Maker { via: auth.via().map(str::to_owned), user: auth.user_id, token_id: auth.token_id }
    }
}

/// A change waiting to be made.
struct Request {
    maker: Maker,
    work: Work,
    progress: Arc<Progress>,
    /// The language of the request it came with: what it names and answers is in it, as without a drive.
    language: Language,
}

type Answer<T> = Option<oneshot::Sender<Result<T, ApiError>>>;

/// How far a request has got, for the one waiting for it with a deadline: it is not made when they
/// give up before it is sent, and may be once it is (docs/local/drive.md#排定先后). Whichever of the two
/// comes first decides.
#[derive(Default)]
struct Progress(Mutex<Phase>);

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Phase {
    #[default]
    Queued,
    Sent,
    GivenUp,
}

impl Progress {
    fn phase(&self) -> std::sync::MutexGuard<'_, Phase> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// As the commit it is in is sent: false when the one waiting has given up on it.
    fn send(&self) -> bool {
        let mut phase = self.phase();
        if *phase == Phase::GivenUp {
            return false;
        }
        *phase = Phase::Sent;
        true
    }

    /// Back in line, as its commit was not written: false when the one waiting has given up on it.
    fn unsend(&self) -> bool {
        let mut phase = self.phase();
        if *phase == Phase::GivenUp {
            return false;
        }
        *phase = Phase::Queued;
        true
    }

    /// The one waiting gives up on it: whether it was sent.
    fn give_up(&self) -> bool {
        std::mem::replace(&mut *self.phase(), Phase::GivenUp) == Phase::Sent
    }

    fn given_up(&self) -> bool {
        *self.phase() == Phase::GivenUp
    }
}

/// A request queued, until it is answered.
struct Queued<T> {
    /// The change it makes, if it is one.
    id: Option<MutationId>,
    answer: oneshot::Receiver<Result<T, ApiError>>,
    progress: Arc<Progress>,
    status: Arc<Mutex<Status>>,
}

impl<T> Queued<T> {
    /// The answer, or with a `deadline`, at the latest then whether it may have been made.
    async fn answered(self, deadline: Option<Instant>) -> Result<T, ApiError> {
        let answer = match deadline {
            None => self.answer.await,
            Some(deadline) => match crate::rt::timeout_at(deadline, self.answer).await {
                Ok(answer) => answer,
                Err(_) if self.progress.give_up() => return Err(ApiError::outcome_unknown(self.id)),
                Err(_) => return Err(ApiError::unavailable(not_made(&self.status))),
            },
        };
        // Lost only when the task failed at the database or stopped: a server error, as it would be
        // without a drive.
        answer.unwrap_or_else(|_| Err(ApiError::internal()))
    }
}

/// Works out a change from the data as it is when tried: its operations and what they did, or nothing
/// when it no longer applies. AI organizing's steps are such.
pub(crate) type StepFn = Box<dyn Fn(&Connection, &Actor, i64) -> Result<Option<(Vec<Op>, Done)>, ApiError> + Send + Sync>;

/// What a request is, with the answer it waits for: taken once answered.
enum Work {
    Mutation {
        mutation: Mutation,
        /// The agent of the run of a plugin's action it was made in, found as it came.
        agent: Option<String>,
        answer: Answer<Applied>,
    },
    /// A write tool, built anew each time it is tried: from the data as it is then.
    Tool {
        id: MutationId,
        build: WriteFn,
        local: Option<Now>,
        answer: Answer<Output>,
    },
    /// Answered whether it applied.
    Step {
        id: MutationId,
        make: StepFn,
        answer: Answer<bool>,
    },
    /// A note for AI organizing.
    Note {
        folder_id: Option<FolderId>,
        text: NoteText,
        answer: Answer<()>,
    },
    /// AI configs synced through the drive, or none to clear them; those without a key take the one
    /// kept for them as they are put in place.
    AiSettings {
        settings: Option<ai::settings::Synced>,
        answer: Answer<()>,
    },
    /// Clearing the files nothing can need any more, those never attached unused since before `before`.
    Purge {
        before: i64,
        answer: Answer<()>,
    },
    ClearLog {
        id: MutationId,
        answer: Answer<()>,
    },
}

impl Request {
    /// The change it makes, as logged; none for a note, which is not.
    fn id(&self) -> Option<MutationId> {
        match &self.work {
            Work::Mutation { mutation, .. } => Some(mutation.id),
            Work::Tool { id, .. } | Work::Step { id, .. } | Work::ClearLog { id, .. } => Some(*id),
            Work::Note { .. } | Work::AiSettings { .. } | Work::Purge { .. } => None,
        }
    }

    /// The files of what it adds, where they are known before it is tried: a tool makes them each time it is.
    fn files(&self) -> Vec<FileId> {
        let Work::Mutation { mutation, .. } = &self.work else { return Vec::new() };
        let file = |op: &Op| match op {
            Op::AttachmentAdd { id, .. } => Some(id.first_file()),
            Op::AttachmentSave { file, .. } | Op::PluginInstall { file, .. } => Some(*file),
            _ => None,
        };
        mutation.ops.iter().filter_map(file).collect()
    }

    fn fail(&mut self, e: ApiError) {
        match &mut self.work {
            Work::Mutation { answer, .. } => send(answer, Err(e)),
            Work::Tool { answer, .. } => send(answer, Err(e)),
            Work::Step { answer, .. } => send(answer, Err(e)),
            Work::Note { answer, .. } | Work::AiSettings { answer, .. } | Work::Purge { answer, .. } | Work::ClearLog { answer, .. } => {
                send(answer, Err(e))
            }
        }
    }

    /// Answers a tool that only shows what it would do.
    fn show(&mut self, output: Output) {
        let Work::Tool { answer, .. } = &mut self.work else { unreachable!("only tools preview") };
        send(answer, Ok(output));
    }

    /// Answers a request that came to nothing: a step that no longer applies, a purge with nothing to
    /// clear.
    fn moot(&mut self) {
        match &mut self.work {
            Work::Step { answer, .. } => send(answer, Ok(false)),
            Work::Purge { answer, .. } => send(answer, Ok(())),
            Work::Mutation { .. } | Work::Tool { .. } | Work::Note { .. } | Work::AiSettings { .. } | Work::ClearLog { .. } => {
                unreachable!("they make something or fail")
            }
        }
    }
}

fn send<T>(answer: &mut Answer<T>, result: Result<T, ApiError>) {
    if let Some(answer) = answer.take() {
        // The one waiting may be gone: a closed connection, or one who gave up.
        let _ = answer.send(result);
    }
}

impl Drive {
    /// Syncs `st`'s data, whose place in the drive's history is in `sync_state`, through `remote` from
    /// now on. `dir` is the data directory.
    pub(crate) async fn start(st: &AppState, dir: PathBuf, remote: Arc<dyn Remote>) -> anyhow::Result<()> {
        let (generation, applied): (String, i64) =
            st.db.hold(|c| c.query_row("SELECT generation, applied FROM sync_state", [], |r| Ok((r.get(0)?, r.get(1)?))))?;
        Self::spawn(st, dir, remote, generation, applied, false).await
    }

    /// Makes `st`'s data the first generation in `remote`'s folder, and syncs through it then
    /// (docs/local/drive.md#开启). Meanwhile changes wait; should it fail, syncing stops.
    pub(crate) async fn enable(st: &AppState, dir: PathBuf, remote: Arc<dyn Remote>) -> anyhow::Result<()> {
        Self::spawn(st, dir, remote, Uuid::now_v7().to_string(), 0, true).await
    }

    /// Turns syncing on before the task runs: the changes being made directly are in when it takes
    /// its first snapshot, and it turns syncing off after, should it stop at once.
    async fn spawn(
        st: &AppState,
        dir: PathBuf,
        remote: Arc<dyn Remote>,
        generation: String,
        applied: i64,
        enabling: bool,
    ) -> anyhow::Result<()> {
        let user: String = st.db.hold(|c| c.query_row("SELECT id FROM users", [], |r| r.get(0)))?;
        let (requests, receiver) = mpsc::unbounded_channel();
        let (wake, (stop, stopping)) = (Arc::new(Notify::new()), watch::channel(false));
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
            sent: None,
            helping: JoinSet::new(),
        };
        let woken = wake.clone();
        st.drive.turn_on(Arc::new(Drive { requests, wake, asked, looked, stop, status, user, remote })).await;
        // In the process's language, as it changes, not that of the request turning it on.
        #[expect(clippy::disallowed_methods, reason = "the worker outlives the request turning it on")]
        tokio::spawn(worker.run(receiver, woken, enabling));
        Ok(())
    }

    /// Stops the sync task, and waits for it to end: it writes nothing here after. What waits for it
    /// gets a server error: the page sends its changes again, to be made directly. Files are still
    /// fetched from the drive, until the origin is cleared.
    pub(crate) async fn stop(&self) {
        self.stop.send_replace(true);
        // Closed as the task ends.
        self.requests.closed().await;
    }

    pub(crate) fn remote(&self) -> Arc<dyn Remote> {
        self.remote.borrow().clone()
    }

    /// Syncs on through `remote`, the same folder reached another way (docs/local/drive.md#修改账号).
    pub(crate) fn reach(&self, remote: Arc<dyn Remote>) {
        self.remote.send_replace(remote);
        self.wake.notify_one();
    }

    pub fn status(&self) -> Status {
        self.status.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// Queues mutation `m`, answered once it is in the drive and here, or turned down. With a
    /// `deadline`, it is given up then: not made if it was not sent yet.
    pub(crate) fn mutate(
        &self,
        maker: Maker,
        mutation: Mutation,
        agent: Option<String>,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<Applied, ApiError>> + use<> {
        self.queue(maker, |answer| Work::Mutation { mutation, agent, answer }).answered(deadline)
    }

    /// Queues write tool `build` as change `id`, as `mutate` does: answered as the tool answers once its
    /// change is in, or at once with what it would do.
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

    /// Queues the change `make` works out, as change `id`, as `mutate` does with no deadline.
    pub(crate) fn step(&self, maker: Maker, id: MutationId, make: StepFn) -> impl Future<Output = Result<bool, ApiError>> + use<> {
        self.queue(maker, |answer| Work::Step { id, make, answer }).answered(None)
    }

    /// Queues putting `text` in place of the note for `folder_id`, as `mutate` does.
    pub(crate) fn note(
        &self,
        maker: Maker,
        folder_id: Option<FolderId>,
        text: NoteText,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<(), ApiError>> + use<> {
        self.queue(maker, |answer| Work::Note { folder_id, text, answer }).answered(deadline)
    }

    /// Queues putting AI configs synced through the drive in place of `maker`'s, those without a key
    /// with the one kept for them then, or clearing them with none, as `mutate` does.
    pub(crate) fn ai_settings(
        &self,
        maker: Maker,
        settings: Option<ai::settings::Synced>,
        deadline: Option<Instant>,
    ) -> impl Future<Output = Result<(), ApiError>> + use<> {
        self.queue(maker, |answer| Work::AiSettings { settings, answer }).answered(deadline)
    }

    /// Queues clearing the log, on every device, as `mutate` does.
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
        let request = Request { maker, work: work(Some(answer)), progress: Arc::new(Progress::default()), language: i18n::speaking() };
        let (id, progress) = (request.id(), request.progress.clone());
        // Fails only once the task has stopped; the answer then says so.
        let _ = self.requests.send(request);
        Queued { id, answer: receiver, progress, status: self.status.clone() }
    }

    /// Looks at the drive now, as when the app comes to the front.
    pub fn pull(&self) {
        self.wake.notify_one();
    }

    /// Has the drive looked at for an agent about to read, when it was not for a while, as with no page in sight. Not
    /// waited for long: what is here is read then.
    pub(crate) async fn fresh(&self) {
        let status = self.status();
        if !status.enabling && status.looked.is_none_or(|at| at.elapsed() >= FRESH) {
            self.sync(FRESH_WAIT).await;
        }
    }

    /// Looks at the drive now, and waits up to `wait` until what is new there is read in and what waits
    /// here is written, or syncing is held up (docs/local/drive.md#立即同步): how far it got.
    pub async fn sync(&self, wait: Duration) -> Synced {
        let asked = self.asked.fetch_add(1, Ordering::SeqCst) + 1;
        self.pull();
        let mut looked = self.looked.clone();
        match crate::rt::timeout(wait, looked.wait_for(|(n, _)| *n >= asked)).await {
            Ok(Ok(looked)) => looked.1.clone().map_or(Synced::Done, Synced::HeldUp),
            // The task has ended.
            Ok(Err(_)) => Synced::Stopped,
            Err(_) => Synced::Pending,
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
