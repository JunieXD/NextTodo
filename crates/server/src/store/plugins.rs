//! The user's plugins; what those keep is in `own`.

use std::collections::HashSet;

use nexttodo_core::model::{AiUse, BuiltIn, Change, DataKey, Enabled, FileId, MutationId, Plugin, PluginData, PluginId};
use rusqlite::{Connection, OptionalExtension, params};

use super::columns::{Json, columns, json_text, names, put, row};
use super::{all, in_use, unused};

/// `NOT NULL` in the table.
impl Json for Enabled {
    fn column(&self) -> Option<String> {
        Some(json_text(self))
    }

    fn of(column: Option<String>) -> serde_json::Result<Self> {
        serde_json::from_str(&column.unwrap_or_default())
    }
}

columns!(Plugin { id, on as "\"on\"": json, package: json, scope: json, auto_update, ai });

/// The user's plugins whose being on is set.
pub fn plugins(c: &Connection, owner: &str) -> rusqlite::Result<Vec<Plugin>> {
    all(c, &format!("SELECT {} FROM plugins WHERE owner_id = ?1 ORDER BY id", names::<Plugin>()), [owner], row)
}

/// Every user's plugins installed from GitHub, and whose each is.
pub fn github_plugins(c: &Connection) -> rusqlite::Result<Vec<(String, Plugin)>> {
    let sql = format!("SELECT {}, owner_id FROM plugins WHERE package IS NOT NULL ORDER BY id", names::<Plugin>());
    let plugins = all(c, &sql, [], |r| Ok((r.get("owner_id")?, row(r)?)))?;
    Ok(plugins.into_iter().filter(|(_, p): &(String, Plugin)| p.id.github()).collect())
}

/// Keeps how the daily check for newer versions went `at` for each of `plugins`: why it failed, or that it didn't;
/// those no one has from GitHub any more go.
pub fn put_checks(c: &mut Connection, plugins: &[(PluginId, Option<String>)], at: i64) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    tx.execute("DELETE FROM plugin_check_failures WHERE plugin_id NOT IN (SELECT id FROM plugins WHERE package IS NOT NULL)", [])?;
    for (id, failure) in plugins {
        match failure {
            Some(reason) => tx.execute(
                "INSERT OR REPLACE INTO plugin_check_failures (plugin_id, at, reason) VALUES (?1, ?2, ?3)",
                params![id, at, reason],
            )?,
            None => tx.execute("DELETE FROM plugin_check_failures WHERE plugin_id = ?1", [id])?,
        };
    }
    tx.commit()
}

/// When the last daily check of `owner`'s plugin `id` for a newer version failed, and why, if it did.
pub fn check_failure(c: &Connection, owner: &str, id: &PluginId) -> rusqlite::Result<Option<(i64, String)>> {
    c.query_row(
        "SELECT f.at, f.reason FROM plugin_check_failures f JOIN plugins p ON p.id = f.plugin_id WHERE p.owner_id = ?1 AND f.plugin_id = ?2",
        params![owner, id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
}

pub fn load_plugin(c: &Connection, owner: &str, id: &PluginId) -> rusqlite::Result<Option<Plugin>> {
    c.query_row(&format!("SELECT {} FROM plugins WHERE owner_id = ?1 AND id = ?2", names::<Plugin>()), params![owner, id], row).optional()
}

/// Turns built-in plugin `b` on where `on` says, unless it is so: the change, if any.
pub fn set_plugin(c: &Connection, owner: &str, b: BuiltIn, on: Enabled) -> rusqlite::Result<Option<Change<Plugin>>> {
    let id = PluginId::from(b);
    let before = load_plugin(c, owner, &id)?;
    let after = Plugin { id, on, package: None, scope: None, auto_update: true, ai: AiUse::default() };
    if before.as_ref() == Some(&after) {
        return Ok(None);
    }
    put_plugin(c, owner, before.as_ref(), &after)?;
    Ok(Some(match before {
        Some(before) => Change::Updated { before, after },
        None => Change::Created(after),
    }))
}

/// The files of the packages plugin `p` keeps.
fn plugin_files(p: Option<&Plugin>) -> HashSet<FileId> {
    p.into_iter().flat_map(|p| p.files().map(|(f, _)| f)).collect()
}

/// Puts plugin `after` in place of `before`: the files of the packages it keeps are in use, those only
/// `before` kept no longer.
pub fn put_plugin(c: &Connection, owner: &str, before: Option<&Plugin>, after: &Plugin) -> rusqlite::Result<()> {
    put(c, "plugins", "owner_id, id", owner, after)?;
    let (was, is) = (plugin_files(before), plugin_files(Some(after)));
    for &f in was.difference(&is) {
        unused(c, f)?;
    }
    for &f in is.difference(&was) {
        in_use(c, f)?;
    }
    Ok(())
}

/// Deletes plugin `p`, the files of its packages no longer kept.
pub fn delete_plugin(c: &Connection, owner: &str, p: &Plugin) -> rusqlite::Result<()> {
    c.execute("DELETE FROM plugins WHERE owner_id = ?1 AND id = ?2", params![owner, p.id])?;
    // What agents asked of it goes too: none of it runs when it comes back.
    c.execute("DELETE FROM plugin_runs WHERE owner_id = ?1 AND plugin_id = ?2", params![owner, p.id])?;
    plugin_files(Some(p)).into_iter().try_for_each(|f| unused(c, f))
}

/// Whether plugin `plugin` keeps anything, installed or removed with its data kept: data, or hidden
/// folders (docs/design/plugins/folders.md).
pub fn has_plugin_data(c: &Connection, owner: &str, plugin: &PluginId) -> rusqlite::Result<bool> {
    c.query_row(
        "SELECT EXISTS (SELECT 1 FROM plugin_data WHERE owner_id = ?1 AND plugin_id = ?2)
             OR EXISTS (SELECT 1 FROM folders WHERE owner_id = ?1 AND plugin = ?2 AND access = 'hidden')",
        params![owner, plugin],
        |r| r.get(0),
    )
}

/// The plugins that keep anything, as `has_plugin_data`, by ID.
pub fn plugins_keeping(c: &Connection, owner: &str) -> rusqlite::Result<Vec<PluginId>> {
    c.prepare("SELECT plugin_id FROM plugin_data WHERE owner_id = ?1 UNION SELECT plugin FROM folders WHERE owner_id = ?1 AND access = 'hidden' ORDER BY 1")?
        .query_map([owner], |r| r.get(0))?
        .collect()
}

/// Change `id` set what is under `d`'s key now.
pub fn set_rev(c: &Connection, owner: &str, d: &PluginData, id: MutationId) -> rusqlite::Result<()> {
    c.execute("UPDATE plugin_data SET rev = ?4 WHERE owner_id = ?1 AND plugin_id = ?2 AND key = ?3", params![owner, d.plugin, d.key, id])?;
    Ok(())
}

/// How much plugin `plugin` keeps under keys other than `key`, as `PluginData::size` counts it.
pub fn data_size(c: &Connection, owner: &str, plugin: &PluginId, key: &DataKey) -> rusqlite::Result<usize> {
    c.query_row(
        "SELECT coalesce(sum(length(CAST(key AS BLOB)) + length(CAST(value AS BLOB))), 0) FROM plugin_data
         WHERE owner_id = ?1 AND plugin_id = ?2 AND key != ?3",
        params![owner, plugin, key],
        |r| r.get::<_, i64>(0).map(|n| usize::try_from(n).expect("a size")),
    )
}

/// How many days plugin `plugin` marks.
pub fn count_marks(c: &Connection, owner: &str, plugin: &PluginId) -> rusqlite::Result<usize> {
    c.query_row("SELECT count(*) FROM plugin_marks WHERE owner_id = ?1 AND plugin_id = ?2", params![owner, plugin], |r| r.get::<_, i64>(0))
        .map(|n| n as usize)
}
