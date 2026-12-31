//! The changes made here that came to nothing, made again on what other devices changed since (unsent.rs): kept with why, for the user
//! to be told once, and for the history (docs/local/drive.md#没能保留的改动).

use axum::extract::State;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use super::commit::Item;
pub(crate) use super::commit::Made;
use super::unsent;
use crate::AppState;
use crate::auth::Auth;
use crate::error::{ApiError, Json};

/// One that was in the log.
pub(crate) struct Dropped {
    /// The last number it had there.
    pub seq: i64,
    pub made: Made,
    pub why: String,
}

/// Those of before number `before`, or number `batch` alone; the latest first.
pub(crate) fn of_log(c: &Connection, before: i64, batch: Option<i64>) -> rusqlite::Result<Vec<Dropped>> {
    let mut found = c.prepare_cached("SELECT item, seq, why FROM dropped WHERE seq < ?1 AND (?2 IS NULL OR seq = ?2) ORDER BY seq DESC")?;
    let rows = found.query_map(params![before, batch], |r| match unsent::item(r)? {
        Item::Mutation(made) => Ok(Dropped { seq: r.get(1)?, made, why: r.get(2)? }),
        _ => unreachable!("only changes have a number"),
    })?;
    rows.collect()
}

/// Why the change with number `batch` came to nothing, if it did.
pub(crate) fn why(c: &Connection, batch: i64) -> rusqlite::Result<Option<String>> {
    c.query_row("SELECT why FROM dropped WHERE seq = ?1", [batch], |r| r.get(0)).optional()
}

/// The number the change told of as `batch` has in the log now, made again since (unsent.rs).
pub(crate) fn numbered_now(c: &Connection, batch: i64) -> rusqlite::Result<i64> {
    c.query_row(
        "SELECT coalesce((SELECT m.seq FROM renumbered r JOIN mutations m ON m.id = r.id WHERE r.seq = ?1),
           (SELECT d.seq FROM renumbered r JOIN dropped d ON d.id = r.id WHERE r.seq = ?1), ?1)",
        [batch],
        |r| r.get(0),
    )
}

/// How many the user was not told of yet.
pub(super) fn untold(c: &Connection) -> rusqlite::Result<usize> {
    c.query_row("SELECT count(*) FROM dropped WHERE NOT told", [], |r| r.get(0)).map(|n: i64| usize::try_from(n).expect("a count"))
}

/// One the user is told of.
#[derive(Serialize, TS)]
#[ts(export, rename = "Dropped")]
pub struct Told {
    /// Its number in the history; none for what is not in it, AI settings.
    batch: Option<i64>,
    why: String,
}

/// Those the user was not told of yet, for the one page asking to tell them.
pub async fn tell(State(st): State<AppState>, auth: Auth) -> Result<Json<Vec<Told>>, ApiError> {
    auth.require_device()?;
    let told = |c: &mut Connection| {
        let mut told = c.prepare_cached("UPDATE dropped SET told = 1 WHERE NOT told RETURNING seq, why")?;
        Ok(told.query_map([], |r| Ok(Told { batch: r.get(0)?, why: r.get(1)? }))?.collect::<Result<_, _>>()?)
    };
    st.db.call(told).await.map(Json)
}
