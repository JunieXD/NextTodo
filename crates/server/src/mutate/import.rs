//! A backup's data added to a user's own (docs/local/backup.md#导入).

use std::collections::HashMap;

use nexttodo_core::i18n;
use nexttodo_core::model::{
    AiJob, Attachment, BuiltIn, CARDS_MAX, Completion, Dependency, Effect, Enabled, Folder, FolderId, Link, MARKS_MAX, MutationId, Name,
    NextOrder, NoteText, PLUGIN_DATA_MAX, Package, Plugin, PluginBadge, PluginCard, PluginData, PluginMark, Prefs, Task,
};
use nexttodo_core::tr;
use rusqlite::Connection;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::error::ApiError;
use crate::store;
use crate::tools::write::copy_name;

use super::done::Side;
use super::{Actor, Applied, Cx, earlier, record};

/// What an import adds to a user's data (docs/local/backup.md#导入): all of it new here, with ids of its own,
/// each folder after the one it is in, the tasks in the order to number them, the dependencies in no
/// circle.
pub struct Import {
    pub folders: Vec<Folder>,
    pub tasks: Vec<Task>,
    pub dependencies: Vec<Dependency>,
    pub completions: Vec<Completion>,
    pub jobs: Vec<AiJob>,
    pub attachments: Vec<Attachment>,
    pub notes: Vec<(Option<FolderId>, NoteText)>,
    /// Plugins installed, each with the file its package was uploaded as.
    pub plugins: Vec<Plugin>,
    /// What those keep, and their badges on the tasks.
    pub plugin_data: Vec<PluginData>,
    pub plugin_badges: Vec<PluginBadge>,
    pub plugin_marks: Vec<PluginMark>,
    pub plugin_cards: Vec<PluginCard>,
    /// Where the user put the tasks in 接下来.
    pub next_order: Vec<NextOrder>,
    /// The settings that go with the account, by the folders as they are here.
    pub prefs: Prefs,
    /// The folders as the backup has them, each with its id here.
    pub folder_ids: HashMap<FolderId, FolderId>,
    /// Where the built-in plugins were turned on or off.
    pub switches: Vec<(BuiltIn, Enabled)>,
}

/// Adds `import` to the actor's data as change `id`, made and undone as one: the tasks numbered after
/// theirs, a folder at the root whose name is taken called as a copy would be, each attachment taking
/// the file uploaded for it, as the backup has it, or none is. Made already, it is what it did then. The notes are not part of the
/// change, as they never are; a global one already there stays.
pub fn import(conn: &mut Connection, actor: &Actor, id: MutationId, import: Import, now: i64) -> Result<(Applied, Vec<String>), ApiError> {
    let tx = conn.transaction()?;
    if let Some(applied) = earlier(&tx, actor, id)? {
        return Ok((applied, Vec::new()));
    }
    let user = actor.user;
    let mut cx = Cx::new(&tx, actor, now);
    // The user's own data back, in plugins' folders too.
    cx.unbarred = true;
    // Those the account has already, or keeps the data of, stay as they are; the others come off, to be agreed
    // to as they are turned on (docs/design/plugins/data.md). Not undone with the rest, as plugins never
    // are.
    let mut fresh = Vec::new();
    for p in import.plugins {
        if store::load_plugin(&tx, user, &p.id)?.is_none() && !store::has_plugin_data(&tx, user, &p.id)? {
            fresh.push(p);
        }
    }
    // In the order they were installed, after those here, for what they add to be listed as before.
    fresh.sort_by_key(|p| p.package.as_ref().map(|k| k.installed_at));
    let mut roots = store::root_folder_names(&tx, user)?;
    for mut f in import.folders {
        // A plugin's not here nor coming leaves them as removing it does.
        if !f.plugin.as_ref().is_some_and(|p| fresh.iter().any(|n| n.id == p.id && n.package.is_some())) {
            f = cx.unclaimed(f, user)?;
        }
        if f.parent_id.is_none() {
            let names = f.named_among().to_owned();
            f.name =
                Name::try_from(copy_name(f.name.as_str(), |n| roots.contains(&(names.clone(), n.to_owned())))).expect("cut short to fit");
            roots.insert((names, f.name.as_str().to_owned()));
        }
        cx.create_folder(f, user)?;
    }
    for mut t in import.tasks {
        t.number = store::take_task_number(&tx, user, t.id)?;
        (t.created_by, t.updated_by) = (user.to_owned(), user.to_owned());
        (t.created_via, t.updated_via) = (cx.via.clone(), cx.via.clone());
        cx.create_task(t, user)?;
    }
    for p in import.next_order {
        cx.put_own(None, p)?;
    }
    // Between tasks new here, which no one else sees: none closes a circle with those already here, and
    // the caller found none among them.
    let side = cx.space(user, None)?.side();
    for d in import.dependencies {
        store::insert_dependency(&tx, user, &d)?;
        cx.push(Effect::Dependency(Link::Added(d)), Side::default(), side.clone(), false);
    }
    for r in import.completions {
        cx.record_completion(r)?;
    }
    for j in import.jobs {
        cx.create_job(j)?;
    }
    let mut not_uploaded = Vec::new();
    let uploaded = |file, size| -> rusqlite::Result<bool> {
        Ok(store::load_file(&tx, file)?.is_some_and(|f| f.owner == user && f.size == size) && !store::file_taken(&tx, file)?)
    };
    for a in &import.attachments {
        if !uploaded(a.file, a.size)? {
            not_uploaded.push(a.name.as_str().to_owned());
            continue;
        }
        // Uploaded as bytes alone: what they are is what the backup says.
        store::set_file_type(&tx, a.file, &a.media_type)?;
        let side = cx.holder_side(a.holder)?;
        cx.create_attachment(a.clone(), side)?;
    }
    for (i, p) in fresh.into_iter().enumerate() {
        let Some(k) = p.package else { continue };
        if !uploaded(k.file, k.size)? {
            not_uploaded.push(k.manifest.name.of(i18n::speaking()).to_owned());
            continue;
        }
        store::set_file_type(&tx, k.file, &Package::media_type())?;
        // Their files are not in the backup.
        let package = Package {
            installed_at: now + i as i64,
            updated_at: now + i as i64,
            generation: k.file,
            unconfirmed: true,
            previous: None,
            pending: None,
            ..k
        };
        let data: Vec<&PluginData> = import.plugin_data.iter().filter(|d| d.plugin == p.id).collect();
        if data.iter().map(|d| d.size()).sum::<usize>() > PLUGIN_DATA_MAX {
            return Err(ApiError::invalid(tr!("插件的数据不可超过 1 MB"), None));
        }
        for d in data {
            // Set by a change of the account it is from.
            cx.put_own(None, PluginData { rev: None, ..d.clone() })?;
        }
        for b in import.plugin_badges.iter().filter(|b| b.plugin == p.id) {
            cx.put_own(None, b.clone())?;
        }
        for m in import.plugin_marks.iter().filter(|m| m.plugin == p.id).take(MARKS_MAX) {
            cx.put_own(None, m.clone())?;
        }
        for k in import.plugin_cards.iter().filter(|k| k.plugin == p.id).take(CARDS_MAX) {
            cx.put_own(None, k.clone())?;
        }
        cx.put_plugin(
            None,
            Plugin { id: p.id, on: Enabled::OFF, package: Some(package), scope: p.scope, auto_update: p.auto_update, ai: p.ai },
        )?;
    }
    if !not_uploaded.is_empty() {
        return Err(ApiError::not_uploaded(&not_uploaded));
    }
    // What goes by a folder deleted here goes by the backup's, the same one.
    let mut back = HashMap::new();
    for (old, new) in import.folder_ids {
        if cx.visible_folder(old)?.is_none() {
            back.insert(old.to_string(), new.to_string());
        }
    }
    let before = store::prefs(&tx, user)?;
    cx.set_prefs(before.clone(), with_ids(before, &back).joined(import.prefs))?;
    for (b, on) in import.switches {
        if store::load_plugin(&tx, user, &b.into())?.is_none() {
            cx.set_plugin(b, on)?;
        }
    }
    let had = store::ai_notes(&tx, user)?;
    for (folder, text) in import.notes.into_iter().filter(|(folder, _)| folder.is_some() || !had.contains_key(&None)) {
        store::set_ai_note(&tx, user, folder, &text, now)?;
    }
    let done = cx.done;
    let recorded = record(&tx, actor, id, &[], &done, now)?;
    tx.commit()?;
    Ok((Applied { seq: recorded.seq, effects: done.view(user) }, recorded.to))
}

/// `x` with each string and object key in it that is one of `ids` made the new one.
pub fn with_ids<T: Serialize + DeserializeOwned>(x: T, ids: &HashMap<String, String>) -> T {
    fn renewed(v: Value, ids: &HashMap<String, String>) -> Value {
        let id = |s: String| ids.get(&s).cloned().unwrap_or(s);
        match v {
            Value::String(s) => Value::String(id(s)),
            Value::Array(a) => Value::Array(a.into_iter().map(|v| renewed(v, ids)).collect()),
            Value::Object(o) => Value::Object(o.into_iter().map(|(k, v)| (id(k), renewed(v, ids))).collect()),
            v => v,
        }
    }
    serde_json::from_value(renewed(serde_json::to_value(x).expect("plain data"), ids)).expect("an id is as good as another")
}
