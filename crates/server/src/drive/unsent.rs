//! The changes made here and not in the drive yet (docs/local/drive.md#先存本机). Each is made on the data as it is here, answered, and
//! kept in `unsent` with what takes it back. So the data here is always the drive's, as far as read in, with these on top in the order
//! they were made. What other devices wrote goes in under them: they are taken back, the last first, and made again after.

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};
use std::path::Path;
#[cfg(not(target_family = "wasm"))]
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

use flate2::Compression;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use nexttodo_core::board::Now;
use nexttodo_core::i18n;
use nexttodo_core::model::{Change, Date, Effect, FileId, Language, Link, MutationId, Time};
use nexttodo_core::ops::Op;
#[cfg(not(target_family = "wasm"))]
use rusqlite::session::{ConflictAction, ConflictType, Session, invert_strm};
use rusqlite::types::Type;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

use super::commit::{Commit, Item, LogCleared, Made, Numbers};
use super::place::Place;
use super::request::{Request, Tried, Work, try_out};
use super::{replay, snapshot};
use crate::ai::settings::{self, Synced};
use crate::error::ApiError;
use crate::files::Files;
use crate::mutate::{self, Actor};
use crate::tools::write;
use crate::{db, log, store};

/// How many numbers are set aside for this device at once, and how few are left when the next are.
const NUMBERS: i64 = 100;
pub(super) const FEW_NUMBERS: i64 = NUMBERS / 2;

/// Why the drive's commits were not written here.
#[derive(Debug)]
pub(super) enum Wrong {
    Here(ApiError),
    /// What was changed here is not as it was left: the data is to be made anew from the drive's (docs/local/drive.md#自查).
    Astray,
}

impl<E: Into<ApiError>> From<E> for Wrong {
    fn from(e: E) -> Self {
        Wrong::Here(e.into())
    }
}

/// What a change was made from besides what it says itself, as `unsent` keeps it to make it again: the day and time; and AI configs as
/// asked for, those given without a key taking the one kept for them then.
#[derive(Serialize, Deserialize)]
struct MadeFrom {
    today: Date,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    time: Option<Time>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    settings: Option<Synced>,
}

/// A change made here and not in the drive yet.
struct Unsent {
    /// Its place among them; none till it is kept.
    n: Option<i64>,
    item: Item,
    from: MadeFrom,
    token_id: String,
    seq: Option<i64>,
    reply: Option<String>,
}

impl Unsent {
    fn own(&self) -> Own<'_> {
        Own { token_id: &self.token_id, tool: None }
    }
}

/// What is asked for, made here or not.
pub(super) enum Here {
    /// Made, or turned down, and answered: whether anything is new to go into the drive.
    Answered { made: bool },
    /// It doesn't hold on the data as it is here: turned down for the error, unless what is new in the drive makes a difference.
    Failed(Request, ApiError),
    /// It needs more numbers than are set aside for this device: into the drive first.
    ToDrive(Request),
}

/// Makes `r` here, to go into the drive after, and answers it.
pub(super) fn make(c: &mut Connection, files: &Files, mut r: Request, now: i64) -> Result<Here, ApiError> {
    // On those made before.
    resume(c, now)?;
    let language = r.language;
    i18n::answering_blocking(language, || {
        // Off as syncing stops meanwhile, or is still being turned on.
        let syncing: bool = c.query_row("SELECT EXISTS (SELECT 1 FROM sync_state)", [], |r| r.get(0))?;
        let next = next_number(c)?;
        let mut trial = c.transaction()?;
        let tried = try_out(&mut trial, &r, files, now);
        let ran_out = syncing && next_number(&trial)? != next;
        // Rolled back: written as every device writes it, so that all have the same.
        drop(trial);
        let (item, local) = match tried {
            Err(e) => return Ok(Here::Failed(r, e)),
            Ok(Tried::Preview(output)) => {
                r.show(output);
                return Ok(Here::Answered { made: false });
            }
            Ok(Tried::Moot) => {
                r.moot();
                return Ok(Here::Answered { made: false });
            }
            Ok(Tried::Before) => {
                r.answer(c)?;
                return Ok(Here::Answered { made: false });
            }
            Ok(Tried::Made(..)) if ran_out => return Ok(Here::ToDrive(r)),
            Ok(Tried::Made(item, local)) => (item, local),
        };
        let tx = c.transaction()?;
        let (user, own) = (user(&tx)?, r.own());
        if syncing {
            upload(&tx, item.attached())?;
        }
        let (seq, undo) = kept(&tx, |c| Ok(write_in(c, &user, "", &item, Some(&own), None)?.seq))?;
        if syncing {
            let reply =
                seq.map(|seq| tx.query_row("SELECT reply FROM mutations WHERE seq = ?1", [seq], |r| r.get(0))).transpose()?.flatten();
            let settings = if let Work::AiSettings { settings, .. } = &r.work { settings.clone() } else { None };
            let from = MadeFrom { today: local.today, time: local.time, settings };
            keep(&tx, &Unsent { n: None, item, from, token_id: own.token_id.to_owned(), seq, reply }, &undo)?;
        }
        tx.commit()?;
        r.answer(c)?;
        Ok(Here::Answered { made: true })
    })
}

/// How many changes made here are not in the drive yet.
pub(super) fn count(c: &Connection) -> rusqlite::Result<usize> {
    c.query_row("SELECT count(*) FROM unsent", [], |r| r.get(0)).map(|n: i64| usize::try_from(n).expect("a count"))
}

/// How many of them the user would know of: not those of nothing but what each device says of itself as it starts and is locked,
/// `device.set`.
pub(super) fn theirs(c: &Connection) -> rusqlite::Result<usize> {
    const THEIRS: &str = "SELECT count(*) FROM unsent LEFT JOIN log USING (seq)
        WHERE ops IS NULL OR EXISTS (SELECT 1 FROM json_each(ops) WHERE json_extract(value, '$.op') <> 'device.set')";
    c.query_row(THEIRS, [], |r| r.get(0)).map(|n: i64| usize::try_from(n).expect("a count"))
}

/// The first `most` changes made here and not in the drive yet, as they go into a commit.
pub(super) fn first(c: &Connection, most: usize) -> rusqlite::Result<Vec<Item>> {
    c.prepare_cached("SELECT item FROM unsent ORDER BY n")?.query_map([], |r| Ok(item(r)?.sent()))?.take(most).collect()
}

/// How many numbers are left of those set aside for this device (docs/local/drive.md#编号).
pub(super) fn numbers_left(c: &Connection) -> rusqlite::Result<i64> {
    c.query_row("SELECT coalesce(sum(until - next), 0) FROM own_numbers", [], |r| r.get(0))
}

/// More of them, from the next number there is.
pub(super) fn numbers(c: &Connection) -> rusqlite::Result<Numbers> {
    let from = next_number(c)?;
    Ok(Numbers { device: device(c)?, from, until: from + NUMBERS })
}

/// Sets `numbers` aside, for this device if they are for `device`, this one.
pub(super) fn set_aside(c: &Connection, numbers: &Numbers, device: &str) -> rusqlite::Result<()> {
    c.execute("UPDATE users SET next_task_number = max(next_task_number, ?1)", [numbers.until])?;
    if numbers.device == device {
        c.execute("INSERT OR IGNORE INTO own_numbers (until, next) VALUES (?1, ?2)", params![numbers.until, numbers.from])?;
    }
    Ok(())
}

/// What comes from the drive.
#[derive(Clone, Copy)]
pub(super) struct Coming<'a> {
    /// The next ones, up to `number`.
    pub commits: &'a [Commit],
    pub number: i64,
    /// The files they attach that are here.
    pub here: &'a [FileId],
    /// The requests they may answer: logged with their tokens, and a tool's answer kept with its change.
    pub asked: &'a [Request],
}

/// Writes what is `coming` here, under the changes not in the drive yet; those of these it has are there now. Gives the files it cleared.
pub(super) fn advance(c: &mut Connection, coming: Coming, now: i64) -> Result<Vec<FileId>, Wrong> {
    let mut mine: VecDeque<Unsent> = list(c)?.into();
    let items = || coming.commits.iter().flat_map(|commit| &commit.items);
    // As far as they are the next of these, as they are here, they are here already.
    let others = |i: &&Item| !rests_on_nothing(i);
    let lead = items().filter(others).zip(&mine).take_while(|(i, u)| as_is(i) == as_is(&u.item.clone().sent())).count();
    if aside(c)? {
        return written(c, coming, mine, None, now);
    }
    if lead == mine.len() || lead == items().filter(others).count() {
        return written(c, coming, mine, Some(lead), now);
    }
    take_back(c, mine.make_contiguous())?;
    let written = written(c, coming, mine, None, now);
    if written.is_err() {
        // Not missing here till it goes in.
        resume(c, now)?;
    }
    written
}

/// `advance`, the first `lead` of `mine`, which are here, being the first of what is coming; or with all of these taken back, to be made
/// again after.
fn written(
    c: &mut Connection,
    Coming { commits, number, here, asked }: Coming,
    mut mine: VecDeque<Unsent>,
    lead: Option<usize>,
    now: i64,
) -> Result<Vec<FileId>, Wrong> {
    let mut tx = c.transaction()?;
    let (user, device) = (user(&tx)?, device(&tx)?);
    // The first with an id made its change, a retry in the same commit gets its answer.
    let own: HashMap<MutationId, Own> = asked.iter().rev().filter_map(|r| Some((r.id()?, r.own()))).collect();
    let (mut cleared, mut order, again, mut left) = (Vec::new(), Order::default(), lead.is_none(), lead.unwrap_or(0));
    for item in commits.iter().flat_map(|commit| &commit.items) {
        let at = if again { mine.iter().position(|u| same(item, &u.item)) } else { (left > 0 && !rests_on_nothing(item)).then_some(0) };
        if let Some(u) = at.and_then(|at| mine.remove(at)) {
            if again {
                let seq = order.place(&u, Some(item));
                let done = write_in(&tx, &user, &device, item, Some(&u.own()), seq)?;
                told(&tx, &u, done.seq)?;
            }
            left = left.saturating_sub(1);
            tx.execute("DELETE FROM unsent WHERE n = ?1", [u.n])?;
            continue;
        }
        let own = item.id().and_then(|id| own.get(&id));
        upload(&tx, item.attached().filter(|file| here.contains(file)))?;
        cleared.extend(write_in(&tx, &user, &device, item, own, None)?.cleared);
        order.others(item);
    }
    if again {
        make_again(&mut tx, &user, mine, order, now)?;
    }
    tx.execute("UPDATE sync_state SET applied = ?1, aside = 0", [number])?;
    tx.commit()?;
    Ok(cleared)
}

/// Puts the data of the database at `path`, the drive's up to commit `number` of the generation `place`, in place of the shared data here,
/// with the changes not there yet made again on it. Where that is all of the generation, its last commit says so there.
pub(super) fn swap(c: &mut Connection, files: &Files, path: &Path, place: &Place, number: i64, now: i64) -> Result<(), ApiError> {
    let mine = list(c)?;
    c.execute("ATTACH DATABASE ?1 AS s", [path.to_str().expect("data directory path is UTF-8")])?;
    let swapped = swapped(c, files, mine, place, number, now);
    c.execute("DETACH DATABASE s", [])?;
    swapped
}

fn swapped(c: &mut Connection, files: &Files, mine: Vec<Unsent>, place: &Place, number: i64, now: i64) -> Result<(), ApiError> {
    let mut tx = c.transaction()?;
    let user = user(&tx)?;
    let mut left = VecDeque::new();
    for u in mine {
        let there = match u.item.id() {
            Some(id) => tx.query_row("SELECT EXISTS (SELECT 1 FROM s.mutations WHERE id = ?1)", [id], |r| r.get(0))?,
            None => false,
        };
        if there {
            // It went in with a commit no answer came to: as it was then, should it have been made again here since.
            let columns = "actor, plugin, created_at, packed";
            let as_there =
                format!("UPDATE main.mutations SET ({columns}) = (SELECT {columns} FROM s.mutations WHERE id = ?1) WHERE id = ?1");
            tx.execute(&as_there, [u.item.id()])?;
            tx.execute("DELETE FROM unsent WHERE n = ?1", [u.n])?;
            continue;
        }
        // Uploaded here and not attached yet, as before it.
        for file in u.item.attached() {
            tx.execute("UPDATE main.files SET staged = 1, unused_at = created_at, old_of = NULL WHERE id = ?1", [file])?;
        }
        left.push_back(u);
    }
    let new = "SELECT id FROM s.files WHERE NOT purged AND id NOT IN (SELECT id FROM main.files WHERE NOT staged)";
    let new: Vec<FileId> = tx.prepare(new)?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    upload(&tx, files.those_here(new)?)?;
    snapshot::replace(&tx)?;
    make_again(&mut tx, &user, left, Order::anew(), now)?;
    // Every page downloads everything again.
    db::cut_seq(&tx, 0)?;
    let there = "UPDATE main.sync_state SET generation = ?1, place = ?2, applied = ?3, aside = 0, moved = (SELECT moved FROM s.sync_state)";
    tx.execute(there, params![place.id, place.json(), number])?;
    tx.commit()?;
    Ok(())
}

/// Writes `commits`, the last being `number`, into `c`, a copy of the drive's data as of the one before them.
pub(super) fn read_in(c: &mut Connection, commits: &[Commit], number: i64) -> Result<(), ApiError> {
    let tx = c.transaction()?;
    let user = user(&tx)?;
    for item in commits.iter().flat_map(|commit| &commit.items) {
        write_in(&tx, &user, "", item, None, None)?;
    }
    tx.execute("UPDATE sync_state SET applied = ?1", [number])?;
    tx.commit()?;
    Ok(())
}

/// Makes the changes again that were taken back, should the app have stopped before it did.
pub(super) fn resume(c: &mut Connection, now: i64) -> Result<(), ApiError> {
    if !aside(c)? {
        return Ok(());
    }
    let number = c.query_row("SELECT applied FROM sync_state", [], |r| r.get(0))?;
    match advance(c, Coming { commits: &[], number, here: &[], asked: &[] }, now) {
        Ok(_) => Ok(()),
        Err(Wrong::Here(e)) => Err(e),
        Err(Wrong::Astray) => unreachable!("they are taken back already"),
    }
}

/// Takes the data in `c` out of the drive's history, as it is: with the changes made here, those not there yet too.
pub(crate) fn out(c: &mut Connection, now: i64) -> Result<(), ApiError> {
    resume(c, now)?;
    let own = "DELETE FROM sync_state; DELETE FROM sync_runs; DELETE FROM unsent; DELETE FROM own_numbers; DELETE FROM to_upload;";
    Ok(c.execute_batch(own)?)
}

/// Takes the changes not in the drive yet back in `c`, a copy of the database no one else has open: the drive's data as read in.
pub(super) fn without(c: &mut Connection) -> Result<(), Wrong> {
    if !aside(c)? {
        let mine = list(c)?;
        take_back(c, &mine)?;
    }
    Ok(())
}

fn aside(c: &Connection) -> rusqlite::Result<bool> {
    Ok(c.query_row("SELECT aside FROM sync_state", [], |r| r.get(0)).optional()?.unwrap_or(false))
}

fn user(c: &Connection) -> rusqlite::Result<String> {
    c.query_row("SELECT id FROM main.users", [], |r| r.get(0))
}

fn device(c: &Connection) -> rusqlite::Result<String> {
    c.query_row("SELECT device FROM sync_state", [], |r| r.get(0))
}

/// The next number for a task there is, but for those set aside for this device.
fn next_number(c: &Connection) -> rusqlite::Result<i64> {
    c.query_row("SELECT next_task_number FROM users", [], |r| r.get(0))
}

pub(super) fn item(r: &rusqlite::Row) -> rusqlite::Result<Item> {
    let mut json = Vec::new();
    let failed = |e: Box<dyn std::error::Error + Send + Sync>| rusqlite::Error::FromSqlConversionFailure(0, Type::Blob, e);
    ZlibDecoder::new(r.get_ref(0)?.as_blob()?).read_to_end(&mut json).map_err(|e| failed(e.into()))?;
    serde_json::from_slice(&json).map_err(|e| failed(e.into()))
}

fn packed(item: &Item) -> Vec<u8> {
    let mut packed = ZlibEncoder::new(Vec::new(), Compression::default());
    packed.write_all(&serde_json::to_vec(item).expect("plain data")).expect("written to memory");
    packed.finish().expect("written to memory")
}

fn list(c: &Connection) -> rusqlite::Result<Vec<Unsent>> {
    c.prepare_cached("SELECT item, n, made_from, token_id, seq, reply FROM unsent ORDER BY n")?
        .query_map([], |r| {
            let from: String = r.get(2)?;
            let from = serde_json::from_str(&from).map_err(|e| rusqlite::Error::FromSqlConversionFailure(2, Type::Text, e.into()))?;
            Ok(Unsent { item: item(r)?, n: Some(r.get(1)?), from, token_id: r.get(3)?, seq: r.get(4)?, reply: r.get(5)? })
        })?
        .collect()
}

/// Keeps `u`, just made, for the drive, `undo` taking it back: anew, or in its place.
fn keep(c: &Connection, u: &Unsent, undo: &[u8]) -> rusqlite::Result<()> {
    let from = serde_json::to_string(&u.from).expect("plain data");
    c.prepare_cached("INSERT OR REPLACE INTO unsent (n, item, made_from, token_id, seq, reply, undo) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")?
        .execute(params![u.n, packed(&u.item), from, u.token_id, u.seq, u.reply, undo])?;
    Ok(())
}

/// Whether `item` does nothing to the data, for the changes made here to be under it or over it all the same.
fn rests_on_nothing(item: &Item) -> bool {
    matches!(item, Item::Numbers(_) | Item::Moved(_))
}

/// All an item says.
fn as_is(item: &Item) -> serde_json::Value {
    serde_json::to_value(item).expect("plain data")
}

/// Whether the drive's `a` is the change `b` made here, though what it does may be another since: made again meanwhile, as the app started.
fn same(a: &Item, b: &Item) -> bool {
    match (a.id(), b.id()) {
        (None, None) => as_is(a) == as_is(b),
        (a, b) => a == b,
    }
}

/// The browser syncs through no drive (docs/local/web.md#不做).
#[cfg(target_family = "wasm")]
fn kept<T>(c: &Connection, f: impl FnOnce(&Connection) -> Result<T, ApiError>) -> Result<(T, Vec<u8>), ApiError> {
    Ok((f(c)?, Vec::new()))
}

#[cfg(target_family = "wasm")]
fn taken_back(_: &mut Connection, _: &[Unsent]) -> Result<(), Wrong> {
    Err(Wrong::Astray)
}

/// Runs `f`, and gives what takes back all it did to what the drive has, and to the log.
#[cfg(not(target_family = "wasm"))]
fn kept<T>(c: &Connection, f: impl FnOnce(&Connection) -> Result<T, ApiError>) -> Result<(T, Vec<u8>), ApiError> {
    let mut session = Session::new(c)?;
    session.table_filter(Some(snapshot::goes_back as fn(&str) -> bool));
    session.attach::<&str>(None)?;
    let done = f(c)?;
    let (mut did, mut undo) = (Vec::new(), Vec::new());
    session.changeset_strm(&mut did)?;
    invert_strm(&mut did.as_slice(), &mut undo)?;
    Ok((done, undo))
}

/// Takes `mine` back, the last first. With foreign keys off, in a transaction of its own: on, deleting a folder made here would take a
/// task moved into it along, which is to go back where it was. `sync_state.aside` says so till they are made again.
fn take_back(c: &mut Connection, mine: &[Unsent]) -> Result<(), Wrong> {
    c.pragma_update(None, "foreign_keys", false)?;
    let taken = taken_back(c, mine);
    c.pragma_update(None, "foreign_keys", true)?;
    taken
}

#[cfg(not(target_family = "wasm"))]
fn taken_back(c: &mut Connection, mine: &[Unsent]) -> Result<(), Wrong> {
    let tx = c.transaction()?;
    for u in mine.iter().rev() {
        let undo: Vec<u8> = tx.query_row("SELECT undo FROM unsent WHERE n = ?1", [u.n], |r| r.get(0))?;
        let stuck = Arc::new(AtomicBool::new(false));
        let seen = stuck.clone();
        let applied = tx.apply_strm(&mut undo.as_slice(), None::<fn(&str) -> bool>, move |kind, item| {
            let table = item.op().map(|op| op.table_name().to_owned()).unwrap_or_default();
            match kind {
                // The log is cleared by its age and by hand meanwhile, a session here signed out: put back all the same.
                ConflictType::SQLITE_CHANGESET_DATA | ConflictType::SQLITE_CHANGESET_CONFLICT if snapshot::own_too(&table) => {
                    ConflictAction::SQLITE_CHANGESET_REPLACE
                }
                ConflictType::SQLITE_CHANGESET_NOTFOUND if snapshot::own_too(&table) => ConflictAction::SQLITE_CHANGESET_OMIT,
                _ => {
                    tracing::error!(?kind, table, "a change made here can't be taken back");
                    seen.store(true, Ordering::Relaxed);
                    ConflictAction::SQLITE_CHANGESET_ABORT
                }
            }
        });
        if stuck.load(Ordering::Relaxed) {
            return Err(Wrong::Astray);
        }
        applied?;
    }
    tx.execute("UPDATE sync_state SET aside = 1", [])?;
    tx.commit()?;
    Ok(())
}

/// Which numbers changes made here have in the log, made again. The pages were told of them by the ones they had: those as they were,
/// with nothing changed that others did, keep theirs, up to the first that is not so.
struct Order {
    keeps: bool,
    /// What was changed since: by others, and by the changes given new numbers.
    changed: HashSet<Thing>,
    /// What the pages were told these changed, in those that got new numbers or came to nothing.
    told: HashSet<Thing>,
}

impl Default for Order {
    fn default() -> Self {
        Order { keeps: true, changed: HashSet::new(), told: HashSet::new() }
    }
}

impl Order {
    /// For all of them new ones.
    fn anew() -> Self {
        Order { keeps: false, ..Order::default() }
    }

    /// Another device's `item` went in.
    fn others(&mut self, item: &Item) {
        self.changed.extend(item.effects().iter().map(thing));
        // Every page downloads everything again.
        self.keeps &= !matches!(item, Item::ClearLog(_));
    }

    /// The number of `u`, made again as `now`; none for the next, or as it takes none.
    fn place(&mut self, u: &Unsent, now: Option<&Item>) -> Option<i64> {
        let effects = now.map_or(&[][..], Item::effects);
        self.keeps &= effects == u.item.effects() && effects.iter().all(|e| !self.changed.contains(&thing(e)));
        if self.keeps {
            return u.seq;
        }
        self.told.extend(u.item.effects().iter().map(thing));
        self.changed.extend(effects.iter().map(thing));
        None
    }

    /// Whether pages have something changed here that nothing they are told of now sets right.
    fn stale(&self) -> bool {
        !self.told.is_subset(&self.changed)
    }
}

/// What an effect is on, told apart from all else there is: whatever was told of it before, one tells how it is after.
pub(super) type Thing = (&'static str, String);

pub(super) fn thing(e: &Effect) -> Thing {
    fn of<T: Clone>(change: &Change<T>) -> &T {
        match change {
            Change::Created(t) | Change::Deleted(t) | Change::Updated { after: t, .. } => t,
        }
    }
    fn link<T: Clone>(link: &Link<T>) -> &T {
        match link {
            Link::Added(t) | Link::Removed(t) => t,
        }
    }
    match e {
        Effect::Folder(x) => ("folder", of(x).id.to_string()),
        Effect::Task(x) => ("task", of(x).id.to_string()),
        Effect::Dependency(x) => ("dependency", format!("{} {}", link(x).before, link(x).after)),
        Effect::Completion(x) => ("completion", format!("{} {} {}", link(x).task_id, link(x).due.as_str(), link(x).again)),
        Effect::Attachment(x) => ("attachment", of(x).id.to_string()),
        Effect::AiJob(x) => ("ai_job", of(x).id.to_string()),
        Effect::Share(x) => ("share", of(x).folder_id.to_string()),
        Effect::Person(x) => ("person", of(x).id.clone()),
        Effect::Prefs(_) => ("prefs", String::new()),
        Effect::Device(x) => ("device", of(x).id.to_string()),
        Effect::Plugin(x) => ("plugin", of(x).id.as_str().to_owned()),
        Effect::PluginData(x) => ("plugin_data", format!("{} {}", of(x).plugin.as_str(), of(x).key.as_str())),
        Effect::PluginBadge(x) => ("plugin_badge", format!("{} {}", of(x).plugin.as_str(), of(x).task)),
        Effect::PluginMark(x) => ("plugin_mark", format!("{} {}", of(x).plugin.as_str(), of(x).day.as_str())),
        Effect::PluginCard(x) => ("plugin_card", format!("{} {}", of(x).plugin.as_str(), of(x).name.as_str())),
        Effect::ReminderHandle(x) => ("reminder_handle", of(x).task.to_string()),
        Effect::NextOrder(x) => ("next_order", of(x).task.to_string()),
    }
}

/// Makes `mine`, taken back, again on the data as it is now, in order. Those that no longer hold come to nothing, which `dropped` keeps
/// for the user to be told of (dropped.rs).
fn make_again(tx: &mut Transaction, user: &str, mine: VecDeque<Unsent>, mut order: Order, now: i64) -> Result<(), ApiError> {
    // Told already, none changes the number of a task.
    for e in mine.iter().flat_map(|u| u.item.effects()) {
        if let Effect::Task(Change::Created(t)) = e {
            tx.execute("INSERT OR IGNORE INTO given_numbers (task_id, number) VALUES (?1, ?2)", params![t.id, t.number])?;
        }
    }
    let mut gone: Vec<(Unsent, ApiError)> = Vec::new();
    for mut u in mine {
        // Rolled back as it is dropped: written as every device writes it, so that all have the same.
        let made = {
            let trial = tx.savepoint()?;
            again(&trial, user, &u)
        };
        let item = match made {
            Ok(item) => item,
            // The database's: they are made again once it is right.
            Err(e) if e.is_internal() => return Err(e),
            Err(e) => {
                order.place(&u, None);
                tx.execute("DELETE FROM unsent WHERE n = ?1", [u.n])?;
                // Of one undone here since, nothing is left to tell.
                match undoes(&u.item).and_then(|id| gone.iter().position(|(g, _)| g.item.id() == Some(id))) {
                    Some(at) => _ = gone.remove(at),
                    None => gone.push((u, e)),
                }
                continue;
            }
        };
        let seq = order.place(&u, Some(&item));
        let (seq, undo) = kept(tx, |c| {
            let seq = write_in(c, user, "", &item, Some(&u.own()), seq)?.seq;
            told(c, &u, seq)?;
            Ok(seq)
        })?;
        (u.item, u.seq) = (item, seq);
        keep(tx, &u, &undo)?;
    }
    // The files of those that came to nothing are this device's alone again.
    tx.execute_batch("DELETE FROM given_numbers; DELETE FROM to_upload WHERE file_id IN (SELECT id FROM files WHERE staged);")?;
    if order.stale() {
        db::cut_seq(tx, 0)?;
    }
    for (u, why) in &gone {
        tracing::warn!(code = why.code(), "a change made here no longer holds");
        tx.execute(
            "INSERT INTO dropped (id, seq, item, why, dropped_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![u.item.id(), u.seq, packed(&u.item), why.describe(), now],
        )?;
        tx.execute("INSERT OR REPLACE INTO renumbered (seq, id) SELECT ?1, ?2 WHERE ?1 IS NOT NULL", params![u.seq, u.item.id()])?;
    }
    Ok(())
}

/// The change `item` does nothing but undo, if it does.
fn undoes(item: &Item) -> Option<MutationId> {
    match item {
        Item::Mutation(m) => match m.ops[..] {
            [Op::Undo { mutation }] => Some(mutation),
            _ => None,
        },
        _ => None,
    }
}

/// What `u` does made on the data as it is now, on `c`, the caller to roll it back.
fn again(c: &Connection, user: &str, u: &Unsent) -> Result<Item, ApiError> {
    Ok(match &u.item {
        Item::Mutation(m) => {
            let actor = Actor { user, token_id: &u.token_id, via: m.via.as_deref(), plugin: m.plugin.as_ref() };
            if let Some(p) = &m.plugin {
                mutate::installed(c, user, p)?;
            }
            let local = Now { today: u.from.today.clone(), time: u.from.time.clone() };
            let done = mutate::run(c, &actor, &m.ops, m.at, &local)?;
            Item::Mutation(Made {
                id: m.id,
                at: m.at,
                via: m.via.clone(),
                plugin: m.plugin.clone(),
                ops: done.ops(&m.ops),
                effects: done.effects(),
                older: Vec::new(),
            })
        }
        Item::Note(note) => Item::Note(note.clone()),
        Item::AiSettings(_) => Item::AiSettings(settings::put_synced(c, user, u.from.settings.as_ref())?),
        Item::Purge(_) | Item::ClearLog(_) | Item::Numbers(_) | Item::Moved(_) => unreachable!("they go into the drive first"),
    })
}

/// After `u` was made again as number `seq` in the log: what the tool that made it answered goes with it, and its number told before
/// still leads to it.
fn told(c: &Connection, u: &Unsent, seq: Option<i64>) -> rusqlite::Result<()> {
    let Some(seq) = seq else { return Ok(()) };
    if let Some(reply) = &u.reply {
        c.execute("UPDATE mutations SET reply = ?1 WHERE seq = ?2", params![reply, seq])?;
    }
    if let (Some(was), Some(id)) = (u.seq.filter(|was| *was != seq), u.item.id()) {
        c.execute("INSERT OR REPLACE INTO renumbered (seq, id) VALUES (?1, ?2)", params![was, id])?;
    }
    Ok(())
}

/// Notes those of `files`, which are here, that a change about to be written attaches for the first time, to go into the drive: one attached
/// before is there, or on its way. Whoever's change it seems: a device's own may come back to it from the drive as another's does, the app
/// having stopped before it knew that was in.
fn upload(c: &Connection, files: impl IntoIterator<Item = FileId>) -> rusqlite::Result<()> {
    for file in files {
        let first =
            "INSERT OR IGNORE INTO to_upload (file_id) SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM main.files WHERE id = ?1 AND NOT staged)";
        c.execute(first, [file])?;
    }
    Ok(())
}

/// What a change made here has of its own, which the drive has not: the token it came with, and for a tool the day it was made on, to
/// answer with.
pub(super) struct Own<'a> {
    pub token_id: &'a str,
    pub tool: Option<(Option<Now>, Language)>,
}

/// What writing an item here came to.
#[derive(Default)]
struct Did {
    /// Its number in the log, if it takes one.
    seq: Option<i64>,
    /// The files it cleared.
    cleared: Vec<FileId>,
}

/// Writes `item` here as docs/local/drive.md#读入 has it, for `user` on `device`, numbered `seq` in the log or on from the last.
fn write_in(c: &Connection, user: &str, device: &str, item: &Item, own: Option<&Own>, seq: Option<i64>) -> Result<Did, ApiError> {
    match item {
        Item::Mutation(m) => {
            let seq = replay::mutation(c, user, own.map_or("", |o| o.token_id), m, seq)?.seq;
            if let Some((local, language)) = own.and_then(|o| o.tool.clone()) {
                i18n::answering_blocking(language, || write::reported(c, user, m.at, local, seq, &m.ops, &m.effects))?;
            }
            return Ok(Did { seq: Some(seq), cleared: Vec::new() });
        }
        Item::Note(n) => store::set_ai_note(c, user, n.folder_id, &n.text, n.at)?,
        Item::AiSettings(s) => settings::keep_synced(c, user, s.as_ref())?,
        Item::Purge(gone) => {
            replay::purge(c, user, gone)?;
            return Ok(Did { seq: None, cleared: gone.iter().map(|f| f.id).collect() });
        }
        Item::ClearLog(LogCleared { id, at }) => log::clear(c, user, *id, *at)?,
        Item::Numbers(n) => set_aside(c, n, device)?,
        Item::Moved(place) => place.note(c)?,
    }
    Ok(Did::default())
}
