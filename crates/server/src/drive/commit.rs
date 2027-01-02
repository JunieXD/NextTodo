//! A commit as it is kept in the drive: `<generation>/log/<number>.json` (docs/local/drive.md#网盘里的文件).

use std::io::{Read, Write};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use flate2::Compression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use nexttodo_core::model::{
    BuiltIn, Change, Effect, Enabled, EnabledKind, FileId, FileSize, FolderId, MediaType, MutationId, NoteText, PluginId,
};
use nexttodo_core::ops::Op;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::place::Place;
use crate::ai::settings::Synced;
use crate::mutate::puts_back_kept;

/// The newest format of commits this version of the app reads and writes: one more each time what an
/// older version would not read changes, the operations and what they did included
/// (docs/local.md#格式版本). Every format before it is still read. 2: a repeat may end or go by the lunar
/// calendar, a folder has a colour and an icon, and each time a repeating task is done is recorded. 3:
/// several reminders. 4: a time of a repeating task done again keeps a record of each. 5: a folder's
/// colour may be one of the user's own, and there are more presets. 6: an AI job has the asking device's
/// default reminders, and a task may be due some days after its prerequisites are done. 7: a task may be
/// given up. 8: a tidying may suggest a folder's colour and icon. 9: a repeat may be every statutory
/// working day. 10: a task may be reminded by its start and at times of its own.
/// 11: completion times and dates can be edited, and AI can suggest a completion date.
/// 12: an organizing job may have a calendar date and time, and the settings that go with the account
/// and AI settings are synced.
/// 13: a tidying may be applied as it comes, and its suggestions may set a task's start; the accent
/// may be gray, tasks' marks may go without their folder's colour, the AI settings synced say which API
/// they take, and the account keeps quick instructions for tidying.
/// 14: a tidying sees the tasks in the folders inside, and may move one back up, into the root too;
/// tasks have tags; the devices with the privacy lock on are on a list.
/// 15: the settings that go with the account say where new tasks go.
/// 16: and which folders are not in “接下来”.
/// 17: a tag's style may count down to its tasks' due dates.
/// 18: a tag's style may put it in a group.
/// 19: a device may be on the list without the privacy lock on.
/// 20: the settings that go with the account may keep a chain's finished tasks in place.
/// 21: the default reminders may go by the start too.
/// 22: an attachment may have a file other than its first, saved back from a computer; every app and
/// browser is on the list of devices, saying which it is and whether a phone or a computer; some
/// switches of the settings are built-in plugins, turned on by device; a folder may have a description.
/// 23: a device may have a note; a folder may sort its tasks otherwise than by hand, the root by the
/// settings that go with the account; a repeating task may be paused; how a reminder was handled goes
/// to the user's other devices; a completion may be deleted and restored, and the latest one undone; a
/// plugin may be let into some folders alone, mark days in the calendar, and have a theme with a sound.
/// 24: a due date may have the start of a span, `from`, and the default reminders those by it.
/// 25: the settings that go with the account may give the root a name, colour and icon to show.
/// 26: a kept filter, and a way reminders go out by, may take folders, tags and badges out, and tick the root with
/// folders inside it.
/// 27: the user may put tasks in 接下来 in an order of their own, `next.order`.
/// 28: a plugin may open its hidden folder to other plugins, `plugins`.
/// 29: a plugin's badge may go at the end of a task's row or under it, and have HTML, `html`.
/// 30: a plugin may put up cards for other plugins to show, `plugin.card`.
/// 31: a repeat may go by 单休, 休息日 or 大小周 (`days` and `big_week` with `legal`), be a shift, `cycle_from`, or
/// skip the days off, `skip_holidays`.
/// 32: an AI job may write a report on some days of the recap, `kind` `recap` with `recap` and `report`; the
/// account's settings have `recap_prompts`.
/// 33: a repeat on some days of the week may go by the days off (`legal`) with any of them and every so many weeks,
/// take 2–4 weeks in turn (`weeks` and `cycle_from`), or fall on the nth days of the week of a month (`nth`); `big_week`
/// and `skip_holidays` are gone.
/// 34: a task may be starred, `starred`, and a kept filter, a way reminders go out by and a recap pick the starred ones.
/// 35: an AI job may have the start of a stretch of the day, `from_time`.
/// 36: the items are packed (`Packed`).
/// 37: a kept filter may pick by `state`, `assignee`, `idle` and `every_tag`; a task that doesn't repeat may be paused
/// too, any with what for (`pause_note`).
/// 38: a folder may be archived, `archived`.
/// 39: a plugin's package may have `sounds`, and `keywords` in its `agent`; an AI job may have something for plugins to do,
/// `plugins`, and a plugin how AI uses it, `ai`.
/// 40: the account's settings have `rest_repeats`; a kept filter may go other days ahead than 7, `days`, and pick those of no
/// deadline too, `undated`; a recap's report may be of what is yet to be done too, `todo`; an AI
/// job may tidy some tasks alone, `tasks`, and none is left for tidying any more, `to_tidy`.
/// 41: a plugin's badge may say something else of each time of a repeating task, `times`; its card, something else from some
/// times on, `later`, and the tasks it is of, `tasks`; and the choices of its theme's options may give `empty`, `header` and `icons`.
/// 42: the account's settings have `time_grid_hours` and `log_days`; a commit may clear the log, `clear_log`.
/// 43: a commit may set numbers for tasks aside for a device, `numbers`, and comes before the files it attaches; the last one of a
/// generation says which the history goes on in, `moved`.
/// 44: a plugin's card may list rows of its own, `rows`; a repeat may go by the clock, its `unit` `hour` or `minute`.
pub(crate) const FORMAT: i64 = 44;

/// The format of a commit with nothing of `ADDED` in it, which 1.10 reads.
const COMMON: i64 = 43;

/// What the formats after `COMMON` added to changes, as it is in their JSON: a commit with any of it says that format, and only it has the
/// devices not updated yet wait for their update (docs/local.md#格式版本). What can't be told by this, as of a limit raised, has `COMMON`
/// raised to its format. `rows` as the list it is: a plugin may have a card, or an action for agents a parameter, of that name.
const ADDED: &[(i64, &str)] = &[(44, r#""rows":["#), (44, r#""unit":"hour""#), (44, r#""unit":"minute""#)];

/// The oldest format that has all there is in `items`.
fn needed(items: &[Item]) -> i64 {
    let said = items.iter().flat_map(|item| match item {
        Item::Mutation(m) => m.ops.iter().map(said).chain(m.effects.iter().map(said)).collect(),
        other => vec![said(other)],
    });
    let said: Vec<String> = said.collect();
    let newer = ADDED.iter().filter(|(_, new)| said.iter().any(|s| s.contains(new)));
    newer.map(|(format, _)| *format).max().unwrap_or(COMMON)
}

/// What it says, in JSON, but for what plugins keep: that may say anything, and is the same to every version.
fn said(what: &impl Serialize) -> String {
    let mut said = serde_json::to_value(what).expect("commits serialize");
    for kept in ["/value", "/before/value", "/after/value", "/before/package/previous/data", "/after/package/previous/data"] {
        if let Some(kept) = said.pointer_mut(kept) {
            kept.take();
        }
    }
    said.to_string()
}

/// The first format whose items are packed.
pub(crate) const PACKED: i64 = 36;

/// A commit as it is written: its items as JSON, gzipped, a tenth of it, for the drive's quota (docs/local/drive.md#用量);
/// in JSON itself still, for its id and format to be read whatever the format.
#[derive(Serialize, Deserialize)]
struct Packed {
    id: Uuid,
    format: i64,
    /// In base64.
    gz: String,
}

/// Commit `id` of `items`, as it goes into the drive.
pub(crate) fn pack(id: Uuid, items: &[Item]) -> Vec<u8> {
    let mut gz = GzEncoder::new(Vec::new(), Compression::default());
    gz.write_all(&serde_json::to_vec(items).expect("commits serialize")).expect("written to memory");
    let gz = BASE64.encode(gz.finish().expect("written to memory"));
    serde_json::to_vec(&Packed { id, format: needed(items), gz }).expect("commits serialize")
}

pub(crate) fn unpack(body: &[u8]) -> anyhow::Result<Commit> {
    let packed: Packed = serde_json::from_slice(body)?;
    let mut items = Vec::new();
    GzDecoder::new(BASE64.decode(packed.gz)?.as_slice()).read_to_end(&mut items)?;
    Ok(Commit { id: packed.id, items: serde_json::from_slice(&items)? })
}

/// A commit as read; before format `PACKED`, as it was written.
#[derive(Debug, Deserialize)]
pub(crate) struct Commit {
    /// Tells this commit from another written at the same number: whose it is when the answer to
    /// writing it was lost.
    pub id: Uuid,
    pub items: Vec<Item>,
}

impl Commit {
    /// Whether it is the last one of its generation: nothing is written there after it.
    pub(crate) fn last(&self) -> bool {
        self.items.iter().any(|item| matches!(item, Item::Moved(_)))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Item {
    Mutation(Made),
    Note(Note),
    /// None as they are cleared.
    AiSettings(Option<Synced>),
    Purge(Vec<Cleared>),
    /// The log there is by then is cleared (docs/design/history.md#保留和清理).
    ClearLog(LogCleared),
    Numbers(Numbers),
    /// The last of its generation: the history goes on in this one (docs/local/drive.md#换一代).
    Moved(Place),
}

/// Numbers for tasks set aside for a device, to give those made on it before they are in the drive: from `from`, the next one
/// there was, up to `until` (docs/local/drive.md#编号).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Numbers {
    /// The device's `sync_state.device`.
    pub device: String,
    pub from: i64,
    pub until: i64,
}

/// A clearing of the log, which takes a number as a change does: its id, and when.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct LogCleared {
    pub id: MutationId,
    pub at: i64,
}

impl Item {
    /// As it goes into the drive: with what a plugin set once, as it is after. What was asked and how it was before say it over, for this
    /// device to make the change again; the others have no use for them but where undoing puts them back.
    pub(crate) fn sent(mut self) -> Item {
        if let Item::Mutation(m) = &mut self
            && !puts_back_kept(m.plugin.is_some() && m.via.is_some(), &m.effects)
        {
            for op in &mut m.ops {
                if let Op::PluginSet { value, .. } = op {
                    *value = Value::Null;
                }
            }
            for effect in &mut m.effects {
                if let Effect::PluginData(Change::Updated { before: was, .. } | Change::Deleted(was)) = effect {
                    was.value = Value::Null;
                }
            }
        }
        self
    }

    /// What it did, as a change in the log; nothing for the others.
    pub(crate) fn effects(&self) -> &[Effect] {
        match self {
            Item::Mutation(m) => &m.effects,
            Item::Note(_) | Item::AiSettings(_) | Item::Purge(_) | Item::ClearLog(_) | Item::Numbers(_) | Item::Moved(_) => &[],
        }
    }

    /// The change it is in the log, if it is one.
    pub(crate) fn id(&self) -> Option<MutationId> {
        match self {
            Item::Mutation(m) => Some(m.id),
            Item::ClearLog(l) => Some(l.id),
            Item::Note(_) | Item::AiSettings(_) | Item::Purge(_) | Item::Numbers(_) | Item::Moved(_) => None,
        }
    }

    /// The files it gives attachments and plugins' packages.
    pub(crate) fn attached(&self) -> impl Iterator<Item = FileId> + '_ {
        self.effects().iter().flat_map(|e| match e {
            Effect::Attachment(Change::Created(a)) => vec![a.file],
            Effect::Attachment(Change::Updated { before, after }) if after.file != before.file => vec![after.file],
            Effect::Plugin(Change::Created(p)) => p.files().map(|(f, _)| f).collect(),
            Effect::Plugin(Change::Updated { before, after }) => {
                after.files().map(|(f, _)| f).filter(|&f| !before.files().any(|(b, _)| b == f)).collect()
            }
            _ => Vec::new(),
        })
    }
}

/// A file cleared, as it was recorded: every device keeps the same record of it, and so knows not to
/// use its id again (docs/local/drive.md#附件).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Cleared {
    pub id: FileId,
    #[serde(rename = "type")]
    pub media_type: MediaType,
    pub size: FileSize,
    pub created_at: i64,
    pub unused_at: i64,
}

/// A mutation as it was made: what it did, not to be done again.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Made {
    pub id: MutationId,
    /// When, on the device that made it.
    pub at: i64,
    /// The API token's name, for one made with one.
    pub via: Option<String>,
    /// The plugin that made it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plugin: Option<PluginId>,
    pub ops: Vec<Op>,
    pub effects: Vec<Effect>,
    /// What it did to the switches built-in plugins are now, made by a version before them: the settings
    /// it changed kept them (`older_switches`).
    #[serde(skip)]
    pub older: Vec<(BuiltIn, Enabled)>,
}

/// The first format whose changes to the settings leave out the switches that built-in plugins are now.
pub(crate) const PLUGINS: i64 = 22;

/// What a change made before format `PLUGINS` did to those switches, from its `effects` as written: the
/// lunar days and the days off turned on or off, and counting down, for every task or by a tag, turned on;
/// as migration 059 has them (docs/design/plugins.md#内置插件).
pub(crate) fn older_switches(effects: &[Value]) -> Vec<(BuiltIn, Enabled)> {
    let all = Enabled::Kind(EnabledKind::All);
    let counting =
        |p: &Value| p["countdown"] == true || p["tag_styles"].as_array().is_some_and(|s| s.iter().any(|t| t["countdown"] == true));
    let mut switches = Vec::new();
    for e in effects.iter().filter(|e| e["kind"] == "prefs") {
        let (before, after) = (&e["before"], &e["after"]);
        for (b, key) in [(BuiltIn::Lunar, "lunar"), (BuiltIn::Holidays, "holidays")] {
            if before.get(key) != after.get(key) {
                switches.push((b, if after[key] == false { Enabled::OFF } else { all.clone() }));
            }
        }
        if counting(after) && !counting(before) {
            switches.push((BuiltIn::Countdown, all.clone()));
        }
    }
    switches
}

/// A note for AI organizing, put in place of the one for its folder (docs/ai.md#说明).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Note {
    pub folder_id: Option<FolderId>,
    pub text: NoteText,
    pub at: i64,
}

/// Just the id and format, read first: items of a newer format may not parse.
#[derive(Deserialize)]
pub(crate) struct Head {
    pub id: Uuid,
    pub format: i64,
}

pub(crate) fn path(generation: &str, number: i64) -> String {
    format!("{generation}/log/{number}.json")
}

/// Where file `id` is kept.
pub(crate) fn file_path(generation: &str, id: FileId) -> String {
    format!("{generation}/files/{id}")
}
