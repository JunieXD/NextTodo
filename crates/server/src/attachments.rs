//! Attachments' files over HTTP, and clearing away files no longer used
//! (docs/api.md#附件, docs/data-model.md).

use std::collections::HashSet;
use std::io::ErrorKind;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use nexttodo_core::model::{Attachment, AttachmentId, FileId, FileSize, Holder, MediaType};
use nexttodo_core::tr;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tower::ServiceExt;
use ts_rs::TS;
use uuid::Uuid;

use crate::AppState;
use crate::auth::Auth;
use crate::drive::Route;
use crate::error::{ApiError, Json};
use crate::files::{Files, Part, ReceiveError};
use crate::store::{self, StoredFile};

/// How long a file uploaded and never attached is kept.
const UNUSED_KEPT_MS: i64 = 90 * 24 * 3600 * 1000;
/// Which files nothing can need any more, those never attached unused since before `?1`: an attachment's once no change that took it,
/// which undoing brings it back from, is kept by anyone. The last to, made at that very moment, tells most; the whole log, read only
/// where that one is gone, whether an earlier one is there still. In the log of older versions an attachment's one file goes by its id.
pub(crate) const GONE: &str = "(unused_at = 0 OR iif(old_of IS NULL, unused_at < ?1,
    unused_at NOT IN (SELECT created_at FROM mutations WHERE packed IS NOT NULL)
    AND id NOT IN (SELECT coalesce(e.value ->> '$.before.file', e.value ->> '$.before.id') FROM log m, json_each(m.effects) e
                   WHERE e.value ->> '$.kind' = 'attachment' AND e.value ->> '$.before' IS NOT NULL)))";
/// What an upload cut short or a server stopped left behind is cleared after this, well past any
/// upload still going on.
const STRAY_AGE: Duration = Duration::from_secs(24 * 3600);

/// The images agents and models are shown, rather than told of (docs/ai.md#附件).
pub const IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "image/gif"];
pub const MAX_IMAGE_SIZE: u32 = 5 * 1024 * 1024;

/// Whether `a` is an image that can be shown as is.
pub fn showable_image(a: &Attachment) -> bool {
    IMAGE_TYPES.contains(&a.media_type.as_str()) && a.size.get() <= MAX_IMAGE_SIZE
}

fn parse<T: TryFrom<Uuid>>(id: &str) -> Option<T> {
    Uuid::parse_str(id).ok().and_then(|u| T::try_from(u).ok())
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Uploaded {
    id: FileId,
    size: u32,
}

/// What an upload of `id` gets before it is taken in: what the first got, when it was the same
/// user's; nothing when the id is new.
fn uploaded_before(c: &Connection, user: &str, id: FileId) -> Result<Option<Uploaded>, ApiError> {
    match store::load_file(c, id)? {
        Some(f) if f.owner == user => Ok(Some(Uploaded { id, size: f.size.get() })),
        Some(_) => Err(ApiError::conflict(tr!("附件 ID 已被占用"))),
        // Used again, its file could still go from the drive, deleted late by the device that cleared it
        // (docs/local/drive.md#附件).
        None if store::file_purged(c, id)? => Err(ApiError::conflict(tr!("附件 ID 已被用过"))),
        None => Ok(None),
    }
}

/// A copy of attachment `a`'s file, to be published as another id's: copying a folder copies its
/// attachments (docs/design.md#文件夹).
pub fn copy_file(files: &Files, a: &Attachment) -> Result<Part, ApiError> {
    copy(files, a.file, a.size, a.name.as_str())
}

fn copy(files: &Files, file: FileId, size: FileSize, name: &str) -> Result<Part, ApiError> {
    files.copy(file, size).map_err(|e| unread(e, name))
}

/// The whole of attachment `a`'s file.
#[cfg(not(target_family = "wasm"))]
pub(crate) fn read_file(files: &Files, a: &Attachment) -> Result<Vec<u8>, ApiError> {
    files.read(a.file, a.size).map_err(|e| unread(e, a.name.as_str()))
}

/// Why attachment `name`'s file can't be read, as `e` has it: gone, say.
fn unread(e: std::io::Error, name: &str) -> ApiError {
    match e.kind() {
        ErrorKind::NotFound if e.get_ref().is_none() => ApiError::not_found(tr!("附件“{{name}}”的文件不存在", name = name)),
        _ => e.into(),
    }
}

#[derive(Deserialize)]
pub struct Source {
    /// The file this one is a copy of, rather than the body: an attachment's the user sees, now or before
    /// it was saved back. Older apps name the attachment, which had its first file then.
    pub from: Option<String>,
}

pub async fn put_file(
    State(st): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    Query(source): Query<Source>,
    headers: HeaderMap,
    body: Body,
) -> Result<Json<Uploaded>, ApiError> {
    auth.require_write()?;
    let id = parse(&id).ok_or_else(|| ApiError::invalid(tr!("附件 ID 必须是 UUIDv7"), Some("id".into())))?;
    let user = auth.user_id.clone();
    // Sent again after the reply was lost: no need to take it all in once more.
    if let Some(uploaded) = st.db.call(move |c| uploaded_before(c, &user, id)).await? {
        return Ok(Json(uploaded));
    }
    let (part, media_type) = match source.from {
        Some(from) => {
            let from: FileId = parse(&from).ok_or_else(missing_file)?;
            let user = auth.user_id.clone();
            let (name, media_type, size) = st.db.call(move |c| Ok(seen_file(c, &user, from)?)).await?.ok_or_else(missing_file)?;
            let files = st.files.clone();
            (crate::spawn_blocking(move || copy(&files, from, size, &name)).await.expect("copying panicked")?, media_type)
        }
        None => {
            let given = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("application/octet-stream");
            let media_type = MediaType::try_from(given.split(';').next().unwrap_or_default().to_owned())
                .map_err(|m| ApiError::invalid(m, Some("Content-Type".into())))?;
            let part = st.files.receive(body).await.map_err(|e| match e {
                ReceiveError::TooLarge => ApiError::too_large(),
                ReceiveError::Body(_) => ApiError::invalid(tr!("上传中断"), None),
                ReceiveError::Io(e) => e.into(),
            })?;
            (part, media_type)
        }
    };
    let size = FileSize::try_from(part.size).map_err(|m| ApiError::invalid(m, None))?;
    let route = st.drive.route().await;
    let (files, now, staged, user) = (st.files.clone(), st.clock.now(), matches!(route, Route::Drive(_)), auth.user_id);
    let uploaded = st
        .db
        .call(move |c| {
            // Checked again and published holding the database: two uploads of the same id can't
            // both get in, and the daily clearing can't take the file before it is recorded.
            let tx = c.transaction()?;
            if let Some(uploaded) = uploaded_before(&tx, &user, id)? {
                return Ok(uploaded);
            }
            store::insert_file(&tx, id, &StoredFile { owner: user, media_type, size }, now, staged)?;
            files.publish(part, id)?;
            tx.commit()?;
            Ok(Uploaded { id, size: size.get() })
        })
        .await?;
    tracing::info!(%id, size = uploaded.size, "file uploaded");
    Ok(Json(uploaded))
}

/// The attachment `id`, when `user` sees what it belongs to.
pub fn visible(c: &Connection, user: &str, id: AttachmentId) -> rusqlite::Result<Option<Attachment>> {
    let Some(a) = store::load_attachment(c, id)? else { return Ok(None) };
    Ok(sees(c, user, &a)?.then_some(a))
}

fn sees(c: &Connection, user: &str, a: &Attachment) -> rusqlite::Result<bool> {
    match a.holder {
        Holder::Task(t) => store::sees_task(c, user, t),
        Holder::Job(j) => store::owns_job(c, user, j),
    }
}

/// File `id` as `user` may have it, with the name it goes by: an attachment's they see, now or before it
/// was saved back; or theirs, uploaded while no attachment has it.
fn seen_file(c: &Connection, user: &str, id: FileId) -> rusqlite::Result<Option<(String, MediaType, FileSize)>> {
    let Some(f) = store::load_file(c, id)? else { return Ok(None) };
    let name = match store::file_holder(c, id)? {
        Some(a) => sees(c, user, &a)?.then(|| a.name.as_str().to_owned()),
        None => (f.owner == user).then(|| id.to_string()),
    };
    Ok(name.map(|name| (name, f.media_type, f.size)))
}

pub async fn get_file(State(st): State<AppState>, auth: Auth, Path(id): Path<String>, req: Request) -> Result<Response, ApiError> {
    let id: FileId = parse(&id).ok_or_else(missing_file)?;
    let user = auth.user_id.clone();
    let (name, media_type, size) = st.db.call(move |c| Ok(seen_file(c, &user, id)?)).await?.ok_or_else(missing_file)?;
    serve(&st, req, (id, name, media_type, size)).await
}

/// The file attachment `id` has now: for the command line, which knows attachments by their ids.
pub async fn get_attachment_file(
    State(st): State<AppState>,
    auth: Auth,
    Path(id): Path<String>,
    req: Request,
) -> Result<Response, ApiError> {
    let id: AttachmentId = parse(&id).ok_or_else(missing_file)?;
    let user = auth.user_id.clone();
    let found = st.db.call(move |c| Ok(visible(c, &user, id)?.map(|a| (a.file, a.name.as_str().to_owned(), a.media_type, a.size)))).await?;
    serve(&st, req, found.ok_or_else(missing_file)?).await
}

fn missing_file() -> ApiError {
    ApiError::not_found(tr!("附件不存在"))
}

/// File `id`, named `name`, of type `media_type`.
async fn serve(
    st: &AppState,
    req: Request,
    (id, name, media_type, size): (FileId, String, MediaType, FileSize),
) -> Result<Response, ApiError> {
    let files = st.files.clone();
    crate::spawn_blocking(move || files.fetch(id, size)).await.expect("fetching panicked")?;
    let Ok(res) = st.files.serve(id).oneshot(req).await;
    if res.status() == StatusCode::NOT_FOUND {
        return Err(missing_file());
    }
    let mut res = res.map(Body::new);
    let h = res.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_str(media_type.as_str()).expect("media types are header text"));
    let disposition = format!("attachment; filename*=UTF-8''{}", encode(&name));
    h.insert(header::CONTENT_DISPOSITION, HeaderValue::from_str(&disposition).expect("encoded to ASCII"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    // An HTML or SVG file opened at this address runs nothing as the app.
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("sandbox"));
    // Who may read it, and under what name, can change: asked each time. The apps keep files themselves.
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(res)
}

/// `s` percent-encoded as RFC 8187 has it, for `filename*`.
pub(crate) fn encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"!#$&+-.^_`|~".contains(&b) {
            out.push(char::from(b));
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Files uploaded before this and never attached are cleared.
pub fn unused_before(now: i64) -> i64 {
    now - UNUSED_KEPT_MS
}

/// Deletes the files nothing can need any more, and what uploads cut short and stops left behind. Holding the database all along, so that nothing is
/// attached, restored or published meanwhile. Returns how many of each went.
pub fn clear(c: &mut Connection, files: &Files, now: i64) -> Result<(usize, usize), ApiError> {
    let tx = c.transaction()?;
    let expired: Vec<FileId> = tx
        .prepare(&format!("DELETE FROM files WHERE {GONE} RETURNING id"))?
        .query_map([unused_before(now)], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    tx.commit()?;
    // Unrecorded now, nothing can bring them back: gone, or left for the sweep when this fails.
    for id in &expired {
        files.remove(*id)?;
    }
    Ok((expired.len(), sweep(c, files)?))
}

/// Deletes what uploads cut short and stops left behind, and files cleared through a drive that came
/// back meanwhile; how many.
pub fn sweep(c: &Connection, files: &Files) -> Result<usize, ApiError> {
    let known: HashSet<FileId> =
        c.prepare("SELECT id FROM files WHERE NOT purged")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    Ok(files.sweep(&known, STRAY_AGE)?)
}
