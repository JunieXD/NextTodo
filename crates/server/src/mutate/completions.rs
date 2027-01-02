//! The records of the times a repeating task was done, as the user corrects them.

use nexttodo_core::board::Now;
use nexttodo_core::model::{Completion, Date, RepeatFrom, TaskId};
use nexttodo_core::tr;

use crate::error::ApiError;
use crate::store;

use super::Cx;

impl Cx<'_> {
    pub(super) fn completion_update(&mut self, task_id: TaskId, due: &Date, again: u32, done: &Date, local: &Now) -> Result<(), ApiError> {
        let (before, owner) = self.task(task_id)?;
        let old = store::load_completion(self.c, task_id, due, again)?
            .filter(|r| !r.deleted)
            .ok_or_else(|| ApiError::not_found(tr!("该完成记录不存在")))?;
        super::check_completion_date(done).map_err(|e| ApiError::invalid(e, Some("done".into())))?;
        if done > &local.today {
            return Err(ApiError::invalid(tr!("完成日期不能晚于今天"), Some("done".into())));
        }
        if *done == old.done {
            return Ok(());
        }
        let latest = store::latest_completion(self.c, task_id)?.as_ref() == Some(&old);
        let space = self.space(&owner, before.folder_id)?;
        let new = Completion { done: done.clone(), ..old.clone() };
        self.delete_completion(old, &space)?;
        self.record_completion(new)?;
        let mut t = before.clone();
        if let Some(c) = &mut t.completions {
            c.last = store::latest_completion(self.c, task_id)?.expect("just recorded").done;
        }
        if latest
            && let Some(d) = &mut t.due
            && let Some(r) = &d.repeat
            && r.from == RepeatFrom::Done
            // By the clock, it went on from a time of day, which the record doesn't keep.
            && !d.by_clock()
        {
            let date = if let Some(next) = r.next_day(due, done) {
                next
            } else {
                d.repeat = None;
                t.done_at = Some(self.now);
                due.clone()
            };
            t.start = t.start.as_ref().map(|s| s.shifted(&d.date, &date));
            d.move_to(date);
        }
        self.update_task(before, &owner, t, None)
    }

    pub(super) fn set_deleted(&mut self, task_id: TaskId, due: &Date, again: u32, deleted: bool) -> Result<(), ApiError> {
        let (before, owner) = self.task(task_id)?;
        let old = store::load_completion(self.c, task_id, due, again)?.ok_or_else(|| ApiError::not_found(tr!("该完成记录不存在")))?;
        if old.deleted == deleted {
            return Ok(());
        }
        // The record alone: how often the task was done stays as doing it and undoing that left it, which
        // undoing goes by; what is shown leaves deleted records out (`Board::completions_of`).
        let space = self.space(&owner, before.folder_id)?;
        self.delete_completion(old.clone(), &space)?;
        self.record_completion(Completion { deleted, ..old })
    }

    pub(super) fn completion_undo(&mut self, task_id: TaskId) -> Result<(), ApiError> {
        let (t, _) = self.task(task_id)?;
        let id =
            self.completed_at(&t)?.ok_or_else(|| ApiError::conflict(tr!("“{{title}}”没有能撤销的那次完成", title = t.title.as_str())))?;
        self.done.undid.push(id);
        self.undo(id)
    }
}
