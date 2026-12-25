//! A recap's report (docs/ai.md#回顾总结): what the user did over some days, put to their model as JSON with
//! what can be counted already counted, and the report, the Markdown it answers.

use std::collections::{BTreeMap, HashMap, HashSet};

use nexttodo_core::board::{Board, Snapshot};
use nexttodo_core::filter;
use nexttodo_core::i18n::{self, weekday_of};
use nexttodo_core::model::{AiJob, BadgeText, Completion, Date, FolderId, Language, Picks, PluginId, Show, Tag, Task, TaskId, Time};
use nexttodo_core::recap::{self, past_due};
use nexttodo_core::tr;
use serde_json::{Map, Value, json};

use super::asked;
use super::llm::Prompt;
use super::organize::unthought;
use crate::reminders::Local;
use crate::tools::text;

/// Chosen by having a real model write on made-up weeks, and reading what it wrote (docs/ai.md#回顾总结).
pub const SYSTEM: &str = r#"你是待办应用里的回顾助手：按用户的要求，把他一段时间里的待办写成一份回顾报告。输入是一个 JSON 对象：

- `request`：用户的要求，空的时候按下面的默认写法写；`language`：报告用的语言；`now`：现在的本地时间；`period`：回顾的时间段，`from` 到 `to`（都含），共 `days` 天；`filter`：只看了哪些文件夹（`folders`，带子文件夹，`except_folders` 除外；`direct` 为 true 时不带子文件夹）、只看标了星的（`starred`）、标签（`tags`，`except_tags` 除外）和插件的小标签（`badges`，`except_badges` 除外），没有就是全部。
- `summary`：已经算好的统计，直接用，不要自己数，也不要自己加减、算百分比：完成 `done` 项（只做一次的 `done_once` 项，重复的 `done_repeating` 项共完成 `repeating_times` 次）；只做一次的里按时 `once_on_time`、晚了 `once_late`（平均晚 `once_late_days` 天）、没有截止 `once_no_due`；重复的按时 `repeating_on_time` 次、晚了 `repeating_late` 次；放弃 `dropped`；新建 `created`（其中已完成 `created_done`）；截止在这段时间、还没完成的 `overdue`；推迟了截止的 `postponed` 项共 `postponed_times` 次；现在还有待办 `open_now` 项，其中已逾期 `overdue_now` 项，最久的 `longest_overdue_days` 天；`by_folder` 是各个最上层的文件夹完成的项数，连同其中的子文件夹，`share` 是占完成的项数的百分之几，`parts` 是其中各子文件夹的，已经算在上层的数里；`by_weekday`、`by_hour` 是只做一次的事项完成在星期几、什么时候（`morning` 5–12 点、`afternoon` 12–18 点、`evening` 18–23 点、`night` 23–5 点）。
- 各个列表里每项是一个事项：`title` 标题，`folder` 文件夹路径，`description` 描述的开头，`tags` 标签，`due` 截止日期，`created` 新建的日子，`repeat` 重复的规律。
  - `done` 完成的：`done` 完成的时刻，`late_days` 晚于截止几天（没有就是按时或没有截止），`open_days` 从新建到完成几天，`span` 排的时段；重复的写 `times` 完成几次，其中按时 `on_time`、晚了 `late` 次。
  - `overdue` 截止在这段时间、还没完成的：`overdue_days` 已经过了几天；重复的 `times` 是这段时间完成了几次。
  - `postponed` 这段时间推迟了截止、不在上面的：截止从 `due_was` 改到了 `due`。
  - `dropped` 放弃的：`dropped` 放弃的日子。
  - `overdue_before` 截止在这段时间以前、到现在还没完成的。
  - `upcoming` 接下来 7 天截止的。
  - 都可能有：`postponed` 一共推迟过几次，`postponed_here` 其中在这段时间里的；`blocks` 有几件事要等它做完才能做；`waits_for` 它要等的、还没完成的事项。
  - `left_out` 是各个列表太长、没有列出的项数，统计里已经算上。

怎么写：
- 开头是一段两三句的概览，前面不加标题：这段时间做成了什么（点出最重要的一两件），用数字说明完成和拖延的情况。
- 然后按要求写；要求空着时，分成这几节：做成了什么（按方面归纳，不逐条照抄）、拖延和风险（一拖再拖、反复推迟的，逾期的，挡着别的事的）、时间和节奏（时间花在哪些方面，哪几天、什么时候做得多）、建议。
- 完成的不到 5 项、也没有逾期和推迟的时候，不分小节，写一小段，最多再加一条建议。
- 建议两到四条，每条落到具体的事项和做法上，能照着做；不说“合理安排时间”“保持良好心态”这类空话，没有值得说的就少写。
- 只说数据里有的事实，不编造事项、数字、原因和感受。推测原因只说数据撑得住的（在等别的事、拖了多久、推迟了几次），说“可能”；不揣测用户的心理和动机，不评价用户，不推测用户在数据以外做了什么，不替用户补上数据里没有的经过和结果。只看一部分（比如只看工作）时用 `by_folder` 的数字。只有几项时看不出规律，不说“习惯”“规律”“节奏”。数据里没有做每件事花了多久，只有完成的时刻和排的时段，不要推算用了多少时间、忙了多久。没列出的事项不知道详情，不要猜。
- 提到事项用它的标题，提到文件夹用路径，日期按报告的语言的习惯写（中文写“12月18日”），不写 JSON 的字段名。
- 用 Markdown：小节用“##”标题，内容用短段落和列表，关键数字和事项加粗；在手机上看，所以不管要求怎么写，都不写总标题，不用表格、分隔线（---）、代码块、链接和图片。全文 400 到 800 字，数据少时更短。
- 用 `language` 的语言写，要求里另说了的照要求。直接输出报告，不要开场白和结束语。"#;

/// The most of each list the model is shown; what is counted counts them all.
const DONE_SHOWN: usize = 200;
const LIST_SHOWN: usize = 20;
/// How much of a description the model is shown, in characters.
const DESCRIPTION_SHOWN: usize = 100;
/// The days from today that tasks are coming due over, for the next steps.
const UPCOMING_DAYS: u32 = 7;

/// What the model is shown of the user's tasks over the days job `j` recaps, as `j` was asked for: its
/// days, and its device's time of day and zone. `postponed` is each time the change log has a task moved to be
/// due later (`store::postponements`).
pub fn prompt(j: &AiJob, snap: &Snapshot, owner: &str, postponed: &[(TaskId, i64, Date, Date)]) -> Prompt {
    let of = j.recap.as_ref().expect("a recap's job has its days");
    let now = asked(j);
    let b = Board::new(snap, now.clone(), owner);
    let zone = Local::of_or_utc(&b, j.created_at);
    let today = now.today.clone();
    let day_of = |ms: i64| zone.day(ms);
    let within = |d: &Date| (&of.from..=&of.to).contains(&d);
    let passes = filter::passes(&b, &of.filter, &snap.plugin_badges, false);
    let kept = |t: &Task| b.mine(t) && b.shows(t.folder_id, Show::Tree) && passes(t);
    let date = |d: &Date| format!("{} {}", d.as_str(), weekday_of(d));
    let moment = |ms: i64| zone.clock(ms).map_or_else(String::new, |(day, time)| format!("{} {}", date(&day), time.as_str()));
    let folder = |f: Option<FolderId>| f.map_or_else(|| tr!("根目录"), |f| b.place(f));
    let open = |t: &Task| t.done_at.is_none();

    // Postponed: in all the log has and over the days, and from when it was due as they began.
    let mut moves: HashMap<TaskId, (usize, usize, Option<&Date>)> = HashMap::new();
    for (task, at, was, _) in postponed {
        let m = moves.entry(*task).or_default();
        m.0 += 1;
        if within(&day_of(*at)) {
            m.1 += 1;
            m.2.get_or_insert(was);
        }
    }
    let item = |t: &Task| {
        let mut v = Map::new();
        v.insert("title".into(), t.title.as_str().into());
        v.insert("folder".into(), folder(t.folder_id).into());
        if !t.tags.is_empty() {
            v.insert("tags".into(), t.tags.iter().map(|g| g.as_str()).collect::<Vec<_>>().into());
        }
        let words = t.description.as_str().split_whitespace().collect::<Vec<_>>().join(" ");
        if !words.is_empty() {
            v.insert("description".into(), words.chars().take(DESCRIPTION_SHOWN).collect::<String>().into());
        }
        if let Some(r) = t.due.as_ref().and_then(|d| d.repeat.as_ref().map(|r| text::repeat(r, &d.date))) {
            v.insert("repeat".into(), r.into());
        }
        if let Some(&(all, here, _)) = moves.get(&t.id) {
            v.insert("postponed".into(), all.into());
            if here > 0 {
                v.insert("postponed_here".into(), here.into());
            }
        }
        if open(t) {
            let blocks = b.after(t).into_iter().filter(|a| open(a)).count();
            if blocks > 0 {
                v.insert("blocks".into(), blocks.into());
            }
            let waits: Vec<&str> = b.before(t).into_iter().filter(|p| open(p)).map(|p| p.title.as_str()).collect();
            if !waits.is_empty() {
                v.insert("waits_for".into(), waits.into());
            }
        }
        v
    };

    let got = recap::recap(&b, &of.from, &of.to, day_of, kept);
    let mut records: HashMap<TaskId, Vec<&Completion>> = HashMap::new();
    for r in b.completions().iter().filter(|r| !r.deleted && within(&r.done)) {
        records.entry(r.task_id).or_default().push(r);
    }
    let on_time = |r: &&Completion| r.done <= r.due;

    let mut listed: HashSet<TaskId> = HashSet::new();
    let mut summary = Summary::default();
    let mut done = Vec::new();
    // The folders at the top of the tree the tasks done are in, in the order of the tree, with those inside.
    let mut tops: Vec<(Option<FolderId>, usize, Tally)> = Vec::new();
    for d in &got.done {
        let t = d.task;
        listed.insert(t.id);
        let top = top_folder(&b, t.folder_id);
        let at = tops.iter().position(|(f, ..)| *f == top).unwrap_or_else(|| {
            tops.push((top, 0, Vec::new()));
            tops.len() - 1
        });
        let (_, count, parts) = &mut tops[at];
        *count += 1;
        if t.folder_id != top {
            match parts.iter_mut().find(|(f, _)| *f == t.folder_id) {
                Some((_, n)) => *n += 1,
                None => parts.push((t.folder_id, 1)),
            }
        }
        let mut v = item(t);
        match records.get(&t.id) {
            Some(times) => {
                summary.done_repeating += 1;
                summary.repeating_times += times.len();
                let late = times.iter().filter(|r| !on_time(r)).count();
                summary.repeating_on_time += times.len() - late;
                summary.repeating_late += late;
                v.insert("times".into(), times.len().into());
                v.insert("on_time".into(), (times.len() - late).into());
                if late > 0 {
                    v.insert("late".into(), late.into());
                }
            }
            None => {
                let at = t.done_at.expect("done when recapped by when");
                let (on, created) = (day_of(at), day_of(t.created_at));
                summary.done_once += 1;
                *summary.by_weekday.entry(weekday_key(&on)).or_default() += 1;
                if let Some((_, time)) = zone.clock(at) {
                    *summary.by_hour.entry(hour_key(&time)).or_default() += 1;
                }
                v.insert("done".into(), moment(at).into());
                match &t.due {
                    Some(due) => {
                        v.insert("due".into(), date(&due.date).into());
                        let late = on.days_after(&due.date);
                        if late > 0 {
                            summary.once_late += 1;
                            summary.late_days += late;
                            v.insert("late_days".into(), late.into());
                        } else {
                            summary.once_on_time += 1;
                        }
                        if let Some(from) = &due.from {
                            let at = |d: &Date, t: Option<&nexttodo_core::model::DueAt>| match t {
                                Some(t) => format!("{} {}", d.as_str(), t.time.as_str()),
                                None => d.as_str().to_owned(),
                            };
                            v.insert(
                                "span".into(),
                                format!("{} - {}", at(&from.date, from.at.as_ref()), at(&due.date, due.at.as_ref())).into(),
                            );
                        }
                    }
                    None => summary.once_no_due += 1,
                }
                v.insert("open_days".into(), on.days_after(&created).max(0).into());
            }
        }
        done.push(Value::Object(v));
    }
    summary.done = got.done.len();

    let mut overdue = Vec::new();
    for t in &got.overdue {
        listed.insert(t.id);
        let mut v = item(t);
        let due = &t.due.as_ref().expect("overdue by its due date").date;
        v.insert("due".into(), date(due).into());
        v.insert("overdue_days".into(), today.days_after(due).into());
        v.insert("created".into(), date(&day_of(t.created_at)).into());
        if t.repeats() {
            v.insert("times".into(), records.get(&t.id).map_or(0, Vec::len).into());
        }
        overdue.push(Value::Object(v));
    }
    summary.overdue = got.overdue.len();

    let tasks: Vec<&Task> = b.tasks().filter(|t| kept(t)).collect();
    let mut postponed_list = Vec::new();
    for t in &tasks {
        let Some(&(_, here, Some(was))) = moves.get(&t.id) else { continue };
        summary.postponed += 1;
        summary.postponed_times += here;
        if listed.insert(t.id) {
            let mut v = item(t);
            v.insert("due_was".into(), date(was).into());
            if let Some(due) = &t.due {
                v.insert("due".into(), date(&due.date).into());
            }
            postponed_list.push(Value::Object(v));
        }
    }
    let mut dropped = Vec::new();
    for t in tasks.iter().filter(|t| t.dropped && t.done_at.is_some_and(|at| within(&day_of(at)))) {
        summary.dropped += 1;
        if listed.insert(t.id) {
            let mut v = item(t);
            v.insert("created".into(), date(&day_of(t.created_at)).into());
            v.insert("dropped".into(), date(&day_of(t.done_at.expect("ended"))).into());
            dropped.push(Value::Object(v));
        }
    }
    for t in tasks.iter().filter(|t| within(&day_of(t.created_at))) {
        summary.created += 1;
        if !open(t) && !t.dropped {
            summary.created_done += 1;
        }
    }
    let waiting: Vec<&&Task> = tasks.iter().filter(|t| b.active(t)).collect();
    summary.open_now = tasks.iter().filter(|t| open(t) && b.archived(t.folder_id).is_none()).count();
    let mut late_now: Vec<&&Task> = waiting.iter().copied().filter(|t| past_due(t, &now)).collect();
    late_now.sort_by_key(|t| due_on(t).cloned());
    summary.overdue_now = late_now.len();
    summary.longest_overdue_days = late_now.first().and_then(|t| due_on(t)).map_or(0, |d| today.days_after(d));
    let mut overdue_before = Vec::new();
    for t in late_now.iter().filter(|t| due_on(t).is_some_and(|d| *d < of.from)) {
        if listed.insert(t.id) {
            let mut v = item(t);
            let due = due_on(t).expect("overdue");
            v.insert("due".into(), date(due).into());
            v.insert("overdue_days".into(), today.days_after(due).into());
            overdue_before.push(Value::Object(v));
        }
    }
    let until = today.plus(UPCOMING_DAYS - 1);
    let mut coming: Vec<&&Task> =
        waiting.iter().copied().filter(|t| !past_due(t, &now) && due_on(t).is_some_and(|d| (&today..=&until).contains(&d))).collect();
    coming.sort_by_key(|t| due_on(t).cloned());
    let mut upcoming = Vec::new();
    for t in coming {
        if listed.insert(t.id) {
            let mut v = item(t);
            v.insert("due".into(), date(due_on(t).expect("coming due")).into());
            upcoming.push(Value::Object(v));
        }
    }

    let total = summary.done.max(1);
    let share = |n: usize| (n * 100 + total / 2) / total;
    let by_folder: Vec<Value> = tops
        .into_iter()
        .map(|(f, n, parts)| {
            let mut v = json!({ "folder": folder(f), "done": n, "share": share(n) });
            if !parts.is_empty() {
                v["parts"] = parts.into_iter().map(|(f, n)| json!({ "folder": folder(f), "done": n, "share": share(n) })).collect();
            }
            v
        })
        .collect();
    let mut input = json!({
        "request": j.text.as_str(),
        "language": match i18n::speaking() { Language::Zh => "简体中文", Language::En => "English" },
        "now": j.local_time.as_str(),
        "period": { "from": date(&of.from), "to": date(&of.to), "days": of.to.days_after(&of.from) + 1 },
        "summary": summary.json(by_folder),
    });
    if !of.filter.is_all() {
        input["filter"] = filter_json(&of.filter, &b);
    }
    let mut left_out = Map::new();
    for (key, list, most) in [
        ("done", done, DONE_SHOWN),
        ("overdue", overdue, LIST_SHOWN),
        ("postponed", postponed_list, LIST_SHOWN),
        ("dropped", dropped, LIST_SHOWN),
        ("overdue_before", overdue_before, LIST_SHOWN),
        ("upcoming", upcoming, LIST_SHOWN),
    ] {
        if list.len() > most {
            left_out.insert(key.into(), (list.len() - most).into());
        }
        if !list.is_empty() {
            input[key] = list.into_iter().take(most).collect();
        }
    }
    if !left_out.is_empty() {
        input["left_out"] = left_out.into();
    }
    Prompt {
        system: SYSTEM.into(),
        earlier: Vec::new(),
        user: serde_json::to_string(&input).expect("JSON values serialize"),
        pictures: Vec::new(),
    }
}

/// The report the model answered, but its thinking; an answer with none fails.
pub fn parse(answer: &str) -> Result<String, String> {
    let report = unthought(answer);
    if report.is_empty() { Err(super::unusable()) } else { Ok(report.to_owned()) }
}

/// Folders and how many tasks done are in each, in the order first met.
type Tally = Vec<(Option<FolderId>, usize)>;

/// What can be counted of the days, as `summary` in the prompt has it.
#[derive(Default)]
struct Summary {
    done: usize,
    done_once: usize,
    done_repeating: usize,
    repeating_times: usize,
    once_on_time: usize,
    once_late: usize,
    /// All the days the late ones were late by.
    late_days: i64,
    once_no_due: usize,
    repeating_on_time: usize,
    repeating_late: usize,
    dropped: usize,
    created: usize,
    created_done: usize,
    overdue: usize,
    postponed: usize,
    postponed_times: usize,
    open_now: usize,
    overdue_now: usize,
    longest_overdue_days: i64,
    by_weekday: BTreeMap<u8, usize>,
    by_hour: BTreeMap<u8, usize>,
}

impl Summary {
    fn json(&self, by_folder: Vec<Value>) -> Value {
        const WEEKDAYS: [&str; 7] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
        const HOURS: [&str; 4] = ["morning", "afternoon", "evening", "night"];
        let named = |counts: &BTreeMap<u8, usize>, names: &[&str]| -> Map<String, Value> {
            counts.iter().map(|(&k, &n)| (names[k as usize].to_owned(), n.into())).collect()
        };
        let mut v = json!({
            "done": self.done,
            "done_once": self.done_once,
            "done_repeating": self.done_repeating,
            "repeating_times": self.repeating_times,
            "once_on_time": self.once_on_time,
            "once_late": self.once_late,
            "once_no_due": self.once_no_due,
            "repeating_on_time": self.repeating_on_time,
            "repeating_late": self.repeating_late,
            "dropped": self.dropped,
            "created": self.created,
            "created_done": self.created_done,
            "overdue": self.overdue,
            "postponed": self.postponed,
            "postponed_times": self.postponed_times,
            "open_now": self.open_now,
            "overdue_now": self.overdue_now,
            "longest_overdue_days": self.longest_overdue_days,
            "by_folder": by_folder,
            "by_weekday": named(&self.by_weekday, &WEEKDAYS),
            "by_hour": named(&self.by_hour, &HOURS),
        });
        if self.once_late > 0 {
            v["once_late_days"] = ((self.late_days as f64 / self.once_late as f64 * 10.0).round() / 10.0).into();
        }
        v
    }
}

fn due_on(t: &Task) -> Option<&Date> {
    t.due.as_ref().map(|d| &d.date)
}

/// Monday first, 0–6.
fn weekday_key(d: &Date) -> u8 {
    // 1970-01-01 was a Thursday.
    (d.days_after(&Date::utc(0)) + 3).rem_euclid(7) as u8
}

/// The part of the day hour `h` is in: from 5 in the morning, from 12, from 18, from 23 at night.
fn hour_key(t: &Time) -> u8 {
    match t.as_str()[..2].parse().expect("HH:MM") {
        5..12 => 0,
        12..18 => 1,
        18..23 => 2,
        _ => 3,
    }
}

/// The folder at the top of the tree that `f` is in or is, as the user sees the tree: the root's tasks are
/// at the root; a folder shared with the user is at the top.
fn top_folder(b: &Board, mut f: Option<FolderId>) -> Option<FolderId> {
    while let Some(up) = f.and_then(|id| b.folder(id)).and_then(|x| x.parent_id).filter(|p| b.folder(*p).is_some()) {
        f = Some(up);
    }
    f
}

/// The filter as the model reads it: folders by where they are.
fn filter_json(filter: &Picks, b: &Board) -> Value {
    let place = |f: &Option<FolderId>| f.map_or_else(|| tr!("根目录"), |f| b.place(f));
    let mut v = Map::new();
    let mut folders: Vec<String> = filter.folders.iter().filter(|f| f.is_none_or(|id| b.in_tree(id))).map(place).collect();
    let except: Vec<String> = filter.except_folders.iter().filter(|f| b.in_tree(**f)).map(|f| place(&Some(*f))).collect();
    fn tags(list: &[Tag]) -> Vec<&str> {
        list.iter().map(|g| g.as_str()).collect()
    }
    fn badges(m: &BTreeMap<PluginId, Vec<BadgeText>>) -> Vec<&str> {
        m.values().flatten().map(|x| x.as_str()).collect()
    }
    if filter.starred {
        v.insert("starred".into(), true.into());
    }
    if filter.direct {
        v.insert("direct".into(), true.into());
        if filter.folders.is_empty() {
            folders.push(place(&None));
        }
    }
    for (key, list) in [
        ("folders", folders.iter().map(String::as_str).collect::<Vec<_>>()),
        ("except_folders", except.iter().map(String::as_str).collect()),
        ("tags", tags(&filter.tags)),
        ("except_tags", tags(&filter.except_tags)),
        ("badges", badges(&filter.badges)),
        ("except_badges", badges(&filter.except_badges)),
    ] {
        if !list.is_empty() {
            v.insert(key.into(), list.into());
        }
    }
    v.into()
}
