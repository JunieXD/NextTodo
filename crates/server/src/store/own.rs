//! What a user has for themselves alone, seen by no one else: a table for each kind, a row to a key.

use nexttodo_core::model::{
    Badge, Card, CardFace, CardName, Change, DataKey, Date, Effect, FolderId, NextOrder, PluginBadge, PluginCard, PluginData, PluginId,
    PluginMark, ReminderHandle, TaskId,
};
use rusqlite::{Connection, OptionalExtension, Params, Row, Statement, ToSql, params};

use super::columns::{Bind, Columns, columns, invalid, names, one, put, row};
use super::{SHARED, SUBTREE, all, sees};

pub trait Own: Columns + Clone + PartialEq {
    const TABLE: &'static str;
    /// The columns it is found by among the user's, and listed in the order of: its first.
    const KEY: &'static [&'static str];
    /// A change of one.
    const EFFECT: fn(Change<Self>) -> Effect;

    /// As it is read back.
    fn kept(self) -> Self {
        self
    }
}

/// One about a task, `task_id` in its key, which goes along with the task.
pub trait OnTask: Own {}

macro_rules! own {
    ($($type:ident in $table:literal by $($key:literal),+;)+) => {
        $(impl Own for $type {
            const TABLE: &'static str = $table;
            const KEY: &'static [&'static str] = &[$($key),+];
            const EFFECT: fn(Change<Self>) -> Effect = Effect::$type;
        })+
    };
}

impl Own for PluginData {
    const TABLE: &'static str = "plugin_data";
    const KEY: &'static [&'static str] = &["plugin_id", "key"];
    const EFFECT: fn(Change<Self>) -> Effect = Effect::PluginData;

    fn kept(self) -> Self {
        PluginData::kept(self)
    }
}

own! {
    PluginBadge in "plugin_badges" by "task_id", "plugin_id";
    PluginMark in "plugin_marks" by "day", "plugin_id";
    PluginCard in "plugin_cards" by "plugin_id", "name";
    ReminderHandle in "reminder_handles" by "task_id";
    NextOrder in "next_order" by "task_id";
}

impl OnTask for PluginBadge {}
impl OnTask for ReminderHandle {}
impl OnTask for NextOrder {}

columns!(PluginBadge { task as "task_id", plugin as "plugin_id", badge: (Badge) });
columns!(Badge { text, color, place, html, rank, times: json });
columns!(PluginMark { day, plugin as "plugin_id", text, color });
columns!(PluginCard { plugin as "plugin_id", name, card: (Card) });
columns!(Card { face: (CardFace), later: json, tasks: json, rows: json });
columns!(CardFace { title, text, value, progress, html });
columns!(ReminderHandle { task as "task_id", at, until, asked });
columns!(NextOrder { task as "task_id", sort_key });

/// Its value has a text of its own, by which its size counts.
impl Columns for PluginData {
    fn names() -> Vec<&'static str> {
        vec!["plugin_id", "key", "value", "rev"]
    }

    fn read(r: &Row, i: &mut usize) -> rusqlite::Result<Self> {
        let (plugin, key, at) = (one(r, i)?, one(r, i)?, *i);
        let value: String = one(r, i)?;
        let value = serde_json::from_str(&value).map_err(|e| invalid(at, e))?;
        Ok(PluginData { rev: one(r, i)?, ..PluginData::new(plugin, key, value) })
    }

    fn bind(&self, to: &mut Bind) -> rusqlite::Result<()> {
        to(&self.plugin)?;
        to(&self.key)?;
        to(&self.text())?;
        to(&self.rev)
    }
}

/// The user's.
pub fn owned<T: Own>(c: &Connection, owner: &str) -> rusqlite::Result<Vec<T>> {
    picked(c, "owner_id = ?1", [owner])
}

/// Those of the user's that are plugin `plugin`'s.
pub fn owned_by<T: Own>(c: &Connection, owner: &str, plugin: &PluginId) -> rusqlite::Result<Vec<T>> {
    picked(c, "owner_id = ?1 AND plugin_id = ?2", params![owner, plugin])
}

/// Those of the user's on tasks they see.
pub(super) fn owned_on_seen<T: OnTask>(c: &Connection, user: &str) -> rusqlite::Result<Vec<T>> {
    let (columns, table, key) = (names::<T>(), T::TABLE, T::KEY.join(", "));
    let sql = format!(
        "{SHARED} SELECT {columns} FROM {table}
         WHERE owner_id = ?1 AND {} ORDER BY {key}",
        sees("task_id")
    );
    all(c, &sql, [user], row)
}

fn picked<T: Own>(c: &Connection, which: &str, p: impl Params) -> rusqlite::Result<Vec<T>> {
    all(c, &format!("SELECT {} FROM {} WHERE {which} ORDER BY {}", names::<T>(), T::TABLE, T::KEY.join(", ")), p, row)
}

/// Each user's on task `task`, with whose it is.
pub fn on_task<T: OnTask>(c: &Connection, task: TaskId) -> rusqlite::Result<Vec<(String, T)>> {
    of_users(c, "", "task_id = ?1", task)
}

/// Each user's on the tasks in the subtree rooted at `id`, with whose they are.
pub fn in_subtree_of<T: OnTask>(c: &Connection, id: FolderId) -> rusqlite::Result<Vec<(String, T)>> {
    of_users(c, SUBTREE, "task_id IN (SELECT id FROM tasks WHERE folder_id IN (SELECT id FROM sub))", id)
}

fn of_users<T: OnTask>(c: &Connection, with: &str, which: &str, id: impl ToSql) -> rusqlite::Result<Vec<(String, T)>> {
    let rest: String = T::KEY.iter().filter(|k| **k != "task_id").map(|k| format!(", {k}")).collect();
    let sql = format!("{with} SELECT {}, owner_id FROM {} WHERE {which} ORDER BY task_id, owner_id{rest}", names::<T>(), T::TABLE);
    all(c, &sql, [id], |r| Ok((r.get("owner_id")?, row(r)?)))
}

pub fn load_plugin_data(c: &Connection, owner: &str, plugin: &PluginId, key: &DataKey) -> rusqlite::Result<Option<PluginData>> {
    load(c, params![owner, plugin, key])
}

pub fn load_plugin_badge(c: &Connection, owner: &str, plugin: &PluginId, task: TaskId) -> rusqlite::Result<Option<PluginBadge>> {
    load(c, params![owner, task, plugin])
}

pub fn load_plugin_mark(c: &Connection, owner: &str, plugin: &PluginId, day: &Date) -> rusqlite::Result<Option<PluginMark>> {
    load(c, params![owner, day, plugin])
}

pub fn load_plugin_card(c: &Connection, owner: &str, plugin: &PluginId, name: &CardName) -> rusqlite::Result<Option<PluginCard>> {
    load(c, params![owner, plugin, name])
}

pub fn load_reminder_handle(c: &Connection, owner: &str, task: TaskId) -> rusqlite::Result<Option<ReminderHandle>> {
    load(c, params![owner, task])
}

pub fn load_next_order(c: &Connection, owner: &str, task: TaskId) -> rusqlite::Result<Option<NextOrder>> {
    load(c, params![owner, task])
}

/// The one of the owner and key given.
fn load<T: Own>(c: &Connection, key: impl Params) -> rusqlite::Result<Option<T>> {
    c.query_row(&format!("SELECT {} FROM {} WHERE {}", names::<T>(), T::TABLE, by_key::<T>()), key, row).optional()
}

/// The one there is now in the place of `t`.
pub fn in_place_of<T: Own>(c: &Connection, owner: &str, t: &T) -> rusqlite::Result<Option<T>> {
    let mut statement = c.prepare_cached(&format!("SELECT {} FROM {} WHERE {}", names::<T>(), T::TABLE, by_key::<T>()))?;
    bind_key(&mut statement, owner, t)?;
    statement.raw_query().next()?.map(row).transpose()
}

/// Of the owner first, then by its key.
fn by_key<T: Own>() -> String {
    let key: String = T::KEY.iter().enumerate().map(|(i, k)| format!(" AND {k} = ?{}", i + 2)).collect();
    format!("owner_id = ?1{key}")
}

/// Gives `statement` the owner and the key of `t`, whose columns come first.
fn bind_key<T: Own>(statement: &mut Statement, owner: &str, t: &T) -> rusqlite::Result<()> {
    statement.raw_bind_parameter(1, owner)?;
    let mut place = 1;
    t.bind(&mut |v| {
        place += 1;
        if place <= T::KEY.len() + 1 { statement.raw_bind_parameter(place, v) } else { Ok(()) }
    })
}

/// Puts `t` in place of the user's with its key.
pub fn put_own<T: Own>(c: &Connection, owner: &str, t: &T) -> rusqlite::Result<()> {
    put(c, T::TABLE, &format!("owner_id, {}", T::KEY.join(", ")), owner, t)
}

pub fn delete_own<T: Own>(c: &Connection, owner: &str, t: &T) -> rusqlite::Result<()> {
    let mut statement = c.prepare_cached(&format!("DELETE FROM {} WHERE {}", T::TABLE, by_key::<T>()))?;
    bind_key(&mut statement, owner, t)?;
    statement.raw_execute()?;
    Ok(())
}
