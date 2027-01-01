//! A folder, or some tasks, as a file to hand on, and such a file added to the user's data (docs/design/folder-file.md): for the
//! command line and the API. The page makes and reads them by itself, offline too (apps/web/src/folder-file.ts).

use std::collections::{HashMap, HashSet};
use std::fs::File;

use axum::extract::{Query, State};
use axum::response::Response;
use nexttodo_core::board::{Board, Now};
use nexttodo_core::folder_file::{EXTENSION, FOLDER_FORMAT, FOLDER_JSON, FolderFile, MAX_FOLDER_JSON};
use nexttodo_core::model::{Attachment, AttachmentId, Change, Date, Effect, Folder, MutationId, Name, Time};
use nexttodo_core::ops::{MAX_OPS, Op};
use nexttodo_core::tr;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::attachments::read_file;
use crate::auth::Auth;
use crate::error::{ApiError, Json};
use crate::files::{self, Files};
use crate::mutate::{self, Actor, Applied};
use crate::tools::args::TaskRef;
use crate::tools::write::{Copies, Kept, attachment_copy, copy_name, folder_copies, gathered_copies};
use crate::tools::{self, WriteFn, find_folder, find_task};
use crate::{AppState, backup, store, transfer};

/// The most `POST /import/folder` takes: the file's `folder.json`, and an id for each attachment in it.
pub const MAX_BODY: usize = MAX_FOLDER_JSON + (1 << 20);

#[derive(Deserialize)]
pub struct ExportFolder {
    /// The folder's path, or else the numbers of tasks, `12,13,@alice#42`.
    folder: Option<String>,
    tasks: Option<String>,
    /// What the folder is called in the file; the tasks' has no other name.
    name: Option<String>,
    /// Keeps what is done, given up or paused so.
    #[serde(default)]
    keep_done: bool,
}

/// What a file is made of: its `folder.json`, and the attachments whose files go with it, by their ids in it.
struct Packed {
    name: Name,
    json: Vec<u8>,
    attachments: Vec<(AttachmentId, Attachment)>,
}

pub async fn export(State(st): State<AppState>, auth: Auth, Query(q): Query<ExportFolder>) -> Result<Response, ApiError> {
    let now = st.clock.now();
    let packed = st.db.call(move |c| pack(c, &auth.user_id, &q, now)).await?;
    let (files, tar) = (st.files.clone(), st.files.scratch()?);
    // A folder's name may have a backslash, a file's may not; beginning with a dot, the file would be hidden.
    let mut name = packed.name.as_str().replace('\\', "_");
    if name.starts_with('.') {
        name.replace_range(..1, "_");
    }
    let (to, name) = (tar.path().to_owned(), name + EXTENSION);
    crate::spawn_blocking(move || write(&packed, &files, File::create(to)?)).await.expect("packing panicked")?;
    Ok(transfer::sent(tar, "application/octet-stream", &name).await)
}

/// What `q` asks for, of the data `user` sees at `now`.
fn pack(c: &Connection, user: &str, q: &ExportFolder, now: i64) -> Result<Packed, ApiError> {
    let snap = store::shown(c, user)?;
    let b = Board::new(&snap, Now::utc(now), user);
    let kept = Kept { assignees: false, state: q.keep_done };
    let given = q.name.clone().map(|n| Name::try_from(n).map_err(|m| ApiError::invalid(m, Some("name".into())))).transpose()?;
    let (name, Copies { mut ops, attachments }) = match (&q.folder, &q.tasks) {
        (Some(path), None) => {
            let id = find_folder(&b, path)?
                .ok_or_else(|| ApiError::invalid(tr!("根目录不能导出，请指定其中的文件夹"), Some("folder".into())))?;
            let folder = b.folder(id).expect("found by path");
            let name = given.unwrap_or_else(|| folder.name.clone());
            (name.clone(), folder_copies(&b, folder, name, None, |_| kept))
        }
        (None, Some(tasks)) => {
            let name = given.ok_or_else(|| ApiError::invalid(tr!("导出事项时须用 name 指定名称"), Some("name".into())))?;
            let asked = |s: &str| {
                let r: TaskRef = s.trim().parse().map_err(|m| ApiError::invalid(m, Some("tasks".into())))?;
                find_task(&b, &r)
            };
            let mut tasks = tasks.split(',').map(asked).collect::<Result<Vec<_>, ApiError>>()?;
            let mut seen = HashSet::new();
            tasks.retain(|t| seen.insert(t.id));
            (name.clone(), gathered_copies(&b, &tasks, name, kept))
        }
        _ => return Err(ApiError::invalid(tr!("folder 和 tasks 须且只能指定一个"), None)),
    };
    ops.extend(attachments.iter().map(|&(a, id, task)| attachment_copy(a, id, task)));
    let json = serde_json::to_vec(&FolderFile::new(ops.clone()))?;
    if ops.len() > MAX_OPS || json.len() > MAX_FOLDER_JSON {
        return Err(ApiError::invalid(
            tr!(
                "内容过多，一次最多导出 {{MAX_OPS}} 项（文件夹、事项、依赖和附件合计；保留完成状态时，已暂停、已放弃的各计两项）",
                MAX_OPS = MAX_OPS
            ),
            None,
        ));
    }
    Ok(Packed { name, json, attachments: attachments.into_iter().map(|(a, id, _)| (id, a.clone())).collect() })
}

/// Writes the file `packed` is to `to`, its attachments' files being in `files`, or fetched there.
fn write(packed: &Packed, files: &Files, to: File) -> Result<(), ApiError> {
    let mut tar = tar::Builder::new(to);
    tar.mode(tar::HeaderMode::Deterministic);
    backup::append(&mut tar, FOLDER_JSON, &packed.json)?;
    for (id, a) in &packed.attachments {
        backup::append(&mut tar, &format!("{}/{id}", files::DIR), &read_file(files, a)?)?;
    }
    tar.finish()?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportFolder {
    /// The change it is to be: sent again, it is made once.
    id: MutationId,
    /// The file's `folder.json`.
    file: Value,
    /// Each attachment in it, with the id its file was uploaded as, which will be its own.
    #[serde(default)]
    files: HashMap<AttachmentId, AttachmentId>,
    /// The day and time where it is asked for (docs/api.md#改动).
    #[serde(default)]
    today: Option<Date>,
    #[serde(default)]
    time: Option<Time>,
}

/// What an import added: the folder, by the name it got, and how much is in it; and the batch it is, to undo.
#[derive(Serialize)]
pub struct ImportedFolder {
    name: String,
    tasks: usize,
    folders: usize,
    attachments: usize,
    batch: i64,
}

pub async fn import(State(st): State<AppState>, auth: Auth, Json(req): Json<ImportFolder>) -> Result<Json<ImportedFolder>, ApiError> {
    auth.require_write()?;
    let ImportFolder { id, file, files, today, time } = req;
    let file = read(file, &files)?;
    let asked = auth.clone();
    // As copying a folder is made: named on the data as it is then.
    let build: WriteFn = Box::new(move |w| anew(w.board, &file, &files, w.now).map(Into::into));
    tools::make(&st, auth, id, build, today.map(|today| Now { today, time })).await?;
    let made = move |c: &mut Connection| {
        let actor = Actor { user: &asked.user_id, token_id: &asked.token_id, via: asked.via(), plugin: None };
        Ok(imported(&mutate::earlier(c, &actor, id)?.expect("made just now")))
    };
    st.db.call(made).await.map(Json)
}

fn wrong(message: String) -> ApiError {
    ApiError::invalid(message, Some("file".into()))
}

/// A file's `folder.json`, its attachments being uploaded as `files` has it.
fn read(file: Value, files: &HashMap<AttachmentId, AttachmentId>) -> Result<FolderFile, ApiError> {
    if file["format"].as_i64().is_some_and(|format| format > FOLDER_FORMAT) {
        return Err(wrong(tr!("该文件来自更新版本的 NextTodo，请先更新服务端")));
    }
    // What a later version has in it, this one doesn't know.
    let file: FolderFile =
        serde_json::from_value(file).map_err(|_| wrong(tr!("文件已损坏，或来自更新版本的 NextTodo，请更新服务端后重试")))?;
    if let Some(name) = file.ops.iter().find_map(|op| match op {
        Op::AttachmentAdd { id, name, .. } if !files.contains_key(id) => Some(name.as_str()),
        _ => None,
    }) {
        return Err(ApiError::invalid(tr!("附件“{{name}}”的文件未上传", name = name), Some("files".into())));
    }
    Ok(file)
}

/// The ops that make the folder `file` has in the root of `b`.
fn anew(b: &Board, file: &FolderFile, files: &HashMap<AttachmentId, AttachmentId>, now: i64) -> Result<Vec<Op>, ApiError> {
    let named = |name: &Name| Name::try_from(copy_name(name.as_str(), |n| b.taken(None, n))).expect("cut to fit");
    file.clone().anew(named, files, now).ok_or_else(|| wrong(tr!("文件已损坏，或不是 NextTodo 导出的文件夹")))
}

/// What `applied`, an import, added.
fn imported(applied: &Applied) -> ImportedFolder {
    let folders: Vec<&Folder> =
        applied.effects.iter().filter_map(|e| if let Effect::Folder(Change::Created(f)) = e { Some(f) } else { None }).collect();
    let created = |f: fn(&Effect) -> bool| applied.effects.iter().filter(|e| f(e)).count();
    ImportedFolder {
        name: folders.iter().find(|f| f.parent_id.is_none()).map(|f| f.name.as_str().to_owned()).unwrap_or_default(),
        tasks: created(|e| matches!(e, Effect::Task(Change::Created(_)))),
        folders: folders.len().saturating_sub(1),
        attachments: created(|e| matches!(e, Effect::Attachment(Change::Created(_)))),
        batch: applied.seq,
    }
}
