//! Mutations: what clients submit to change data. See `docs/api.md`.

use std::collections::BTreeSet;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::holidays::Region;
use crate::model::{
    Accent, Access, AddTo, AiJobId, AiPictures, AiUse, AttachmentId, Badge, Card, CardName, DataKey, Date, DefaultReminders, Description,
    DeviceApp, DeviceId, DeviceKind, DeviceName, DeviceNote, Due, DueAfter, Enabled, FileId, FileName, FileSize, Filters, FolderColor,
    FolderIcon, FolderId, Hours, JobKind, JobText, KeepDone, Language, LocalTime, LogDays, Manifest, Mark, MediaType, MutationId, Name,
    NewTasks, Occurrence, Opened, PauseNote, PluginId, PluginThemeId, QuickPrompts, RecapOf, Remind, RemindAt, Role, RunId, Show, SortBy,
    SortKey, Tag, TagStyles, TaskId, Theme, Time, TimeZone, Title, WeekStart, nullable, or_null, with_pin,
};
use crate::patch::Edit;
use crate::tr;

pub const MAX_OPS: usize = 1000;
/// The most a mutation may take, written as JSON.
pub const MAX_BYTES: usize = 8 << 20;

/// One or more operations applied together: all of them take effect, or none.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(try_from = "MutationFields")]
#[ts(export)]
pub struct Mutation {
    pub id: MutationId,
    pub ops: Vec<Op>,
    /// The day and time on the device that made it, which a due date some days after a task's
    /// prerequisites are done counts from (docs/api.md#改动).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub today: Option<Date>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub time: Option<Time>,
    /// The plugin that made it, as the app says (docs/design/plugins/data.md).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub plugin: Option<PluginId>,
    /// The run of an action of the plugin's an agent asked for that it was made in
    /// (docs/design/plugins/agent.md).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub run: Option<RunId>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MutationFields {
    id: MutationId,
    ops: Vec<Op>,
    #[serde(default)]
    today: Option<Date>,
    #[serde(default)]
    time: Option<Time>,
    #[serde(default)]
    plugin: Option<PluginId>,
    #[serde(default)]
    run: Option<RunId>,
}

impl TryFrom<MutationFields> for Mutation {
    type Error = String;

    fn try_from(f: MutationFields) -> Result<Self, String> {
        match f.ops.len() {
            0 => Err(tr!("改动至少包含一个操作")),
            n if n > MAX_OPS => Err(tr!("每个改动最多 {{MAX_OPS}} 个操作", MAX_OPS = MAX_OPS)),
            _ if f.time.is_some() && f.today.is_none() => Err(tr!("指定 time 时也须指定 today")),
            _ if f.run.is_some() && f.plugin.is_none() => Err(tr!("指定 run 时也须指定 plugin")),
            _ => Ok(Mutation { id: f.id, ops: f.ops, today: f.today, time: f.time, plugin: f.plugin, run: f.run }),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(tag = "op", deny_unknown_fields)]
#[ts(export)]
pub enum Op {
    #[serde(rename = "folder.create")]
    FolderCreate(FolderCreate),
    #[serde(rename = "folder.update")]
    FolderUpdate(FolderUpdate),
    #[serde(rename = "folder.delete")]
    FolderDelete { id: FolderId },
    #[serde(rename = "task.create")]
    TaskCreate(TaskCreate),
    #[serde(rename = "task.update")]
    TaskUpdate(TaskUpdate),
    /// Ends the task given up, a repeating one for good (docs/design.md#放弃).
    #[serde(rename = "task.drop")]
    TaskDrop { id: TaskId },
    #[serde(rename = "task.delete")]
    TaskDelete { id: TaskId },
    /// Renames tag `from` on the tasks the user can change; to one there is already, merges them
    /// (docs/design/tags.md#颜色和日历标记).
    #[serde(rename = "tag.rename")]
    TagRename { from: Tag, to: Tag },
    /// Takes tag `name` off the tasks the user can change.
    #[serde(rename = "tag.delete")]
    TagDelete { name: Tag },
    #[serde(rename = "completion.update")]
    CompletionUpdate { task_id: TaskId, due: Date, again: u32, done: Date },
    /// Deletes a completion, which no longer counts (docs/design/repeat.md#重复); kept, as deleted.
    #[serde(rename = "completion.delete")]
    CompletionDelete { task_id: TaskId, due: Date, again: u32 },
    /// Brings a deleted completion back.
    #[serde(rename = "completion.restore")]
    CompletionRestore { task_id: TaskId, due: Date, again: u32 },
    /// Undoes the change that did the task the latest time still counting, as the detail's 撤销上一次完成.
    #[serde(rename = "completion.undo")]
    CompletionUndo { task_id: TaskId },
    #[serde(rename = "dep.add")]
    DepAdd { before: TaskId, after: TaskId },
    #[serde(rename = "dep.remove")]
    DepRemove { before: TaskId, after: TaskId },
    /// Attaches a file uploaded under `id` to a task or to an AI job, one of the two; its type and size
    /// are those it was uploaded with.
    #[serde(rename = "attachment.add")]
    AttachmentAdd {
        id: AttachmentId,
        name: FileName,
        #[serde(rename = "type")]
        media_type: MediaType,
        size: FileSize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        task_id: Option<TaskId>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        job_id: Option<AiJobId>,
    },
    /// Renames an attachment, or moves it: from an AI job to the task it is organized into, or from a task
    /// to a job, as older apps hand a task back to AI add; to one of the two.
    #[serde(rename = "attachment.update")]
    AttachmentUpdate {
        id: AttachmentId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        name: Option<FileName>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        task_id: Option<TaskId>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        job_id: Option<AiJobId>,
    },
    /// Puts what was changed on a computer, uploaded under `file`, in place of `was`, the file it was
    /// opened as or last saved back as, in the attachment that has `was` (docs/design/attachments.md#电脑上改了自动存回).
    /// None has it, the attachment changed, deleted or undone since, it goes to task `task_id` instead, as
    /// a new attachment named `name`, under the id of `file`.
    #[serde(rename = "attachment.save")]
    AttachmentSave {
        file: FileId,
        was: FileId,
        #[serde(rename = "type")]
        media_type: MediaType,
        size: FileSize,
        task_id: TaskId,
        name: FileName,
    },
    #[serde(rename = "attachment.delete")]
    AttachmentDelete { id: AttachmentId },
    #[serde(rename = "ai_job.create")]
    AiJobCreate(AiJobCreate),
    /// Puts a failed job, or a tidying with suggestions, back in the queue, with its text or folder
    /// changed if given.
    #[serde(rename = "ai_job.retry")]
    AiJobRetry {
        id: AiJobId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        text: Option<JobText>,
        /// `null` is the root.
        #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
        #[schemars(transform = or_null)]
        #[ts(optional)]
        folder_id: Option<Option<FolderId>>,
        /// The device's own, in place of those of the one that asked before.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        reminders: Option<DefaultReminders>,
    },
    #[serde(rename = "ai_job.delete")]
    AiJobDelete {
        id: AiJobId,
        /// Only while the job is as last changed then: what was seen of a tidying is taken only if it
        /// is still what it suggests, not brought back by an undo or tidied again since.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        if_updated_at: Option<i64>,
    },
    /// Shares a folder with someone, by the username they sign in with; only its owner can.
    #[serde(rename = "share.add")]
    ShareAdd {
        folder_id: FolderId,
        username: String,
        /// Edit when not given.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        role: Option<Role>,
    },
    /// Takes someone off a shared folder: its owner anyone, a member themselves.
    #[serde(rename = "share.remove")]
    ShareRemove { folder_id: FolderId, user_id: String },
    /// Lets a member change what is in a shared folder, or only view it; only its owner can.
    #[serde(rename = "share.role")]
    ShareRole { folder_id: FolderId, user_id: String, role: Role },
    /// Changes the settings that go with the account: those given, `null` back to the default
    /// (docs/ui/settings.md#跟着账号的设置).
    #[serde(rename = "prefs.set")]
    PrefsSet(Box<PrefsSet>),
    /// This device, as the user's other devices are to see it; the request it `answered`, the one asked at
    /// that time, goes (docs/design.md#远程锁定和解锁).
    #[serde(rename = "device.set")]
    DeviceSet(DeviceSet),
    /// Asks another of the user's devices, from the device `by`, to lock or unlock; `at`, in milliseconds,
    /// is when that was asked, which a change waiting to be sent keeps.
    #[serde(rename = "device.request")]
    DeviceRequest { id: DeviceId, lock: bool, by: DeviceName, at: i64 },
    /// Names a device on the list as the user named the session it registers through, or by its own
    /// name again with none (docs/ui/settings.md).
    #[serde(rename = "device.alias")]
    DeviceAlias {
        id: DeviceId,
        #[schemars(transform = or_null)]
        alias: Option<DeviceName>,
    },
    /// Writes what tells a device from the others, or with none, takes it away.
    #[serde(rename = "device.note")]
    DeviceNote {
        id: DeviceId,
        #[schemars(transform = or_null)]
        note: Option<DeviceNote>,
    },
    /// Takes a device off the list, should it be there: signed out, or the device gone.
    #[serde(rename = "device.remove")]
    DeviceRemove { id: DeviceId },
    /// Turns a plugin on where `on` says, off with `none` (docs/design/plugins.md#启用和设备).
    #[serde(rename = "plugin.enable")]
    PluginEnable { plugin: PluginId, on: Enabled },
    /// Lets an installed plugin read and change folders `folders` and all in them alone, beyond its own; all with
    /// `null` (docs/design/plugins/permissions.md).
    #[serde(rename = "plugin.scope")]
    PluginScope { plugin: PluginId, folders: Option<Vec<FolderId>> },
    /// Whether the daily check puts newer versions of plugin `plugin`, installed from GitHub, in place by itself
    /// (docs/design/plugins/install.md).
    #[serde(rename = "plugin.auto_update")]
    PluginAutoUpdate { plugin: PluginId, on: bool },
    /// How the app's AI has plugin `plugin` do things for the user (docs/ai.md#用插件的功能).
    #[serde(rename = "plugin.ai")]
    PluginAi {
        plugin: PluginId,
        #[serde(rename = "use")]
        ai: AiUse,
    },
    /// Installs a plugin, or puts another version in place of the one installed: `file`, a package as
    /// `POST /plugins/check` keeps it, with its `manifest` and `size`. Turned on where `on` says, or as its
    /// screens say; an update stays where it was (docs/design/plugins/install.md).
    #[serde(rename = "plugin.install")]
    PluginInstall {
        plugin: PluginId,
        manifest: Box<Manifest>,
        file: FileId,
        size: FileSize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        on: Option<Enabled>,
    },
    /// Puts plugin `plugin`'s version before the last update back, with its data and badges then; its data,
    /// started anew, is of `generation` (docs/design/plugins/install.md).
    #[serde(rename = "plugin.rollback")]
    PluginRollback { plugin: PluginId, generation: FileId },
    /// Removes a plugin installed, with its badges; its data too unless `keep_data`.
    #[serde(rename = "plugin.remove")]
    PluginRemove {
        plugin: PluginId,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        #[ts(optional, as = "Option<bool>")]
        keep_data: bool,
    },
    /// Keeps `value` under `key` in plugin `plugin`'s data, `null` taking the key away; written for its data
    /// as of `generation` (docs/design/plugins/data.md).
    #[serde(rename = "plugin.set")]
    PluginSet {
        plugin: PluginId,
        generation: FileId,
        key: DataKey,
        #[ts(type = "unknown")]
        value: serde_json::Value,
    },
    /// As `plugin.set`, saying what it changes of the value there, which is to be the one change `rev` set still: else it is turned
    /// down, `stale`, and nothing is changed (docs/design/plugins/data.md#只传改动).
    #[serde(rename = "plugin.patch")]
    PluginPatch { plugin: PluginId, generation: FileId, key: DataKey, rev: MutationId, patch: Vec<Edit> },
    /// Puts plugin `plugin`'s badge on `task`, or takes it off with `null`.
    #[serde(rename = "plugin.badge")]
    PluginBadge {
        plugin: PluginId,
        generation: FileId,
        task: TaskId,
        #[schemars(transform = or_null)]
        badge: Option<Badge>,
    },
    /// Puts plugin `plugin`'s mark on `day` in the calendar, or takes it off with `null`.
    #[serde(rename = "plugin.mark")]
    PluginMark {
        plugin: PluginId,
        generation: FileId,
        day: Date,
        #[schemars(transform = or_null)]
        mark: Option<Mark>,
    },
    /// Puts up plugin `plugin`'s card `name`, for other plugins to show, or takes it down with `null`.
    #[serde(rename = "plugin.card")]
    PluginCard {
        plugin: PluginId,
        generation: FileId,
        name: CardName,
        #[schemars(transform = or_null)]
        card: Option<Card>,
    },
    /// Says the user saw the reminder of `task` at `at`, or put it off `until` then, on one device, for the
    /// others to follow; or saw it and `asked` for one more `until` then (docs/design/dates.md#提醒).
    #[serde(rename = "reminder.handle")]
    ReminderHandle {
        task: TaskId,
        at: i64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        until: Option<i64>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        #[ts(as = "Option<bool>", optional)]
        asked: bool,
    },
    /// Puts `task` in “接下来” by hand among the tasks due at once with it, by `sort_key`: in the user's
    /// order there alone (docs/design.md#排序).
    #[serde(rename = "next.order")]
    NextOrder { task: TaskId, sort_key: SortKey },
    #[serde(rename = "undo")]
    Undo { mutation: MutationId },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FolderCreate {
    pub id: FolderId,
    pub name: Name,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub parent_id: Option<FolderId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort_key: Option<SortKey>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort_by: Option<SortBy>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<FolderColor>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon: Option<FolderIcon>,
    #[serde(default, skip_serializing_if = "is_empty")]
    #[ts(as = "Option<Description>", optional)]
    pub description: Description,
    /// Makes it the plugin's own folder for good (docs/design/plugins/folders.md): from a plugin only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub access: Option<Access>,
    /// Where in the app what is in it shows, `edit` or `view` as it is; everywhere without.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub show: Option<BTreeSet<Show>>,
    /// What other plugins may do in it, `hidden` as it is; nothing without.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub plugins: Option<Opened>,
}

impl FolderCreate {
    /// An empty folder at the root, as new ones are: the fields that differ go in.
    pub fn of(id: FolderId, name: Name) -> Self {
        Self {
            id,
            name,
            parent_id: None,
            sort_key: None,
            sort_by: None,
            color: None,
            icon: None,
            description: Description::default(),
            access: None,
            show: None,
            plugins: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FolderUpdate {
    pub id: FolderId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub name: Option<Name>,
    /// `null` moves the folder to the root.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub parent_id: Option<Option<FolderId>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort_key: Option<SortKey>,
    /// `null` goes back to manual order.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub sort_by: Option<Option<SortBy>>,
    /// `null` goes back to the default.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub color: Option<Option<FolderColor>>,
    /// `null` goes back to the default.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub icon: Option<Option<FolderIcon>>,
    /// `""` clears it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub description: Option<Description>,
    /// Archives it with all in it, or takes it back out (docs/design.md#归档).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub archived: Option<bool>,
    /// Of the plugin's own folder out of the folder tree, by that plugin only: from `edit` to `view` or back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub access: Option<Access>,
    /// Of the plugin's own folder, by that plugin only; `null` shows it everywhere.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub show: Option<Option<BTreeSet<Show>>>,
    /// Of the plugin's own hidden folder, by that plugin only; `null` takes back what it opened.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub plugins: Option<Option<Opened>>,
}

impl FolderUpdate {
    /// Leaves folder `id` as it is: the fields to change go in.
    pub fn of(id: FolderId) -> Self {
        Self {
            id,
            name: None,
            parent_id: None,
            sort_key: None,
            sort_by: None,
            color: None,
            icon: None,
            description: None,
            archived: None,
            access: None,
            show: None,
            plugins: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TaskCreate {
    pub id: TaskId,
    pub title: Title,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folder_id: Option<FolderId>,
    #[serde(default, skip_serializing_if = "is_empty")]
    #[ts(as = "Option<Description>", optional)]
    pub description: Description,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub start: Option<Date>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub start_time: Option<Time>,
    /// Reminders by the start (docs/design/dates.md#提醒).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Remind>>", optional)]
    pub start_reminders: Vec<Remind>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<RemindAt>>", optional)]
    pub remind_at: Vec<RemindAt>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub due: Option<Due>,
    /// In place of `due` (docs/design/dates.md#前置完成后的截止).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub due_after: Option<DueAfter>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort_key: Option<SortKey>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub done: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub done_at: Option<i64>,
    /// User ids, in a shared folder only.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub assignees: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub tags: Vec<Tag>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub starred: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TaskUpdate {
    pub id: TaskId,
    /// `null` moves the task to the root.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub folder_id: Option<Option<FolderId>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub title: Option<Title>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub description: Option<Description>,
    /// `null` clears the start date, with its time and the reminders by it.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub start: Option<Option<Date>>,
    /// `null` clears the time of the start; without it, a new start date keeps the time.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub start_time: Option<Option<Time>>,
    /// All the reminders by the start, in place of those there are; without them, those left with
    /// nothing to go by go (docs/design/dates.md#提醒).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub start_reminders: Option<Vec<Remind>>,
    /// All the reminders at times of their own, in place of those there are.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub remind_at: Option<Vec<RemindAt>>,
    /// `null` clears the due date, and with it `due_after`.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub due: Option<Option<Due>>,
    /// In place of `due` (docs/design/dates.md#前置完成后的截止); `null` clears it and the due date it
    /// gave.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub due_after: Option<Option<DueAfter>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort_key: Option<SortKey>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub done: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub done_at: Option<i64>,
    /// The day on the device that marks a task done: a repeating task's next due date counts
    /// from it, so it must be given for one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub today: Option<Date>,
    /// The time of a repeating task it marks done, as a list on a phone showed it: should that
    /// time be done already, or gone, it is not done again (docs/api.md#改动).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub occurrence: Option<Occurrence>,
    /// Pauses a task to do, or takes it up again (docs/design.md#暂停): only the mark; the due date a repeating one is taken
    /// up with is given along with it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub paused: Option<bool>,
    /// What it is paused for, given as it is paused or while it is; `null` for nothing said.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub pause_note: Option<Option<PauseNote>>,
    /// User ids to add to its assignees and to take off them, those it has then: two people
    /// assigning at once both count.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub assign: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<String>>", optional)]
    pub unassign: Vec<String>,
    /// Tags to add to those it has then, after them, and to take off, as with assignees.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub tag: Vec<Tag>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub untag: Vec<Tag>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub starred: Option<bool>,
}

impl TaskUpdate {
    /// Leaves task `id` as it is: the fields to change go in.
    pub fn of(id: TaskId) -> Self {
        Self {
            id,
            folder_id: None,
            title: None,
            description: None,
            start: None,
            start_time: None,
            start_reminders: None,
            remind_at: None,
            due: None,
            due_after: None,
            sort_key: None,
            done: None,
            done_at: None,
            today: None,
            occurrence: None,
            paused: None,
            pause_note: None,
            assign: Vec::new(),
            unassign: Vec::new(),
            tag: Vec::new(),
            untag: Vec::new(),
            starred: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AiJobCreate {
    pub id: AiJobId,
    /// Organizing when not given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub kind: Option<JobKind>,
    pub text: JobText,
    pub local_time: LocalTime,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folder_id: Option<FolderId>,
    /// The device's own (docs/ai.md#提示词和结果).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reminders: Option<DefaultReminders>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub day: Option<Date>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub time: Option<Time>,
    /// The start of the stretch of the day that `time` ends.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub from_time: Option<Time>,
    /// A tidying's suggestions to be taken as they come.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub apply: bool,
    /// Only a tidying's: of these tasks alone, up to `MAX_JOB_TASKS`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<TaskId>>", optional)]
    pub tasks: Vec<TaskId>,
    /// What a recap's report goes over; only a recap's, which has it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub recap: Option<RecapOf>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceSet {
    pub id: DeviceId,
    pub name: DeviceName,
    /// Said since devices have an app and a kind, which older apps leave out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub app: Option<DeviceApp>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub kind: Option<DeviceKind>,
    /// Older apps': the desktop app, not a browser.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub desktop: bool,
    /// Left out with the privacy lock on, for an older server, which knows no other, to take it.
    #[serde(default = "with_pin")]
    #[ts(as = "Option<bool>", optional)]
    pub pin: bool,
    pub locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answered: Option<i64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PrefsSet {
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub reminders: Option<Option<DefaultReminders>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub language: Option<Option<Language>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub accent: Option<Option<Accent>>,
    /// One of NextTodo's own themes; given without `plugin_theme`, it is in use instead of a plugin's.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub theme: Option<Option<Theme>>,
    /// A plugin's theme, given with its base as `theme`.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub plugin_theme: Option<Option<PluginThemeId>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub week_start: Option<Option<WeekStart>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub time_grid: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub time_grid_hours: Option<Option<Hours>>,
    /// Older apps': the holidays plugin on all devices (`true`, `null`) or none.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub holidays: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub holiday_region: Option<Option<Region>>,
    /// Older apps': the lunar plugin on all devices (`true`, `null`) or none.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub lunar: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub task_colors: Option<Option<bool>>,
    /// Older apps': `true` turns the countdown plugin on all devices, as `countdown_all` is.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub countdown: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub countdown_all: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub keep_done: Option<Option<KeepDone>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub log_days: Option<Option<LogDays>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub keep_chains: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub rest_repeats: Option<Option<bool>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub add_to: Option<Option<AddTo>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub new_tasks: Option<Option<NewTasks>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub root_sort_by: Option<Option<SortBy>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub root_name: Option<Option<Name>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub root_color: Option<Option<FolderColor>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub root_icon: Option<Option<FolderIcon>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub hidden_from_next: Option<Option<Vec<FolderId>>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub calendar_only_mine: Option<Option<Vec<FolderId>>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub tidy_prompts: Option<Option<QuickPrompts>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub recap_prompts: Option<Option<QuickPrompts>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub ai_pictures: Option<Option<AiPictures>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub tag_styles: Option<Option<TagStyles>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub filters: Option<Option<Filters>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub fixed_time_zone: Option<Option<TimeZone>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub time_zone: Option<Option<TimeZone>>,
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = or_null)]
    #[ts(optional)]
    pub system_language: Option<Option<Language>>,
    /// Only those not set yet: a device's own settings going into the account
    /// (docs/ui/settings.md#跟着账号的设置).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub if_unset: bool,
}

fn is_empty(d: &Description) -> bool {
    d.as_str().is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json};

    const ID: &str = "019a4b2c-0000-7000-8000-000000000001";

    #[test]
    fn tells_null_from_missing() {
        let op: Op = from_value(json!({ "op": "task.update", "id": ID, "due": null })).unwrap();
        let Op::TaskUpdate(TaskUpdate { due, folder_id, .. }) = op else { panic!() };
        assert_eq!(due, Some(None));
        assert_eq!(folder_id, None);
    }

    #[test]
    fn rejects_unknown_fields_and_empty_mutations() {
        assert!(from_value::<Op>(json!({ "op": "folder.create", "id": ID, "name": "x", "parent": ID })).is_err());
        assert!(from_value::<Op>(json!({ "op": "task.archive", "id": ID })).is_err());
        assert!(from_value::<Mutation>(json!({ "id": ID, "ops": [] })).is_err());
        assert!(from_value::<Mutation>(json!({ "id": ID, "ops": [{ "op": "task.delete", "id": ID }] })).is_ok());
    }
}

/// The ops' JSON Schema, which the web app checks the ops plugins submit with: written where the
/// TypeScript types go, as they are.
#[test]
fn export_bindings_op_schema() {
    let dir = std::env::var("TS_RS_EXPORT_DIR").expect("TS_RS_EXPORT_DIR");
    let mut schema = schemars::schema_for!(Op);
    null_where_marked(&mut schema);
    let schema = serde_json::to_string_pretty(&schema).expect("a schema serializes");
    std::fs::write(format!("{dir}/Op.schema.json"), schema + "\n").expect("the schema is written");
}

/// `null` kept in the fields `or_null` marked, taken out of the others: as the TypeScript types have it,
/// in an optional field it is no value, which the field's absence says.
#[cfg(test)]
fn null_where_marked(schema: &mut schemars::Schema) {
    use serde_json::Value;
    let is_null = |v: &Value| v.get("type").is_some_and(|t| t == "null");
    if let Some(fields) = schema.get_mut("properties").and_then(Value::as_object_mut) {
        for field in fields.values_mut().filter_map(Value::as_object_mut) {
            if field.remove("nullable").is_some() {
                continue;
            }
            if let Some(Value::Array(types)) = field.get_mut("type") {
                types.retain(|t| t != "null");
                if let [one] = &types[..] {
                    let one = one.clone();
                    field.insert("type".to_owned(), one);
                }
            }
            if let Some(Value::Array(any)) = field.remove("anyOf") {
                let [value] = &any.into_iter().filter(|v| !is_null(v)).collect::<Vec<_>>()[..] else { panic!("one schema besides null") };
                field.extend(value.as_object().expect("a schema").clone());
            }
        }
    }
    schemars::transform::transform_subschemas(&mut null_where_marked, schema);
}
