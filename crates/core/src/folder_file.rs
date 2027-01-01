//! A folder saved as a file, to hand on or take to another account (docs/design/folder-file.md#文件格式): a tar, first in it
//! `folder.json`, what makes the folder, then its attachments' files. The page has its own of this
//! (apps/web/src/folder-file.ts); both are checked against `fixtures/folder-file.json`.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::hash::Hash;

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::model::{AttachmentId, Description, FolderId, Name, TaskId};
use crate::ops::{FolderCreate, MAX_BYTES, Op, TaskCreate, TaskUpdate};

/// How this version writes the files, and the newest it reads.
pub const FOLDER_FORMAT: i64 = 1;

/// What the files' names end with, after the folder's name.
pub const EXTENSION: &str = ".nexttodo";

/// The first in a file, its `FolderFile` as JSON, and the most that takes: as much as a change may.
pub const FOLDER_JSON: &str = "folder.json";
pub const MAX_FOLDER_JSON: usize = MAX_BYTES;

/// What makes the folder, in the order to make it in: itself, in no other; the folders and tasks in it, those given up or
/// paused put so right after; the dependencies between them; and the attachments, each with its file in the tar.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FolderFile {
    pub format: i64,
    pub ops: Vec<Op>,
}

impl FolderFile {
    pub fn new(ops: Vec<Op>) -> Self {
        FolderFile { format: FOLDER_FORMAT, ops }
    }

    /// What makes its folder again at the root, called what `named` makes of its name, everything by a new id: an attachment by
    /// the one `attachments` has for it, which its file is uploaded as. What was done later than `now`, by the clock where it
    /// was, is done now. None when it isn't what makes a folder: it refers to what isn't in it, say.
    pub fn anew(self, named: impl FnOnce(&Name) -> Name, attachments: &HashMap<AttachmentId, AttachmentId>, now: i64) -> Option<Vec<Op>> {
        let links: Vec<(String, String)> =
            attachments.iter().map(|(old, new)| (format!("attachment:{old}"), format!("attachment:{new}"))).collect();
        let mut folders: HashMap<FolderId, FolderId> = HashMap::new();
        let mut tasks: HashMap<TaskId, TaskId> = HashMap::new();
        let mut named = Some(named);
        let mut ops = Vec::with_capacity(self.ops.len());
        for op in self.ops {
            ops.push(match op {
                Op::FolderCreate(f) if f.access.is_none() && f.show.is_none() && f.plugins.is_none() => {
                    // The first is the folder itself, each other in one before it.
                    let (name, parent_id) = match (named.take(), f.parent_id) {
                        (Some(named), None) => (named(&f.name), None),
                        (None, Some(parent)) => (f.name, Some(*folders.get(&parent)?)),
                        _ => return None,
                    };
                    Op::FolderCreate(FolderCreate { id: renew(&mut folders, f.id, FolderId)?, name, parent_id, ..f })
                }
                Op::TaskCreate(t) if t.assignees.is_empty() => {
                    let mut description = String::from(t.description);
                    if description.contains("attachment:") {
                        for (old, new) in &links {
                            description = description.replace(old, new);
                        }
                    }
                    Op::TaskCreate(TaskCreate {
                        id: renew(&mut tasks, t.id, TaskId)?,
                        folder_id: Some(*folders.get(&t.folder_id?)?),
                        description: Description::try_from(description).expect("ids as long as before"),
                        done_at: t.done_at.map(|at| at.min(now)),
                        ..t
                    })
                }
                Op::TaskDrop { id } => Op::TaskDrop { id: *tasks.get(&id)? },
                // Paused, and nothing else.
                Op::TaskUpdate(t) if t == (TaskUpdate { paused: Some(true), pause_note: t.pause_note.clone(), ..TaskUpdate::of(t.id) }) => {
                    Op::TaskUpdate(TaskUpdate { id: *tasks.get(&t.id)?, ..t })
                }
                Op::DepAdd { before, after } => Op::DepAdd { before: *tasks.get(&before)?, after: *tasks.get(&after)? },
                Op::AttachmentAdd { id, name, media_type, size, task_id: Some(task), job_id: None } => Op::AttachmentAdd {
                    id: *attachments.get(&id)?,
                    name,
                    media_type,
                    size,
                    task_id: Some(*tasks.get(&task)?),
                    job_id: None,
                },
                _ => return None,
            });
        }
        (!ops.is_empty()).then_some(ops)
    }
}

/// A new id for `old`, kept in `ids`; none when it has one already.
fn renew<T: Copy + Eq + Hash>(ids: &mut HashMap<T, T>, old: T, new: fn(Uuid) -> T) -> Option<T> {
    match ids.entry(old) {
        Entry::Occupied(_) => None,
        Entry::Vacant(e) => Some(*e.insert(new(Uuid::now_v7()))),
    }
}
