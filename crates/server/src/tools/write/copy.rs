//! Copies of tasks and folders: made here, and what a folder's file has (folder_file.rs).

use std::collections::{HashMap, HashSet};

use nexttodo_core::board::Board;
use nexttodo_core::model::{Attachment, AttachmentId, Description, Folder, FolderId, MAX_NAME, Name, Task, TaskId};
use nexttodo_core::ops::{FolderCreate, MAX_OPS, Op, TaskCreate, TaskUpdate};
use nexttodo_core::sort_key::SortKey;
use nexttodo_core::tr;
use uuid::Uuid;

use super::{Write, WriteCx, folder_id};
use crate::attachments::copy_file;
use crate::error::ApiError;
use crate::store::{self, StoredFile};
use crate::tools::args::{CopyArgs, TaskRef};
use crate::tools::{find_task, not_archived, open_folder};

/// What a copy of a folder named `name` is called where `taken` says which names are in use: its
/// own name, else "名字 副本", "名字 副本 2" and on, in the language spoken (docs/design.md#文件夹). As
/// `copyName` in apps/web/src/domain/copy.ts.
pub(crate) fn copy_name(name: &str, taken: impl Fn(&str) -> bool) -> String {
    // A long name is cut short to leave room for what tells the copy apart.
    let copy = |mark: String| name.chars().take(MAX_NAME - mark.chars().count()).chain(mark.chars()).collect::<String>();
    [name.to_owned(), copy(format!(" {}", tr!("副本")))]
        .into_iter()
        .chain((2..).map(|n| copy(format!(" {}", tr!("副本 {{n}}", n = n)))))
        .find(|n| !taken(n))
        .expect("endless")
}

/// Copies tasks, or a folder with all in it (docs/design.md#事项, docs/design.md#文件夹).
pub fn copy(w: &WriteCx, a: CopyArgs) -> Result<Write, ApiError> {
    match (&a.tasks[..], a.folder) {
        ([_, ..], None) if a.name.is_some() => {
            Err(ApiError::invalid(tr!("name 仅用于复制文件夹，副本的标题请用 edit 修改"), Some("name".into())))
        }
        (tasks @ [_, ..], None) => copy_tasks(w, tasks, a.to.as_deref()),
        ([], Some(folder)) => copy_folder(w, &folder, a.to.as_deref(), a.name),
        _ => Err(ApiError::invalid(tr!("tasks 和 folder 须且只能指定一个"), None)),
    }
}

/// Copies tasks, open again, with their attachments, whose files it copies, and the dependencies between them: numbered as
/// given, and last in `to`, or each in its own folder, in the manual order they are in.
fn copy_tasks(w: &WriteCx, tasks: &[TaskRef], to: Option<&str>) -> Result<Write, ApiError> {
    let b = w.board;
    let to = to.map(|path| open_folder(b, path)).transpose()?;
    let mut tasks = tasks.iter().map(|t| find_task(b, t)).collect::<Result<Vec<_>, _>>()?;
    if to.is_none() {
        tasks.iter().try_for_each(|t| not_archived(b, t.folder_id))?;
    }
    let mut seen = HashSet::new();
    tasks.retain(|t| seen.insert(t.id));
    let copies: Vec<(&Task, TaskId)> = tasks.iter().map(|&t| (t, TaskId(Uuid::now_v7()))).collect();
    let attachments = attachment_copies(b, &copies);
    b.sort(&mut tasks);
    let mut last: HashMap<Option<FolderId>, SortKey> = HashMap::new();
    let mut keys: HashMap<TaskId, SortKey> = HashMap::new();
    for t in tasks {
        let folder = to.unwrap_or(t.folder_id);
        let key = SortKey::after(last.get(&folder).or_else(|| b.contents(folder).iter().map(|x| &x.sort_key).max()));
        last.insert(folder, key.clone());
        keys.insert(t.id, key);
    }
    let mut ops: Vec<Op> = copies
        .iter()
        .flat_map(|&(t, id)| {
            let folder = to.unwrap_or(t.folder_id);
            let kept = Kept { assignees: same_place(b, t.folder_id, folder), state: false };
            task_copy(t, id, folder, keys[&t.id].clone(), &attachments, kept)
        })
        .collect();
    ops.extend(dependency_copies(b, &copies));
    add_attachment_copies(w, Copies { ops, attachments })
}

/// `f`, or the first folder around it that isn't archived, for what is added.
fn out_of_archive(b: &Board, mut f: Option<FolderId>) -> Option<FolderId> {
    while let Some(away) = b.archived(f) {
        f = b.folder(away).expect("found by the board").parent_id;
    }
    f
}

/// Copies a folder with all in it: subfolders, tasks open again, the dependencies between them, and
/// their attachments, whose files it copies.
fn copy_folder(w: &WriteCx, folder: &str, to: Option<&str>, name: Option<String>) -> Result<Write, ApiError> {
    let b = w.board;
    let from = folder_id(b, folder, || tr!("根目录不能复制"))?;
    let source = b.folder(from).expect("found by path");
    let to = match to {
        Some(path) => open_folder(b, path)?,
        // Beside it, or, shared with the user, at their root.
        None if b.shared_with_me().iter().any(|f| f.id == from) => None,
        None => out_of_archive(b, source.parent_id),
    };
    let name = match name {
        Some(name) => name,
        None => copy_name(source.name.as_str(), |n| b.taken(to, n)),
    };
    let name = Name::try_from(name).map_err(|m| ApiError::invalid(m, Some("name".into())))?;
    add_attachment_copies(w, folder_copies(b, source, name, to, |t| Kept { assignees: same_place(b, t.folder_id, to), state: false }))
}

/// What copies are made of: the ops that make them, then the attachments to add to them, each with the id of its copy and of
/// the task that gets it.
pub(crate) struct Copies<'a> {
    pub ops: Vec<Op>,
    pub attachments: Vec<(&'a Attachment, AttachmentId, TaskId)>,
}

/// What a task's copy keeps of it besides what it is.
#[derive(Clone, Copy)]
pub(crate) struct Kept {
    /// Who it is assigned to.
    pub assignees: bool,
    /// That it is done, given up or paused; to do again without.
    pub state: bool,
}

/// Folder `source` with all in it made again, named `name`, in `to`: its subfolders but those archived by themselves, its tasks,
/// which keep what `kept` says, the dependencies between them and their attachments.
pub(crate) fn folder_copies<'a>(
    b: &Board<'a>,
    source: &Folder,
    name: Name,
    to: Option<FolderId>,
    kept: impl Fn(&Task) -> Kept,
) -> Copies<'a> {
    let root = FolderId(Uuid::now_v7());
    let mut ops = vec![folder_copy(source, root, name, to, None)];
    // Each task with its copy's id and folder, folder by folder.
    let mut tasks: Vec<(&Task, TaskId, FolderId)> = Vec::new();
    let mut stack = vec![(source.id, root)];
    while let Some((old, new)) = stack.pop() {
        tasks.extend(b.contents(Some(old)).iter().map(|t| (*t, TaskId(Uuid::now_v7()), new)));
        for f in b.subfolders(Some(old)) {
            let id = FolderId(Uuid::now_v7());
            ops.push(folder_copy(f, id, f.name.clone(), Some(new), Some(f.sort_key.clone())));
            stack.push((f.id, id));
        }
    }
    let copies: Vec<(&Task, TaskId)> = tasks.iter().map(|&(t, id, _)| (t, id)).collect();
    let attachments = attachment_copies(b, &copies);
    for (t, id, folder) in tasks {
        ops.extend(task_copy(t, id, Some(folder), t.sort_key.clone(), &attachments, kept(t)));
    }
    ops.extend(dependency_copies(b, &copies));
    Copies { ops, attachments }
}

/// `tasks` made again in a new folder at the root named `name`, in the manual order given, with the dependencies between them
/// and no others, and their attachments.
#[cfg(not(target_family = "wasm"))]
pub(crate) fn gathered_copies<'a>(b: &Board<'a>, tasks: &[&'a Task], name: Name, kept: Kept) -> Copies<'a> {
    let root = FolderId(Uuid::now_v7());
    let mut ops = vec![Op::FolderCreate(FolderCreate::of(root, name))];
    let copies: Vec<(&Task, TaskId)> = tasks.iter().map(|&t| (t, TaskId(Uuid::now_v7()))).collect();
    let attachments = attachment_copies(b, &copies);
    let mut last: Option<SortKey> = None;
    for &(t, id) in &copies {
        let key = SortKey::after(last.as_ref());
        ops.extend(task_copy(t, id, Some(root), key.clone(), &attachments, kept));
        last = Some(key);
    }
    ops.extend(dependency_copies(b, &copies));
    Copies { ops, attachments }
}

/// Folder `f` itself made again as `id`, named `name`, in `parent`.
fn folder_copy(f: &Folder, id: FolderId, name: Name, parent: Option<FolderId>, sort_key: Option<SortKey>) -> Op {
    Op::FolderCreate(FolderCreate {
        parent_id: parent,
        sort_key,
        sort_by: f.sort_by,
        color: f.color,
        icon: f.icon,
        description: f.description.clone(),
        ..FolderCreate::of(id, name)
    })
}

/// Whether folders `x` and `y` are in the same shared folder, or both in none: a task copied there keeps who it is assigned to.
fn same_place(b: &Board, x: Option<FolderId>, y: Option<FolderId>) -> bool {
    let shared_root = |f| b.share(f).map(|s| s.folder_id);
    shared_root(x) == shared_root(y)
}

/// The dependencies between tasks each with the id of its copy, between the copies.
fn dependency_copies(b: &Board, tasks: &[(&Task, TaskId)]) -> Vec<Op> {
    let copied: HashMap<TaskId, TaskId> = tasks.iter().map(|&(t, id)| (t.id, id)).collect();
    tasks
        .iter()
        .flat_map(|&(t, before)| {
            b.after(t).into_iter().filter_map(|a| copied.get(&a.id)).map(move |&after| Op::DepAdd { before, after }).collect::<Vec<_>>()
        })
        .collect()
}

/// The attachments of each task with the ids of their copies and of the task's copy.
fn attachment_copies<'a>(b: &Board<'a>, tasks: &[(&'a Task, TaskId)]) -> Vec<(&'a Attachment, AttachmentId, TaskId)> {
    tasks.iter().flat_map(|&(t, new)| b.attachments(t).iter().map(move |a| (*a, AttachmentId(Uuid::now_v7()), new))).collect()
}

/// Task `t` made again as `id` in `folder`, its description referring to the copies of its attachments among `attachments`;
/// put as it is where `kept` says so, or else to do.
fn task_copy(
    t: &Task,
    id: TaskId,
    folder: Option<FolderId>,
    sort_key: SortKey,
    attachments: &[(&Attachment, AttachmentId, TaskId)],
    kept: Kept,
) -> Vec<Op> {
    let mut description = t.description.as_str().to_owned();
    for (a, copy, _) in attachments.iter().filter(|(_, _, holder)| *holder == id) {
        description = description.replace(&format!("attachment:{}", a.id), &format!("attachment:{copy}"));
    }
    // One due after its prerequisites counts anew (docs/design/dates.md#前置完成后的截止), unless they are as they were, and it
    // has its due date of them already.
    let counted = t.due_after.is_some() && !(kept.state && t.due.is_some());
    let done = kept.state && t.done_at.is_some();
    let mut ops = vec![Op::TaskCreate(TaskCreate {
        id,
        title: t.title.clone(),
        folder_id: folder,
        description: Description::try_from(description).expect("ids as long as before"),
        start: t.start.clone(),
        start_time: t.start_time.clone(),
        start_reminders: t.start_reminders.clone(),
        remind_at: t.remind_at.clone(),
        due: t.due.clone().filter(|_| !counted),
        due_after: t.due_after.clone().filter(|_| counted),
        sort_key: Some(sort_key),
        done,
        done_at: t.done_at.filter(|_| done),
        assignees: if kept.assignees { t.assignees.clone() } else { Vec::new() },
        tags: t.tags.clone(),
        starred: t.starred,
    })];
    if done && t.dropped {
        ops.push(Op::TaskDrop { id });
    } else if kept.state && t.paused {
        ops.push(Op::TaskUpdate(TaskUpdate { paused: Some(true), pause_note: t.pause_note.clone().map(Some), ..TaskUpdate::of(id) }));
    }
    ops
}

/// The ops of `copies` and then those that add the attachments, their files copied first.
fn add_attachment_copies(w: &WriteCx, Copies { mut ops, attachments }: Copies) -> Result<Write, ApiError> {
    // Counted before copying any file: too many, there would be nothing to copy them for.
    if ops.len() + attachments.len() > MAX_OPS {
        return Err(ApiError::invalid(
            tr!("内容过多，一次最多复制 {{MAX_OPS}} 项（文件夹、事项、依赖和附件合计）", MAX_OPS = MAX_OPS),
            None,
        ));
    }
    for (a, id, task) in attachments {
        // As `attach` does: rolled back with the rest when syncing through a drive, and left for the
        // daily sweep when the change fails after this.
        store::insert_file(
            w.c,
            id.first_file(),
            &StoredFile { owner: w.user.to_owned(), media_type: a.media_type.clone(), size: a.size },
            w.now,
            false,
        )?;
        w.files.publish(copy_file(w.files, a)?, id.first_file())?;
        ops.push(attachment_copy(a, id, task));
    }
    Ok(ops.into())
}

/// Attachment `a` added to `task` as `id`.
pub(crate) fn attachment_copy(a: &Attachment, id: AttachmentId, task: TaskId) -> Op {
    Op::AttachmentAdd { id, name: a.name.clone(), media_type: a.media_type.clone(), size: a.size, task_id: Some(task), job_id: None }
}
