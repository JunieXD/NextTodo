//! Tasks, and what is between and of them: dependencies and completions.

use nexttodo_core::model::{Completion, Completions, Date, Dependency, Due, FolderId, SortKey, Tag, Task, TaskId};
use rusqlite::{Connection, OptionalExtension, Row, params};

use super::columns::{Columns, columns, insert, invalid, names, one, update};
use super::{SHARED, SUBTREE, all};

/// Who is to do a task, beside its columns, from `tasks`.
const ASSIGNEES: &str =
    "(SELECT json_group_array(user_id) FROM (SELECT user_id FROM assignees WHERE task_id = tasks.id ORDER BY user_id)) AS assignees";

/// A task's columns and its assignees, to select from `tasks`.
pub(super) fn task_columns() -> String {
    format!("{}, {ASSIGNEES}", names::<Task>())
}

columns!(Task {
    id,
    number,
    folder_id,
    title,
    description,
    done_at,
    dropped,
    paused,
    pause_note,
    starred,
    start as "start_date",
    start_time,
    start_reminders: json,
    remind_at: json,
    due_after: json,
    unlocked_on,
    due: (Option<Due>),
    completions: (Option<Completions>),
    sort_key,
    // In a table of their own.
    assignees: elsewhere,
    tags: json,
    created_at,
    updated_at,
    created_by,
    updated_by,
    created_via,
    updated_via
});

columns!(Completions { count as "completion_count", last as "last_completed" });

pub(super) fn task_row(r: &Row) -> rusqlite::Result<Task> {
    let mut i = 0;
    let mut task = Task::read(r, &mut i)?;
    // By its place: looking a name up among the columns took a tenth of the time of reading a task.
    task.assignees = serde_json::from_str(&one::<String>(r, &mut i)?).map_err(|e| invalid(i - 1, e))?;
    Ok(task)
}

pub(super) fn dep_row(r: &Row) -> rusqlite::Result<Dependency> {
    Ok(Dependency { before: r.get(0)?, after: r.get(1)?, created_at: r.get(2)? })
}

pub(super) fn completion_row(r: &Row) -> rusqlite::Result<Completion> {
    Ok(Completion { task_id: r.get(0)?, due: r.get(1)?, done: r.get(2)?, again: r.get(3)?, deleted: r.get(4)? })
}

pub fn subtree_tasks(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<Task>> {
    all(c, &format!("{SUBTREE} SELECT {} FROM tasks WHERE folder_id IN (SELECT id FROM sub) ORDER BY id", task_columns()), [id], task_row)
}

pub fn subtree_dependencies(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<Dependency>> {
    all(
        c,
        &format!(
            "{SUBTREE}, t AS (SELECT id FROM tasks WHERE folder_id IN (SELECT id FROM sub))
             SELECT before_id, after_id, created_at FROM dependencies WHERE before_id IN t OR after_id IN t ORDER BY before_id, after_id"
        ),
        [id],
        dep_row,
    )
}

/// A task and its owner.
pub fn load_task(c: &Connection, id: TaskId) -> rusqlite::Result<Option<(Task, String)>> {
    c.query_row(&format!("SELECT {}, owner_id FROM tasks WHERE id = ?1", task_columns()), [id], |r| Ok((task_row(r)?, r.get("owner_id")?)))
        .optional()
}

/// Whether `owner` has given out `number` before and no task of theirs but `id` has it now.
pub fn number_free(c: &Connection, owner: &str, number: i64, id: TaskId) -> rusqlite::Result<bool> {
    c.query_row(
        "SELECT ?2 < next_task_number AND NOT EXISTS (SELECT 1 FROM tasks WHERE owner_id = ?1 AND number = ?2 AND id <> ?3) FROM users WHERE id = ?1",
        params![owner, number, id],
        |r| r.get(0),
    )
}

pub fn task_id_taken(c: &Connection, id: TaskId) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM tasks WHERE id = ?1)", [id], |r| r.get(0))
}

pub fn insert_task(c: &Connection, owner: &str, t: &Task) -> rusqlite::Result<()> {
    insert(c, "tasks", owner, t)?;
    set_assignees(c, t)
}

pub fn update_task(c: &Connection, owner: &str, t: &Task) -> rusqlite::Result<()> {
    update(c, "tasks", Some(owner), t)?;
    set_assignees(c, t)
}

/// The tasks `user` sees that have tag `tag`, each with its owner.
pub fn tagged_tasks(c: &Connection, user: &str, tag: &Tag) -> rusqlite::Result<Vec<(Task, String)>> {
    all(
        c,
        &format!(
            "{SHARED} SELECT {}, owner_id FROM tasks
             WHERE (owner_id = ?1 OR folder_id IN shared) AND EXISTS (SELECT 1 FROM json_each(tasks.tags) WHERE value = ?2) ORDER BY id",
            task_columns()
        ),
        params![user, tag],
        |r| Ok((task_row(r)?, r.get("owner_id")?)),
    )
}

fn set_assignees(c: &Connection, t: &Task) -> rusqlite::Result<()> {
    c.execute("DELETE FROM assignees WHERE task_id = ?1", [t.id])?;
    for user in &t.assignees {
        c.execute("INSERT INTO assignees (task_id, user_id) VALUES (?1, ?2)", params![t.id, user])?;
    }
    Ok(())
}

/// Deletes the task; its dependencies and completion records go with it (foreign key cascade).
pub fn delete_task(c: &Connection, id: TaskId) -> rusqlite::Result<()> {
    c.execute("DELETE FROM tasks WHERE id = ?1", [id])?;
    Ok(())
}

pub fn first_task_key(c: &Connection, owner: &str, folder: Option<FolderId>) -> rusqlite::Result<Option<SortKey>> {
    c.query_row("SELECT min(sort_key) FROM tasks WHERE owner_id = ?1 AND folder_id IS ?2", params![owner, folder], |r| r.get(0))
}

pub fn last_task_key(c: &Connection, owner: &str, folder: Option<FolderId>) -> rusqlite::Result<Option<SortKey>> {
    c.query_row("SELECT max(sort_key) FROM tasks WHERE owner_id = ?1 AND folder_id IS ?2", params![owner, folder], |r| r.get(0))
}

/// The number of task `id`, new to `owner`: the next one. Syncing through a drive (docs/local/drive.md#编号), the one it had when it was
/// made here before, or one of those set aside for this device while there are any.
pub fn take_task_number(c: &Connection, owner: &str, id: TaskId) -> rusqlite::Result<i64> {
    if let Some(given) = c.query_row("SELECT number FROM given_numbers WHERE task_id = ?1", [id], |r| r.get(0)).optional()? {
        return Ok(given);
    }
    let own =
        "UPDATE own_numbers SET next = next + 1 WHERE until = (SELECT min(until) FROM own_numbers WHERE next < until) RETURNING next - 1";
    if let Some(own) = c.query_row(own, [], |r| r.get(0)).optional()? {
        return Ok(own);
    }
    c.query_row("UPDATE users SET next_task_number = next_task_number + 1 WHERE id = ?1 RETURNING next_task_number - 1", [owner], |r| {
        r.get(0)
    })
}

pub fn load_dependency(c: &Connection, before: TaskId, after: TaskId) -> rusqlite::Result<Option<Dependency>> {
    c.query_row(
        "SELECT before_id, after_id, created_at FROM dependencies WHERE before_id = ?1 AND after_id = ?2",
        params![before, after],
        dep_row,
    )
    .optional()
}

pub fn task_dependencies(c: &Connection, id: TaskId) -> rusqlite::Result<Vec<Dependency>> {
    let sql = "SELECT before_id, after_id, created_at FROM dependencies WHERE before_id = ?1 OR after_id = ?1 ORDER BY before_id, after_id";
    all(c, sql, [id], dep_row)
}

pub fn dependency_edges(c: &Connection, owner: &str) -> rusqlite::Result<Vec<(TaskId, TaskId)>> {
    c.prepare_cached("SELECT before_id, after_id FROM dependencies WHERE owner_id = ?1")?
        .query_map([owner], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect()
}

pub fn insert_dependency(c: &Connection, owner: &str, d: &Dependency) -> rusqlite::Result<()> {
    c.execute(
        "INSERT INTO dependencies (before_id, after_id, owner_id, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![d.before, d.after, owner, d.created_at],
    )?;
    Ok(())
}

pub fn delete_dependency(c: &Connection, d: &Dependency) -> rusqlite::Result<()> {
    c.execute("DELETE FROM dependencies WHERE before_id = ?1 AND after_id = ?2", params![d.before, d.after])?;
    Ok(())
}

/// The record of the time task `task` was due on `due`, done that time for the `again`th time over.
pub fn load_completion(c: &Connection, task: TaskId, due: &Date, again: u32) -> rusqlite::Result<Option<Completion>> {
    c.query_row(
        "SELECT task_id, due_date, done_on, again, deleted FROM completions WHERE task_id = ?1 AND due_date = ?2 AND again = ?3",
        params![task, due, again],
        completion_row,
    )
    .optional()
}

/// The `again` of a new record of the time task `task` was due on `due`: after those it has.
pub fn next_again(c: &Connection, task: TaskId, due: &Date) -> rusqlite::Result<u32> {
    c.query_row("SELECT coalesce(max(again) + 1, 0) FROM completions WHERE task_id = ?1 AND due_date = ?2", params![task, due], |r| {
        r.get(0)
    })
}

/// The record of the latest time task `task` was done, deleted or not: what its `completions` goes by.
pub fn latest_completion(c: &Connection, task: TaskId) -> rusqlite::Result<Option<Completion>> {
    c.query_row(
        "SELECT task_id, due_date, done_on, again, deleted FROM completions WHERE task_id = ?1
         ORDER BY done_on DESC, due_date DESC, again DESC LIMIT 1",
        [task],
        completion_row,
    )
    .optional()
}

pub fn task_completions(c: &Connection, task: TaskId) -> rusqlite::Result<Vec<Completion>> {
    all(
        c,
        "SELECT task_id, due_date, done_on, again, deleted FROM completions WHERE task_id = ?1 ORDER BY due_date, again",
        [task],
        completion_row,
    )
}

/// The records of the tasks in the subtree rooted at `id`.
pub fn subtree_completions(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<Completion>> {
    all(
        c,
        &format!(
            "{SUBTREE} SELECT task_id, due_date, done_on, again, deleted FROM completions
             WHERE task_id IN (SELECT id FROM tasks WHERE folder_id IN (SELECT id FROM sub)) ORDER BY task_id, due_date, again"
        ),
        [id],
        completion_row,
    )
}

pub fn insert_completion(c: &Connection, r: &Completion) -> rusqlite::Result<()> {
    c.execute(
        "INSERT INTO completions (task_id, due_date, again, done_on, deleted) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![r.task_id, r.due, r.again, r.done, r.deleted],
    )?;
    Ok(())
}

pub fn delete_completion(c: &Connection, r: &Completion) -> rusqlite::Result<()> {
    c.execute("DELETE FROM completions WHERE task_id = ?1 AND due_date = ?2 AND again = ?3", params![r.task_id, r.due, r.again])?;
    Ok(())
}

/// Whether `user` sees task `id`: theirs, or in a folder shared with them.
pub fn sees_task(c: &Connection, user: &str, id: TaskId) -> rusqlite::Result<bool> {
    c.query_row(
        &format!("{SHARED} SELECT EXISTS (SELECT 1 FROM tasks WHERE id = ?2 AND (owner_id = ?1 OR folder_id IN shared))"),
        params![user, id],
        |r| r.get(0),
    )
}
