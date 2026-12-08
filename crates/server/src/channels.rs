//! The ways a user's reminders also go out than to their devices, each with its settings: what is sent, of
//! which tasks, and when (docs/design/push.md#设置页). Only the user's own devices read and change them.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use nexttodo_core::board::Board;
use nexttodo_core::model::{FolderId, Tag, Task, Time, nullable};
use nexttodo_core::tr;
use rusqlite::{Connection, OptionalExtension, params};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::AppState;
use crate::auth::Auth;
use crate::error::{ApiError, Json};
use crate::mail;

/// A way reminders go out.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ChannelKind {
    Email,
}

impl ChannelKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Email => "email",
        }
    }

    /// Whether the server offers it.
    fn offered(self, st: &AppState) -> bool {
        match self {
            Self::Email => st.mails(),
        }
    }
}

/// Which tasks: those in any of `folders` and inside them, all of them when none is given; and of those,
/// the ones with any of `tags`, any when none is.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export, rename = "ChannelFilter")]
pub struct Filter {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<FolderId>>", optional)]
    pub folders: Vec<FolderId>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub tags: Vec<Tag>,
}

impl Filter {
    /// Whether it lets `t` through: folders deleted or no longer shared count no more, all of them when none
    /// is left, as in the filters on devices (docs/design/tags.md#筛选).
    pub fn passes(&self, b: &Board, t: &Task) -> bool {
        let folders: Vec<FolderId> = self.folders.iter().copied().filter(|&f| b.folder(f).is_some()).collect();
        (folders.is_empty() || folders.iter().any(|&f| b.in_subtree(t.folder_id, Some(f))))
            && (self.tags.is_empty() || self.tags.iter().any(|g| t.tags.contains(g)))
    }
}

/// Hours the reminders wait through, to go out together as they end: from `from` up to `to`, over midnight
/// when `to` is earlier.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields, try_from = "Hours")]
#[ts(export)]
pub struct Quiet {
    pub from: Time,
    pub to: Time,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hours {
    from: Time,
    to: Time,
}

impl TryFrom<Hours> for Quiet {
    type Error = String;

    fn try_from(Hours { from, to }: Hours) -> Result<Self, String> {
        if from == to { Err(tr!("开始和结束不能相同")) } else { Ok(Self { from, to }) }
    }
}

/// A way's settings; as they are before the user changes any, for one they never did.
#[derive(Clone, Debug, Serialize, TS)]
#[ts(export)]
pub struct Channel {
    pub kind: ChannelKind,
    pub enabled: bool,
    /// Each reminder as it comes.
    pub remind: bool,
    /// When the daily digest goes out; none for no digest.
    pub digest: Option<Time>,
    pub filter: Filter,
    /// Saying how many reminders there are, not what they are of.
    pub hide: bool,
    pub quiet: Option<Quiet>,
}

impl Channel {
    fn new(kind: ChannelKind) -> Self {
        Self { kind, enabled: false, remind: true, digest: None, filter: Filter::default(), hide: false, quiet: None }
    }
}

/// Changes to a way's settings, those given; `null` turns the digest or the quiet hours off.
#[derive(Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct SetChannel {
    #[serde(default)]
    #[ts(optional)]
    enabled: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    remind: Option<bool>,
    #[serde(default, deserialize_with = "nullable")]
    #[ts(optional)]
    digest: Option<Option<Time>>,
    #[serde(default)]
    #[ts(optional)]
    filter: Option<Filter>,
    #[serde(default)]
    #[ts(optional)]
    hide: Option<bool>,
    #[serde(default, deserialize_with = "nullable")]
    #[ts(optional)]
    quiet: Option<Option<Quiet>>,
}

pub(crate) const COLUMNS: &str = "enabled, remind, digest, filter, hide, quiet";

pub(crate) fn read(kind: ChannelKind, r: &rusqlite::Row) -> rusqlite::Result<Channel> {
    let digest: Option<String> = r.get(2)?;
    Ok(Channel {
        kind,
        enabled: r.get(0)?,
        remind: r.get(1)?,
        digest: digest.map(|t| Time::try_from(t).map_err(|e| unreadable(2, e.into()))).transpose()?,
        filter: json(r, 3)?.unwrap_or_default(),
        hide: r.get(4)?,
        quiet: json(r, 5)?,
    })
}

/// Column `i` of `r`, JSON as `save` writes it.
fn json<T: DeserializeOwned>(r: &rusqlite::Row, i: usize) -> rusqlite::Result<Option<T>> {
    let text: Option<String> = r.get(i)?;
    text.map(|t| serde_json::from_str(&t).map_err(|e| unreadable(i, e.into()))).transpose()
}

fn unreadable(i: usize, e: Box<dyn std::error::Error + Send + Sync>) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(i, rusqlite::types::Type::Text, e)
}

/// The user's settings for `kind`.
pub fn load(c: &Connection, user: &str, kind: ChannelKind) -> rusqlite::Result<Channel> {
    let sql = format!("SELECT {COLUMNS} FROM channels WHERE user_id = ?1 AND kind = ?2");
    Ok(c.query_row(&sql, params![user, kind.as_str()], |r| read(kind, r)).optional()?.unwrap_or_else(|| Channel::new(kind)))
}

fn save(c: &Connection, user: &str, ch: &Channel) -> rusqlite::Result<()> {
    let filter = (ch.filter != Filter::default()).then(|| serde_json::to_string(&ch.filter).expect("plain data"));
    let quiet = ch.quiet.as_ref().map(|q| serde_json::to_string(q).expect("plain data"));
    c.execute(
        "INSERT INTO channels (user_id, kind, enabled, remind, digest, filter, hide, quiet) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT (user_id, kind) DO UPDATE SET enabled = ?3, remind = ?4, digest = ?5, filter = ?6, hide = ?7, quiet = ?8",
        params![user, ch.kind.as_str(), ch.enabled, ch.remind, ch.digest.as_ref().map(Time::as_str), filter, ch.hide, quiet],
    )?;
    Ok(())
}

/// Has the tags of the user's ways follow a rename, `rename` giving each filter's tags anew; undoing it,
/// they stay (docs/design/push.md#设置页).
pub(crate) fn retag(c: &Connection, user: &str, rename: impl Fn(&[Tag]) -> Vec<Tag>) -> rusqlite::Result<()> {
    let mut ch = load(c, user, ChannelKind::Email)?;
    let tags = rename(&ch.filter.tags);
    if tags == ch.filter.tags {
        return Ok(());
    }
    ch.filter.tags = tags;
    save(c, user, &ch)
}

/// Turns email reminders on, the user's address just verified.
pub fn email_on(c: &Connection, user: &str) -> rusqlite::Result<()> {
    let mut ch = load(c, user, ChannelKind::Email)?;
    ch.enabled = true;
    save(c, user, &ch)
}

/// The settings of each way the server offers.
pub async fn list(State(st): State<AppState>, auth: Auth) -> Result<Json<Vec<Channel>>, ApiError> {
    auth.require_device()?;
    let kinds: Vec<ChannelKind> = [ChannelKind::Email].into_iter().filter(|k| k.offered(&st)).collect();
    st.db.call(move |c| Ok(kinds.into_iter().map(|k| load(c, &auth.user_id, k)).collect::<rusqlite::Result<_>>()?)).await.map(Json)
}

/// Changes the settings of `kind`: on only where the reminders have somewhere to go, an address verified
/// for email.
pub async fn set(
    State(st): State<AppState>,
    auth: Auth,
    Path(kind): Path<ChannelKind>,
    Json(req): Json<SetChannel>,
) -> Result<Json<Channel>, ApiError> {
    auth.require_device()?;
    offered(&st, kind)?;
    st.db
        .call(move |c| {
            let tx = c.transaction()?;
            let mut ch = load(&tx, &auth.user_id, kind)?;
            if req.enabled == Some(true) && !ch.enabled {
                match kind {
                    ChannelKind::Email => {
                        let verified: bool =
                            tx.query_row("SELECT email IS NOT NULL FROM users WHERE id = ?1", [&auth.user_id], |r| r.get(0))?;
                        if !verified {
                            return Err(ApiError::invalid(tr!("须先验证邮箱"), Some("enabled".into())));
                        }
                    }
                }
            }
            ch.enabled = req.enabled.unwrap_or(ch.enabled);
            ch.remind = req.remind.unwrap_or(ch.remind);
            ch.digest = req.digest.unwrap_or(ch.digest);
            ch.filter = req.filter.unwrap_or(ch.filter);
            ch.hide = req.hide.unwrap_or(ch.hide);
            ch.quiet = req.quiet.unwrap_or(ch.quiet);
            save(&tx, &auth.user_id, &ch)?;
            tx.commit()?;
            Ok(ch)
        })
        .await
        .map(Json)
}

/// Sends a message by `kind` to where its reminders go, to see that they get there.
pub async fn test(State(st): State<AppState>, auth: Auth, Path(kind): Path<ChannelKind>) -> Result<StatusCode, ApiError> {
    auth.require_device()?;
    offered(&st, kind)?;
    match kind {
        ChannelKind::Email => mail::test_reminder(&st, &auth.user_id).await?,
    }
    Ok(StatusCode::NO_CONTENT)
}

fn offered(st: &AppState, kind: ChannelKind) -> Result<(), ApiError> {
    if kind.offered(st) {
        return Ok(());
    }
    Err(match kind {
        ChannelKind::Email => ApiError::not_found(tr!("服务器未配置发信邮箱")),
    })
}
