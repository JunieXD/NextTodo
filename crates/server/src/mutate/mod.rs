//! The mutation pipeline: validate and apply operations in one transaction, record the resulting
//! entity changes in the mutation log. Resubmitting a mutation id returns the first result.
//!
//! What a user can see and change is their own and what is in the folders shared with them
//! (docs/design/sharing.md). Everything in a shared folder is its owner's, so the owner of what is made
//! somewhere is the owner of where it is: the folder's, or at the root the user's. Each part of a
//! change goes to whoever sees it, before or after; someone who sees only one side of it sees
//! something made or deleted.

mod attachments;
mod check;
mod completions;
mod dependencies;
mod devices;
mod done;
mod folders;
mod import;
mod jobs;
mod own;
mod places;
mod plugins;
mod prefs;
mod records;
mod shares;
mod tags;
mod tasks;
mod undo;

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use nexttodo_core::board::{Now, comes_round, holds_up};
use nexttodo_core::model::{
    Access, AiJob, AiJobId, Change, Dependency, Effect, Folder, FolderId, Holder, Link, MutationId, Person, Plugin, PluginFolder, PluginId,
    SortKey, Task, TaskId,
};
use nexttodo_core::ops::{MAX_OPS, Mutation, Op, TaskCreate, TaskUpdate};
use nexttodo_core::tr;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::error::ApiError;
use crate::reminders::now_in;
use crate::{log, store};

use done::{Seen, Side};

pub(crate) use check::{at_times, both_due, check_completion_date};
pub use done::Done;
pub use import::{Import, import, with_ids};
pub use jobs::{asked, calls_ended, failed, job_change, report_written, started, step};
pub(crate) use undo::puts_back_kept;

/// Who is making the change.
pub struct Actor<'a> {
    pub user: &'a str,
    pub token_id: &'a str,
    /// API token name, recorded as the source; `None` for the user's own devices.
    pub via: Option<&'a str>,
    /// The plugin making it on the user's device, which may change its own folders
    /// (docs/design/plugins/folders.md).
    pub plugin: Option<&'a PluginId>,
}

/// A change as its maker sees it.
#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct Applied {
    pub seq: i64,
    pub effects: Vec<Effect>,
}

/// A change in the log, and the users it went to, to be told of it once it is committed.
pub struct Recorded {
    pub seq: i64,
    pub to: Vec<String>,
}

/// The agent, if any, whose run of an action of the plugin's mutation `m` was made in: a run not over yet
/// (docs/design/plugins/agent.md).
pub(crate) fn run_agent(c: &Connection, user: &str, m: &Mutation) -> Result<Option<String>, ApiError> {
    match (&m.plugin, m.run) {
        (Some(plugin), Some(run)) => crate::runs::agent_of(c, user, plugin, run),
        _ => Ok(None),
    }
}

/// Who makes mutation `m`: `actor`, for the plugin that says it made it, which only the app runs and only
/// once installed; via `agent`, the run's, made in one.
pub(crate) fn maker<'a>(c: &Connection, actor: &Actor<'a>, m: &'a Mutation, agent: Option<&'a str>) -> Result<Actor<'a>, ApiError> {
    if let Some(p) = &m.plugin {
        if actor.via.is_some() {
            return Err(ApiError::forbidden(tr!("API 令牌不能代插件改动")));
        }
        installed(c, actor.user, p)?;
    }
    Ok(Actor { plugin: m.plugin.as_ref(), via: agent.or(actor.via), ..*actor })
}

/// Plugin `p` may change `user`'s data: it is installed.
pub(crate) fn installed(c: &Connection, user: &str, p: &PluginId) -> Result<(), ApiError> {
    if store::load_plugin(c, user, p)?.is_none_or(|p| p.package.is_none()) {
        return Err(ApiError::forbidden(tr!("插件“{{plugin}}”没有安装", plugin = p.as_str())));
    }
    Ok(())
}

pub fn apply(conn: &mut Connection, actor: &Actor, m: &Mutation, now: i64) -> Result<(Applied, Vec<String>), ApiError> {
    let tx = conn.transaction()?;
    if let Some(applied) = earlier(&tx, actor, m.id)? {
        return Ok((applied, Vec::new()));
    }
    let agent = run_agent(&tx, actor.user, m)?;
    let actor = &maker(&tx, actor, m, agent.as_deref())?;
    let done = run(&tx, actor, &m.ops, now, &local(m, now))?;
    let recorded = record(&tx, actor, m.id, &m.ops, &done, now)?;
    if let Some(run) = m.run {
        store::call_made(&tx, run, m.id)?;
    }
    tx.commit()?;
    Ok((Applied { seq: recorded.seq, effects: done.view(actor.user) }, recorded.to))
}

/// The result of a mutation that was already applied.
pub fn earlier(c: &Connection, actor: &Actor, id: MutationId) -> Result<Option<Applied>, ApiError> {
    let row: Option<(String, i64, Option<String>)> = c
        .query_row(
            "SELECT m.owner_id, m.seq, iif(d.seq IS NULL, NULL, coalesce(d.effects, m.effects)) FROM log m
             LEFT JOIN deliveries d ON d.seq = m.seq AND d.user_id = m.owner_id WHERE m.id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((user, seq, effects)) = row else { return Ok(None) };
    if user != actor.user {
        return Err(ApiError::conflict(tr!("改动 ID 重复")));
    }
    // Once it is kept no longer only the receipt is left, though others it was shared with may still have it.
    let mut effects: Vec<Effect> = effects.map(|e| serde_json::from_str(&e)).transpose()?.unwrap_or_default();
    log::told(c, actor.user, effects.iter_mut(), false)?;
    Ok(Some(Applied { seq, effects }))
}

/// What `user` was given of what mutation `id` did, while it is kept.
pub(crate) fn delivered(c: &Connection, user: &str, id: MutationId) -> Result<Vec<Effect>, ApiError> {
    let effects: Option<String> = c.query_row(
        "SELECT coalesce(d.effects, m.effects) FROM log m JOIN deliveries d ON d.seq = m.seq AND d.user_id = ?2 WHERE m.id = ?1",
        params![id, user],
        |r| r.get(0),
    )?;
    let mut effects: Vec<Effect> = effects.map(|e| serde_json::from_str(&e)).transpose()?.unwrap_or_default();
    log::told(c, user, effects.iter_mut(), false)?;
    Ok(effects)
}

/// The day and time on the device that made `m` (docs/api.md#改动): as given with it, or with a task
/// done in it, or else UTC's.
pub fn local(m: &Mutation, now: i64) -> Now {
    let done_on = m.ops.iter().find_map(|op| match op {
        Op::TaskUpdate(TaskUpdate { today: Some(today), .. }) => Some(today),
        _ => None,
    });
    match (&m.today, done_on) {
        (Some(today), _) => Now { today: today.clone(), time: m.time.clone() },
        (None, Some(today)) => Now { today: today.clone(), time: None },
        (None, None) => Now::utc(now),
    }
}

/// Applies the operations inside the caller's transaction, made on a device at `local`, and returns
/// what changed. At most `MAX_OPS` at once, however they were made: one change is one transaction on
/// the one connection.
pub fn run(c: &Connection, actor: &Actor, ops: &[Op], now: i64, local: &Now) -> Result<Done, ApiError> {
    run_with(c, actor, Vec::new(), ops, Vec::new(), now, local)
}

/// What becomes of an AI job along with other changes.
pub enum JobStep {
    Changed { before: Box<AiJob>, after: Box<AiJob> },
    Deleted(AiJobId),
}

/// Runs `ops`, then takes `jobs`, in one change: the tasks organizing made, and what is left of the job.
pub fn run_then(c: &Connection, actor: &Actor, ops: &[Op], jobs: Vec<JobStep>, now: i64, local: &Now) -> Result<Done, ApiError> {
    run_with(c, actor, Vec::new(), ops, jobs, now, local)
}

/// `local` with its time of day: an app of before 1.11 doesn't say it on its widgets and notifications, and it is taken as it is in `user`'s
/// zone, should it be that day there (docs/design/repeat.md#重复).
fn timed(c: &Connection, user: &str, now: i64, local: &Now) -> Result<Now, ApiError> {
    if local.time.is_some() {
        return Ok(local.clone());
    }
    let here = now_in(store::prefs(c, user)?.zone(), now).filter(|here| here.today == local.today);
    Ok(here.unwrap_or_else(|| local.clone()))
}

/// Takes `first`, runs `ops`, then takes `jobs`, in one change.
fn run_with(
    c: &Connection,
    actor: &Actor,
    first: Vec<JobStep>,
    ops: &[Op],
    jobs: Vec<JobStep>,
    now: i64,
    local: &Now,
) -> Result<Done, ApiError> {
    if ops.len() > MAX_OPS {
        return Err(ApiError::invalid(tr!("每次最多 {{max}} 个操作，本次有 {{count}} 个", count = ops.len(), max = MAX_OPS), None));
    }
    let local = &timed(c, actor.user, now, local)?;
    let mut cx = Cx::new(c, actor, now);
    for op in ops {
        // Moved ones too, whether or not they move: those that don't leave a key unused.
        if let Op::TaskCreate(TaskCreate { folder_id, sort_key: None, .. })
        | Op::TaskUpdate(TaskUpdate { folder_id: Some(folder_id), sort_key: None, .. }) = op
        {
            *cx.unplaced.entry(*folder_id).or_default() += 1;
        }
    }
    for step in first {
        cx.job_step(step)?;
    }
    for op in ops {
        cx.op(op, local)?;
    }
    for step in jobs {
        cx.job_step(step)?;
    }
    cx.relink()?;
    cx.settle(local)?;
    cx.introduce()?;
    Ok(cx.done)
}

/// Where in `seen`, what a user was given of a change, what went on in plugins' hidden folders is: the places
/// `hidden` gives, as `record` wrote them; given only some of it, what is as `all`, all the change did, has
/// there.
pub(crate) fn hidden_seen(seen: &[Effect], all: Option<String>, hidden: Option<String>) -> Result<Vec<usize>, ApiError> {
    let Some(hidden) = hidden else { return Ok(Vec::new()) };
    let hidden: Vec<usize> = serde_json::from_str(&hidden)?;
    let Some(all) = all else { return Ok(hidden) };
    let all: Vec<Effect> = serde_json::from_str(&all)?;
    Ok((0..seen.len()).filter(|&i| hidden.iter().any(|&h| all[h] == seen[i])).collect())
}

/// Where in `effects`, made in `user`'s data, what went on in plugins' hidden folders is, which the history
/// leaves out (docs/design/plugins/folders.md): before and after, in one. What was deleted is known by
/// what the effects say of it, the rest as it is now.
pub(crate) fn hidden(c: &Connection, user: &str, effects: &[Effect]) -> Result<Vec<usize>, ApiError> {
    let gone: HashMap<FolderId, &Folder> = effects
        .iter()
        .filter_map(|e| match e {
            Effect::Folder(Change::Deleted(f)) => Some((f.id, f)),
            _ => None,
        })
        .collect();
    if !gone.values().any(|f| f.plugin.as_ref().is_some_and(|p| p.access == Access::Hidden)) && !store::has_hidden_folders(c, user)? {
        return Ok(Vec::new());
    }
    let tasks: HashMap<TaskId, &Task> = effects
        .iter()
        .filter_map(|e| match e {
            Effect::Task(Change::Created(t) | Change::Deleted(t) | Change::Updated { after: t, .. }) => Some((t.id, &**t)),
            _ => None,
        })
        .collect();
    let folder = |f: Option<FolderId>| -> Result<bool, ApiError> {
        let mut at = f;
        while let Some(id) = at {
            let Some(f) = gone.get(&id) else { return Ok(store::plugin_area(c, id)?.is_some_and(|a| a.access == Access::Hidden)) };
            if f.plugin.as_ref().is_some_and(|p| p.access == Access::Hidden) {
                return Ok(true);
            }
            at = f.parent_id;
        }
        Ok(false)
    };
    let placed = |f: &Folder| -> Result<bool, ApiError> {
        Ok(f.plugin.as_ref().is_some_and(|p| p.access == Access::Hidden) || folder(f.parent_id)?)
    };
    let task = |id: TaskId| -> Result<bool, ApiError> {
        match tasks.get(&id) {
            Some(t) => folder(t.folder_id),
            None => match store::load_task(c, id)? {
                Some((t, _)) => folder(t.folder_id),
                None => Ok(false),
            },
        }
    };
    let mut found = Vec::new();
    for (i, e) in effects.iter().enumerate() {
        let hidden = match e {
            Effect::Folder(Change::Created(f) | Change::Deleted(f)) => placed(f)?,
            Effect::Folder(Change::Updated { before, after }) => placed(before)? && placed(after)?,
            Effect::Task(Change::Created(t) | Change::Deleted(t)) => folder(t.folder_id)?,
            Effect::Task(Change::Updated { before, after }) => folder(before.folder_id)? && folder(after.folder_id)?,
            Effect::Dependency(Link::Added(d) | Link::Removed(d)) => task(d.before)? && task(d.after)?,
            Effect::Completion(Link::Added(r) | Link::Removed(r)) => task(r.task_id)?,
            Effect::Attachment(Change::Created(a) | Change::Deleted(a) | Change::Updated { after: a, .. }) => match a.holder {
                Holder::Task(t) => task(t)?,
                Holder::Job(_) => false,
            },
            Effect::PluginBadge(Change::Created(b) | Change::Deleted(b) | Change::Updated { after: b, .. }) => task(b.task)?,
            Effect::ReminderHandle(Change::Created(h) | Change::Deleted(h) | Change::Updated { after: h, .. }) => task(h.task)?,
            Effect::NextOrder(Change::Created(p) | Change::Deleted(p) | Change::Updated { after: p, .. }) => task(p.task)?,
            _ => false,
        };
        if hidden {
            found.push(i);
        }
    }
    Ok(found)
}

/// Adds the mutation to the log, made by the actor's plugin if one made it, with what each user it concerns sees of
/// it, and returns its sequence number. Those who joined or left a shared folder download everything again
/// from it on. Its ops go in as they went (`Done::ops`).
pub fn record(c: &Connection, actor: &Actor, id: MutationId, ops: &[Op], done: &Done, now: i64) -> Result<Recorded, ApiError> {
    record_as(c, actor, id, ops, done, now, Logged::Made)
}

/// How a change goes into the log.
pub(crate) enum Logged {
    /// As it is made on the data here, which the changes stay on in the order they are logged.
    Made,
    /// As the drive has it, the same on every device: with sequence number `seq`, the one it had where it is made again as it was
    /// (drive/unsent.rs), or the next.
    Replayed { seq: Option<i64> },
}

/// `record`, as `how` says.
pub(crate) fn record_as(
    c: &Connection,
    actor: &Actor,
    id: MutationId,
    ops: &[Op],
    done: &Done,
    now: i64,
    how: Logged,
) -> Result<Recorded, ApiError> {
    let mut ops = done.ops(ops);
    let effects = done.effects();
    for effect in &effects {
        if let Effect::AiJob(Change::Updated { before, after }) = effect {
            store::set_round(c, id, before, after)?;
        }
    }
    let hidden = hidden(c, actor.user, &effects)?;
    let hidden = (!hidden.is_empty()).then(|| serde_json::to_string(&hidden)).transpose()?;
    let mut logged = effects.clone();
    for effect in &mut logged {
        if let Effect::PluginData(Change::Created(d) | Change::Updated { after: d, .. }) = effect
            && ops.iter().any(|op| matches!(op, Op::PluginSet { plugin, key, .. } if *plugin == d.plugin && *key == d.key))
        {
            d.rev = Some(id);
            store::set_rev(c, actor.user, d, id)?;
        }
    }
    if !puts_back_kept(actor.plugin.is_some() && actor.via.is_some(), &effects) {
        log::keys_alone(&mut ops, &mut logged, matches!(how, Logged::Made));
    }
    let seq = if let Logged::Replayed { seq } = how { seq } else { None };
    c.execute(
        "INSERT INTO mutations (seq, id, owner_id, token_id, actor, plugin, created_at, hidden, packed)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            seq,
            id,
            actor.user,
            actor.token_id,
            actor.via,
            actor.plugin,
            now,
            hidden,
            log::pack(&serde_json::to_string(&ops)?, &serde_json::to_string(&logged)?)
        ],
    )?;
    let seq = c.last_insert_rowid();
    let mut to = Vec::new();
    for user in done.users(actor.user) {
        let view = done.view(user);
        if view.is_empty() && user != actor.user {
            continue;
        }
        let own = (view != effects).then(|| serde_json::to_string(&view)).transpose()?;
        c.execute("INSERT INTO deliveries (user_id, seq, effects) VALUES (?1, ?2, ?3)", params![user, seq, own])?;
        to.push(user.to_owned());
    }
    for user in &done.resync {
        c.execute("UPDATE users SET pruned_seq = max(pruned_seq, ?2) WHERE id = ?1", params![user, seq])?;
        // Told at once, though they may be given nothing of it.
        if !to.contains(user) {
            to.push(user.to_owned());
        }
    }
    Ok(Recorded { seq, to })
}

/// Puts the user's plugin `after` in place of `before`, then runs `ops` on it, in the caller's transaction, as
/// the daily check of plugins' updates does: what that did, in one change.
pub fn plugin_checked(c: &Connection, actor: &Actor, before: Plugin, after: Plugin, ops: &[Op], now: i64) -> Result<Done, ApiError> {
    let mut cx = Cx::new(c, actor, now);
    cx.put_plugin(Some(before), after)?;
    for op in ops {
        cx.op(op, &Now::utc(now))?;
    }
    Ok(cx.done)
}

/// Tells everyone who knows a user that the user's name changed, as a change of its own.
pub fn renamed(c: &Connection, actor: &Actor, before: Person, after: Person, now: i64) -> Result<Recorded, ApiError> {
    let mut users = store::known_by(c, actor.user)?;
    users.push(actor.user.to_owned());
    let mut done = Done::default();
    let side = Side { users, root_of: None };
    done.seen.push(Seen { effect: Effect::Person(Change::Updated { before, after }), before: side.clone(), after: side, kept: false });
    record(c, actor, MutationId(Uuid::now_v7()), &[], &done, now)
}

struct Cx<'a> {
    c: &'a Connection,
    user: &'a str,
    /// The token the change came with.
    token: &'a str,
    via: Option<String>,
    now: i64,
    done: Done,
    /// The plugin making the change, which may change its own folders.
    plugin: Option<PluginId>,
    /// Writing what the rules give, or what an import brings back, which plugins' folders bar to no one
    /// (docs/design/plugins/folders.md).
    unbarred: bool,
    /// The shared folder each folder looked at is in, known so far in this change.
    roots: RefCell<HashMap<FolderId, Option<FolderId>>>,
    /// The plugin's folder each folder looked at is in, known so far in this change: a hidden one
    /// around it, else the closest.
    areas: RefCell<HashMap<FolderId, Option<PluginFolder>>>,
    /// While undoing a change, the numbers its tasks had before it: those carried back along with a
    /// folder to someone else's get theirs again, when still free there.
    numbers: HashMap<TaskId, i64>,
    /// While undoing a plugin's action, what it keeps is undone too, which stays otherwise (docs/design/history.md).
    kept_too: bool,
    /// How many tasks this change makes in each folder with no place given.
    unplaced: HashMap<Option<FolderId>, usize>,
    /// Where those go before the others, the keys left for them once the first is made, the next one
    /// last.
    tops: HashMap<Option<FolderId>, Vec<SortKey>>,
    /// The dependencies cut as one of their tasks moved to another place, each with where in `done` that is.
    cut: Vec<(usize, Dependency)>,
}

impl<'a> Cx<'a> {
    fn new(c: &'a Connection, actor: &Actor<'a>, now: i64) -> Self {
        Cx {
            c,
            user: actor.user,
            token: actor.token_id,
            via: actor.via.map(str::to_owned),
            plugin: actor.plugin.cloned(),
            unbarred: false,
            now,
            done: Done::default(),
            roots: RefCell::default(),
            areas: RefCell::default(),
            numbers: HashMap::new(),
            kept_too: false,
            unplaced: HashMap::new(),
            tops: HashMap::new(),
            cut: Vec::new(),
        }
    }

    fn op(&mut self, op: &Op, local: &Now) -> Result<(), ApiError> {
        match op {
            Op::FolderCreate(op) => self.folder_create(op),
            Op::FolderUpdate(op) => self.folder_update(op),
            Op::FolderDelete { id } => self.folder_delete(*id),
            Op::TaskCreate(op) => self.task_create(op),
            Op::TaskUpdate(op) => self.task_update(op, local),
            Op::TaskDrop { id } => self.task_drop(*id),
            Op::TaskDelete { id } => self.task_delete(*id),
            Op::CompletionUpdate { task_id, due, again, done } => self.completion_update(*task_id, due, *again, done, local),
            Op::CompletionDelete { task_id, due, again } => self.set_deleted(*task_id, due, *again, true),
            Op::CompletionRestore { task_id, due, again } => self.set_deleted(*task_id, due, *again, false),
            Op::CompletionUndo { task_id } => self.completion_undo(*task_id),
            Op::DepAdd { before, after } => self.dep_add(*before, *after),
            Op::DepRemove { before, after } => self.dep_remove(*before, *after),
            Op::AttachmentAdd { id, name, media_type, size, task_id, job_id } => {
                self.attachment_add(*id, name, media_type, *size, *task_id, *job_id)
            }
            Op::AttachmentUpdate { id, name, task_id, job_id } => self.attachment_update(*id, name.as_ref(), *task_id, *job_id),
            Op::AttachmentSave { file, was, media_type, size, task_id, name } => {
                self.attachment_save(*file, *was, media_type, *size, *task_id, name)
            }
            Op::AttachmentDelete { id } => self.attachment_delete(*id),
            Op::AiJobCreate(op) => self.ai_job_create(op),
            Op::AiJobRetry { id, text, folder_id, reminders } => self.ai_job_retry(*id, text.as_ref(), *folder_id, reminders.as_ref()),
            Op::AiJobDelete { id, if_updated_at } => self.ai_job_delete(*id, *if_updated_at),
            Op::ShareAdd { folder_id, username, role } => self.share_add(*folder_id, username, *role),
            Op::ShareRemove { folder_id, user_id } => self.share_remove(*folder_id, user_id),
            Op::ShareRole { folder_id, user_id, role } => self.share_role(*folder_id, user_id, *role),
            Op::TagRename { from, to } => self.retag_all(from, Some(to)),
            Op::TagDelete { name } => self.retag_all(name, None),
            Op::PrefsSet(op) => self.prefs_set(op),
            Op::DeviceSet(op) => self.device_set(op),
            Op::DeviceAlias { id, alias } => self.device_alias(*id, alias.as_ref()),
            Op::DeviceNote { id, note } => self.device_note(*id, note.as_ref()),
            Op::DeviceRequest { id, lock, by, at } => self.device_request(*id, *lock, by, *at),
            Op::DeviceRemove { id } => self.device_remove(*id),
            Op::PluginEnable { plugin, on } => self.plugin_enable(plugin, on),
            Op::PluginScope { plugin, folders } => self.plugin_scope(plugin, folders.as_ref()),
            Op::PluginAutoUpdate { plugin, on } => self.plugin_auto_update(plugin, *on),
            Op::PluginAi { plugin, ai } => self.plugin_ai(plugin, *ai),
            Op::PluginInstall { plugin, manifest, file, size, on } => self.plugin_install(plugin, manifest, *file, *size, on.as_ref()),
            Op::PluginRollback { plugin, generation } => self.plugin_rollback(plugin, *generation),
            Op::PluginRemove { plugin, keep_data } => self.plugin_remove(plugin, *keep_data),
            Op::PluginSet { plugin, generation, key, value } => self.plugin_set(plugin, *generation, key, value),
            Op::PluginPatch { plugin, generation, key, rev, patch } => self.plugin_patch(plugin, *generation, key, *rev, patch),
            Op::PluginBadge { plugin, generation, task, badge } => self.plugin_badge(plugin, *generation, *task, badge.as_ref()),
            Op::PluginMark { plugin, generation, day, mark } => self.plugin_mark(plugin, *generation, day, mark.as_ref()),
            Op::PluginCard { plugin, generation, name, card } => self.plugin_card(plugin, *generation, name, card.as_ref()),
            Op::ReminderHandle { task, at, until, asked } => self.reminder_handle(*task, *at, *until, *asked),
            Op::NextOrder { task, sort_key } => self.next_order(*task, sort_key),
            Op::Undo { mutation } => self.undo(*mutation),
        }
    }

    fn push(&mut self, effect: Effect, before: Side, after: Side, kept: bool) {
        self.done.seen.push(Seen { effect, before, after, kept });
    }

    /// As `Board::holds_up`, `t` in its folder as that is now, archived or not.
    fn holds_up(&self, t: &Task, local: &Now) -> Result<bool, ApiError> {
        let aside = match t.folder_id {
            Some(f) if t.repeats() && !t.paused => store::archived(self.c, f)?,
            _ => t.paused,
        };
        Ok(holds_up(t, aside, local))
    }

    /// Of the tasks due some days after their prerequisites are done that this change concerns, gives
    /// those with all of them done the day it was made, `local`'s, and takes that back from those a
    /// prerequisite came to hold up in it (docs/design/dates.md#前置完成后的截止). Only on such changes, not as the task
    /// itself is edited, maybe on a day before the last one, and not for a repeating prerequisite done before: its time come round again, by the clock or by an
    /// undo, it leaves its tasks be.
    fn settle(&mut self, local: &Now) -> Result<(), ApiError> {
        let mut concerned = BTreeSet::new();
        // A prerequisite that came to hold up a task, and the task.
        let mut held = HashSet::new();
        // Tasks that came to hold up those after them, or stopped.
        let mut turned = Vec::new();
        // Not what only came into or out of someone's view with a folder moved.
        for s in self.done.seen.iter().filter(|s| !s.kept) {
            match &s.effect {
                Effect::Task(Change::Created(t)) if t.due_after.is_some() => _ = concerned.insert(t.id),
                Effect::Task(Change::Updated { before, after }) => {
                    if before.due_after != after.due_after {
                        concerned.insert(after.id);
                    }
                    let holds = self.holds_up(after, local)?;
                    // Moved, by what it was in then, which the change may have restored or deleted since.
                    if before.folder_id != after.folder_id || holds != self.holds_up(before, local)? {
                        turned.push((after.id, holds));
                    }
                }
                // Archived or taken back out, itself or with where it is: the repeating tasks in it hold up nothing
                // meanwhile (docs/design.md#归档).
                Effect::Folder(Change::Updated { before, after })
                    if before.archived_at.is_some() != after.archived_at.is_some() || before.parent_id != after.parent_id =>
                {
                    for t in store::subtree_tasks(self.c, after.id)?.into_iter().filter(Task::repeats) {
                        turned.push((t.id, self.holds_up(&t, local)?));
                    }
                }
                Effect::Dependency(Link::Added(d)) => {
                    concerned.insert(d.after);
                    held.insert((d.before, d.after));
                }
                Effect::Dependency(Link::Removed(d)) => _ = concerned.insert(d.after),
                _ => {}
            }
        }
        for (id, holds) in turned {
            for d in store::task_dependencies(self.c, id)?.into_iter().filter(|d| d.before == id) {
                concerned.insert(d.after);
                if holds {
                    held.insert((d.before, d.after));
                }
            }
        }
        for id in concerned {
            let Some((t, owner)) = store::load_task(self.c, id)?.filter(|(t, _)| t.due_after.is_some()) else { continue };
            let mut holding = Vec::new();
            for d in store::task_dependencies(self.c, id)?.into_iter().filter(|d| d.after == id) {
                let (p, _) = store::load_task(self.c, d.before)?.expect("a dependency's tasks are there");
                if self.holds_up(&p, local)? {
                    holding.push(p);
                }
            }
            let unlocked_on = match &t.unlocked_on {
                None if holding.is_empty() => Some(local.today.clone()),
                Some(_) if holding.iter().any(|p| held.contains(&(p.id, id)) && !comes_round(p)) => None,
                _ => continue,
            };
            // As the rules have it, in a plugin's view-only folder too.
            let unbarred = std::mem::replace(&mut self.unbarred, true);
            self.update_task(t.clone(), &owner, Task { unlocked_on, ..t }, None)?;
            self.unbarred = unbarred;
        }
        Ok(())
    }

    /// Those a task comes into view for meet who made it and who changed it last, when those are not
    /// among the people who see it: someone who has left, or who shares another folder it came
    /// from. Everyone who sees a task otherwise knows the others (docs/api.md#共享).
    fn introduce(&mut self) -> Result<(), ApiError> {
        let mut met: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for s in &self.done.seen {
            let Effect::Task(Change::Created(t) | Change::Updated { after: t, .. }) = &s.effect else { continue };
            let new = s.after.users.iter().filter(|u| !s.before.has(u));
            for author in [&t.created_by, &t.updated_by].into_iter().filter(|a| !s.after.has(a)) {
                met.entry(author.clone()).or_default().extend(new.clone().cloned());
            }
        }
        for (id, users) in met.into_iter().filter(|(_, users)| !users.is_empty()) {
            // Deleted since, they are no one to meet (docs/design.md#账号).
            let Some(person) = store::person(self.c, &id).optional()? else { continue };
            self.push(Effect::Person(Change::Created(person)), Side::default(), Side::of(users.into_iter().collect()), false);
        }
        Ok(())
    }
}
