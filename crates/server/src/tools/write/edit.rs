//! A task's fields changed.

use nexttodo_core::board::Board;
use nexttodo_core::calendar::ending_record;
use nexttodo_core::model::{
    Date, DefaultReminders, Description, Due, DueAfter, DueFrom, Misfit, Remind, RemindAt, Repeat, RepeatFrom, Tag, Task, TaskId, Time,
    Title, follow,
};
use nexttodo_core::ops::{Op, TaskUpdate};
use nexttodo_core::tr;

use super::tasks::each;
use super::{Write, WriteCx, people};
use crate::error::ApiError;
use crate::mutate;
use crate::reminders::Local;
use crate::tools::args::{EditArgs, Replace};
use crate::tools::dates::{
    DueWhen, RepeatGiven, due, due_after, lunar_days, no_span, on_days, others, repeat, repeating_after, when, when_due,
};
use crate::tools::text;
use crate::tools::typed::{Monthly, PeriodText, RepeatText};

pub fn edit(w: &WriteCx, a: EditArgs) -> Result<Write, ApiError> {
    if a.tasks.len() > 1 {
        let alone = [
            ("title", a.title.is_some()),
            ("description", a.description.is_some()),
            ("replace", !a.replace.is_empty()),
            ("append", a.append.is_some()),
            ("due", a.due.is_some()),
            ("due_after", a.due_after.is_some()),
            ("repeat", a.repeat.is_some()),
            ("repeat_from", a.repeat_from.is_some()),
            ("repeat_until", a.repeat_until.is_some()),
            ("this_time", a.this_time),
            ("done_at", a.done_at.is_some()),
        ];
        if let Some((field, _)) = alone.iter().find(|(_, given)| *given) {
            return Err(ApiError::invalid(
                tr!("{{field}} 只能一项一项改；几项一起改到同一天用 reschedule", field = field),
                Some((*field).into()),
            ));
        }
    }
    let mut ops = Vec::new();
    for (_, t) in each(w, &a.tasks)? {
        ops.extend(edit_one(w, t, a.clone())?);
    }
    Ok(ops.into())
}

fn edit_one(w: &WriteCx, t: &Task, a: EditArgs) -> Result<Vec<Op>, ApiError> {
    let mut completion = None;
    let mut done_at = None;
    let record = a.record.as_ref();
    if record.is_some() && a.done_at.is_none() {
        return Err(ApiError::invalid(tr!("record 须与 done_at 一起指定"), Some("record".into())));
    }
    if let Some(at) = &a.done_at {
        let b = w.board;
        let latest = |due: Option<&Date>| {
            b.completions()
                .iter()
                .filter(|r| r.task_id == t.id && !r.deleted && due.is_none_or(|due| &r.due == due))
                .max_by(|a, b| (&a.done, &a.due, a.again).cmp(&(&b.done, &b.due, b.again)))
        };
        // The record of the time that ended the task, while it ended that day: it and the done time change together, as in
        // the app; an ended task without one, its done time alone.
        let zone = Local::of_or_utc(b, w.now);
        let ended = ending_record(b, t).filter(|r| t.done_at.is_some_and(|ms| zone.day(ms) == r.done));
        let changed = match record {
            Some(due) => {
                Some(latest(Some(due)).ok_or_else(|| ApiError::not_found(tr!("该事项没有截止 {{due}} 的完成记录", due = due.as_str())))?)
            }
            None if t.due.as_ref().is_some_and(|d| d.repeat.is_some()) => {
                Some(latest(None).ok_or_else(|| ApiError::not_found(tr!("该事项无完成记录")))?)
            }
            None if t.done_at.is_some() => ended,
            None => return Err(ApiError::invalid(tr!("只能修改已结束事项的完成时间或重复事项的完成记录"), Some("done_at".into()))),
        };
        if let Some(r) = changed {
            completion = Some(Op::CompletionUpdate { task_id: t.id, due: r.due.clone(), again: r.again, done: at.date.clone() });
        }
        if t.done_at.is_some() && changed == ended {
            done_at = Some(at.at(&zone, w.now, t.done_at).map_err(|message| ApiError::invalid(message, Some("done_at".into())))?);
        }
    }
    let starred = a.starred;
    let Edit { id, title, description, start, start_reminders, remind_at, due, due_after, assign, unassign, tag, untag } =
        edit_fields(w.board, t, a, w.board.prefs().reminders.as_ref())?;
    // A start date given without a time starts at the start of its day; cleared, its time goes too.
    let (start, start_time) = match start {
        None => (None, None),
        Some(None) => (Some(None), None),
        Some(Some((date, time))) => (Some(Some(date)), Some(time)),
    };
    let op = Op::TaskUpdate(TaskUpdate {
        title,
        description,
        start,
        start_time,
        start_reminders,
        remind_at,
        due,
        due_after,
        done_at,
        assign,
        unassign,
        tag,
        untag,
        starred,
        ..TaskUpdate::of(id)
    });
    Ok(std::iter::once(op).chain(completion).collect())
}

/// The fields `edit` sets on a task, the due date in full; `None` where it leaves one as it is; and
/// who is to do it as well or no longer, by user id.
pub(crate) struct Edit {
    pub id: TaskId,
    pub title: Option<Title>,
    pub description: Option<Description>,
    pub start: Option<Option<(Date, Option<Time>)>>,
    pub start_reminders: Option<Vec<Remind>>,
    pub remind_at: Option<Vec<RemindAt>>,
    pub due: Option<Option<Due>>,
    pub due_after: Option<Option<DueAfter>>,
    pub assign: Vec<String>,
    pub unassign: Vec<String>,
    pub tag: Vec<Tag>,
    pub untag: Vec<Tag>,
}

/// What `edit` changes in task `t`: also what AI tidying suggests changing in a task. Reminders not given
/// follow the due date and the start, by `defaults` (docs/design/dates.md#提醒).
pub(crate) fn edit_fields(b: &Board, t: &Task, a: EditArgs, defaults: Option<&DefaultReminders>) -> Result<Edit, ApiError> {
    let revising = !a.replace.is_empty() || a.append.is_some();
    let changes_repeat = a.repeat.is_some() || a.repeat_from.is_some() || a.repeat_until.is_some();
    if a.title.is_none()
        && a.description.is_none()
        && !revising
        && a.start.is_none()
        && a.due.is_none()
        && a.due_after.is_none()
        && a.remind.is_none()
        && !changes_repeat
        && a.assign.is_empty()
        && a.unassign.is_empty()
        && a.tag.is_empty()
        && a.untag.is_empty()
        && a.starred.is_none()
        && a.done_at.is_none()
    {
        return Err(ApiError::invalid(tr!("未指定要修改的内容"), None));
    }
    if a.description.is_some() && revising {
        return Err(ApiError::invalid(tr!("description 是整段替换，不能与 replace、append 同时指定"), Some("description".into())));
    }
    let description = if revising { Some(revise(t.description.as_str(), a.replace, a.append)?) } else { a.description };
    let start = a.start.map(|s| s.map(|s| when(s, b.now(), None, "start")).transpose()).transpose()?;
    let said = a.due.as_ref().and_then(|d| d.as_ref()?.due.lunar_day());
    // One due some days after its prerequisites has the date they gave it as its due date, not its own.
    let current = t.due.as_ref().filter(|_| t.due_after.is_none());
    let days = match &a.repeat {
        Some(Some(RepeatText { every, period: PeriodText::Is(period) })) => lunar_days(*every, period),
        Some(_) => None,
        None => current.and_then(|c| c.repeat.as_ref()).and_then(|r| lunar_days(r.every, &r.period)),
    };
    let (starts, start_time) = match &start {
        Some(start) => (start.as_ref().map(|(date, _)| date), start.as_ref().and_then(|(_, time)| time.as_ref())),
        None => (t.start.as_ref(), t.start_time.as_ref()),
    };
    let monthly = days.map(|days| Monthly { days, start: starts });
    let due_at = a.due.map(|d| d.map(|d| when_due(d, b.now(), monthly)).transpose()).transpose()?;
    let by_due = current.and_then(|c| c.repeat.as_ref()).is_some_and(|r| r.from == RepeatFrom::Due);
    if a.this_time && !(matches!(due_at, Some(Some(_))) && by_due && !changes_repeat) {
        return Err(ApiError::invalid(
            tr!("this_time 仅用于修改按截止日期重复的事项的截止日期，不能同时修改重复"),
            Some("this_time".into()),
        ));
    }
    let current_reminders = t.reminders();
    let current_from = current.and_then(|c| c.from.as_ref());
    // `Some(None)` stops it repeating.
    let new_repeat = if changes_repeat {
        let date = match &due_at {
            Some(at) => at.as_ref().map(|d| (&d.date, said)),
            None => current.map(|c| (&c.date, None)),
        };
        // A repeat by days off given again goes by the region the task has kept, as the settings were when it was set.
        let kept = current.and_then(|c| c.repeat.as_ref()).and_then(|r| r.period.region());
        let given = RepeatGiven {
            rule: a.repeat.flatten(),
            from: a.repeat_from,
            until: a.repeat_until,
            region: kept.unwrap_or_else(|| b.prefs().region()),
            today: b.now().today.clone(),
        };
        Some(repeat(given, date)?)
    } else {
        None
    };
    // The repeat as it is, given again, is no change: this time stays where it was moved to.
    let rule = current.and_then(|c| c.repeat.clone()).map(|r| Repeat { moved_from: None, ..r });
    let new_repeat = new_repeat.filter(|r| *r != rule);
    // A rule changed starts on one of its days; one with only its end or what it counts from changed stays.
    let new_rule = match &new_repeat {
        Some(Some(r)) if rule.as_ref().is_none_or(|c| (c.every, &c.period) != (r.every, &r.period)) => Some(r),
        _ => None,
    };
    // By the clock it is due at a time of day, and its span starts at one, whether what is given or there has one or not (`DueWhen::on_rule`).
    // One due some days after its prerequisites gets no date here: it can't repeat, as is said below.
    let relative = t.due_after.is_some() || a.due_after.is_some();
    let due_at = match new_rule.filter(|r| r.minutes().is_some()) {
        Some(r) => match due_at {
            None if !relative && current.is_none_or(|c| c.time().is_none()) => {
                let date = current.map_or_else(|| b.now().today.clone(), |c| c.date.clone());
                let from = current_from.map(|f| (f.date.clone(), f.time().cloned()));
                Some(Some(DueWhen { date, time: None, from }.on_rule(r, b.now())))
            }
            due_at => due_at.map(|d| d.map(|d| d.on_rule(r, b.now()))),
        },
        None => due_at,
    };
    // `Some(empty)` clears them, all four kinds; of the due date's and its span's, the next lines.
    let given = a.remind.map(Option::unwrap_or_default);
    let (start_reminders, remind_at) = match given.as_ref() {
        Some(r) => {
            let (by_start, at) = others(r.start.clone(), r.at.clone(), starts.map(|s| (s, start_time)), b.now())?;
            ((by_start != t.start_reminders).then_some(by_start), (at != t.remind_at).then_some(at))
        }
        None => {
            let was = t.start.as_ref().map(|_| t.start_time.is_some());
            let now = starts.map(|_| start_time.is_some());
            let given = |timed| defaults.map_or_else(Vec::new, |d| d.for_start(timed));
            let kept = current_reminders.len() + current_from.map_or(0, |f| f.reminders().len()) + t.remind_at.len();
            let by_start = follow(&t.start_reminders, was, now, given, kept);
            let by_start = others(by_start, Vec::new(), starts.map(|s| (s, start_time)), b.now())?.0;
            ((by_start != t.start_reminders).then_some(by_start), None)
        }
    };
    let others_than_dates = start_reminders.as_ref().unwrap_or(&t.start_reminders).len() + remind_at.as_ref().unwrap_or(&t.remind_at).len();
    // By the start of the span, as given, or following it as `due` gives it.
    let by_from = match (given.as_ref(), &due_at) {
        (Some(r), _) => r.from.clone(),
        (None, due_at) => {
            let span = |f: Option<&Option<Time>>| f.map(Option::is_some);
            let now = match due_at {
                Some(d) => span(d.as_ref().and_then(|d| d.from.as_ref()).map(|(_, time)| time)),
                None => current_from.map(|f| f.at.is_some()),
            };
            let given = |timed| defaults.map_or_else(Vec::new, |d| d.for_from(timed));
            let current = current_from.map_or_else(Vec::new, |f| f.reminders());
            follow(&current, current_from.map(|f| f.at.is_some()), now, given, current_reminders.len() + others_than_dates)
        }
    };
    // By the due date, as it was: also one still to come after the prerequisites.
    let was_due = t.due_after.as_ref().map(|a| a.at.is_some()).or_else(|| current.map(|c| c.at.is_some()));
    let others_than_due = others_than_dates + by_from.len();
    let follow_due = |timed: bool| {
        follow(&current_reminders, was_due, Some(timed), |timed| defaults.map_or_else(Vec::new, |d| d.for_due(timed)), others_than_due)
    };
    let from_given = given.as_ref().is_some_and(|r| !r.from.is_empty());
    let remind = given.map(|r| r.due);
    // Some days after the prerequisites, as given, or as it is with other reminders.
    let after = match (a.due_after, &t.due_after) {
        (Some(_), _) if due_at.is_some() => return Err(mutate::both_due()),
        (Some(after), _) => Some(after.map(|a| (a.days, a.time))),
        (None, Some(cur)) if due_at.is_none() && (remind.is_some() || changes_repeat) => {
            Some(Some((cur.days, cur.at.as_ref().map(|at| at.time.clone()))))
        }
        _ => None,
    };
    if let Some(after) = after {
        if matches!(new_repeat, Some(Some(_))) {
            return Err(repeating_after());
        }
        if from_given {
            return Err(no_span());
        }
        let due_after = match after {
            None if remind.as_ref().is_some_and(|r| !r.is_empty()) => {
                return Err(ApiError::invalid(tr!("清除截止时间时不能同时设置提醒"), Some("remind".into())));
            }
            None => None,
            Some((days, time)) => {
                let remind = remind.unwrap_or_else(|| follow_due(time.is_some()));
                Some(due_after(days, time, remind)?)
            }
        };
        return Ok(Edit {
            id: t.id,
            title: a.title,
            description,
            start,
            start_reminders,
            remind_at,
            due: None,
            due_after: (due_after != t.due_after).then_some(due_after),
            assign: people(b, &a.assign)?,
            unassign: people(b, &a.unassign)?,
            tag: a.tag,
            untag: a.untag,
        });
    }
    let new_due = match (due_at, remind) {
        (None, None) if new_repeat.is_none() => None,
        (Some(None), remind) => {
            if remind.is_some_and(|r| !r.is_empty()) || !by_from.is_empty() {
                return Err(ApiError::invalid(tr!("清除截止时间时不能同时设置提醒"), Some("remind".into())));
            }
            if matches!(new_repeat, Some(Some(_))) {
                return Err(ApiError::invalid(tr!("清除截止时间时不能同时设置重复"), Some("repeat".into())));
            }
            Some(None)
        }
        (Some(Some(when)), remind) => {
            let when = match new_rule {
                Some(r) => when.on_rule(r, b.now()),
                None => when,
            };
            // Moving the deadline keeps the repeat; the reminders follow it.
            let remind = remind.unwrap_or_else(|| follow_due(when.time.is_some()));
            let date = &when.date;
            // Moved this time only, it keeps the day it was due before; to another day for good, it
            // repeats from that (docs/design/repeat.md#重复).
            let repeat = new_repeat.unwrap_or_else(|| {
                let c = current?;
                let mut r = c.repeat.clone()?;
                if *date != c.date {
                    r.moved_from = Some(c.usual().clone()).filter(|usual| a.this_time && usual != date);
                }
                Some(r)
            });
            Some(due(Some(when), remind, by_from, repeat)?)
        }
        (None, remind) => match current {
            Some(c) => {
                let time = c.at.as_ref().map(|at| at.time.clone());
                let date = new_rule.map_or_else(|| c.date.clone(), |r| r.first_from(&c.date));
                // The date as it is, only a new reminder or repeat can be wrong: the one before it
                // repeats no more, one by the lunar calendar can't go from it, or the reminder.
                let field = match new_repeat.as_ref().and_then(|r| r.as_ref()?.misfit(&date, time.as_ref())) {
                    Some(Misfit::Late) => "repeat_until",
                    Some(Misfit::OffTable | Misfit::Untimed) => "repeat",
                    None => "remind",
                };
                let remind = remind.map(|r| on_days(r, time.is_some()));
                let repeat = new_repeat.unwrap_or(c.repeat.clone());
                let from = match &c.from {
                    Some(f) => Some(
                        DueFrom::new(f.date.shifted(&c.date, &date), f.time().cloned(), on_days(by_from, time.is_some()))
                            .map_err(|m| ApiError::invalid(m, Some("remind".into())))?,
                    ),
                    None if by_from.is_empty() => None,
                    None => return Err(no_span()),
                };
                let new = Due::new(date, time, remind.unwrap_or(current_reminders), repeat, from)
                    .map_err(|m| ApiError::invalid(m, Some(field.into())))?;
                // Clearing a reminder there isn't changes nothing.
                (Some(&new) != current).then_some(Some(new))
            }
            None if remind.as_ref().is_some_and(|r| !r.is_empty()) || !by_from.is_empty() => {
                return Err(ApiError::invalid(tr!("该事项未设截止时间，无法设置提醒"), Some("remind".into())));
            }
            None if matches!(new_repeat, Some(Some(_))) => {
                return Err(ApiError::invalid(tr!("该事项未设截止时间，无法设置重复"), Some("repeat".into())));
            }
            // Without a due date there is no reminder or repeat, so clearing them changes nothing.
            None => None,
        },
    };
    Ok(Edit {
        id: t.id,
        title: a.title,
        description,
        start,
        start_reminders,
        remind_at,
        due: new_due,
        due_after: None,
        assign: people(b, &a.assign)?,
        unassign: people(b, &a.unassign)?,
        tag: a.tag,
        untag: a.untag,
    })
}

/// The description as it is now with each `old` replaced by its `new` in turn, then `append` on a
/// line of its own at the end: only the part an agent changes, so that what someone else changed
/// meanwhile elsewhere in it stays.
fn revise(current: &str, replace: Vec<Replace>, append: Option<String>) -> Result<Description, ApiError> {
    let mut revised = current.to_owned();
    for Replace { old, new } in replace {
        let Some(first) = old.chars().next() else {
            return Err(ApiError::invalid(tr!("replace 的 old 不能为空"), Some("replace".into())));
        };
        let Some(at) = revised.find(&old) else {
            return Err(ApiError::conflict(tr!("描述中不含“{{text}}”，可能已被修改，请先 show 再修改", text = text::excerpt(&old, 30))));
        };
        // Also where it overlaps itself, as "aa" twice in "aaa".
        if revised[at + first.len_utf8()..].contains(&old) {
            return Err(ApiError::invalid(
                tr!("描述中不止一处“{{text}}”，请多带一些上下文，使其仅出现一次", text = text::excerpt(&old, 30)),
                Some("replace".into()),
            ));
        }
        revised.replace_range(at..at + old.len(), &new);
    }
    if let Some(more) = append {
        if more.trim().is_empty() {
            return Err(ApiError::invalid(tr!("append 不能为空"), Some("append".into())));
        }
        if !revised.is_empty() && !revised.ends_with('\n') {
            revised.push('\n');
        }
        revised.push_str(&more);
    }
    Description::try_from(revised).map_err(|m| ApiError::invalid(m, Some("description".into())))
}
