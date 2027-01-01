//! A folder, or some tasks, as a file to hand on, and such a file added to one's data (docs/design/folder-file.md).

use crate::args::ExportArgs;
use crate::files::{file_id, save};
use crate::server::{Server, TRANSFER_TIMEOUT, connect};
use crate::{Out, here, printable};
use anyhow::{Context, anyhow, bail};
use nexttodo_core::folder_file::{FOLDER_FORMAT, FOLDER_JSON, MAX_FOLDER_JSON};
use nexttodo_core::model::{FileId, MAX_FILE_SIZE};
use nexttodo_core::tr;
use serde_json::{Map, Value, json};
use std::fs::File;
use std::io::{Read, Seek};

pub fn export(ExportArgs { file, folder, tasks, name, keep_done }: ExportArgs, json_out: bool) -> anyhow::Result<()> {
    let (mut server, token) = connect()?;
    server.timeout = TRANSFER_TIMEOUT;
    let tasks = (!tasks.is_empty()).then(|| tasks.join(","));
    let mut query: Vec<(&str, &str)> = [("folder", &folder), ("tasks", &tasks), ("name", &name)]
        .into_iter()
        .filter_map(|(key, value)| value.as_deref().map(|v| (key, v)))
        .collect();
    if keep_done {
        query.push(("keep_done", "true"));
    }
    let res = server.get_with("/api/v1/export/folder", &query, &token).map_err(|e| server.no_folder_files(e))?;
    save(res, file, json_out)
}

fn not_one() -> String {
    tr!("文件已损坏，或不是 NextTodo 导出的文件夹")
}

/// Whether `file` is a folder's: a tar with its `folder.json` first.
pub fn is_one(file: &mut File) -> anyhow::Result<bool> {
    let mut archive = tar::Archive::new(&*file);
    let first = archive.entries()?.raw(true).next().and_then(Result::ok);
    let found = first.is_some_and(|e| e.path().is_ok_and(|p| p.to_str() == Some(FOLDER_JSON)));
    file.rewind()?;
    Ok(found)
}

/// An attachment in the file: its id there, its type and its size.
struct Attached {
    id: FileId,
    media_type: String,
    size: u64,
}

/// Adds the folder in `file` to one's root: checked whole, each attachment's file uploaded as what its id will be, made in
/// their order, then the import asked for.
pub fn import(file: &mut File, server: &Server, token: &str, out: &Out) -> anyhow::Result<()> {
    let (folder, attached) = check(file)?;
    file.rewind()?;
    let mut files = Map::new();
    for (entry, a) in tar::Archive::new(&*file).entries()?.raw(true).skip(1).zip(&attached) {
        let mut bytes = Vec::new();
        entry?.read_to_end(&mut bytes)?;
        let id = uuid::Uuid::now_v7().to_string();
        server.put_file(token, &id, &a.media_type, &bytes)?;
        files.insert(a.id.to_string(), id.into());
    }
    let change = out.change();
    let mut body = json!({ "id": change, "file": folder, "files": files });
    here(&mut body);
    let made = server
        .outcome(server.send("/api/v1/import/folder", Some(token), None, &body), |e| {
            anyhow!(tr!("{{error}}；导入可能已完成，重发时添加 --request-id {{id}}，不会重复导入", error = format!("{e:#}"), id = change))
        })
        .map_err(|e| server.no_folder_files(e))?;
    if out.json {
        println!("{}", serde_json::to_string_pretty(&made)?);
        return Ok(());
    }
    let count = |key: &str| made[key].as_u64().with_context(|| tr!("服务器回复格式错误"));
    let (tasks, folders, attachments) = (count("tasks")?, count("folders")?, count("attachments")?);
    let mut parts = vec![tr!("{{count}} 个事项", count = tasks)];
    if folders > 0 {
        parts.push(tr!("{{count}} 个子文件夹", count = folders));
    }
    if attachments > 0 {
        parts.push(tr!("{{count}} 个附件", count = attachments));
    }
    println!(
        "{}",
        printable(&tr!(
            "已导入“{{name}}”到根目录：{{parts}}，批次 {{batch}}；撤销用 nexttodo undo {{batch}}",
            name = made["name"].as_str().unwrap_or_default(),
            parts = parts.join(&tr!("、")),
            batch = made["batch"]
        ))
    );
    Ok(())
}

/// The `folder.json` in `file`, and its attachments, whose files follow it, each in its turn. What else is in it is the server's to
/// check, which may be newer than this.
fn check(file: &File) -> anyhow::Result<(Value, Vec<Attached>)> {
    let mut archive = tar::Archive::new(file);
    // As they are: long names and extended headers, read in whole otherwise, are not such a file's.
    let mut entries = archive.entries().with_context(not_one)?.raw(true);
    let first = entries.next().with_context(not_one)?.with_context(not_one)?;
    if !first.header().entry_type().is_file() || first.size() > MAX_FOLDER_JSON as u64 {
        bail!(not_one());
    }
    let folder: Value = serde_json::from_reader(first).with_context(not_one)?;
    if folder["format"].as_i64().with_context(not_one)? > FOLDER_FORMAT {
        bail!(tr!("该文件来自更新版本的 NextTodo，请先更新命令行"));
    }
    let attached = folder["ops"].as_array().with_context(not_one)?.iter().filter(|op| op["op"] == "attachment.add");
    let attached = attached.map(|op| {
        let id = op["id"].as_str().and_then(file_id);
        let size = op["size"].as_u64().filter(|n| (1..=u64::from(MAX_FILE_SIZE)).contains(n));
        Some(Attached { id: id?, media_type: op["type"].as_str()?.to_owned(), size: size? })
    });
    let attached = attached.collect::<Option<Vec<Attached>>>().with_context(not_one)?;
    let mut files = attached.iter();
    for entry in entries {
        let entry = entry.with_context(not_one)?;
        let path = entry.path().with_context(not_one)?;
        let id = path.to_str().and_then(|p| p.strip_prefix("files/")).and_then(file_id);
        let of = files.next().with_context(not_one)?;
        if !entry.header().entry_type().is_file() || id != Some(of.id) || entry.size() != of.size {
            bail!(not_one());
        }
    }
    if files.next().is_some() {
        bail!(not_one());
    }
    Ok((folder, attached))
}
