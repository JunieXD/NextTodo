//! Tasks: the operations on them, and the writes those are made of; with when their reminders were handled and
//! where the user put them in 接下来.

use std::collections::BTreeSet;
use std::iter::successors;
use std::num::NonZeroU32;

use nexttodo_core::board::Now;
use nexttodo_core::model::{
    Change, Completion, Completions, Effect, FolderId, Link, MAX_UNTIL, NewTasks, NextOrder, PluginBadge, ReminderHandle, SortKey, Task,
    TaskId,
};
use nexttodo_core::ops::{TaskCreate, TaskUpdate};
use nexttodo_core::tr;

use crate::error::ApiError;
use crate::store;

use super::Cx;
use super::check::{at_times, both_due, by_start, check_assignees, check_done_at, check_task, done_at_error, due_after, retag};
use super::done::Side;

impl Cx<'_> {
    pub(super) fn task_create(&mut self, op: &TaskCreate) -> Result<(), ApiError> {
        let TaskCreate {
            id,
            title,
            folder_id,
            description,
            start,
            start_time,
            start_reminders,
            remind_at,
            due,
            due_after,
            sort_key,
            done,
            done_at,
            assignees,
            tags,
            starred,
        } = op;
        if store::task_id_taken(self.c, *id)? {
            return Err(ApiError::conflict(tr!("事项 ID 已存在")));
        }
        if due.is_some() && due_after.is_some() {
            return Err(both_due());
        }
        if let Some(at) = done_at {
            check_done_at(*at, self.now)?;
            if !done {
                return Err(done_at_error(tr!("新建事项时，仅标为完成的事项可指定完成时间")));
            }
            if due.as_ref().is_some_and(|d| d.repeat.is_some()) {
                return Err(done_at_error(tr!("重复的事项须修改完成记录中的日期")));
            }
        }
        let owner = self.owner_in(*folder_id)?;
        let mut assignees = assignees.clone();
        assignees.sort();
        assignees.dedup();
        check_assignees(&self.space(&owner, *folder_id)?, &assignees)?;
        let sort_key = match sort_key {
            Some(k) => k.clone(),
            None => self.new_task_key(&owner, *folder_id)?,
        };
        let task = Task {
            id: *id,
            number: store::take_task_number(self.c, &owner, *id)?,
            folder_id: *folder_id,
            title: title.clone(),
            description: description.clone(),
            done_at: done.then_some(done_at.unwrap_or(self.now)),
            dropped: false,
            paused: false,
            pause_note: None,
            starred: *starred,
            start: start.clone(),
            start_time: start_time.clone(),
            start_reminders: by_start(start_time.as_ref(), start_reminders)?,
            remind_at: at_times(remind_at),
            due_after: due_after.clone(),
            unlocked_on: None,
            due: due.clone(),
            completions: None,
            sort_key,
            assignees,
            tags: retag(&[], tags, &[]),
            created_at: self.now,
            updated_at: self.now,
            created_by: self.user.to_owned(),
            updated_by: self.user.to_owned(),
            created_via: self.via.clone(),
            updated_via: self.via.clone(),
        };
        self.create_task(task, &owner)
    }

    pub(super) fn task_update(&mut self, op: &TaskUpdate, local: &Now) -> Result<(), ApiError> {
        let TaskUpdate {
            id,
            folder_id,
            title,
            description,
            start,
            start_time,
            start_reminders,
            remind_at,
            due,
            due_after,
            sort_key,
            done,
            done_at,
            today,
            occurrence,
            paused,
            pause_note,
            assign,
            unassign,
            tag,
            untag,
            starred,
        } = op;
        let (before, owner) = self.task(*id)?;
        let mut t = before.clone();
        if let Some(folder_id) = folder_id {
            t.folder_id = *folder_id;
        }
        if let Some(title) = title {
            t.title = title.clone();
        }
        if let Some(description) = description {
            t.description = description.clone();
        }
        if let Some(start) = start {
            // The time goes with the date; a new date keeps it.
            t.start_time = t.start_time.take().filter(|_| start.is_some());
            t.start = start.clone();
        }
        if let Some(time) = start_time {
            t.start_time = time.clone();
        }
        match start_reminders {
            Some(given) => t.start_reminders = by_start(t.start_time.as_ref(), given)?,
            None => t.fit_start_reminders(),
        }
        if let Some(at) = remind_at {
            t.remind_at = at_times(at);
        }
        match (due, due_after) {
            (Some(_), Some(_)) => return Err(both_due()),
            (Some(due), None) => {
                t.due = due.clone();
                t.due_after = None;
                t.unlocked_on = None;
            }
            (None, Some(due_after)) => {
                // Turned to or from counting after the prerequisites, the due date goes: given
                // again when they are done, or now if they are. A due date of its own stays when
                // there was no `due_after` to clear.
                if t.due_after.is_some() != due_after.is_some() {
                    t.unlocked_on = None;
                    t.due = None;
                }
                t.due_after = due_after.clone();
            }
            (None, None) => {}
        }
        if let Some(paused) = paused {
            if *paused && t.done_at.is_some() {
                return Err(ApiError::invalid(tr!("只有待办的事项能暂停"), Some("paused".into())));
            }
            t.paused = *paused;
        }
        if let Some(note) = pause_note {
            if note.is_some() && !t.paused {
                return Err(ApiError::invalid(tr!("只有暂停的事项能写在等什么"), Some("pause_note".into())));
            }
            t.pause_note = note.clone();
        }
        if let Some(k) = sort_key {
            t.sort_key = k.clone();
        } else if t.folder_id != before.folder_id {
            // Moved in with no place given, it goes where a new task there would.
            let target = self.owner_in(t.folder_id)?;
            t.sort_key = self.new_task_key(&target, t.folder_id)?;
        }
        if !assign.is_empty() || !unassign.is_empty() {
            let target = if t.folder_id == before.folder_id { owner.clone() } else { self.owner_in(t.folder_id)? };
            check_assignees(&self.space(&target, t.folder_id)?, assign)?;
            let mut people: BTreeSet<String> = t.assignees.iter().chain(assign).cloned().collect();
            people.retain(|u| !unassign.contains(u));
            t.assignees = people.into_iter().collect();
        }
        if !tag.is_empty() || !untag.is_empty() {
            t.tags = retag(&t.tags, tag, untag);
        }
        if let Some(starred) = starred {
            t.starred = *starred;
        }
        if let Some(at) = done_at {
            check_done_at(*at, self.now)?;
            if t.due.as_ref().is_some_and(|d| d.repeat.is_some()) {
                return Err(done_at_error(tr!("重复的事项须修改完成记录中的日期")));
            }
            if *done == Some(false) || (*done != Some(true) && t.done_at.is_none()) {
                return Err(done_at_error(tr!("仅已结束或标为完成的事项可指定完成时间")));
            }
        }
        let mut record = None;
        // Done from a list behind the task: that time of a repeating one is done already, or
        // gone (docs/api.md#改动).
        let behind = occurrence.as_ref().is_some_and(|o| t.paused || before.past(o));
        // One that doesn't repeat ends, whether paused or not; when a repeating one goes on from is told as it is resumed.
        if *done == Some(true) && t.paused && t.repeats() && occurrence.is_none() {
            return Err(ApiError::invalid(tr!("“{{title}}”已暂停，请先恢复", title = t.title.as_str()), Some("done".into())));
        }
        // Done once given up, it was done after all, ending when it did; not a time of a
        // repeating one a list behind showed, which giving it up ended (docs/api.md#改动).
        if *done == Some(true) && t.dropped && occurrence.is_none() {
            t.dropped = false;
        } else if let Some(done) = done
            && *done != t.done_at.is_some()
            && !(*done && behind)
        {
            t.dropped = false;
            match t.due.as_mut() {
                // Done, a repeating task stays open, due next time; done the last time, it is
                // done (docs/design/repeat.md#重复).
                Some(d) if *done && d.repeat.is_some() => {
                    let today =
                        today.as_ref().ok_or_else(|| ApiError::invalid(tr!("完成重复的事项须提供今天的日期"), Some("today".into())))?;
                    let again = store::next_again(self.c, t.id, &d.date)?;
                    record = Some(Completion { task_id: t.id, due: d.date.clone(), done: today.clone(), again, deleted: false });
                    match d.next(today, local.time.as_ref()) {
                        Some(next) => {
                            // When it can be done from keeps as far before it (docs/design/dates.md#可做时间).
                            if let Some(start) = &t.start {
                                let (date, time) = d.start_then(start, t.start_time.as_ref(), &next);
                                (t.start, t.start_time) = (Some(date), time);
                            }
                            *d = next;
                        }
                        None => {
                            d.repeat = None;
                            t.done_at = Some(self.now);
                        }
                    }
                    let count = t.completions.as_ref().map_or(NonZeroU32::MIN, |c| c.count.saturating_add(1));
                    t.completions = Some(Completions { count, last: today.clone() });
                }
                _ => t.done_at = done.then_some(self.now),
            }
        }
        if let Some(at) = done_at {
            t.done_at = Some(*at);
        }
        self.update_task(before, &owner, t, None)?;
        match record {
            Some(r) => self.record_completion(r),
            None => Ok(()),
        }
    }

    pub(super) fn task_drop(&mut self, id: TaskId) -> Result<(), ApiError> {
        let (before, owner) = self.task(id)?;
        let mut t = before.clone();
        // Done already, it ends given up as it did.
        t.done_at = t.done_at.or(Some(self.now));
        t.dropped = true;
        // Given up for good, it has no next time (docs/design.md#放弃).
        if let Some(d) = &mut t.due {
            d.repeat = None;
        }
        self.update_task(before, &owner, t, None)
    }

    pub(super) fn task_delete(&mut self, id: TaskId) -> Result<(), ApiError> {
        self.task(id)?;
        self.delete_task(id)
    }

    pub(super) fn reminder_handle(&mut self, task: TaskId, at: i64, until: Option<i64>, asked: bool) -> Result<(), ApiError> {
        if until.is_some_and(|until| until <= at || until > MAX_UNTIL) {
            return Err(ApiError::invalid(tr!("推迟到的时刻须晚于提醒的时刻，不晚于 9999 年"), Some("until".into())));
        }
        // Ended, it has none to handle, nor once reopened.
        if self.seen_task(task)?.done_at.is_some() {
            return Ok(());
        }
        let before = store::load_reminder_handle(self.c, self.user, task)?;
        // One asked for still comes once one before it is seen, unless that is the one it was asked for with, as it is
        // called off; and put off, it is still asked for. A notification says neither.
        let (until, asked) = match before.as_ref().filter(|h| h.asked) {
            Some(h) if until.is_none() && h.at != at && h.until > Some(at) => (h.until, true),
            Some(h) if until.is_some() && h.until == Some(at) => (until, true),
            _ => (until, asked && until.is_some()),
        };
        self.put_own(before, ReminderHandle { task, at, until, asked })
    }

    pub(super) fn next_order(&mut self, task: TaskId, sort_key: &SortKey) -> Result<(), ApiError> {
        self.seen_task(task)?;
        let before = store::load_next_order(self.c, self.user, task)?;
        self.put_own(before, NextOrder { task, sort_key: sort_key.clone() })
    }

    /// Where a task made in `folder`, `owner`'s, with no place given goes: before the others as the
    /// user has new tasks, or after them, those made together in the order they are made.
    pub(super) fn new_task_key(&mut self, owner: &str, folder: Option<FolderId>) -> Result<SortKey, ApiError> {
        if store::prefs(self.c, self.user)?.new_tasks.unwrap_or_default() == NewTasks::Bottom {
            return Ok(SortKey::after(store::last_task_key(self.c, owner, folder)?.as_ref()));
        }
        if !self.tops.contains_key(&folder) {
            // As fractional-indexing's generateNKeysBetween(null, first, n) has them, the next one last.
            let n = self.unplaced[&folder];
            let keys = match store::first_task_key(self.c, owner, folder)? {
                Some(first) => successors(Some(SortKey::before(Some(&first))), |k| Some(SortKey::before(Some(k)))).take(n).collect(),
                None => {
                    let mut keys: Vec<_> = successors(Some(SortKey::after(None)), |k| Some(SortKey::after(Some(k)))).take(n).collect();
                    keys.reverse();
                    keys
                }
            };
            self.tops.insert(folder, keys);
        }
        Ok(self.tops.get_mut(&folder).and_then(Vec::pop).expect("one for each counted"))
    }

    pub(super) fn create_task(&mut self, mut t: Task, owner: &str) -> Result<(), ApiError> {
        t.due = due_after(&t).unwrap_or(t.due);
        check_task(&t)?;
        let space = self.space(owner, t.folder_id)?;
        t.assignees.retain(|u| space.shared() && space.edits(u));
        store::insert_task(self.c, owner, &t)?;
        self.push(Effect::Task(Change::Created(Box::new(t))), Side::default(), space.side(), false);
        Ok(())
    }

    /// Changes a task. One moved into or out of a shared folder loses its dependencies on what stays behind, and the
    /// assignees who can't see it now, takes its attachments along for who sees it now, and belongs to the owner of
    /// where it is: numbered anew if that is someone else, or with the number it had there, when that
    /// is `had`, undoing such a move, and still free.
    pub(super) fn update_task(&mut self, before: Task, owner: &str, mut after: Task, had: Option<i64>) -> Result<(), ApiError> {
        after.due = due_after(&after).unwrap_or(after.due);
        // Paused only while it is to do (docs/design.md#暂停), however it came to end, and with a note only while paused.
        after.paused &= after.done_at.is_none();
        after.pause_note = after.pause_note.filter(|_| after.paused);
        if after == before {
            return Ok(());
        }
        check_task(&after)?;
        let from = self.space(owner, before.folder_id)?;
        let (new_owner, to) = if after.folder_id == before.folder_id {
            (owner.to_owned(), from.clone())
        } else {
            let new_owner = self.owner_in(after.folder_id)?;
            let to = self.space(&new_owner, after.folder_id)?;
            let area = |f: Option<FolderId>| f.map_or(Ok(None), |f| self.area(f));
            Self::stays(area(before.folder_id)?, area(after.folder_id)?, "folder_id")?;
            (new_owner, to)
        };
        if to != from {
            for d in store::task_dependencies(self.c, before.id)? {
                self.cut_dependency(d, &from)?;
            }
        }
        after.assignees.retain(|u| to.shared() && to.edits(u));
        if new_owner != owner {
            after.number = self.number(&new_owner, after.id, had)?;
        }
        after.updated_at = self.now;
        after.updated_by = self.user.to_owned();
        after.updated_via = self.via.clone();
        store::update_task(self.c, &new_owner, &after)?;
        let id = after.id;
        let moved_on = before.done_at.is_none() && after.done_at.is_some() || before.turned(&after);
        self.push(Effect::Task(Change::Updated { before: Box::new(before), after: Box::new(after) }), from.side(), to.side(), false);
        // Done, or a time of it done or moved, its reminders seen or put off count no more, nor once it is reopened,
        // nor as the next time's at the same moment (docs/design/dates.md#提醒).
        if moved_on {
            let handles = store::on_task::<ReminderHandle>(self.c, id)?;
            for (owner, h) in &handles {
                store::delete_own(self.c, owner, h)?;
            }
            self.own_gone(handles, &from.side());
        }
        if to != from {
            for a in store::task_attachments(self.c, id)? {
                self.push(Effect::Attachment(Change::Updated { before: a.clone(), after: a }), from.side(), to.side(), true);
            }
            for r in store::task_completions(self.c, id)? {
                self.push(Effect::Completion(Link::Added(r)), from.side(), to.side(), true);
            }
            self.carry_own(store::on_task::<PluginBadge>(self.c, id)?, &from.side(), &to.side());
            self.carry_own(store::on_task::<ReminderHandle>(self.c, id)?, &from.side(), &to.side());
            self.carry_own(store::on_task::<NextOrder>(self.c, id)?, &from.side(), &to.side());
        }
        Ok(())
    }

    /// The number task `id` gets as it goes to `owner`: `had`, the one it had there, undoing the
    /// change that took it away, when `owner` still has it free; otherwise the next one.
    pub(super) fn number(&self, owner: &str, id: TaskId, had: Option<i64>) -> Result<i64, ApiError> {
        match had {
            Some(n) if store::number_free(self.c, owner, n, id)? => Ok(n),
            _ => Ok(store::take_task_number(self.c, owner, id)?),
        }
    }

    pub(super) fn delete_task(&mut self, id: TaskId) -> Result<(), ApiError> {
        let (t, owner) = self.task(id)?;
        let space = self.space(&owner, t.folder_id)?;
        for d in store::task_dependencies(self.c, id)? {
            self.push(Effect::Dependency(Link::Removed(d)), space.side(), Side::default(), false);
        }
        for a in store::task_attachments(self.c, id)? {
            self.delete_attachment(a, space.side())?;
        }
        for r in store::task_completions(self.c, id)? {
            self.push(Effect::Completion(Link::Removed(r)), space.side(), Side::default(), false);
        }
        // Gone with it.
        self.own_gone(store::on_task::<PluginBadge>(self.c, id)?, &space.side());
        self.own_gone(store::on_task::<ReminderHandle>(self.c, id)?, &space.side());
        self.own_gone(store::on_task::<NextOrder>(self.c, id)?, &space.side());
        store::delete_task(self.c, id)?;
        self.push(Effect::Task(Change::Deleted(Box::new(t))), space.side(), Side::default(), false);
        Ok(())
    }
}
