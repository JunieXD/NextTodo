//! Folders, and who they are shared with.

use std::collections::HashSet;

use nexttodo_core::model::{Folder, FolderId, PluginFolder, PluginId, Role, SortKey};
use rusqlite::{Connection, OptionalExtension, params};

use super::columns::{columns, insert, names, row, update};
use super::{SUBTREE, all};

columns!(Folder {
    id,
    parent_id,
    name,
    sort_key,
    created_at,
    updated_at,
    color,
    icon,
    description,
    sort_by,
    archived_at,
    plugin: (Option<PluginFolder>)
});

columns!(PluginFolder { id as "plugin", access, show: json, plugins });

/// A folder and its owner.
pub fn load_folder(c: &Connection, id: FolderId) -> rusqlite::Result<Option<(Folder, String)>> {
    c.query_row(&format!("SELECT {}, owner_id FROM folders WHERE id = ?1", names::<Folder>()), [id], |r| Ok((row(r)?, r.get("owner_id")?)))
        .optional()
}

/// As `Folder::named_among`, and the index `folders_name` (migration 078).
const NAMED_AMONG: &str = "CASE WHEN access = 'hidden' OR instr(show, '\"tree\"') = 0 THEN plugin ELSE '' END";

/// Whether another folder next to `f` that already has its name, if there is one, is archived.
pub fn folder_named(c: &Connection, owner: &str, f: &Folder) -> rusqlite::Result<Option<bool>> {
    c.query_row(
        &format!(
            "SELECT archived_at IS NOT NULL FROM folders WHERE owner_id = ?1 AND parent_id IS ?2 AND name = ?3 AND id <> ?4
             AND {NAMED_AMONG} = ?5"
        ),
        params![owner, f.parent_id, f.name, f.id, f.named_among()],
        |r| r.get(0),
    )
    .optional()
}

/// The names of `owner`'s folders at the root.
pub fn root_folder_names(c: &Connection, owner: &str) -> rusqlite::Result<HashSet<(String, String)>> {
    c.prepare(&format!("SELECT {NAMED_AMONG}, name FROM folders WHERE owner_id = ?1 AND parent_id IS NULL"))?
        .query_map([owner], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect()
}

/// Whether `owner` has a plugin's hidden folder (docs/design/plugins/folders.md).
pub fn has_hidden_folders(c: &Connection, owner: &str) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM folders WHERE owner_id = ?1 AND access = 'hidden')", [owner], |r| r.get(0))
}

/// The plugin's fenced folder `id` is, or is in: view-only, hidden, or not in the folder tree, at the root
/// (docs/design/plugins/folders.md).
pub fn plugin_area(c: &Connection, id: FolderId) -> rusqlite::Result<Option<PluginFolder>> {
    let sql = format!(
        "WITH RECURSIVE up(id, parent_id) AS (
             SELECT id, parent_id FROM folders WHERE id = ?1
             UNION ALL SELECT f.id, f.parent_id FROM folders f JOIN up ON f.id = up.parent_id)
         SELECT {} FROM folders WHERE id = (SELECT id FROM up WHERE parent_id IS NULL)
           AND (access IN ('view', 'hidden') OR (access = 'edit' AND instr(show, '\"tree\"') = 0))",
        names::<PluginFolder>()
    );
    c.query_row(&sql, [id], row).optional()
}

/// When the nearest folder around `id` was archived, if one is (docs/design.md#归档).
pub fn archived_around(c: &Connection, id: FolderId) -> rusqlite::Result<Option<i64>> {
    c.query_row(
        "WITH RECURSIVE up(id, far) AS (
             SELECT parent_id, 1 FROM folders WHERE id = ?1
             UNION ALL SELECT f.parent_id, far + 1 FROM folders f JOIN up ON f.id = up.id)
         SELECT archived_at FROM up JOIN folders f ON f.id = up.id WHERE archived_at IS NOT NULL ORDER BY far LIMIT 1",
        [id],
        |r| r.get(0),
    )
    .optional()
}

/// Whether folder `id` is archived, or is in one that is (docs/design.md#归档).
pub fn archived(c: &Connection, id: FolderId) -> rusqlite::Result<bool> {
    c.query_row(
        "WITH RECURSIVE up(id) AS (
             SELECT ?1 UNION ALL SELECT f.parent_id FROM folders f JOIN up ON f.id = up.id WHERE f.parent_id IS NOT NULL)
         SELECT EXISTS (SELECT 1 FROM folders WHERE id IN (SELECT id FROM up) AND archived_at IS NOT NULL)",
        [id],
        |r| r.get(0),
    )
}

/// The folders plugin `plugin` made its own among `owner`'s.
pub fn plugin_folders(c: &Connection, owner: &str, plugin: &PluginId) -> rusqlite::Result<Vec<FolderId>> {
    c.prepare("SELECT id FROM folders WHERE owner_id = ?1 AND plugin = ?2 ORDER BY id")?
        .query_map(params![owner, plugin], |r| r.get(0))?
        .collect()
}

pub fn folder_id_taken(c: &Connection, id: FolderId) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM folders WHERE id = ?1)", [id], |r| r.get(0))
}

pub fn insert_folder(c: &Connection, owner: &str, f: &Folder) -> rusqlite::Result<()> {
    // Its owner's, as is everything in it: one shared with others too.
    insert(c, "folders", owner, f)
}

/// Its owner along with it: moved to someone else's, it takes none of the names among those it was with.
pub fn update_folder(c: &Connection, owner: &str, f: &Folder) -> rusqlite::Result<()> {
    update(c, "folders", Some(owner), f)
}

/// Deletes the folder; its tasks, with their dependencies and completion records, go with it (foreign
/// key cascade).
pub fn delete_folder(c: &Connection, id: FolderId) -> rusqlite::Result<()> {
    c.execute("DELETE FROM folders WHERE id = ?1", [id])?;
    Ok(())
}

/// Folders in the subtree rooted at `id`, the deepest first.
pub fn subtree_folders(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<Folder>> {
    let sql = format!("{SUBTREE} SELECT {} FROM folders JOIN sub USING (id) ORDER BY sub.depth DESC, id", names::<Folder>());
    all(c, &sql, [id], row)
}

/// Gives everything in the subtree rooted at `id` to `owner`: the folders, and the dependencies
/// between the tasks there. The tasks go one by one, as their numbers change.
pub fn give_subtree(c: &Connection, id: FolderId, owner: &str) -> rusqlite::Result<()> {
    c.execute(&format!("{SUBTREE} UPDATE folders SET owner_id = ?2 WHERE id IN (SELECT id FROM sub)"), params![id, owner])?;
    c.execute(
        &format!(
            "{SUBTREE}, t AS (SELECT id FROM tasks WHERE folder_id IN (SELECT id FROM sub))
             UPDATE dependencies SET owner_id = ?2 WHERE before_id IN t AND after_id IN t"
        ),
        params![id, owner],
    )?;
    Ok(())
}

pub fn in_subtree(c: &Connection, root: FolderId, id: FolderId) -> rusqlite::Result<bool> {
    c.query_row(&format!("{SUBTREE} SELECT EXISTS (SELECT 1 FROM sub WHERE id = ?2)"), params![root, id], |r| r.get(0))
}

pub fn last_folder_key(c: &Connection, owner: &str, parent: Option<FolderId>) -> rusqlite::Result<Option<SortKey>> {
    c.query_row("SELECT max(sort_key) FROM folders WHERE owner_id = ?1 AND parent_id IS ?2", params![owner, parent], |r| r.get(0))
}

/// The shared folder `id` is in, or is.
pub fn shared_root(c: &Connection, id: FolderId) -> rusqlite::Result<Option<FolderId>> {
    c.query_row(
        "WITH RECURSIVE up(id, depth) AS (
             SELECT ?1, 0 UNION ALL SELECT f.parent_id, up.depth + 1 FROM folders f JOIN up ON f.id = up.id WHERE f.parent_id IS NOT NULL)
         SELECT id FROM up WHERE EXISTS (SELECT 1 FROM members WHERE folder_id = up.id) ORDER BY depth LIMIT 1",
        [id],
        |r| r.get(0),
    )
    .optional()
}

/// The shared folders in the subtree rooted at `id`, it included.
pub fn shared_within(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<FolderId>> {
    let mut stmt =
        c.prepare_cached(&format!("{SUBTREE} SELECT id FROM sub WHERE EXISTS (SELECT 1 FROM members WHERE folder_id = sub.id)"))?;
    stmt.query_map([id], |r| r.get(0))?.collect()
}

/// Whether `owner` shares another folder than `id` named `name`.
pub fn shared_name_taken(c: &Connection, owner: &str, name: &str, id: FolderId) -> rusqlite::Result<bool> {
    c.query_row(
        "SELECT EXISTS (SELECT 1 FROM folders f WHERE owner_id = ?1 AND name = ?2 AND id <> ?3
             AND EXISTS (SELECT 1 FROM members WHERE folder_id = f.id))",
        params![owner, name, id],
        |r| r.get(0),
    )
}

/// Who a folder is shared with, by user id in order.
pub fn members(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<String>> {
    c.prepare_cached("SELECT user_id FROM members WHERE folder_id = ?1 ORDER BY user_id")?.query_map([id], |r| r.get(0))?.collect()
}

/// Those of them who can only view it (docs/design/sharing.md), in order.
pub fn viewers(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<String>> {
    c.prepare_cached("SELECT user_id FROM members WHERE folder_id = ?1 AND role = 'view' ORDER BY user_id")?
        .query_map([id], |r| r.get(0))?
        .collect()
}

pub fn set_role(c: &Connection, id: FolderId, user: &str, role: Role) -> rusqlite::Result<()> {
    let role = match role {
        Role::Edit => "edit",
        Role::View => "view",
    };
    c.execute("UPDATE members SET role = ?3 WHERE folder_id = ?1 AND user_id = ?2", params![id, user, role])?;
    Ok(())
}

pub fn insert_member(c: &Connection, id: FolderId, user: &str) -> rusqlite::Result<()> {
    c.execute("INSERT INTO members (folder_id, user_id) VALUES (?1, ?2)", params![id, user])?;
    Ok(())
}

pub fn delete_member(c: &Connection, id: FolderId, user: &str) -> rusqlite::Result<()> {
    c.execute("DELETE FROM members WHERE folder_id = ?1 AND user_id = ?2", params![id, user])?;
    Ok(())
}
