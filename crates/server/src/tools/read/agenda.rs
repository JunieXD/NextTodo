//! Tasks by day: what is due, and what was done.

use std::collections::BTreeMap;

use nexttodo_core::board::Board;
use nexttodo_core::calendar::{self, DoneOn};
use nexttodo_core::filter;
use nexttodo_core::holidays::Holiday;
use nexttodo_core::model::{BuiltIn, Completion, Date, Due, Enabled, Task, WeekStart};
use nexttodo_core::recap;
use nexttodo_core::tr;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{Value, json};

use super::{asked_of_days, badges_view, title_badges};
use crate::error::ApiError;
use crate::reminders::Local;
use crate::store;
use crate::tools::args::{AgendaArgs, RecapArgs};
use crate::tools::text::{self, task_line, task_view};
use crate::tools::{Cx, Output};

/// How many days `agenda` lists, unless told otherwise.
const AGENDA_DAYS: u32 = 7;

/// A day's festival, solar term, and whether it is a day off or a made-up working day where the user
/// has them marked, with the name of the region's holiday (docs/design/repeat.md#其他地区), whatever
/// the folders asked for.
#[derive(Serialize)]
struct Mark {
    date: Date,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    festival: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    term: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    holiday: Option<Holiday>,
}

pub fn agenda(c: &Connection, cx: &Cx, a: AgendaArgs) -> Result<Output, ApiError> {
    let days = match a.days.unwrap_or(AGENDA_DAYS) {
        // The “月历” widget's four months, each of six weeks (docs/android/widgets.md#月历).
        n @ 1..=140 => n,
        _ => return Err(ApiError::invalid(tr!("days 须在 1 到 140 之间"), Some("days".into()))),
    };
    let snap = if a.done { store::shown(c, cx.user)? } else { store::open(c, cx.user)? };
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let badges = title_badges(&snap, &a.plugins);
    let picks = asked_of_days(&snap, &b, a.asked())?;
    let listed = filter::passes(&b, &picks, &snap.plugin_badges, false);
    let today = &b.now().today;
    let from = a.from.clone().unwrap_or_else(|| today.clone());
    let mut agenda = calendar::agenda(&b, &from, days);
    agenda.overdue.retain(|t| listed(t));
    for list in agenda.days.values_mut() {
        list.retain(|d| listed(d.task));
    }
    agenda.days.retain(|_, list| !list.is_empty());
    let mut ended = if a.done { calendar::ended_between(&b, &from, &from.plus(days - 1)) } else { BTreeMap::new() };
    for list in ended.values_mut() {
        list.retain(|d| listed(d.task));
    }
    ended.retain(|_, list| !list.is_empty());
    // A later time, due `on`, is not one to do yet: what holds up the time now says nothing of it. It is
    // said as it will be due, its span moved with it, apart from another time on the same day.
    let line = |t: &Task, later: Option<&Date>| match later {
        Some(on) => {
            let mut moved = t.clone();
            if let Some(d) = &mut moved.due {
                d.moved_on(on.clone());
            }
            format!("  {} · {}", task_line(&b, &moved, t.folder_id.is_some(), false, None), tr!("之后的一次"))
        }
        None => format!("  {}", task_line(&b, t, t.folder_id.is_some(), true, None)),
    };
    // A time of a repeating one done, as that time was: due then and done, whatever the task is now.
    let time_done = |t: &Task, r: &Completion| {
        let mut was =
            Task { done_at: Some(cx.now), dropped: false, start: None, start_time: None, start_reminders: Vec::new(), ..t.clone() };
        match &mut was.due {
            Some(due) => *due = due.recorded(r.due.clone()),
            none => *none = Some(Due { date: r.due.clone(), at: None, remind_on: Vec::new(), repeat: None, from: None }),
        }
        was
    };
    let done_line = |d: &DoneOn| match d.record {
        Some(r) => format!("{} · {}", line(&time_done(d.task, r), None), tr!("这一次 {{date}} 完成", date = r.done.as_str())),
        None => line(d.task, None),
    };
    // The days asked for, which stop at the last date there is.
    let mut dates: Vec<Date> = (0..days).map(|i| from.plus(i)).collect();
    dates.dedup();
    let region = (b.built_in(BuiltIn::Holidays) != Enabled::OFF).then(|| b.prefs().region());
    let marks: Vec<Mark> = dates
        .iter()
        .cloned()
        .map(|date| {
            let name = region.and_then(|r| date.holiday_name(r));
            Mark {
                name,
                festival: date.festival().filter(|f| Some(f.as_str()) != name),
                term: date.solar_term(),
                holiday: region.and_then(|r| date.holiday_in(r)),
                date,
            }
        })
        .filter(|m| m.festival.is_some() || m.term.is_some() || m.holiday.is_some())
        .collect();
    let mut lines = Vec::new();
    if agenda.overdue.is_empty() && agenda.days.is_empty() && ended.is_empty() {
        lines.push(match (a.folders.is_some() || a.direct, from == *today) {
            (false, true) => tr!("今天起 {{count}} 天内无截止的事项，也无逾期的事项。", count = days),
            (false, false) => tr!("{{from}} 起 {{count}} 天内无截止的事项，也无逾期的事项。", count = days, from = from.as_str()),
            (true, true) => tr!("这些文件夹中今天起 {{count}} 天内无截止的事项，也无逾期的事项。", count = days),
            (true, false) => {
                tr!("这些文件夹中{{from}} 起 {{count}} 天内无截止的事项，也无逾期的事项。", count = days, from = from.as_str())
            }
        });
    }
    if !agenda.overdue.is_empty() {
        lines.push(tr!("已逾期："));
        lines.extend(agenda.overdue.iter().map(|t| line(t, None)));
    }
    for date in &dates {
        let (list, done) = (agenda.days.get(date), ended.get(date));
        let mark = marks.iter().find(|m| m.date == *date);
        if list.is_none() && done.is_none() && mark.is_none() {
            continue;
        }
        let when = match date.days_after(today) {
            -1 => Some(tr!("昨天")),
            0 => Some(tr!("今天")),
            1 => Some(tr!("明天")),
            _ => None,
        };
        let holiday = mark.and_then(|m| m.holiday).map(|h| if h == Holiday::Off { tr!("放假") } else { tr!("补班") });
        let notes: Vec<String> = [
            when,
            mark.and_then(|m| m.name).map(str::to_owned),
            mark.and_then(|m| m.festival.clone()),
            mark.and_then(|m| m.term.clone()),
            holiday,
        ]
        .into_iter()
        .flatten()
        .collect();
        let head = if notes.is_empty() {
            date.as_str().to_owned()
        } else {
            tr!("{{v1}}（{{v2}}）", v1 = date.as_str(), v2 = notes.join(&tr!("，")))
        };
        lines.push(if list.is_some() || done.is_some() { tr!("{{v1}}：", v1 = head) } else { head });
        lines.extend(list.into_iter().flatten().map(|d| line(d.task, d.later.then_some(&d.due))));
        lines.extend(done.into_iter().flatten().map(done_line));
    }
    let text = lines.join("\n");
    // Of a shared folder's, one someone else is to do, or in one the user can only view, a plugin's too.
    let task_view = |b: &Board, t: &Task, later: Option<&Date>| {
        let mut v = task_view(b, t);
        if !b.mine(t) {
            v["mine"] = false.into();
        }
        if !b.editable(t.folder_id) {
            v["editable"] = false.into();
        }
        if let Some(g) = badges.get(&t.id) {
            v["badges"] = badges_view(g, later.or(t.due.as_ref().map(|d| &d.date)));
        }
        v
    };
    // A later time, due `on`: when it can be done from and its span's start, moved on with its due as
    // completing would move them.
    let view = |t: &Task, on: Option<&Date>| {
        let mut v = task_view(&b, t, on);
        if let (Some(date), Some(due)) = (on, &t.due) {
            v["later"] = true.into();
            v["later_due"] = json!(date);
            if let Some(start) = &t.start {
                v["later_start"] = json!(due.next_start(start, t.start_time.as_ref(), date));
            }
            if let Some(f) = &due.from {
                v["later_from"] = json!({ "date": f.date.shifted(&due.date, date) });
                if let Some(time) = f.time() {
                    v["later_from"]["time"] = json!(time);
                }
            }
        }
        v
    };
    let overdue: Vec<Value> = agenda.overdue.iter().map(|t| view(t, None)).collect();
    let done_view = |d: &DoneOn| match d.record {
        Some(r) => {
            let mut v = task_view(&b, &time_done(d.task, r), None);
            // The day is all that is known of when.
            v.as_object_mut().expect("a task's data").remove("done_at");
            v["done_on"] = json!(r.done);
            v
        }
        None => task_view(&b, d.task, None),
    };
    let days: Vec<Value> = dates
        .iter()
        .filter(|date| agenda.days.contains_key(*date) || ended.contains_key(*date))
        .map(|date| {
            let mut day = json!({ "date": date, "tasks": agenda.days.get(date).into_iter().flatten().map(|d| view(d.task, d.later.then_some(&d.due))).collect::<Vec<_>>() });
            if let Some(done) = ended.get(date) {
                day["done"] = done.iter().map(done_view).collect();
            }
            day
        })
        .collect();
    let mut data = json!({ "overdue": overdue, "days": days, "marks": marks });
    if !a.plugins.is_empty() {
        // Each day's of the first plugin that marks it.
        let mut by_day = BTreeMap::new();
        for p in a.plugins.iter().rev() {
            for m in snap.plugin_marks.iter().filter(|m| m.plugin == *p && dates.contains(&m.day)) {
                by_day.insert(&m.day, json!({ "date": m.day, "plugin": m.plugin, "text": m.text, "color": m.color }));
            }
        }
        data["plugin_marks"] = by_day.into_values().collect();
    }
    Ok(Output { text, data })
}

pub fn recap(c: &Connection, cx: &Cx, a: RecapArgs) -> Result<Output, ApiError> {
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let picks = asked_of_days(&snap, &b, a.asked())?;
    let passes = filter::passes(&b, &picks, &snap.plugin_badges, false);
    let today = b.now().today.clone();
    let sunday = b.prefs().week_start == Some(WeekStart::Sunday);
    let first_of_week = |d: &Date| d.minus((d.weekday() + u32::from(sunday)) % 7);
    let from = a.from.clone().unwrap_or_else(|| first_of_week(&today));
    let to = a.to.clone().unwrap_or_else(|| if a.todo { first_of_week((&today).max(&from)).plus(6) } else { today });
    match to.days_after(&from) {
        ..0 => return Err(ApiError::invalid(tr!("to 不能早于 from"), Some("to".into()))),
        recap::RECAP_DAYS.. => return Err(ApiError::invalid(tr!("from 到 to 不能超过 366 天"), Some("to".into()))),
        _ => {}
    }
    let zone = Local::of_or_utc(&b, cx.now);
    let got = recap::recap(&b, &from, &to, |ms| zone.day(ms), &passes);
    let todo = if a.todo { recap::planned(&b, &from, &to, &passes) } else { Vec::new() };
    let described = |t: &Task| -> Vec<String> {
        let lines = t.description.as_str().lines().filter(|l| a.descriptions && !l.trim().is_empty());
        lines.map(|l| format!("    {l}")).collect()
    };
    let view = |t: &Task| {
        let mut v = task_view(&b, t);
        if a.descriptions {
            v["description"] = json!(t.description);
        }
        v
    };
    let mut lines = vec![tr!("{{from}} 至 {{to}}", from = from.as_str(), to = to.as_str())];
    if got.done.is_empty() && got.overdue.is_empty() && todo.is_empty() {
        lines.push(if a.todo {
            tr!("这段时间没有完成的事项，也没有逾期的和待办。")
        } else {
            tr!("这段时间没有完成的事项，也没有逾期的。")
        });
    }
    if !got.done.is_empty() {
        lines.push(String::new());
        lines.push(tr!("完成 {{count}} 项", count = got.done.len()));
        let mut folder = None;
        for d in &got.done {
            if folder != Some(d.task.folder_id) {
                folder = Some(d.task.folder_id);
                lines.push(b.path(d.task.folder_id));
            }
            let when = if d.count == 1 {
                tr!("{{date}} 完成", date = d.last.as_str())
            } else {
                tr!("完成 {{count}} 次，最近 {{date}}", count = d.count, date = d.last.as_str())
            };
            lines.push(format!("  {} {} · {when}", b.label(d.task), text::titled(d.task)));
            lines.extend(described(d.task));
        }
    }
    if !got.overdue.is_empty() {
        lines.push(String::new());
        lines.push(tr!("已逾期 {{count}} 项", count = got.overdue.len()));
        for t in &got.overdue {
            lines.push(format!("  {}", task_line(&b, t, t.folder_id.is_some(), false, None)));
            lines.extend(described(t));
        }
    }
    if !todo.is_empty() {
        lines.push(String::new());
        lines.push(tr!("待办 {{count}} 项", count = todo.len()));
        let mut folder = None;
        for p in &todo {
            if folder != Some(p.task.folder_id) {
                folder = Some(p.task.folder_id);
                lines.push(b.path(p.task.folder_id));
            }
            // As the first of them is due, the time now being overdue already.
            let mut at = p.task.clone();
            if let Some(due) = at.due.as_mut().filter(|due| due.date != p.first) {
                due.moved_on(p.first.clone());
            }
            let times = if p.count > 1 { format!(" · {}", tr!("{{count}} 次", count = p.count)) } else { String::new() };
            lines.push(format!("  {}{times}", task_line(&b, &at, false, false, None)));
            lines.extend(described(p.task));
        }
    }
    let done: Vec<Value> = got
        .done
        .iter()
        .map(|d| {
            let mut v = view(d.task);
            v["times"] = d.count.into();
            v["last_done"] = d.last.as_str().into();
            v
        })
        .collect();
    let overdue: Vec<Value> = got.overdue.iter().map(|t| view(t)).collect();
    let mut data = json!({ "from": from, "to": to, "done": done, "overdue": overdue });
    if a.todo {
        data["todo"] = todo
            .iter()
            .map(|p| {
                let mut v = view(p.task);
                v["times"] = p.count.into();
                v["first_due"] = p.first.as_str().into();
                v
            })
            .collect();
    }
    Ok(Output { text: lines.join("\n"), data })
}
