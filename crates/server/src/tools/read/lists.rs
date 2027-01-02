//! Tasks listed: in a folder, next, by a search; and the folders and tags they are in.

use nexttodo_core::board::{Board, Status, making};
use nexttodo_core::filter;
use nexttodo_core::model::{ByDue, FilterDue, FilterState, Folder, FolderId, JobKind, JobState, Show, Task};
use nexttodo_core::search::Query;
use nexttodo_core::tags::{Uses, used};
use nexttodo_core::tr;
use rusqlite::Connection;
use serde_json::{Value, json};

use super::task::attachment_line;
use super::{asked, badges_view, limit, listed, only_filter, shared, title_badges};
use crate::error::ApiError;
use crate::store;
use crate::tools::args::{ListArgs, NextArgs, NoArgs, SearchArgs};
use crate::tools::text::{self, task_line, task_view};
use crate::tools::{Cx, Output, find_folder};

/// `工作（待办 3，可做 1）`, folder `f` by its `name` with the tasks in it and its subfolders, and the
/// counts as data.
fn counts(b: &Board, f: Option<FolderId>, name: &str) -> (String, usize, usize) {
    let tasks = b.within(f);
    let pending = tasks.iter().filter(|t| t.done_at.is_none()).count();
    let ready = tasks.iter().filter(|t| b.status(t) == Status::Ready).count();
    let said = if pending == 0 { tr!("无待办") } else { tr!("待办 {{pending}}，可做 {{ready}}", pending = pending, ready = ready) };
    (tr!("{{v1}}（{{v2}}）", v1 = name, v2 = said), pending, ready)
}

/// Folder `f` in a list, its line by `name` and as data.
fn folder_line(b: &Board, f: &Folder, name: &str) -> (String, Value) {
    let (mut text, pending, ready) = counts(b, Some(f.id), name);
    let mut data = json!({ "path": b.path(Some(f.id)), "name": f.name, "pending": pending, "ready": ready });
    if b.archived(Some(f.id)).is_some() {
        text += &format!(" · {}", tr!("已归档"));
        data["archived"] = true.into();
    }
    (text, data)
}

pub fn tree(c: &Connection, cx: &Cx, _: NoArgs) -> Result<Output, ApiError> {
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let (mut lines, mut data) = (Vec::new(), Vec::new());
    for f in b.folder_tree() {
        let folder = f.and_then(|id| b.folder(id));
        let name = folder.map_or("/", |f| f.name.as_str());
        let depth = std::iter::successors(f, |id| b.folder(*id).and_then(|f| f.parent_id)).count();
        // Those shared with the user go by their path, which says whose they are.
        let foreign = b.shared_with_me().iter().any(|s| Some(s.id) == f);
        let (text, pending, ready) = counts(&b, f, &if foreign { b.path(f) } else { name.to_owned() });
        let mut v = json!({ "path": b.path(f), "name": name, "depth": depth, "pending": pending, "ready": ready });
        if let Some(color) = folder.and_then(|f| f.color) {
            v["color"] = json!(color);
        }
        if let Some(icon) = folder.and_then(|f| f.icon) {
            v["icon"] = json!(icon);
        }
        let mut line = format!("{}{text}", "  ".repeat(depth));
        // What it holds, for an agent to tell where a task goes.
        if let Some(f) = folder.filter(|f| !f.description.as_str().is_empty()) {
            let first = text::excerpt(f.description.as_str(), 60);
            line += &format!(" · {}", tr!("描述：{{text}}", text = first));
            v["description"] = first.into();
        }
        if let Some(share) = b.share(f).filter(|s| Some(s.folder_id) == f) {
            let (said, share) = shared(&b, share);
            line += &format!(" · {said}");
            v["owner"] = share["owner"].clone();
            v["members"] = share["members"].clone();
            v["viewers"] = share["viewers"].clone();
        }
        lines.push(line);
        data.push(v);
    }
    for f in b.archive() {
        let (line, v) = folder_line(&b, f, &b.path(Some(f.id)));
        lines.push(line);
        data.push(v);
    }
    Ok(Output { text: lines.join("\n"), data: data.into() })
}

pub fn list(c: &Connection, cx: &Cx, a: ListArgs) -> Result<Output, ApiError> {
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let f = find_folder(&b, a.folder.as_deref().unwrap_or("/"))?;
    let limit = limit(a.limit)?;
    let mut lines = vec![b.path(f)];
    let mut data = json!({ "folder": b.path(f) });
    if let Some(folder) = f.and_then(|id| b.folder(id)).filter(|f| !f.description.as_str().trim().is_empty()) {
        let text = folder.description.as_str();
        lines.push(format!("  {}", tr!("描述：")));
        lines.extend(text.trim_matches('\n').lines().map(|l| format!("    {l}")));
        data["description"] = text.into();
    }
    if let Some(away) = b.archived(f) {
        lines.push(format!("  {}", tr!("已归档：事项不进 next 和日程，也不提醒，恢复用 resume 给出 {{path}}", path = b.path(Some(away)))));
        data["archived"] = true.into();
    }
    if let Some((said, share)) = b.share(f).map(|s| shared(&b, s)) {
        lines.push(format!("  {said}"));
        data["owner"] = share["owner"].clone();
        data["members"] = share["members"].clone();
        data["viewers"] = share["viewers"].clone();
    }
    if let Some(by) = b.sort_by(f) {
        lines.push(format!("  {}", tr!("排序方式：{{by}}", by = text::sort_by(Some(by)))));
        data["sort_by"] = json!(by);
    }
    // The AI jobs here: an agent reading the folder sees that more is on its way, or failed. Not the recap's reports,
    // which are no folder's (docs/ai.md#回顾总结).
    let mut jobs = serde_json::Map::new();
    let mut said = Vec::new();
    for state in [JobState::Waiting, JobState::Running, JobState::Failed, JobState::Ready] {
        match snap.ai_jobs.iter().filter(|j| j.folder_id == f && j.kind != JobKind::Recap && j.state == state).count() {
            0 => {}
            n => {
                jobs.insert(state.as_str().into(), n.into());
                said.push(match state {
                    JobState::Waiting => tr!("等待 {{count}}", count = n),
                    JobState::Running => tr!("整理中 {{count}}", count = n),
                    JobState::Failed => tr!("失败 {{count}}", count = n),
                    JobState::Ready => tr!("建议待确认 {{count}}", count = n),
                });
            }
        }
    }
    if !jobs.is_empty() {
        lines.push(format!("  {}", tr!("AI 整理：{{jobs}}（用 jobs 查看）", jobs = said.join(&tr!("、")))));
        data["jobs"] = jobs.into();
    }
    let mut folders = Vec::new();
    for sub in b.subfolders(f) {
        let (text, view) = folder_line(&b, sub, &format!("{}/", sub.name.as_str()));
        lines.push(format!("  {text}"));
        folders.push(view);
    }
    let mut tasks: Vec<&Task> = b.tasks_in(f).into_iter().filter(|t| a.all || t.done_at.is_none()).collect();
    let total = tasks.len();
    tasks.truncate(limit);
    lines.extend(tasks.iter().map(|t| format!("  {}", task_line(&b, t, false, true, None))));
    if lines.len() == 1 {
        lines.push(format!("  {}", tr!("（空）")));
    }
    data["folders"] = folders.into();
    data["tasks"] = tasks.iter().map(|t| task_view(&b, t)).collect();
    data["total"] = total.into();
    Ok(Output { text: listed(lines, tasks.len(), total).join("\n"), data })
}

pub fn next(c: &Connection, cx: &Cx, a: NextArgs) -> Result<Output, ApiError> {
    let limit = limit(a.limit)?;
    if a.within.is_some_and(|days| days > 366) {
        return Err(ApiError::invalid(tr!("within 须在 0 到 366 之间"), Some("within".into())));
    }
    match (&a.filter, a.within, a.due) {
        (Some(_), None, None) | (None, None, _) | (None, _, None) => {}
        (Some(_), ..) => return Err(only_filter()),
        (None, Some(_), Some(_)) => return Err(ApiError::invalid(tr!("within 和 due 不能同时提供"), Some("due".into()))),
    }
    if a.card.is_some() && !(a.asked().all() && a.within.is_none() && a.due.is_none()) {
        return Err(ApiError::invalid(tr!("card 不能和筛选条件同时提供"), Some("card".into())));
    }
    // By no day, all are listed, and by `none` only those.
    if a.undated && (a.within.is_none() && a.due.is_none() || a.due == Some(FilterDue::Never)) {
        return Err(ApiError::invalid(tr!("undated 须与 within 或 due（none 除外）同时提供"), Some("undated".into())));
    }
    let snap = store::open(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let steps = b.steps();
    let by = b.due_by();
    let badges = title_badges(&snap, &a.plugins);
    let (picks, due, state) = asked(&snap, &b, a.asked())?;
    let passes = filter::passes(&b, &picks, &snap.plugin_badges, true);
    let due = a.due.map(|due| ByDue { due, days: None, undated: a.undated }).or(due);
    let made = due.map(|due| filter::made_by(due, &by, &b.now().today));
    let last = a.within.map(|days| b.now().today.plus(days));
    let ahead = last.is_some() || due.is_some_and(ByDue::ahead);
    // Those listed, how many there are, and those back tomorrow, each with its index were it listed too.
    let pick = |mut tasks: Vec<_>| {
        tasks.retain(|&t| {
            passes(t)
                && state.is_none_or(|state| filter::in_state(&b, state, t))
                && made.as_ref().is_none_or(|made| made(t))
                && last.as_ref().is_none_or(|last| making(&by, t).map_or(a.undated, |(date, _)| date <= last.as_str()))
        });
        let (resting, tasks): (Vec<_>, Vec<_>) = tasks.into_iter().enumerate().partition(|(_, t)| !ahead && filter::rests(&b, &by, t));
        let total = tasks.len();
        (tasks.into_iter().map(|(_, t)| t).take(limit).collect::<Vec<_>>(), total, resting)
    };
    let lines = |tasks: &[&Task], total: usize, status: bool| {
        let lines = tasks
            .iter()
            .map(|t| {
                let line = task_line(&b, t, t.folder_id.is_some(), status, steps.get(&t.id).copied());
                match by.get(&t.id) {
                    Some(&s) => line + &text::due_by(&b, t, s),
                    None => line,
                }
            })
            .collect();
        listed(lines, tasks.len(), total).join("\n")
    };
    let views = |tasks: &[&Task]| -> Vec<Value> {
        tasks
            .iter()
            .map(|t| {
                let mut v = task_view(&b, t);
                if let Some(step) = steps.get(&t.id) {
                    v["step"] = json!(step);
                }
                if let Some(&s) = by.get(&t.id) {
                    v["due_by"] = text::due_by_view(s);
                }
                if let Some(g) = badges.get(&t.id) {
                    v["badges"] = badges_view(g, t.due.as_ref().map(|d| &d.date));
                }
                // For a widget to list it again then, offline too, and not before (docs/android/widgets.md#接下来).
                if !ahead && filter::done_with(&b, &by, t) {
                    v["back_on"] = json!(b.now().today.plus(1));
                }
                v
            })
            .collect()
    };
    if let Some(card) = &a.card {
        // As the plugin has them, those not to be done yet too: neither filtered nor in an order of their own.
        let card = snap.plugin_cards.iter().find(|k| k.plugin == card.plugin && k.name == card.name);
        let card = &card.ok_or_else(|| ApiError::not_found(tr!("没有这张卡片")))?.card;
        let of = card.tasks.iter().flat_map(|t| &t.0);
        let mut tasks: Vec<&Task> = of.filter_map(|id| b.task(*id)).filter(|t| t.done_at.is_none()).collect();
        let total = tasks.len();
        tasks.truncate(limit);
        let mut listed = views(&tasks);
        for (v, t) in listed.iter_mut().zip(&tasks) {
            if b.status(t) != Status::Ready {
                v["waiting"] = true.into();
            }
            if !b.editable(t.folder_id) {
                v["editable"] = false.into();
            }
        }
        let mut said: Vec<String> = card.rows.iter().flat_map(|r| &r.0).map(text::card_row).collect();
        if !tasks.is_empty() {
            said.push(lines(&tasks, total, true));
        }
        let text = if said.is_empty() { tr!("这张卡片上暂无未完成的事项。") } else { said.join("\n") };
        let mut data = json!({ "tasks": listed, "total": total });
        if let Some(rows) = &card.rows {
            data["rows"] = json!(rows);
        }
        if let Some((date, time)) = b.next_start() {
            data["next_start"] = text::moment(&date, time.as_ref()).into();
        }
        return Ok(Output { text, data });
    }
    let (tasks, total, resting) = pick(b.next());
    let mut text = if tasks.is_empty() {
        match (a.folders.is_some() || a.direct, a.tags.is_empty()) {
            _ if a.filter.is_some() => tr!("该筛选中暂无可做的事项。"),
            _ if a.due == Some(FilterDue::Never) => tr!("暂无没有截止时间的可做事项。"),
            _ if a.within.is_some() || a.due.is_some() => tr!("这段时间内暂无要截止的可做事项。"),
            _ if a.starred => tr!("暂无标了星的可做事项。"),
            (true, true) => tr!("这些文件夹中暂无可做的事项。"),
            (true, false) => tr!("这些文件夹中暂无带这些标签的可做事项。"),
            (false, false) => tr!("暂无带这些标签的可做事项。"),
            (false, true) => tr!("暂无可做的事项。"),
        }
    } else {
        lines(&tasks, total, false)
    };
    let mut data = json!({ "tasks": views(&tasks), "total": total });
    if !resting.is_empty() {
        let (indexes, tasks): (Vec<_>, Vec<_>) = resting.into_iter().unzip();
        data["resting"] = views(&tasks)
            .into_iter()
            .zip(indexes)
            .map(|(mut v, index)| {
                v["index"] = index.into();
                v
            })
            .collect();
    }
    // Asked for by a filter of those alone too.
    if a.waiting || state == Some(FilterState::Waiting) {
        let (waiting, total, _) = pick(filter::held(&b, state));
        if total > 0 {
            text += &format!("\n\n{}\n{}", tr!("等待中 {{count}} 项：", count = total), lines(&waiting, total, true));
        }
        data["waiting"] = views(&waiting).into();
        data["waiting_total"] = total.into();
    }
    if let Some((date, time)) = b.next_start() {
        data["next_start"] = text::moment(&date, time.as_ref()).into();
    }
    Ok(Output { text, data })
}

pub fn search(c: &Connection, cx: &Cx, a: SearchArgs) -> Result<Output, ApiError> {
    let limit = limit(a.limit)?;
    let query = Query::new(&a.query);
    if query.is_empty() {
        return Err(ApiError::invalid(tr!("关键词不能为空"), Some("query".into())));
    }
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let mut folders = query.folders(b.known_folders().into_iter().flatten().filter_map(|f| b.folder(f)));
    folders.sort_by_key(|f| b.archived(Some(f.id)).is_some());
    let folders_total = folders.len();
    folders.truncate(limit);
    let mut found: Vec<&Task> = snap
        .tasks
        .iter()
        .filter(|t| b.shows(t.folder_id, Show::Tree) && (query.numbers(&b.label(t)).is_some() || query.finds(t, b.attachments(t))))
        .collect();
    b.sort(&mut found);
    // The one with the number looked for before all others, done or not; those in archived folders after the rest.
    found.sort_by_key(|t| (query.numbers(&b.label(t)).unwrap_or(2), t.done_at.is_some(), b.archived(t.folder_id).is_some()));
    let total = found.len();
    found.truncate(limit);
    // Those whose names have what was looked for, under their task.
    let named = |t: &Task| b.attachments(t).iter().copied().filter(|at| query.names(at)).collect::<Vec<_>>();
    let (folder_lines, folders): (Vec<String>, Vec<Value>) = folders.into_iter().map(|f| folder_line(&b, f, &b.path(Some(f.id)))).unzip();
    let mut parts = Vec::new();
    if folders_total > 0 {
        let lines = std::iter::once(tr!("找到 {{count}} 个文件夹：", count = folders_total)).chain(folder_lines);
        parts.push(listed(lines.collect(), folders.len(), folders_total).join("\n"));
    }
    if total > 0 {
        let lines = std::iter::once(tr!("找到 {{count}} 项：", count = total)).chain(found.iter().flat_map(|t| {
            let attached = named(t).into_iter().map(|at| format!("  {} {}", at.id, attachment_line(at)));
            std::iter::once(task_line(&b, t, t.folder_id.is_some(), true, None)).chain(attached)
        }));
        parts.push(listed(lines.collect(), found.len(), total).join("\n"));
    }
    let text = if parts.is_empty() {
        tr!("未找到符合“{{query}}”的事项或文件夹。", query = a.query.trim())
    } else {
        parts.join("\n\n")
    };
    let tasks: Vec<Value> = found
        .iter()
        .map(|t| {
            let mut v = task_view(&b, t);
            let attached = named(t);
            if !attached.is_empty() {
                v["attachments"] = attached.iter().map(|at| json!({ "id": at.id, "name": at.name })).collect();
            }
            v
        })
        .collect();
    Ok(Output { text, data: json!({ "folders": folders, "folders_total": folders_total, "tasks": tasks, "total": total }) })
}

/// The settings that go with the account (docs/ui/settings.md#跟着账号的设置).
/// The user's tags, the most used first (docs/design/tags.md#标签是什么): those on the tasks they see,
/// and those they styled.
pub fn tags(c: &Connection, cx: &Cx, _: NoArgs) -> Result<Output, ApiError> {
    let snap = store::shown(c, cx.user)?;
    let styles = snap.prefs.tag_styles.as_ref().map_or(&[][..], |s| s.get());
    let mut lines = Vec::new();
    let mut data = Vec::new();
    for (name, Uses { all, open }) in used(&snap.tasks, styles) {
        let style = styles.iter().find(|s| s.name == *name);
        let mut line = format!("{} · {}", name.as_str(), tr!("{{open}} 项待办，共 {{count}} 项", count = all, open = open));
        let mut v = json!({ "name": name, "open": open, "all": all });
        if let Some(group) = style.and_then(|s| s.group.as_ref()) {
            line += &format!(" · {}", tr!("分组 {{group}}", group = group.as_str()));
            v["group"] = json!(group);
        }
        if let Some(color) = style.and_then(|s| s.color) {
            line += &format!(" · {}", tr!("颜色 {{color}}", color = String::from(color)));
            v["color"] = json!(color);
        }
        if style.is_some_and(|s| s.mark) {
            line += &format!(" · {}", tr!("在月历上标出"));
            v["mark"] = true.into();
        }
        if style.is_some_and(|s| s.countdown) {
            line += &format!(" · {}", tr!("倒数日"));
            v["countdown"] = true.into();
        }
        lines.push(line);
        data.push(v);
    }
    let text = if lines.is_empty() { tr!("暂无标签。") } else { lines.join("\n") };
    Ok(Output { text, data: json!({ "tags": data }) })
}
