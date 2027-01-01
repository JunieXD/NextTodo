//! Folders' files opened with the app (docs/desktop.md#打开导出的文件夹): double-clicked, say. The main window's page is told of each,
//! and reads it once it asks whether to import it, signed in and unlocked.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use nexttodo_core::folder_file::EXTENSION;
use nexttodo_core::tr;
use nexttodo_server::error::for_user;
use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State, Url};

/// Those opened since the app started, and how many of them the page has been told of.
#[derive(Default)]
pub struct Opened(Mutex<(Vec<PathBuf>, usize)>);

/// The folders' files among `args`, which the app is started with, or started again with in `cwd`: on Windows a path, on Linux an
/// address too.
pub fn among<A: Into<OsString>>(args: impl IntoIterator<Item = A>, cwd: &Path) -> Vec<PathBuf> {
    let path = |arg: OsString| {
        let url = arg.to_str().and_then(|a| Url::parse(a).ok()).filter(|url| url.scheme() == "file");
        url.and_then(|url| url.to_file_path().ok()).unwrap_or_else(|| cwd.join(&arg))
    };
    let named = |p: &PathBuf| p.to_str().is_some_and(|p| p.to_lowercase().ends_with(EXTENSION));
    args.into_iter().map(|a| path(a.into())).filter(named).collect()
}

/// Has the page ask about `files`.
pub fn open(app: &AppHandle, files: Vec<PathBuf>) {
    if files.is_empty() {
        return;
    }
    app.state::<Opened>().0.lock().unwrap().0.extend(files);
    // One not there yet asks as it starts.
    let _ = app.emit_to("main", "folders-opened", ());
}

#[derive(Serialize)]
pub struct Folder {
    /// What `read_folder` takes.
    at: usize,
    name: String,
}

/// Those opened that the page hasn't been told of yet.
#[tauri::command]
pub fn opened_folders(opened: State<Opened>) -> Vec<Folder> {
    let mut opened = opened.0.lock().unwrap();
    let (files, told) = &mut *opened;
    let named = |p: &PathBuf| p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let new = files.iter().enumerate().skip(*told).map(|(at, p)| Folder { at, name: named(p) }).collect();
    *told = files.len();
    new
}

/// What is in the one at `at`, as it is now.
#[tauri::command(async)]
pub fn read_folder(opened: State<Opened>, at: usize) -> Result<Response, String> {
    let path = opened.0.lock().unwrap().0.get(at).cloned().ok_or_else(|| tr!("文件不存在"))?;
    std::fs::read(path).map(Response::new).map_err(|e| for_user(&tr!("读取文件"), &e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_s_file_is_known_among_what_the_app_is_started_with() {
        let cwd = std::env::temp_dir();
        let there = |args: &[&str]| among(args.iter().copied(), &cwd);
        assert_eq!(there(&["app", "--hidden", "nexttodo://task/1", "说明.txt"]), Vec::<PathBuf>::new());
        let full = cwd.join("回归 测试.NextTodo");
        assert_eq!(there(&["app", full.to_str().unwrap()]), [full.as_path()]);
        assert_eq!(there(&["app", "回归 测试.NextTodo"]), [full.as_path()]);
        assert_eq!(there(&["app", Url::from_file_path(&full).unwrap().as_str()]), [full.as_path()]);
    }
}
