//! Turning syncing through a drive on and off in the settings (docs/local/drive.md#开启, #停止), and
//! resuming it as the app starts.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use axum::extract::rejection::QueryRejection;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use super::commit::Commit;
use super::encrypted::Keyring;
use super::encryption::{self, Encryption};
use super::place::{POINTER, Place};
use super::remote::{Created, Failed, Remote};
#[cfg(not(target_family = "wasm"))]
use super::s3::S3;
#[cfg(not(target_family = "wasm"))]
use super::webdav::WebDav;
use super::worker::{self, read_ahead};
use super::{AHEAD, Drive, Left, Reached, Status, Synced, Trouble, WAIT, dropped, snapshot, unsent};
use crate::auth::Auth;
use crate::crypto::DataKey;
use crate::error::{ApiError, Json};
use crate::{AppState, Db, backup, store};
use nexttodo_core::tr;

/// Where the drive's settings are kept, in the data directory: not in the database, so that
/// backups, snapshots and the drive never have them.
const CONFIG: &str = "sync.json";
/// Where they stay once syncing has stopped, for turning it on again with (docs/local/drive.md#留下的账号).
const LEFT: &str = "sync-off.json";
/// How this version of the app keeps them, and the newest it reads (docs/local.md#格式版本).
const CONFIG_FORMAT: i64 = 1;

/// What `CONFIG` holds, and `LEFT`.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Kept {
    format: i64,
    pub drive: Config,
    /// Whether it syncs by itself, rather than only when asked (docs/local/drive.md#自动同步).
    #[serde(default = "yes")]
    pub auto: bool,
    /// What generations are encrypted with, those this device has the key of (docs/local/drive.md#加密).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub keys: BTreeMap<String, DataKey>,
    /// The generation this device is making, till it is made.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub making: Option<Making>,
    /// The generations no device needs any more, each with when it is to be cleared from the drive.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub unneeded: BTreeMap<String, i64>,
}

fn yes() -> bool {
    true
}

/// A generation being made: a history's first, as syncing is turned on, or one to move the history to (docs/local/drive.md#换一代).
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Making {
    pub place: Place,
    /// Its key as the drive is to have it, where it is encrypted: kept as one with it, lest it go without, or with another's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ring: Option<Keyring>,
}

/// How long a generation the history has left stays, for devices still reading it to come to its end: they go on in the next one as they
/// are then, rather than read that anew.
pub(super) const UNNEEDED_MS: i64 = 10 * 60 * 1000;

/// Just the format of a file, read first: in a newer one, the rest may be anything.
#[derive(Deserialize)]
struct Format {
    format: i64,
}

impl Kept {
    fn new(drive: Config, reached: &Reached) -> Kept {
        let keys = reached.key.iter().map(|key| (reached.generation.clone(), key.clone())).collect();
        Kept { format: CONFIG_FORMAT, drive, auto: true, keys, making: None, unneeded: BTreeMap::new() }
    }

    /// Where this device is moving the history to, while it is.
    pub(super) fn moving(&self) -> Option<&Place> {
        self.making.as_ref().map(|making| &making.place).filter(|place| !place.from.is_empty())
    }

    /// Leaves the generation being made, or any made already, as it is: to be cleared by `until`.
    pub(super) fn give_up(&mut self, until: i64) {
        self.unneeded.extend(self.making.take().map(|making| (making.place.id, until)));
    }

    /// What `file` in `dir` holds. One a newer version of the app kept is not read, and stays as it is.
    fn load(dir: &Path, file: &str) -> anyhow::Result<Option<Kept>> {
        let bytes = match std::fs::read(dir.join(file)) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        if serde_json::from_slice::<Format>(&bytes)?.format > CONFIG_FORMAT {
            return Err(crate::db::Newer.into());
        }
        Ok(Some(serde_json::from_slice(&bytes)?))
    }

    /// Keeps it in `dir`, readable by the user alone, in place of what was there in one step; and of what was left of it.
    fn save(&self, dir: &Path) -> std::io::Result<()> {
        let part = dir.join(format!("{CONFIG}.part"));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&part)?;
        std::io::Write::write_all(&mut file, &serde_json::to_vec(self).expect("JSON"))?;
        file.sync_all()?;
        std::fs::rename(&part, dir.join(CONFIG))?;
        gone(std::fs::remove_file(dir.join(LEFT)))
    }
}

/// Whether what was to go did: it may not have been there.
fn gone(went: std::io::Result<()>) -> std::io::Result<()> {
    went.or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) })
}

/// What the drive's settings in `dir` are, while there are any.
pub(super) fn kept(dir: &Path) -> anyhow::Result<Option<Kept>> {
    Kept::load(dir, CONFIG)
}

/// What they were when syncing last stopped; one a newer version of the app kept is as good as none.
fn left(dir: &Path) -> anyhow::Result<Option<Kept>> {
    match Kept::load(dir, LEFT) {
        Err(e) if e.is::<crate::db::Newer>() => Ok(None),
        left => left,
    }
}

/// What `generation` is encrypted with, if this device has it.
pub(super) fn key(dir: &Path, generation: &str) -> anyhow::Result<Option<DataKey>> {
    Ok(kept(dir)?.and_then(|mut k| k.keys.remove(generation)))
}

/// Changes what is kept in `dir`, one change after another: the settings make some, and the sync task.
pub(super) fn amend(dir: &Path, change: impl FnOnce(&mut Kept)) -> anyhow::Result<()> {
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(PoisonError::into_inner);
    let Some(mut kept) = kept(dir)? else { return Ok(()) };
    change(&mut kept);
    Ok(kept.save(dir)?)
}

/// How to reach the drive, as the user set it up.
#[derive(Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
#[ts(export, rename = "DriveConfig")]
pub enum Config {
    Webdav {
        url: String,
        user: String,
        password: String,
        folder: String,
    },
    S3 {
        endpoint: String,
        region: String,
        bucket: String,
        access_key: String,
        secret_key: String,
        /// The bucket in the path, as self-hosted stores such as MinIO have it, rather than in the
        /// host.
        path_style: bool,
        folder: String,
    },
}

/// The drive's settings as shown: without the password or the secret key.
#[derive(Serialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[ts(export, rename = "DriveConfigView")]
pub enum View {
    Webdav { url: String, user: String, folder: String },
    S3 { endpoint: String, region: String, bucket: String, access_key: String, path_style: bool, folder: String },
}

impl Config {
    /// With the password, or secret key, `kept` has, where none is given: only for the same account at the same address, as given another
    /// this device would send it there (docs/local/drive.md#修改账号).
    pub(crate) fn completed(mut self, kept: Option<&Config>) -> Result<Config, ApiError> {
        let at_same = |a: &str, b: &str| a.trim().trim_end_matches('/') == b.trim().trim_end_matches('/');
        let (secret, had, account, ours, (field, changed)) = match (&mut self, kept) {
            (Config::Webdav { url, user, password, .. }, Some(Config::Webdav { url: at, user: of, password: had, .. })) => {
                let ours = at_same(url, at) && user.trim() == of.trim();
                (password, had, &*user, ours, ("password", tr!("地址或用户名已更改，请重新填写密码")))
            }
            (
                Config::S3 { endpoint, access_key, secret_key, .. },
                Some(Config::S3 { endpoint: at, access_key: of, secret_key: had, .. }),
            ) => {
                let ours = at_same(endpoint, at) && access_key.trim() == of.trim();
                let changed = tr!("接口地址或 Access Key ID 已更改，请重新填写 Secret Access Key");
                (secret_key, had, &*access_key, ours, ("secret_key", changed))
            }
            _ => return Ok(self),
        };
        if secret.is_empty() && !had.is_empty() {
            if ours {
                secret.clone_from(had);
            } else if !account.trim().is_empty() {
                return Err(ApiError::invalid(changed, Some(field.into())));
            }
        }
        Ok(self)
    }

    /// Pages can't reach the drives (docs/local/web.md#不做).
    #[cfg(target_family = "wasm")]
    pub(crate) fn remote(&self) -> Result<Arc<dyn Remote>, ApiError> {
        Err(ApiError::invalid(tr!("网页端无法借网盘同步"), None))
    }

    #[cfg(not(target_family = "wasm"))]
    pub(crate) fn remote(&self) -> Result<Arc<dyn Remote>, ApiError> {
        let invalid = |m: String, field: &str| ApiError::invalid(m, Some(field.into()));
        let folder = match self {
            Config::Webdav { folder, .. } | Config::S3 { folder, .. } => folder,
        };
        if folder.split('/').all(str::is_empty) || folder.split('/').any(|p| p == "." || p == "..") {
            return Err(invalid(tr!("请填写网盘中的文件夹"), "folder"));
        }
        Ok(match self {
            Config::Webdav { url, user, password, folder } => {
                if !(url.starts_with("https://") || url.starts_with("http://")) {
                    return Err(invalid(tr!("地址须以 https:// 或 http:// 开头"), "url"));
                }
                Arc::new(WebDav::new(url.trim(), user.trim(), password, folder.trim()))
            }
            Config::S3 { endpoint, region, bucket, access_key, secret_key, path_style, folder } => {
                if bucket.trim().is_empty() {
                    return Err(invalid(tr!("请填写存储桶"), "bucket"));
                }
                let region = if region.trim().is_empty() { "us-east-1" } else { region.trim() };
                Arc::new(
                    S3::new(endpoint.trim(), region, bucket.trim(), access_key.trim(), secret_key.trim(), *path_style, folder.trim())
                        .map_err(|m| invalid(m, "endpoint"))?,
                )
            }
        })
    }

    pub(crate) fn view(&self) -> View {
        match self.clone() {
            Config::Webdav { url, user, folder, .. } => View::Webdav { url, user, folder },
            Config::S3 { endpoint, region, bucket, access_key, path_style, folder, .. } => {
                View::S3 { endpoint, region, bucket, access_key, path_style, folder }
            }
        }
    }
}

/// Syncing as it is, for the settings.
#[derive(Serialize, TS)]
#[ts(export, rename = "DriveSync")]
pub struct Shown {
    /// The drive it syncs through, while it does.
    drive: Option<View>,
    /// Whether it does by itself (docs/local/drive.md#自动同步).
    auto: bool,
    /// The drive it last did, while it doesn't: its password stays here too (docs/local/drive.md#留下的账号).
    saved: Option<View>,
    /// Since when what is in it is encrypted (docs/local/drive.md#加密), in milliseconds, if it is; and whether that is just being changed.
    encrypted: Option<i64>,
    moving: Option<Moving>,
    status: Option<Status>,
    /// Why syncing stopped by itself, if it did since the app started.
    stopped: Option<String>,
    /// How many changes made here are not in the drive yet, and how many files of attachments and plugins.
    unsent: usize,
    uploads: usize,
    /// How many changes made here came to nothing on what other devices changed, and the user was not told of yet: `POST /local/sync/dropped`
    /// gives them.
    dropped: usize,
}

/// How far this device has got with encrypting what is in the drive, or with the opposite.
#[derive(Serialize, TS)]
#[ts(export, rename = "DriveMoving")]
pub struct Moving {
    encrypted: bool,
    /// How many of its files of attachments and plugins are done, of how many.
    done: usize,
    files: usize,
}

pub async fn get(State(st): State<AppState>, auth: Auth) -> Result<Json<Shown>, ApiError> {
    auth.require_device()?;
    let dir = data_dir(&st)?;
    Ok(Json(shown(&st, &dir).await?))
}

#[derive(Deserialize)]
pub struct Asked {
    /// By the page, not by the user: it comes to nothing where only they have it sync (docs/local/drive.md#自动同步).
    #[serde(default)]
    auto: bool,
}

/// Syncs now, and says how it goes once it has, or is held up, or after `WAIT` (docs/local/drive.md#立即同步).
pub async fn sync_now(State(st): State<AppState>, auth: Auth, Query(asked): Query<Asked>) -> Result<Json<Shown>, ApiError> {
    auth.require_device()?;
    let dir = data_dir(&st)?;
    if let Some(drive) = st.drive.current().await
        && (drive.auto() || !asked.auto)
    {
        drive.sync(WAIT).await;
    }
    Ok(Json(shown(&st, &dir).await?))
}

async fn shown(st: &AppState, dir: &Path) -> Result<Shown, ApiError> {
    let syncing = st.drive.current().await;
    let auto = syncing.as_ref().is_none_or(|d| d.auto());
    let (kept, left) = if syncing.is_some() { (kept(dir), Ok(None)) } else { (Ok(None), left(dir)) };
    let (drive, to) = kept.map_err(internal)?.map(|k| (k.drive.view(), k.moving().map(|to| to.encrypted))).unzip();
    let saved = left.map_err(internal)?.map(|left| left.drive.view());
    let (waiting, dropped) = st.db.call(|c| Ok((Left::load(c)?, dropped::untold(c)?))).await?;
    let encrypted = syncing.as_ref().map(|d| d.reached()).filter(|here| here.key.is_some());
    let status = syncing.map(|d| d.status());
    let (done, files) = status.as_ref().map(|s: &Status| s.carried).unwrap_or_default();
    Ok(Shown {
        drive,
        auto,
        saved,
        encrypted: encrypted.and_then(|here| worker::named_at(&here.generation)),
        moving: to.flatten().map(|encrypted| Moving { encrypted, done, files }),
        status,
        stopped: st.drive.stopped(),
        unsent: waiting.changes,
        uploads: waiting.files,
        dropped,
    })
}

#[derive(Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, rename = "DriveTurnOn")]
pub struct TurnOn {
    pub(super) config: Config,
    /// Only looks whether it could be, and what the folder has.
    #[serde(default)]
    #[ts(optional, as = "Option<bool>")]
    pub(super) check: bool,
    /// When the folder has data: replace this device's with it. Without, that is asked first.
    #[serde(default)]
    pub(super) replace: bool,
    /// When it has none: encrypt what goes there (docs/local/drive.md#加密).
    #[serde(default)]
    #[ts(optional)]
    pub(super) encryption: Option<Encryption>,
    /// When what it has is encrypted: the password or the recovery code; or the key, as a device that has it shows it (`Invite`).
    #[serde(default)]
    #[ts(optional)]
    pub(super) password: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub(super) key: Option<String>,
}

/// Turns syncing on: on an empty folder with this device's data, which goes up as the sync task's
/// first job; on one with data, by replacing this device's with it as a restore does, for the app to
/// start again with.
pub async fn put(State(st): State<AppState>, auth: Auth, Json(on): Json<TurnOn>) -> Result<StatusCode, ApiError> {
    auth.require_device()?;
    let dir = data_dir(&st)?;
    let left = left(&dir).map_err(internal)?;
    let on = TurnOn { config: on.config.completed(left.as_ref().map(|left| &left.drive))?, ..on };
    let remote = on.config.remote()?;
    turn_on(&st, &dir, on, remote).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// `put`, with `plain` the drive `on` has.
pub(super) async fn turn_on(st: &AppState, dir: &Path, on: TurnOn, plain: Arc<dyn Remote>) -> Result<(), ApiError> {
    let _setting = st.drive.setting.lock().await;
    if st.drive.current().await.is_some() {
        return Err(ApiError::conflict(tr!("借网盘同步已开启，请先停止")));
    }
    let TurnOn { config, check, replace, encryption, password, key } = on;
    let left = left(dir).map_err(internal)?;
    let probed = plain.clone();
    let found = crate::spawn_blocking(move || -> Result<_, ApiError> {
        Ok(match probe(probed.as_ref())? {
            None if check => return Ok(None),
            None => {
                let ring = encryption.map(|by| Ok::<_, ApiError>(Keyring::new(by.secrets()?))).transpose()?;
                let (key, place) = (ring.as_ref().map(|ring| ring.key.clone()), Place::first(Uuid::now_v7().to_string(), ring.is_some()));
                Some((place.clone(), key, Some(Making { place, ring })))
            }
            Some(place) => {
                let known = left.and_then(|mut left| left.keys.remove(&place.id)).filter(|_| key.is_none() && password.is_none());
                let open = || known.map_or_else(|| encryption::opened(probed.as_ref(), &place.id, key, password), Ok);
                let key = if place.encrypted { Some(open()?) } else { None };
                Some((place, key, None))
            }
        })
    });
    let Some((place, key, making)) = found.await.expect("probing panicked")? else { return Ok(()) };
    let reached = Reached { plain, generation: place.id.clone(), key };
    if making.is_some() {
        Kept { making, ..Kept::new(config, &reached) }.save(dir)?;
        return Drive::enable(st, dir.to_owned(), reached).await.map_err(internal);
    }
    if check || !replace {
        return Err(ApiError::drive_has_data());
    }
    join(dir, place, reached, config).await
}

#[derive(Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, rename = "DriveChange")]
pub struct Change {
    #[serde(default)]
    #[ts(optional)]
    config: Option<Config>,
    #[serde(default)]
    #[ts(optional)]
    auto: Option<bool>,
}

/// Syncs on through the same folder reached another way: with another password, key or address (docs/local/drive.md#修改账号); or from now
/// on by itself, or only when asked (docs/local/drive.md#自动同步).
pub async fn patch(State(st): State<AppState>, auth: Auth, Json(to): Json<Change>) -> Result<StatusCode, ApiError> {
    auth.require_device()?;
    let dir = data_dir(&st)?;
    if let Some(config) = to.config {
        let config = config.completed(kept(&dir).map_err(internal)?.as_ref().map(|kept| &kept.drive))?;
        let remote = config.remote()?;
        change(&st, &dir, config, remote).await?;
    }
    if let Some(auto) = to.auto {
        let _setting = st.drive.setting.lock().await;
        let drive = st.drive.current().await.ok_or_else(not_on)?;
        amend(&dir, |kept| kept.auto = auto).map_err(internal)?;
        drive.set_auto(auto);
    }
    Ok(StatusCode::NO_CONTENT)
}

pub(super) fn not_on() -> ApiError {
    ApiError::conflict(tr!("借网盘同步未开启"))
}

/// `patch`, with `remote` the drive `config` is.
pub(super) async fn change(st: &AppState, dir: &Path, config: Config, remote: Arc<dyn Remote>) -> Result<(), ApiError> {
    let _setting = st.drive.setting.lock().await;
    let drive = st.drive.current().await.ok_or_else(not_on)?;
    // Its generation is in `sync_state` once it is made.
    if drive.status().enabling {
        return Err(ApiError::conflict(tr!("正在开启同步，请开启后再修改")));
    }
    let ours: String = st.db.call(|c| Ok(c.query_row("SELECT generation FROM sync_state", [], |r| r.get(0))?)).await?;
    let probed = remote.clone();
    // Read before the checks write anything: a folder mistyped is not made.
    let same = crate::spawn_blocking(move || -> Result<bool, ApiError> {
        let Some(bytes) = probed.get(POINTER).map_err(failed)? else { return Ok(false) };
        let place = Place::read(&bytes).map_err(|t| ApiError::invalid(t.message(), None))?;
        // Or where it went on, which this device has yet to follow.
        if place.id != ours && !place.from.contains(&ours) {
            return Ok(false);
        }
        probe(probed.as_ref()).map(|_| true)
    })
    .await
    .expect("probing panicked")?;
    if !same {
        return Err(ApiError::invalid(
            tr!("该文件夹中不是正在同步的数据。请检查地址和文件夹；要换用其中的数据，请先停止同步，再重新开启。"),
            Some("folder".into()),
        ));
    }
    // Stopped by itself meanwhile, its folder taken by another device's data say.
    if !st.drive.current().await.is_some_and(|d| Arc::ptr_eq(&d, &drive)) {
        return Err(ApiError::conflict(tr!("借网盘同步已停止")));
    }
    amend(dir, |kept| kept.drive = config).map_err(internal)?;
    drive.reach(remote);
    Ok(())
}

#[derive(Deserialize)]
pub struct Stop {
    /// Stop even when what was made here can't be written into the drive now, or files of attachments in use can't be downloaded.
    #[serde(default)]
    force: bool,
}

/// Stops syncing: the data here stays, with what was made here written into the drive and the files of the attachments in use
/// downloaded first, and the drive's as it is (docs/local/drive.md#停止). Until the sync task has ended and the drive is
/// forgotten, changes wait, so that none is made here as the task still writes, or kept here only
/// while the next start syncs again.
pub async fn delete(State(st): State<AppState>, auth: Auth, query: Result<Query<Stop>, QueryRejection>) -> Result<StatusCode, ApiError> {
    auth.require_device()?;
    let Query(Stop { force }) = query.map_err(|e| ApiError::invalid(e.body_text(), Some("force".into())))?;
    let dir = data_dir(&st)?;
    let _setting = st.drive.setting.lock().await;
    if let Some(drive) = st.drive.current().await {
        // Offline, say, it says so before anything is stopped.
        if !force {
            if !matches!(drive.sync(WAIT).await, Synced::Stopped) {
                let left = st.db.call(|c| Ok(Left::load(c)?)).await?;
                if !left.none() {
                    return Err(ApiError::not_in_drive(&left.said()));
                }
            }
            download(&st).await?;
        }
        crate::ai::end_rounds(&st, &drive).await;
        drive.stop().await;
        // Those read in meanwhile: nothing changes which are in use now.
        if !force && let Err(e) = download(&st).await {
            // Its rounds ended as it stopped, and their failures may not be in: those, and not the
            // rounds begun once it syncs again.
            let ended = crate::ai::own_rounds(&st).await?;
            // Syncs on as before, through the same drive.
            Drive::start(&st, dir.clone(), drive.reached().plain).await.map_err(internal)?;
            if let Some(drive) = st.drive.current().await {
                crate::ai::cut_rounds(&st, &drive, ended, crate::ai::stopped());
            }
            return Err(e);
        }
    }
    forget(&st.db, &dir, st.clock.now()).await?;
    st.files.set_origin(None);
    st.drive.turn_off(None).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Brings here the files still of use that are only in the drive yet: those of deleted attachments
/// too, which undoing brings back.
async fn download(st: &AppState) -> Result<(), ApiError> {
    let kept = st.db.call(|c| Ok(store::kept_files(c)?)).await?;
    let files = st.files.clone();
    let fetched =
        crate::spawn_blocking(move || kept.into_iter().try_for_each(|(id, size)| files.fetch(id, size))).await.expect("fetching panicked");
    fetched.map_err(|e| {
        tracing::warn!("downloading the files in use before syncing stops: {e}");
        ApiError::files_not_here()
    })
}

/// Syncs again as the app did when it last ran, if it did: before any request, so that every change
/// goes through the drive.
#[cfg(not(target_family = "wasm"))]
pub(crate) async fn resume(st: &AppState, dir: &Path) -> anyhow::Result<()> {
    let Some(kept) = kept(dir)? else { return Ok(()) };
    let synced: bool = st.db.call(|c| Ok(c.query_row("SELECT EXISTS (SELECT 1 FROM sync_state)", [], |r| r.get(0))?)).await?;
    if !synced {
        // Turned on, and stopped before its first generation was made; or forgotten, and stopped
        // before the settings went.
        return Ok(forget(&st.db, dir, st.clock.now()).await?);
    }
    Drive::start(st, dir.to_owned(), kept.drive.remote()?).await
}

/// Forgets the drive: this device's place in its history, then its settings, put aside, which `resume` goes on
/// with should it stop in between.
pub(crate) async fn forget(db: &Db, dir: &Path, now: i64) -> Result<(), ApiError> {
    db.call(move |c| {
        unsent::out(c, now)?;
        // The AI settings synced through it with them (docs/ai.md#保存位置和安全): the drive keeps them.
        Ok(c.execute_batch("DELETE FROM ai_configs;")?)
    })
    .await?;
    Ok(gone(std::fs::rename(dir.join(CONFIG), dir.join(LEFT)))?)
}

/// Forgets the settings put aside too.
pub async fn delete_left(State(st): State<AppState>, auth: Auth) -> Result<StatusCode, ApiError> {
    auth.require_device()?;
    let dir = data_dir(&st)?;
    gone(std::fs::remove_file(dir.join(LEFT)))?;
    Ok(StatusCode::NO_CONTENT)
}

/// Whether syncing through a drive is set up in data directory `dir`.
pub(crate) fn configured(dir: &Path) -> bool {
    dir.join(CONFIG).exists()
}

pub(super) fn data_dir(st: &AppState) -> Result<PathBuf, ApiError> {
    st.local.clone().ok_or_else(|| ApiError::not_found(tr!("接口不存在")))
}

pub(super) fn internal(e: anyhow::Error) -> ApiError {
    tracing::error!("drive setup: {e:#}");
    ApiError::internal()
}

pub(super) fn failed(f: Failed) -> ApiError {
    ApiError::unavailable(f.message())
}

/// Checks that `remote` can be synced through, writing where nothing is only (docs/local/drive.md#开启),
/// and reads what `nexttodo.json` says, if it is there. Without it, the folder is to be NextTodo's
/// alone: what is cleared there later goes by name.
pub(super) fn probe(r: &dyn Remote) -> Result<Option<Place>, ApiError> {
    r.mkdir("").map_err(failed)?;
    r.mkdir("tmp").map_err(failed)?;
    let path = format!("tmp/{}", Uuid::now_v7());
    let written = (r.create(&path, b"1").map_err(failed)?, r.create(&path, b"2").map_err(failed)?);
    // What is left is cleared with `tmp/`.
    let _ = r.delete(&path);
    if written != (Created::Written, Created::Exists) {
        return Err(ApiError::invalid(tr!("该网盘无法用于同步：同时写入时会互相覆盖"), None));
    }
    let Some(bytes) = r.get(POINTER).map_err(failed)? else {
        // What NextTodo leaves in a folder of its own: `tmp/`, and generations made halfway.
        if r.list("").map_err(failed)?.iter().any(|name| name != "tmp" && !worker::generation(name)) {
            return Err(ApiError::invalid(tr!("该文件夹中有其他文件，请更换为空文件夹或新的文件夹名"), Some("folder".into())));
        }
        return Ok(None);
    };
    Place::read(&bytes).map(Some).map_err(|t| ApiError::invalid(t.message(), None))
}

/// Prepares the drive's data to replace this device's, as a restore does, made the local user's with a new epoch. The app starts again
/// with it, and syncs.
async fn join(dir: &Path, place: Place, reached: Reached, config: Config) -> Result<(), ApiError> {
    let (remote, g) = (reached.remote(), place.id.clone());
    let there = crate::spawn_blocking(move || read_all(remote.as_ref(), &g)).await.expect("downloading panicked").map_err(|t| match t {
        Trouble::Drive(f) => failed(f),
        Trouble::Broken => ApiError::unavailable(Trouble::Broken.message()),
        t => ApiError::invalid(t.message(), None),
    })?;
    let to = dir.to_owned();
    let number = crate::spawn_blocking(move || {
        let mut number = 0;
        backup::prepared(&to, |part| {
            number = put_together(&part.join(backup::DB_FILE), &place, there)?;
            Ok(())
        })?;
        Kept::new(config, &reached).save(&to)?;
        backup::commit(&to)?;
        Ok::<_, anyhow::Error>(number)
    })
    .await
    .expect("joining panicked")
    .map_err(|e| ApiError::invalid(crate::error::for_user(&tr!("加入同步"), e.as_ref()), None))?;
    tracing::info!(number, "joined a drive");
    Ok(())
}

/// The data in the drive: its latest snapshot, at commit `number`, and the commits after it.
pub(super) struct There {
    number: i64,
    snapshot: Vec<u8>,
    commits: Vec<Commit>,
}

/// Reads all the data of generation `g`.
pub(super) fn read_all(r: &dyn Remote, g: &str) -> Result<There, Trouble> {
    let incomplete = || Trouble::Unreadable(tr!("缺少快照"));
    let listed = r.list(&format!("{g}/snapshots"))?;
    let mut number = *snapshot::numbers(&listed).last().ok_or_else(incomplete)?;
    let mut file = format!("{number}.db.gz");
    // One kept for a commit that can't be read is of use here just the same (docs/local/drive.md#坏了的提交).
    if let Some(later) = snapshot::past(&listed, number + 1) {
        (number, file) = later;
    }
    let snapshot = r.get(&format!("{g}/snapshots/{file}"))?.ok_or_else(incomplete)?;
    let mut commits = Vec::new();
    loop {
        let next = number + 1 + i64::try_from(commits.len()).expect("few");
        let read = read_ahead(r, g, next, AHEAD).into_iter().map_while(Result::transpose).collect::<Result<Vec<_>, _>>()?;
        let all = read.len() == AHEAD;
        for (n, body) in (next..).zip(read) {
            commits.push(match worker::parse(&body) {
                // Another device has what the one that can't be read did (docs/local/drive.md#坏了的提交).
                Err(Trouble::Unreadable(why)) => {
                    tracing::error!(number = n, "a commit in the drive can't be read: {why}");
                    r.create(&format!("{g}/snapshots/{}", snapshot::wanted(n)), b"{}")?;
                    return Err(Trouble::Broken);
                }
                commit => commit?,
            });
        }
        if !all {
            return Ok(There { number, snapshot, commits });
        }
    }
}

/// Makes what is `there` a database at `path`, the local user's, in place in the history at `place`: the number of its last commit.
pub(super) fn put_together(path: &Path, place: &Place, there: There) -> anyhow::Result<i64> {
    let There { number, snapshot, commits } = there;
    snapshot::unpack(&snapshot, path)?;
    backup::convert(path, None)?;
    let mut c = Connection::open(path)?;
    c.pragma_update(None, "foreign_keys", true)?;
    // As each change was read in here, for the local user: the snapshot doesn't have it.
    c.execute("INSERT INTO deliveries (user_id, seq, effects) SELECT owner_id, seq, NULL FROM mutations WHERE packed IS NOT NULL", [])?;
    begin(&c, place, number, true)?;
    let last = number + i64::try_from(commits.len())?;
    unsent::read_in(&mut c, &commits, last)?;
    Ok(last)
}

/// This device is after commit `applied` of the history at `place`; `made` once that generation is in the drive whole.
pub(super) fn begin(c: &Connection, place: &Place, applied: i64, made: bool) -> rusqlite::Result<()> {
    c.execute(
        "INSERT INTO sync_state (id, generation, place, applied, device, made) VALUES (1, ?1, ?2, ?3, ?4, ?5)",
        params![place.id, place.json(), applied, Uuid::now_v7().to_string(), made],
    )?;
    Ok(())
}
