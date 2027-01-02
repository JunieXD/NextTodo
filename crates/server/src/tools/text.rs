//! Text output: short lines meant for people and agents alike, in the account's language. See `docs/agent.md`.

use nexttodo_core::board::{Board, Status};
use nexttodo_core::holidays::Region;
use nexttodo_core::model::{
    AiJob, AiPictures, AiUse, BadgeText, BuiltIn, CardFace, CardRow, Date, Device, Due, DueAfter, Enabled, EnabledKind, Filter, FilterDue,
    FilterState, FolderId, Language, Manifest, NewTasks, Period, Permission, Plugin, Prefs, Remind, RemindBefore, RemindOn, Repeat,
    RepeatFrom, Site, SortBy, Tag, TagStyle, Task, Time, WeekStart, Weekdays,
};
use nexttodo_core::reminders::Zone;
use nexttodo_core::{i18n, lunar, tr};

use super::args::KeepChains;
use super::typed::{by_remind_text, remind_text};
use crate::reminders::Local;
use serde_json::{Value, json};

/// How much of a title is shown where a task is only mentioned, not listed.
pub(super) const SHORT: usize = 30;

/// `[可做]`, `[等 2 项]`, `[2026-11-14 09:30 起可做]`, both `[等 2 项，2026-11-14 起可做]`, `[已暂停]`,
/// `[已暂停：等房东回复]`, `[已归档]`, `[已完成]` or `[已放弃]`.
pub fn status_tag(b: &Board, t: &Task) -> String {
    let start = || start(t).expect("a time to wait for");
    let tag = match b.status(t) {
        Status::Ready => tr!("可做"),
        Status::Waiting { on, not_started: false } => tr!("等 {{count}} 项", count = on),
        Status::Waiting { on: 0, not_started: true } => tr!("{{when}} 起可做", when = start()),
        Status::Waiting { on, not_started: true } => tr!("等 {{count}} 项，{{when}} 起可做", count = on, when = start()),
        Status::Paused => t.pause_note.as_ref().map_or_else(|| tr!("已暂停"), |note| tr!("已暂停：{{note}}", note = note.as_str())),
        Status::Archived => tr!("已归档"),
        Status::Done => tr!("已完成"),
        Status::Dropped => tr!("已放弃"),
    };
    format!("[{}]", i18n::upper_first(&tag))
}

/// When it can be done from, `2026-11-14` or `2026-11-14 09:30`, if it says.
pub fn start(t: &Task) -> Option<String> {
    Some(moment(t.start.as_ref()?, t.start_time.as_ref()))
}

/// `2026-11-14`, or `2026-11-14 09:30` with a time.
pub fn moment(date: &Date, time: Option<&Time>) -> String {
    time.map_or_else(|| date.as_str().to_owned(), |time| format!("{} {}", date.as_str(), time.as_str()))
}

/// A reminder by the due as the app writes it: `截止时`, `提前 90 分钟`, `提前 3 小时`, `提前 2 天`,
/// `当天 09:00`, `前一天 20:00`, `提前 3 天 09:00`.
pub fn remind(r: &Remind) -> String {
    match r {
        Remind::Before(RemindBefore { before: 0 }) => tr!("截止时"),
        Remind::Before(RemindBefore { before }) => tr!("提前 {{amount}}", amount = amount(*before)),
        Remind::On(RemindOn { days: 0, time }) => tr!("当天 {{time}}", time = time.as_str()),
        Remind::On(RemindOn { days: 1, time }) => tr!("前一天 {{time}}", time = time.as_str()),
        Remind::On(RemindOn { days, time }) => tr!("提前 {{count}} 天 {{time}}", count = *days, time = time.as_str()),
    }
}

/// One by the start of the span: `开始时`, `开始前 90 分钟`, `开始当天 09:00`, `开始前一天 20:00`, `开始前 3 天 09:00`.
pub fn from_remind(r: &Remind) -> String {
    match r {
        Remind::Before(RemindBefore { before: 0 }) => tr!("开始时"),
        Remind::Before(RemindBefore { before }) => tr!("开始前 {{amount}}", amount = amount(*before)),
        Remind::On(RemindOn { days: 0, time }) => tr!("开始当天 {{time}}", time = time.as_str()),
        Remind::On(RemindOn { days: 1, time }) => tr!("开始前一天 {{time}}", time = time.as_str()),
        Remind::On(RemindOn { days, time }) => tr!("开始前 {{count}} 天 {{time}}", count = *days, time = time.as_str()),
    }
}

/// One by when it can be done from: `可做时`, `可做前 90 分钟`, `可做当天 09:00`, `可做前一天 20:00`, `可做前 3 天 09:00`.
pub fn start_remind(r: &Remind) -> String {
    match r {
        Remind::Before(RemindBefore { before: 0 }) => tr!("可做时"),
        Remind::Before(RemindBefore { before }) => tr!("可做前 {{amount}}", amount = amount(*before)),
        Remind::On(RemindOn { days: 0, time }) => tr!("可做当天 {{time}}", time = time.as_str()),
        Remind::On(RemindOn { days: 1, time }) => tr!("可做前一天 {{time}}", time = time.as_str()),
        Remind::On(RemindOn { days, time }) => tr!("可做前 {{count}} 天 {{time}}", count = *days, time = time.as_str()),
    }
}

/// `90 分钟`, `3 小时`, `2 天`: `minutes` in the largest unit that holds it whole.
fn amount(minutes: u32) -> String {
    match minutes {
        m if m % 1440 == 0 => tr!("{{count}} 天", count = m / 1440),
        m if m % 60 == 0 => tr!("{{count}} 小时", count = m / 60),
        m => tr!("{{count}} 分钟", count = m),
    }
}

/// How a folder lists its tasks (docs/design.md#排序), as the button on its page says it.
pub fn sort_by(by: Option<SortBy>) -> String {
    match by {
        None => tr!("自定义"),
        Some(SortBy::Due) => tr!("截止"),
        Some(SortBy::Start) => tr!("可做时间"),
        Some(SortBy::Created) => tr!("创建时间"),
    }
}

/// A device as the user knows it: `MacBook · 备注：办公室的电脑`.
pub fn device(d: &Device) -> String {
    let name = d.alias.as_ref().unwrap_or(&d.name).as_str().to_owned();
    match &d.note {
        Some(note) => tr!("{{name}} · 备注：{{note}}", name = name, note = note.as_str()),
        None => name,
    }
}

/// The settings that go with the account (docs/ui/settings.md#跟着账号的设置), a line each, and as the
/// `set_prefs` tool takes them, with the defaults of those not set.
/// The paths of the folders plugin `p` may read and change, those still there, when the user chose some.
pub fn scope(b: &Board, p: &Plugin) -> Option<Vec<String>> {
    p.scope.as_ref().map(|folders| folders.iter().filter(|f| b.folder(**f).is_some()).map(|f| b.path(Some(*f))).collect())
}

/// Those paths, after plugin `p`'s line: `；只能读写这些文件夹：/工作、/学习`.
pub fn scope_said(paths: &[String]) -> String {
    tr!("；只能读写这些文件夹：{{folders}}", folders = if paths.is_empty() { tr!("无") } else { paths.join(&tr!("、")) })
}

/// Built-in plugin `b`, on where `on` says, of the user's `devices`: “农历（lunar）：所有设备”.
/// Plugin `p` and where it is turned on: `农历（lunar）：所有设备`, `番茄钟 1.2.0（file/pomodoro）：所有手机`.
/// A card of plugin `plugin`'s, as `cards` lists it: `番茄钟 · 今天：3 个，今天专注了 75 分钟，进度 60%`.
pub fn card(plugin: &str, c: &CardFace) -> String {
    let mut said: Vec<String> = c.value.iter().map(|v| v.as_str().to_owned()).collect();
    said.push(c.text.as_str().to_owned());
    if let Some(p) = c.progress {
        said.push(tr!("进度 {{percent}}%", percent = (f64::from(p) * 100.0).round()));
    }
    tr!("{{plugin}} · {{title}}：{{said}}", plugin = plugin, title = c.title.as_str(), said = said.join(&tr!("，")))
}

/// A row of a card's own, under it: `- [x] 喝水：3/8，连续 12 天`.
pub fn card_row(r: &CardRow) -> String {
    let circle = r.done.map_or("", |done| if done { "[x] " } else { "[ ] " });
    let said: Vec<&str> = r.value.iter().map(|v| v.as_str()).chain(r.text.iter().map(|t| t.as_str())).collect();
    let title = r.title.as_str();
    format!(
        "- {circle}{}",
        if said.is_empty() { title.to_owned() } else { tr!("{{title}}：{{said}}", title = title, said = said.join(&tr!("，"))) }
    )
}

pub fn plugin(p: &Plugin, devices: &[Device]) -> String {
    let named = |id| {
        devices.iter().find(|d| d.id == id).map_or_else(|| id.to_string(), |d| d.alias.as_ref().unwrap_or(&d.name).as_str().to_owned())
    };
    let said = match &p.on {
        Enabled::Kind(EnabledKind::All) if p.id.built_in().is_some_and(BuiltIn::on_server) => tr!("已启用"),
        Enabled::Kind(EnabledKind::All) => tr!("所有设备"),
        Enabled::Kind(EnabledKind::Phones) => tr!("所有手机"),
        Enabled::Kind(EnabledKind::Computers) => tr!("所有电脑"),
        Enabled::Kind(EnabledKind::None) => tr!("未启用"),
        Enabled::Devices(ids) => ids.iter().map(|&id| named(id)).collect::<Vec<_>>().join(&tr!("、")),
    };
    tr!("{{name}}（{{id}}）：{{on}}", name = plugin_name(p), id = p.id.as_str(), on = said)
}

/// What plugin `m` may do, as installing it says (docs/design/plugins/permissions.md).
pub fn permissions(m: &Manifest) -> String {
    let said: Vec<String> = m
        .permissions
        .iter()
        .map(|p| match p {
            Permission::Read => tr!("读取事项、文件夹和共享"),
            Permission::Write => tr!("修改事项和文件夹"),
            Permission::Network if m.network.iter().any(|s| s.as_str() == "*") => tr!("连接任意网站"),
            Permission::Network => {
                tr!("连接 {{sites}}", sites = m.network.iter().map(Site::as_str).collect::<Vec<_>>().join(&tr!("、")))
            }
            Permission::Notify => tr!("发送通知"),
            Permission::Undo => tr!("撤销改动"),
            Permission::Attach => tr!("添加和删除附件"),
            Permission::Settings => tr!("修改设置"),
            Permission::Share => tr!("管理共享：把文件夹共享给别人、移除成员"),
            Permission::Ai => tr!("使用 AI：插件交给它的内容（可能包括事项）将发送给已设置的 AI 服务，按其服务商计费"),
            Permission::Clipboard => tr!("读取剪贴板里的文字"),
            Permission::Backup => tr!("读取完整的备份：所有事项、附件、设置和其他插件的数据"),
            Permission::Location => tr!("获取大致位置"),
            Permission::Microphone => tr!("使用麦克风录音"),
            Permission::Calendar => tr!("读取系统日历"),
        })
        .collect();
    if said.is_empty() { tr!("无需权限") } else { said.join(&tr!("；")) }
}

/// What plugin `p` is called, with the version installed of one not built in.
pub fn plugin_name(p: &Plugin) -> String {
    match &p.package {
        Some(k) => tr!("{{name}} {{version}}", name = k.manifest.name.of(i18n::speaking()), version = k.manifest.version.as_str()),
        None => p.id.built_in().map_or_else(|| p.id.as_str().to_owned(), BuiltIn::name),
    }
}

pub fn prefs(p: &Prefs, b: &Board) -> (Vec<String>, Value) {
    let defaults = p.reminders.clone();
    let of = |timed: bool| defaults.as_ref().map_or_else(Default::default, |d| (d.for_due(timed), d.for_from(timed), d.for_start(timed)));
    let (timed, dated) = (of(true), of(false));
    let listed = |(due, from, start): &(Vec<Remind>, Vec<Remind>, Vec<Remind>)| {
        let all: Vec<String> = due.iter().map(remind).chain(from.iter().map(from_remind)).chain(start.iter().map(start_remind)).collect();
        if all.is_empty() { tr!("不提醒") } else { all.join(&tr!("、")) }
    };
    let typed = |(due, from, start): &(Vec<Remind>, Vec<Remind>, Vec<Remind>)| {
        let by = |word: &'static str| move |r: &Remind| Value::from(by_remind_text(word, r));
        due.iter().map(remind_text).chain(from.iter().map(by("from"))).chain(start.iter().map(by("start"))).collect::<Vec<Value>>()
    };
    let words = |v: bool| if v { tr!("开") } else { tr!("关") };
    let none_or = |list: Vec<String>, by: String| if list.is_empty() { tr!("无") } else { list.join(&by) };
    let keep_done = p.keep_done.map_or(0, u8::from);
    let log_days = u16::from(p.log_days.unwrap_or_default());
    // A folder fixed and since deleted, archived, no longer shared or out of the folder tree: nothing goes there.
    let gone = p.add_to.as_ref().is_some_and(|a| a.folder.is_some_and(|id| !b.in_tree(id)));
    let add_to = p.add_to.as_ref().filter(|_| !gone).map(|a| b.path(a.folder));
    let tidy = p.tidy_prompts();
    // Those still there and shared with the user, deleted ones being nothing until they come back.
    let hidden: Vec<String> = p.hidden_from_next.iter().flatten().filter(|&&id| b.known(id)).map(|&id| b.path(Some(id))).collect();
    // Those still shared with the user; one they have left is no longer anything.
    let only_mine: Vec<String> = p.calendar_only_mine.iter().flatten().filter(|&&id| b.known(id)).map(|&id| b.path(Some(id))).collect();
    // As `set_prefs` takes them: folders by path, those gone left out (docs/design/tags.md#保存的筛选).
    let filters: Vec<(&Filter, Vec<String>)> = p
        .filters
        .iter()
        .flat_map(|f| f.get())
        .map(|f| (f, f.folders.iter().filter(|f| f.is_none_or(|id| b.known(id))).map(|&f| b.path(f)).collect()))
        .collect();
    let styles = p.tag_styles.as_ref().map_or(&[][..], |s| s.get());
    let style_text = |s: &TagStyle| {
        let parts: Vec<String> = s
            .group
            .as_ref()
            .map(|g| tr!("分组 {{group}}", group = g.as_str()))
            .into_iter()
            .chain(s.color.map(String::from))
            .chain(s.mark.then(|| tr!("在月历上标出")))
            .chain(s.countdown.then(|| tr!("倒数日")))
            .collect();
        tr!("{{v1}}（{{v2}}）", v1 = format!("#{}", s.name.as_str()), v2 = parts.join(&tr!("，")))
    };
    let filter_text = |(f, _): &(&Filter, Vec<String>)| {
        let path = |&id: &FolderId| b.known(id).then(|| b.path(Some(id)));
        let tag = |t: &Tag| format!("#{}", t.as_str());
        let text = |t: &BadgeText| t.as_str().to_owned();
        let out = |what: String| tr!("不含 {{what}}", what = what);
        let due = f.by_due().map(|by| {
            let due = match by.due {
                FilterDue::Today => tr!("今天"),
                FilterDue::Tomorrow => tr!("明天"),
                FilterDue::Week => tr!("{{count}} 天内", count = by.days.map_or(7, u16::from)),
                FilterDue::Never => return tr!("无截止"),
            };
            if by.undated { tr!("{{due}}和无截止", due = due) } else { due }
        });
        // The root ticked says no more than that all are there but those taken out, or what is right in it.
        let root = f.direct && (f.folders.is_empty() || f.folders.contains(&None));
        let parts: Vec<String> = (due.into_iter())
            .chain(root.then(|| b.path(None)))
            .chain(f.folders.iter().flatten().filter_map(path))
            .chain(f.direct.then(|| tr!("不含子文件夹")))
            .chain(f.except_folders.iter().filter_map(path).map(out))
            .chain(f.starred.then(|| tr!("标星", context = "filter")))
            .chain(if f.every_tag { vec![f.tags.iter().map(tag).collect::<Vec<_>>().join("+")] } else { f.tags.iter().map(tag).collect() })
            .chain(f.except_tags.iter().map(tag).map(out))
            .chain(f.badges.values().flatten().map(text))
            .chain(f.except_badges.values().flatten().map(text).map(out))
            .chain(f.state.map(|s| if s == FilterState::Ready { tr!("可做") } else { tr!("等待中") }))
            .chain(f.assignee.as_ref().map(|who| match who.as_deref() {
                None => tr!("无人负责"),
                Some(id) if id == b.me() => tr!("我负责"),
                Some(id) => tr!("{{name}}负责", name = usernames(b, &[id.to_owned()])[0]),
            }))
            .chain(f.idle.map(|n| tr!("{{count}} 天没动", count = u16::from(n))))
            .collect();
        let picks = if parts.is_empty() { tr!("全部") } else { parts.join(&tr!("、")) };
        let said = tr!("{{v1}}（{{v2}}）", v1 = f.name.as_str(), v2 = picks);
        if f.page.is_some() { tr!("{{filter}}，显示为页面", filter = said) } else { said }
    };
    let language = match p.language {
        None => tr!("跟随系统"),
        // Each in its own name, as the settings write them.
        Some(Language::Zh) => "简体中文".to_owned(),
        Some(Language::En) => "English".to_owned(),
    };
    let adding = match (gone, &add_to) {
        (true, _) => tr!("固定的文件夹已不在或已归档，改用默认位置"),
        (false, Some(path)) => path.clone(),
        (false, None) => tr!("上次选的文件夹"),
    };
    let lines = vec![
        tr!("语言：{{language}}", language = language),
        tr!("有具体时间的事项默认提醒：{{reminders}}", reminders = listed(&timed)),
        tr!("仅有日期的事项默认提醒：{{reminders}}", reminders = listed(&dated)),
        tr!("一周的第一天：{{day}}", day = if p.week_start == Some(WeekStart::Sunday) { tr!("周日") } else { tr!("周一") }),
        tr!(
            "时间轴显示的钟点：{{hours}}",
            hours = p.time_grid_hours.as_ref().map_or_else(|| tr!("全天"), |h| h.as_str().replace('-', ":00–") + ":00")
        ),
        tr!("时区：{{zone}}", zone = p.fixed_time_zone.as_ref().map_or_else(|| tr!("跟随设备"), |z| z.as_str().to_owned())),
        tr!("节假日的地区：{{region}}", region = p.region().name()),
        tr!("所有事项显示倒数日：{{on}}", on = words(p.countdown_all == Some(true))),
        tr!("保留最近完成的事项：{{count}} 项", count = keep_done),
        tr!("改动记录保留：{{count}} 天", count = log_days),
        tr!(
            "一串结束前保留在原处：{{place}}",
            place = match KeepChains::from(p.keep_chains) {
                KeepChains::None => tr!("不保留", context = "chains"),
                KeepChains::Folders => tr!("文件夹中"),
                KeepChains::All => tr!("文件夹和“接下来”中"),
            }
        ),
        tr!("重复事项做完后，第二天再列出下一次：{{on}}", on = words(p.rest_repeats == Some(true))),
        tr!("快速添加到：{{folder}}", folder = adding),
        tr!(
            "新事项位置：{{at}}",
            at = match p.new_tasks.unwrap_or_default() {
                NewTasks::Top => tr!("最前"),
                NewTasks::Bottom => tr!("最后"),
            }
        ),
        tr!("根目录的排序方式：{{by}}", by = sort_by(p.root_sort_by)),
        tr!("根目录在界面上显示为：{{name}}", name = p.root_name.as_ref().map_or_else(|| tr!("根目录"), |n| n.as_str().to_owned())),
        tr!("不在“接下来”中显示的文件夹：{{folders}}", folders = none_or(hidden.clone(), tr!("、"))),
        tr!("日历中仅列出我的事项的共享文件夹：{{folders}}", folders = none_or(only_mine.clone(), tr!("、"))),
        tr!("AI 整理的快捷指令：{{prompts}}", prompts = none_or(tidy.iter().map(|t| t.name.as_str().to_owned()).collect(), tr!("、"))),
        tr!("保存的筛选：{{filters}}", filters = none_or(filters.iter().map(filter_text).collect(), tr!("；"))),
        tr!("标签的颜色和标记：{{styles}}", styles = none_or(styles.iter().map(style_text).collect(), tr!("、"))),
        tr!(
            "AI 整理识别过的图片：{{kept}}",
            kept = match p.ai_pictures.unwrap_or_default() {
                AiPictures::Keep => tr!("保留"),
                AiPictures::Drop => tr!("不保留"),
                AiPictures::Auto => tr!("AI 判断"),
            }
        ),
    ];
    let mut data = json!({
        "language": p.language,
        "remind_timed": typed(&timed),
        "remind_dated": typed(&dated),
        "week_start": p.week_start.unwrap_or(WeekStart::Monday),
        "time_grid_hours": p.time_grid_hours,
        "time_zone": p.fixed_time_zone,
        "holiday_region": p.region(),
        "countdown_all": p.countdown_all == Some(true),
        "keep_done": keep_done,
        "log_days": log_days,
        "keep_chains": KeepChains::from(p.keep_chains),
        "rest_repeats": p.rest_repeats == Some(true),
        "add_to": add_to,
        "new_tasks": p.new_tasks.unwrap_or_default(),
        "root_sort_by": p.root_sort_by,
        "root_name": p.root_name,
        "root_color": p.root_color,
        "root_icon": p.root_icon,
        "hidden_from_next": hidden,
        "calendar_only_mine": only_mine,
        "tidy_prompts": tidy,
        "filters": filters
            .iter()
            .map(|(f, folders)| {
                let mut v = json!({ "name": f.name, "folders": folders, "tags": f.tags });
                if f.page.is_some() {
                    v["page"] = json!(true);
                }
                if let Some(due) = f.due {
                    v["due"] = json!(due);
                }
                if let Some(days) = f.days {
                    v["days"] = json!(days);
                }
                if f.undated {
                    v["undated"] = json!(true);
                }
                if f.direct {
                    v["direct"] = json!(true);
                }
                if f.starred {
                    v["starred"] = json!(true);
                }
                if !f.badges.is_empty() {
                    v["badges"] = json!(f.badges);
                }
                let except: Vec<String> = f.except_folders.iter().filter(|&&id| b.known(id)).map(|&id| b.path(Some(id))).collect();
                if !except.is_empty() {
                    v["except_folders"] = json!(except);
                }
                if !f.except_tags.is_empty() {
                    v["except_tags"] = json!(f.except_tags);
                }
                if !f.except_badges.is_empty() {
                    v["except_badges"] = json!(f.except_badges);
                }
                if f.every_tag {
                    v["every_tag"] = json!(true);
                }
                if let Some(state) = f.state {
                    v["state"] = json!(state);
                }
                if let Some(who) = &f.assignee {
                    v["assignee"] = match who.as_deref() {
                        None => json!("nobody"),
                        Some(id) if id == b.me() => json!("me"),
                        Some(id) => json!(usernames(b, &[id.to_owned()])[0]),
                    };
                }
                if let Some(n) = f.idle {
                    v["idle"] = json!(n);
                }
                v
            })
            .collect::<Vec<_>>(),
        "tag_styles": styles,
        "ai_pictures": p.ai_pictures.unwrap_or_default(),
    });
    if gone {
        data["add_to_gone"] = true.into();
    }
    (lines, data)
}

/// All its reminders, as the app writes them: by the due, by the start of its span, by when it can be
/// done from, then at times of their own (`2026-12-15 10:00`).
pub fn reminders(t: &Task) -> Vec<String> {
    let at = t.remind_at.iter().map(|r| moment(&r.date, Some(&r.time)));
    let from = t.due.as_ref().map_or_else(Vec::new, Due::from_reminders);
    t.reminders()
        .iter()
        .map(remind)
        .chain(from.iter().map(from_remind))
        .chain(t.start_reminders.iter().map(start_remind))
        .chain(at)
        .collect()
}

/// `2026-12-21 14:00–15:00`, `2026-12-21 22:00 – 2026-12-22 02:00`, `2026-11-20 18:00`: when it is due, from the
/// start of its span if it has one.
pub fn span(d: &Due) -> String {
    let end = moment(&d.date, d.time());
    match &d.from {
        Some(f) if f.date == d.date => format!("{}–{}", moment(&f.date, f.time()), d.time().expect("timed on one day").as_str()),
        Some(f) => format!("{} – {end}", moment(&f.date, f.time())),
        None => end,
    }
}

/// `2026-11-20 18:00`, a span `2026-12-21 14:00–15:00`, `2026-12-21 22:00 – 2026-12-22 02:00`, `2026-12-01 –
/// 2026-12-15`, as `edit` reads them back; with how it repeats: `2026-11-20，每周`, `2026-11-20，每天，到
/// 2026-12-19`, `2026-12-18，每月（仅修改本次，原为 2026-12-15）`; by the lunar calendar with the lunar date
/// too, `2027-09-15（农历八月十五），每年农历八月十五`.
pub fn due(d: &Due) -> String {
    let mut s = span(d);
    if let Some(r) = &d.repeat {
        if matches!(r.period, Period::LunarMonth(_)) {
            s = tr!("{{v1}}（{{v2}}）", v1 = s, v2 = lunar_date(&d.date));
        }
        s = tr!("{{due}}，{{repeat}}", due = s, repeat = repeat(r, d.usual()));
        if let Some(from) = &r.moved_from {
            s = tr!("{{v1}}（{{v2}}）", v1 = s, v2 = tr!("仅修改本次，原为 {{date}}", date = from.as_str()));
        }
    }
    s
}

/// `农历八月十五`: the lunar date, whose names are written in Chinese in every language
/// (docs/design/languages.md#翻译哪些).
fn lunar_date(date: &Date) -> String {
    tr!("农历{{v1}}", v1 = date.lunar().expect("a lunar repeat's due date is in the table"))
}

/// `前置完成后 3 天内`, `前置完成当天 18:00`.
pub fn due_after(a: &DueAfter) -> String {
    let days = if a.days == 0 { tr!("前置完成当天") } else { tr!("前置完成后 {{count}} 天内", count = a.days) };
    a.at.as_ref().map_or(days.clone(), |at| format!("{days} {}", at.time.as_str()))
}

/// When a task is due: `2026-11-20 18:00`, as `due` writes it, `2026-12-24（前置完成后 30 天内）` once its
/// prerequisites gave it the date, `前置完成后 30 天内` before.
pub fn deadline(t: &Task) -> Option<String> {
    match (&t.due, &t.due_after) {
        (Some(d), Some(a)) => Some(tr!("{{v1}}（{{v2}}）", v1 = due(d), v2 = due_after(a))),
        (Some(d), None) => Some(due(d)),
        (None, Some(a)) => Some(due_after(a)),
        (None, None) => None,
    }
}

/// `每天`, `每 2 周`, `每个工作日`, `每个法定工作日`, `单休（香港）`, `大小周`, `每周一、三、五，按调休`, `4 天一轮的第 1、2 天`,
/// `每 2 周的周二、四`, `每 2 周轮流：周一、三；周二、四` (from the week of `due`), `每月 1、15 号`, `每月 15 号、最后一天`,
/// `每月最后一个周五`, `每年五月的第二个周日`, `每年`, `每 3 个月，从完成那天算`, `每天，到 2026-12-19`; by the lunar calendar,
/// `农历每月初一、十五`, `每年农历八月十五`, its month that of the task `due`. The web app's `repeatLabel` has them so too, but
/// for the last day.
pub fn repeat(r: &Repeat, due: &Date) -> String {
    let names = |days: u8| (0..7).filter(|&i| days & 1 << i != 0).map(i18n::weekday).collect::<Vec<_>>().join(&tr!("、"));
    let region = r.period.region();
    let named = match (r.every.get(), &r.period) {
        (1, &Period::Week(Some((Weekdays::WORKDAYS, Some(_))))) => Some(tr!("每个法定工作日")),
        (1, &Period::Week(Some((Weekdays::SIX_DAYS, Some(_))))) => Some(tr!("单休")),
        (1, &Period::Week(Some((Weekdays::WEEKEND, Some(_))))) => Some(tr!("休息日")),
        (2, &Period::Turns(turns, _, Some(_))) if alternate(turns.week(0), turns.week(1)) => Some(tr!("大小周")),
        _ => None,
    };
    let every = match (r.every.get(), &r.period) {
        _ if named.is_some() => named.clone().expect("named"),
        (n, Period::LunarMonth(days)) => {
            let days: Vec<String> = Vec::from(*days).into_iter().map(|d| lunar::day_name(d.into())).collect();
            let days = days.join(&tr!("、"));
            let month = || lunar::month_name(due.lunar().expect("a lunar repeat's due date is in the table").month);
            match n {
                1 => tr!("农历每月{{days}}", days = days),
                12 => tr!("每年农历{{month}}{{days}}", month = month(), days = days),
                n if n % 12 == 0 => tr!("每 {{count}} 年的农历{{month}}{{days}}", count = n / 12, month = month(), days = days),
                n => tr!("农历每 {{count}} 个月的{{days}}", count = n, days = days),
            }
        }
        (1, Period::Week(Some((Weekdays::WORKDAYS, None)))) => tr!("每个工作日"),
        (n, Period::Shift(days, _)) => {
            let days = Vec::from(*days).iter().map(u8::to_string).collect::<Vec<_>>().join(&tr!("、"));
            tr!("{{count}} 天一轮的第 {{days}} 天", count = n, days = days)
        }
        (n, Period::Week(Some((days, _)))) => {
            let names = names(days.bits());
            if n == 1 { tr!("每周{{names}}", names = names) } else { tr!("每 {{count}} 周的周{{names}}", count = n, names = names) }
        }
        (n, Period::Turns(turns, first, _)) => {
            let monday = |d: &Date| d.minus(d.weekday());
            let at = u32::try_from((monday(due).days_after(&monday(first)) / 7).rem_euclid(i64::from(n))).expect("under 4");
            let weeks = (0..n)
                .map(|w| match turns.week((at + w) % n) {
                    0 => tr!("无"),
                    days => tr!("周{{names}}", names = names(days)),
                })
                .collect::<Vec<_>>()
                .join(&tr!("；"));
            tr!("每 {{count}} 周轮流：{{weeks}}", count = n, weeks = weeks)
        }
        (n, Period::Month(Some(days))) => {
            // The 31st is the last day of every month.
            let (last, days): (Vec<u8>, Vec<u8>) = Vec::from(*days).into_iter().partition(|&d| d == 31);
            let days = days.iter().map(u8::to_string).collect::<Vec<_>>().join(&tr!("、"));
            match (n, days.is_empty(), last.is_empty()) {
                (1, true, _) => tr!("每月最后一天"),
                (1, false, true) => tr!("每月 {{days}} 号", days = days),
                (1, false, false) => tr!("每月 {{days}} 号、最后一天", days = days),
                (n, true, _) => tr!("每 {{count}} 个月的最后一天", count = n),
                (n, false, true) => tr!("每 {{count}} 个月的 {{days}} 号", count = n, days = days),
                (n, false, false) => tr!("每 {{count}} 个月的 {{days}} 号、最后一天", count = n, days = days),
            }
        }
        (n, Period::Nth(nths, days)) => {
            let words = [tr!("第一"), tr!("第二"), tr!("第三"), tr!("第四"), tr!("最后一")];
            let nths = (1..=5).zip(words).filter(|&(o, _)| nths.has(o)).map(|(_, w)| w).collect::<Vec<_>>().join(&tr!("、"));
            let days = names(days.bits());
            let month = || i18n::month(due.month());
            match n {
                1 => tr!("每月{{nths}}个周{{days}}", nths = nths, days = days),
                12 => tr!("每年{{month}}的{{nths}}个周{{days}}", month = month(), nths = nths, days = days),
                n if n % 12 == 0 => {
                    tr!("每 {{count}} 年{{month}}的{{nths}}个周{{days}}", count = n / 12, month = month(), nths = nths, days = days)
                }
                n => tr!("每 {{count}} 个月的{{nths}}个周{{days}}", count = n, nths = nths, days = days),
            }
        }
        (12, Period::Month(None)) => tr!("每年"),
        (n, Period::Month(None)) if n % 12 == 0 => tr!("每 {{count}} 年", count = n / 12),
        (1, Period::Hour) => tr!("每小时"),
        (1, Period::Day) => tr!("每天"),
        (1, Period::Week(None)) => tr!("每周"),
        (1, Period::Month(None)) => tr!("每月"),
        (n, Period::Minute) => tr!("每 {{count}} 分钟", count = n),
        (n, Period::Hour) => tr!("每 {{count}} 小时", count = n),
        (n, Period::Day) => tr!("每 {{count}} 天", count = n),
        (n, Period::Week(None)) => tr!("每 {{count}} 周", count = n),
        (n, Period::Month(None)) => tr!("每 {{count}} 个月", count = n),
    };
    let every = match (region, named) {
        (None, _) => every,
        (Some(Region::CHINA), Some(_)) => every,
        (Some(region), Some(_)) => tr!("{{v1}}（{{v2}}）", v1 = every, v2 = region.name()),
        (Some(Region::CHINA), None) => tr!("{{repeat}}，按调休", repeat = every),
        (Some(region), None) => tr!("{{repeat}}，按调休（{{region}}）", repeat = every, region = region.name()),
    };
    let every = match r.from {
        RepeatFrom::Due => every,
        RepeatFrom::Done if r.minutes().is_some() => tr!("{{repeat}}，从完成那时算", repeat = every),
        RepeatFrom::Done => tr!("{{repeat}}，从完成那天算", repeat = every),
    };
    match &r.until {
        Some(until) => tr!("{{repeat}}，到 {{until}}", repeat = every, until = until.as_str()),
        None => every,
    }
}

/// Whether two weeks in turn are a 大小周's: Monday to Saturday and Monday to Friday, either first.
fn alternate(a: u8, b: u8) -> bool {
    let (six, five) = (Weekdays::SIX_DAYS.bits(), Weekdays::WORKDAYS.bits());
    (a, b) == (six, five) || (a, b) == (five, six)
}

/// `#12 [可做] 出设计稿 ⭐ · /工作 · 负责 bob · 截止 2026-11-20 18:00 · 第 1/3 步 · 解锁 1 项 · 标签 早上、电话`,
/// with the step where it is given.
pub fn task_line(b: &Board, t: &Task, folder: bool, status: bool, step: Option<(usize, usize)>) -> String {
    let mut line = b.label(t);
    if status {
        line += &format!(" {}", status_tag(b, t));
    }
    line += &format!(" {}", titled(t));
    if folder {
        line += &format!(" · {}", b.path(t.folder_id));
    }
    if !t.assignees.is_empty() {
        line += &format!(" · {}", tr!("负责 {{names}}", names = usernames(b, &t.assignees).join(&tr!("、"))));
    }
    if let Some(d) = deadline(t) {
        line += &format!(" · {}", tr!("截止 {{when}}", when = d));
    }
    if let Some((n, of)) = step {
        line += &format!(" · {}", tr!("第 {{n}}/{{of}} 步", n = n, of = of));
    }
    match b.unlocks(t).len() {
        0 => {}
        n => line += &format!(" · {}", tr!("解锁 {{count}} 项", count = n)),
    }
    if !t.tags.is_empty() {
        line += &format!(" · {}", tr!("标签 {{tags}}", tags = tag_names(&t.tags)));
    }
    line
}

/// `早上、电话`.
pub fn tag_names(tags: &[Tag]) -> String {
    tags.iter().map(Tag::as_str).collect::<Vec<_>>().join(&tr!("、"))
}

/// ` · 后续 #12 写报告 2026-11-30 18:00 截止`, ` · 后续 #12 开会 2026-11-30 14:00 开始`, or ` · 截止晚于后续 #12 写报告
/// （2026-11-30 18:00）`, ` · 截止晚于后续 #12 开会的开始（2026-11-30 14:00）`: what of `by`, after `t`, `t` is to make,
/// its due date `d` or the start of its span (docs/design/dates.md#后续的截止).
pub fn due_by(b: &Board, t: &Task, (by, d): (&Task, &Due)) -> String {
    let what = format!("{} {}", b.label(by), excerpt(by.title.as_str(), SHORT));
    let said = match (&d.from, t.due.is_some()) {
        (None, true) => tr!("截止晚于后续 {{what}}（{{when}}）", what = what, when = moment(&d.date, d.time())),
        (None, false) => tr!("后续 {{what}} {{when}} 截止", what = what, when = moment(&d.date, d.time())),
        (Some(f), true) => tr!("截止晚于后续 {{what}}的开始（{{when}}）", what = what, when = moment(&f.date, f.time())),
        (Some(f), false) => tr!("后续 {{what}} {{when}} 开始", what = what, when = moment(&f.date, f.time())),
    };
    format!(" · {said}")
}

/// The data of what of `by` the task before it is to make, its due date `d` or the start of its span, `from`;
/// with `by`'s tags, by which the widgets write it as the days left or not (docs/ui.md#事项行).
pub fn due_by_view((by, d): (&Task, &Due)) -> Value {
    let (date, time) = d.from.as_ref().map_or((&d.date, d.time()), |f| (&f.date, f.time()));
    let mut v = json!({ "date": date, "number": by.number, "title": by.title });
    if let Some(time) = time {
        v["time"] = json!(time);
    }
    if d.from.is_some() {
        v["from"] = true.into();
    }
    if !by.tags.is_empty() {
        v["tags"] = json!(by.tags);
    }
    v
}

/// The usernames of people by user id.
pub fn usernames<'a>(b: &Board<'a>, ids: &'a [String]) -> Vec<&'a str> {
    ids.iter().map(|id| b.person(id).map_or(id.as_str(), |p| p.username.as_str())).collect()
}

/// `#12 [可做] 出设计稿 · /工作`: a task mentioned, by its title shortened.
pub fn mention(b: &Board, t: &Task, folder: bool) -> String {
    let mut line = format!("{} {} {}", b.label(t), status_tag(b, t), excerpt(t.title.as_str(), SHORT));
    if folder {
        line += &format!(" · {}", b.path(t.folder_id));
    }
    line
}

fn status_value(s: &Status) -> &'static str {
    match s {
        Status::Ready => "ready",
        Status::Waiting { .. } => "waiting",
        Status::Paused => "paused",
        Status::Archived => "archived",
        Status::Done => "done",
        Status::Dropped => "dropped",
    }
}

/// A task as what something else is of, an attachment say: its number, title and status, and whose it is
/// in a folder someone else shares.
pub fn task_brief(b: &Board, t: &Task) -> Value {
    let mut v = json!({ "number": t.number, "title": t.title, "status": status_value(&b.status(t)) });
    if let Some(owner) = foreign(b, t) {
        v["owner"] = owner.into();
    }
    v
}

/// The title, with a star after it when the task is starred (docs/design/tags.md#星标).
pub fn titled(t: &Task) -> String {
    if t.starred { format!("{} ⭐", t.title.as_str()) } else { t.title.as_str().to_owned() }
}

/// The data for a task in lists, without the fields that have nothing to say.
pub fn task_view(b: &Board, t: &Task) -> Value {
    let status = b.status(t);
    let mut v = json!({
        "id": t.id, "number": t.number, "title": t.title, "folder": b.path(t.folder_id),
        "status": status_value(&status),
    });
    if let Some(owner) = foreign(b, t) {
        v["owner"] = owner.into();
    }
    if !t.assignees.is_empty() {
        v["assignees"] = usernames(b, &t.assignees).into();
    }
    if !t.tags.is_empty() {
        v["tags"] = json!(t.tags);
    }
    if t.starred {
        v["starred"] = true.into();
    }
    if let Some(note) = &t.pause_note {
        v["pause_note"] = json!(note);
    }
    if let Status::Waiting { on, .. } = status
        && on > 0
    {
        v["waiting_on"] = on.into();
    }
    match b.unlocks(t).len() {
        0 => {}
        n => v["unlocks"] = n.into(),
    }
    if let Some(s) = &t.start {
        v["start"] = json!(s);
    }
    if let Some(time) = &t.start_time {
        v["start_time"] = json!(time);
    }
    if let Some(d) = &t.due {
        v["due"] = json!(d);
    }
    if let Some(a) = &t.due_after {
        v["due_after"] = json!(a);
    }
    if !t.start_reminders.is_empty() {
        v["start_reminders"] = json!(t.start_reminders);
    }
    if !t.remind_at.is_empty() {
        v["remind_at"] = json!(t.remind_at);
    }
    if let Some(at) = t.done_at {
        v["done_at"] = at.into();
    }
    // As the task has it, which the apps tell the time by (`occurrence`), deleted records counted.
    if let Some(c) = &t.completions {
        v["completions"] = json!(c);
    }
    v
}

/// The username of whose a task is, when it is someone else's.
fn foreign<'a>(b: &Board<'a>, t: &Task) -> Option<&'a str> {
    let owner = b.owner(t);
    (owner != b.me()).then(|| b.person(owner).map_or(owner, |p| p.username.as_str()))
}

/// The first line of `s`, cut to `max` characters, with `…` when anything was left out.
pub fn excerpt(s: &str, max: usize) -> String {
    let s = s.trim();
    let first = s.lines().next().unwrap_or_default();
    let short: String = first.chars().take(max).collect();
    if short.len() < s.len() { format!("{short}…") } else { short }
}

/// A count of tokens, as the web app's `AiUsage` writes it: in Chinese in 万 and 亿 once that large,
/// elsewhere in thousands, millions and billions, `31.2K`; to one decimal place.
pub fn count(n: i64) -> String {
    let units: &[(f64, &str)] = match i18n::speaking() {
        Language::Zh => &[(1e8, " 亿"), (1e4, " 万")],
        Language::En => &[(1e9, "B"), (1e6, "M"), (1e3, "K")],
    };
    let Some(&(unit, of)) = units.iter().find(|(unit, _)| n as f64 >= *unit) else { return n.to_string() };
    let x = format!("{:.1}", n as f64 / unit);
    format!("{}{of}", x.strip_suffix(".0").unwrap_or(&x))
}

/// Someone the user's data no longer knows: no longer sharing a folder with them, or deleted
/// (docs/design.md#账号).
pub fn left() -> String {
    tr!("已离开的成员")
}

/// How long ago, without needing the reader's time zone.
pub fn ago(now: i64, then: i64) -> String {
    match (now - then).max(0) / 1000 {
        s if s < 60 => tr!("刚刚"),
        s if s < 3600 => tr!("{{count}} 分钟前", count = s / 60),
        s if s < 86_400 => tr!("{{count}} 小时前", count = s / 3600),
        s => tr!("{{count}} 天前", count = s / 86_400),
    }
}

/// How long `t` took to being done from being created, or from when it could be done or its span started in `zone`, had that
/// come, the last of them (docs/design.md#完成时间), as `fixtures/took.json` has it; none for one given up or repeated.
pub fn took(t: &Task, zone: Option<&Local>) -> Option<String> {
    if t.dropped || t.completions.is_some() {
        return None;
    }
    let done = t.done_at?;
    let midnight = Time::try_from("00:00".to_owned()).expect("HH:MM");
    let at = |date: &Date, time: Option<&Time>| zone?.moment(date, time.unwrap_or(&midnight));
    let start = t.start.as_ref().and_then(|date| at(date, t.start_time.as_ref()));
    let from = t.due.as_ref().and_then(|due| due.from.as_ref()).and_then(|from| at(&from.date, from.time()));
    duration(done - [start, from].into_iter().flatten().filter(|at| *at <= done).fold(t.created_at, i64::max))
}

/// `45 分钟`, `3 小时 20 分钟`, `2 天 4 小时`, as `fixtures/duration.json` has them; none under a minute.
fn duration(ms: i64) -> Option<String> {
    let m = ms.div_euclid(60_000);
    if m < 1 {
        return None;
    }
    let and = |first: String, then: Option<String>| then.map_or(first.clone(), |then| format!("{first} {then}"));
    let minutes = |n: i64| tr!("{{count}} 分钟", count = n);
    let hours = |n: i64| tr!("{{count}} 小时", count = n);
    Some(match m {
        ..60 => minutes(m),
        60..1440 => and(hours(m / 60), (m % 60 > 0).then(|| minutes(m % 60))),
        _ => and(tr!("{{count}} 天", count = m / 1440), (m / 60 % 24 > 0).then(|| hours(m / 60 % 24))),
    })
}

/// A file's size as people read it: `820 B`, `320 KB`, `1.2 MB`.
pub fn size(bytes: u32) -> String {
    const KB: u32 = 1024;
    const MB: u32 = KB * KB;
    match bytes {
        0..KB => format!("{bytes} B"),
        KB..MB => format!("{} KB", bytes.div_ceil(KB)),
        _ => format!("{:.1} MB", f64::from(bytes) / f64::from(MB)).replace(".0 MB", " MB"),
    }
}

/// `#12 出设计稿`, the title shortened.
pub fn item(b: &Board, t: &Task) -> String {
    format!("{} {}", b.label(t), excerpt(t.title.as_str(), SHORT))
}

/// How the app's AI uses a plugin, after what else is said of it: nothing where it asks first, as ever.
pub fn ai_use(p: &Plugin) -> String {
    match p.ai {
        AiUse::Confirm => String::new(),
        AiUse::Run => tr!("；AI 直接执行它的动作"),
        AiUse::Off => tr!("；AI 不使用它"),
    }
}

/// An AI job by the start of its text.
pub fn job_item(j: &AiJob) -> String {
    if j.text.as_str().trim().is_empty() { tr!("仅有附件") } else { format!("“{}”", excerpt(j.text.as_str(), 20)) }
}

#[cfg(test)]
mod tests {
    use nexttodo_core::model::Task;
    use nexttodo_core::reminders::Zone;
    use serde_json::{Value, json};

    use crate::reminders::Local;

    #[derive(serde::Deserialize)]
    struct Case {
        ms: i64,
        text: Option<String>,
    }

    #[test]
    fn durations_read_as_the_fixture_has_them() {
        let cases: Vec<Case> = serde_json::from_str(include_str!("../../../../fixtures/duration.json")).unwrap();
        for c in cases {
            assert_eq!(super::duration(c.ms), c.text, "{}", c.ms);
        }
    }

    #[test]
    fn how_long_a_task_took_reads_as_the_fixture_has_it() {
        let zone = Local::named("Asia/Shanghai").unwrap();
        let at = |s: &Value| {
            let (date, time) = s.as_str().unwrap().split_once(' ').unwrap();
            zone.moment(&date.to_owned().try_into().unwrap(), &time.to_owned().try_into().unwrap()).unwrap()
        };
        let cases: Vec<Value> = serde_json::from_str(include_str!("../../../../fixtures/took.json")).unwrap();
        for c in cases {
            let me = "019a4b2c-0000-7000-8000-0000000000ee";
            let mut t = json!({
                "id": "019a4b2c-0000-7000-8000-000000000001", "number": 1, "folder_id": null, "title": "写周报", "description": "", "due": null, "sort_key": "a0",
                "created_at": at(&c["created"]), "done_at": at(&c["done"]), "dropped": false, "updated_at": 0, "assignees": [],
                "created_by": me, "updated_by": me, "created_via": null, "updated_via": null,
            });
            t.as_object_mut().unwrap().extend(c["task"].as_object().cloned().unwrap_or_default());
            let t: Task = serde_json::from_value(t).unwrap();
            assert_eq!(super::took(&t, Some(&zone)).as_deref(), c["text"].as_str(), "{}", c["why"]);
        }
    }
}
