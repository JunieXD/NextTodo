//! The log of changes (docs/design/history.md): how it is kept, for how long, and clearing it.
//!
//! What a change was asked to do and what it did are JSON, packed in one (docs/data-model.md#mutations), most of either being in the
//! other. They are read through the view `log`, which has the two as they were. Who is told of a change, for as long as they keep it,
//! is in `deliveries`; once no one does, the row alone stays, for the id to be recognised.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Write};

use axum::extract::State;
use axum::http::StatusCode;
use flate2::Compression;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use nexttodo_core::model::{Change, Effect, LogDays, MutationId, PluginData};
use nexttodo_core::ops::Op;
use nexttodo_core::patch;
use rusqlite::functions::{Context, FunctionFlags};
use rusqlite::{Connection, params};
use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;
use uuid::Uuid;

use crate::auth::Auth;
use crate::drive::{self, Route};
use crate::error::{ApiError, Json};
use crate::store::load_plugin_data;
use crate::{AppState, attachments, db};

const DAY_MS: i64 = 24 * 3600 * 1000;

/// `ops` and `effects`, JSON both, as a row keeps them: a line each, there being no line break in JSON as written here.
pub fn pack(ops: &str, effects: &str) -> Vec<u8> {
    let mut packed = ZlibEncoder::new(Vec::new(), Compression::default());
    write!(packed, "{ops}\n{effects}").expect("written to memory");
    packed.finish().expect("written to memory")
}

/// Has `c` pack and unpack them in SQL.
pub(crate) fn functions(c: &Connection) -> rusqlite::Result<()> {
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC;
    c.create_scalar_function("packed", 2, flags, |x| {
        let (ops, effects): (Option<String>, Option<String>) = (x.get(0)?, x.get(1)?);
        Ok(ops.zip(effects).map(|(ops, effects)| pack(&ops, &effects)))
    })?;
    c.create_scalar_function("ops_in", 1, flags, |x| line(x, 0))?;
    c.create_scalar_function("effects_in", 1, flags, |x| line(x, 1))
}

fn line(x: &Context<'_>, n: usize) -> rusqlite::Result<Option<String>> {
    let Some(packed) = x.get_raw(0).as_blob_or_null()? else { return Ok(None) };
    BufReader::new(ZlibDecoder::new(packed)).lines().nth(n).transpose().map_err(|e| rusqlite::Error::UserFunctionError(e.into()))
}

/// Has `c`, whose tables are this version's, read the log unpacked.
pub(crate) fn view(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "CREATE TEMP VIEW IF NOT EXISTS log AS
         SELECT seq, id, owner_id, token_id, actor, plugin, created_at, hidden, ops_in(packed) AS ops, effects_in(packed) AS effects, reply
         FROM mutations",
    )
}

/// The longest patch kept in place of a value, in bytes as JSON.
const LITTLE: usize = 4096;

/// Leaves out of a change the values a plugin sets, which would be there three times over each time it sets one. With `patches`, what one
/// changed of the one before stands for it, if that is little; else who is told of it later is given the value as it is then (`told`).
/// For a change that undoing leaves what plugins keep alone of (mutate::puts_back_kept).
pub fn keys_alone(ops: &mut [Op], effects: &mut [Effect], patches: bool) {
    for op in ops {
        if let Op::PluginSet { value, .. } = op {
            *value = Value::Null;
        }
    }
    for effect in effects {
        match effect {
            Effect::PluginData(Change::Created(d) | Change::Deleted(d)) => d.value = Value::Null,
            Effect::PluginData(Change::Updated { before, after }) => {
                if patches && before.rev.is_some() {
                    let patch = patch::diff(&before.value, &after.value);
                    let long = serde_json::to_string(&patch).expect("plain data").len();
                    after.patch = (long <= LITTLE && long * 2 < after.size()).then_some(patch);
                }
                (before.value, after.value) = (Value::Null, Value::Null);
            }
            _ => {}
        }
    }
}

/// Gives `effects`, read from the log in order, what user `user`'s plugins keep as it is now: each value once, with the last change to it; of
/// one gone since, that it is. With `patches`, one that every change to it has a patch of is left to those.
pub fn told<'a>(c: &Connection, user: &str, effects: impl Iterator<Item = &'a mut Effect>, patches: bool) -> rusqlite::Result<()> {
    let changes: Vec<_> = effects.filter_map(|e| if let Effect::PluginData(change) = e { Some(change) } else { None }).collect();
    let of = |change: &Change<PluginData>| {
        let (Change::Created(d) | Change::Deleted(d) | Change::Updated { after: d, .. }) = change;
        (d.plugin.clone(), d.key.clone())
    };
    let patched = |change: &Change<PluginData>| patches && matches!(change, Change::Updated { after, .. } if after.patch.is_some());
    // The others, each with whether it is given already.
    let mut whole: BTreeMap<_, _> = changes.iter().filter(|change| !patched(change)).map(|change| (of(change), false)).collect();
    for change in changes.into_iter().rev() {
        let key = of(change);
        let Some(given) = whole.get_mut(&key) else { continue };
        let last = !std::mem::replace(given, true);
        let (Change::Created(d) | Change::Updated { after: d, .. }) = change else { continue };
        d.patch = None;
        if last {
            match load_plugin_data(c, user, &key.0, &key.1)? {
                Some(now) => *d = now,
                None => *change = Change::Deleted(d.clone()),
            }
        }
    }
    Ok(())
}

/// Clears what each user has kept for as long as their settings say, as of `now`: a day's log at a time, by the changes' numbers.
/// Returns how many changes no one keeps any more.
pub fn prune(c: &mut Connection, now: i64) -> rusqlite::Result<usize> {
    const KEEPS: &str = "coalesce(prefs ->> '$.log_days', ?2) = ?3";
    let tx = c.transaction()?;
    let unset = u16::from(LogDays::default());
    for days in LogDays::ALL.map(u16::from) {
        let before = now - i64::from(days) * DAY_MS;
        // Before the first still kept: one made offline long ago has its number after those made since, and goes with them.
        const CUT: &str =
            "SELECT coalesce((SELECT min(seq) - 1 FROM mutations WHERE created_at >= ?1), (SELECT max(seq) FROM mutations), 0)";
        let cut: i64 = tx.query_row(CUT, [before], |r| r.get(0))?;
        tx.execute(&format!("UPDATE users SET pruned_seq = max(pruned_seq, ?1) WHERE {KEEPS}"), params![cut, unset, days])?;
        tx.execute(
            &format!("DELETE FROM deliveries WHERE user_id IN (SELECT id FROM users WHERE {KEEPS}) AND seq <= ?1"),
            params![cut, unset, days],
        )?;
        // Only where the data syncs through a drive, with one user (drive/dropped.rs).
        tx.execute(
            &format!("DELETE FROM dropped WHERE dropped_at < ?1 AND EXISTS (SELECT 1 FROM users WHERE {KEEPS})"),
            params![before, unset, days],
        )?;
    }
    let cleared = forget(&tx)?;
    tx.commit()?;
    Ok(cleared)
}

/// Clears all user `user` has of the log (docs/design/history.md#保留和清理). It takes a number of its own, as change `id` made `now`,
/// for every copy of their data to be behind it: each downloads the data again, and is rid of what it had of the log.
pub(crate) fn clear(c: &Connection, user: &str, id: MutationId, now: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM deliveries WHERE user_id = ?1", [user])?;
    c.execute("DELETE FROM dropped", [])?;
    c.execute("INSERT INTO mutations (id, owner_id, token_id, created_at) VALUES (?1, ?2, '', ?3)", params![id, user, now])?;
    c.execute("UPDATE users SET pruned_seq = ?2 WHERE id = ?1", params![user, c.last_insert_rowid()])?;
    forget(c)?;
    Ok(())
}

/// Clears the changes no one keeps.
fn forget(c: &Connection) -> rusqlite::Result<usize> {
    let cleared = c.execute(
        "UPDATE mutations SET packed = NULL, reply = NULL, hidden = NULL WHERE packed IS NOT NULL AND seq NOT IN (SELECT seq FROM deliveries)",
        [],
    )?;
    c.execute(
        "DELETE FROM renumbered WHERE id NOT IN (SELECT id FROM mutations WHERE packed IS NOT NULL UNION ALL SELECT id FROM dropped WHERE id IS NOT NULL)",
        [],
    )?;
    Ok(cleared)
}

/// How much the user's log takes, in bytes.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct LogSize {
    #[ts(type = "number")]
    size: i64,
}

pub async fn get(State(st): State<AppState>, auth: Auth) -> Result<Json<LogSize>, ApiError> {
    const SIZE: &str =
        "SELECT coalesce(sum(octet_length(m.packed) + coalesce(octet_length(m.reply), 0) + coalesce(octet_length(d.effects), 0)), 0)
        FROM deliveries d JOIN mutations m ON m.seq = d.seq WHERE d.user_id = ?1";
    let size = st.db.call(move |c| Ok(c.query_row(SIZE, [&auth.user_id], |r| r.get(0))?)).await?;
    Ok(Json(LogSize { size }))
}

/// Clears the user's log, and the files kept for undoing what was in it alone. Only at the user's own hand: agents' changes can be seen
/// and undone.
pub async fn delete(State(st): State<AppState>, auth: Auth) -> Result<StatusCode, ApiError> {
    auth.require_device()?;
    let now = st.clock.now();
    match st.drive.route().await {
        Route::Drive(drive) => {
            drive.clear_log(auth.into(), Some(crate::rt::Instant::now() + drive::WAIT)).await?;
            crate::spawn(drive.purge(attachments::unused_before(now)));
        }
        Route::Direct(_held) => {
            let (files, hub) = (st.files.clone(), st.hub.clone());
            st.db
                .call(move |c| {
                    let tx = c.transaction()?;
                    clear(&tx, &auth.user_id, MutationId(Uuid::now_v7()), now)?;
                    tx.commit()?;
                    hub.changed(&auth.user_id);
                    attachments::clear(c, &files, now)
                })
                .await?;
        }
    }
    st.db.call(|c| Ok(db::shrink(c)?)).await?;
    Ok(StatusCode::NO_CONTENT)
}
