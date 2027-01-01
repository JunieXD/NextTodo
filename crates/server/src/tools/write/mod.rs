//! Tools that change data. Each one builds its operations from the data inside the transaction that
//! applies them, so paths and numbers resolve against exactly what the change applies to.

mod account;
mod attachments;
mod copy;
mod edit;
mod folders;
mod plan;
mod plugins;
mod report;
mod tasks;

pub use account::{device, lock, set_prefs, tag};
pub use attachments::{attach, detach};
pub use copy::copy;
pub(crate) use copy::copy_name;
#[cfg(not(target_family = "wasm"))]
pub(crate) use copy::{Copies, Kept, attachment_copy, folder_copies, gathered_copies};
pub use edit::edit;
pub(crate) use edit::{Edit, edit_fields};
pub use folders::{describe, mkdir, rename, share, sort, style, unshare};
pub(crate) use plan::{PlannedTask, plan_into};
pub use plan::{add, apply};
pub(crate) use plugins::plugin_named;
pub use plugins::{auto_update, enable, install, plugin_ai, rollback, scope, uninstall};
pub use tasks::{delete, dep_add, dep_remove, done, drop_tasks, move_to, pause, reopen, reschedule, resume, skip, snooze, undo};

use nexttodo_core::board::{Board, Now};
use nexttodo_core::model::{Date, Effect, FolderId, MutationId, Updated};
use nexttodo_core::ops::Op;
use nexttodo_core::tr;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::json;

use super::log::{self, Names};
use super::{Output, WriteFn, find_folder, local, person};
use crate::auth::Auth;
use crate::error::ApiError;
use crate::files::Files;
use crate::mutate::{self, Actor};
use crate::store;
use report::{before, report};

/// What write tools build from.
pub struct WriteCx<'a> {
    pub c: &'a Connection,
    pub user: &'a str,
    /// The API token's name, none for the user's own devices.
    pub via: Option<&'a str>,
    pub board: &'a Board<'a>,
    /// As far as it is known: a repeating task done needs it.
    pub today: Option<Date>,
    pub now: i64,
    pub files: &'a Files,
}

/// The operations a write tool wants applied.
pub struct Write {
    pub ops: Vec<Op>,
    /// Show what would change without saving it.
    pub preview: bool,
}

impl From<Vec<Op>> for Write {
    fn from(ops: Vec<Op>) -> Self {
        Write { ops, preview: false }
    }
}

/// Runs a write tool: its output, and the users its change went to.
pub fn run(
    c: &mut Connection,
    auth: &Auth,
    files: &Files,
    id: MutationId,
    now: i64,
    given: Option<Now>,
    build: &WriteFn,
) -> Result<(Output, Vec<String>), ApiError> {
    let actor = Actor { user: &auth.user_id, token_id: &auth.token_id, via: auth.via(), plugin: None };
    let tx = c.transaction()?;
    if let Some(output) = earlier(&tx, &actor, id)? {
        return Ok((output, Vec::new()));
    }
    let (ops, done) = match attempt(&tx, &actor, files, now, given.clone(), build)? {
        Attempt::Preview(output) => return Ok((output, Vec::new())),
        Attempt::Made { ops, done, .. } => (ops, done),
    };
    let recorded = mutate::record(&tx, &actor, id, &ops, &done, now)?;
    let output = reported(&tx, &auth.user_id, now, given, recorded.seq, &ops, &done.view(&auth.user_id))?;
    tx.commit()?;
    Ok((output, recorded.to))
}

/// The answer to tool change `id` made before: a retry gets the first answer again, not one made
/// from what has changed since.
pub(crate) fn earlier(c: &Connection, actor: &Actor, id: MutationId) -> Result<Option<Output>, ApiError> {
    let Some(done) = mutate::earlier(c, actor, id)? else { return Ok(None) };
    let kept = "SELECT m.reply FROM mutations m JOIN deliveries d ON d.seq = m.seq AND d.user_id = m.owner_id WHERE m.seq = ?1";
    let reply: Option<String> = c.query_row(kept, [done.seq], |r| r.get(0)).optional()?.flatten();
    Ok(Some(match reply {
        Some(reply) => serde_json::from_str(&reply)?,
        // Past the retention period, sent by an app rather than through a tool, or made through a
        // drive with this app stopped before it was written here. Only the receipt is given: the old
        // effects cannot be read against today's folders.
        None => {
            Output { text: tr!("批次 {{batch}} 已保存，本次未重复生效", batch = done.seq), data: json!({ "batch": done.seq }) }
        }
    }))
}

/// What a write tool does on `c`.
pub(crate) enum Attempt {
    /// It only shows what it would do.
    Preview(Output),
    Made {
        ops: Vec<Op>,
        done: mutate::Done,
        /// The day and time it was made on.
        local: Now,
    },
}

/// Builds the tool's operations from the data on `c` and applies them there, the caller to record or
/// roll them back.
pub(crate) fn attempt(
    c: &Connection,
    actor: &Actor,
    files: &Files,
    now: i64,
    given: Option<Now>,
    build: &WriteFn,
) -> Result<Attempt, ApiError> {
    let user = actor.user;
    let snap = store::shown(c, user)?;
    let local = local(&snap.prefs, given.clone(), now);
    let today = local.as_ref().map(|l| l.today.clone());
    let board = Board::new(&snap, local.unwrap_or_else(|| Now::utc(now)), user);
    let write = build(&WriteCx { c, user, via: actor.via, board: &board, today, now, files })?;
    let done = mutate::run(c, actor, &write.ops, now, board.now())?;
    if write.preview {
        // Rendered before rolling back, so it still sees what it would have made.
        return Ok(Attempt::Preview(rendered(c, user, now, given, None, &write.ops, &done.view(user))?));
    }
    Ok(Attempt::Made { ops: write.ops, done, local: board.now().clone() })
}

/// The answer to a tool change recorded as `batch`, read against the data after it, and kept for a
/// retry.
pub(crate) fn reported(
    c: &Connection,
    user: &str,
    now: i64,
    given: Option<Now>,
    batch: i64,
    ops: &[Op],
    effects: &[Effect],
) -> Result<Output, ApiError> {
    let output = rendered(c, user, now, given, Some(batch), ops, effects)?;
    c.execute("UPDATE mutations SET reply = ?1 WHERE seq = ?2", params![serde_json::to_string(&output)?, batch])?;
    Ok(output)
}

fn rendered(
    c: &Connection,
    user: &str,
    now: i64,
    given: Option<Now>,
    batch: Option<i64>,
    ops: &[Op],
    effects: &[Effect],
) -> Result<Output, ApiError> {
    // As the history tells it: without what went on in plugins' hidden folders.
    let hidden = mutate::hidden(c, user, effects)?;
    let effects: Vec<Effect> = effects.iter().enumerate().filter(|(i, _)| !hidden.contains(i)).map(|(_, e)| e.clone()).collect();
    let after = store::shown(c, user)?;
    let b = Board::new(&after, local(&after.prefs, given, now).unwrap_or_else(|| Now::utc(now)), user);
    if let ([Effect::Prefs(Updated { after, .. })], true) = (&effects[..], ops.iter().all(|op| matches!(op, Op::PrefsSet(_)))) {
        return Ok(report::settings(&b, batch, after));
    }
    let mut names = Names::new(&after, user, store::people(c, log::strangers(&after, &effects))?);
    names.asked(ops);
    let kept = match ops {
        [Op::Undo { mutation }] => log::kept(&mutate::delivered(c, user, *mutation)?, &after, &names),
        _ => (Vec::new(), Vec::new()),
    };
    let was = before(&after, &effects);
    let was = Board::new(&was, b.now().clone(), user);
    Ok(report((&was, &b), names, &after.devices, now, batch, &effects, kept))
}

/// The user ids of people in shared folders given by username.
fn people(b: &Board, usernames: &[String]) -> Result<Vec<String>, ApiError> {
    usernames.iter().map(|u| Ok(person(b, u)?.id.clone())).collect()
}

/// A folder other than the root.
/// The folder at `path`; `root` says why the root won't do.
fn folder_id(b: &Board, path: &str, root: fn() -> String) -> Result<FolderId, ApiError> {
    find_folder(b, path)?.ok_or_else(|| ApiError::invalid(root(), None))
}
