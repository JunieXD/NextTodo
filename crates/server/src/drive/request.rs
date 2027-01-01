//! What is asked to be changed while the data syncs through a drive: who asks, what for, and the answer they wait for; and trying it
//! out on the data as it is, for what it does.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use nexttodo_core::board::Now;
use nexttodo_core::i18n;
use nexttodo_core::model::{FolderId, Language, MutationId, NoteText};
use nexttodo_core::ops::{Mutation, Op};
use nexttodo_core::tr;
use rusqlite::{Connection, Transaction};
use tokio::sync::oneshot;

use super::commit::{Cleared, Item, LogCleared, Made, Note};
use super::unsent::Own;
use super::{Status, replay};
use crate::auth::Auth;
use crate::error::ApiError;
use crate::files::Files;
use crate::mutate::{self, Actor, Applied, Done};
use crate::rt::Instant;
use crate::tools::write::{self, Attempt};
use crate::tools::{Output, WriteFn};
use crate::{ai, attachments, log, store};

/// What one told that their change is not made hears: why syncing is held up, if it is.
fn not_made(status: &Mutex<Status>) -> String {
    match &status.lock().unwrap_or_else(PoisonError::into_inner).problem {
        Some(problem) => tr!("{{problem}}；改动未生效", problem = problem),
        None => tr!("暂时无法连接网盘，改动未生效"),
    }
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

/// A change to be made.
pub(super) struct Request {
    pub maker: Maker,
    pub work: Work,
    pub progress: Arc<Progress>,
    /// The language of the request it came with: what it names and answers is in it, as without a drive.
    pub language: Language,
    /// Held while it is in line for the drive, where those go too that come after it and don't hold without it.
    pub in_line: Option<InLine>,
}

/// One change in line for the drive, among `0`.
pub(super) struct InLine(Arc<AtomicUsize>);

impl InLine {
    pub fn new(among: &Arc<AtomicUsize>) -> InLine {
        among.fetch_add(1, Ordering::SeqCst);
        InLine(among.clone())
    }
}

impl Drop for InLine {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

pub(super) type Answer<T> = Option<oneshot::Sender<Result<T, ApiError>>>;

/// How far a request has got, for the one waiting for it with a deadline: it is not made when they
/// give up before it is sent, and may be once it is (docs/local/drive.md#排定先后). Whichever of the two
/// comes first decides.
#[derive(Default)]
pub(super) struct Progress(Mutex<Phase>);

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
    pub fn send(&self) -> bool {
        let mut phase = self.phase();
        if *phase == Phase::GivenUp {
            return false;
        }
        *phase = Phase::Sent;
        true
    }

    /// Back in line, as its commit was not written: false when the one waiting has given up on it.
    pub fn unsend(&self) -> bool {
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

    pub fn given_up(&self) -> bool {
        *self.phase() == Phase::GivenUp
    }
}

/// A request on its way, until it is answered.
pub(super) struct Queued<T> {
    /// The change it makes, if it is one.
    pub id: Option<MutationId>,
    pub answer: oneshot::Receiver<Result<T, ApiError>>,
    pub progress: Arc<Progress>,
    pub status: Arc<Mutex<Status>>,
}

impl<T> Queued<T> {
    /// The answer, or with a `deadline`, at the latest then whether it may have been made.
    pub async fn answered(self, deadline: Option<Instant>) -> Result<T, ApiError> {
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
pub(super) enum Work {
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
    /// Answered whether it applied. No one waits for a `daily` one, as each day does by itself.
    Step {
        id: MutationId,
        make: StepFn,
        daily: bool,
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
    /// Whether no one waits for it: given up, or what each day does by itself, clearing files and updating plugins. Where the user has the
    /// device sync, that goes along when they next do (docs/local/drive.md#自动同步).
    pub fn can_wait(&self) -> bool {
        self.progress.given_up() || matches!(self.work, Work::Purge { .. } | Work::Step { daily: true, .. })
    }

    /// The change it makes, as logged; none for a note, which is not.
    pub fn id(&self) -> Option<MutationId> {
        match &self.work {
            Work::Mutation { mutation, .. } => Some(mutation.id),
            Work::Tool { id, .. } | Work::Step { id, .. } | Work::ClearLog { id, .. } => Some(*id),
            Work::Note { .. } | Work::AiSettings { .. } | Work::Purge { .. } => None,
        }
    }

    /// Whether it only holds once it is in the drive: a round of organizing, which one device is to do, and what follows in it; and
    /// clearing what other devices may have a use for again.
    pub fn drive_first(&self) -> bool {
        match self.work {
            Work::Step { .. } | Work::Purge { .. } | Work::ClearLog { .. } => true,
            Work::Mutation { .. } | Work::Tool { .. } | Work::Note { .. } | Work::AiSettings { .. } => false,
        }
    }

    /// What it has of its own, for the log here.
    pub fn own(&self) -> Own<'_> {
        let tool = match &self.work {
            Work::Tool { local, .. } => Some((local.clone(), self.language)),
            _ => None,
        };
        Own { token_id: &self.maker.token_id, tool }
    }

    pub fn fail(&mut self, e: ApiError) {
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
    pub fn show(&mut self, output: Output) {
        let Work::Tool { answer, .. } = &mut self.work else { unreachable!("only tools preview") };
        send(answer, Ok(output));
    }

    /// Answers a request that came to nothing: a step that no longer applies, a purge with nothing to
    /// clear.
    pub fn moot(&mut self) {
        match &mut self.work {
            Work::Step { answer, .. } => send(answer, Ok(false)),
            Work::Purge { answer, .. } => send(answer, Ok(())),
            Work::Mutation { .. } | Work::Tool { .. } | Work::Note { .. } | Work::AiSettings { .. } | Work::ClearLog { .. } => {
                unreachable!("they make something or fail")
            }
        }
    }

    /// Answers it as made: its change is here.
    pub fn answer(mut self, c: &Connection) -> Result<(), ApiError> {
        const HERE: &str = "a change just written is here";
        i18n::answering_blocking(self.language, || {
            let actor = self.maker.actor();
            match &mut self.work {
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
            Ok(())
        })
    }
}

fn send<T>(answer: &mut Answer<T>, result: Result<T, ApiError>) {
    if let Some(answer) = answer.take() {
        // The one waiting may be gone: a closed connection, or one who gave up.
        let _ = answer.send(result);
    }
}

/// What trying out a request came to.
pub(super) enum Tried {
    /// What it did, kept in the transaction for the next ones to see, and the day and time it was made on.
    Made(Item, Now),
    /// Its change was made before.
    Before,
    /// A tool that only shows what it would do.
    Preview(Output),
    /// A step that no longer applies.
    Moot,
}

pub(super) fn try_out(tx: &mut Transaction, r: &Request, files: &Files, now: i64) -> Result<Tried, ApiError> {
    let actor = r.maker.actor();
    let point = tx.savepoint()?;
    let id = match &r.work {
        Work::Note { folder_id, text, .. } => {
            ai::notes::set_note(&point, actor.user, *folder_id, text, now)?;
            point.commit()?;
            return Ok(Tried::Made(Item::Note(Note { folder_id: *folder_id, text: text.clone(), at: now }), Now::utc(now)));
        }
        Work::AiSettings { settings, .. } => {
            let kept = ai::settings::put_synced(&point, actor.user, settings.as_ref())?;
            point.commit()?;
            return Ok(Tried::Made(Item::AiSettings(kept), Now::utc(now)));
        }
        Work::Purge { before, .. } => {
            let cleared = purgeable(&point, *before)?;
            if cleared.is_empty() {
                return Ok(Tried::Moot);
            }
            replay::purge(&point, actor.user, &cleared)?;
            point.commit()?;
            return Ok(Tried::Made(Item::Purge(cleared), Now::utc(now)));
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
    let (ops, done, local) = match &r.work {
        Work::Mutation { mutation, .. } => {
            let local = mutate::local(mutation, now);
            (mutation.ops.clone(), mutate::run(&point, &actor, &mutation.ops, now, &local)?, local)
        }
        Work::Tool { build, local, .. } => match write::attempt(&point, &actor, files, now, local.clone(), build)? {
            Attempt::Preview(output) => return Ok(Tried::Preview(output)),
            Attempt::Made { ops, done, local } => (ops, done, local),
        },
        Work::Step { make, .. } => match make(&point, &actor, now)? {
            Some((ops, done)) => (ops, done, Now::utc(now)),
            None => return Ok(Tried::Moot),
        },
        Work::ClearLog { .. } => {
            log::clear(&point, actor.user, id, now)?;
            point.commit()?;
            return Ok(Tried::Made(Item::ClearLog(LogCleared { id, at: now }), Now::utc(now)));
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
    let made = Made {
        id,
        at: now,
        via: actor.via.map(str::to_owned),
        plugin: actor.plugin.cloned(),
        ops: done.ops(&ops),
        effects: done.effects(),
        older: Vec::new(),
    };
    Ok(Tried::Made(Item::Mutation(made), local))
}

/// The files nothing can need any more (`attachments::GONE`).
fn purgeable(c: &Connection, before: i64) -> rusqlite::Result<Vec<Cleared>> {
    c.prepare(&format!("SELECT id, type, size, created_at, unused_at FROM files WHERE {} AND NOT purged ORDER BY id", attachments::GONE))?
        .query_map([before], |r| {
            Ok(Cleared { id: r.get(0)?, media_type: r.get(1)?, size: r.get(2)?, created_at: r.get(3)?, unused_at: r.get(4)? })
        })?
        .collect()
}
