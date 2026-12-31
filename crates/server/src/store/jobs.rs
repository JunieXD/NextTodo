//! What AI is asked to do, and the notes it goes by.

use std::collections::HashMap;

use nexttodo_core::model::{AiJob, AiJobId, CallState, Date, FolderId, JobState, MutationId, NoteText, RunId, TaskId};
use rusqlite::{Connection, OptionalExtension, params};

use super::columns::{columns, insert, names, row, update};
use super::{SUBTREE, all};

columns!(AiJob {
    id,
    folder_id,
    kind,
    text,
    local_time,
    reminders: json,
    state,
    error,
    suggestions: json,
    created_at,
    updated_at,
    day,
    time,
    from_time,
    apply,
    tasks: json,
    recap: json,
    report,
    plugins: json
});

/// The AI jobs in the subtree rooted at `id`, with whose they are.
pub fn subtree_jobs(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<(AiJob, String)>> {
    let sql = format!("{SUBTREE} SELECT {}, owner_id FROM ai_jobs WHERE folder_id IN (SELECT id FROM sub) ORDER BY id", names::<AiJob>());
    all(c, &sql, [id], |r| Ok((row(r)?, r.get("owner_id")?)))
}

/// The user's notes for AI organizing, by folder, the root's `None` (docs/ai.md#说明); those of folders
/// they no longer see too.
pub fn ai_notes(c: &Connection, user: &str) -> rusqlite::Result<HashMap<Option<FolderId>, NoteText>> {
    c.prepare("SELECT nullif(folder_id, ''), text FROM ai_notes WHERE user_id = ?1")?
        .query_map([user], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect()
}

/// Puts `text` in place of the user's note for `folder`; an empty one clears it.
pub fn set_ai_note(c: &Connection, user: &str, folder: Option<FolderId>, text: &NoteText, now: i64) -> rusqlite::Result<()> {
    if text.as_str().is_empty() {
        c.execute("DELETE FROM ai_notes WHERE user_id = ?1 AND folder_id = ifnull(?2, '')", params![user, folder])?;
    } else {
        c.execute(
            "INSERT INTO ai_notes (user_id, folder_id, text, updated_at) VALUES (?1, ifnull(?2, ''), ?3, ?4)
             ON CONFLICT (user_id, folder_id) DO UPDATE SET text = ?3, updated_at = ?4",
            params![user, folder, text, now],
        )?;
    }
    Ok(())
}

pub fn load_job(c: &Connection, owner: &str, id: AiJobId) -> rusqlite::Result<Option<AiJob>> {
    c.query_row(&format!("SELECT {} FROM ai_jobs WHERE id = ?1 AND owner_id = ?2", names::<AiJob>()), params![id, owner], row).optional()
}

/// Each time the change log, as user `user` sees it, has a task not repeating moved to be due later: the
/// task, when, and the day it was due before and after (docs/ai.md#回顾总结). Oldest first; none from past
/// the log's retention.
pub fn postponements(c: &Connection, user: &str) -> rusqlite::Result<Vec<(TaskId, i64, Date, Date)>> {
    c.prepare(
        "SELECT json_extract(e.value, '$.after.id'), m.created_at, json_extract(e.value, '$.before.due.date'), json_extract(e.value, '$.after.due.date')
         FROM deliveries d JOIN log m ON m.seq = d.seq, json_each(coalesce(d.effects, m.effects)) e
         WHERE d.user_id = ?1 AND json_extract(e.value, '$.kind') = 'task'
           AND json_extract(e.value, '$.after.due.date') > json_extract(e.value, '$.before.due.date')
           AND json_extract(e.value, '$.before.due.repeat') IS NULL AND json_extract(e.value, '$.after.due.repeat') IS NULL
         ORDER BY d.seq",
    )?
    .query_map([user], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
    .collect()
}

/// The user's recaps' reports, those being written too.
pub fn recap_jobs(c: &Connection, owner: &str) -> rusqlite::Result<Vec<AiJob>> {
    all(c, &format!("SELECT {} FROM ai_jobs WHERE owner_id = ?1 AND kind = 'recap'", names::<AiJob>()), [owner], row)
}

pub fn job_id_taken(c: &Connection, id: AiJobId) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM ai_jobs WHERE id = ?1)", [id], |r| r.get(0))
}

pub fn insert_job(c: &Connection, owner: &str, j: &AiJob) -> rusqlite::Result<()> {
    insert(c, "ai_jobs", owner, j)
}

pub fn update_job(c: &Connection, j: &AiJob) -> rusqlite::Result<()> {
    update(c, "ai_jobs", None, j)
}

pub fn delete_job(c: &Connection, id: AiJobId) -> rusqlite::Result<()> {
    c.execute("DELETE FROM ai_jobs WHERE id = ?1", [id])?;
    Ok(())
}

/// Job `after`, `before` as change `id` found it: started, it is in the round that began; no longer running, in none.
pub fn set_round(c: &Connection, id: MutationId, before: &AiJob, after: &AiJob) -> rusqlite::Result<()> {
    let round = match (before.state, after.state) {
        (JobState::Running, JobState::Running) => return Ok(()),
        (_, JobState::Running) => Some(id),
        _ => None,
    };
    c.execute("UPDATE ai_jobs SET run = ?2 WHERE id = ?1", params![after.id, round])?;
    Ok(())
}

/// Whether job `id` is still in round `round`.
pub fn in_round(c: &Connection, id: AiJobId, round: MutationId) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM ai_jobs WHERE id = ?1 AND run = ?2)", params![id, round], |r| r.get(0))
}

/// Call `call` begins here in round `round`, as run `run` of its action, `cut` being how it ended should it be cut short.
pub fn begin_call(c: &Connection, round: MutationId, call: RunId, run: RunId, cut: &CallState) -> rusqlite::Result<()> {
    c.execute("INSERT INTO ai_calls (run, round, call, ended) VALUES (?1, ?2, ?3, ?4)", params![run, round, call, written(cut)])?;
    Ok(())
}

/// Change `id` was made in run `run`: the call that is, if it is one that goes on, made it.
pub fn call_made(c: &Connection, run: RunId, id: MutationId) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE ai_calls SET ended = json_set(ended, '$.failed.made', json_insert(coalesce(ended -> '$.failed.made', '[]'), '$[#]', ?2))
         WHERE run = ?1 AND ended -> '$.failed' NOTNULL
           AND NOT EXISTS (SELECT 1 FROM json_each(ended, '$.failed.made') WHERE value = ?2)",
        params![run, id],
    )?;
    Ok(())
}

/// How the call that is run `run` ended: while it goes on, as it would be cut short now. None once its round is over.
pub fn call_of_run(c: &Connection, run: RunId) -> rusqlite::Result<Option<CallState>> {
    Ok(c.query_row("SELECT ended FROM ai_calls WHERE run = ?1", [run], |r| r.get(0)).optional()?.map(read))
}

/// The call that is run `run` ended as `state`.
pub fn end_call(c: &Connection, run: RunId, state: &CallState) -> rusqlite::Result<()> {
    c.execute("UPDATE ai_calls SET ended = ?2 WHERE run = ?1", params![run, written(state)])?;
    Ok(())
}

/// How call `call` of job `job` ended here in the round the job is in, none for one not begun.
pub fn call_here(c: &Connection, job: AiJobId, call: RunId) -> rusqlite::Result<Option<CallState>> {
    let here = "SELECT ended FROM ai_calls WHERE round = (SELECT run FROM ai_jobs WHERE id = ?1) AND call = ?2";
    Ok(c.query_row(here, params![job, call], |r| r.get(0)).optional()?.map(read))
}

/// Forgets how the calls of round `round` went here, which is with their job.
pub fn forget_calls(c: &Connection, round: MutationId) -> rusqlite::Result<()> {
    c.execute("DELETE FROM ai_calls WHERE round = ?1", [round])?;
    Ok(())
}

fn written(state: &CallState) -> String {
    serde_json::to_string(state).expect("it goes into JSON")
}

fn read(state: String) -> CallState {
    serde_json::from_str(&state).expect("as it was written")
}

/// Whether job `id` is `user`'s.
pub fn owns_job(c: &Connection, user: &str, id: AiJobId) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM ai_jobs WHERE id = ?1 AND owner_id = ?2)", params![id, user], |r| r.get(0))
}
