//! How changes read, one line each: in the change log, and as what a tool did.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::hash::Hash;

use nexttodo_core::board::{Now, Snapshot};
use nexttodo_core::i18n::upper_first;
use nexttodo_core::model::{
    Access, AiJob, Attachment, AttachmentId, CallState, Change, Completion, Due, Effect, Folder, FolderId, Holder, JobState, Link, Person,
    Prefs, Show, Tag, Task, TaskId, Updated,
};
use nexttodo_core::ops::Op;
use nexttodo_core::tr;
use serde::Serialize;
use serde_json::{Value, json};
use ts_rs::TS;

use super::text::{SHORT, due_after, excerpt, job_item, moment, reminders, repeat, sort_by, span, start};

/// Folder paths, task numbers and people as they were at one point in the change log, for the user
/// `me`.
#[derive(Clone)]
pub struct Names {
    me: String,
    people: HashMap<String, Person>,
    folders: HashMap<FolderId, (Option<FolderId>, String)>,
    /// The shared folders, by whose they are.
    shares: HashMap<FolderId, String>,
    /// A task's number changes only as it moves into or out of a folder someone else shares, so
    /// this keeps every task it has seen, by its latest number and whose it was then.
    tasks: HashMap<TaskId, (i64, Option<String>)>,
    /// The start of each such task's title, as it was then.
    titles: HashMap<TaskId, String>,
    /// The tags the batch being read was asked to rename, each to what: one gone into another is, by what it changed
    /// alone, one deleted.
    renaming: Vec<(Tag, Tag)>,
}

impl Names {
    /// The names now, in `snap`, also of the `others` the changes to read mention whom it doesn't
    /// know (`strangers`).
    pub fn new(snap: &Snapshot, me: &str, others: Vec<Person>) -> Self {
        let mut names = Names {
            me: me.to_owned(),
            people: snap.people.iter().cloned().chain(others).map(|p| (p.id.clone(), p)).collect(),
            folders: snap.folders.iter().map(|f| (f.id, (f.parent_id, f.name.as_str().to_owned()))).collect(),
            shares: snap.shares.iter().map(|sh| (sh.folder_id, sh.owner.clone())).collect(),
            tasks: HashMap::new(),
            titles: HashMap::new(),
            renaming: Vec::new(),
        };
        for t in &snap.tasks {
            names.seen(t);
        }
        names
    }

    /// To read what `ops` did.
    pub fn asked(&mut self, ops: &[Op]) {
        let renames = ops.iter().filter_map(|op| if let Op::TagRename { from, to } = op { Some((from.clone(), to.clone())) } else { None });
        self.renaming = renames.collect();
    }

    fn seen(&mut self, t: &Task) {
        let owner = self.foreign(t.folder_id);
        self.tasks.insert(t.id, (t.number, owner));
        self.titles.insert(t.id, excerpt(t.title.as_str(), SHORT));
    }

    /// The username of whose what is in folder `f` is, when that is someone else.
    fn foreign(&self, f: Option<FolderId>) -> Option<String> {
        let owner = self.up(f, HashSet::new()).find_map(|id| self.shares.get(&id))?;
        (*owner != self.me).then(|| self.username(owner))
    }

    /// Folder `from` and those it is in, as far as known, past those `seen`. Gone back over a time the
    /// user didn't see a folder, as a member taken off a share and added again, the folders can be
    /// inside one of their own: going up stops before it comes round again.
    fn up(&self, from: Option<FolderId>, mut seen: HashSet<FolderId>) -> impl Iterator<Item = FolderId> + '_ {
        std::iter::successors(from, |id| self.folders.get(id).and_then(|(parent, _)| *parent)).take_while(move |id| seen.insert(*id))
    }

    pub fn username(&self, id: &str) -> String {
        self.people.get(id).map_or_else(|| id.to_owned(), |p| p.username.clone())
    }

    /// Someone's display name.
    pub fn person(&self, id: &str) -> String {
        self.people.get(id).map_or_else(super::text::left, |p| p.display_name.clone())
    }

    /// A task's number in data, with whose it is when it is someone else's.
    fn task(&self, t: &Task) -> Value {
        match self.foreign(t.folder_id) {
            Some(owner) => json!({ "task": t.number, "owner": owner }),
            None => json!({ "task": t.number }),
        }
    }

    /// `#12`, or `@alice#12`.
    fn label(&self, t: &Task) -> String {
        match self.foreign(t.folder_id) {
            Some(owner) => format!("@{owner}#{}", t.number),
            None => format!("#{}", t.number),
        }
    }

    /// `#12 出设计稿`, or `@alice#12 出设计稿`.
    fn item(&self, t: &Task) -> String {
        format!("{} {}", self.label(t), excerpt(t.title.as_str(), SHORT))
    }

    /// A task by its number and title as last seen: `#12 出设计稿`.
    fn mention(&self, id: TaskId) -> String {
        match self.titles.get(&id) {
            Some(title) => format!("{} {title}", self.number(id)),
            None => self.number(id),
        }
    }

    /// Steps back over one change, to the names from before it. Sharing is stepped over a change at a
    /// time, by `changes`.
    pub fn undo(&mut self, e: &Effect) {
        match e {
            Effect::Folder(Change::Created(f)) => {
                self.folders.remove(&f.id);
            }
            Effect::Folder(Change::Updated { before: f, .. } | Change::Deleted(f)) => {
                self.folders.insert(f.id, (f.parent_id, f.name.as_str().to_owned()));
            }
            Effect::Task(Change::Created(t) | Change::Deleted(t)) | Effect::Task(Change::Updated { before: t, .. }) => self.seen(t),
            Effect::Dependency(_)
            | Effect::Completion(_)
            | Effect::Attachment(_)
            | Effect::AiJob(_)
            | Effect::Share(_)
            | Effect::Person(_)
            | Effect::Prefs(_)
            | Effect::Device(_)
            | Effect::Plugin(_)
            | Effect::PluginData(_)
            | Effect::PluginBadge(_)
            | Effect::PluginMark(_)
            | Effect::PluginCard(_)
            | Effect::ReminderHandle(_)
            | Effect::NextOrder(_) => {}
        }
    }

    fn path(&self, f: Option<FolderId>) -> String {
        let Some(id) = f else { return "/".into() };
        match self.folders.get(&id) {
            Some((parent, name)) => self.path_of(id, *parent, name),
            None => tr!("已删除的文件夹"),
        }
    }

    /// The path folder `id` had under `parent` with `name`: `/工作/网站改版`, or `@alice/装修/水电`.
    fn path_of(&self, id: FolderId, parent: Option<FolderId>, name: &str) -> String {
        let mut parts: Vec<&str> =
            self.up(parent, HashSet::from([id])).map_while(|up| self.folders.get(&up).map(|(_, name)| name.as_str())).collect();
        parts.reverse();
        parts.push(name);
        let owner = if self.shares.contains_key(&id) { self.foreign(Some(id)) } else { self.foreign(parent) };
        match owner {
            Some(owner) => format!("@{owner}/{}", parts.join("/")),
            None => format!("/{}", parts.join("/")),
        }
    }

    /// What an attachment belongs to: `#12`, or the AI job it came with.
    fn holder(&self, h: Holder) -> (String, Value) {
        match h {
            Holder::Task(t) => (self.number(t), self.tasks.get(&t).map_or(Value::Null, |(n, _)| (*n).into())),
            Holder::Job(_) => (tr!("AI 整理请求"), Value::Null),
        }
    }

    fn number(&self, id: TaskId) -> String {
        match self.tasks.get(&id) {
            None => tr!("已删除的事项"),
            Some((n, None)) => format!("#{n}"),
            Some((n, Some(owner))) => format!("@{owner}#{n}"),
        }
    }
}

/// The people `effects` mention whom `snap` doesn't know, as when they no longer share a folder
/// with the user: `Names` needs them too.
pub fn strangers<'a>(snap: &Snapshot, effects: impl IntoIterator<Item = &'a Effect>) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for e in effects {
        let shares = match e {
            Effect::Share(Change::Created(sh) | Change::Deleted(sh)) => vec![sh],
            Effect::Share(Change::Updated { before, after }) => vec![before, after],
            _ => continue,
        };
        for id in shares.into_iter().flat_map(|sh| std::iter::once(&sh.owner).chain(&sh.members)) {
            if !snap.people.iter().any(|p| p.id == *id) && !found.contains(id) {
                found.push(id.clone());
            }
        }
    }
    found
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Kind {
    TagRenamed,
    TagMerged,
    TagDeleted,
    FolderCreated,
    FolderRenamed,
    FolderMoved,
    FolderSorted,
    FolderSortBy,
    FolderStyled,
    FolderDescribed,
    FolderArchived,
    FolderRestored,
    FolderShown,
    FolderAccess,
    FolderDeleted,
    TaskCreated,
    TaskDone,
    TaskDropped,
    TaskReopened,
    TaskPaused,
    TaskResumed,
    TaskStarred,
    TaskUnstarred,
    TaskRepeated,
    TaskMoved,
    TaskEdited,
    TaskDeleted,
    DepAdded,
    DepRemoved,
    AttachmentAdded,
    AttachmentRenamed,
    AttachmentSaved,
    AttachmentMoved,
    AttachmentDeleted,
    JobCreated,
    JobStarted,
    JobFailed,
    JobReady,
    JobRetried,
    JobDeleted,
    CallConfirmed,
    CallDone,
    CallFailed,
    MemberAdded,
    MemberRemoved,
    MemberRole,
    PersonRenamed,
    // After what they come with: an import's folders, a tag's renaming.
    TagCreated,
    FilterEdited,
}

impl Kind {
    /// How one change reads, before what it changed; in English starting in lower case, as it may
    /// follow another's. In the change log's own words: a command's help may say the same Chinese
    /// otherwise.
    fn one(self) -> String {
        match self {
            Kind::TagCreated => tr!("新建标签", context = "log"),
            Kind::TagRenamed => tr!("标签改名", context = "log"),
            Kind::TagMerged => tr!("合并标签", context = "log"),
            Kind::TagDeleted => tr!("删除标签", context = "log"),
            Kind::FilterEdited => tr!("修改筛选", context = "log"),
            Kind::FolderCreated => tr!("新建文件夹", context = "log"),
            Kind::FolderRenamed => tr!("文件夹改名", context = "log"),
            Kind::FolderMoved => tr!("移动文件夹", context = "log"),
            Kind::FolderSorted => tr!("调整文件夹顺序", context = "log"),
            Kind::FolderSortBy => tr!("改排序方式", context = "log"),
            Kind::FolderStyled => tr!("改文件夹的颜色和图标", context = "log"),
            Kind::FolderDescribed => tr!("修改文件夹的描述", context = "log"),
            Kind::FolderArchived => tr!("归档文件夹", context = "log"),
            Kind::FolderRestored => tr!("恢复文件夹", context = "log"),
            Kind::FolderShown => tr!("改文件夹出现的位置", context = "log"),
            Kind::FolderAccess => tr!("改文件夹的权限", context = "log"),
            Kind::FolderDeleted => tr!("删除文件夹", context = "log"),
            Kind::TaskCreated => tr!("添加", context = "log"),
            Kind::TaskDone => tr!("完成", context = "log"),
            Kind::TaskDropped => tr!("放弃", context = "log"),
            Kind::TaskReopened => tr!("重新打开", context = "log"),
            Kind::TaskRepeated => tr!("顺延", context = "log"),
            Kind::TaskPaused => tr!("暂停", context = "log"),
            Kind::TaskResumed => tr!("恢复", context = "log"),
            Kind::TaskStarred => tr!("标星", context = "log"),
            Kind::TaskUnstarred => tr!("取消标星", context = "log"),
            Kind::TaskMoved => tr!("移动", context = "log"),
            Kind::TaskEdited => tr!("修改", context = "log"),
            Kind::TaskDeleted => tr!("删除", context = "log"),
            Kind::DepAdded => tr!("添加依赖", context = "log"),
            Kind::DepRemoved => tr!("删除依赖", context = "log"),
            Kind::AttachmentAdded => tr!("添加附件", context = "log"),
            Kind::AttachmentRenamed => tr!("附件改名", context = "log"),
            Kind::AttachmentSaved => tr!("更新附件内容", context = "log"),
            Kind::AttachmentMoved => tr!("移动附件", context = "log"),
            Kind::AttachmentDeleted => tr!("删除附件", context = "log"),
            Kind::JobCreated => tr!("提交 AI 整理", context = "log"),
            Kind::JobStarted => tr!("开始 AI 整理", context = "log"),
            Kind::JobFailed => tr!("AI 整理失败", context = "log"),
            Kind::JobReady => tr!("AI 整理建议就绪", context = "log"),
            Kind::JobRetried => tr!("重试 AI 整理", context = "log"),
            Kind::JobDeleted => tr!("移除 AI 整理请求", context = "log"),
            Kind::CallConfirmed => tr!("确认插件动作", context = "log"),
            Kind::CallDone => tr!("执行插件动作", context = "log"),
            Kind::CallFailed => tr!("插件动作执行失败", context = "log"),
            Kind::MemberAdded => tr!("添加成员", context = "log"),
            Kind::MemberRemoved => tr!("移除成员", context = "log"),
            Kind::MemberRole => tr!("改成员的权限", context = "log"),
            Kind::PersonRenamed => tr!("用户改名", context = "log"),
        }
    }

    /// How `count` changes read, before a list of what they changed.
    fn many(self, count: usize) -> String {
        match self {
            Kind::TagCreated => tr!("新建 {{count}} 个标签", count = count),
            Kind::TagRenamed => tr!("改名 {{count}} 个标签", count = count),
            Kind::TagMerged => tr!("合并 {{count}} 个标签", count = count),
            Kind::TagDeleted => tr!("删除 {{count}} 个标签", count = count),
            Kind::FilterEdited => tr!("修改 {{count}} 个筛选", count = count),
            Kind::FolderCreated => tr!("新建 {{count}} 个文件夹", count = count),
            Kind::FolderRenamed => tr!("改名 {{count}} 个文件夹", count = count),
            Kind::FolderMoved => tr!("移动 {{count}} 个文件夹", count = count),
            Kind::FolderSorted => tr!("调整顺序 {{count}} 个文件夹", count = count),
            Kind::FolderSortBy => tr!("改排序方式 {{count}} 个文件夹", count = count),
            Kind::FolderStyled => tr!("改颜色和图标 {{count}} 个文件夹", count = count),
            Kind::FolderDescribed => tr!("修改 {{count}} 个文件夹的描述", count = count),
            Kind::FolderArchived => tr!("归档 {{count}} 个文件夹", count = count),
            Kind::FolderRestored => tr!("恢复 {{count}} 个文件夹", count = count),
            Kind::FolderShown => tr!("改 {{count}} 个文件夹出现的位置", count = count),
            Kind::FolderAccess => tr!("改 {{count}} 个文件夹的权限", count = count),
            Kind::FolderDeleted => tr!("删除 {{count}} 个文件夹", count = count),
            Kind::TaskCreated => tr!("添加 {{count}} 项", count = count),
            Kind::TaskDone => tr!("完成 {{count}} 项", count = count),
            Kind::TaskDropped => tr!("放弃 {{count}} 项", count = count),
            Kind::TaskReopened => tr!("重新打开 {{count}} 项", count = count),
            Kind::TaskRepeated => tr!("顺延 {{count}} 项", count = count),
            Kind::TaskPaused => tr!("暂停 {{count}} 项", count = count),
            Kind::TaskResumed => tr!("恢复 {{count}} 项", count = count),
            Kind::TaskStarred => tr!("标星 {{count}} 项", count = count),
            Kind::TaskUnstarred => tr!("取消标星 {{count}} 项", count = count),
            Kind::TaskMoved => tr!("移动 {{count}} 项", count = count),
            Kind::TaskEdited => tr!("修改 {{count}} 项", count = count),
            Kind::TaskDeleted => tr!("删除 {{count}} 项", count = count),
            Kind::DepAdded => tr!("添加 {{count}} 条依赖", count = count),
            Kind::DepRemoved => tr!("删除 {{count}} 条依赖", count = count),
            Kind::AttachmentAdded => tr!("添加 {{count}} 个附件", count = count),
            Kind::AttachmentRenamed => tr!("改名 {{count}} 个附件", count = count),
            Kind::AttachmentSaved => tr!("更新 {{count}} 个附件的内容", count = count),
            Kind::AttachmentMoved => tr!("移动 {{count}} 个附件", count = count),
            Kind::AttachmentDeleted => tr!("删除 {{count}} 个附件", count = count),
            Kind::JobCreated => tr!("提交 AI 整理 {{count}} 条", count = count),
            Kind::JobStarted => tr!("开始 AI 整理 {{count}} 条", count = count),
            Kind::JobFailed => tr!("AI 整理失败 {{count}} 条", count = count),
            Kind::JobReady => tr!("AI 整理建议就绪 {{count}} 条", count = count),
            Kind::JobRetried => tr!("重试 AI 整理 {{count}} 条", count = count),
            Kind::JobDeleted => tr!("移除 AI 整理请求 {{count}} 条", count = count),
            Kind::CallConfirmed => tr!("确认 {{count}} 个插件动作", count = count),
            Kind::CallDone => tr!("执行 {{count}} 个插件动作", count = count),
            Kind::CallFailed => tr!("{{count}} 个插件动作执行失败", count = count),
            Kind::MemberAdded => tr!("添加成员 {{count}} 人", count = count),
            Kind::MemberRemoved => tr!("移除成员 {{count}} 人", count = count),
            Kind::MemberRole => tr!("改权限 {{count}} 人", count = count),
            Kind::PersonRenamed => tr!("改名 {{count}} 人", count = count),
        }
    }

    /// Whether it adds what it is about, deletes it or changes it.
    fn change(self) -> LogChange {
        match self {
            Kind::TagCreated
            | Kind::FolderCreated
            | Kind::TaskCreated
            | Kind::DepAdded
            | Kind::AttachmentAdded
            | Kind::JobCreated
            | Kind::MemberAdded => LogChange::Created,
            Kind::TagDeleted
            | Kind::FolderDeleted
            | Kind::TaskDeleted
            | Kind::DepRemoved
            | Kind::AttachmentDeleted
            | Kind::JobDeleted
            | Kind::MemberRemoved => LogChange::Deleted,
            Kind::TagRenamed
            | Kind::TagMerged
            | Kind::FilterEdited
            | Kind::FolderRenamed
            | Kind::FolderMoved
            | Kind::FolderSorted
            | Kind::FolderSortBy
            | Kind::FolderStyled
            | Kind::FolderDescribed
            | Kind::FolderArchived
            | Kind::FolderRestored
            | Kind::FolderShown
            | Kind::FolderAccess
            | Kind::TaskDone
            | Kind::TaskDropped
            | Kind::TaskReopened
            | Kind::TaskRepeated
            | Kind::TaskPaused
            | Kind::TaskResumed
            | Kind::TaskStarred
            | Kind::TaskUnstarred
            | Kind::TaskMoved
            | Kind::TaskEdited
            | Kind::AttachmentRenamed
            | Kind::AttachmentSaved
            | Kind::AttachmentMoved
            | Kind::JobStarted
            | Kind::JobFailed
            | Kind::JobReady
            | Kind::JobRetried
            | Kind::CallConfirmed
            | Kind::CallDone
            | Kind::CallFailed
            | Kind::MemberRole
            | Kind::PersonRenamed => LogChange::Updated,
        }
    }

    /// Its name in data.
    fn code(self) -> &'static str {
        match self {
            Kind::TagCreated => "tag_created",
            Kind::TagRenamed => "tag_renamed",
            Kind::TagMerged => "tag_merged",
            Kind::TagDeleted => "tag_deleted",
            Kind::FilterEdited => "filter_edited",
            Kind::FolderCreated => "folder_created",
            Kind::FolderRenamed => "folder_renamed",
            Kind::FolderMoved => "folder_moved",
            Kind::FolderSorted => "folder_sorted",
            Kind::FolderSortBy => "folder_sort_by",
            Kind::FolderStyled => "folder_styled",
            Kind::FolderDescribed => "folder_described",
            Kind::FolderArchived => "folder_archived",
            Kind::FolderRestored => "folder_restored",
            Kind::FolderShown => "folder_shown",
            Kind::FolderAccess => "folder_access",
            Kind::FolderDeleted => "folder_deleted",
            Kind::TaskCreated => "task_created",
            Kind::TaskDone => "task_done",
            Kind::TaskDropped => "task_dropped",
            Kind::TaskReopened => "task_reopened",
            Kind::TaskRepeated => "task_repeated",
            Kind::TaskPaused => "task_paused",
            Kind::TaskResumed => "task_resumed",
            Kind::TaskStarred => "task_starred",
            Kind::TaskUnstarred => "task_unstarred",
            Kind::TaskMoved => "task_moved",
            Kind::TaskEdited => "task_edited",
            Kind::TaskDeleted => "task_deleted",
            Kind::DepAdded => "dep_added",
            Kind::DepRemoved => "dep_removed",
            Kind::AttachmentAdded => "attachment_added",
            Kind::AttachmentRenamed => "attachment_renamed",
            Kind::AttachmentSaved => "attachment_saved",
            Kind::AttachmentMoved => "attachment_moved",
            Kind::AttachmentDeleted => "attachment_deleted",
            Kind::JobCreated => "job_created",
            Kind::JobStarted => "job_started",
            Kind::JobFailed => "job_failed",
            Kind::JobReady => "job_ready",
            Kind::JobRetried => "job_retried",
            Kind::JobDeleted => "job_deleted",
            Kind::CallConfirmed => "plugin_call_confirmed",
            Kind::CallDone => "plugin_call_done",
            Kind::CallFailed => "plugin_call_failed",
            Kind::MemberAdded => "member_added",
            Kind::MemberRemoved => "member_removed",
            Kind::MemberRole => "member_role",
            Kind::PersonRenamed => "person_renamed",
        }
    }
}

/// The due date a repeating task moved on to: done, counted once more, wherever its next time falls,
/// also when it was made to repeat as it was done; or skipped, only when it is due changed, and to a later
/// time, as one moved on by hand reads too.
fn moved_on<'a>(before: &Task, after: &'a Task) -> Option<&'a Due> {
    let count = |t: &Task| t.completions.as_ref().map_or(0, |c| c.count.get());
    let a = after.due.as_ref()?;
    let done = count(after) > count(before) && a.repeat.is_some();
    let skipped = before.due.as_ref().is_some_and(|b| {
        b.repeat.is_some() && count(after) == count(before) && (&a.date, a.time()) > (&b.date, b.time()) && only_moved(b, a)
    });
    (done || skipped).then_some(a)
}

/// Whether `before` went on to `after`, another day or, by the clock, another time.
fn only_moved(before: &Due, after: &Due) -> bool {
    *after == before.moved_to(after.date.clone(), after.time().filter(|_| before.by_clock()).cloned())
}

/// Whether a repeating task was done or given up for good, the repeat ending with it: the last time,
/// or ended.
fn ended(before: &Task, after: &Task) -> bool {
    match (&before.due, &after.due) {
        (Some(b), Some(a)) => after.done_at.is_some() && b.repeat.is_some() && *a == Due { repeat: None, ..b.clone() },
        _ => false,
    }
}

/// What changed in a task besides whether it is done, which folder it is in, and a repeating one
/// moving on, its start date along with it, or its repeat ending as it is done; its place in a folder
/// only within the same folder, as a move puts it somewhere in the new one anyway.
fn edited(before: &Task, after: &Task) -> Vec<&'static str> {
    let moved = moved_on(before, after);
    let ended = ended(before, after);
    let start = match (moved, &before.due, &before.start, &after.start) {
        (Some(to), Some(from), Some(b), Some(a)) => {
            from.start_then(b, before.start_time.as_ref(), to) != (a.clone(), after.start_time.clone())
        }
        _ => (&before.start, &before.start_time) != (&after.start, &after.start_time),
    };
    let due = match (moved, &before.due, &after.due) {
        (Some(_), Some(b), Some(a)) => !only_moved(b, a),
        _ => (before.due != after.due || before.due_after != after.due_after) && !ended,
    };
    [
        ("title", before.title != after.title),
        ("description", before.description != after.description),
        ("done_at", before.done_at.zip(after.done_at).is_some_and(|(b, a)| b != a)),
        ("start", start),
        ("due", due),
        ("reminders", before.start_reminders != after.start_reminders || before.remind_at != after.remind_at),
        ("completions", before.completions != after.completions && moved.is_none() && !ended),
        ("assignees", before.assignees != after.assignees),
        ("tags", before.tags != after.tags),
        // Given as it is paused or gone as it is resumed, it is of that.
        ("pause_note", before.paused && after.paused && before.pause_note != after.pause_note),
        ("order", before.sort_key != after.sort_key && before.folder_id == after.folder_id),
    ]
    .into_iter()
    .filter_map(|(field, changed)| changed.then_some(field))
    .collect()
}

/// The names of the fields a task's edit changed (`edited`), of its due date the reminders and the repeat apart.
fn edited_names(e: &Effect, n: &Names) -> Vec<String> {
    let Effect::Task(Change::Updated { before, after }) = e else { return Vec::new() };
    let edited = edited(before, after);
    let of_edit = |f: ChangedField| match f {
        ChangedField::Folder | ChangedField::Number => false,
        ChangedField::Start => edited.contains(&"start"),
        ChangedField::Due => edited.contains(&"due"),
        ChangedField::Completions => edited.contains(&"completions"),
        ChangedField::PauseNote => edited.contains(&"pause_note"),
        _ => true,
    };
    fields(e, n).into_iter().filter(|f| of_edit(f.field)).map(|f| f.name).collect()
}

/// `item` with the names of the fields it is about: `#8 整理报销单（截止、提醒）`.
fn of_fields(item: String, names: &[String]) -> String {
    if names.is_empty() { item } else { tr!("{{v1}}（{{v2}}）", v1 = item, v2 = names.join(&tr!("、"))) }
}

/// Each kind of change one change amounts to, as it reads and as data, given the names right after
/// it: renaming and moving a folder at once is two, and so is completing a task while retitling it.
/// A change touches one entity, so its old and new places both read in that tree.
fn describe(e: &Effect, n: &Names) -> Vec<(Kind, String, Value)> {
    match e {
        Effect::Folder(Change::Created(f)) => {
            let path = n.path_of(f.id, f.parent_id, f.name.as_str());
            vec![(Kind::FolderCreated, path.clone(), json!({ "folder": path }))]
        }
        Effect::Folder(Change::Updated { before, after }) => {
            let old = n.path_of(before.id, before.parent_id, before.name.as_str());
            let mut found = Vec::new();
            if before.name != after.name {
                found.push((Kind::FolderRenamed, format!("{old} → {}", after.name.as_str()), json!({ "folder": old, "name": after.name })));
            }
            if before.parent_id != after.parent_id {
                let to = n.path_of(after.id, after.parent_id, after.name.as_str());
                found.push((Kind::FolderMoved, format!("{old} → {to}"), json!({ "folder": old, "to": to })));
            }
            // Its place among the same folders; a move puts it somewhere in the new one anyway.
            if before.parent_id == after.parent_id && before.sort_key != after.sort_key {
                found.push((Kind::FolderSorted, old.clone(), json!({ "folder": old })));
            }
            if before.sort_by != after.sort_by {
                found.push((Kind::FolderSortBy, old.clone(), json!({ "folder": old, "sort_by": after.sort_by })));
            }
            if before.description != after.description {
                found.push((Kind::FolderDescribed, old.clone(), json!({ "folder": old })));
            }
            match (before.archived_at, after.archived_at) {
                (None, Some(_)) => found.push((Kind::FolderArchived, old.clone(), json!({ "folder": old }))),
                (Some(_), None) => found.push((Kind::FolderRestored, old.clone(), json!({ "folder": old }))),
                _ => {}
            }
            // As its plugin chose; not as one removed leaves it, an ordinary folder.
            if let (Some(b), Some(a)) = (&before.plugin, &after.plugin) {
                if b.show != a.show {
                    found.push((Kind::FolderShown, old.clone(), json!({ "folder": old, "show": a.show })));
                }
                if b.access != a.access {
                    found.push((Kind::FolderAccess, old.clone(), json!({ "folder": old, "access": a.access })));
                }
            }
            if before.color != after.color || before.icon != after.icon {
                let mut data = json!({ "folder": old });
                if before.color != after.color {
                    data["color"] = json!(after.color);
                }
                if before.icon != after.icon {
                    data["icon"] = json!(after.icon);
                }
                found.push((Kind::FolderStyled, old, data));
            }
            found
        }
        Effect::Folder(Change::Deleted(f)) => {
            let path = n.path_of(f.id, f.parent_id, f.name.as_str());
            vec![(Kind::FolderDeleted, path.clone(), json!({ "folder": path }))]
        }
        Effect::Task(Change::Created(t)) => vec![(Kind::TaskCreated, n.item(t), n.task(t))],
        Effect::Task(Change::Updated { before, after: t }) => {
            let mut found = Vec::new();
            let with = |mut v: Value, key: &str, value: Value| {
                v[key] = value;
                v
            };
            // Whether it has ended, and given up.
            let end = |t: &Task| t.done_at.map(|_| t.dropped);
            match (end(before), end(t)) {
                (b, Some(dropped)) if b != Some(dropped) => {
                    found.push((if dropped { Kind::TaskDropped } else { Kind::TaskDone }, n.item(t), n.task(t)))
                }
                (Some(_), None) => found.push((Kind::TaskReopened, n.item(t), n.task(t))),
                _ => {}
            }
            // A pause cleared by ending the task is not a resume.
            match (before.paused, t.paused) {
                (false, true) => found.push((Kind::TaskPaused, n.item(t), n.task(t))),
                (true, false) if t.done_at.is_none() => found.push((Kind::TaskResumed, n.item(t), n.task(t))),
                _ => {}
            }
            if before.starred != t.starred {
                found.push((if t.starred { Kind::TaskStarred } else { Kind::TaskUnstarred }, n.item(t), n.task(t)));
            }
            if let Some(due) = moved_on(before, t) {
                let to = moment(&due.date, due.time().filter(|_| due.by_clock()));
                found.push((Kind::TaskRepeated, format!("{} → {to}", n.item(t)), with(n.task(t), "due", json!(to))));
            }
            if before.folder_id != t.folder_id {
                let to = n.path(t.folder_id);
                let mut v = with(n.task(before), "to", json!(to));
                let mut text = format!("{} → {to}", n.item(before));
                // Someone else's now, or no longer: by another number from here on.
                if n.label(t) != n.label(before) {
                    v["number"] = t.number.into();
                    text = tr!("{{v1}}（{{v2}}）", v1 = text, v2 = n.label(t));
                }
                found.push((Kind::TaskMoved, text, v));
            }
            let fields = edited(before, t);
            if !fields.is_empty() {
                found.push((Kind::TaskEdited, of_fields(n.item(t), &edited_names(e, n)), with(n.task(t), "fields", json!(fields))));
            }
            found
        }
        Effect::Task(Change::Deleted(t)) => vec![(Kind::TaskDeleted, n.item(t), n.task(t))],
        Effect::Dependency(link @ (Link::Added(d) | Link::Removed(d))) => {
            let kind = if matches!(link, Link::Added(_)) { Kind::DepAdded } else { Kind::DepRemoved };
            let text = format!("{} → {}", n.number(d.before), n.number(d.after));
            let number = |id| n.tasks.get(&id).map(|(number, _)| *number);
            let mut v = json!({ "before": number(d.before), "after": number(d.after) });
            if let Some((_, Some(owner))) = n.tasks.get(&d.before) {
                v["owner"] = owner.as_str().into();
            }
            vec![(kind, text, v)]
        }
        Effect::Attachment(Change::Created(a) | Change::Deleted(a)) => {
            let kind = if matches!(e, Effect::Attachment(Change::Created(_))) { Kind::AttachmentAdded } else { Kind::AttachmentDeleted };
            let (of, task) = n.holder(a.holder);
            vec![(
                kind,
                tr!("{{v1}}（{{v2}}）", v1 = a.name.as_str(), v2 = of),
                json!({ "attachment": a.id, "name": a.name, "task": task }),
            )]
        }
        Effect::Attachment(Change::Updated { before, after }) => {
            let mut found = Vec::new();
            if before.name != after.name {
                let text = format!("{} → {}", before.name.as_str(), after.name.as_str());
                found.push((Kind::AttachmentRenamed, text, json!({ "attachment": after.id, "name": after.name })));
            }
            if before.file != after.file {
                let (of, task) = n.holder(after.holder);
                let text = tr!("{{v1}}（{{v2}}）", v1 = after.name.as_str(), v2 = of);
                found.push((Kind::AttachmentSaved, text, json!({ "attachment": after.id, "task": task })));
            }
            if before.holder != after.holder {
                let (to, task) = n.holder(after.holder);
                found.push((
                    Kind::AttachmentMoved,
                    format!("{} → {to}", after.name.as_str()),
                    json!({ "attachment": after.id, "task": task }),
                ));
            }
            found
        }
        Effect::Share(change) => {
            let none = (&[][..], &[][..]);
            let (folder, (before, viewed), (after, viewing)) = match change {
                Change::Created(a) => (a.folder_id, none, (&a.members[..], &a.viewers[..])),
                Change::Updated { before: b, after: a } => {
                    (b.folder_id, (&b.members[..], &b.viewers[..]), (&a.members[..], &a.viewers[..]))
                }
                Change::Deleted(b) => (b.folder_id, (&b.members[..], &b.viewers[..]), none),
            };
            let path = n.path(Some(folder));
            let mut found = Vec::new();
            for (kind, people, other) in [(Kind::MemberAdded, after, before), (Kind::MemberRemoved, before, after)] {
                for u in people.iter().filter(|u| !other.contains(u)) {
                    let text = tr!("{{v1}}（{{v2}}）", v1 = n.person(u), v2 = path);
                    found.push((kind, text, json!({ "folder": path, "user": n.username(u) })));
                }
            }
            for u in after.iter().filter(|u| before.contains(u) && viewed.contains(u) != viewing.contains(u)) {
                let (role, words) = if viewing.contains(u) { ("view", tr!("只读")) } else { ("edit", tr!("可编辑")) };
                found.push((
                    Kind::MemberRole,
                    tr!("{{person}} 改为{{role}}（{{path}}）", person = n.person(u), role = words, path = path),
                    json!({ "folder": path, "user": n.username(u), "role": role }),
                ));
            }
            found
        }
        Effect::Person(Change::Updated { before, after }) => {
            let mut said = Vec::new();
            if before.display_name != after.display_name {
                said.push(format!("{} → {}", before.display_name, after.display_name));
            }
            if before.username != after.username {
                said.push(tr!("用户名 {{from}} → {{to}}", from = before.username, to = after.username));
            }
            vec![(Kind::PersonRenamed, said.join(&tr!("，")), json!({ "user": after.username, "name": after.display_name }))]
        }
        Effect::Prefs(Updated { before, after }) => tags_turned(before, after, n),
        // Someone met in a folder shared since: what is new is the sharing.
        // The task's change says it was done.
        Effect::Person(_)
        | Effect::Completion(_)
        | Effect::Device(_)
        | Effect::Plugin(_)
        | Effect::PluginData(_)
        | Effect::PluginBadge(_)
        | Effect::PluginMark(_)
        | Effect::PluginCard(_)
        | Effect::ReminderHandle(_)
        | Effect::NextOrder(_) => Vec::new(),
        Effect::AiJob(Change::Created(j)) => vec![(Kind::JobCreated, job_item(j), json!({ "job": j.id }))],
        Effect::AiJob(Change::Updated { before, after }) if before.plugins.is_some() && after.plugins.is_some() => {
            calls_turned(before, after)
        }
        Effect::AiJob(Change::Updated { after: j, .. }) => vec![match j.state {
            JobState::Running => (Kind::JobStarted, job_item(j), json!({ "job": j.id })),
            JobState::Failed => {
                let error = j.error.as_deref().unwrap_or_default();
                (Kind::JobFailed, tr!("{{v1}}（{{v2}}）", v1 = job_item(j), v2 = error), json!({ "job": j.id, "error": error }))
            }
            JobState::Waiting => (Kind::JobRetried, job_item(j), json!({ "job": j.id })),
            JobState::Ready => (Kind::JobReady, job_item(j), json!({ "job": j.id })),
        }],
        // Over with its last call done, which says so.
        Effect::AiJob(Change::Deleted(j)) if j.plugins.as_ref().is_some_and(|p| !p.calls.is_empty() && p.left().next().is_none()) => {
            Vec::new()
        }
        Effect::AiJob(Change::Deleted(j)) => vec![(Kind::JobDeleted, job_item(j), json!({ "job": j.id }))],
    }
}

/// What became of a job's calls: those the user confirmed, and as they ended those done and the one that wasn't.
fn calls_turned(before: &AiJob, after: &AiJob) -> Vec<(Kind, String, Value)> {
    let was = |id| before.plugins.iter().flat_map(|p| &p.calls).find(|c| c.id == id).map(|c| &c.state);
    after
        .plugins
        .iter()
        .flat_map(|p| &p.calls)
        .filter(|c| was(c.id).is_some_and(|was| *was != c.state))
        .filter_map(|c| {
            let mut data = json!({ "job": after.id, "plugin": c.plugin, "action": c.action, "args": c.args });
            let kind = match &c.state {
                CallState::Waiting => return None,
                CallState::Running => Kind::CallConfirmed,
                CallState::Done { .. } => Kind::CallDone,
                CallState::Failed { why, .. } => {
                    data["error"] = why.as_str().into();
                    return Some((Kind::CallFailed, tr!("{{v1}}（{{v2}}）", v1 = c.summary, v2 = why), data));
                }
            };
            Some((kind, c.summary.clone(), data))
        })
        .collect()
}

/// The tags there are no more of those the user set up, and those there are now, one in another's place being renamed; and the
/// filters that go by them. Of how tags look, and the other settings, nothing is told.
fn tags_turned(before: &Prefs, after: &Prefs, n: &Names) -> Vec<(Kind, String, Value)> {
    let filters = |p: &Prefs| p.filters.as_ref().map_or(&[][..], |f| f.get()).to_vec();
    let was_by = filters(before);
    let filtered = filters(after).into_iter().filter(|f| was_by.iter().any(|b| b.name == f.name && b != f)).map(|f| {
        let name = f.name.as_str().to_owned();
        (Kind::FilterEdited, name.clone(), json!({ "filter": name }))
    });
    let names = |p: &Prefs| -> Vec<Tag> { p.tag_styles.as_ref().map_or(&[][..], |s| s.get()).iter().map(|s| s.name.clone()).collect() };
    let (was, is) = (names(before), names(after));
    let but = |list: &[Tag], others: &[Tag]| -> Vec<Tag> { list.iter().filter(|t| !others.contains(t)).cloned().collect() };
    let (gone, new) = (but(&was, &is), but(&is, &was));
    let turned =
        |kind: Kind, from: &Tag, to: &Tag| (kind, format!("#{} → #{}", from.as_str(), to.as_str()), json!({ "tag": to, "was": from }));
    if let ([from], [to]) = (gone.as_slice(), new.as_slice()) {
        return std::iter::once(turned(Kind::TagRenamed, from, to)).chain(filtered).collect();
    }
    let alone = |kind: Kind, t: &Tag| (kind, format!("#{}", t.as_str()), json!({ "tag": t }));
    let into = |t: &Tag| n.renaming.iter().find(|(from, to)| from == t && is.contains(to)).map(|(_, to)| to);
    let gone = gone.iter().map(|t| into(t).map_or_else(|| alone(Kind::TagDeleted, t), |to| turned(Kind::TagMerged, t, to)));
    gone.chain(new.iter().map(|t| alone(Kind::TagCreated, t))).chain(filtered).collect()
}

/// The task to list a change by.
fn number(e: &Effect, n: &Names) -> Option<i64> {
    match e {
        Effect::Folder(_)
        | Effect::AiJob(_)
        | Effect::Share(_)
        | Effect::Person(_)
        | Effect::Prefs(_)
        | Effect::Device(_)
        | Effect::Plugin(_)
        | Effect::PluginData(_)
        | Effect::PluginBadge(_)
        | Effect::PluginMark(_)
        | Effect::PluginCard(_)
        | Effect::ReminderHandle(_)
        | Effect::NextOrder(_) => None,
        Effect::Completion(Link::Added(r) | Link::Removed(r)) => n.tasks.get(&r.task_id).map(|(number, _)| *number),
        Effect::Task(Change::Created(t) | Change::Updated { after: t, .. } | Change::Deleted(t)) => Some(t.number),
        Effect::Dependency(Link::Added(d) | Link::Removed(d)) => n.tasks.get(&d.before).map(|(number, _)| *number),
        Effect::Attachment(Change::Created(a) | Change::Updated { after: a, .. } | Change::Deleted(a)) => match a.holder {
            Holder::Task(t) => n.tasks.get(&t).map(|(number, _)| *number),
            Holder::Job(_) => None,
        },
    }
}

/// What `look` makes of each change of a batch, in order. `names` are those from after the batch; this
/// steps them back over it, one change at a time, so that every change reads with the folders as they
/// were right after it, also in the middle of a batch and going through the log newest first.
fn step<T>(
    effects: &[Effect],
    names: &mut Names,
    mut look: impl FnMut(&Effect, &Names, Option<(&Completion, &Completion)>) -> T,
) -> Vec<T> {
    // Sharing changes nothing of whose what is: what a change that stops sharing a folder did in it
    // is its owner's, as before it.
    for e in effects {
        if let Effect::Share(Change::Created(sh) | Change::Deleted(sh) | Change::Updated { before: sh, .. }) = e {
            names.shares.insert(sh.folder_id, sh.owner.clone());
        }
    }
    let mut seen = Vec::with_capacity(effects.len());
    let mut rest = effects;
    while let Some((e, before)) = rest.split_last() {
        seen.push(look(e, names, before.last().and_then(|previous| Effect::completion_edit(previous, e))));
        names.undo(e);
        rest = before;
    }
    for e in effects {
        if let Effect::Share(Change::Created(sh)) = e {
            names.shares.remove(&sh.folder_id);
        }
    }
    seen.reverse();
    seen
}

/// What a batch changed: one line per kind of change, listing at most `limit` items per line, and
/// each change as data, in order, with the names as `step` has them.
pub fn changes(effects: &[Effect], names: &mut Names, limit: usize) -> (Vec<String>, Vec<Value>) {
    let mut seen = 0;
    let described = step(effects, names, |e, n, edit| {
        seen += 1;
        let found = match edit {
            Some((b, a)) if b.deleted != a.deleted => vec![(
                Kind::TaskEdited,
                tr!("{{task}} 的完成记录", task = n.mention(a.task_id)),
                json!({ "number": number(e, n), "fields": ["completion"], "due": a.due, "again": a.again, "done": a.done, "deleted": a.deleted }),
            )],
            Some((b, a)) => vec![(
                Kind::TaskEdited,
                tr!("{{task}} 的完成日期", task = n.mention(a.task_id)),
                json!({
                    "number": number(e, n), "fields": ["completion"], "due": a.due, "again": a.again, "before": b.done, "done": a.done
                }),
            )],
            None => describe(e, n),
        };
        let found = found.into_iter().enumerate();
        (number(e, n), found.map(|(i, (kind, item, d))| (subject(e, edit, &d, (seen, i)), kind, item, d)).collect::<Vec<_>>())
    });
    // Each thing once in a line, however often it changed: a completion record and the task it is of, too.
    let mut groups: BTreeMap<Kind, Vec<(Subject, Option<i64>, String)>> = BTreeMap::new();
    let mut data = Vec::with_capacity(described.len());
    for (number, found) in described {
        for (subject, kind, item, mut d) in found {
            let group = groups.entry(kind).or_default();
            if !group.iter().any(|(s, ..)| *s == subject) {
                group.push((subject, number, item));
            }
            d["kind"] = kind.code().into();
            data.push(d);
        }
    }
    let lines = groups
        .into_iter()
        .map(|(kind, mut items)| {
            items.sort_by_key(|(_, number, _)| *number);
            let items: Vec<String> = items.into_iter().map(|(.., item)| item).collect();
            match items.as_slice() {
                [only] => upper_first(&format!("{} {only}", kind.one())),
                _ => tr!("{{what}}：{{items}}", what = kind.many(items.len()), items = listed(&items, limit)),
            }
        })
        .collect();
    (lines, data)
}

/// `items` in a line, at most `limit` of them.
pub(super) fn listed(items: &[String], limit: usize) -> String {
    let listed = items[..items.len().min(limit)].join(&tr!("、"));
    if items.len() > limit { tr!("{{items}} 等", items = listed) } else { listed }
}

/// What undoing a batch that changed `effects` left alone, changed again since, as it is in `snap` (docs/design/history.md):
/// each folder, task and attachment with the fields the batch changed that are not back as they were, one line each and as
/// data; a folder it made that holds something put in since, with none.
pub fn kept(effects: &[Effect], snap: &Snapshot, n: &Names) -> (Vec<String>, Vec<Value>) {
    let (mut folders, mut tasks, mut attachments) = (HashMap::new(), HashMap::new(), HashMap::new());
    for e in effects {
        match e {
            Effect::Folder(c) => add_up(&mut folders, c, |f| f.id),
            Effect::Task(c) => add_up(&mut tasks, c, |t| t.id),
            Effect::Attachment(c) => add_up(&mut attachments, c, |a| a.id),
            _ => {}
        }
    }
    let mut found = Vec::new();
    let mut add = |item: String, mut data: Value, fields: Vec<ChangedField>| {
        let text = of_fields(item, &fields.iter().map(|f| f.name()).collect::<Vec<_>>());
        data["fields"] = json!(fields);
        data["text"] = text.clone().into();
        found.push((text, data));
    };
    for f in &snap.folders {
        if let Some(fields) = folders.get(&f.id).and_then(|&batch| still(batch, f, folder_parts)) {
            let path = n.path(Some(f.id));
            add(path.clone(), json!({ "folder": path }), fields);
        }
    }
    let mut changed: Vec<_> = snap.tasks.iter().filter_map(|t| Some((t, tasks.get(&t.id)?))).collect();
    changed.sort_by_key(|(t, _)| t.number);
    for (t, (was, left)) in changed {
        if let Some(fields) = still((was.map(Box::as_ref), left.map(Box::as_ref)), t, task_parts) {
            add(n.item(t), n.task(t), fields);
        }
    }
    for a in &snap.attachments {
        if let Some(fields) = attachments.get(&a.id).and_then(|&batch| still(batch, a, attachment_parts)) {
            add(a.name.as_str().to_owned(), json!({ "attachment": a.id, "task": n.holder(a.holder).1 }), fields);
        }
    }
    found.into_iter().unzip()
}

/// Things of a kind by their IDs, each as it was before a batch and as the batch left it, `None` where it wasn't there.
type Batch<'a, K, T> = HashMap<K, (Option<&'a T>, Option<&'a T>)>;

/// Adds the batch's next change of one of them.
fn add_up<'a, K: Eq + Hash, T: Clone>(all: &mut Batch<'a, K, T>, change: &'a Change<T>, id: impl Fn(&T) -> K) {
    let (it, before, after) = match change {
        Change::Created(t) => (t, None, Some(t)),
        Change::Updated { before, after } => (after, Some(before), Some(after)),
        Change::Deleted(t) => (t, Some(t), None),
    };
    all.entry(id(it)).or_insert((before, after)).1 = after;
}

/// The fields a batch changed in a thing, as it was before it and as it left it, that are not back as they were `now`; none
/// of one it made. `None`, there is nothing to say of it.
fn still<T>((was, left): (Option<&T>, Option<&T>), now: &T, parts: fn(&T) -> Vec<(ChangedField, Value)>) -> Option<Vec<ChangedField>> {
    let left = left?;
    let Some(was) = was else { return Some(Vec::new()) };
    let differing = parts(was).into_iter().zip(parts(left)).zip(parts(now)).filter(|((was, left), now)| was != left && was != now);
    let mut fields: Vec<ChangedField> = differing.map(|(((field, _), _), _)| field).collect();
    // Its place goes with the folder it is in.
    if fields.iter().any(|f| matches!(f, ChangedField::Folder | ChangedField::Parent)) {
        fields.retain(|f| *f != ChangedField::Order);
    }
    (!fields.is_empty()).then_some(fields)
}

/// What a task has in each field, to tell whether it is as it was; not a number, which goes with where the task is, nor
/// what can only be one way or the other and so never stays changed, as a star.
fn task_parts(t: &Task) -> Vec<(ChangedField, Value)> {
    // Counted from its prerequisites, the date goes by them.
    let due = t.due.as_ref().filter(|_| t.due_after.is_none());
    vec![
        (ChangedField::Title, json!(t.title)),
        (ChangedField::Description, json!(t.description)),
        (ChangedField::Folder, json!(t.folder_id)),
        (ChangedField::Order, json!(t.sort_key)),
        (ChangedField::Start, json!([t.start, t.start_time])),
        (ChangedField::Due, json!([due.map(span), t.due_after])),
        (ChangedField::Reminders, json!(reminders(t))),
        (ChangedField::Repeat, json!(t.due.as_ref().and_then(|d| d.repeat.as_ref()))),
        (ChangedField::Assignees, json!(t.assignees)),
        (ChangedField::Tags, json!(t.tags)),
        (ChangedField::PauseNote, json!(t.pause_note)),
        (ChangedField::Status, json!([t.done_at, t.dropped])),
    ]
}

/// As `task_parts`, of a folder.
fn folder_parts(f: &Folder) -> Vec<(ChangedField, Value)> {
    vec![
        (ChangedField::Name, json!(f.name)),
        (ChangedField::Parent, json!(f.parent_id)),
        (ChangedField::Order, json!(f.sort_key)),
        (ChangedField::Color, json!(f.color)),
        (ChangedField::Icon, json!(f.icon)),
        (ChangedField::SortBy, json!(f.sort_by)),
        (ChangedField::Description, json!(f.description)),
        (ChangedField::Show, json!(f.plugin.as_ref().map(|p| &p.show))),
        (ChangedField::Access, json!(f.plugin.as_ref().map(|p| p.access))),
    ]
}

/// As `task_parts`, of an attachment.
fn attachment_parts(a: &Attachment) -> Vec<(ChangedField, Value)> {
    let holder = match a.holder {
        Holder::Task(t) => json!(t),
        Holder::Job(j) => json!(j),
    };
    vec![(ChangedField::Name, json!(a.name)), (ChangedField::Holder, holder), (ChangedField::Content, json!(a.file))]
}

/// How the change log's list heads a batch (docs/ui/history.md): its main change, the kind of change
/// first in the order of `Kind`; what that was done to, by name, or how many; and what was done.
#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct LogHead {
    /// The main change's kind, as `changes` names it in data (`task_done`); `undo` for undoing a batch.
    pub kind: String,
    /// What it does (`完成`), to say of several such batches together.
    pub verb: String,
    /// The thing's name, or how many: `交季度报告`, `添加 12 项`.
    pub title: String,
    /// What was done to it, or which they are, and what else: `修改截止、提醒`, `每日清点、每日记录、周报 等`.
    pub detail: String,
    /// The task it changed, when it changed that alone.
    pub task: Option<TaskId>,
}

/// What a change was to, telling the same thing changed twice from two alike: a member by the folder and
/// the user, a kept filter by its name; what no change elsewhere is to, by where it was said.
#[derive(PartialEq)]
enum Subject {
    Task(TaskId),
    Folder(FolderId),
    Attachment(AttachmentId),
    Member(FolderId, Value),
    Filter(Value),
    Said(usize, usize),
}

/// The task a change is to, a change to one of its completion records included.
fn task_of(e: &Effect, edit: Option<(&Completion, &Completion)>) -> Option<TaskId> {
    match (e, edit) {
        (_, Some((_, a))) => Some(a.task_id),
        (Effect::Task(Change::Created(t) | Change::Updated { after: t, .. } | Change::Deleted(t)), None) => Some(t.id),
        _ => None,
    }
}

/// What the `said`th thing said of change `e`, its data `data`, is about.
fn subject(e: &Effect, edit: Option<(&Completion, &Completion)>, data: &Value, said: (usize, usize)) -> Subject {
    match (e, task_of(e, edit)) {
        (_, Some(id)) => Subject::Task(id),
        (Effect::Folder(Change::Created(f) | Change::Updated { after: f, .. } | Change::Deleted(f)), _) => Subject::Folder(f.id),
        (Effect::Attachment(Change::Created(a) | Change::Updated { after: a, .. } | Change::Deleted(a)), _) => Subject::Attachment(a.id),
        // By the folder itself: two left at once may read as one deleted folder.
        (Effect::Share(Change::Created(sh) | Change::Updated { after: sh, .. } | Change::Deleted(sh)), _) => {
            Subject::Member(sh.folder_id, data["user"].clone())
        }
        (Effect::Prefs(_), _) if !data["filter"].is_null() => Subject::Filter(data["filter"].clone()),
        _ => Subject::Said(said.0, said.1),
    }
}

/// A thing a batch changed, once however often: what it is, its name, and each kind of change to it with
/// what to say of it.
struct Thing {
    subject: Subject,
    name: String,
    said: Vec<(Kind, String)>,
}

/// The head of a batch that changed `effects`, with the names as `step` has them.
pub fn head(effects: &[Effect], names: &mut Names) -> LogHead {
    // Each change to each thing: what it is, its name, and what to say of the change.
    let mut seen = 0;
    let found = step(effects, names, |e, n, edit| {
        seen += 1;
        let task = task_of(e, edit);
        let found = match edit {
            Some((_, a)) => vec![(Kind::TaskEdited, n.mention(a.task_id), Value::Null)],
            None => describe(e, n),
        };
        let name = |item: String| match e {
            Effect::Folder(Change::Created(f) | Change::Updated { after: f, .. } | Change::Deleted(f)) => {
                n.path_of(f.id, f.parent_id, f.name.as_str())
            }
            Effect::Task(Change::Created(t) | Change::Updated { after: t, .. } | Change::Deleted(t)) => excerpt(t.title.as_str(), SHORT),
            _ => task.and_then(|id| n.titles.get(&id)).map_or(item, |title| excerpt(title, SHORT)),
        };
        let said = |kind: Kind, data: &Value| match kind {
            Kind::TaskEdited => {
                let names = match edit {
                    Some((b, a)) if b.deleted != a.deleted => vec![ChangedField::Completions.name()],
                    Some(_) => vec![ChangedField::CompletionDate.name()],
                    None => edited_names(e, n),
                };
                tr!("修改{{fields}}", fields = names.join(&tr!("、")))
            }
            Kind::TaskMoved | Kind::FolderMoved => tr!("移到“{{to}}”", to = data["to"].as_str().expect("a move says where to")),
            _ => kind.one(),
        };
        let found = found.into_iter().enumerate();
        found.map(|(i, (kind, item, data))| (subject(e, edit, &data, (seen, i)), name(item), kind, said(kind, &data))).collect::<Vec<_>>()
    });
    // Each thing once, however often it changed.
    let mut things: Vec<Thing> = Vec::new();
    for (subject, name, kind, said) in found.into_iter().flatten() {
        match things.iter_mut().find(|t| t.subject == subject) {
            Some(t) if t.said.iter().any(|(_, s)| *s == said) => {}
            Some(t) => t.said.push((kind, said)),
            None => things.push(Thing { subject, name, said: vec![(kind, said)] }),
        }
    }
    let Some(main) = things.iter().flat_map(|t| t.said.iter().map(|(kind, _)| *kind)).min() else {
        return LogHead { kind: String::new(), verb: String::new(), title: tr!("无变化"), detail: String::new(), task: None };
    };
    let of_main: Vec<&Thing> = things.iter().filter(|t| t.said.iter().any(|(kind, _)| *kind == main)).collect();
    let (title, detail) = match of_main.as_slice() {
        [t] => (t.name.clone(), upper_first(&t.said.iter().map(|(_, said)| said.as_str()).collect::<Vec<_>>().join(&tr!("、")))),
        many => {
            let names: Vec<String> = many.iter().map(|t| t.name.clone()).collect();
            (upper_first(&main.many(many.len())), listed(&names, 3))
        }
    };
    let others = things.len() - of_main.len();
    let detail = if others > 0 { tr!("{{detail}}，连同其他 {{count}} 处改动", count = others, detail = detail) } else { detail };
    let task = match things.as_slice() {
        [Thing { subject: Subject::Task(id), .. }] => Some(*id),
        _ => None,
    };
    LogHead { kind: main.code().into(), verb: main.one(), title, detail, task }
}

/// One thing a batch changed, in full (docs/agent.md#输出): what was done to it, and each field it
/// changed; of one added or deleted, each it had.
#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct LogItem {
    pub text: String,
    pub change: LogChange,
    pub fields: Vec<LogField>,
}

/// Whether a thing was added, changed or deleted: of the first and last, a field has only the value
/// it was added with or deleted with.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum LogChange {
    Created,
    Updated,
    Deleted,
}

impl LogItem {
    /// Its line, then a line for each field, indented under it.
    pub fn lines(&self) -> impl Iterator<Item = String> + '_ {
        std::iter::once(self.text.clone()).chain(self.fields.iter().map(|f| format!("  {}", f.line(self.change))))
    }
}

/// A field as it was and as it became, written as the text has it, colours and icons by their code;
/// `None` for no value, and for the other side of one added or deleted.
#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct LogField {
    pub field: ChangedField,
    pub name: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

impl LogField {
    /// `截止：2026-11-20 18:00 → 2026-11-22`, or of one added or deleted `截止：2026-11-20`, or `调整了顺序`;
    /// a description by its start.
    fn line(&self, change: LogChange) -> String {
        let value = |v: &Option<String>| match (v, self.field) {
            (None, _) => tr!("无"),
            (Some(v), ChangedField::Description) => excerpt(&v.split_whitespace().collect::<Vec<_>>().join(" "), SHORT),
            (Some(v), ChangedField::DoneAt) => {
                let at: i64 = v.parse().expect("a timestamp");
                if (-62_167_219_200_000..253_402_300_800_000).contains(&at) {
                    let utc = Now::utc(at);
                    format!("{} UTC", moment(&utc.today, utc.time.as_ref()))
                } else {
                    v.clone()
                }
            }
            (Some(v), _) => v.clone(),
        };
        match change {
            _ if self.field == ChangedField::Order => tr!("调整了顺序"),
            LogChange::Created => tr!("{{field}}：{{value}}", field = self.name, value = value(&self.after)),
            LogChange::Deleted => tr!("{{field}}：{{value}}", field = self.name, value = value(&self.before)),
            LogChange::Updated => {
                tr!("{{field}}：{{before}} → {{after}}", field = self.name, before = value(&self.before), after = value(&self.after))
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ChangedField {
    Title,
    Description,
    Folder,
    Number,
    Start,
    Due,
    Reminders,
    Repeat,
    Assignees,
    Tags,
    Completions,
    DoneAt,
    CompletionDate,
    PauseNote,
    Status,
    Order,
    Name,
    Parent,
    Color,
    Icon,
    SortBy,
    Show,
    Access,
    Holder,
    Content,
}

impl ChangedField {
    fn name(self) -> String {
        match self {
            ChangedField::Title => tr!("标题", context = "log"),
            ChangedField::Description => tr!("描述", context = "log"),
            ChangedField::Folder => tr!("所在文件夹", context = "log"),
            ChangedField::Number => tr!("编号", context = "log"),
            ChangedField::Start => tr!("可做时间", context = "log"),
            ChangedField::Due => tr!("截止", context = "log"),
            ChangedField::Reminders => tr!("提醒", context = "log"),
            ChangedField::Repeat => tr!("重复", context = "log"),
            ChangedField::Assignees => tr!("负责人", context = "log"),
            ChangedField::Tags => tr!("标签", context = "log"),
            ChangedField::Completions => tr!("完成次数", context = "log"),
            ChangedField::DoneAt => tr!("完成时间", context = "log"),
            ChangedField::CompletionDate => tr!("完成日期", context = "log"),
            ChangedField::PauseNote => tr!("在等什么"),
            ChangedField::Status => tr!("状态", context = "log"),
            ChangedField::Order => tr!("顺序", context = "log"),
            ChangedField::Name => tr!("名称", context = "log"),
            ChangedField::Parent => tr!("位置", context = "log"),
            ChangedField::Color => tr!("颜色", context = "log"),
            ChangedField::Icon => tr!("图标", context = "log"),
            ChangedField::SortBy => tr!("排序方式", context = "log"),
            ChangedField::Show => tr!("出现在", context = "log"),
            ChangedField::Access => tr!("权限", context = "log"),
            ChangedField::Holder => tr!("所属", context = "log"),
            ChangedField::Content => tr!("内容", context = "log"),
        }
    }
}

/// Each thing a batch changed, in order, with the names as `step` has them.
pub fn items(effects: &[Effect], names: &mut Names) -> Vec<LogItem> {
    step(effects, names, |e, n, edit| match edit {
        Some((b, a)) if b.deleted != a.deleted => vec![LogItem {
            text: if a.deleted {
                tr!(
                    "删除 {{task}} 的完成记录（截止 {{due}}，{{done}} 完成）",
                    task = n.mention(a.task_id),
                    due = a.due.as_str(),
                    done = a.done.as_str()
                )
            } else {
                tr!(
                    "恢复 {{task}} 的完成记录（截止 {{due}}，{{done}} 完成）",
                    task = n.mention(a.task_id),
                    due = a.due.as_str(),
                    done = a.done.as_str()
                )
            },
            change: if a.deleted { LogChange::Deleted } else { LogChange::Created },
            fields: Vec::new(),
        }],
        Some((b, a)) => vec![LogItem {
            text: tr!("修改 {{task}} 的完成记录（截止 {{due}}）", task = n.mention(a.task_id), due = a.due.as_str()),
            change: LogChange::Updated,
            fields: vec![LogField {
                field: ChangedField::CompletionDate,
                name: ChangedField::CompletionDate.name(),
                before: Some(b.done.as_str().into()),
                after: Some(a.done.as_str().into()),
            }],
        }],
        None => detail(e, n),
    })
    .into_iter()
    .flatten()
    .collect()
}

fn detail(e: &Effect, n: &Names) -> Vec<LogItem> {
    let found = describe(e, n);
    let subject = match e {
        Effect::Folder(Change::Created(f) | Change::Updated { after: f, .. } | Change::Deleted(f)) => {
            n.path_of(f.id, f.parent_id, f.name.as_str())
        }
        // Its whole title: the fields of one added or deleted leave it out.
        Effect::Task(Change::Created(t) | Change::Updated { after: t, .. } | Change::Deleted(t)) => {
            format!("{} {}", n.label(t), t.title.as_str())
        }
        Effect::Attachment(Change::Created(a) | Change::Updated { after: a, .. } | Change::Deleted(a)) => {
            tr!("{{v1}}（{{v2}}）", v1 = a.name.as_str(), v2 = n.holder(a.holder).0)
        }
        Effect::Dependency(Link::Added(d) | Link::Removed(d)) => format!("{} → {}", n.mention(d.before), n.mention(d.after)),
        // What their lines say is all there is to them.
        Effect::AiJob(_)
        | Effect::Share(_)
        | Effect::Person(_)
        | Effect::Completion(_)
        | Effect::Prefs(_)
        | Effect::Device(_)
        | Effect::Plugin(_)
        | Effect::PluginData(_)
        | Effect::PluginBadge(_)
        | Effect::PluginMark(_)
        | Effect::PluginCard(_)
        | Effect::ReminderHandle(_)
        | Effect::NextOrder(_) => {
            return found
                .into_iter()
                .map(|(kind, text, _)| LogItem {
                    text: upper_first(&format!("{} {text}", kind.one())),
                    change: kind.change(),
                    fields: Vec::new(),
                })
                .collect();
        }
    };
    // What one change does to one thing is all of a kind: adding it, deleting it, or changing it.
    let Some(&(kind, ..)) = found.first() else { return Vec::new() };
    let verbs: Vec<String> = found.iter().map(|(kind, ..)| kind.one()).collect();
    vec![LogItem { text: upper_first(&format!("{} {subject}", verbs.join(&tr!("、")))), change: kind.change(), fields: fields(e, n) }]
}

/// The fields a change changed; of what it added or deleted, those it had, its name aside, which the
/// line has.
fn fields(e: &Effect, n: &Names) -> Vec<LogField> {
    let field = |field: ChangedField, before: Option<String>, after: Option<String>| LogField { field, name: field.name(), before, after };
    let had = |values: Vec<(ChangedField, Option<String>)>, added: bool| {
        values
            .into_iter()
            .filter(|(f, _)| !matches!(f, ChangedField::Title | ChangedField::Number | ChangedField::Name | ChangedField::Parent))
            .filter_map(|(f, v)| v.map(|v| if added { field(f, None, Some(v)) } else { field(f, Some(v), None) }))
            .collect()
    };
    let changed = |before: Vec<(ChangedField, Option<String>)>, after: Vec<(ChangedField, Option<String>)>| {
        before.into_iter().zip(after).filter(|((_, b), (_, a))| b != a).map(|((f, b), (_, a))| field(f, b, a)).collect::<Vec<_>>()
    };
    match e {
        Effect::Task(Change::Created(t)) => had(task_values(t, n), true),
        Effect::Task(Change::Deleted(t)) => had(task_values(t, n), false),
        Effect::Task(Change::Updated { before, after }) => {
            let mut found = changed(task_values(before, n), task_values(after, n));
            if let Some((b, a)) = before.done_at.zip(after.done_at).filter(|(b, a)| b != a) {
                found.push(field(ChangedField::DoneAt, Some(b.to_string()), Some(a.to_string())));
            }
            // Its place among the same tasks; a move puts it somewhere in the new folder anyway.
            if before.folder_id == after.folder_id && before.sort_key != after.sort_key {
                found.push(field(ChangedField::Order, None, None));
            }
            found
        }
        Effect::Folder(Change::Created(f)) => had(folder_values(f, n), true),
        Effect::Folder(Change::Deleted(f)) => had(folder_values(f, n), false),
        Effect::Folder(Change::Updated { before, after }) => {
            let mut found = changed(folder_values(before, n), folder_values(after, n));
            if before.parent_id == after.parent_id && before.sort_key != after.sort_key {
                found.push(field(ChangedField::Order, None, None));
            }
            found
        }
        Effect::Attachment(Change::Updated { before, after }) => {
            let holder = |h: Holder| match h {
                Holder::Task(t) => n.mention(t),
                Holder::Job(_) => n.holder(h).0,
            };
            changed(
                vec![(ChangedField::Name, Some(before.name.as_str().to_owned())), (ChangedField::Holder, Some(holder(before.holder)))],
                vec![(ChangedField::Name, Some(after.name.as_str().to_owned())), (ChangedField::Holder, Some(holder(after.holder)))],
            )
        }
        _ => Vec::new(),
    }
}

/// A task's fields as a change shows them, in order.
fn task_values(t: &Task, n: &Names) -> Vec<(ChangedField, Option<String>)> {
    let due = t.due.as_ref();
    let reminders = reminders(t);
    let people: Vec<String> = t.assignees.iter().map(|u| n.person(u)).collect();
    vec![
        (ChangedField::Title, Some(t.title.as_str().to_owned())),
        (ChangedField::Description, (!t.description.as_str().is_empty()).then(|| t.description.as_str().to_owned())),
        (ChangedField::Folder, Some(n.path(t.folder_id))),
        (ChangedField::Number, Some(n.label(t))),
        (ChangedField::Start, start(t)),
        (
            ChangedField::Due,
            match (due.map(span), &t.due_after) {
                (Some(m), Some(a)) => Some(tr!("{{v1}}（{{v2}}）", v1 = m, v2 = due_after(a))),
                (m, a) => m.or_else(|| a.as_ref().map(due_after)),
            },
        ),
        (ChangedField::Reminders, (!reminders.is_empty()).then(|| reminders.join(&tr!("、")))),
        (ChangedField::Repeat, due.and_then(|d| d.repeat.as_ref().map(|r| repeat(r, d.usual())))),
        (ChangedField::Assignees, (!people.is_empty()).then(|| people.join(&tr!("、")))),
        (ChangedField::Tags, (!t.tags.is_empty()).then(|| super::text::tag_names(&t.tags))),
        (ChangedField::Completions, t.completions.as_ref().map(|c| tr!("{{count}} 次", count = c.count.get()))),
        (ChangedField::PauseNote, t.pause_note.as_ref().map(|n| n.as_str().to_owned())),
    ]
}

/// A folder's fields as a change shows them, in order.
fn folder_values(f: &Folder, n: &Names) -> Vec<(ChangedField, Option<String>)> {
    vec![
        (ChangedField::Name, Some(f.name.as_str().to_owned())),
        (ChangedField::Parent, Some(n.path(f.parent_id))),
        (ChangedField::Color, f.color.map(String::from)),
        (ChangedField::Icon, f.icon.map(|i| i.as_str().to_owned())),
        (ChangedField::SortBy, f.sort_by.map(|by| sort_by(Some(by)))),
        (ChangedField::Description, (!f.description.as_str().is_empty()).then(|| f.description.as_str().to_owned())),
        (ChangedField::Show, f.plugin.as_ref().map(|p| places(p.show.as_ref()))),
        (ChangedField::Access, f.plugin.as_ref().and_then(|p| access(p.access))),
    ]
}

/// What the user may do in a plugin's folder; none of a hidden one, which they don't see (docs/design/plugins/folders.md).
fn access(access: Access) -> Option<String> {
    match access {
        Access::Edit => Some(tr!("可编辑")),
        Access::View => Some(tr!("只读")),
        Access::Hidden => None,
    }
}

/// Where what is in a plugin's folder shows, as its `show` has it (docs/design/plugins/folders.md).
fn places(show: Option<&BTreeSet<Show>>) -> String {
    let Some(show) = show else { return tr!("各处", context = "log") };
    if show.is_empty() {
        return tr!("无", context = "log");
    }
    let name = |p: &Show| match p {
        Show::Tree => tr!("文件夹树"),
        Show::Next => tr!("接下来", context = "log"),
        Show::Calendar => tr!("日历"),
        Show::Reminders => tr!("提醒", context = "log"),
    };
    show.iter().map(name).collect::<Vec<_>>().join(&tr!("、"))
}
