//! Tasks done, dropped, put off, paused, moved, linked and deleted, and changes undone.

use std::cmp::Reverse;
use std::collections::HashSet;

use nexttodo_core::model::{Date, Due, FolderId, MutationId, Task};
use nexttodo_core::ops::{FolderUpdate, Op, TaskUpdate};
use nexttodo_core::reminders::{self, Zone};
use nexttodo_core::reschedule::{past_until, put_off, rescheduled};
use nexttodo_core::tr;
use rusqlite::{OptionalExtension, params};

use super::{Write, WriteCx, folder_id};
use crate::drive::dropped;
use crate::error::ApiError;
use crate::reminders::Local;
use crate::tools::args::{
    DeleteArgs, DepAddArgs, DepArgs, DoneArgs, DropArgs, MoveArgs, PauseArgs, RescheduleArgs, ResumeArgs, SnoozeArgs, TaskRef, TasksArgs,
    UndoArgs,
};
use crate::tools::dates::when;
use crate::tools::typed::{DoneWhen, LaterText};
use crate::tools::{find_task, not_archived, open_folder};

/// Marks `tasks` done or open again; a repeating task done is due next time, counted from `today`,
/// unless `end_repeat`, which stops it repeating so that it is done.
fn set_done(w: &WriteCx, tasks: Vec<TaskRef>, done: bool, end_repeat: bool, at: Option<DoneWhen>) -> Result<Write, ApiError> {
    if tasks.is_empty() {
        return Err(ApiError::invalid(tr!("至少需要指定一个事项"), Some("tasks".into())));
    }
    let zone = Local::of_or_utc(w.board, w.now);
    let done_at = at.as_ref().map(|at| at.at(&zone, w.now, None)).transpose().map_err(|e| ApiError::invalid(e, Some("at".into())))?;
    let mut seen = HashSet::new();
    let mut ops = Vec::new();
    for r in &tasks {
        let t = find_task(w.board, r)?;
        if !seen.insert(t.id) {
            continue;
        }
        // Reopened, one still repeating has its latest time taken back (docs/agent.md).
        if !done && t.done_at.is_none() && t.due.as_ref().is_some_and(|d| d.repeat.is_some()) {
            ops.push(Op::CompletionUndo { task_id: t.id });
            continue;
        }
        let due = t.due.as_ref().filter(|d| end_repeat && d.repeat.is_some()).map(|d| Some(Due { repeat: None, ..d.clone() }));
        let repeating = !end_repeat && t.due.as_ref().is_some_and(|d| d.repeat.is_some());
        let today = if repeating {
            at.as_ref().map(|at| at.date.clone()).or_else(|| w.today.clone())
        } else if done {
            w.today.clone()
        } else {
            None
        };
        ops.push(Op::TaskUpdate(TaskUpdate {
            due,
            done: Some(done),
            done_at: if repeating { None } else { done_at },
            today,
            ..TaskUpdate::of(t.id)
        }));
    }
    Ok(ops.into())
}

pub fn done(w: &WriteCx, a: DoneArgs) -> Result<Write, ApiError> {
    set_done(w, a.tasks, true, a.end_repeat, a.at)
}

pub fn reopen(w: &WriteCx, a: TasksArgs) -> Result<Write, ApiError> {
    set_done(w, a.tasks, false, false, None)
}

/// Gives up `tasks`, with `with_after` those after them not ended yet, theirs too (docs/design.md#放弃).
pub fn drop_tasks(w: &WriteCx, a: DropArgs) -> Result<Write, ApiError> {
    if a.tasks.is_empty() {
        return Err(ApiError::invalid(tr!("至少需要指定一个事项"), Some("tasks".into())));
    }
    let b = w.board;
    let mut seen = HashSet::new();
    let mut ops = Vec::new();
    for r in &a.tasks {
        let t = find_task(b, r)?;
        if t.done_at.is_some() {
            return Err(ApiError::conflict(if t.dropped {
                tr!("事项 {{task}} 已放弃", task = r)
            } else {
                tr!("事项 {{task}} 已完成", task = r)
            }));
        }
        let after = if a.with_after { b.open_after(t) } else { Vec::new() };
        for t in std::iter::once(t).chain(after) {
            if seen.insert(t.id) {
                ops.push(Op::TaskDrop { id: t.id });
            }
        }
    }
    Ok(ops.into())
}

/// Reminds the user of `task` once more `until` then, or no more (docs/design/dates.md#提醒).
pub fn snooze(w: &WriteCx, a: SnoozeArgs) -> Result<Write, ApiError> {
    let (b, r) = (w.board, &a.task);
    let zone = w
        .today
        .as_ref()
        .and_then(|_| Local::of(b, w.now))
        .ok_or_else(|| ApiError::invalid(tr!("稍后提醒须提供 today 和 time：用户当地现在的日期和时间"), Some("time".into())))?;
    let t = find_task(b, r)?;
    if t.done_at.is_some() {
        return Err(ApiError::conflict(tr!("事项 {{task}} 已结束，不再提醒", task = r)));
    }
    if t.paused {
        return Err(ApiError::conflict(tr!("事项 {{r}} 已暂停，请先用 resume 恢复", r = r)));
    }
    not_archived(b, t.folder_id)?;
    let op = match a.until {
        None => {
            let h = reminders::to_come(b, t, &zone, w.now)
                .ok_or_else(|| ApiError::conflict(tr!("事项 {{task}} 没有还没到的稍后提醒", task = r)))?;
            Op::ReminderHandle { task: t.id, at: h.at, until: None, asked: false }
        }
        Some(until) => {
            let until = match until {
                LaterText::In(minutes) => w.now + i64::from(minutes) * 60_000,
                LaterText::At(at) => {
                    let (date, time) = when(at, b.now(), None, "until")?;
                    zone.moment(&date, &time.expect("read with its time")).unwrap_or_default()
                }
            };
            if until <= w.now {
                return Err(ApiError::invalid(tr!("稍后提醒的时间须晚于现在"), Some("until".into())));
            }
            reminders::later(b, t, &zone, w.now, until)
        }
    };
    Ok(vec![op].into())
}

/// Moves repeating tasks on to their next time without counting them done (docs/design/repeat.md#重复).
pub fn skip(w: &WriteCx, a: TasksArgs) -> Result<Write, ApiError> {
    let today = w.today.as_ref().ok_or_else(|| ApiError::invalid(tr!("跳过重复的事项须提供今天的日期"), Some("today".into())))?;
    let mut ops = Vec::new();
    for (r, t) in each(w, &a.tasks)? {
        let (Some(due @ Due { repeat: Some(repeat), .. }), None) = (&t.due, t.done_at) else {
            return Err(ApiError::conflict(tr!("事项 {{r}} 不是待办的重复事项", r = r)));
        };
        if t.paused {
            return Err(ApiError::conflict(tr!("事项 {{r}} 已暂停，请先用 resume 恢复", r = r)));
        }
        // Skipped early, one counted from the day done is counted from its due date: never back.
        let Some(next) = repeat.next(&due.date, today.max(&due.date)) else {
            return Err(ApiError::conflict(tr!("事项 {{r}} 已是最后一次，不能跳过；如不再执行，请用 done 的 end_repeat 结束重复", r = r)));
        };
        ops.push(Op::TaskUpdate(TaskUpdate {
            start: t.start.as_ref().map(|s| Some(due.next_start(s, t.start_time.as_ref(), &next))),
            due: Some(Some({
                let mut due = due.clone();
                due.moved_on(next);
                due
            })),
            ..TaskUpdate::of(t.id)
        }));
    }
    Ok(ops.into())
}

/// Pauses tasks, with what they are paused for (docs/design.md#暂停), and archives folders (docs/design.md#归档); those
/// so already stay so.
pub fn pause(w: &WriteCx, a: PauseArgs) -> Result<Write, ApiError> {
    if a.tasks.is_empty() && a.folders.is_empty() {
        return Err(ApiError::invalid(tr!("未指定要暂停的事项或要归档的文件夹"), Some("tasks".into())));
    }
    if a.tasks.is_empty() && a.note.is_some() {
        return Err(ApiError::invalid(tr!("note 只用于暂停的事项，不用于归档的文件夹"), Some("note".into())));
    }
    let mut ops = Vec::new();
    for path in &a.folders {
        let id = folder_id(w.board, path, || tr!("根目录不能归档"))?;
        ops.push(Op::FolderUpdate(FolderUpdate { archived: Some(true), ..FolderUpdate::of(id) }));
    }
    for (r, t) in once(w, &a.tasks)? {
        if t.done_at.is_some() {
            return Err(ApiError::conflict(tr!("事项 {{r}} 已结束，不能暂停", r = r)));
        }
        if !t.paused || a.note.as_ref().is_some_and(|note| *note != t.pause_note) {
            ops.push(Op::TaskUpdate(TaskUpdate { paused: Some(true), pause_note: a.note.clone(), ..TaskUpdate::of(t.id) }));
        }
    }
    Ok(ops.into())
}

/// Takes paused tasks and archived folders up again, a repeating task from today, a past due date moving on
/// (docs/design.md#暂停).
pub fn resume(w: &WriteCx, a: ResumeArgs) -> Result<Write, ApiError> {
    let b = w.board;
    let today = w.today.as_ref().ok_or_else(|| ApiError::invalid(tr!("恢复暂停的事项须提供今天的日期"), Some("today".into())))?;
    if a.tasks.is_empty() && a.folders.is_empty() {
        return Err(ApiError::invalid(tr!("未指定要恢复的事项或文件夹"), Some("tasks".into())));
    }
    let mut ops = Vec::new();
    let mut ids = Vec::new();
    for path in &a.folders {
        let id = folder_id(b, path, || tr!("根目录不能归档"))?;
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    // The archived folder `f` is in still, once these are taken up again.
    let aside = |mut f: Option<FolderId>| {
        while let Some(away) = b.archived(f) {
            if !ids.contains(&away) {
                return true;
            }
            f = b.folder(away).expect("one of these").parent_id;
        }
        false
    };
    for &id in &ids {
        match b.archived(Some(id)) {
            Some(away) if away == id => {}
            Some(away) => {
                let (path, away) = (b.path(Some(id)), b.path(Some(away)));
                return Err(ApiError::conflict(tr!("文件夹 {{path}} 随 {{away}} 归档，请恢复 {{away}}", path = path, away = away)));
            }
            None => return Err(ApiError::conflict(tr!("文件夹 {{path}} 没有归档", path = b.path(Some(id))))),
        }
        ops.push(Op::FolderUpdate(FolderUpdate { archived: Some(false), ..FolderUpdate::of(id) }));
        // In an archived one still, its tasks stay as they are.
        if !aside(b.folder(id).expect("found by path").parent_id) {
            ops.extend(b.archived_in(id).into_iter().filter(|t| !t.paused).filter_map(|t| from_today(t, today)).map(Op::TaskUpdate));
        }
    }
    for (r, t) in once(w, &a.tasks)? {
        if !t.paused {
            return Err(ApiError::conflict(tr!("事项 {{r}} 没有暂停", r = r)));
        }
        let update = from_today(t, today).unwrap_or_else(|| TaskUpdate::of(t.id));
        ops.push(Op::TaskUpdate(TaskUpdate { paused: Some(false), ..update }));
    }
    Ok(ops.into())
}

/// Repeating task `t` taken up again `today`, should its due date be past: that moved on, with the start.
fn from_today(t: &Task, today: &Date) -> Option<TaskUpdate> {
    let due = t.due.as_ref()?;
    let next = due.repeat.as_ref()?.resumed(&due.date, today)?;
    let start = t.start.as_ref().map(|s| Some(due.next_start(s, t.start_time.as_ref(), &next)));
    let mut due = due.clone();
    due.moved_on(next);
    Some(TaskUpdate { start, due: Some(Some(due)), ..TaskUpdate::of(t.id) })
}

/// The tasks `refs`, at least one, each once.
pub(super) fn each<'a>(w: &'a WriteCx, refs: &'a [TaskRef]) -> Result<Vec<(&'a TaskRef, &'a Task)>, ApiError> {
    if refs.is_empty() {
        return Err(ApiError::invalid(tr!("至少需要指定一个事项"), Some("tasks".into())));
    }
    once(w, refs)
}

fn once<'a>(w: &'a WriteCx, refs: &'a [TaskRef]) -> Result<Vec<(&'a TaskRef, &'a Task)>, ApiError> {
    let mut seen = HashSet::new();
    let mut tasks = Vec::new();
    for r in refs {
        let t = find_task(w.board, r)?;
        if seen.insert(t.id) {
            tasks.push((r, t));
        }
    }
    Ok(tasks)
}

pub fn move_to(w: &WriteCx, a: MoveArgs) -> Result<Write, ApiError> {
    let b = w.board;
    if a.tasks.is_empty() && a.folders.is_empty() {
        return Err(ApiError::invalid(tr!("未指定要移动的事项或文件夹"), None));
    }
    let to = open_folder(b, &a.to)?;
    let mut ops = Vec::new();
    for r in &a.tasks {
        let t = find_task(b, r)?;
        ops.push(Op::TaskUpdate(TaskUpdate { folder_id: Some(to), ..TaskUpdate::of(t.id) }));
    }
    for path in &a.folders {
        let id = folder_id(b, path, || tr!("根目录不能移动"))?;
        ops.push(Op::FolderUpdate(FolderUpdate { parent_id: Some(to), ..FolderUpdate::of(id) }));
    }
    Ok(ops.into())
}

pub fn delete(w: &WriteCx, a: DeleteArgs) -> Result<Write, ApiError> {
    let b = w.board;
    if a.tasks.is_empty() && a.folders.is_empty() {
        return Err(ApiError::invalid(tr!("未指定要删除的事项或文件夹"), None));
    }
    let mut ops = Vec::new();
    let mut seen = HashSet::new();
    for r in &a.tasks {
        let id = find_task(b, r)?.id;
        if seen.insert(id) {
            ops.push(Op::TaskDelete { id });
        }
    }
    let mut folders = Vec::new();
    for path in &a.folders {
        let id = folder_id(b, path, || tr!("根目录不能删除"))?;
        if !folders.contains(&id) {
            folders.push(id);
        }
    }
    // Deepest first, so that a folder inside another one listed here is still there when its turn comes.
    folders.sort_by_key(|&f| Reverse(std::iter::successors(Some(f), |id| b.folder(*id).and_then(|f| f.parent_id)).count()));
    ops.extend(folders.into_iter().map(|id| Op::FolderDelete { id }));
    Ok(ops.into())
}

/// Has tasks due on another day, each as the app's 改期 has one (docs/ui.md#事项菜单), `with_after` those after them put off
/// too, where they would be due too soon (docs/design/dates.md#后续一并顺延): all of them, or none.
pub fn reschedule(w: &WriteCx, a: RescheduleArgs) -> Result<Write, ApiError> {
    let past = |r: String, t: &Task| {
        let until = t.due.as_ref().and_then(|d| d.repeat.as_ref()?.until.as_ref()).map_or("", Date::as_str);
        ApiError::conflict(tr!("事项 {{r}} 重复到 {{until}}，不能改到这以后", r = r, until = until))
    };
    let mut ops = Vec::new();
    let mut dues = Vec::new();
    for (r, t) in each(w, &a.tasks)? {
        if t.done_at.is_some() {
            return Err(ApiError::conflict(tr!("事项 {{r}} 已结束，不能改期", r = r)));
        }
        if past_until(t, &a.to) {
            return Err(past(r.to_string(), t));
        }
        let moved = rescheduled(w.board, t, &a.to);
        dues.extend(moved.as_ref().map_or_else(|| t.due.clone(), |m| m.due.clone().flatten()).map(|due| (t, due)));
        ops.extend(moved);
    }
    if a.with_after {
        let off = put_off(w.board, &dues.iter().map(|(t, due)| (*t, due)).collect::<Vec<_>>());
        if let Some(t) = off.late.first() {
            return Err(past(w.board.label(t), t));
        }
        ops.extend(off.moved);
    }
    Ok(ops.into_iter().map(Op::TaskUpdate).collect::<Vec<_>>().into())
}

pub fn dep_add(w: &WriteCx, a: DepAddArgs) -> Result<Write, ApiError> {
    let b = w.board;
    match (&a.before, &a.after, &a.tasks[..]) {
        (Some(before), Some(after), []) => Ok(vec![Op::DepAdd { before: find_task(b, before)?.id, after: find_task(b, after)?.id }].into()),
        (None, None, [_, _, ..]) => {
            let tasks = each(w, &a.tasks)?;
            let pairs = tasks.windows(2).map(|pair| (pair[0].1, pair[1].1));
            let lacking = pairs.filter(|(before, after)| b.before(after).iter().all(|t| t.id != before.id));
            Ok(lacking.map(|(before, after)| Op::DepAdd { before: before.id, after: after.id }).collect::<Vec<_>>().into())
        }
        _ => Err(ApiError::invalid(tr!("指定 before 和 after，或用 tasks 指定至少两项"), None)),
    }
}

pub fn dep_remove(w: &WriteCx, a: DepArgs) -> Result<Write, ApiError> {
    let b = w.board;
    Ok(vec![Op::DepRemove { before: find_task(b, &a.before)?.id, after: find_task(b, &a.after)?.id }].into())
}

pub fn undo(w: &WriteCx, a: UndoArgs) -> Result<Write, ApiError> {
    let batch = dropped::numbered_now(w.c, a.batch)?;
    let found: Option<MutationId> =
        w.c.query_row(
            "SELECT m.id FROM deliveries d JOIN mutations m ON m.seq = d.seq WHERE d.seq = ?1 AND d.user_id = ?2",
            params![batch, w.user],
            |r| r.get(0),
        )
        .optional()?;
    let Some(mutation) = found else {
        return Err(ApiError::not_found(match dropped::why(w.c, batch)? {
            Some(why) => tr!("批次 {{batch}} 未能保留，无需撤销：{{why}}", batch = a.batch, why = why),
            None => tr!("批次 {{batch}} 不存在或已过期", batch = a.batch),
        }));
    };
    Ok(vec![Op::Undo { mutation }].into())
}
