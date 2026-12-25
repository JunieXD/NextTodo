//! What a change did, as a write tool answers.

use std::collections::HashMap;

use nexttodo_core::board::{Board, Status};
use nexttodo_core::model::{Change, Device, Effect, Link, Plugin, Task, Updated};
use nexttodo_core::tr;
use serde_json::{Value, json};

use crate::reminders::Local;
use crate::tools::Output;
use crate::tools::log::{self, Names};
use crate::tools::text::{self, task_view};

/// How many items a line names, at most.
const LISTED: usize = 20;

/// What a change did, read with the `names` from after it; of undoing one, what it `kept` as it was.
pub(super) fn report(
    b: &Board,
    mut names: Names,
    devices: &[Device],
    now: i64,
    batch: Option<i64>,
    effects: &[Effect],
    (kept, kept_data): (Vec<String>, Vec<Value>),
) -> Output {
    let mut lines = Vec::new();
    if batch.is_none() {
        lines.push(tr!("预览（未保存）："));
    }
    let (said, changes) = log::changes(effects, &mut names, LISTED);
    lines.extend(said);
    let kept = (!kept.is_empty()).then(|| tr!("保留之后的修改：{{items}}", items = log::listed(&kept, LISTED)));
    let mut data = json!({ "batch": batch, "changes": changes });
    if kept.is_some() {
        data["kept"] = kept_data.into();
    }
    // Settings, which are not undone: as they are now.
    if let [Effect::Prefs(Updated { after, .. })] = effects {
        lines.push(tr!("设置已修改，当前为："));
        lines.extend(text::prefs(after, b).0);
        lines.extend(kept);
        return Output { text: lines.join("\n"), data };
    }
    // A reminder put off or asked for, or no more, which is not undone either.
    if let [Effect::ReminderHandle(Change::Created(h) | Change::Updated { after: h, .. })] = effects
        && let Some(t) = b.task(h.task)
    {
        let comes = h.until.and_then(|at| Local::of(b, now)?.clock(at)).map(|(date, time)| text::moment(&date, Some(&time)));
        let task = text::mention(b, t, false);
        lines.push(match &comes {
            Some(when) => tr!("将在 {{when}} 提醒：{{task}}", when = when, task = task),
            None => tr!("已取消稍后提醒：{{task}}", task = task),
        });
        return Output { text: lines.join("\n"), data: json!({ "batch": batch, "task": t.number, "remind_later": comes }) };
    }
    if let [Effect::Device(Change::Updated { before, after })] = effects
        && let Some(r) = &after.request
        && before.request != after.request
    {
        lines.push(if r.lock {
            tr!("已请求锁定 {{device}}，该设备联网后将锁定", device = after.name.as_str())
        } else {
            tr!("已请求解锁 {{device}}，该设备须在 2 分钟内联网才会解锁，超时作废", device = after.name.as_str())
        });
        return Output { text: lines.join("\n"), data: json!({ "batch": batch, "device": after }) };
    }
    // Named, or a note written: as it is now.
    if let Some(Effect::Device(Change::Updated { after, .. })) = effects.last()
        && effects.iter().all(|e| matches!(e, Effect::Device(_)))
    {
        lines.push(tr!("设备已修改：{{device}}", device = text::device(after)));
        return Output { text: lines.join("\n"), data: json!({ "batch": batch, "device": after }) };
    }
    // Where plugins are on and what they keep, which is not undone either: as it is now. A removal also
    // leaves the user the folders the plugin showed, told above.
    let removal = effects.iter().any(|e| matches!(e, Effect::Plugin(Change::Deleted(_))));
    if removal
        || !effects.is_empty()
            && effects.iter().all(|e| {
                matches!(
                    e,
                    Effect::Plugin(_) | Effect::PluginData(_) | Effect::PluginBadge(_) | Effect::PluginMark(_) | Effect::PluginCard(_)
                )
            })
    {
        let now: Vec<&Plugin> = effects
            .iter()
            .filter_map(|e| match e {
                Effect::Plugin(Change::Created(p) | Change::Updated { after: p, .. }) => Some(p),
                _ => None,
            })
            .collect();
        let (mut data_gone, mut badges_gone, mut marks_gone, mut cards_gone) = (0, 0, 0, 0);
        for e in effects {
            let (before, after) = match e {
                Effect::PluginData(Change::Created(d) | Change::Updated { after: d, .. }) => {
                    lines.push(tr!("已保存插件的数据：{{key}}", key = d.key.as_str()));
                    continue;
                }
                Effect::PluginData(Change::Deleted(_)) => {
                    data_gone += 1;
                    continue;
                }
                Effect::PluginBadge(Change::Deleted(_)) => {
                    badges_gone += 1;
                    continue;
                }
                Effect::PluginMark(Change::Deleted(_)) => {
                    marks_gone += 1;
                    continue;
                }
                Effect::PluginCard(Change::Deleted(_)) => {
                    cards_gone += 1;
                    continue;
                }
                Effect::Plugin(Change::Created(p)) => (None, p),
                Effect::Plugin(Change::Updated { before, after }) => (before.package.as_ref(), after),
                Effect::Plugin(Change::Deleted(p)) => {
                    lines.push(tr!("已删除插件：{{name}}（{{id}}）", name = text::plugin_name(p), id = p.id.as_str()));
                    continue;
                }
                _ => continue,
            };
            let mut line = text::plugin(after, devices) + &text::scope(b, after).map_or_else(String::new, |paths| text::scope_said(&paths));
            if !after.auto_update {
                line += &tr!("；不自动更新");
            }
            lines.push(line);
            // Installed, another version, or one imported turned on: what it may do now.
            if let Some(k) = &after.package
                && before.is_none_or(|b| b.file != k.file || b.unconfirmed)
            {
                lines.push(format!("  {}", tr!("权限：{{permissions}}", permissions = text::permissions(&k.manifest))));
            }
        }
        if data_gone > 0 {
            lines.push(tr!("已删除插件的数据 {{count}} 项", count = data_gone));
        }
        if badges_gone > 0 {
            lines.push(tr!("已移除插件的小标签 {{count}} 个", count = badges_gone));
        }
        if marks_gone > 0 {
            lines.push(tr!("已移除插件在日历上的标记 {{count}} 个", count = marks_gone));
        }
        if cards_gone > 0 {
            lines.push(tr!("已移除插件的卡片 {{count}} 张", count = cards_gone));
        }
        return Output { text: lines.join("\n"), data: json!({ "batch": batch, "plugins": now }) };
    }
    if effects.is_empty() {
        lines.push(tr!("无变化"));
    }
    let mut unlocked: Vec<&Task> = Vec::new();
    for e in effects {
        if let Effect::Task(Change::Updated { before, after }) = e
            && b.holds_up(before)
            && let Some(t) = b.task(after.id)
            && !b.holds_up(t)
        {
            for a in b.after(t) {
                if b.status(a) == Status::Ready && !unlocked.iter().any(|u| u.id == a.id) {
                    unlocked.push(a);
                }
            }
        }
    }
    b.sort(&mut unlocked);
    match unlocked.as_slice() {
        [] => {}
        [t] => lines.push(tr!("解锁 {{task}}", task = text::item(b, t))),
        list => {
            let tasks = list.iter().map(|t| text::item(b, t)).collect::<Vec<_>>().join(&tr!("、"));
            lines.push(tr!("解锁 {{count}} 项：{{tasks}}", count = list.len(), tasks = tasks));
        }
    }
    if !unlocked.is_empty() {
        data["unlocked"] = unlocked.iter().map(|t| task_view(b, t)).collect();
    }
    let archived = effects.iter().filter_map(|e| match e {
        Effect::Folder(Change::Updated { before, after }) if before.archived_at.is_none() && after.archived_at.is_some() => Some(after.id),
        _ => None,
    });
    let mut held: Vec<&Task> = archived.flat_map(|f| b.held_by(f)).collect();
    b.sort(&mut held);
    held.dedup_by_key(|t| t.id);
    if !held.is_empty() {
        let items: Vec<String> = held.iter().map(|t| text::item(b, t)).collect();
        let tasks = log::listed(&items, LISTED);
        lines.push(tr!("别处仍有 {{count}} 项在等其中的事项：{{tasks}}", count = held.len(), tasks = tasks));
        data["still_waiting"] = held.iter().map(|t| task_view(b, t)).collect();
    }
    // Set now, a deadline later than a task after it is to be done by is most likely a mistake, or has that to be put off too.
    let set = |e: &Effect| match e {
        Effect::Task(Change::Created(t)) => Some(t.id),
        Effect::Task(Change::Updated { before, after }) if before.due != after.due => Some(after.id),
        Effect::Dependency(Link::Added(d)) => Some(d.before),
        _ => None,
    };
    let mut set: Vec<&Task> = effects.iter().filter_map(set).filter_map(|id| b.task(id)).filter(|t| t.due.is_some()).collect();
    b.sort(&mut set);
    set.dedup_by_key(|t| t.id);
    let due_by = if set.is_empty() { HashMap::new() } else { b.due_by() };
    let late: Vec<_> = set.into_iter().filter_map(|t| due_by.get(&t.id).map(|by| (t, *by))).collect();
    if !late.is_empty() {
        let items: Vec<String> = late.iter().map(|(t, by)| text::mention(b, t, false) + &text::due_by(b, t, *by)).collect();
        lines.push(tr!("晚于后续（reschedule 加 with_after 可将后续一并顺延）：{{items}}", items = log::listed(&items, LISTED)));
        let view = |(t, by): &(&Task, _)| {
            let mut v = task_view(b, t);
            v["due_by"] = text::due_by_view(*by);
            v
        };
        data["late"] = late.iter().map(view).collect();
    }
    lines.extend(kept);
    // One that changed nothing has nothing to undo.
    if let Some(batch) = batch
        && !effects.is_empty()
    {
        lines.push(tr!("批次 {{batch}}，可撤销", batch = batch));
    }
    Output { text: lines.join("\n"), data }
}
