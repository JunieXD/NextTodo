//! Tools that only read.

mod account;
mod agenda;
mod graph;
mod history;
mod lists;
mod plugins;
mod task;

pub use account::{ai_usage, devices, jobs, prefs};
pub use agenda::{agenda, recap};
pub use graph::graph;
pub use history::log;
pub use lists::{list, next, search, tags, tree};
pub use plugins::{cards, plugins};
pub use task::{attachment, attachments, show};

use std::collections::HashMap;

use nexttodo_core::board::{Board, Snapshot};
use nexttodo_core::model::{BadgePlace, Enabled, FilterDue, FilterState, Filters, Package, Picks, PluginId, Share, TaskId};
use nexttodo_core::{i18n, tr};
use rusqlite::Connection;
use serde_json::{Value, json};

use super::args::Asked;
use super::text::{self, usernames};
use super::{assignee, find_folder, open_folder};
use crate::error::ApiError;
use crate::store;

/// How many tasks a list shows, unless told otherwise.
const LIMIT: u32 = 50;

/// How many tasks a list shows: `limit`, or 50.
fn limit(limit: Option<u32>) -> Result<usize, ApiError> {
    match limit.unwrap_or(LIMIT) {
        n @ 1..=500 => Ok(n as usize),
        _ => Err(ApiError::invalid(tr!("limit 须在 1 到 500 之间"), Some("limit".into()))),
    }
}

/// Task lines, and the last one saying how many more there are when `total` is more than shown.
fn listed(mut lines: Vec<String>, shown: usize, total: usize) -> Vec<String> {
    if total > shown {
        lines.push(tr!("另有 {{count}} 项未列出，可调大 limit", count = total - shown));
    }
    lines
}

/// Who shares a folder with whom, in words and data.
fn shared(b: &Board, share: &Share) -> (String, Value) {
    let owner = usernames(b, std::slice::from_ref(&share.owner))[0];
    let (members, viewers) = (usernames(b, &share.members), usernames(b, &share.viewers));
    let listed: Vec<String> = members
        .iter()
        .map(|m| if viewers.contains(m) { tr!("{{v1}}（{{v2}}）", v1 = m, v2 = tr!("只读")) } else { m.to_string() })
        .collect();
    let said = tr!("共享人 {{owner}}，成员 {{members}}", owner = owner, members = listed.join(&tr!("、")));
    (said, json!({ "owner": owner, "members": members, "viewers": viewers }))
}

/// What `plugins` put right after each task's title, in their order, for the widgets to draw
/// (docs/design/plugins/runtime.md).
fn title_badges(snap: &Snapshot, plugins: &[PluginId]) -> HashMap<TaskId, Vec<Value>> {
    let mut by: HashMap<TaskId, Vec<Value>> = HashMap::new();
    for p in plugins {
        for g in snap.plugin_badges.iter().filter(|g| g.plugin == *p && g.place == Some(BadgePlace::Title)) {
            by.entry(g.task).or_default().push(json!({ "plugin": g.plugin, "text": g.text, "color": g.color }));
        }
    }
    by
}

/// What is asked for, as a filter, and by when that is to be done and in which state, as a filter's page has them: what a
/// kept one picks, by its name, or one of the folders and tags given.
fn asked(snap: &Snapshot, b: &Board, a: Asked) -> Result<(Picks, Option<FilterDue>, Option<FilterState>), ApiError> {
    if let Some(name) = a.filter {
        let others = a.folders.is_some() || a.direct || a.starred || a.every_tag || a.assignee.is_some() || a.idle.is_some();
        if others || !(a.except_folders.is_empty() && a.tags.is_empty() && a.except_tags.is_empty()) {
            return Err(only_filter());
        }
        return kept(snap, b, name.trim());
    }
    let paths = a.folders.unwrap_or_default();
    // The root has the others in it, even those gone, unless some are taken out of it.
    let all = !a.direct && a.except_folders.is_empty() && paths.iter().any(|f| b.find_folder(f) == Some(None));
    let except_folders = (a.except_folders.iter())
        .map(|f| find_folder(b, f)?.ok_or_else(|| ApiError::invalid(tr!("不能排除根目录"), Some("except_folders".into()))))
        .collect::<Result<_, _>>()?;
    let picks = Picks {
        starred: a.starred,
        folders: if all { Vec::new() } else { paths.iter().map(|f| open_folder(b, f)).collect::<Result<_, _>>()? },
        direct: a.direct,
        tags: a.tags.to_vec(),
        except_folders,
        except_tags: a.except_tags.to_vec(),
        every_tag: a.every_tag,
        assignee: a.assignee.map(|who| assignee(b, who)).transpose()?,
        idle: a.idle,
        ..Picks::default()
    };
    Ok((picks, None, None))
}

fn only_filter() -> ApiError {
    ApiError::invalid(tr!("filter 不能与其他筛选条件同时提供"), Some("filter".into()))
}

/// What the filter kept as `name` picks, its page showing the same (docs/ui/pages.md#筛选页面).
fn kept(snap: &Snapshot, b: &Board, name: &str) -> Result<(Picks, Option<FilterDue>, Option<FilterState>), ApiError> {
    let kept = b.prefs().filters.as_ref().map_or(&[][..], Filters::get);
    let Some(f) = kept.iter().find(|f| f.name.as_str() == name) else {
        let names: Vec<&str> = kept.iter().map(|f| f.name.as_str()).collect();
        return Err(ApiError::not_found(if names.is_empty() {
            tr!("未找到筛选“{{name}}”，还没有保存的筛选", name = name)
        } else {
            tr!("未找到筛选“{{name}}”，现有 {{names}}", name = name, names = names.join(&tr!("、")))
        }));
    };
    if !f.folders.is_empty() && !f.folders.iter().any(|f| f.is_none_or(|id| b.in_tree(id))) {
        return Err(ApiError::not_found(tr!("筛选“{{name}}”所选的文件夹已不在或已归档", name = name)));
    }
    let mut picks = f.picks();
    // By the badges the devices filter by, of the plugins on on any.
    let filters = |p: &PluginId| {
        let by = |k: &Package| k.manifest.badges.as_ref().is_some_and(|b| b.filter);
        snap.plugins.iter().any(|x| x.id == *p && x.on != Enabled::OFF && x.package.as_ref().is_some_and(by))
    };
    for badges in [&mut picks.badges, &mut picks.except_badges] {
        badges.retain(|p, texts| !texts.is_empty() && filters(p));
    }
    Ok((picks, f.due, f.state))
}

/// As `asked`, where the days are given: no kept filter that has a deadline of its own, or a state.
fn asked_of_days(snap: &Snapshot, b: &Board, a: Asked) -> Result<Picks, ApiError> {
    match asked(snap, b, a)? {
        (picks, None, None) => Ok(picks),
        (_, _, Some(_)) => Err(ApiError::invalid(tr!("该筛选只看可做或等待中的，仅能用于 next"), Some("filter".into()))),
        (_, Some(_), _) => Err(ApiError::invalid(tr!("该筛选带有截止条件，仅能用于 next"), Some("filter".into()))),
    }
}

/// Who made a change: `本人`, the token's name, or someone else by name, with their token's:
/// `Bob 的 Claude Code`.
fn who(b: &Board, user: &str, via: Option<&str>) -> String {
    if user == b.me() {
        return via.map_or_else(|| tr!("本人"), actor);
    }
    source(&b.person(user).map_or_else(text::left, |p| p.display_name.clone()), via)
}

/// A plugin of `user`'s as a change's source: `插件“番茄钟”` by the name it has now; by its ID once removed.
fn plugin_name(c: &Connection, user: &str, id: &PluginId) -> Result<String, ApiError> {
    let name = store::load_plugin(c, user, id)?
        .and_then(|p| p.package)
        .map_or_else(|| id.as_str().to_owned(), |k| k.manifest.name.of(i18n::speaking()).to_owned());
    Ok(tr!("插件“{{name}}”", name = name))
}

/// A plugin's change, made running its action for an agent: `插件“番茄钟”（Claude Code）`.
fn for_agent(plugin: String, agent: Option<&str>) -> String {
    match agent {
        Some(agent) => tr!("{{plugin}}（{{agent}}）", plugin = plugin, agent = actor(agent)),
        None => plugin,
    }
}

/// Someone else's change, by name: `Bob`, or by their token: `Bob 的 Claude Code`.
fn source(name: &str, via: Option<&str>) -> String {
    match via {
        Some(via) => tr!("{{v1}} 的 {{actor}}", v1 = name, actor = actor(via)),
        None => name.to_owned(),
    }
}

/// What a change was made through, as kept: a token's name, or AI organizing's or the plugins' daily check's,
/// which are said in the language spoken.
fn actor(via: &str) -> String {
    match via {
        crate::ai::ACTOR => tr!("AI 整理"),
        crate::plugins::UPDATE_ACTOR => tr!("自动更新"),
        _ => via.to_owned(),
    }
}
