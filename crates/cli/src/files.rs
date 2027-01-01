//! Files: attached and downloaded, and all of one's data moved out and back in (`export`, `import`).

use crate::server::{Call, Server, TRANSFER_TIMEOUT, connect};
use crate::{Out, folder_file, here, printable};
use anyhow::{Context, anyhow, bail};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use flate2::Compression;
use flate2::write::GzEncoder;
use nexttodo_core::model::{BACKUP_FORMAT, FileId, FileName, MAX_BACKUP_DATABASE, MAX_FILE_SIZE};
use nexttodo_core::tr;
use serde_json::{Map, Value, json};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Attaches each file to `task`, one change each, as `name` or the file's own. With `--json`, what each
/// change did, as one array: those made before one failed too.
pub fn attach(task: &str, files: &[PathBuf], name: Option<String>, out: &Out) -> anyhow::Result<()> {
    if name.is_some() && files.len() > 1 {
        bail!(tr!("--name 只能与单个文件一起指定"));
    }
    if out.request_id.is_some() && files.len() > 1 {
        bail!(tr!("--request-id 只能与单个文件一起指定：每个文件是一次改动"));
    }
    let (mut server, token) = connect()?;
    // 20 MB as base64 over a slow line.
    server.timeout = Duration::from_secs(600);
    let mut made = Vec::new();
    let attached = files.iter().try_for_each(|file| {
        let (text, data) =
            attach_one(&server, &token, task, file, name.as_deref(), &out.change()).with_context(|| file.display().to_string())?;
        if !out.json {
            println!("{}", printable(&text));
        }
        made.push(data);
        anyhow::Ok(())
    });
    if out.json {
        println!("{}", serde_json::to_string_pretty(&made)?);
    }
    attached
}

/// Attaches `file` to `task` as change `change`, as `name` or its own.
fn attach_one(server: &Server, token: &str, task: &str, file: &Path, name: Option<&str>, change: &str) -> anyhow::Result<(String, Value)> {
    // No more than one byte past the limit is read, whatever the file's size.
    let mut bytes = Vec::new();
    File::open(file).and_then(|f| f.take(u64::from(MAX_FILE_SIZE) + 1).read_to_end(&mut bytes)).context(tr!("无法读取"))?;
    if bytes.len() > MAX_FILE_SIZE as usize {
        bail!(tr!("超过 20 MB"));
    }
    let name = match name {
        Some(n) => n.to_owned(),
        None => file.file_name().context(tr!("文件路径缺少文件名"))?.to_string_lossy().into_owned(),
    };
    let mut args = json!({ "task": task, "name": name, "data": BASE64.encode(&bytes) });
    here(&mut args);
    server.tool("attach", token, Call::Write(change), &args)
}

/// Installs the plugin in package `file`, or updates the one installed from a file under the same name:
/// turned on where `on` says, or as the plugin and the one installed say.
/// Installs the plugin package in file `from`, or else the latest release of GitHub repository `from`.
pub fn install(from: &str, on: Vec<String>, out: &Out) -> anyhow::Result<()> {
    let file = Path::new(from);
    // A zip that is not there is a mistyped file, not a repository.
    let mut args = if file.is_file() || from.ends_with(".zip") {
        let mut bytes = Vec::new();
        File::open(file).and_then(|f| f.take(u64::from(MAX_FILE_SIZE) + 1).read_to_end(&mut bytes)).context(tr!("无法读取"))?;
        if bytes.len() > MAX_FILE_SIZE as usize {
            bail!(tr!("超过 20 MB"));
        }
        json!({ "data": BASE64.encode(&bytes) })
    } else {
        json!({ "repo": from })
    };
    match <[String; 1]>::try_from(on) {
        Ok([one]) => args["on"] = one.into(),
        Err(on) if on.is_empty() => {}
        Err(on) => args["on"] = on.into(),
    }
    here(&mut args);
    let (mut server, token) = connect()?;
    // 20 MB as base64 over a slow line, or downloaded from GitHub.
    server.timeout = Duration::from_secs(600);
    let (text, data) = server.tool("install", &token, Call::Write(&out.change()), &args).with_context(|| from.to_owned())?;
    if out.json {
        println!("{}", serde_json::to_string_pretty(&data)?);
    } else {
        println!("{}", printable(&text));
    }
    Ok(())
}

/// Saves attachment `id`'s file to `output`: a file, or a directory to put it in under the
/// attachment's name, as the server gives it. Never over a file already there.
pub fn download(id: &str, output: Option<PathBuf>, json_out: bool) -> anyhow::Result<()> {
    let (mut server, token) = connect()?;
    server.timeout = Duration::from_secs(600);
    let mut res = server.get(&format!("/api/v1/attachments/{id}"), &token)?;
    let name = named(&res).context(tr!("服务器回复缺少附件的名称"))?.map_err(|e| anyhow!(tr!("附件的名称无效：{{error}}", error = e)))?;
    let path = match output {
        Some(dir) if dir.is_dir() => dir.join(name.on_disk()),
        Some(p) => p,
        None => PathBuf::from(name.on_disk()),
    };
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .with_context(|| tr!("无法写入 {{path}}", path = path.display()))?;
    let copied = std::io::copy(&mut res.body_mut().as_reader(), &mut file);
    if let Err(e) = copied {
        // Half a file is no use; it is the one just made.
        drop(file);
        let _ = std::fs::remove_file(&path);
        return Err(anyhow::Error::new(e).context(tr!("下载中断")));
    }
    if json_out {
        println!("{}", serde_json::to_string_pretty(&json!({ "id": id, "name": name.as_str(), "path": path }))?);
    } else {
        println!("{}", printable(&tr!("已下载到 {{path}}", path = path.display())));
    }
    Ok(())
}

/// The name a download is to be saved under, as the server gives it: none when it gives none, an error
/// when the name won't do.
fn named(res: &ureq::http::Response<ureq::Body>) -> Option<Result<FileName, String>> {
    let disposition = res.headers().get("content-disposition").and_then(|v| v.to_str().ok()).unwrap_or_default();
    disposition.split_once("filename*=UTF-8''").and_then(|(_, n)| decode(n)).map(FileName::try_from)
}

/// What to say where local mode has no export or import.
fn local_backup() -> String {
    tr!("本机模式请使用 App 设置中的“备份”和“恢复”")
}

/// Writes the calendar the links give, as an .ics file, to stdout (docs/design/ical.md#导出).
pub fn ics() -> anyhow::Result<()> {
    let (server, token) = connect()?;
    let mut res = server.get("/api/v1/calendar.ics", &token)?;
    std::io::copy(&mut res.body_mut().as_reader(), &mut std::io::stdout().lock()).context(tr!("下载中断"))?;
    Ok(())
}

/// Saves the account's own data as a backup to `file`, or here (docs/local/backup.md#导出).
pub fn export(file: Option<PathBuf>, json_out: bool) -> anyhow::Result<()> {
    let (mut server, token) = connect()?;
    if server.local {
        bail!(local_backup());
    }
    server.timeout = TRANSFER_TIMEOUT;
    save(server.get(&format!("/api/v1/export?today={}", chrono::Local::now().format("%Y-%m-%d")), &token)?, file, json_out)
}

/// Saves the download `res` to `file`, or here under the name the server gives it, and says where: written in full beside it
/// first, and never over a file already there, nor over one another export is writing.
pub fn save(mut res: ureq::http::Response<ureq::Body>, file: Option<PathBuf>, json_out: bool) -> anyhow::Result<()> {
    let path = match file {
        Some(p) => p,
        None => PathBuf::from(
            named(&res).context(tr!("服务器回复缺少文件名"))?.map_err(|e| anyhow!(tr!("文件名无效：{{error}}", error = e)))?.on_disk(),
        ),
    };
    if path.try_exists()? {
        bail!(tr!("{{path}} 已存在", path = path.display()));
    }
    let mut partial = path.clone().into_os_string();
    partial.push(".partial");
    let partial = PathBuf::from(partial);
    let mut out = match std::fs::OpenOptions::new().write(true).create_new(true).open(&partial) {
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            bail!(tr!("{{path}} 已存在：可能另一个导出正在写入，或是上次中断时遗留的，确认后删除再重试", path = partial.display()))
        }
        opened => opened.with_context(|| tr!("无法写入 {{path}}", path = partial.display()))?,
    };
    let written = std::io::copy(&mut res.body_mut().as_reader(), &mut out).context(tr!("下载中断")).and_then(|_| Ok(out.sync_all()?));
    drop(out);
    let published = written.and_then(|()| {
        // Made meanwhile, by another export say: that one stays.
        if path.try_exists()? {
            bail!(tr!("{{path}} 已存在", path = path.display()));
        }
        Ok(std::fs::rename(&partial, &path)?)
    });
    if let Err(e) = published {
        // Half of it is no use.
        let _ = std::fs::remove_file(&partial);
        return Err(e);
    }
    if json_out {
        println!("{}", serde_json::to_string_pretty(&json!({ "path": path }))?);
    } else {
        println!("{}", printable(&tr!("已导出到 {{path}}", path = path.display())));
    }
    Ok(())
}

/// What to say of a file that is neither a backup nor a folder's (`folder_file::is_one`).
fn not_a_backup() -> String {
    tr!("这不是 NextTodo 的备份或导出的文件夹，或文件已损坏")
}

fn database_too_large() -> String {
    tr!("备份中的数据库过大，无法导入")
}

/// A backup as `check_backup` found it: whether it is a database alone, as backups were before there were
/// attachments, and how large its database is.
struct Backup {
    bare: bool,
    database: u64,
}

/// Checks the backup in `file` whole, as a restore checks it, before anything of it is sent
/// (docs/local/backup.md#导入): a tar of its manifest, then its attachments' files and database.
fn check_backup(file: &mut File) -> anyhow::Result<Backup> {
    let sized = |bare: bool, database: u64| {
        if database > MAX_BACKUP_DATABASE { Err(anyhow!(database_too_large())) } else { Ok(Backup { bare, database }) }
    };
    let mut head = [0; 16];
    if file.read_exact(&mut head).is_ok() && &head == b"SQLite format 3\0" {
        return sized(true, file.metadata()?.len());
    }
    file.rewind()?;
    let mut archive = tar::Archive::new(file);
    // As they are: long names and extended headers, read in whole otherwise, are not a backup's.
    let mut entries = archive.entries().with_context(not_a_backup)?.raw(true);
    let mut manifest = entries.next().with_context(not_a_backup)?.with_context(not_a_backup)?;
    let plain = manifest.header().entry_type().is_file();
    if !plain || manifest.path().with_context(not_a_backup)?.to_str() != Some("backup.json") || manifest.size() > 1024 {
        bail!(not_a_backup());
    }
    let mut text = String::new();
    manifest.read_to_string(&mut text).with_context(not_a_backup)?;
    let format = serde_json::from_str::<Value>(&text).ok().and_then(|m| m["format"].as_i64()).with_context(not_a_backup)?;
    if format > BACKUP_FORMAT {
        bail!(tr!("备份来自更新版本的 NextTodo，请先更新命令行"));
    }
    let (mut files, mut database) = (HashSet::new(), None);
    for entry in entries {
        let entry = entry.with_context(not_a_backup)?;
        let name = entry.path().with_context(not_a_backup)?.to_str().with_context(not_a_backup)?.to_owned();
        let size = entry.size();
        match name.strip_prefix("files/") {
            _ if !entry.header().entry_type().is_file() => bail!(not_a_backup()),
            Some(id) if file_id(id).is_some_and(|id| files.insert(id)) && size <= u64::from(MAX_FILE_SIZE) => {}
            None if name == "nexttodo.db" && database.is_none() => database = Some(size),
            _ => bail!(not_a_backup()),
        }
    }
    sized(false, database.with_context(not_a_backup)?)
}

/// The file a backup's `files/<id>` is, one id however it is written.
pub fn file_id(id: &str) -> Option<FileId> {
    uuid::Uuid::parse_str(id).ok().and_then(|u| FileId::try_from(u).ok())
}

/// At most `MAX_FILE_SIZE` bytes of `from`: more is not what the backup was checked to have.
fn read_up_to_limit(from: impl Read) -> anyhow::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    from.take(u64::from(MAX_FILE_SIZE) + 1).read_to_end(&mut bytes).with_context(not_a_backup)?;
    if bytes.len() > MAX_FILE_SIZE as usize {
        bail!(not_a_backup());
    }
    Ok(bytes)
}

/// A backup's database as it goes up, read from the backup in `file`: gzipped where it is larger than a file may be.
fn packed(file: &mut File, backup: &Backup) -> anyhow::Result<(&'static str, Vec<u8>)> {
    file.rewind()?;
    if backup.bare {
        return pack(file, backup.database);
    }
    for entry in tar::Archive::new(file).entries().with_context(not_a_backup)?.raw(true) {
        let entry = entry.with_context(not_a_backup)?;
        if entry.path().with_context(not_a_backup)?.to_str() == Some("nexttodo.db") {
            return pack(entry, backup.database);
        }
    }
    bail!(not_a_backup())
}

fn pack(from: impl Read, size: u64) -> anyhow::Result<(&'static str, Vec<u8>)> {
    if size <= u64::from(MAX_FILE_SIZE) {
        return Ok(("application/vnd.sqlite3", read_up_to_limit(from)?));
    }
    let mut gz = GzEncoder::new(Vec::new(), Compression::default());
    std::io::copy(&mut from.take(MAX_BACKUP_DATABASE), &mut gz).with_context(not_a_backup)?;
    let bytes = gz.finish()?;
    if bytes.len() > MAX_FILE_SIZE as usize {
        bail!(database_too_large());
    }
    Ok(("application/gzip", bytes))
}

/// Adds the backup at `file` to the account (docs/local/backup.md#导入), or the folder, if it is a folder's: checked whole, each of
/// its files uploaded under a new id, made in their order, then the import asked for. What is checked is what
/// is sent: read again through the one opening of it.
pub fn import(file: &Path, out: &Out) -> anyhow::Result<()> {
    let (mut server, token) = connect()?;
    server.timeout = TRANSFER_TIMEOUT;
    let mut opened = File::open(file).context(tr!("无法读取该文件"))?;
    if folder_file::is_one(&mut opened)? {
        return folder_file::import(&mut opened, &server, &token, out);
    }
    let backup = check_backup(&mut opened)?;
    if server.local {
        bail!(local_backup());
    }
    if backup.database > u64::from(MAX_FILE_SIZE) && !server.takes_gzipped_backups()? {
        bail!(tr!("备份中的数据库超过 20 MB，请先更新服务端"));
    }
    // First, as it may turn out too large: nothing is up by then.
    let (media_type, database) = packed(&mut opened, &backup)?;
    let upload = |media_type: &str, bytes: &[u8]| {
        let id = uuid::Uuid::now_v7().to_string();
        server.put_file(&token, &id, media_type, bytes)?;
        anyhow::Ok(id)
    };
    let mut files = Map::new();
    if !backup.bare {
        opened.rewind()?;
        for entry in tar::Archive::new(&mut opened).entries().with_context(not_a_backup)?.raw(true) {
            let entry = entry.with_context(not_a_backup)?;
            let name = entry.path().with_context(not_a_backup)?.to_string_lossy().into_owned();
            let Some(old) = name.strip_prefix("files/") else { continue };
            let old = file_id(old).with_context(not_a_backup)?;
            // Their types come from the backup's database.
            files.insert(old.to_string(), upload("application/octet-stream", &read_up_to_limit(entry)?)?.into());
        }
    }
    let database = upload(media_type, &database)?;
    let change = out.change();
    let body = json!({ "id": change, "database": database, "files": files });
    let made = server.outcome(server.send("/api/v1/import", Some(&token), None, &body), |e| {
        anyhow!(tr!("{{error}}；导入可能已完成，重发时添加 --request-id {{id}}，不会重复导入", error = format!("{e:#}"), id = change))
    })?;
    if out.json {
        println!("{}", serde_json::to_string_pretty(&made)?);
    } else {
        let count = |key: &str| made[key].as_u64().with_context(|| tr!("服务器回复格式错误"));
        let tasks = tr!("{{count}} 个事项", count = count("tasks")?);
        let folders = tr!("{{count}} 个文件夹", count = count("folders")?);
        println!(
            "{}",
            tr!(
                "已导入 {{tasks}}、{{folders}}，批次 {{batch}}；撤销用 nexttodo undo {{batch}}",
                tasks = tasks,
                folders = folders,
                batch = made["batch"]
            )
        );
        let names = |key: &str| made[key].as_array().map(|l| l.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(&tr!("、")));
        if let Some(names) = names("plugins").filter(|n| !n.is_empty()) {
            println!("{}", tr!("导入的插件未启用：{{names}}", names = names));
        }
        if let Some(names) = names("skipped_plugins").filter(|n| !n.is_empty()) {
            println!("{}", tr!("已有的插件未导入：{{names}}", names = names));
        }
    }
    Ok(())
}

/// Text percent-encoded, as in `filename*`; `None` when it isn't.
fn decode(s: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(s.len());
    let mut rest = s.as_bytes();
    while let Some((&b, tail)) = rest.split_first() {
        if b == b'%' {
            let hex = std::str::from_utf8(tail.get(..2)?).ok()?;
            bytes.push(u8::from_str_radix(hex, 16).ok()?);
            rest = &tail[2..];
        } else {
            bytes.push(b);
            rest = tail;
        }
    }
    String::from_utf8(bytes).ok()
}
