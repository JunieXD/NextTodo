//! The changes made, newest first.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use nexttodo_core::model::{Attachment, Change, Effect, Holder, PluginId};
use nexttodo_core::ops::Op;
use nexttodo_core::search::Query;
use nexttodo_core::tr;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::json;
use ts_rs::TS;

use super::{actor, for_agent, plugin_name, source};
use crate::drive::dropped::{self, Made};
use crate::error::ApiError;
use crate::tools::args::LogArgs;
use crate::tools::log::{self, LogItem, Names};
use crate::tools::text::ago;
use crate::tools::{Cx, Output};
use crate::{mutate, store};

/// Whether effect `e`, of what change `m` delivered as `d` did, is of what went on in plugins' hidden folders,
/// which the history leaves out (docs/design/plugins/folders.md): at a place `m.hidden` gives, or, delivered
/// as only some of it, as one there in `m.effects` is.
const HIDDEN: &str = "CASE WHEN d.effects IS NULL THEN e.key IN (SELECT value FROM json_each(m.hidden))
    ELSE EXISTS (SELECT 1 FROM json_each(m.hidden) h WHERE json_extract(m.effects, '$[' || h.value || ']') = e.value) END";

/// Whether `query` finds one of the tasks, folders and attachments `effects` changed, or of those they `deleted` alone, as
/// it was before or is after.
fn finds(query: &Query, effects: &[Effect], deleted: bool) -> bool {
    fn sides<T: Clone>(c: &Change<T>, deleted: bool) -> Vec<&T> {
        match c {
            Change::Deleted(was) => vec![was],
            _ if deleted => Vec::new(),
            Change::Created(is) => vec![is],
            Change::Updated { before, after } => vec![before, after],
        }
    }
    let attachments: Vec<&Attachment> =
        effects.iter().flat_map(|e| if let Effect::Attachment(c) = e { sides(c, deleted) } else { Vec::new() }).collect();
    let of = |task| attachments.iter().copied().filter(|a| a.holder == Holder::Task(task)).collect::<Vec<_>>();
    attachments.iter().any(|a| query.finds_attachment(a))
        || effects.iter().any(|e| match e {
            Effect::Task(c) => {
                sides(c, deleted).iter().any(|t| query.numbers(&format!("#{}", t.number)).is_some() || query.finds(t, &of(t.id)))
            }
            Effect::Folder(c) => !query.folders(sides(c, deleted).into_iter()).is_empty(),
            _ => false,
        })
}

pub fn log(c: &Connection, cx: &Cx, a: LogArgs) -> Result<Output, ApiError> {
    let batch = a.batch.map(|batch| dropped::numbered_now(c, batch)).transpose()?;
    // One batch in full, or a page of them, each kind of change listing a few items.
    let (limit, before, deleted, items) = match batch {
        Some(_) => (1, i64::MAX, false, usize::MAX),
        None => (a.limit.unwrap_or(10), a.before.unwrap_or(i64::MAX), a.deleted, 3),
    };
    if !(1..=100).contains(&limit) {
        return Err(ApiError::invalid(tr!("条数须在 1 到 100 之间"), Some("limit".into())));
    }
    let query = a.query.as_deref().filter(|_| batch.is_none()).map(Query::new);
    if query.as_ref().is_some_and(Query::is_empty) {
        return Err(ApiError::invalid(tr!("关键词不能为空"), Some("query".into())));
    }
    let mut stmt = c.prepare(&format!(
        "SELECT m.seq, m.owner_id, m.actor, t.kind, coalesce(t.renamed, t.name), m.ops, coalesce(d.effects, m.effects), m.created_at, m.id, m.plugin,
           CASE WHEN m.hidden IS NOT NULL AND d.effects IS NOT NULL THEN m.effects END, m.hidden
         FROM deliveries d JOIN log m ON m.seq = d.seq LEFT JOIN tokens t ON t.id = m.token_id
         WHERE d.user_id = ?1 AND d.seq < ?3 AND (?5 IS NULL OR d.seq = ?5) AND (?6 IS NULL OR m.plugin = ?6)
           AND (m.hidden IS NULL OR CASE WHEN d.effects IS NULL THEN json_array_length(m.hidden) < json_array_length(m.effects)
             ELSE EXISTS (SELECT 1 FROM json_each(d.effects) e WHERE NOT ({HIDDEN})) END)
           AND (json_array_length(m.ops) = 0 AND EXISTS (SELECT 1 FROM json_each(m.effects) e WHERE json_extract(e.value, '$.kind') NOT IN ('plugin', 'plugin_data', 'plugin_badge', 'plugin_mark', 'plugin_card'))
             OR EXISTS (SELECT 1 FROM json_each(m.ops) o WHERE json_extract(o.value, '$.op') NOT IN ('prefs.set', 'device.set', 'device.request', 'device.alias', 'device.note', 'device.remove', 'plugin.enable', 'plugin.scope', 'plugin.auto_update', 'plugin.ai', 'plugin.install', 'plugin.remove', 'plugin.set', 'plugin.badge', 'plugin.mark', 'plugin.card', 'reminder.handle', 'next.order')))
           AND (NOT ?4 OR EXISTS (SELECT 1 FROM json_each(coalesce(d.effects, m.effects)) e
             WHERE json_extract(e.value, '$.kind') IN ('task', 'folder', 'attachment')
               AND json_type(e.value, '$.before') = 'object' AND json_type(e.value, '$.after') = 'null' AND NOT ({HIDDEN})))
         ORDER BY d.seq DESC LIMIT ?2"
    ))?;
    struct Row {
        id: String,
        seq: i64,
        user: String,
        actor: Option<String>,
        plugin: Option<PluginId>,
        device: Option<String>,
        ops: Vec<Op>,
        effects: Vec<Effect>,
        created_at: i64,
        /// Why it came to nothing, if it did.
        dropped: Option<String>,
    }
    let mut rows = Vec::new();
    let only = if batch.is_some() { None } else { a.plugin };
    // Looked through here, as far back as it takes to find that many.
    let most = if query.is_some() { -1 } else { i64::from(limit) };
    for r in stmt.query_map(params![cx.user, most, before, deleted, batch, only], |r| {
        let kind: Option<String> = r.get(3)?;
        let name: Option<String> = r.get(4)?;
        Ok((
            r.get(0)?,
            r.get(1)?,
            r.get(2)?,
            name.filter(|_| kind.as_deref() == Some("session")).map(|name| crate::local::device(cx.local_mode, name)),
            r.get::<_, String>(5)?,
            r.get::<_, String>(6)?,
            r.get(7)?,
            r.get(8)?,
            r.get(9)?,
            r.get::<_, Option<String>>(10)?,
            r.get::<_, Option<String>>(11)?,
        ))
    })? {
        let (seq, user, actor, device, ops, effects, created_at, id, plugin, all, hidden) = r?;
        let effects: Vec<Effect> = serde_json::from_str(&effects)?;
        // What went on in plugins' hidden folders is not told (docs/design/plugins/folders.md).
        let hidden = mutate::hidden_seen(&effects, all, hidden)?;
        let effects: Vec<Effect> = effects.into_iter().enumerate().filter(|(i, _)| !hidden.contains(i)).map(|(_, e)| e).collect();
        if query.as_ref().is_some_and(|q| !finds(q, &effects, deleted)) {
            continue;
        }
        rows.push(Row { id, seq, user, actor, plugin, device, ops: serde_json::from_str(&ops)?, effects, created_at, dropped: None });
        if rows.len() == limit as usize {
            break;
        }
    }
    // Those that came to nothing as other devices' changes went in under them, each where it was (docs/local/drive.md#没能保留的改动).
    if !deleted {
        for d in dropped::of_log(c, before, batch)? {
            let Made { id, at, via, plugin, ops, effects, .. } = d.made;
            let by = plugin.as_ref().map(PluginId::as_str);
            if only.as_deref().is_some_and(|only| by != Some(only)) || query.as_ref().is_some_and(|q| !finds(q, &effects, false)) {
                continue;
            }
            let user = cx.user.to_owned();
            let (id, created_at) = (id.to_string(), at);
            rows.push(Row { id, seq: d.seq, user, actor: via, plugin, device: None, ops, effects, created_at, dropped: Some(d.why) });
        }
        rows.sort_by_key(|r| Reverse(r.seq));
        rows.truncate(limit as usize);
    }
    if rows.is_empty() {
        let text = match (&a.query, a.batch) {
            (_, Some(batch)) => tr!("批次 {{batch}} 不存在或已过期", batch = batch),
            (Some(q), None) => {
                let days = store::prefs(c, cx.user)?.log_days.unwrap_or_default();
                tr!("{{days}} 天内未找到符合“{{query}}”的改动。", days = u16::from(days), query = q.trim())
            }
            _ if a.deleted || a.before.is_some() || only.is_some() => tr!("没有符合条件的改动记录。"),
            _ => tr!("暂无改动记录。"),
        };
        return Ok(Output { text, data: json!([]) });
    }
    let is_undone = undone(c, cx.user, rows[rows.len() - 1].seq)?;
    let snap = store::shown(c, cx.user)?;
    let mut others = log::strangers(&snap, rows.iter().flat_map(|r| &r.effects));
    for r in &rows {
        if !snap.people.iter().any(|p| p.id == r.user) && !others.contains(&r.user) {
            others.push(r.user.clone());
        }
    }
    let mut names = Names::new(&snap, cx.user, store::people(c, &others)?);
    // The folders as they were at each batch: the folder changes of those not read, after it, are
    // stepped back over too, which a later page, the deleted ones and one batch leave out.
    let read: HashSet<i64> = rows.iter().map(|r| r.seq).collect();
    let mut since = folder_changes(c, cx.user, rows[rows.len() - 1].seq)?.into_iter().peekable();
    let (mut lines, mut data) = (Vec::new(), Vec::new());
    for r in &rows {
        while let Some((seq, e)) = since.next_if(|(seq, _)| *seq > r.seq) {
            if !read.contains(&seq) {
                names.undo(&e);
            }
        }
        // One that came to nothing left no name as it had it.
        let mut then = r.dropped.is_some().then(|| names.clone());
        let names = then.as_mut().unwrap_or(&mut names);
        names.asked(&r.ops);
        // In full only for the one batch asked for; the names are stepped back over it once, below.
        let detail = batch.is_some().then(|| log::items(&r.effects, &mut names.clone()));
        let mut head = log::head(&r.effects, &mut names.clone());
        let changes = log::changes(&r.effects, names, items).0;
        let mut summary = if changes.is_empty() { tr!("无变化") } else { changes.join(&tr!("；")) };
        // As the apps undo: one batch, alone. Several, or along with other changes, read as changes.
        let undoes = match r.ops.as_slice() {
            [Op::Undo { mutation }] => {
                let undone: Option<(i64, Option<String>)> =
                    c.query_row("SELECT seq, ops FROM log WHERE id = ?1", [mutation], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
                let undoes = undone.as_ref().map(|(batch, _)| *batch);
                // None once it is past the retention period, which the undoing is not yet.
                if let Some(ops) = undone.and_then(|(_, ops)| ops) {
                    names.asked(&serde_json::from_str::<Vec<Op>>(&ops)?);
                }
                summary = match undoes {
                    Some(batch) => tr!("撤销批次 {{batch}}：{{summary}}", batch = batch, summary = summary),
                    None => tr!("撤销：{{summary}}", summary = summary),
                };
                // Headed by what it takes back, as that read (`撤销：完成 3 项`), not by what it did to take it
                // back (reopening them). The names are as they were before it, after what it takes back.
                let back: Vec<Effect> = r.effects.iter().rev().cloned().map(Effect::reversed).collect();
                let back = log::head(&back, &mut names.clone());
                head = log::LogHead {
                    kind: "undo".into(),
                    verb: tr!("撤销", context = "log"),
                    title: tr!("撤销：{{title}}", title = back.title),
                    ..back
                };
                undoes
            }
            _ => None,
        };
        let source = match (&r.plugin, &r.device, r.user == cx.user) {
            (Some(p), _, true) => for_agent(plugin_name(c, &r.user, p)?, r.actor.as_deref()),
            (Some(p), _, false) => {
                tr!("{{v1}} 的 {{actor}}", v1 = names.person(&r.user), actor = for_agent(plugin_name(c, &r.user, p)?, r.actor.as_deref()))
            }
            (None, Some(device), true) if r.actor.is_none() => tr!("{{v1}}（{{v2}}）", v1 = tr!("本人"), v2 = device),
            (None, _, true) => r.actor.as_deref().map_or_else(|| tr!("本人"), actor),
            (None, _, false) => source(&names.person(&r.user), r.actor.as_deref()),
        };
        let undone = is_undone(&r.id);
        let marked = match &r.dropped {
            Some(why) => format!(" · {}", tr!("未能保留：{{why}}", why = why)),
            None if undone => format!(" · {}", tr!("已撤销")),
            None => String::new(),
        };
        lines.push(format!("{} · {} · {source}{marked}", tr!("批次 {{batch}}", batch = r.seq), ago(cx.now, r.created_at)));
        match &detail {
            Some(detail) => {
                lines.extend(undoes.map(|s| format!("  {}", tr!("撤销批次 {{batch}}", batch = s))));
                if detail.is_empty() {
                    lines.push(format!("  {}", tr!("无变化")));
                }
                lines.extend(detail.iter().flat_map(|item| item.lines()).map(|l| format!("  {l}")));
            }
            None => lines.push(format!("  {summary}")),
        }
        data.push(LogBatch {
            batch: r.seq,
            id: r.id.clone(),
            user: (r.user != cx.user).then(|| names.username(&r.user)),
            actor: r.actor.clone(),
            plugin: r.plugin.clone(),
            source,
            created_at: r.created_at,
            summary,
            head,
            changes,
            undoes,
            undone,
            dropped: r.dropped.clone(),
            only_deletes: !r.ops.is_empty()
                && r.ops.iter().all(|op| matches!(op, Op::TaskDelete { .. } | Op::FolderDelete { .. } | Op::AttachmentDelete { .. })),
            items: detail,
        });
    }
    Ok(Output { text: lines.join("\n"), data: serde_json::to_value(data)? })
}

/// A batch as `log` gives it (docs/agent.md#输出).
#[derive(Serialize, TS)]
#[ts(export)]
pub struct LogBatch {
    batch: i64,
    /// The change's ID, which an `undo` op takes.
    id: String,
    user: Option<String>,
    actor: Option<String>,
    /// The plugin that made it, by its ID.
    plugin: Option<PluginId>,
    source: String,
    created_at: i64,
    summary: String,
    /// As the change log's list heads it.
    head: log::LogHead,
    changes: Vec<String>,
    undoes: Option<i64>,
    undone: bool,
    /// Why it came to nothing on what other devices changed, if it did: what it changed is not there
    /// (docs/local/drive.md#没能保留的改动).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    dropped: Option<String>,
    /// Whether deleting tasks, folders or attachments is all that was asked, which undoing it brings back.
    only_deletes: bool,
    /// Each thing it changed, in full, of the one batch asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    items: Option<Vec<LogItem>>,
}

/// The changes to folders user `user` was told of after batch `seq`, by batch, to be stepped back over:
/// the latest first.
fn folder_changes(c: &Connection, user: &str, seq: i64) -> Result<Vec<(i64, Effect)>, ApiError> {
    let mut stmt = c.prepare(
        "SELECT d.seq, e.value FROM deliveries d JOIN log m ON m.seq = d.seq, json_each(coalesce(d.effects, m.effects)) e
         WHERE d.user_id = ?1 AND d.seq > ?2 AND json_extract(e.value, '$.kind') = 'folder'
         ORDER BY d.seq DESC, e.key DESC",
    )?;
    let mut found = Vec::new();
    for r in stmt.query_map(params![user, seq], |r| Ok((r.get(0)?, r.get::<_, String>(1)?)))? {
        let (seq, e) = r?;
        found.push((seq, serde_json::from_str(&e)?));
    }
    Ok(found)
}

/// Whether a change the user sees is undone: what it did is not there now, as far as undoing goes.
/// A change and the undos of it, each a batch undoing that one change alone, make a line, each
/// turning it over: a change is undone when it goes the other way from the latest in its line, so
/// undoing a change again after its undo was undone turns that undo of the undo back too. A batch
/// undoing several changes, or doing more besides, which only the API makes, undoes them while it is
/// not undone itself: which of them it changed is not known. Only the undos from batch `from` on can
/// be the latest of a line with a change from there on in it: what undoes a change comes after it.
fn undone(c: &Connection, user: &str, from: i64) -> Result<impl Fn(&str) -> bool, ApiError> {
    // An undo that changed nothing, of a change undone already or all changed since, undoes nothing.
    const UNDOING: &str = "SELECT m.id, json_extract(o.value, '$.mutation'), json_array_length(m.ops)
         FROM deliveries d JOIN log m ON m.seq = d.seq, json_each(m.ops) o
         WHERE d.user_id = ?1 AND iif(json_extract(o.value, '$.op') = 'undo', json_array_length(m.effects) > 0, 0)";
    // What each undo of one change alone undoes, and those from `from` on in order; the batches
    // undoing several, by what they undo.
    let mut parent: HashMap<String, Option<String>> = HashMap::new();
    let mut order = Vec::new();
    let mut by: HashMap<String, Vec<String>> = HashMap::new();
    let mut stmt = c.prepare(&format!("{UNDOING} AND d.seq >= ?2 ORDER BY d.seq"))?;
    for r in stmt.query_map(params![user, from], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))? {
        let (undoing, undone, ops) = r?;
        if ops == 1 {
            order.push(undoing.clone());
            parent.insert(undoing, Some(undone));
        } else {
            by.entry(undone).or_default().push(undoing);
        }
    }
    // Where each line of those starts, and how far along it each is: lines run through undos from
    // before `from` too.
    let mut older = c.prepare(&format!("{UNDOING} AND m.id = ?2 AND json_array_length(m.ops) = 1"))?;
    let mut place: HashMap<String, (String, usize)> = HashMap::new();
    for undo in &order {
        // Up to where it starts, or to one placed already, placing those on the way after.
        let (mut way, mut at) = (Vec::new(), undo.clone());
        let (start, mut far) = loop {
            if let Some((start, far)) = place.get(&at) {
                break (start.clone(), *far);
            }
            let up = match parent.get(&at) {
                Some(up) => up.clone(),
                None => {
                    let up = older.query_row(params![user, at], |r| r.get::<_, String>(1)).optional()?;
                    parent.insert(at.clone(), up.clone());
                    up
                }
            };
            let Some(up) = up else { break (at, 0) };
            way.push(std::mem::replace(&mut at, up));
        };
        for id in way.into_iter().rev() {
            far += 1;
            place.insert(id, (start.clone(), far));
        }
    }
    // What a job's calls made, by the change that ended those, which undoes it too (docs/ai.md#确认和执行).
    let mut ending: HashMap<String, String> = HashMap::new();
    let mut made = c.prepare(
        "SELECT m.id, made.value FROM deliveries d JOIN log m ON m.seq = d.seq, json_each(m.effects) e,
           json_each(e.value, '$.after.plugins.calls') call,
           json_each(coalesce(call.value -> '$.state.done.made', call.value -> '$.state.failed.made', '[]')) made
         WHERE d.user_id = ?1 AND d.seq >= ?2 AND m.actor = ?3 AND json_extract(e.value, '$.kind') = 'ai_job'",
    )?;
    for r in made.query_map(params![user, from, crate::ai::ACTOR], |r| Ok((r.get(0)?, r.get(1)?)))? {
        let (by, id): (String, String) = r?;
        ending.entry(id).or_insert(by);
    }
    // Which way each line goes now: as the latest in it.
    let now: HashMap<String, usize> = order.iter().map(|u| (place[u].0.clone(), place[u].1 % 2)).collect();
    fn undone(id: &str, place: &HashMap<String, (String, usize)>, now: &HashMap<String, usize>, by: &HashMap<String, Vec<String>>) -> bool {
        let (start, far) = place.get(id).map_or((id, 0), |(start, far)| (start.as_str(), *far));
        now.get(start).is_some_and(|way| *way != far % 2) || by.get(id).is_some_and(|all| all.iter().any(|b| !undone(b, place, now, by)))
    }
    Ok(move |id: &str| undone(id, &place, &now, &by) || ending.get(id).is_some_and(|by_| undone(by_, &place, &now, &by)))
}
