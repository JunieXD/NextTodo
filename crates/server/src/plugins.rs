//! Plugins' packages (docs/design/plugins.md#安装和更新): checked as they are installed, and kept with their
//! files stored as they are, for devices to read without unpacking anything.

use std::collections::BTreeSet;
use std::io::{Cursor, Read, Write};

use axum::Json;
use axum::extract::State;
use nexttodo_core::model::{FileId, FileSize, MAX_FILE_SIZE, Manifest, Package, PackagePath, PluginId};
use nexttodo_core::tr;
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::AppState;
use crate::auth::Auth;
use crate::drive::Route;
use crate::error::ApiError;
use crate::store::{self, StoredFile};

/// The most files a package may have.
const MAX_FILES: usize = 1000;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Checking {
    /// The package as uploaded, a zip file.
    file: FileId,
}

/// A package checked, as `plugin.install` takes it.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct CheckedPackage {
    plugin: PluginId,
    manifest: Manifest,
    /// The package kept as installed: another file than the one uploaded.
    file: FileId,
    size: FileSize,
}

/// Checks the package the user uploaded and keeps it as installed, not in use until `plugin.install` takes
/// it; one from a file is known by its English name, or else its other.
pub async fn check(State(st): State<AppState>, auth: Auth, Json(asked): Json<Checking>) -> Result<Json<CheckedPackage>, ApiError> {
    auth.require_write()?;
    let missing = || ApiError::not_found(tr!("插件包不存在，请重新上传"));
    let (user, from) = (auth.user_id.clone(), asked.file);
    let uploaded = st.db.call(move |c| Ok(store::load_file(c, from)?)).await?.filter(|f| f.owner == user).ok_or_else(missing)?;
    let files = st.files.clone();
    let (manifest, kept) = crate::spawn_blocking(move || -> Result<_, ApiError> {
        let zip = files.read(from, uploaded.size)?;
        repack(&zip).map_err(|m| ApiError::invalid(m, Some("file".into())))
    })
    .await
    .expect("checking a package panicked")?;
    let size = FileSize::try_from(u32::try_from(kept.len()).unwrap_or(u32::MAX)).map_err(|m| ApiError::invalid(m, None))?;
    let plugin = manifest.file_plugin();
    let file = FileId(Uuid::now_v7());
    let staged = matches!(st.drive.route().await, Route::Drive(_));
    let (files, now, user) = (st.files.clone(), st.clock.now(), auth.user_id);
    st.db
        .call(move |c| {
            let tx = c.transaction()?;
            store::insert_file(&tx, file, &StoredFile { owner: user, media_type: Package::media_type(), size }, now, staged)?;
            files.write(file, &kept)?;
            tx.commit()?;
            Ok(())
        })
        .await?;
    tracing::info!(%file, plugin = plugin.as_str(), "plugin package checked");
    Ok(Json(CheckedPackage { plugin, manifest, file, size }))
}

/// `zip`'s `plugin.json`, and the package with its files stored as they are, or what is wrong with it: not a
/// zip, too big, a path out of it, `plugin.json` missing or not so, a file it names missing.
pub fn repack(zip: &[u8]) -> Result<(Manifest, Vec<u8>), String> {
    let unreadable = |e: zip::result::ZipError| tr!("插件包不是有效的 zip 文件：{{e}}", e = e.to_string());
    let mut archive = ZipArchive::new(Cursor::new(zip)).map_err(unreadable)?;
    if archive.len() > MAX_FILES {
        return Err(tr!("插件包最多 {{count}} 个文件", count = MAX_FILES));
    }
    let mut out = ZipWriter::new(Cursor::new(Vec::new()));
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let (mut names, mut manifest, mut total) = (BTreeSet::new(), None, 0_u64);
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(unreadable)?;
        if entry.is_dir() {
            continue;
        }
        let raw = entry.name().map_err(unreadable)?.into_owned();
        let name = PackagePath::try_from(raw.clone()).map_err(|m| format!("{raw}：{m}"))?;
        total += entry.size();
        if total > u64::from(MAX_FILE_SIZE) {
            return Err(tr!("插件包解开后不能超过 20 MB"));
        }
        let size = entry.size();
        let mut bytes = Vec::with_capacity(usize::try_from(size).unwrap_or(0));
        // Its size as said, which a broken or crafted package may not keep to.
        entry.by_ref().take(size + 1).read_to_end(&mut bytes).map_err(|e| tr!("插件包读取失败：{{e}}", e = e.to_string()))?;
        if bytes.len() as u64 != size {
            return Err(tr!("插件包读取失败：{{e}}", e = name.as_str()));
        }
        if name.as_str() == "plugin.json" {
            manifest =
                Some(serde_json::from_slice::<Manifest>(&bytes).map_err(|e| tr!("plugin.json 不符合要求：{{e}}", e = e.to_string()))?);
        }
        out.start_file(name.as_str(), stored).map_err(unreadable)?;
        out.write_all(&bytes).map_err(|e| e.to_string())?;
        names.insert(name);
    }
    let manifest = manifest.ok_or_else(|| tr!("插件包的根目录里没有 plugin.json"))?;
    if let Some(missing) = manifest.files().find(|f| !names.contains(*f)) {
        return Err(tr!("plugin.json 写的 {{file}} 不在插件包里", file = missing.as_str()));
    }
    Ok((manifest, out.finish().map_err(unreadable)?.into_inner()))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A zip of `files`, compressed.
    pub(crate) fn zipped(files: &[(&str, &str)]) -> Vec<u8> {
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in files {
            z.start_file(*name, SimpleFileOptions::default().compression_method(CompressionMethod::Deflated)).unwrap();
            z.write_all(text.as_bytes()).unwrap();
        }
        z.finish().unwrap().into_inner()
    }

    pub(crate) const MANIFEST: &str = r#"{"name":{"en":"Habit Tracker!"},"description":{"en":"Weekly habits"},"author":{"name":"A"},
        "version":"1.0.0","api":"1.0","categories":["habit"],"icon":"icon.svg","screens":["phone"],
        "pages":[{"id":"week","title":{"en":"Habits"},"icon":"icon.svg","file":"pages/week.html"}]}"#;

    #[test]
    fn keeps_a_package_with_its_files_stored_as_they_are() {
        let zip = zipped(&[("plugin.json", MANIFEST), ("icon.svg", "<svg/>"), ("pages/week.html", "<p>hi</p>")]);
        let (manifest, kept) = repack(&zip).unwrap();
        assert_eq!(manifest.file_plugin().as_str(), "file/habit-tracker");
        let mut kept = ZipArchive::new(Cursor::new(kept)).unwrap();
        let page = kept.by_name("pages/week.html").unwrap();
        assert_eq!((page.compression(), page.size()), (CompressionMethod::Stored, 9));
    }

    #[test]
    fn turns_down_a_package_it_cannot_install() {
        assert!(repack(b"not a zip").is_err());
        assert!(repack(&zipped(&[("icon.svg", "<svg/>")])).unwrap_err().contains("plugin.json"));
        assert!(repack(&zipped(&[("plugin.json", MANIFEST), ("icon.svg", "<svg/>")])).unwrap_err().contains("pages/week.html"));
        assert!(repack(&zipped(&[("plugin.json", MANIFEST), ("../icon.svg", "<svg/>")])).is_err());
        assert!(repack(&zipped(&[("plugin.json", "{}")])).unwrap_err().contains("plugin.json"));
    }
}
