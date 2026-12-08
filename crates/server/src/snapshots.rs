//! The server's daily snapshots of its database, as its administrator sees them
//! (docs/deploy.md#备份和恢复): where they are, beside the attachments' files they leave out.

use axum::extract::State;
use nexttodo_core::tr;
use serde::Serialize;
use ts_rs::TS;

use crate::auth::Auth;
use crate::error::{ApiError, Json};
use crate::start::SNAPSHOTS_KEPT;
use crate::{AppState, db};

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Snapshots {
    /// The directory they are in, as the server sees it.
    pub dir: String,
    /// The directory of the attachments' files.
    pub files: String,
    /// How many are kept, one a day.
    pub kept: usize,
    /// When the newest was taken, in milliseconds; none before the first.
    pub last: Option<i64>,
}

pub async fn get(State(st): State<AppState>, auth: Auth) -> Result<Json<Snapshots>, ApiError> {
    auth.require_device()?;
    if !auth.is_admin {
        return Err(ApiError::forbidden(tr!("仅管理员可以查看服务器的备份")));
    }
    let Some(dir) = st.snapshots.clone() else { return Err(ApiError::not_found(tr!("这台服务器没有每日快照"))) };
    let read = dir.clone();
    let last = crate::spawn_blocking(move || db::last_snapshot(&read)).await.expect("reading the snapshots panicked")?;
    Ok(Json(Snapshots { dir: dir.display().to_string(), files: st.files.dir().display().to_string(), kept: SNAPSHOTS_KEPT, last }))
}
