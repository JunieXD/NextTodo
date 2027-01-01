//! Encryption of what is in the drive, turned on and off in the settings, and what opens it (docs/local/drive.md#加密).

use std::path::PathBuf;
use std::sync::Arc;

#[cfg(not(target_family = "wasm"))]
use axum::Extension;
use axum::extract::State;
use axum::http::StatusCode;
use nexttodo_core::tr;
use serde::Deserialize;
use ts_rs::TS;
use uuid::Uuid;

use super::Drive;
use super::encrypted::{KEYS, Keyring};
use super::place::{POINTER, Place};
use super::remote::Remote;
use super::setup::{Kept, Making, UNNEEDED_MS, amend, data_dir, failed, internal, kept};
use crate::AppState;
use crate::auth::{Auth, typed_code};
use crate::crypto::{By, CODE, DataKey, Wrapped};
use crate::error::{ApiError, Json};
#[cfg(not(target_family = "wasm"))]
use crate::ws::Port;

/// The least characters a password has: whoever has the drive can try as many as they like.
const SHORTEST: usize = 8;

/// What is to open the drive's data, either of the two.
#[derive(Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, rename = "DriveEncryption")]
pub struct Encryption {
    pub(super) password: String,
    /// The recovery code, which the page made and had the user keep.
    pub(super) recovery: String,
}

impl Encryption {
    /// The two, should they do.
    pub(crate) fn secrets(&self) -> Result<[(By, String); 2], ApiError> {
        Ok([password(&self.password)?, recovery(&self.recovery)?])
    }
}

fn password(password: &str) -> Result<(By, String), ApiError> {
    if password.chars().count() < SHORTEST {
        return Err(ApiError::invalid(tr!("密码至少 {{count}} 位", count = SHORTEST), Some("password".into())));
    }
    Ok((By::Password, password.to_owned()))
}

fn recovery(code: &str) -> Result<(By, String), ApiError> {
    let code = typed_code(code);
    if code.len() != CODE {
        return Err(ApiError::invalid(tr!("恢复码无效"), Some("recovery".into())));
    }
    Ok((By::Recovery, code))
}

fn wrap(r: &dyn Remote, generation: &str, key: &DataKey, (by, secret): (By, String)) -> Result<(), ApiError> {
    let path = format!("{generation}/{KEYS}/{}.json", Uuid::now_v7());
    r.create(&path, &serde_json::to_vec(&Wrapped::new(key, by, &secret)).expect("plain data")).map_err(failed)?;
    Ok(())
}

/// The key of `generation` as it is wrapped in the drive, by the paths of these files.
fn wrapped(r: &dyn Remote, generation: &str) -> Result<Vec<(String, Wrapped)>, ApiError> {
    let dir = format!("{generation}/{KEYS}");
    let mut found = Vec::new();
    for name in r.list(&dir).map_err(failed)? {
        let path = format!("{dir}/{name}");
        let there = r.get(&path).map_err(failed)?;
        // One cut short in the drive opens nothing.
        found.extend(there.and_then(|bytes| Some((path, serde_json::from_slice(&bytes).ok()?))));
    }
    Ok(found)
}

/// The key of encrypted `generation`: `key` as another device showed it, or as `secret`, the password or the recovery code, opens it there.
pub(super) fn opened(r: &dyn Remote, generation: &str, key: Option<String>, secret: Option<String>) -> Result<DataKey, ApiError> {
    if let Some(key) = key {
        return DataKey::try_from(key).map_err(|_| ApiError::invalid(tr!("二维码无效，请重新生成"), None));
    }
    let secret = secret.ok_or_else(ApiError::drive_encrypted)?;
    let wrong = || ApiError::invalid(tr!("密码或恢复码错误"), Some("password".into()));
    Wrapped::any(wrapped(r, generation)?.into_iter().map(|(_, w)| w), &secret).ok_or_else(wrong)
}

/// The data directory and the drive it syncs through, for a page of the user's to change how.
async fn syncing(st: &AppState, auth: &Auth) -> Result<(PathBuf, Arc<Drive>), ApiError> {
    auth.require_device()?;
    let dir = data_dir(st)?;
    let drive = st.drive.current().await.ok_or_else(|| ApiError::conflict(tr!("借网盘同步未开启")))?;
    Ok((dir, drive))
}

/// Encrypts what is in the drive from now on.
pub async fn put(State(st): State<AppState>, auth: Auth, Json(by): Json<Encryption>) -> Result<StatusCode, ApiError> {
    begin(&st, &auth, Some(by)).await
}

/// No longer.
pub async fn delete(State(st): State<AppState>, auth: Auth) -> Result<StatusCode, ApiError> {
    begin(&st, &auth, None).await
}

/// Has the sync task move the history to a new generation (docs/local/drive.md#换一代), encrypted, which `by` opens, or not at all: once it
/// reaches the drive, and finds the history where this device has it.
async fn begin(st: &AppState, auth: &Auth, by: Option<Encryption>) -> Result<StatusCode, ApiError> {
    let _setting = st.drive.setting.lock().await;
    let (dir, drive) = syncing(st, auth).await?;
    let reached = drive.reached();
    if kept(&dir).map_err(internal)?.is_some_and(|k| k.making.is_some()) {
        return Err(ApiError::conflict(tr!("正在处理网盘中的数据，请完成后重试")));
    }
    if reached.key.is_some() == by.is_some() {
        return Err(ApiError::conflict(if by.is_some() { tr!("网盘中的数据已加密") } else { tr!("网盘中的数据未加密") }));
    }
    let [here, _] = st.db.call(|c| Ok(Place::kept(c)?)).await?;
    let here = here.unwrap_or_else(|| Place::first(reached.generation.clone(), false));
    let making = crate::spawn_blocking(move || {
        let ring = by.map(|by| Ok::<_, ApiError>(Keyring::new(by.secrets()?))).transpose()?;
        Ok::<_, ApiError>(Making { place: here.next(&reached, ring.is_some()), ring })
    });
    let making = making.await.expect("making a key panicked")?;
    amend(&dir, |kept| {
        kept.keys.extend(making.ring.as_ref().map(|ring| (making.place.id.clone(), ring.key.clone())));
        kept.making = Some(making);
    })
    .map_err(internal)?;
    drive.pull();
    Ok(StatusCode::NO_CONTENT)
}

/// The history stays where it is, unless it has moved by now.
pub async fn stay(State(st): State<AppState>, auth: Auth) -> Result<StatusCode, ApiError> {
    let _setting = st.drive.setting.lock().await;
    let (dir, _) = syncing(&st, &auth).await?;
    let until = st.clock.now() + UNNEEDED_MS;
    let called_off = |kept: &mut Kept| {
        if kept.moving().is_some() {
            kept.give_up(until);
        }
    };
    amend(&dir, called_off).map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Which generation of the folder is the one.
fn pointed(r: &dyn Remote) -> Result<Place, ApiError> {
    let there = r.get(POINTER).map_err(failed)?;
    let there = there.ok_or_else(|| ApiError::conflict(tr!("网盘中的文件夹已更换，请重新开启同步")))?;
    Place::read(&there).map_err(|t| ApiError::invalid(t.message(), None))
}

#[derive(Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, rename = "DriveUnlock")]
pub struct Unlock {
    /// Or the recovery code.
    password: String,
}

/// Goes on syncing where another device encrypted the data since, with what opens it.
pub async fn unlock(State(st): State<AppState>, auth: Auth, Json(Unlock { password }): Json<Unlock>) -> Result<StatusCode, ApiError> {
    let _setting = st.drive.setting.lock().await;
    let (dir, drive) = syncing(&st, &auth).await?;
    let plain = drive.reached().plain;
    let open = crate::spawn_blocking(move || {
        let there = pointed(plain.as_ref())?;
        let key = if there.encrypted { Some(opened(plain.as_ref(), &there.id, None, Some(password))?) } else { None };
        Ok::<_, ApiError>(key.map(|key| (there.id, key)))
    });
    let key = open.await.expect("opening the drive panicked")?;
    amend(&dir, |kept| kept.keys.extend(key)).map_err(internal)?;
    drive.pull();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, rename = "DriveSecrets")]
pub struct Secrets {
    #[serde(default)]
    #[ts(optional)]
    password: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    recovery: Option<String>,
}

impl Secrets {
    /// Those given, should they do.
    pub(crate) fn secrets(&self) -> Result<Vec<(By, String)>, ApiError> {
        let given = [self.password.as_deref().map(password), self.recovery.as_deref().map(recovery)];
        given.into_iter().flatten().collect()
    }
}

/// Another password, or recovery code, in place of the one there was: any device that syncs has the key they wrap.
pub async fn patch(State(st): State<AppState>, auth: Auth, Json(to): Json<Secrets>) -> Result<StatusCode, ApiError> {
    let _setting = st.drive.setting.lock().await;
    let (_, drive) = syncing(&st, &auth).await?;
    let reached = drive.reached();
    let key = reached.key.ok_or_else(|| ApiError::conflict(tr!("网盘中的数据未加密")))?;
    let changed = crate::spawn_blocking(move || {
        let (r, generation) = (reached.plain.as_ref(), &reached.generation);
        for (by, secret) in to.secrets()? {
            let before = wrapped(r, generation)?;
            wrap(r, generation, &key, (by, secret))?;
            for (path, _) in before.iter().filter(|(_, w)| w.by == by) {
                r.delete(path).map_err(failed)?;
            }
        }
        Ok(StatusCode::NO_CONTENT)
    });
    changed.await.expect("wrapping the key panicked")
}

/// What another device needs to sync through the same folder, as it turns syncing on (`TurnOn`): the drive's password in it, and what the
/// data is encrypted with.
#[cfg(not(target_family = "wasm"))]
#[derive(serde::Serialize)]
struct Invite {
    config: super::setup::Config,
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<String>,
}

/// That as a QR code, for the other device to scan: the rows of its modules, `1` for dark.
#[derive(serde::Serialize, TS)]
#[ts(export, rename = "DriveInvite")]
pub struct Shown {
    qr: Vec<String>,
}

/// Only for the page on this very device, not for those connected to it (docs/local/lan.md).
#[cfg(not(target_family = "wasm"))]
pub async fn invite(State(st): State<AppState>, auth: Auth, lan: Option<Extension<Port>>) -> Result<Json<Shown>, ApiError> {
    let (dir, drive) = syncing(&st, &auth).await?;
    if lan.is_some() {
        return Err(ApiError::forbidden(tr!("仅可在借网盘同步的设备上查看")));
    }
    let config = kept(&dir).map_err(internal)?.expect("kept while it syncs").drive;
    let invite = Invite { config, key: drive.reached().key.map(String::from) };
    let link = format!("nexttodo://drive?{}", serde_json::to_string(&invite).expect("plain data"));
    let qr = crate::qr::rows(&link).ok_or_else(|| ApiError::invalid(tr!("网盘的设置过长，无法生成二维码"), None))?;
    Ok(Json(Shown { qr }))
}

/// Pages sync through no drive (docs/local/web.md#不做).
#[cfg(target_family = "wasm")]
pub async fn invite() -> Result<Json<Shown>, ApiError> {
    Err(ApiError::not_found(tr!("接口不存在")))
}
