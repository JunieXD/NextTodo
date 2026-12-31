//! Snapshots of the shared data (docs/local/drive.md#网盘里的文件): the database without what is this
//! device's alone, gzipped. A drive's first generation starts from one, and a device joining reads
//! the latest.

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use flate2::Compression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use nexttodo_core::model::FileId;
use rusqlite::{Connection, Transaction};
use uuid::Uuid;

use super::unsent::{self, Wrong};
use crate::error::ApiError;
use crate::{Db, backup, db};

/// The numbers of the snapshots among `names`, a generation's `snapshots/`, in order.
pub(super) fn numbers(names: &[String]) -> Vec<i64> {
    let mut numbers: Vec<i64> = names.iter().filter_map(|n| n.strip_suffix(".db.gz")?.parse().ok()).collect();
    numbers.sort_unstable();
    numbers
}

/// The file there with which a device that can't read commit `number` asks for a snapshot from after it.
pub(super) fn wanted(number: i64) -> String {
    format!("{number}.wanted")
}

/// The snapshot kept for it, at commit `number`: under a name of its own, for it is no multiple of `SNAPSHOT_EVERY`, which
/// clearing the commits, by older versions too, takes the others to be.
pub(super) fn mended(number: i64) -> String {
    format!("{number}.mend")
}

/// The commits of the files among `names` that end in `.<kind>`: those asked for, or those the snapshots kept for them are at.
fn numbered(names: &[String], kind: &str) -> Vec<i64> {
    names.iter().filter_map(|n| n.strip_suffix(kind)?.strip_suffix('.')?.parse().ok()).collect()
}

pub(super) fn asked_for(names: &[String]) -> Vec<i64> {
    numbered(names, "wanted")
}

pub(super) fn mends(names: &[String]) -> Vec<i64> {
    numbered(names, "mend")
}

/// The snapshot among `names` to read in place of commit `number`, which can't be, and those up to it: its commit and its file.
pub(super) fn past(names: &[String], number: i64) -> Option<(i64, String)> {
    let kept = numbers(names).into_iter().map(|n| (n, format!("{n}.db.gz")));
    kept.chain(mends(names).into_iter().map(|n| (n, mended(n)))).filter(|(n, _)| *n >= number).max()
}

/// The shared data as a snapshot has it.
pub(crate) struct Taken {
    /// The database, gzipped.
    pub bytes: Vec<u8>,
    /// The files it has of attachments and plugins' packages.
    pub files: Vec<FileId>,
}

/// The shared data in `db` as the drive has it, without the changes made here not there yet, by way of a copy in `dir`.
pub(crate) fn take(db: &Db, dir: &Path) -> Result<Taken, Wrong> {
    let path = dir.join(format!("snapshot-{}.db", Uuid::now_v7()));
    let taken = copied(db, &path).and_then(|files| {
        let mut gz = GzEncoder::new(Vec::new(), Compression::default());
        std::io::copy(&mut File::open(&path).map_err(ApiError::from)?, &mut gz).map_err(ApiError::from)?;
        Ok(Taken { bytes: gz.finish().map_err(ApiError::from)?, files })
    });
    // What failed is what to tell.
    let _ = std::fs::remove_file(&path);
    taken
}

/// Writes that data to `path` as a database, in one step, holding `db` only for that. The files it has of attachments and plugins'
/// packages.
pub(super) fn copied(db: &Db, path: &Path) -> Result<Vec<FileId>, Wrong> {
    std::fs::create_dir_all(path.parent().expect("in a folder")).map_err(ApiError::from)?;
    db.hold(|c| db::copy(c, path)).map_err(|e| {
        tracing::error!("copying the database: {e:#}");
        ApiError::internal()
    })?;
    let mut c = Connection::open(path)?;
    unsent::without(&mut c)?;
    clear(&c)?;
    let mut files = c.prepare("SELECT id FROM files WHERE NOT purged ORDER BY id")?;
    Ok(files.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?)
}

/// What a snapshot keeps of each table (docs/local/drive.md#共享的和本机的). Every table is named, and every
/// column of those partly this device's own: a test fails on one that is not, so that whoever adds it
/// says which it is. The columns of an entity's table are all shared: they go in the drive's commits.
/// The shared tables are swapped in this order, each after those it refers to, which a test checks.
const TABLES: &[(&str, Kept)] = &[
    (
        "users",
        Kept::Partly(&[
            ("id", None),
            ("username", None),
            ("display_name", None),
            ("password_hash", Some("''")),
            ("is_admin", None),
            ("next_task_number", None),
            ("pruned_seq", Some("0")),
            ("created_at", None),
            ("prefs", None),
            ("email", Some("NULL")),
            ("qq", Some("NULL")),
        ]),
    ),
    ("folders", Kept::Shared),
    ("tasks", Kept::Shared),
    ("completions", Kept::Shared),
    ("dependencies", Kept::Shared),
    ("members", Kept::Shared),
    ("assignees", Kept::Shared),
    ("ai_jobs", Kept::Shared),
    // Without those uploaded here and not attached in a commit yet (`clear`).
    ("files", Kept::Shared),
    ("attachments", Kept::Shared),
    ("ai_notes", Kept::Shared),
    ("plugins", Kept::Shared),
    ("plugin_data", Kept::Shared),
    ("plugin_badges", Kept::Shared),
    ("plugin_marks", Kept::Shared),
    ("plugin_cards", Kept::Shared),
    ("reminder_handles", Kept::Shared),
    ("next_order", Kept::Shared),
    // Which session registered it is this computer's, whose sessions are its own.
    (
        "devices",
        Kept::Partly(&[
            ("id", None),
            ("owner_id", None),
            ("name", None),
            ("app", None),
            ("kind", None),
            ("pin", None),
            ("alias", None),
            ("locked", None),
            ("request", None),
            ("session_id", Some("NULL")),
            ("note", None),
        ]),
    ),
    (
        "mutations",
        Kept::Partly(&[
            ("seq", None),
            ("id", None),
            ("owner_id", None),
            ("token_id", Some("''")),
            ("actor", None),
            ("plugin", None),
            ("created_at", None),
            ("hidden", None),
            ("packed", None),
            ("reply", Some("NULL")),
        ]),
    ),
    // A new one is given by whoever reads the snapshot.
    ("epoch", Kept::Partly(&[("id", None), ("value", Some("''"))])),
    // The mailbox, the QQ bot and uploading backups, with their secrets, are the server's, not shared
    // through a drive.
    (
        "server_settings",
        Kept::Partly(&[
            ("id", None),
            ("compress_images", Some("1")),
            ("smtp", Some("NULL")),
            ("private_network", Some("0")),
            ("env_imported", Some("0")),
            ("qq", Some("NULL")),
            ("backup", Some("NULL")),
        ]),
    ),
    ("ai_configs", Kept::Shared),
    ("ai_calls", Kept::Own),
    ("ai_usage", Kept::Own),
    ("channels", Kept::Own),
    ("deliveries", Kept::Own),
    ("dropped", Kept::Own),
    ("given_numbers", Kept::Own),
    ("invites", Kept::Own),
    ("own_numbers", Kept::Own),
    ("plugin_check_failures", Kept::Own),
    ("plugin_runs", Kept::Own),
    ("pushed", Kept::Own),
    ("renumbered", Kept::Own),
    ("sync_runs", Kept::Own),
    ("sync_state", Kept::Own),
    ("to_upload", Kept::Own),
    ("tokens", Kept::Own),
    ("unsent", Kept::Own),
];

/// What of the shared data differs between devices all the same: who the local user is called, where a file came from, and the log,
/// which each numbers and clears by itself.
const DIFFERS: &[(&str, &[&str])] = &[
    ("users", &["username", "display_name", "is_admin", "created_at"]),
    ("files", &["created_at", "release"]),
    ("mutations", &["seq", "hidden", "packed"]),
];

/// Reads each table of the database `schema` as far as every device has the same of it at the same commit.
pub(super) fn compared(c: &Connection, schema: &str) -> rusqlite::Result<Vec<(&'static str, String)>> {
    let tables = TABLES.iter().filter(|(_, kept)| !matches!(kept, Kept::Own));
    tables
        .map(|(table, kept)| {
            let differs = DIFFERS.iter().find(|(t, _)| t == table).map_or(&[][..], |(_, columns)| columns);
            let own =
                |column: &str| matches!(kept, Kept::Partly(columns) if columns.iter().any(|(c, value)| *c == column && value.is_some()));
            let columns: Vec<String> = c
                .prepare_cached("SELECT name FROM pragma_table_info(?1)")?
                .query_map([table], |r| r.get(0))?
                .collect::<rusqlite::Result<Vec<String>>>()?
                .into_iter()
                .filter(|column| !differs.contains(&column.as_str()) && !own(column))
                .map(|column| format!("\"{column}\""))
                .collect();
            // One uploaded and not attached yet is this device's alone.
            let which = if *table == "files" { " WHERE NOT staged" } else { "" };
            Ok((*table, format!("SELECT {} FROM {schema}.{table}{which}", columns.join(", "))))
        })
        .collect()
}

/// The tables in which the database at `ours`, a copy of this device's data, is not as `snapshot`, both as of the same commit.
pub(super) fn differing(ours: &Path, snapshot: &[u8]) -> anyhow::Result<Vec<&'static str>> {
    let theirs = ours.with_extension("theirs");
    let differing = (|| {
        unpack(snapshot, &theirs)?;
        backup::convert(&theirs, None)?;
        let c = Connection::open(ours)?;
        c.execute("ATTACH DATABASE ?1 AS s", [theirs.to_str().expect("data directory path is UTF-8")])?;
        let mut differing = Vec::new();
        for ((table, ours), (_, theirs)) in compared(&c, "main")?.into_iter().zip(compared(&c, "s")?) {
            let either = format!("SELECT EXISTS ({ours} EXCEPT {theirs}) OR EXISTS ({theirs} EXCEPT {ours})");
            if c.query_row(&either, [], |r| r.get(0))? {
                differing.push(table);
            }
        }
        Ok(differing)
    })();
    // What failed is what to tell.
    let _ = std::fs::remove_file(&theirs);
    differing
}

/// Whether what a change made here did to `table` goes back as it is taken back (unsent.rs): to what the drive has, and to who was told.
#[cfg(not(target_family = "wasm"))]
pub(super) fn goes_back(table: &str) -> bool {
    table == "deliveries" || TABLES.iter().any(|(t, kept)| *t == table && !matches!(kept, Kept::Own))
}

/// Whether rows of `table` that changes make are changed here without one: the log cleared, a device's session ended.
#[cfg(not(target_family = "wasm"))]
pub(super) fn own_too(table: &str) -> bool {
    matches!(table, "mutations" | "deliveries" | "devices")
}

/// The tables of the shared entities, in the order of `TABLES`.
fn shared() -> impl DoubleEndedIterator<Item = &'static str> {
    TABLES.iter().filter(|(_, kept)| matches!(kept, Kept::Shared)).map(|(table, _)| *table)
}

enum Kept {
    /// Shared: as it is.
    Shared,
    /// Shared but for the columns given a value, which are this device's own and are set to it.
    Partly(&'static [(&'static str, Option<&'static str>)]),
    /// This device's own: left empty.
    Own,
}

/// Clears what is a device's own from a copy of the database, and compacts it, so that nothing of
/// that is left in the file.
fn clear(c: &Connection) -> rusqlite::Result<()> {
    for (table, kept) in TABLES {
        match kept {
            Kept::Shared => {}
            Kept::Own => _ = c.execute(&format!("DELETE FROM {table}"), [])?,
            Kept::Partly(columns) => {
                let set: Vec<String> = columns.iter().filter_map(|(column, value)| Some(format!("{column} = {}", (*value)?))).collect();
                c.execute(&format!("UPDATE {table} SET {}", set.join(", ")), [])?;
            }
        }
    }
    c.execute_batch("DELETE FROM files WHERE staged; VACUUM;")
}

/// Replaces the shared data with that of the database attached as `s`; what is this device's own stays (docs/local/drive.md#运行).
pub(super) fn replace(tx: &Transaction) -> rusqlite::Result<()> {
    for table in shared().rev() {
        // Those uploaded here and not attached yet stay this device's own, unless the snapshot has them.
        let which = if table == "files" { " WHERE NOT staged OR id IN (SELECT id FROM s.files)" } else { "" };
        tx.execute(&format!("DELETE FROM main.{table}{which}"), [])?;
    }
    for table in shared() {
        tx.execute(&format!("INSERT INTO main.{table} SELECT * FROM s.{table}"), [])?;
    }
    tx.execute_batch(
        "UPDATE main.users SET next_task_number = (SELECT next_task_number FROM s.users), prefs = (SELECT prefs FROM s.users);
         DELETE FROM main.devices WHERE id NOT IN (SELECT id FROM s.devices);
         INSERT INTO main.devices (id, owner_id, name, app, kind, locked, request, pin, alias, note)
           SELECT id, owner_id, name, app, kind, locked, request, pin, alias, note FROM s.devices WHERE true
           ON CONFLICT (id) DO UPDATE SET owner_id = excluded.owner_id, name = excluded.name, app = excluded.app, kind = excluded.kind,
             locked = excluded.locked, request = excluded.request, pin = excluded.pin, alias = excluded.alias, note = excluded.note;
         -- The sessions here named as their devices now are.
         UPDATE main.tokens SET renamed = (SELECT d.alias FROM main.devices d WHERE d.session_id = tokens.id ORDER BY d.id LIMIT 1)
           WHERE id IN (SELECT session_id FROM main.devices);
         DELETE FROM main.mutations WHERE id NOT IN (SELECT id FROM s.mutations);
         -- Those here keep their numbers, which the replies of tools name; the others are numbered on.
         UPDATE main.mutations SET packed = NULL, reply = NULL, hidden = NULL WHERE id IN (SELECT id FROM s.mutations WHERE packed IS NULL);
         INSERT INTO main.mutations (id, owner_id, token_id, actor, plugin, created_at, hidden, packed, reply)
           SELECT id, owner_id, token_id, actor, plugin, created_at, hidden, packed, reply FROM s.mutations
           WHERE id NOT IN (SELECT id FROM main.mutations) ORDER BY seq;
         DELETE FROM main.deliveries;
         INSERT INTO main.deliveries (user_id, seq, effects) SELECT owner_id, seq, NULL FROM main.mutations WHERE packed IS NOT NULL;",
    )
}

/// Writes the database in `snapshot`, gzipped, to `path`.
pub(crate) fn unpack(snapshot: &[u8], path: &Path) -> anyhow::Result<()> {
    let mut bytes = Vec::new();
    GzDecoder::new(snapshot).read_to_end(&mut bytes)?;
    let mut file = File::create(path)?;
    file.write_all(&bytes)?;
    file.sync_all()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::io::Read;

    use flate2::read::GzDecoder;
    use rusqlite::Connection;

    use super::{Kept, TABLES, shared};
    use crate::Db;

    #[test]
    fn every_table_and_every_column_of_those_partly_this_devices_own_is_said_to_be_shared_or_not() {
        let db = Db::open_in_memory().unwrap();
        let schema: BTreeMap<String, Vec<String>> = db.hold(|c| {
            let tables: Vec<String> = c
                .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
                .unwrap()
                .query_map([], |r| r.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            tables.into_iter().map(|t| (t.clone(), columns(c, &t))).collect()
        });
        let said: BTreeMap<String, Vec<String>> = TABLES
            .iter()
            .map(|(table, kept)| {
                let named = match kept {
                    Kept::Partly(columns) => columns.iter().map(|(c, _)| (*c).to_owned()).collect(),
                    Kept::Shared | Kept::Own => schema.get(*table).cloned().unwrap_or_default(),
                };
                ((*table).to_owned(), named)
            })
            .collect();
        assert_eq!(said, schema);
    }

    #[test]
    fn each_shared_table_comes_after_those_it_refers_to() {
        let db = Db::open_in_memory().unwrap();
        let order: Vec<&str> = shared().collect();
        for (i, table) in order.iter().enumerate() {
            let refers: Vec<String> = db.hold(|c| {
                c.prepare(&format!("SELECT \"table\" FROM pragma_foreign_key_list('{table}')"))
                    .unwrap()
                    .query_map([], |r| r.get(0))
                    .unwrap()
                    .collect::<Result<_, _>>()
                    .unwrap()
            });
            // One referring to its own rows, such as a folder to its parent, goes in in one statement.
            for to in refers.iter().filter(|to| order.contains(&to.as_str())) {
                assert!(order[..=i].contains(&to.as_str()), "{table} refers to {to}, which comes after it");
            }
        }
    }

    fn columns(c: &Connection, table: &str) -> Vec<String> {
        c.prepare(&format!("SELECT name FROM pragma_table_info('{table}')"))
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn snapshots_with_dated_suggestions_use_a_new_database_version_and_old_backups_still_open() {
        let dir = std::env::temp_dir().join(format!("nexttodo-snapshot-{}", uuid::Uuid::now_v7()));
        std::fs::create_dir(&dir).unwrap();
        let old_path = dir.join("old.db");
        let old = Connection::open(&old_path).unwrap();
        for sql in &crate::db::MIGRATIONS[..29] {
            old.execute_batch(sql).unwrap();
        }
        old.pragma_update(None, "user_version", 29).unwrap();
        let user = crate::auth::create_user(&old, "local", "本机", "", false, 1).unwrap();
        let id = nexttodo_core::model::AiJobId(uuid::Uuid::now_v7());
        let task = uuid::Uuid::now_v7();
        let suggestions = |done: serde_json::Value| {
            serde_json::json!([{"task":task,"after":[],"done":done,"reason":"","was":{"title":"组会","description":"","due":null}}])
                .to_string()
        };
        old.execute(
            "INSERT INTO ai_jobs (id, owner_id, kind, text, local_time, state, suggestions, created_at, updated_at)
             VALUES (?1, ?2, 'tidy', '组会已开完', '2026-11-26 10:00 星期四', 'ready', ?3, 1, 1)",
            rusqlite::params![id, user, suggestions(serde_json::json!(true))],
        )
        .unwrap();
        drop(old);

        crate::backup::convert(&old_path, None).unwrap();
        let db = Db::open(&old_path).unwrap();
        let mark = |c: &Connection| {
            let j = crate::store::load_job(c, &user, id).unwrap().unwrap();
            assert_eq!((j.day, j.time), (None, None));
            serde_json::to_value(j.suggestions).unwrap()[0]["done"].clone()
        };
        assert_eq!(db.hold(|c| mark(c)), true);
        db.hold(|c| {
            c.execute(
                "UPDATE ai_jobs SET suggestions = ?1 WHERE id = ?2",
                rusqlite::params![suggestions(serde_json::json!("2026-11-25")), id],
            )
        })
        .unwrap();

        let snapshot = dir.join("snapshot.db");
        super::unpack(&super::take(&db, &dir).unwrap().bytes, &snapshot).unwrap();
        let c = Connection::open(&snapshot).unwrap();
        let version: i64 = c.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(version, i64::try_from(crate::db::MIGRATIONS.len()).unwrap());
        c.pragma_update(None, "user_version", version + 1).unwrap();
        assert!(crate::backup::convert(&snapshot, None).unwrap_err().is::<crate::db::Newer>());
        c.pragma_update(None, "user_version", version).unwrap();
        crate::backup::convert(&snapshot, None).unwrap();
        assert_eq!(mark(&c), "2026-11-25");
        drop((c, db));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_snapshot_read_in_keeps_which_session_here_registered_each_device() {
        let (db, dir) = (Db::open_in_memory().unwrap(), std::env::temp_dir().join(format!("nexttodo-snapshot-{}", uuid::Uuid::now_v7())));
        let device = |name: &str| (Some("s".to_owned()), name.to_owned());
        db.hold(|c| {
            let user = crate::local::local_user(c, 1).unwrap();
            c.execute_batch(&format!(
                "INSERT INTO tokens (id, user_id, kind, name, scope, secret_hash, created_at) VALUES ('s', '{user}', 'session', 'Chrome', 'write', x'00', 1);
                 INSERT INTO devices (id, owner_id, name, app, kind, pin, locked, session_id) VALUES ('019a4b2c-0000-7000-8000-000000000002', '{user}', 'Chrome', 'browser', 'computer', 1, 0, 's');"
            ))
            .unwrap();
        });
        let snapshot = super::take(&db, &dir).unwrap().bytes;
        // Read in as another device wrote it, with the device named since.
        let path = dir.join("read.db");
        super::unpack(&snapshot, &path).unwrap();
        Connection::open(&path).unwrap().execute("UPDATE devices SET name = 'Edge'", []).unwrap();
        db.hold(|c| crate::drive::unsent::swap(c, &path, 1, 1)).unwrap();
        let row = db.hold(|c| c.query_row("SELECT session_id, name FROM devices", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap());
        assert_eq!(row, device("Edge"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_snapshot_has_nothing_of_what_is_this_devices_own() {
        let (db, dir) = (Db::open_in_memory().unwrap(), std::env::temp_dir().join(format!("nexttodo-snapshot-{}", uuid::Uuid::now_v7())));
        db.hold(|c| {
            let user = crate::local::local_user(c, 1).unwrap();
            c.execute_batch(&format!(
                "UPDATE users SET password_hash = 'PASSWORD-SECRET';
                 INSERT INTO tokens (id, user_id, kind, name, scope, secret_hash, created_at) VALUES ('t', '{user}', 'api', 'agent', 'write', CAST('TOKEN-SECRET' AS BLOB), 1);
                 INSERT INTO tasks (id, owner_id, number, title, sort_key, created_at, updated_at) VALUES ('019a4b2c-0000-7000-8000-000000000001', '{user}', 1, 'SHARED-TITLE', 'a', 1, 1);
                 INSERT INTO mutations (id, owner_id, token_id, actor, packed, reply, created_at) VALUES ('m', '{user}', 't', 'agent', packed('[]', '[]'), 'REPLY-SECRET', 1);"
            ))
            .unwrap();
        });
        let mut bytes = Vec::new();
        GzDecoder::new(super::take(&db, &dir).unwrap().bytes.as_slice()).read_to_end(&mut bytes).unwrap();
        let has = |s: &str| bytes.windows(s.len()).any(|w| w == s.as_bytes());
        assert!(has("SHARED-TITLE"));
        for secret in ["PASSWORD-SECRET", "TOKEN-SECRET", "REPLY-SECRET"] {
            assert!(!has(secret), "{secret}");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}
