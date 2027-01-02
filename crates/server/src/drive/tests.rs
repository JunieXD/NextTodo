//! The sync task, with several devices on one drive in memory.

mod encryption;
mod random;
mod settings;

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use nexttodo_core::i18n;
use nexttodo_core::model::{AiJobId, Change, Effect, FileId, FileSize, Language, Link, MutationId, PluginId, Prefs, RunId};
use nexttodo_core::ops::{Mutation, Op};
use rusqlite::types::Value;
use serde_json::json;
use tokio::sync::{mpsc, oneshot};
use tokio::time::Instant;
use uuid::Uuid;

use super::commit::Item;
use super::place::{POINTER, Place};
use super::remote::Remote;
use super::remote::memory::{Fault, Store, View};
use super::unsent::{Thing, thing};
use super::{CHECK_MS, DAY_MS, Drive, Maker, Reached, StepFn, Synced, Trouble, WAIT, setup};
use crate::ai::llm::{self, Api, Calling, Config, Prompt};
use crate::ai::{self, Ai};
use crate::auth::{Auth, Scope, TokenKind};
use crate::error::{ApiError, Json};
use crate::files::Files;
use crate::mutate::{self, Applied};
use crate::runs;
use crate::sync::changes_since;
use crate::tools::{self, Reply};
use crate::ws::ServerMessage;
use crate::{AppState, Clock, Db, backup, store};

pub(crate) fn id() -> String {
    Uuid::now_v7().to_string()
}

/// `n` databases with the same local user, and the user's id.
pub(crate) fn same_user(n: usize) -> (Vec<Db>, String) {
    let dbs: Vec<Db> = (0..n).map(|_| Db::open_in_memory().unwrap()).collect();
    let user = dbs[0].hold(|c| crate::local::local_user(c, 1).unwrap());
    let row: Vec<Value> = dbs[0].hold(|c| {
        let mut s = c.prepare("SELECT * FROM users").unwrap();
        let n = s.column_count();
        s.query_row([], |r| (0..n).map(|i| r.get(i)).collect()).unwrap()
    });
    for db in &dbs[1..] {
        db.hold(|c| {
            let marks = vec!["?"; row.len()].join(", ");
            c.execute(&format!("INSERT INTO users VALUES ({marks})"), rusqlite::params_from_iter(&row)).unwrap();
        });
    }
    (dbs, user)
}

pub(crate) fn dump(db: &Db, sql: &str) -> Vec<Vec<Value>> {
    db.hold(|c| {
        let mut s = c.prepare(sql).unwrap();
        let n = s.column_count();
        s.query_map([], |r| (0..n).map(|i| r.get(i)).collect()).unwrap().collect::<Result<_, _>>().unwrap()
    })
}

/// Everything devices share (docs/local/drive.md#共享的和本机的) is the same in `a` and `b`, what the log says too; but for `column`, if
/// one is given.
pub(crate) fn assert_same_in(a: &Db, b: &Db, column: Option<&str>) {
    let mut reads = a.hold(|c| super::snapshot::compared(c, "main").unwrap());
    reads.push(("log", "SELECT id, ops, effects, hidden FROM log".into()));
    for (table, read) in reads {
        let sql = column.map_or_else(|| read.clone(), |column| read.replace(&format!("\"{column}\", "), ""));
        let (a, b) = (dump(a, &sql), dump(b, &sql));
        let only = |rows: &[Vec<Value>], but: &[Vec<Value>]| rows.iter().filter(|r| !but.contains(r)).cloned().collect::<Vec<_>>();
        assert_eq!((a.len(), only(&a, &b)), (b.len(), only(&b, &a)), "{table}");
    }
}

struct Device {
    st: AppState,
    view: Arc<View>,
    user: String,
    model: Arc<Model>,
    /// Its data directory, deleted with it.
    dir: PathBuf,
    /// How far its clock is ahead of the test's, in milliseconds.
    ahead: Arc<AtomicI64>,
}

impl Drop for Device {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// A model answering each chat with a task titled `title`, once out of `answers`, held back while the test holds it.
struct Model {
    title: String,
    answers: Mutex<VecDeque<String>>,
    asked: Mutex<usize>,
    held: Mutex<Option<oneshot::Receiver<()>>>,
}

impl Model {
    /// Holds the next chat back until the sender is used.
    fn hold(&self) -> oneshot::Sender<()> {
        let (tx, rx) = oneshot::channel();
        *self.held.lock().unwrap() = Some(rx);
        tx
    }

    fn asked(&self) -> usize {
        *self.asked.lock().unwrap()
    }
}

impl Api for Model {
    fn chat(&self, _: Config, _: Prompt, _: bool, _: Duration) -> Calling<'_, llm::Reply> {
        *self.asked.lock().unwrap() += 1;
        let held = self.held.lock().unwrap().take();
        let answer = self.answers.lock().unwrap().pop_front();
        Box::pin(async move {
            if let Some(rx) = held {
                rx.await.unwrap();
            }
            let text = answer.unwrap_or_else(|| json!({ "tasks": [{ "title": self.title }] }).to_string());
            Ok(llm::Reply { text, spent: llm::Spent::default() })
        })
    }

    fn models(&self, _: String, _: String) -> Calling<'_, Vec<String>> {
        unreachable!()
    }
}

fn model(device: usize) -> Arc<Model> {
    Arc::new(Model { title: format!("设备 {device}"), answers: Mutex::default(), asked: Mutex::default(), held: Mutex::default() })
}

fn data_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nexttodo-drive-{}", id()));
    std::fs::create_dir(&dir).unwrap();
    dir
}

/// A database of its own local user.
fn own() -> Db {
    same_user(1).0.remove(0)
}

/// The device on `db`, with its data in `dir`, reaching `store` through a view of its own; not
/// syncing yet.
fn device(db: Db, store: &Arc<Store>, model: Arc<Model>, dir: PathBuf) -> Device {
    let user = db.hold(|c| c.query_row("SELECT id FROM users", [], |r| r.get(0)).unwrap());
    // Where the app keeps them: beside the database, which a backup takes them with.
    let files = Files::new(dir.join(backup::DB_DIR).join(crate::files::DIR));
    let (ahead, began, since) = (Arc::new(AtomicI64::new(0)), Clock::system().now(), Instant::now());
    let by = ahead.clone();
    // With the test's time, should that be paused.
    let clock = Clock(Arc::new(move || began + i64::try_from(since.elapsed().as_millis()).unwrap() + by.load(Ordering::SeqCst)));
    let st = AppState { local: Some(dir.clone()), ..AppState::new(db, clock, files).with_ai(Ai::new(None, model.clone())) };
    Device { st, view: Arc::new(View::new(store.clone())), user, model, dir, ahead }
}

/// Settings for a drive, which the tests reach in memory instead.
fn config() -> setup::Config {
    setup::Config::Webdav { url: "https://dav.example.com/dav/".into(), user: "u".into(), password: "p".into(), folder: "NextTodo".into() }
}

/// `nexttodo.json` pointing to generation `id`.
fn pointer(id: &str) -> Vec<u8> {
    Place::first(id.into(), false).pointer()
}

/// Turning syncing on, to `replace` the data here with the drive's where it has some.
fn on(replace: bool) -> setup::TurnOn {
    setup::TurnOn { config: config(), check: false, replace, encryption: None, password: None, key: None }
}

impl Device {
    fn db(&self) -> &Db {
        &self.st.db
    }

    /// The drive it syncs through now, if it does.
    fn syncing(&self) -> Option<Arc<Drive>> {
        self.st.drive.drive.try_read().expect("not being turned on or off").clone()
    }

    fn drive(&self) -> Arc<Drive> {
        self.syncing().expect("syncing")
    }

    /// Syncs as `sync_state` says, as the app does when it starts.
    async fn start(&self) {
        self.start_with(super::SNAPSHOT_EVERY).await;
    }

    /// The same, a snapshot being kept every `every` commits.
    async fn start_with(&self, every: i64) {
        Drive::resume(&self.st, self.dir.clone(), self.view.clone(), every).await.unwrap();
    }

    /// The device as the app starts again, with the data a restore it was given has, and syncing as
    /// that says.
    async fn restarted(self, store: &Arc<Store>) -> Device {
        let d = self.reopened(store);
        d.start().await;
        d
    }

    /// The device as the app starts again, with the data a restore it was given has; not syncing.
    fn reopened(mut self, store: &Arc<Store>) -> Device {
        let (dir, model) = (std::mem::take(&mut self.dir), self.model.clone());
        drop(self);
        backup::finish(&dir).unwrap();
        device(Db::open(&dir.join(backup::DB_DIR).join(backup::DB_FILE)).unwrap(), store, model, dir)
    }

    /// Stops syncing in the settings, even with files not here when `force`.
    async fn stop(&self, force: bool) -> Result<StatusCode, ApiError> {
        let query = serde_json::from_value(json!({ "force": force })).unwrap();
        setup::delete(State(self.st.clone()), self.session(), Ok(Query(query))).await
    }

    fn generation(&self) -> String {
        self.db().hold(|c| c.query_row("SELECT generation FROM sync_state", [], |r| r.get(0)).unwrap())
    }

    fn maker(&self) -> Maker {
        Maker { user: self.user.clone(), token_id: String::new(), via: None }
    }

    /// Queues a change of `ops`.
    fn change(&self, ops: serde_json::Value, deadline: Option<Duration>) -> impl Future<Output = Result<Applied, ApiError>> + use<> {
        let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops })).unwrap();
        self.drive().mutate(self.maker(), m, None, deadline.map(|d| Instant::now() + d))
    }

    /// Makes a change of `ops` as an HTTP request does: through the drive while syncing.
    async fn made(&self, ops: serde_json::Value) -> Result<Applied, ApiError> {
        let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops })).unwrap();
        crate::sync::mutate(State(self.st.clone()), self.session(), Json(m)).await.map(|Json(applied)| applied)
    }

    /// Has the device organize job `job` with the settings it keeps, as the page does.
    async fn run(&self, job: &str) -> Result<StatusCode, ApiError> {
        let config: Config = serde_json::from_value(json!({ "provider": "deepseek", "base_url": "https://api.deepseek.com", "model": "m", "thinking": "off", "api_key": "sk-test" })).unwrap();
        ai::run(State(self.st.clone()), self.session(), Path(job.to_owned()), Json(config)).await
    }

    /// As the page is signed in.
    fn session(&self) -> Auth {
        Auth {
            user_id: self.user.clone(),
            token_id: String::new(),
            kind: TokenKind::Session,
            scope: Scope::Write,
            name: String::new(),
            is_admin: false,
            language: Language::Zh,
        }
    }

    fn job(&self, job: &str) -> Option<(String, Option<String>)> {
        let rows = dump(self.db(), &format!("SELECT state, error FROM ai_jobs WHERE id = '{job}'"));
        rows.first().map(|r| match (&r[0], &r[1]) {
            (Value::Text(state), Value::Text(error)) => (state.clone(), Some(error.clone())),
            (Value::Text(state), _) => (state.clone(), None),
            _ => unreachable!(),
        })
    }

    fn titles(&self) -> Vec<Vec<Value>> {
        dump(self.db(), "SELECT title FROM tasks ORDER BY title")
    }

    /// Uploads `text` as file `id`, as the page does.
    async fn upload(&self, id: &str, text: &str) -> Result<(), ApiError> {
        let mut headers = HeaderMap::new();
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain"));
        let source = Query(crate::attachments::Source { from: None });
        crate::attachments::put_file(
            State(self.st.clone()),
            self.session(),
            Path(id.to_owned()),
            source,
            headers,
            Body::from(text.to_owned()),
        )
        .await
        .map(|_| ())
    }

    /// Has the server copy attachment `from`'s file as file `id`, as the page does copying a folder.
    async fn copy_file(&self, id: &str, from: &str) -> Result<(), ApiError> {
        let source = Query(crate::attachments::Source { from: Some(from.to_owned()) });
        crate::attachments::put_file(State(self.st.clone()), self.session(), Path(id.to_owned()), source, HeaderMap::new(), Body::empty())
            .await
            .map(|_| ())
    }

    /// Calls tool `name` as an agent does, as change `id`.
    async fn tool(&self, name: &str, args: serde_json::Value, id: MutationId) -> Result<Reply, ApiError> {
        let auth = Auth {
            user_id: self.user.clone(),
            token_id: String::new(),
            kind: TokenKind::Api,
            scope: Scope::Write,
            name: "agent".into(),
            is_admin: false,
            language: Language::Zh,
        };
        tools::call(&self.st, auth, name, args, Some(id)).await
    }

    /// Installs a plugin, `file/habit-tracker`.
    async fn installs_plugin(&self) {
        self.installs_version("1.0.0").await;
    }

    async fn installs_version(&self, version: &str) {
        use base64::Engine;
        let zip = crate::plugins::tests::zipped(&[
            ("plugin.json", &crate::plugins::tests::MANIFEST.replace("1.0.0", version)),
            ("icon.svg", "<svg/>"),
            ("pages/week.html", "<p>hi</p>"),
        ]);
        let data = base64::engine::general_purpose::STANDARD.encode(zip);
        self.tool("install", json!({ "data": data }), MutationId(Uuid::now_v7())).await.unwrap();
    }

    fn applied(&self) -> i64 {
        self.db().hold(|c| c.query_row("SELECT applied FROM sync_state", [], |r| r.get(0)).unwrap())
    }

    fn count(&self, sql: &str) -> i64 {
        self.db().hold(|c| c.query_row(sql, [], |r| r.get(0)).unwrap())
    }

    /// How many changes made here are not in the drive yet.
    fn unsent(&self) -> i64 {
        self.count("SELECT count(*) FROM unsent")
    }

    /// Leaves it no numbers for new tasks: a change that makes one is in the drive before it is made here.
    fn unnumbered(&self) {
        self.db().hold(|c| c.execute("DELETE FROM own_numbers", []).unwrap());
    }

    /// Waits until all made here is in the drive, its files too, and what was new there is here.
    async fn synced(&self) {
        let until = Instant::now() + Duration::from_secs(10);
        while !matches!(self.drive().sync(WAIT).await, Synced::Done) {
            assert!(Instant::now() < until, "{:?}", self.drive().status().problem);
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }
}

/// `n` devices syncing through generation `g` of a drive, from the same data, each with numbers for its tasks.
async fn devices(n: usize) -> (Arc<Store>, Vec<Device>) {
    devices_with(n, super::SNAPSHOT_EVERY).await
}

/// The same, a snapshot being kept every `every` commits.
async fn devices_with(n: usize, every: i64) -> (Arc<Store>, Vec<Device>) {
    let store = Arc::new(Store::default());
    View::new(store.clone()).create(POINTER, &pointer("g")).unwrap();
    let mut devices = Vec::new();
    for (i, db) in same_user(n).0.into_iter().enumerate() {
        db.hold(|c| {
            c.execute_batch(&format!(
                "INSERT INTO sync_state (id, generation, applied, device) VALUES (1, 'g', 0, '{i}');
                 INSERT INTO own_numbers (until, next) VALUES ({}, {});
                 UPDATE users SET next_task_number = {};",
                i * 50 + 51,
                i * 50 + 1,
                n * 50 + 1
            ))
            .unwrap();
        });
        let d = device(db, &store, model(i + 1), data_dir());
        std::fs::write(d.dir.join("sync.json"), json!({ "format": 1, "drive": config() }).to_string()).unwrap();
        d.start_with(every).await;
        devices.push(d);
    }
    (store, devices)
}

/// The commits in the drive.
fn log(store: &Store) -> Vec<String> {
    store.paths().into_iter().filter(|p| p.contains("/log/")).collect()
}

/// The numbers of the commits of `generation` in the drive.
fn numbers_in(store: &Store, generation: &str) -> Vec<i64> {
    let paths = store.paths();
    let numbers = paths.iter().filter_map(|p| p.strip_prefix(generation)?.strip_prefix("/log/")?.strip_suffix(".json"));
    numbers.map(|n| n.parse().unwrap()).collect()
}

/// The snapshots of `generation` in the drive, as the numbers of the commits they are at.
fn snapshots_in(store: &Store, generation: &str) -> Vec<i64> {
    let dir = format!("{generation}/snapshots/");
    super::snapshot::numbers(&store.paths().iter().filter_map(|p| Some(p.strip_prefix(&dir)?.to_owned())).collect::<Vec<_>>())
}

/// Waits until all made on every device is in the drive, and every device has read in all there is.
async fn caught_up(store: &Store, devices: &[Device]) {
    for d in devices {
        d.synced().await;
    }
    let commits = i64::try_from(log(store).len()).unwrap();
    let until = Instant::now() + Duration::from_secs(10);
    while devices.iter().any(|d| d.applied() < commits) {
        assert!(Instant::now() < until, "devices did not catch up");
        for d in devices {
            d.drive().pull();
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// Waits until `done` holds.
async fn until(done: impl Fn() -> bool) {
    let until = Instant::now() + Duration::from_secs(10);
    while !done() {
        assert!(Instant::now() < until, "timed out");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

/// Waits for a write to be held at its gate.
async fn arrived(arrived: std::sync::mpsc::Receiver<()>) {
    crate::spawn_blocking(move || arrived.recv().unwrap()).await.unwrap();
}

fn assert_same(devices: &[Device]) {
    for d in &devices[1..] {
        assert_same_in(devices[0].db(), d.db(), None);
    }
}

/// What a page has: each thing as last told of it.
#[derive(PartialEq, Debug)]
struct Page {
    seq: i64,
    things: HashMap<Thing, serde_json::Value>,
}

impl Page {
    /// As it downloads everything.
    fn whole(d: &Device) -> Page {
        d.db().hold(|c| {
            let s = store::snapshot(c, &d.user).unwrap();
            let effects = (s.folders.into_iter().map(|x| Effect::Folder(Change::Created(x))))
                .chain(s.tasks.into_iter().map(|x| Effect::Task(Change::Created(Box::new(x)))))
                .chain(s.dependencies.into_iter().map(|x| Effect::Dependency(Link::Added(x))))
                .chain(s.completions.into_iter().map(|x| Effect::Completion(Link::Added(x))))
                .chain(s.attachments.into_iter().map(|x| Effect::Attachment(Change::Created(x))))
                .chain(s.plugin_data.into_iter().map(|x| Effect::PluginData(Change::Created(x))));
            let mut page = Page { seq: store::latest_seq(c, &d.user).unwrap(), things: HashMap::new() };
            page.told(&effects.collect::<Vec<_>>());
            page
        })
    }

    /// As it hears of what changed since; whether it was told of it.
    fn hears(&mut self, d: &Device) -> bool {
        let Ok(changes) = d.db().hold(|c| changes_since(c, &d.user, self.seq, false)) else {
            *self = Page::whole(d);
            return false;
        };
        let told = serde_json::to_value(&changes).unwrap();
        for entry in told["changes"].as_array().unwrap() {
            self.told(&serde_json::from_value::<Vec<Effect>>(entry["effects"].clone()).unwrap());
        }
        self.seq = changes.seq;
        true
    }

    fn told(&mut self, effects: &[Effect]) {
        for e in effects {
            let after = serde_json::to_value(e).unwrap()["after"].take();
            if after.is_null() {
                self.things.remove(&thing(e));
            } else {
                self.things.insert(thing(e), after);
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_named_among_those_signed_in_on_one_computer_goes_by_it_on_every_one() {
    let (store, devices) = devices(2).await;
    let a = &devices[0];
    let session = id();
    a.db().hold(|c| {
        c.execute(
            "INSERT INTO tokens (id, user_id, kind, name, scope, secret_hash, created_at) VALUES (?1, ?2, 'session', 'Chrome · macOS', 'write', randomblob(32), 0)",
            [&session, &a.user],
        )
        .unwrap()
    });
    let set =
        json!({ "id": id(), "ops": [{ "op": "device.set", "id": id(), "name": "Chrome · macOS", "desktop": false, "locked": false }] });
    let maker = Maker { user: a.user.clone(), token_id: session.clone(), via: None };
    crate::sync::submit(&a.st, maker, serde_json::from_value(set).unwrap()).await.unwrap();
    let name = serde_json::from_value(json!({ "name": "公司电脑" })).unwrap();
    let auth = Auth { token_id: session.clone(), ..a.session() };
    crate::auth::rename_session(State(a.st.clone()), auth, Path(session), Json(name)).await.unwrap();
    caught_up(&store, &devices).await;
    for d in &devices {
        assert_eq!(
            dump(d.db(), "SELECT name, alias FROM devices"),
            [[Value::Text("Chrome · macOS".into()), Value::Text("公司电脑".into())]]
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn changes_made_at_once_on_several_devices_all_go_in_and_every_device_ends_the_same() {
    let (store, devices) = devices(3).await;
    let waiting: Vec<_> = (0..5)
        .flat_map(|i| {
            devices.iter().map(move |d| d.change(json!([{ "op": "task.create", "id": id(), "title": format!("第 {i} 项") }]), None))
        })
        .collect();
    for w in waiting {
        w.await.unwrap();
    }
    let numbers = |d: &Device| dump(d.db(), "SELECT id, number FROM tasks");
    let told: Vec<Vec<Value>> = devices.iter().flat_map(numbers).collect();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    let now = numbers(&devices[0]);
    assert!(told.iter().all(|t| now.contains(t)), "each keeps the number it was given: {told:?} {now:?}");
    assert_eq!((now.len(), devices[0].count("SELECT count(DISTINCT number) FROM tasks")), (15, 15));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_completion_date_edit_and_its_undo_sync_between_devices() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let task = id();
    a.made(json!([
        { "op": "task.create", "id": task, "title": "组会", "due": { "date": "2020-11-20", "repeat": { "every": 2, "unit": "day", "from": "done" } } },
        { "op": "task.update", "id": task, "done": true, "today": "2020-11-20" },
    ])).await.unwrap();
    caught_up(&store, &devices).await;
    let task_dates = "SELECT due_date, last_completed FROM tasks";
    let record_dates = "SELECT due_date, done_on FROM completions";
    let old = (dump(b.db(), task_dates), dump(b.db(), record_dates));

    let edit = id();
    let m = serde_json::from_value(json!({ "id": edit, "today": "2020-11-25", "ops": [
        { "op": "completion.update", "task_id": task, "due": "2020-11-20", "again": 0, "done": "2020-11-19" }
    ] }))
    .unwrap();
    a.drive().mutate(a.maker(), m, None, None).await.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(dump(b.db(), task_dates), vec![vec![Value::Text("2020-11-21".into()), Value::Text("2020-11-19".into())]]);
    assert_eq!(dump(b.db(), record_dates), vec![vec![Value::Text("2020-11-20".into()), Value::Text("2020-11-19".into())]]);

    b.made(json!([{ "op": "undo", "mutation": edit }])).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((dump(a.db(), task_dates), dump(a.db(), record_dates)), old);
}

#[tokio::test(flavor = "multi_thread")]
async fn settings_set_on_one_device_reach_the_others() {
    let (store, devices) = devices(2).await;
    devices[0].made(json!([{ "op": "prefs.set", "accent": "#336699", "keep_done": 5 }])).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(dump(devices[1].db(), "SELECT prefs FROM users"), vec![vec![Value::Text(r##"{"accent":"#336699","keep_done":5}"##.into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_another_device_made_impossible_meanwhile_comes_to_nothing_and_is_kept_to_be_told_of() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (t1, t2) = (id(), id());
    a.made(json!([{ "op": "task.create", "id": t1, "title": "一" }, { "op": "task.create", "id": t2, "title": "二" }])).await.unwrap();
    caught_up(&store, &devices).await;
    b.view.set_offline(true);
    b.made(json!([{ "op": "dep.add", "before": t2, "after": t1 }])).await.unwrap();
    b.made(json!([{ "op": "task.update", "id": t1, "title": "一，改过" }])).await.unwrap();
    a.made(json!([{ "op": "dep.add", "before": t1, "after": t2 }])).await.unwrap();
    a.synced().await;
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(a.titles(), [[Value::Text("一，改过".into())], [Value::Text("二".into())]], "what came after it holds");
    assert_eq!(a.count("SELECT count(*) FROM dependencies"), 1);
    assert_eq!(
        dump(b.db(), "SELECT why, told FROM dropped"),
        [[Value::Text("添加该依赖将形成循环：“二” → “一” → “二”".into()), Value::Integer(0)]]
    );
    assert_eq!(a.count("SELECT count(*) FROM dropped"), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_that_came_to_nothing_is_told_once_unless_it_was_undone_and_is_in_the_history_with_why() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (t1, t2) = (id(), id());
    a.made(json!([{ "op": "task.create", "id": t1, "title": "一" }, { "op": "task.create", "id": t2, "title": "二" }])).await.unwrap();
    caught_up(&store, &devices).await;
    b.view.set_offline(true);
    let agent = |name: &'static str, args: serde_json::Value| b.tool(name, args, MutationId(Uuid::now_v7()));
    let batch = |reply: &Reply| reply.output.data["batch"].as_i64().unwrap();
    // Undone here before the drive had either.
    let undone = batch(&agent("edit", json!({ "task": 1, "description": "撤掉的" })).await.unwrap());
    agent("undo", json!({ "batch": undone })).await.unwrap();
    let edited = batch(&agent("edit", json!({ "task": 1, "title": "一，改过" })).await.unwrap());
    let kept = batch(&agent("edit", json!({ "task": 2, "title": "二，改过" })).await.unwrap());
    a.made(json!([{ "op": "task.delete", "id": t1 }])).await.unwrap();
    a.synced().await;
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(a.titles(), [[Value::Text("二，改过".into())]]);

    let shown = || async { serde_json::to_value(setup::get(State(b.st.clone()), b.session()).await.unwrap().0).unwrap()["dropped"].take() };
    let tell = || async { serde_json::to_value(super::dropped::tell(State(b.st.clone()), b.session()).await.unwrap().0).unwrap() };
    assert_eq!(shown().await, 1);
    let why = "事项不存在";
    assert_eq!(tell().await, json!([{ "batch": edited, "why": why }]));
    assert_eq!((shown().await, tell().await), (json!(0), json!([])));

    // By the number its tool told, as those made again are.
    let log = |args: serde_json::Value| async { agent("log", args).await.unwrap().output };
    let listed = log(json!({ "batch": edited })).await;
    assert_eq!((&listed.data[0]["dropped"], &listed.data[0]["head"]["title"]), (&json!(why), &json!("一，改过")));
    assert!(listed.text.contains(&format!("批次 {edited} ")) && listed.text.contains(&format!("未能保留：{why}")), "{}", listed.text);
    let page = log(json!({})).await;
    let marks: Vec<_> = page.data.as_array().unwrap().iter().map(|b| (b["batch"].as_i64().unwrap(), b["dropped"].is_string())).collect();
    assert_eq!(marks.iter().filter(|(_, dropped)| *dropped).collect::<Vec<_>>(), [&(edited, true)]);
    assert!(marks.is_sorted_by(|(a, _), (b, _)| a > b), "{marks:?}");
    let Err(e) = agent("undo", json!({ "batch": edited })).await else { panic!("undone") };
    assert_eq!(e.to_string(), format!("批次 {edited} 未能保留，无需撤销：{why}"));
    assert_ne!(log(json!({ "batch": kept })).await.data[0]["batch"], kept, "made again under what the other device did");
    agent("undo", json!({ "batch": kept })).await.unwrap();
    assert_eq!(b.titles(), [[Value::Text("二".into())]]);

    // Cleared with the log.
    caught_up(&store, &devices).await;
    b.drive().clear_log(b.maker(), None).await.unwrap();
    assert_eq!((b.count("SELECT count(*) FROM dropped"), b.count("SELECT count(*) FROM renumbered")), (0, 0));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_page_told_of_a_change_keeps_it_though_others_changed_the_same_and_back() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let t = id();
    let name = |title: &str| json!([{ "op": "task.update", "id": t, "title": title }]);
    a.made(json!([{ "op": "task.create", "id": t, "title": "一" }])).await.unwrap();
    caught_up(&store, &devices).await;
    b.view.set_offline(true);
    b.ahead.store(-1000, Ordering::SeqCst);
    b.made(name("b 改的")).await.unwrap();
    let mut page = Page::whole(b);
    for title in ["a 改的", "一"] {
        a.made(name(title)).await.unwrap();
        a.synced().await;
    }
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    page.hears(b);
    assert_eq!(page, Page::whole(b));
    assert_eq!(a.titles(), [[Value::Text("b 改的".into())]]);
}

#[tokio::test(start_paused = true)]
async fn a_device_without_numbers_sets_some_aside_once_it_is_looked_at_and_new_tasks_wait_once_they_are_used_up() {
    let (store, devices) = devices(2).await;
    let d = &devices[0];
    d.unnumbered();
    // As one that syncs on after an update: other devices may be on the version before yet.
    tokio::time::sleep(Duration::from_secs(10 * 60)).await;
    assert!(log(&store).is_empty());
    let page = d.st.drive.page();
    until(|| d.count("SELECT count(*) FROM own_numbers") == 1).await;
    assert_eq!((log(&store).len(), d.count("SELECT next FROM own_numbers"), d.count("SELECT until FROM own_numbers")), (1, 101, 201));
    drop(page);
    d.view.set_offline(true);
    for i in 0..100 {
        d.made(task(&format!("第 {i} 项"))).await.unwrap();
    }
    assert_eq!(d.made(task("多出来的")).await.unwrap_err().code(), "unavailable");
    let t = dump(d.db(), "SELECT id FROM tasks WHERE number = 101").remove(0).remove(0);
    let Value::Text(t) = t else { unreachable!() };
    d.made(json!([{ "op": "task.update", "id": t, "title": "改旧的照样" }])).await.unwrap();
    d.view.set_offline(false);
    d.synced().await;
    d.made(task("多出来的")).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((d.count("SELECT count(DISTINCT number) FROM tasks"), d.count("SELECT max(number) FROM tasks")), (101, 201));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_commit_written_without_an_answer_counts_once() {
    let (store, devices) = devices(2).await;
    devices[0].view.fail_writes([Fault::AnswerLost]);
    devices[0].made(json!([{ "op": "task.create", "id": id(), "title": "一" }])).await.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(log(&store), ["g/log/1.json"]);
    assert_eq!(devices[1].count("SELECT count(*) FROM tasks"), 1);
    assert_same(&devices);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_commit_lost_on_the_way_is_sent_again_and_what_follows_goes_on() {
    let (store, devices) = devices(2).await;
    let d = &devices[0];
    d.view.fail_writes([Fault::RequestLost]);
    d.made(task("一")).await.unwrap();
    until(|| d.view.asked_in("g/log") == 1).await;
    d.made(task("二")).await.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(log(&store), ["g/log/1.json", "g/log/2.json"]);
    assert_same(&devices);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_far_behind_reads_several_commits_at_once_and_one_not_read_or_not_there_yet_among_them_again() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    assert!(matches!(b.drive().sync(WAIT).await, Synced::Done));
    b.view.set_offline(true);
    b.ahead.store(3600 * 1000, Ordering::SeqCst);
    many(a, 40).await;
    // Back after an hour, it reads four at once: 2 as if before it was written, then alone; 5 to 7 come one, one and two
    // at a time, and 9 is lost with 8, 10 and 11, then read alone.
    b.view.read_early("g/log/2.json");
    b.view.lose_read("g/log/9.json");
    b.view.set_offline(false);
    assert!(matches!(b.drive().sync(Duration::from_secs(5)).await, Synced::Done));
    assert_eq!(b.applied(), 40);
    assert_same(&devices);
    assert_eq!(log(&store).len(), 40);
}

#[tokio::test(flavor = "multi_thread")]
async fn syncing_now_reads_in_what_another_device_just_wrote_and_says_at_once_when_held_up() {
    let (_, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    // Looked at the drive as it started: it would look again in half a minute.
    until(|| b.drive().status().synced_at.is_some()).await;
    a.made(task("一")).await.unwrap();
    a.synced().await;
    let synced = b.tool("sync", json!({}), MutationId(Uuid::now_v7())).await.unwrap();
    assert_eq!((synced.output.text.as_str(), &synced.output.data["done"]), ("已同步。", &json!(true)));
    assert_eq!(b.titles(), [[Value::Text("一".into())]]);
    b.view.set_offline(true);
    let asked = Instant::now();
    let Err(e) = b.tool("sync", json!({}), MutationId(Uuid::now_v7())).await else { panic!("said it synced") };
    assert_eq!((e.code(), e.to_string().as_str()), ("unavailable", "同步受阻：offline"));
    assert!(asked.elapsed() < Duration::from_secs(5), "not waiting out the 15 seconds");
}

#[tokio::test(start_paused = true)]
async fn changes_one_after_another_look_for_newer_ones_once_and_none_fails_for_what_it_has_not_read() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    b.synced().await;
    // It may look once more, asked as it was looking.
    tokio::time::sleep(Duration::from_secs(1)).await;
    let read = b.view.read_in("g/log");
    for i in 0..5 {
        b.made(task(&format!("第 {i} 项"))).await.unwrap();
        tokio::time::sleep(Duration::from_secs(4)).await;
    }
    assert_eq!((b.unsent(), log(&store).len(), b.view.read_in("g/log")), (0, 5, read));
    a.made(json!([{ "op": "folder.create", "id": id(), "name": "刚建的" }])).await.unwrap();
    a.synced().await;
    b.tool("add", json!({ "title": "放进去", "folder": "/刚建的" }), MutationId(Uuid::now_v7())).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
}

#[tokio::test(start_paused = true)]
async fn changes_made_one_right_after_another_go_into_the_drive_together_and_at_once_where_someone_waits() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.synced().await;
    for i in 0..20 {
        a.made(task(&format!("第 {i} 项"))).await.unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!((a.unsent(), log(&store).len()), (0, 2), "the first alone, and the others with one another");
    let (asked, page) = (Instant::now(), a.st.drive.page());
    a.made(task("看着的")).await.unwrap();
    a.synced().await;
    a.made(task("收起来之前改的")).await.unwrap();
    drop(page);
    until(|| a.unsent() == 0).await;
    assert!(asked.elapsed() < Duration::from_secs(1), "{:?}", asked.elapsed());
    caught_up(&store, &devices).await;
    assert_eq!(b.titles().len(), 22);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_drive_asking_for_fewer_requests_gets_none_for_a_change_before_its_time() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.view.set_limited(true);
    // Half a minute's wait by now.
    for _ in 0..6 {
        assert!(matches!(d.drive().sync(WAIT).await, Synced::HeldUp(_)));
    }
    let refused = d.view.refused();
    d.made(task("一")).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(d.view.refused(), refused);
    assert!(matches!(d.drive().sync(WAIT).await, Synced::HeldUp(_)));
    assert_eq!(d.view.refused(), refused + 1, "the one asked for");
    d.view.set_limited(false);
    d.synced().await;
    assert_eq!(log(&store).len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_to_be_in_the_drive_first_and_not_sent_by_its_deadline_is_not_made() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.unnumbered();
    d.view.set_offline(true);
    let e = d.change(task("一"), Some(Duration::from_millis(300))).await.unwrap_err();
    assert_eq!((e.code(), e.to_string().as_str()), ("unavailable", "offline；改动未生效"));
    d.view.set_offline(false);
    d.made(task("二")).await.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(d.titles(), [[Value::Text("二".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_that_may_be_in_the_drive_is_said_so_and_sent_again_is_answered_as_made_once() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.unnumbered();
    // The write is lost as the connection drops: what became of it can't be found out for now.
    let gate = d.view.gate_next_write();
    d.view.fail_writes([Fault::RequestLost]);
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "一" }] })).unwrap();
    let waiting = d.drive().mutate(d.maker(), m.clone(), None, Some(Instant::now() + Duration::from_millis(300)));
    arrived(gate.arrived).await;
    d.view.set_offline(true);
    gate.open.send(()).unwrap();
    let e = waiting.await.unwrap_err();
    assert_eq!((e.code(), e.describe()), ("outcome_unknown", format!("{}（request_id：{}）", e, m.id)));
    d.view.set_offline(false);
    // Answered once the commit sent is settled: it went in.
    let again = d.drive().mutate(d.maker(), m, None, None).await.unwrap();
    assert_eq!(again.seq, 1);
    caught_up(&store, &devices).await;
    assert_eq!(d.count("SELECT count(*) FROM tasks"), 1);
    assert_eq!(log(&store), ["g/log/1.json"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_commit_sent_again_and_turned_away_may_still_have_gone_in_the_first_time() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.unnumbered();
    // In, without an answer; then read as if before it was; then sent again, and turned away.
    let first = d.view.gate_next_write();
    d.view.fail_writes([Fault::AnswerLost, Fault::Refused]);
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "一" }] })).unwrap();
    // Its deadline is past once it is asked, below, after the write sent again was turned away: it
    // answers as the change stands then.
    let waiting = d.drive().mutate(d.maker(), m.clone(), None, Some(Instant::now()));
    arrived(first.arrived).await;
    d.view.read_early("g/log/1.json");
    let again = d.view.gate_next_write();
    first.open.send(()).unwrap();
    arrived(again.arrived).await;
    // Nothing read back meanwhile; the first request turned away is the next after this write.
    d.view.set_offline(true);
    again.open.send(()).unwrap();
    until(|| d.view.refused() > 0).await;
    // Not “not made”: the first one may have gone in, and it did.
    assert_eq!(waiting.await.unwrap_err().code(), "outcome_unknown");
    d.view.set_offline(false);
    assert_eq!(d.drive().mutate(d.maker(), m, None, None).await.unwrap().seq, 1);
    caught_up(&store, &devices).await;
    assert_eq!(d.count("SELECT count(*) FROM tasks"), 1);
    assert_eq!(log(&store), ["g/log/1.json"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn changes_are_answered_by_their_deadline_even_as_the_drive_hangs() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.unnumbered();
    let gate = d.view.gate_next_write();
    let sent = d.change(task("发出的"), Some(Duration::from_millis(300)));
    arrived(gate.arrived).await;
    let queued = d.change(task("排着的"), Some(Duration::from_millis(300)));
    for (waiting, said) in [(sent, "outcome_unknown"), (queued, "unavailable")] {
        let e = tokio::time::timeout(Duration::from_secs(5), waiting).await.expect("answered by the deadline").unwrap_err();
        assert_eq!(e.code(), said);
    }
    gate.open.send(()).unwrap();
    until(|| log(&store).len() == 1).await;
    caught_up(&store, &devices).await;
    assert_eq!(d.titles(), [[Value::Text("发出的".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_commit_without_an_answer_is_not_sent_again_into_a_folder_made_anew() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.unnumbered();
    let gate = d.view.gate_next_write();
    d.view.fail_writes([Fault::RequestLost]);
    let waiting = d.change(task("一"), None);
    arrived(gate.arrived).await;
    // As the commit is on its way, and lost, the folder is deleted and made anew by another device.
    let other = View::new(store.clone());
    other.delete(POINTER).unwrap();
    other.create(POINTER, &pointer("h")).unwrap();
    gate.open.send(()).unwrap();
    assert_eq!(waiting.await.unwrap_err().code(), "internal");
    assert_eq!(d.st.drive.stopped().unwrap(), Trouble::Replaced.message());
    assert!(log(&store).is_empty(), "{:?}", store.paths());
}

#[tokio::test(flavor = "multi_thread")]
async fn what_is_changed_while_the_drive_is_out_of_reach_is_made_at_once_and_goes_in_later_in_order() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.view.set_offline(true);
    let t = id();
    a.made(json!([{ "op": "task.create", "id": t, "title": "一" }])).await.unwrap();
    a.made(json!([{ "op": "task.update", "id": t, "title": "一，改过" }])).await.unwrap();
    until(|| a.view.refused() > 0).await;
    assert_eq!((a.titles(), a.unsent()), (vec![vec![Value::Text("一，改过".into())]], 2));
    // What another device wrote meanwhile goes in under it.
    b.made(task("二")).await.unwrap();
    b.synced().await;
    a.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((a.unsent(), b.titles().len()), (0, 2));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_sent_again_is_made_once() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "一" }] })).unwrap();
    let (first, again) = (d.drive().mutate(d.maker(), m.clone(), None, None), d.drive().mutate(d.maker(), m, None, None));
    assert_eq!(first.await.unwrap().seq, again.await.unwrap().seq);
    caught_up(&store, &devices).await;
    assert_eq!(d.count("SELECT count(*) FROM tasks"), 1);
}

#[tokio::test(start_paused = true)]
async fn a_tool_is_made_on_what_another_device_just_made_and_a_retry_gets_its_answer() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    // No page in sight, `b` looks at the drive every minute.
    b.synced().await;
    tokio::time::sleep(Duration::from_secs(45)).await;
    a.made(json!([{ "op": "folder.create", "id": id(), "name": "工作" }])).await.unwrap();
    a.synced().await;
    let (call, add) = (MutationId(Uuid::now_v7()), json!({ "title": "写周报", "folder": "工作" }));
    let answer = b.tool("add", add.clone(), call).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.count("SELECT count(*) FROM folders"), 1, "the task went into the folder `a` made");
    assert_eq!(b.count("SELECT count(*) FROM tasks t JOIN folders f ON f.id = t.folder_id"), 1);
    let again = b.tool("add", add, call).await.unwrap();
    assert_eq!((again.output.text, again.output.data), (answer.output.text, answer.output.data));
    assert_eq!(b.count("SELECT count(*) FROM tasks"), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_preview_changes_nothing_anywhere() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    let plan = json!({ "dry_run": true, "plan": { "tasks": [{ "title": "一" }] } });
    let preview = d.tool("apply", plan, MutationId(Uuid::now_v7())).await.unwrap();
    assert!(preview.output.text.starts_with("预览"), "{}", preview.output.text);
    assert!(log(&store).is_empty());
    assert_eq!(d.count("SELECT count(*) FROM tasks"), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn undoing_through_a_drive_says_what_it_left_alone() {
    let (_store, devices) = devices(1).await;
    let tool = |name, args| devices[0].tool(name, args, MutationId(Uuid::now_v7()));
    tool("add", json!({ "title": "一", "due": "2026-12-10" })).await.unwrap();
    let edited = tool("edit", json!({ "task": 1, "title": "二", "due": "2026-12-12" })).await.unwrap();
    tool("edit", json!({ "task": 1, "due": "2026-12-15" })).await.unwrap();
    let undone = tool("undo", json!({ "batch": edited.output.data["batch"] })).await.unwrap().output;
    assert!(undone.text.contains("\n保留之后的修改：#1 一（截止）\n"), "{}", undone.text);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_names_and_answers_in_its_requests_language() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.made(json!([{ "op": "folder.create", "id": id(), "name": "Examples" }])).await.unwrap();
    caught_up(&store, &devices).await;
    let copied = i18n::answering(Language::En, b.tool("copy", json!({ "folder": "/Examples" }), MutationId(Uuid::now_v7()))).await;
    let copied = copied.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(a.count("SELECT count(*) FROM folders WHERE name = 'Examples copy'"), 1);
    let text = copied.output.text;
    assert!(text.contains("Examples copy") && !text.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)), "{text}");
}

#[tokio::test(flavor = "multi_thread")]
async fn ai_settings_synced_on_one_device_organize_on_another() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (cheap, dear) = (id(), id());
    let config = |id: &str, model: &str| json!({ "id": id, "provider": "deepseek", "base_url": "https://api.deepseek.com", "model": model, "thinking": "off", "api_key": "sk-synced" });
    let settings = json!({ "configs": [config(&cheap, "m"), config(&dear, "m2")], "active": dear });
    ai::settings::put_settings(State(a.st.clone()), a.session(), Json(serde_json::from_value(settings).unwrap())).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(dump(b.db(), "SELECT model FROM ai_configs WHERE active"), [[Value::Text("m2".into())]]);
    // Only `b` organizes in the background; `a` is closed, say.
    crate::spawn(ai::run_queue(b.st.clone()));
    let job = id();
    a.made(job_create(&job)).await.unwrap();
    caught_up(&store, &devices).await;
    until(|| b.job(&job).is_none()).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((a.model.asked(), b.model.asked(), a.titles()), (0, 1, vec![vec![Value::Text("设备 2".into())]]));

    ai::settings::delete_settings(State(a.st.clone()), a.session()).await.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(dump(b.db(), "SELECT count(*) FROM ai_configs"), [[Value::Integer(0)]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn ai_settings_saved_without_a_key_keep_the_one_changed_elsewhere_meanwhile() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let config = id();
    let put = |d: &Device, model: &str, key: Option<&str>| {
        let mut one =
            json!({ "id": config, "provider": "deepseek", "base_url": "https://api.deepseek.com", "model": model, "thinking": "off" });
        if let Some(key) = key {
            one["api_key"] = key.into();
        }
        let settings = json!({ "configs": [one], "active": config });
        ai::settings::put_settings(State(d.st.clone()), d.session(), Json(serde_json::from_value(settings).unwrap()))
    };
    put(a, "m", Some("sk-old")).await.unwrap();
    caught_up(&store, &devices).await;
    // `b` has not read the new key in as it changes the model alone.
    b.view.set_offline(true);
    put(b, "m2", None).await.unwrap();
    put(a, "m", Some("sk-new")).await.unwrap();
    a.synced().await;
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert_same(&devices);
    let kept = dump(b.db(), "SELECT model, CAST(api_key AS TEXT) FROM ai_configs");
    assert_eq!(kept, [[Value::Text("m2".into()), Value::Text("sk-new".into())]]);
    // Read in as cleared, not yet as put in place again: the key put then is the one kept all the same.
    ai::settings::delete_settings(State(a.st.clone()), a.session()).await.unwrap();
    caught_up(&store, &devices).await;
    put(a, "m", Some("sk-newer")).await.unwrap();
    a.synced().await;
    put(b, "m3", None).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    let kept = dump(b.db(), "SELECT model, CAST(api_key AS TEXT) FROM ai_configs");
    assert_eq!(kept, [[Value::Text("m3".into()), Value::Text("sk-newer".into())]]);

    // Stopping, a device keeps them no more; the drive and the others do.
    assert_eq!(b.stop(true).await.unwrap(), StatusCode::NO_CONTENT);
    assert_eq!(dump(b.db(), "SELECT count(*) FROM ai_configs"), [[Value::Integer(0)]]);
    assert_eq!(dump(a.db(), "SELECT count(*) FROM ai_configs"), [[Value::Integer(1)]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_config_synced_before_there_could_be_more_is_read_in_as_the_one_in_use() {
    let (_store, devices) = devices(1).await;
    let a = &devices[0];
    let config =
        json!({ "provider": "deepseek", "base_url": "https://api.deepseek.com", "model": "m", "thinking": "off", "api_key": "sk-old" });
    let old: ai::settings::Synced = serde_json::from_value(json!({ "config": config, "at": 1 })).unwrap();
    let user = a.user.clone();
    a.db().call(move |c| Ok(ai::settings::keep_synced(c, &user, Some(&old))?)).await.unwrap();
    let kept = dump(a.db(), "SELECT id = user_id, active, model, CAST(api_key AS TEXT) FROM ai_configs");
    assert_eq!(kept, [[Value::Integer(1), Value::Integer(1), Value::Text("m".into()), Value::Text("sk-old".into())]]);
}

fn job_create(job: &str) -> serde_json::Value {
    json!([{ "op": "ai_job.create", "id": job, "text": "整理一下设备", "local_time": "2026-11-17 10:00 星期二" }])
}

#[tokio::test(flavor = "multi_thread")]
async fn a_calendar_job_keeps_its_day_and_time_on_another_device() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let job = id();
    let mut create = job_create(&job);
    create[0]["day"] = "2026-11-30".into();
    create[0]["time"] = "13:00".into();
    a.made(create).await.unwrap();
    caught_up(&store, &devices).await;
    let dates = "SELECT day, time FROM ai_jobs";
    assert_eq!(dump(b.db(), dates), [[Value::Text("2026-11-30".into()), Value::Text("13:00".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn only_the_device_that_writes_the_start_organizes_a_job() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let job = id();
    a.made(job_create(&job)).await.unwrap();
    caught_up(&store, &devices).await;
    // Both start it on the data they have, each held as it writes its start; `a`'s goes in first. Not held,
    // `b` may read `a`'s in before it writes, and so write none.
    let (gate_a, gate_b) = (a.view.gate_next_write(), b.view.gate_next_write());
    let a_first = async {
        let held = async {
            arrived(gate_a.arrived).await;
            arrived(gate_b.arrived).await;
            gate_a.open.send(()).unwrap();
        };
        let (from_a, ()) = tokio::join!(a.run(&job), held);
        gate_b.open.send(()).unwrap();
        from_a
    };
    let (from_a, from_b) = tokio::join!(a_first, b.run(&job));
    assert_eq!(from_a.unwrap(), StatusCode::ACCEPTED);
    assert_eq!(from_b.unwrap_err().code(), "conflict");
    until(|| a.job(&job).is_none()).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((a.model.asked(), b.model.asked()), (1, 0));
    assert_eq!(b.titles(), [[Value::Text("设备 1".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_late_answer_of_an_earlier_round_does_not_count_in_the_round_since() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let job = id();
    a.made(job_create(&job)).await.unwrap();
    let late = a.model.hold();
    assert_eq!(a.run(&job).await.unwrap(), StatusCode::ACCEPTED);
    caught_up(&store, &devices).await;
    // Deleted and that undone, the job is tried again on `b` while `a` still waits for its model.
    let delete = b.made(json!([{ "op": "ai_job.delete", "id": job }])).await.unwrap();
    let undo = serde_json::to_value(
        b.db().hold(|c| c.query_row("SELECT id FROM mutations WHERE seq = ?1", [delete.seq], |r| r.get::<_, String>(0))).unwrap(),
    )
    .unwrap();
    b.made(json!([{ "op": "undo", "mutation": undo }])).await.unwrap();
    b.made(json!([{ "op": "ai_job.retry", "id": job }])).await.unwrap();
    let held = b.model.hold();
    assert_eq!(b.run(&job).await.unwrap(), StatusCode::ACCEPTED);
    until(|| b.model.asked() == 1).await;
    late.send(()).unwrap();
    until(|| {
        a.model.asked() == 1 && a.db().hold(|c| c.query_row("SELECT count(*) FROM sync_runs", [], |r| r.get::<_, i64>(0)).unwrap()) == 0
    })
    .await;
    caught_up(&store, &devices).await;
    assert_eq!(b.job(&job).unwrap().0, "running", "the late answer was thrown away");
    held.send(()).unwrap();
    until(|| b.job(&job).is_none()).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(a.titles(), [[Value::Text("设备 2".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_round_started_but_never_read_in_before_the_app_stopped_is_failed_on_restart() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let job = id();
    a.made(job_create(&job)).await.unwrap();
    caught_up(&store, &devices).await;
    // `a` wrote down the round and its start went into the drive, but `a` stopped before reading it.
    let (run, job_id) = (MutationId(Uuid::now_v7()), serde_json::from_value::<AiJobId>(json!(job)).unwrap());
    a.db().hold(|c| c.execute("INSERT INTO sync_runs (run, job_id) VALUES (?1, ?2)", rusqlite::params![run, job_id]).unwrap());
    let start: StepFn = Box::new(move |c, actor, now| mutate::started(c, actor, job_id, now));
    let maker = Maker { user: b.user.clone(), token_id: String::new(), via: Some(ai::ACTOR.into()) };
    assert!(b.drive().step(maker, run, start).await.unwrap());
    assert_eq!(a.job(&job).unwrap().0, "waiting");
    // In the account's language, with no request to take one from.
    for d in [a, b] {
        d.db().hold(|c| {
            let prefs = Prefs { language: Some(Language::En), ..store::prefs(c, &d.user).unwrap() };
            store::set_prefs(c, &d.user, &prefs).unwrap();
        });
    }
    ai::interrupted(&a.st).await.unwrap();
    until(|| a.job(&job).is_some_and(|(state, _)| state == "failed")).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.job(&job), Some(("failed".into(), Some("The server restarted mid-way".into()))));
    until(|| a.count("SELECT count(*) FROM sync_runs") == 0).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_job_being_organized_as_syncing_is_turned_on_fails_and_its_late_answer_never_counts() {
    let store = Arc::new(Store::default());
    let a = device(own(), &store, model(1), data_dir());
    let job = id();
    a.made(job_create(&job)).await.unwrap();
    let late = a.model.hold();
    assert_eq!(a.run(&job).await.unwrap(), StatusCode::ACCEPTED);
    until(|| a.model.asked() == 1).await;
    setup::turn_on(&a.st, &a.dir, on(false), a.view.clone()).await.unwrap();
    until(|| !a.drive().status().enabling).await;
    assert_eq!(a.job(&job), Some(("failed".into(), Some("开启同步，整理中断".into()))));
    // Tried again on a device joining, as `a` still waits for its model.
    let b = device(own(), &store, model(2), data_dir());
    setup::turn_on(&b.st, &b.dir, on(true), b.view.clone()).await.unwrap();
    let devices = [a, b.restarted(&store).await];
    let [a, b] = &devices;
    b.made(json!([{ "op": "ai_job.retry", "id": job }])).await.unwrap();
    let held = b.model.hold();
    assert_eq!(b.run(&job).await.unwrap(), StatusCode::ACCEPTED);
    until(|| b.model.asked() == 1).await;
    caught_up(&store, &devices).await;
    // `a` has the job in `b`'s round, and stops syncing before its own answer comes.
    assert_eq!(a.stop(false).await.unwrap(), StatusCode::NO_CONTENT);
    late.send(()).unwrap();
    // `a`'s round is over once it can try the job again, which is no longer waiting.
    let by = Instant::now() + Duration::from_secs(10);
    while a.run(&job).await.unwrap_err().to_string() != "这条请求不在等待整理" {
        assert!(Instant::now() < by, "the round on `a` did not end");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(a.titles().is_empty(), "{:?}", a.titles());
    held.send(()).unwrap();
    until(|| b.job(&job).is_none()).await;
    assert_eq!(b.titles(), [[Value::Text("设备 2".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_note_for_ai_organizing_goes_to_every_device() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let folder = id();
    a.made(json!([{ "op": "folder.create", "id": folder, "name": "工作" }])).await.unwrap();
    let note =
        |folder: &str| Json(serde_json::from_value::<ai::notes::Note>(json!({ "folder_id": folder, "text": "周报周五交" })).unwrap());
    assert_eq!(ai::notes::put_note(State(a.st.clone()), a.session(), note(&folder)).await.unwrap(), StatusCode::NO_CONTENT);
    assert_eq!(ai::notes::put_note(State(b.st.clone()), b.session(), note(&id())).await.unwrap_err().code(), "not_found");
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.count("SELECT count(*) FROM ai_notes"), 1);
}

fn file(id: &str) -> FileId {
    serde_json::from_value(json!(id)).unwrap()
}

/// The size of a file of `text`.
fn size(text: &str) -> FileSize {
    serde_json::from_value(json!(text.len())).unwrap()
}

/// Makes a task and attaches file `file`, uploaded on `d`, to it.
async fn attach(d: &Device, file: &str) {
    let task = id();
    d.upload(file, "你好").await.unwrap();
    d.made(json!([
        { "op": "task.create", "id": task, "title": "看附件" },
        { "op": "attachment.add", "id": file, "name": "说明.txt", "type": "text/plain", "size": "你好".len(), "task_id": task },
    ]))
    .await
    .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_uploaded_while_syncing_and_attached_after_stopping_goes_with_the_data() {
    let (_store, devices) = devices(1).await;
    let a = &devices[0];
    let (f, task) = (id(), id());
    a.upload(&f, "你好").await.unwrap();
    assert_eq!(a.stop(false).await.unwrap(), StatusCode::NO_CONTENT);
    a.made(json!([
        { "op": "task.create", "id": task, "title": "看附件" },
        { "op": "attachment.add", "id": f, "name": "说明.txt", "type": "text/plain", "size": "你好".len(), "task_id": task },
    ]))
    .await
    .unwrap();
    // Not left out of a snapshot, nor of what goes into a drive as syncing starts again.
    assert_eq!(a.count("SELECT count(*) FROM files WHERE staged"), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attachment_added_on_one_device_is_read_on_another_from_the_drive() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let f = id();
    attach(a, &f).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert!(store.paths().contains(&format!("g/files/{f}")));
    assert_eq!(b.st.files.here(file(&f)).unwrap(), None);
    assert_eq!(b.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
    assert!(b.st.files.here(file(&f)).unwrap().is_some(), "kept here once fetched");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attachments_file_goes_into_the_drive_once_when_another_device_writes_first() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.synced().await;
    b.made(task("b 先写的")).await.unwrap();
    b.synced().await;
    a.view.read_early("g/log/1.json");
    attach(a, &id()).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((a.view.asked_in("g/log"), a.view.asked_in("g/files")), (2, 1));
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_plugin_keeps_in_its_hidden_folders_goes_through_the_drive_as_its_own() {
    use base64::Engine;
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let zip = crate::plugins::tests::zipped(&[
        ("plugin.json", crate::plugins::tests::MANIFEST),
        ("icon.svg", "<svg/>"),
        ("pages/week.html", "<p>hi</p>"),
    ]);
    let data = base64::engine::general_purpose::STANDARD.encode(zip);
    a.tool("install", json!({ "data": data }), MutationId(Uuid::now_v7())).await.unwrap();
    let folder = id();
    let ops = json!([
        { "op": "folder.create", "id": folder, "name": "习惯", "access": "hidden" },
        { "op": "task.create", "id": id(), "title": "跑步", "folder_id": folder },
    ]);
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops, "plugin": "file/habit-tracker" })).unwrap();
    crate::sync::mutate(State(a.st.clone()), a.session(), Json(m)).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.count("SELECT count(*) FROM folders WHERE plugin = 'file/habit-tracker' AND access = 'hidden'"), 1);
    assert_eq!(
        b.count("SELECT count(*) FROM log WHERE json_array_length(hidden) = json_array_length(effects)"),
        1,
        "left out of the history there too"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_plugin_installed_on_one_device_has_its_package_on_another_from_the_drive() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.installs_plugin().await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    let [Value::Text(f), Value::Integer(n)] = &dump(b.db(), "SELECT package ->> '$.file', package ->> '$.size' FROM plugins")[0][..] else {
        panic!("installed")
    };
    assert!(store.paths().contains(&format!("g/files/{f}")));
    let kept = b.st.files.read(file(f), serde_json::from_value(json!(n)).unwrap()).unwrap();
    assert!(nexttodo_plugin_check::repack(&kept).is_ok());

    // What it keeps, and its badges, go along too.
    let task = id();
    let badge = json!({ "op": "plugin.badge", "plugin": "file/habit-tracker", "generation": f, "task": task, "badge": { "text": "3", "color": "primary" } });
    let set = json!({ "op": "plugin.set", "plugin": "file/habit-tracker", "generation": f, "key": "week", "value": [1, 2] });
    a.made(json!([{ "op": "task.create", "id": task, "title": "跑步" }, badge, set])).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((b.count("SELECT count(*) FROM plugin_data"), b.count("SELECT count(*) FROM plugin_badges")), (1, 1));

    // Said by what it changes, it goes there as what that set: an app that knows no `plugin.patch` reads it too (check.sh).
    let [Value::Text(rev)] = &dump(b.db(), "SELECT rev FROM plugin_data")[0][..] else { panic!("set") };
    let edits = json!([{ "op": "replace", "path": "/0", "value": 3 }]);
    let patch = json!({ "op": "plugin.patch", "plugin": "file/habit-tracker", "generation": f, "key": "week", "rev": rev, "patch": edits });
    b.made(json!([patch])).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(dump(a.db(), "SELECT value FROM plugin_data"), [[Value::Text("[3,2]".into())]]);
    let commit = super::commit::unpack(&a.view.get(log(&store).last().unwrap()).unwrap().unwrap()).unwrap();
    let Item::Mutation(m) = &commit.items[0] else { panic!("a change") };
    assert!(matches!(&m.ops[..], [Op::PluginSet { .. }]), "{:?}", m.ops);
}

#[tokio::test]
async fn a_plugins_change_in_an_agents_run_goes_through_the_drive_as_the_agents() {
    use base64::Engine;
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let zip = crate::plugins::tests::zipped(&[
        ("plugin.json", crate::plugins::tests::MANIFEST),
        ("icon.svg", "<svg/>"),
        ("pages/week.html", "<p>hi</p>"),
    ]);
    let data = base64::engine::general_purpose::STANDARD.encode(zip);
    a.tool("install", json!({ "data": data }), MutationId(Uuid::now_v7())).await.unwrap();
    caught_up(&store, &devices).await;
    // A run handed to a page on a, and one queued on b.
    let (run, now) = (id(), a.st.clock.now());
    let runs = "INSERT INTO plugin_runs (id, owner_id, plugin_id, action, args, agent, created_at, sent_at)
                VALUES (?1, ?2, 'file/habit-tracker', 'check', '{}', 'Claude Code', ?3, ?4)";
    a.db().hold(|c| c.execute(runs, rusqlite::params![run, a.user, now, now]).unwrap());
    b.db().hold(|c| c.execute(runs, rusqlite::params![id(), b.user, now, None::<i64>]).unwrap());

    let m: Mutation = serde_json::from_value(json!({
        "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "跑步" }], "plugin": "file/habit-tracker", "run": run
    }))
    .unwrap();
    let made = crate::sync::mutate(State(a.st.clone()), a.session(), Json(m.clone())).await.unwrap().0;
    // Answered, the run is over: the same change sent again is answered as it was.
    a.db().hold(|c| c.execute("DELETE FROM plugin_runs", []).unwrap());
    assert_eq!(crate::sync::mutate(State(a.st.clone()), a.session(), Json(m)).await.unwrap().0.seq, made.seq);
    caught_up(&store, &devices).await;
    assert_eq!(dump(b.db(), "SELECT actor FROM mutations WHERE plugin IS NOT NULL"), [[Value::Text("Claude Code".into())]]);

    // Removed on a, the plugin's queued run on b goes as b hears of it.
    a.tool("uninstall", json!({ "plugin": "file/habit-tracker" }), MutationId(Uuid::now_v7())).await.unwrap();
    caught_up(&store, &devices).await;
    assert_eq!(b.count("SELECT count(*) FROM plugin_runs"), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_plugin_does_for_the_apps_ai_goes_through_the_drive_and_another_device_undoes_it() {
    use base64::Engine;
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let manifest = r#"{"name":{"en":"Habits","zh":"习惯打卡"},"description":{"en":"Habits"},"author":{"name":"A"},"version":"1.0.0",
        "api":"1.1","categories":["habit"],"icon":"icon.svg","screens":["phone"],"background":"background.html",
        "agent":{"actions":[{"id":"add_habit","description":{"en":"Adds a habit"},"params":{"type":"object"}}]}}"#;
    let zip = crate::plugins::tests::zipped(&[("plugin.json", manifest), ("icon.svg", "<svg/>"), ("background.html", "<p>hi</p>")]);
    let data = base64::engine::general_purpose::STANDARD.encode(zip);
    a.tool("install", json!({ "data": data, "on": "all" }), MutationId(Uuid::now_v7())).await.unwrap();

    let job = id();
    a.model.answers.lock().unwrap().extend([
        json!({ "tasks": [{ "title": "喝水" }, { "title": "交周报" }] }).to_string(),
        json!({ "calls": [{ "plugin": "习惯打卡", "action": "add_habit", "args": { "name": "喝水" }, "summary": "添加习惯“喝水”" }], "drop": ["task-1"] }).to_string(),
    ]);
    a.made(json!([{ "op": "ai_job.create", "id": job, "text": "加个习惯喝水，交周报", "local_time": "2026-11-17 10:00 星期二" }]))
        .await
        .unwrap();
    assert_eq!(a.run(&job).await.unwrap(), StatusCode::ACCEPTED);
    until(|| a.job(&job).is_some_and(|(state, _)| state == "ready")).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((b.job(&job).unwrap().0.as_str(), b.titles()), ("ready", vec![vec![Value::Text("交周报".into())]]));

    // The other device confirms it, and a page there does it: the plugin keeps what it is given.
    let (say, mut said) = mpsc::unbounded_channel();
    let seat = b.st.runners.seat(&b.user, say);
    runs::offered(&b.st, &seat, BTreeSet::from([PluginId::try_from("file/habits".to_owned()).unwrap()])).await.unwrap();
    let [Value::Text(call), Value::Text(generation)] =
        &dump(b.db(), "SELECT j.plugins ->> '$.calls[0].id', p.package ->> '$.generation' FROM ai_jobs j, plugins p")[0][..]
    else {
        panic!("a call, of a plugin there")
    };
    let confirmed = || {
        let picked = serde_json::from_value(json!({ "calls": [call], "today": "2026-11-17", "time": "10:05" })).unwrap();
        ai::actions::run(State(b.st.clone()), b.session(), Path(job.clone()), Json(picked))
    };
    let set = |run: RunId, args: serde_json::Value| {
        let set = json!({ "op": "plugin.set", "plugin": "file/habits", "generation": generation, "key": "last", "value": args });
        let m = serde_json::from_value(json!({ "id": id(), "ops": [set], "plugin": "file/habits", "run": run })).unwrap();
        crate::sync::mutate(State(b.st.clone()), b.session(), Json(m))
    };
    let page = async {
        let Some(Ok(ServerMessage::Run { id: run, args, .. })) = said.recv().await else { panic!("a run") };
        set(run, args).await.unwrap();
        runs::answered(&b.st, &seat, run, json!({}), None).await.unwrap();
    };
    let (ran, ()) = tokio::join!(confirmed(), page);
    let ran = serde_json::to_value(ran.unwrap().0).unwrap();
    assert_eq!((&ran["done"], &ran["failed"]), (&json!(1), &serde_json::Value::Null));
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((a.job(&job), a.count("SELECT count(*) FROM plugin_data"), a.count("SELECT count(*) FROM sync_runs")), (None, 1, 0));

    // Undone on the first, what the plugin did goes too, and the call can be had done again; done again by the other as it undoes that,
    // with what the plugin had set.
    let undo = async |on: &Device, change: serde_json::Value| {
        let undone = id();
        let m = serde_json::from_value(json!({ "id": undone, "ops": [{ "op": "undo", "mutation": change }] })).unwrap();
        crate::sync::mutate(State(on.st.clone()), on.session(), Json(m)).await.unwrap();
        caught_up(&store, &devices).await;
        assert_same(&devices);
        json!(undone)
    };
    let undone = undo(a, ran["change"].clone()).await;
    assert_eq!((b.job(&job).unwrap().0.as_str(), b.count("SELECT count(*) FROM plugin_data")), ("ready", 0));
    let again = undo(b, undone).await;
    assert_eq!(dump(a.db(), "SELECT value FROM plugin_data"), [[Value::Text(r#"{"name":"喝水"}"#.into())]]);
    undo(a, again).await;
    assert_eq!((b.job(&job).unwrap().0.as_str(), b.count("SELECT count(*) FROM plugin_data")), ("ready", 0));

    // The drive out of reach as the plugin changes something, and its page gone before it answers: the change goes in before the end of
    // the round, and is undone with it.
    let page = async {
        let Some(Ok(ServerMessage::Run { id: run, args, .. })) = said.recv().await else { panic!("a run") };
        b.view.set_offline(true);
        set(run, args).await.unwrap();
        drop(seat);
        until(|| b.view.refused() > 0).await;
        b.view.set_offline(false);
        b.drive().pull();
    };
    let (ran, ()) = tokio::join!(confirmed(), page);
    let ran = serde_json::to_value(ran.unwrap().0).unwrap();
    assert_eq!(
        (&ran["done"], &ran["failed"], b.count("SELECT count(*) FROM plugin_data")),
        (&json!(0), &json!("可能已执行，请在插件中确认"), 1)
    );
    b.made(json!([{ "op": "undo", "mutation": ran["change"] }])).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!((a.job(&job).unwrap().0.as_str(), a.count("SELECT count(*) FROM plugin_data")), ("ready", 0));
}

/// A stand-in for GitHub with repository `o/habit`, whose latest release is `latest`: its tag and package.
async fn github(latest: Arc<Mutex<(String, Vec<u8>)>>) -> String {
    use axum::routing::get;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let (asset, released) = (format!("{base}/asset"), latest.clone());
    let release = move || {
        let (tag, zip) = released.lock().unwrap().clone();
        let assets = json!([{ "name": "plugin.zip", "browser_download_url": asset, "size": zip.len() }]);
        async move { axum::Json(json!({ "tag_name": tag, "published_at": "2026-12-01T08:00:00Z", "assets": assets })) }
    };
    let app = axum::Router::new()
        .route("/repos/o/habit/releases/latest", get(release))
        .route("/asset", get(move || std::future::ready(latest.lock().unwrap().1.clone())))
        .route(&format!("/repos/{}/contents/blocked.json", crate::github::LIST), get(|| async { r#"{"blocked":[]}"# }));
    crate::spawn(axum::serve(listener, app).into_future());
    base
}

#[tokio::test(flavor = "multi_thread")]
async fn the_versions_a_plugin_keeps_go_with_it_through_the_drive() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let package = |version: &str, permissions: &str| {
        let manifest = crate::plugins::tests::MANIFEST
            .replace(r#""version":"1.0.0""#, &format!(r#""version":"{version}""#))
            .replace(r#""api":"1.0","#, &format!(r#""api":"1.0","permissions":{permissions},"#));
        (
            version.to_owned(),
            crate::plugins::tests::zipped(&[("plugin.json", &manifest), ("icon.svg", "<svg/>"), ("pages/week.html", "<p>hi</p>")]),
        )
    };
    let latest = Arc::new(Mutex::new(package("1.0.0", "[]")));
    let st = a.st.clone().with_github(&github(latest.clone()).await, None);
    let v1 = crate::plugins::checked(&st, &a.user, crate::plugins::Source::GitHub("o/habit".into())).await.unwrap();
    a.made(json!([{ "op": "plugin.install", "plugin": v1.plugin, "manifest": v1.manifest, "file": v1.file, "size": v1.size }]))
        .await
        .unwrap();
    // Updated by itself, then a version asking for more offered.
    *latest.lock().unwrap() = package("1.1.0", "[]");
    crate::plugins::updates::check(&st).await.unwrap();
    *latest.lock().unwrap() = package("1.2.0", r#"["read"]"#);
    crate::plugins::updates::check(&st).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    let kept = "SELECT package ->> '$.manifest.version', package ->> '$.previous.file', package ->> '$.pending.file' FROM plugins";
    let [Value::Text(version), Value::Text(previous), Value::Text(pending)] = &dump(b.db(), kept)[0][..] else { panic!("kept") };
    assert_eq!(version, "1.1.0");
    assert_eq!(*previous, v1.file.to_string());
    assert!(store.paths().contains(&format!("g/files/{pending}")));
    assert_eq!(b.count(&format!("SELECT count(*) FROM files WHERE id IN ('{previous}', '{pending}') AND unused_at IS NULL")), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attachment_saved_back_on_one_device_has_the_new_file_on_another() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (task, first, saved) = (id(), id(), id());
    a.upload(&first, "你好").await.unwrap();
    a.made(json!([
        { "op": "task.create", "id": task, "title": "看附件" },
        { "op": "attachment.add", "id": first, "name": "说明.txt", "type": "text/plain", "size": "你好".len(), "task_id": task },
    ]))
    .await
    .unwrap();
    a.upload(&saved, "改过了").await.unwrap();
    a.made(json!([{ "op": "attachment.save", "file": saved, "was": first, "type": "text/plain", "size": "改过了".len(),
        "task_id": task, "name": "说明（冲突）.txt" }]))
        .await
        .unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.st.files.read(file(&saved), size("改过了")).unwrap(), "改过了".as_bytes());
    assert_eq!(b.count("SELECT count(*) FROM files WHERE old_of IS NOT NULL"), 1, "the first kept for undoing");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_folder_copied_where_its_files_are_not_yet_copies_them_from_the_drive() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (folder, task, f) = (id(), id(), id());
    a.upload(&f, "你好").await.unwrap();
    a.made(json!([
        { "op": "folder.create", "id": folder, "name": "合同" },
        { "op": "task.create", "id": task, "title": "看附件", "folder_id": folder },
        { "op": "attachment.add", "id": f, "name": "说明.txt", "type": "text/plain", "size": "你好".len(), "task_id": task },
    ]))
    .await
    .unwrap();
    let g = id();
    attach(a, &g).await;
    caught_up(&store, &devices).await;
    assert_eq!((b.st.files.here(file(&f)).unwrap(), b.st.files.here(file(&g)).unwrap()), (None, None));

    // By an agent, and by the page, each fetching a file not here.
    b.tool("copy", json!({ "folder": "/合同" }), MutationId(Uuid::now_v7())).await.unwrap();
    let (copy, other) = (id(), id());
    b.copy_file(&copy, &g).await.unwrap();
    b.made(json!([
        { "op": "task.create", "id": other, "title": "再看" },
        { "op": "attachment.add", "id": copy, "name": "说明.txt", "type": "text/plain", "size": "你好".len(), "task_id": other },
    ]))
    .await
    .unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    let ids = dump(a.db(), "SELECT id FROM attachments ORDER BY id");
    assert_eq!(ids.len(), 4);
    for row in ids {
        let Value::Text(id) = &row[0] else { unreachable!() };
        assert_eq!(a.st.files.read(file(id), size("你好")).unwrap(), "你好".as_bytes(), "{id} in the drive");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_in_the_drive_not_of_the_size_recorded_is_not_kept() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let f = id();
    attach(a, &f).await;
    caught_up(&store, &devices).await;
    let path = format!("g/files/{f}");
    a.view.delete(&path).unwrap();
    a.view.create(&path, "你".as_bytes()).unwrap();
    assert!(b.st.files.read(file(&f), size("你好")).is_err());
    assert_eq!(b.st.files.here(file(&f)).unwrap(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_in_the_drive_already_is_done_with() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    // As one is that went in without word of it.
    let f = id();
    a.view.create(&format!("g/files/{f}"), "你好".as_bytes()).unwrap();
    attach(a, &f).await;
    a.synced().await;
    assert_eq!((log(&store).len(), a.count("SELECT count(*) FROM to_upload")), (1, 0));
}

#[tokio::test(flavor = "multi_thread")]
async fn files_cleared_through_the_drive_are_gone_everywhere_and_their_ids_not_used_again() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (attached, staged) = (id(), id());
    attach(a, &attached).await;
    // Uploaded on `b` and never attached: `b`'s alone, until it is cleared.
    b.upload(&staged, "草稿").await.unwrap();
    let delete = a.made(json!([{ "op": "attachment.delete", "id": attached }])).await.unwrap();
    caught_up(&store, &devices).await;
    let later = a.st.clock.now() + 1000;
    a.drive().purge(later).await.unwrap();
    assert_eq!(a.count("SELECT count(*) FROM files WHERE purged"), 0, "the change that deleted it can be undone");
    a.drive().clear_log(a.maker(), None).await.unwrap();
    a.drive().purge(later).await.unwrap();
    b.drive().purge(later).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.count("SELECT count(*) FROM deliveries"), 0, "the log is cleared on every device");
    assert_eq!(b.count("SELECT count(*) FROM mutations WHERE packed IS NOT NULL"), 0);
    assert_eq!(a.count("SELECT count(*) FROM files WHERE purged"), 2);
    for f in [&attached, &staged] {
        assert!(!store.paths().contains(&format!("g/files/{f}")));
        for d in &devices {
            assert_eq!(d.st.files.here(file(f)).unwrap(), None);
        }
    }
    assert_eq!(a.upload(&attached, "你好").await.unwrap_err().code(), "conflict");
    let undo = a.db().hold(|c| c.query_row("SELECT id FROM mutations WHERE seq = ?1", [delete.seq], |r| r.get::<_, String>(0)).unwrap());
    assert_eq!(a.made(json!([{ "op": "undo", "mutation": undo }])).await.unwrap_err().code(), "not_found");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_cleared_while_it_was_on_its_way_into_the_drive_is_not_left_there() {
    for reached_anew in [false, true] {
        cleared_on_its_way(reached_anew).await;
    }
}

async fn cleared_on_its_way(reached_anew: bool) {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    let (f, gate) = (id(), a.view.gate_next_write_in("g/files"));
    attach(a, &f).await;
    arrived(gate.arrived).await;
    a.made(json!([{ "op": "attachment.delete", "id": f }])).await.unwrap();
    a.drive().clear_log(a.maker(), None).await.unwrap();
    a.drive().purge(a.st.clock.now() + 1000).await.unwrap();
    if reached_anew {
        setup::change(&a.st, &a.dir, config(), Arc::new(View::new(store.clone()))).await.unwrap();
        a.made(task("经新的地址")).await.unwrap();
        until(|| a.unsent() == 0).await;
    }
    // Deleted there before it came.
    gate.open.send(()).unwrap();
    until(|| a.count("SELECT count(*) FROM to_upload") == 0).await;
    assert_eq!(a.view.asked_in("g/files"), 1);
    assert!(!store.paths().contains(&format!("g/files/{f}")), "{:?}", store.paths());
}

fn task(title: &str) -> serde_json::Value {
    json!([{ "op": "task.create", "id": id(), "title": title }])
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_turning_syncing_on_puts_its_data_in_the_drive_and_one_joining_takes_that_for_its_own() {
    let store = Arc::new(Store::default());
    let a = device(own(), &store, model(1), data_dir());
    let f = id();
    attach(&a, &f).await;
    let gate = a.view.gate_next_write_in("snapshots");
    setup::turn_on(&a.st, &a.dir, on(false), a.view.clone()).await.unwrap();
    // Made as the first generation is on its way into the drive, it goes in after.
    arrived(gate.arrived).await;
    a.made(task("开启时改的")).await.unwrap();
    assert!(a.drive().status().enabling);
    gate.open.send(()).unwrap();
    until(|| !a.drive().status().enabling).await;
    a.synced().await;
    let g = a.generation();
    assert_eq!(store.paths(), [format!("{g}/files/{f}"), format!("{g}/log/1.json"), format!("{g}/snapshots/0.db.gz"), POINTER.into()]);

    let b = device(own(), &store, model(2), data_dir());
    b.made(task("这台设备原来的")).await.unwrap();
    assert_eq!(setup::turn_on(&b.st, &b.dir, on(false), b.view.clone()).await.unwrap_err().code(), "has_data");
    setup::turn_on(&b.st, &b.dir, on(true), b.view.clone()).await.unwrap();
    let devices = [a, b.restarted(&store).await];
    let [a, b] = &devices;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.titles(), [[Value::Text("开启时改的".into())], [Value::Text("看附件".into())]]);
    assert_ne!(dump(a.db(), "SELECT value FROM epoch"), dump(b.db(), "SELECT value FROM epoch"));
    assert_eq!(b.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
    b.made(task("加入后改的")).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
}

#[tokio::test(flavor = "multi_thread")]
async fn of_two_devices_turning_syncing_on_in_one_empty_folder_at_once_one_does_and_the_other_says_so() {
    let store = Arc::new(Store::default());
    let (a, b) = (device(own(), &store, model(1), data_dir()), device(own(), &store, model(2), data_dir()));
    // Both found the folder empty.
    let enable = async |d: &Device| {
        let reached = Reached { plain: d.view.clone(), generation: id(), key: None };
        Drive::enable(&d.st, d.dir.clone(), reached).await
    };
    let (on_a, on_b) = tokio::join!(enable(&a), enable(&b));
    on_a.unwrap();
    on_b.unwrap();
    until(|| a.st.drive.stopped().is_some() || b.st.drive.stopped().is_some()).await;
    let (on, off) = if a.st.drive.stopped().is_some() { (&b, &a) } else { (&a, &b) };
    assert_eq!(off.st.drive.stopped().unwrap(), Trouble::Taken.message());
    assert!(off.syncing().is_none());
    assert_eq!(off.count("SELECT count(*) FROM sync_state"), 0);
    until(|| !on.drive().status().enabling).await;
    let g = on.generation();
    assert!(store.paths().iter().all(|p| p == POINTER || p.starts_with(&g)), "{:?}", store.paths());
    off.made(task("只在这台设备上")).await.unwrap();
    on.made(task("写进网盘")).await.unwrap();
    on.synced().await;
    assert_eq!(log(&store), [format!("{g}/log/1.json")]);
}

#[tokio::test(flavor = "multi_thread")]
async fn turning_syncing_on_goes_on_as_the_app_starts_again_with_what_was_made_meanwhile_on_top() {
    let store = Arc::new(Store::default());
    let a = device(own(), &store, model(1), data_dir());
    attach(&a, &id()).await;
    let gate = a.view.gate_next_write_in("snapshots");
    setup::turn_on(&a.st, &a.dir, on(false), a.view.clone()).await.unwrap();
    arrived(gate.arrived).await;
    a.made(task("开启时加的")).await.unwrap();
    attach(&a, &id()).await;
    let g = a.generation();
    a.drive().stop().await;
    // Its snapshot goes in after all, without word of it.
    gate.open.send(()).unwrap();
    until(|| store.paths().contains(&format!("{g}/snapshots/0.db.gz"))).await;
    assert!(!store.paths().contains(&POINTER.to_owned()));
    a.start().await;
    assert!(a.drive().status().enabling);
    until(|| !a.drive().status().enabling).await;
    assert_eq!(a.generation(), g);
    a.synced().await;

    let b = device(own(), &store, model(2), data_dir());
    setup::turn_on(&b.st, &b.dir, on(true), b.view.clone()).await.unwrap();
    let devices = [a, b.restarted(&store).await];
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(devices[1].titles().len(), 3);
    assert_eq!(store.paths().iter().filter(|p| p.contains("/files/")).count(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_whose_folder_was_made_anew_stops_syncing_and_keeps_what_it_changes_then() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.made(task("一")).await.unwrap();
    caught_up(&store, &devices).await;
    // Stopping leaves the drive as it is.
    assert_eq!(b.stop(false).await.unwrap(), StatusCode::NO_CONTENT);
    assert!(b.syncing().is_none());
    b.made(task("只在 b 上")).await.unwrap();
    assert_eq!(log(&store), ["g/log/1.json"]);
    // The folder deleted, and syncing turned on in it again with `b`'s data, as `a` runs.
    b.view.delete("g").unwrap();
    b.view.delete(POINTER).unwrap();
    setup::turn_on(&b.st, &b.dir, on(false), b.view.clone()).await.unwrap();
    let drive = a.drive();
    a.made(task("二")).await.unwrap();
    assert!(matches!(drive.sync(WAIT).await, Synced::Stopped));
    assert_eq!(a.st.drive.stopped().unwrap(), Trouble::Replaced.message());
    assert!(a.syncing().is_none());
    // What went up as it found out is in the old folder, which no one reads.
    until(|| b.syncing().is_some_and(|d| d.status().synced_at.is_some())).await;
    assert_ne!(b.generation(), "g");
    assert_eq!(log(&store), ["g/log/2.json"]);
    a.made(task("三")).await.unwrap();
    assert_eq!((a.titles().len(), a.unsent()), (3, 0), "what was made here stays, and is no longer for a drive");
}

#[tokio::test(flavor = "multi_thread")]
async fn devices_that_write_nothing_find_out_that_the_folder_was_made_anew() {
    let (_, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    until(|| [a, b].iter().all(|d| d.drive().status().synced_at.is_some())).await;
    a.view.delete(POINTER).unwrap();
    a.view.create(POINTER, &pointer("h")).unwrap();
    // As asked by the user; or some time after, as it looks for new commits.
    assert!(matches!(a.drive().sync(WAIT).await, Synced::Stopped));
    b.ahead.store(CHECK_MS, Ordering::SeqCst);
    b.drive().pull();
    until(|| b.st.drive.stopped().is_some()).await;
    assert_eq!([a, b].map(|d| d.st.drive.stopped()), [(); 2].map(|()| Some(Trouble::Replaced.message())));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_drive_reached_another_way_is_synced_through_only_as_the_same_folder() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    // Another folder is turned down, and nothing is written there.
    let other = Arc::new(Store::default());
    assert_eq!(setup::change(&a.st, &a.dir, config(), Arc::new(View::new(other.clone()))).await.unwrap_err().code(), "invalid");
    assert!(other.paths().is_empty(), "{:?}", other.paths());
    // What waits as the drive can't be reached the old way goes in the new way, through the same task.
    a.view.set_offline(true);
    a.made(task("一")).await.unwrap();
    until(|| a.view.refused() > 0).await;
    setup::change(&a.st, &a.dir, config(), Arc::new(View::new(store.clone()))).await.unwrap();
    a.synced().await;
    a.made(task("二")).await.unwrap();
    a.synced().await;
    assert_eq!(log(&store), ["g/log/1.json", "g/log/2.json"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_the_old_way_answers_after_the_drive_is_reached_another_way_is_asked_again() {
    let (old, devices) = devices(1).await;
    let a = &devices[0];
    // The same folder copied elsewhere, the old way still reaching the copy.
    let new = Arc::new(Store::default());
    let (from, to) = (View::new(old.clone()), View::new(new.clone()));
    for path in old.paths() {
        to.create(&path, &from.get(&path).unwrap().unwrap()).unwrap();
    }
    let gate = a.view.gate_next_write();
    a.made(task("一")).await.unwrap();
    arrived(gate.arrived).await;
    setup::change(&a.st, &a.dir, config(), Arc::new(View::new(new.clone()))).await.unwrap();
    gate.open.send(()).unwrap();
    a.synced().await;
    assert_eq!(log(&new), ["g/log/1.json"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn stopping_ends_the_sync_task_at_once_and_it_writes_nothing_here_after() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    let gate = d.view.gate_next_write();
    d.made(task("停止前改的")).await.unwrap();
    arrived(gate.arrived).await;
    d.unnumbered();
    let waiting = d.change(task("等着写进网盘的"), None);
    assert_eq!(d.stop(true).await.unwrap(), StatusCode::NO_CONTENT);
    // Sent again by the page, and made directly.
    let e = tokio::time::timeout(Duration::from_secs(5), waiting).await.expect("answered as syncing stops").unwrap_err();
    assert_eq!(e.code(), "internal");
    d.made(task("停止后改的")).await.unwrap();
    // The write the task left goes on, and its commit is in the drive for the other devices.
    gate.open.send(()).unwrap();
    until(|| log(&store).len() == 1).await;
    assert_eq!(d.titles(), [[Value::Text("停止前改的".into())], [Value::Text("停止后改的".into())]]);
    assert_eq!((d.count("SELECT count(*) FROM sync_state"), d.unsent()), (0, 0));
}

#[tokio::test(flavor = "multi_thread")]
async fn stopping_downloads_the_files_still_of_use_first_or_asks_before_going_on_without() {
    let (store, devices) = devices(3).await;
    let (a, b, c) = (&devices[0], &devices[1], &devices[2]);
    let (f, deleted) = (id(), id());
    attach(a, &f).await;
    // Deleted, which undoing brings back.
    attach(a, &deleted).await;
    a.made(json!([{ "op": "attachment.delete", "id": deleted }])).await.unwrap();
    caught_up(&store, &devices).await;
    for d in [b, c] {
        d.view.set_offline(true);
        assert_eq!(d.stop(false).await.unwrap_err().code(), "files_not_here");
        assert!(d.syncing().is_some());
    }
    b.view.set_offline(false);
    assert_eq!(b.stop(false).await.unwrap(), StatusCode::NO_CONTENT);
    for f in [&f, &deleted] {
        assert_eq!(b.st.files.here(file(f)).unwrap().as_deref(), Some("你好".as_bytes()));
    }
    assert_eq!(c.stop(true).await.unwrap(), StatusCode::NO_CONTENT);
    assert!(c.syncing().is_none());
    assert_eq!(c.st.files.here(file(&f)).unwrap(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn stopping_writes_what_was_made_here_into_the_drive_first_or_asks_before_going_on_without() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.view.set_offline(true);
    attach(d, &id()).await;
    d.made(task("一")).await.unwrap();
    let e = d.stop(false).await.unwrap_err();
    assert_eq!(
        (e.code(), e.to_string().as_str()),
        ("not_in_drive", "2 项改动、1 个附件尚未写入网盘，此时停止同步，其他设备上将没有这些内容")
    );
    assert!(d.syncing().is_some());
    let Err(e) = d.tool("sync", json!({}), MutationId(Uuid::now_v7())).await else { panic!("said it synced") };
    assert_eq!(e.to_string(), "同步受阻：offline；2 项改动、1 个附件已保存在这台设备上，恢复后自动写入网盘");
    d.view.set_offline(false);
    assert_eq!(d.stop(false).await.unwrap(), StatusCode::NO_CONTENT);
    assert_eq!(store.paths().len(), 1 + log(&store).len() + 1, "{:?}", store.paths());
    assert_eq!(d.titles().len(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn stopping_downloads_too_the_files_of_attachments_read_in_as_it_stops() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let job = id();
    b.made(job_create(&job)).await.unwrap();
    let held = b.model.hold();
    assert_eq!(b.run(&job).await.unwrap(), StatusCode::ACCEPTED);
    until(|| b.model.asked() == 1).await;
    caught_up(&store, &devices).await;
    // As `b` stops, failing the job it organizes, `a` adds an attachment, which `b` reads in first.
    let (f, gate) = (id(), b.view.gate_next_write());
    let (stopped, ()) = tokio::join!(b.stop(false), async {
        arrived(gate.arrived).await;
        attach(a, &f).await;
        a.synced().await;
        gate.open.send(()).unwrap();
    });
    assert_eq!(stopped.unwrap(), StatusCode::NO_CONTENT);
    assert_eq!(b.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
    assert_eq!(b.job(&job).unwrap().0, "failed");
    held.send(()).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_backup_taken_while_syncing_restores_to_data_that_can_be_synced_anew() {
    let (_, mut devices) = devices(1).await;
    let d = devices.remove(0);
    d.made(task("备份前改的")).await.unwrap();
    let backup = std::env::temp_dir().join(format!("nexttodo-backup-{}.db", id()));
    d.db().hold(|c| crate::db::copy(c, &backup)).unwrap();
    d.stop(false).await.unwrap();
    backup::prepare(&d.dir, &backup).unwrap();
    backup::commit(&d.dir).unwrap();
    std::fs::remove_file(&backup).unwrap();
    // On an empty folder, for every device to use the backup.
    let store = Arc::new(Store::default());
    let d = d.reopened(&store);
    setup::turn_on(&d.st, &d.dir, on(false), d.view.clone()).await.unwrap();
    until(|| !d.drive().status().enabling).await;
    d.made(task("恢复后改的")).await.unwrap();
    d.synced().await;
    assert_eq!(log(&store), [format!("{}/log/1.json", d.generation())]);
    assert_eq!(d.titles(), [[Value::Text("备份前改的".into())], [Value::Text("恢复后改的".into())]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_backup_taken_while_syncing_has_the_files_only_in_the_drive_and_those_undoing_brings_back() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (f, deleted) = (id(), id());
    attach(a, &f).await;
    attach(a, &deleted).await;
    a.made(json!([{ "op": "attachment.delete", "id": deleted }])).await.unwrap();
    caught_up(&store, &devices).await;
    let db = b.dir.join(backup::DB_DIR);
    std::fs::create_dir_all(&db).unwrap();
    b.db().hold(|c| crate::db::copy(c, &db.join(backup::DB_FILE))).unwrap();
    let to = b.dir.with_extension("tar");
    backup::write(&b.dir, &b.st.files, &to).unwrap();
    let mut tar = tar::Archive::new(std::fs::File::open(&to).unwrap());
    let names: Vec<String> = tar.entries().unwrap().map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned()).collect();
    std::fs::remove_file(&to).unwrap();
    for f in [&f, &deleted] {
        assert!(names.contains(&format!("files/{f}")), "{names:?}");
    }
}

/// A backup of `d`'s data as the app makes one: the database in it.
fn backed_up(d: &Device) -> Db {
    let db = d.dir.join(backup::DB_DIR);
    std::fs::create_dir_all(&db).unwrap();
    let _ = std::fs::remove_file(db.join(backup::DB_FILE));
    d.db().hold(|c| crate::db::copy(c, &db.join(backup::DB_FILE))).unwrap();
    let to = d.dir.with_extension("tar");
    backup::write(&d.dir, &d.st.files, &to).unwrap();
    let mut tar = tar::Archive::new(std::fs::File::open(&to).unwrap());
    let mut there = tar.entries().unwrap().map(|e| e.unwrap()).find(|e| e.path().unwrap().ends_with(backup::DB_FILE)).unwrap();
    let from = d.dir.join("backed-up.db");
    there.unpack(&from).unwrap();
    std::fs::remove_file(&to).unwrap();
    Db::open(&from).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_backup_has_what_was_made_here_though_not_in_the_drive_yet_and_none_of_the_keys_on_their_way_there() {
    let (_store, devices) = devices(1).await;
    let d = &devices[0];
    let config = |key: &str| {
        let one = json!({ "id": "019a4b2c-0000-7000-8000-000000000001", "provider": "deepseek", "base_url": "https://api.deepseek.com", "model": "m", "thinking": "off", "api_key": key });
        ai::settings::put_settings(
            State(d.st.clone()),
            d.session(),
            Json(serde_json::from_value(json!({ "configs": [one], "active": one["id"] })).unwrap()),
        )
    };
    config("sk-first").await.unwrap();
    d.synced().await;
    d.view.set_offline(true);
    config("sk-second").await.unwrap();
    ai::settings::delete_settings(State(d.st.clone()), d.session()).await.unwrap();
    d.made(task("还没进网盘")).await.unwrap();
    let kept = "SELECT (SELECT count(*) FROM unsent) + (SELECT count(*) FROM dropped) + (SELECT count(*) FROM ai_configs) + (SELECT count(*) FROM sync_state)";
    for aside in [false, true] {
        // Copied as those are taken back for another device's, too.
        if aside {
            d.db().hold(|c| super::unsent::without(c).unwrap());
            assert!(d.titles().is_empty());
        }
        let backup = backed_up(d);
        assert_eq!(dump(&backup, "SELECT title FROM tasks"), [[Value::Text("还没进网盘".into())]], "{aside}");
        assert_eq!(dump(&backup, kept), [[Value::Integer(0)]], "{aside}");
    }
    // The app stopped there, say: what is made next is made on them.
    d.made(task("接着改")).await.unwrap();
    assert_eq!((d.titles().len(), d.unsent()), (2, 4));
}

/// A device that makes changes, and one that has been away for an hour since, with nothing to write.
async fn one_back_after(changes: usize) -> (Arc<Store>, Vec<Device>) {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    assert!(matches!(b.drive().sync(WAIT).await, Synced::Done));
    many(a, changes).await;
    b.ahead.store(3600 * 1000, Ordering::SeqCst);
    b.view.requests();
    (store, devices)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_back_from_a_while_away_asks_for_all_it_needs_to_know_at_once() {
    let (_store, devices) = one_back_after(3).await;
    let b = &devices[1];
    // The snapshots' names, four commits, and whether the folder is still the one.
    b.view.meet(6);
    assert!(matches!(b.drive().sync(WAIT).await, Synced::Done));
    assert_eq!(b.applied(), 3);
    assert_eq!(b.view.requests(), 6, "and nothing else");
    assert_same(&devices);
}

#[tokio::test(start_paused = true)]
async fn a_change_goes_up_as_the_device_asks_whether_the_folder_is_still_the_one() {
    let (_store, devices) = devices(1).await;
    let d = &devices[0];
    d.synced().await;
    tokio::time::sleep(Duration::from_secs(5)).await;
    d.view.requests();
    d.view.meet(2);
    d.made(task("一")).await.unwrap();
    tokio::time::sleep(Duration::from_secs(4)).await;
    assert_eq!((d.unsent(), d.view.requests()), (0, 2));
    for i in 0..10 {
        d.made(task(&format!("第 {i} 项"))).await.unwrap();
        tokio::time::sleep(Duration::from_secs(4)).await;
    }
    assert_eq!((d.unsent(), d.view.requests()), (0, 20), "the same for each of those that follow");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attachment_is_on_the_other_devices_before_its_file_and_what_is_changed_meanwhile_too() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (f, gate) = (id(), a.view.gate_next_write_in("g/files"));
    attach(a, &f).await;
    arrived(gate.arrived).await;
    a.made(task("传附件时改的")).await.unwrap();
    // Not all made here is in the drive.
    assert!(matches!(a.drive().sync(Duration::from_millis(300)).await, Synced::Pending));
    b.synced().await;
    assert_eq!(b.titles().len(), 2);
    let e = ApiError::from(b.st.files.read(file(&f), size("你好")).unwrap_err());
    assert_eq!((e.code(), e.to_string().as_str()), ("unavailable", "附件的文件正在从另一台设备上传，请稍后再试"));
    gate.open.send(()).unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
    assert_eq!(a.view.asked_in("g/files"), 1);
}

#[tokio::test(start_paused = true)]
async fn a_file_the_drive_does_not_take_is_tried_again_ever_later_and_the_others_go_on() {
    let (_store, devices) = devices(1).await;
    let d = &devices[0];
    let (t, file) = (id(), id());
    d.made(json!([{ "op": "task.create", "id": t, "title": "带附件" }])).await.unwrap();
    d.upload(&file, "放不下的").await.unwrap();
    let files = format!("{}/files", d.generation());
    d.view.refuse(&files, true);
    let attach =
        json!([{ "op": "attachment.add", "id": file, "name": "a.txt", "type": "text/plain", "size": size("放不下的"), "task_id": t }]);
    d.made(attach).await.unwrap();
    tokio::time::sleep(Duration::from_secs(10 * 60)).await;
    assert_eq!(d.drive().status().problem.as_deref(), Some("refused"));
    // After 1, 2, 4 … seconds.
    let tries = d.view.asked_in(&files);
    assert!((9..=11).contains(&tries), "{tries}");
    d.made(task("别的")).await.unwrap();
    assert!(matches!(d.drive().sync(WAIT).await, Synced::HeldUp(_)));
    // Room was made, and the user asks for it to go now.
    d.view.refuse(&files, false);
    d.synced().await;
    assert_eq!(d.drive().status().problem, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_on_its_way_again_does_not_have_the_drive_looked_at_all_the_while() {
    let (_store, devices) = devices(1).await;
    let d = &devices[0];
    let (t, file) = (id(), id());
    d.made(json!([{ "op": "task.create", "id": t, "title": "带附件" }])).await.unwrap();
    d.upload(&file, "很大的文件").await.unwrap();
    d.view.refuse("g/files", true);
    let attach =
        json!([{ "op": "attachment.add", "id": file, "name": "a.txt", "type": "text/plain", "size": size("很大的文件"), "task_id": t }]);
    d.made(attach).await.unwrap();
    until(|| d.drive().status().problem.is_some()).await;
    // Tried again a little later, held on its way.
    let gate = d.view.gate_next_write_in("g/files");
    d.view.refuse("g/files", false);
    arrived(gate.arrived).await;
    d.view.requests();
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(d.view.requests() <= 2);
    gate.open.send(()).unwrap();
    d.synced().await;
}

#[tokio::test(start_paused = true)]
async fn a_change_with_a_file_made_before_is_answered_though_the_drive_takes_no_file_now() {
    let (_store, devices) = devices(1).await;
    let d = &devices[0];
    let (t, file) = (id(), id());
    d.made(json!([{ "op": "task.create", "id": t, "title": "带附件" }])).await.unwrap();
    d.upload(&file, "文件").await.unwrap();
    let ops = json!([{ "op": "attachment.add", "id": file, "name": "a.txt", "type": "text/plain", "size": size("文件"), "task_id": t }]);
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops })).unwrap();
    let first = d.drive().mutate(d.maker(), m.clone(), None, None).await.unwrap();
    d.synced().await;
    // Its answer lost, and the app started anew.
    d.drive().stop().await;
    d.start().await;
    d.view.refuse(&format!("{}/files", d.generation()), true);
    let again = d.drive().mutate(d.maker(), m, None, Some(Instant::now() + WAIT)).await.unwrap();
    assert_eq!(again.seq, first.seq);
}

/// How many requests `d` makes in the next `wait`.
async fn requests_in(d: &Device, wait: Duration) -> usize {
    d.view.requests();
    tokio::time::sleep(wait).await;
    d.view.requests()
}

#[tokio::test(start_paused = true)]
async fn the_drive_is_looked_at_as_often_as_the_app_is_looked_at() {
    const HOUR: Duration = Duration::from_secs(3600);
    let (_store, devices) = devices(1).await;
    let d = &devices[0];
    // No page in sight: every minute, the pointer every ten and the snapshots once.
    tokio::time::sleep(HOUR).await;
    let unseen = requests_in(d, HOUR).await;
    assert!((60..=70).contains(&unseen), "{unseen}");
    let mut page = d.st.drive.page();
    let seen = requests_in(d, HOUR).await;
    assert!((120..=140).contains(&seen), "{seen}");
    // Brought to the front, or something changed: every ten seconds for two minutes.
    d.drive().pull();
    let used = requests_in(d, Duration::from_secs(120)).await;
    assert!((12..=16).contains(&used), "{used}");
    page.set(false);
    let gone = requests_in(d, HOUR).await;
    assert!((60..=70).contains(&gone), "{gone}");
    drop(page);
}

#[tokio::test(start_paused = true)]
async fn an_agent_reading_with_no_page_in_sight_has_the_drive_looked_at_first() {
    let (_store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    tokio::time::sleep(Duration::from_secs(45)).await;
    a.made(task("刚在别处加的")).await.unwrap();
    a.synced().await;
    let read = |reply: Reply| reply.output.text;
    let none = || MutationId::try_from(Uuid::now_v7()).unwrap();
    assert!(read(b.tool("next", json!({}), none()).await.unwrap()).contains("刚在别处加的"));
    // Looked at just now, it is not again.
    b.view.requests();
    b.tool("next", json!({}), none()).await.unwrap();
    assert_eq!(b.view.requests(), 0);
    // Nor waited for long where it doesn't answer.
    tokio::time::sleep(Duration::from_secs(45)).await;
    b.view.set_offline(true);
    let asked = Instant::now();
    b.tool("next", json!({}), none()).await.unwrap();
    assert!(asked.elapsed() <= Duration::from_secs(2));
}

#[tokio::test(start_paused = true)]
async fn a_commit_that_cannot_be_read_is_got_over_with_a_snapshot_of_a_device_that_has_it() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    many(a, 2).await;
    store.cut_short("g/log/2.json");
    many(a, 3).await;
    b.made(task("b 改的")).await.unwrap();
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert_eq!((b.applied(), b.drive().status().problem), (1, Some(Trouble::Broken.message())));
    assert!(store.paths().contains(&"g/snapshots/2.wanted".to_owned()));
    // `a` finds out the next time it lists the snapshots: as it opens, or within the hour.
    tokio::time::sleep(Duration::from_secs(2 * 3600)).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(b.drive().status().problem, None);
    // Under a name of its own, for older versions clear by the others' numbers; and asked for no more.
    let left = || store.paths().into_iter().filter(|p| p.starts_with("g/snapshots/")).collect::<Vec<_>>();
    assert_eq!(left(), ["g/snapshots/5.mend"]);
    // Cleared with the next of the usual, which has it too.
    many(a, 194).await;
    until(|| left() == ["g/snapshots/200.db.gz"]).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_goes_in_while_the_snapshot_for_a_device_that_cannot_read_a_commit_is_on_its_way() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.made(task("一")).await.unwrap();
    a.synced().await;
    store.cut_short("g/log/1.json");
    b.drive().pull();
    until(|| store.paths().contains(&"g/snapshots/1.wanted".to_owned())).await;
    // It lists the snapshots as it opens.
    a.drive().stop().await;
    let gate = a.view.gate_next_write();
    a.start().await;
    arrived(gate.arrived).await;
    a.made(task("传快照时改的")).await.unwrap();
    until(|| log(&store).len() == 2).await;
    gate.open.send(()).unwrap();
    until(|| store.paths().contains(&"g/snapshots/1.mend".to_owned())).await;
}

#[tokio::test(start_paused = true)]
async fn a_snapshot_for_another_device_the_drive_does_not_take_is_tried_again_ever_later() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.made(task("一")).await.unwrap();
    a.synced().await;
    store.cut_short("g/log/1.json");
    a.view.refuse("g/snapshots", true);
    for _ in 0..3 * 60 {
        a.made(task("照常改")).await.unwrap();
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
    let tries = a.view.asked_in("g/snapshots");
    assert!((8..=14).contains(&tries), "{tries}");
    assert_eq!((b.applied(), a.drive().status().problem), (0, None));
    a.view.refuse("g/snapshots", false);
    tokio::time::sleep(Duration::from_secs(2 * 3600)).await;
    caught_up(&store, &devices).await;
    assert_same(&devices);
}

#[tokio::test(start_paused = true)]
async fn a_snapshot_for_another_device_that_could_not_be_taken_is_taken_soon_after() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.made(task("一")).await.unwrap();
    a.synced().await;
    store.cut_short("g/log/1.json");
    // Where it is made can't be.
    let sync = a.dir.join("sync");
    std::fs::write(&sync, "").unwrap();
    tokio::time::sleep(Duration::from_secs(2 * 3600)).await;
    assert_eq!((b.applied(), a.view.asked_in("g/snapshots")), (0, 0));
    std::fs::remove_file(&sync).unwrap();
    tokio::time::sleep(Duration::from_secs(5 * 60)).await;
    assert_eq!(b.applied(), 1);
    assert_same(&devices);
}

#[tokio::test(start_paused = true)]
async fn a_device_held_up_by_a_broken_commit_finds_out_that_the_folder_was_made_anew() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.made(task("一")).await.unwrap();
    a.synced().await;
    store.cut_short("g/log/1.json");
    b.made(task("二")).await.unwrap();
    tokio::time::sleep(Duration::from_secs(5)).await;
    assert_eq!(b.drive().status().problem, Some(Trouble::Broken.message()));
    View::new(store.clone()).delete(POINTER).unwrap();
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert!(b.syncing().is_none());
    assert_eq!(b.st.drive.stopped().unwrap(), Trouble::Replaced.message());
    assert_eq!(b.titles(), [[Value::Text("二".into())]], "what was made here stays");
}

#[tokio::test(start_paused = true)]
async fn a_change_counts_as_in_the_drive_only_once_the_folder_is_known_to_be_the_one() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    tokio::time::sleep(Duration::from_secs(5)).await;
    // Its commit goes in, and whether the folder is still the one does not come back.
    d.view.lose_read(POINTER);
    d.made(task("一")).await.unwrap();
    until(|| d.unsent() == 0).await;
    assert_eq!((log(&store).len(), d.applied()), (1, 1), "found out, and written once");
    // A newer version wrote it meanwhile, which this one can't read: not till it can.
    let ours = store.replace(POINTER, br#"{"format":99}"#);
    d.made(task("再等等")).await.unwrap();
    tokio::time::sleep(Duration::from_secs(120)).await;
    assert_eq!((log(&store).len(), d.applied(), d.unsent()), (2, 1, 1));
    assert_eq!(d.drive().status().problem, Some(Trouble::NewerVersion.message()));
    store.replace(POINTER, &ours);
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert_eq!((log(&store).len(), d.applied(), d.unsent()), (2, 2, 0));
    // It does not come back, and is another by then.
    d.view.lose_read(POINTER);
    let gate = d.view.gate_next_write();
    d.made(task("二")).await.unwrap();
    arrived(gate.arrived).await;
    View::new(store.clone()).delete(POINTER).unwrap();
    gate.open.send(()).unwrap();
    until(|| d.st.drive.stopped().is_some()).await;
    assert_eq!((d.titles().len(), d.unsent()), (3, 0));
}

#[tokio::test(start_paused = true)]
async fn a_device_whose_commit_broke_before_it_knew_the_folder_to_be_the_one_has_it_whole_and_helps() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    tokio::time::sleep(Duration::from_secs(5)).await;
    // The commit goes in, and what the pointer says is kept from the device till the commit is cut short.
    let ours = store.replace(POINTER, b"{");
    a.made(task("一")).await.unwrap();
    tokio::time::sleep(Duration::from_secs(20)).await;
    assert_eq!((log(&store).len(), a.applied()), (1, 0));
    store.cut_short("g/log/1.json");
    store.replace(POINTER, &ours);
    tokio::time::sleep(Duration::from_secs(2 * 3600)).await;
    assert_eq!(b.applied(), 1);
    assert_same(&devices);
}

/// Has `d` make `n` changes, one after another, each in a commit of its own.
async fn many(d: &Device, n: usize) {
    for i in 0..n {
        d.made(task(&format!("第 {i} 项"))).await.unwrap();
        d.synced().await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn snapshots_are_kept_as_commits_go_in_and_a_device_far_behind_reads_the_latest_in_their_place() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let mine = b.made(task("b 离开前改的")).await.unwrap();
    caught_up(&store, &devices).await;
    let mine_id: String = b.db().hold(|c| c.query_row("SELECT id FROM mutations WHERE seq = ?1", [mine.seq], |r| r.get(0)).unwrap());
    // `b` is away for an hour, as `a`, whose clock is set to months later meanwhile, goes on; whether its last
    // change went in, `b` hasn't heard.
    let has = |path: &str| store.paths().contains(&path.to_owned());
    b.view.fail_writes([Fault::AnswerLost]);
    b.made(task("b 离开时改的")).await.unwrap();
    until(|| has("g/log/2.json")).await;
    b.view.set_offline(true);
    b.ahead.store(3600 * 1000, Ordering::SeqCst);
    many(a, 198).await;
    until(|| has("g/snapshots/200.db.gz")).await;
    // The log up to then goes from `b` too, which never reads this.
    a.drive().clear_log(a.maker(), None).await.unwrap();
    many(a, 199).await;
    until(|| has("g/snapshots/400.db.gz")).await;
    // Left over from a day and more ago, but for the generation just begun.
    let (old, later) = (
        id(),
        Uuid::new_v7(uuid::Timestamp::from_unix(uuid::NoContext, u64::try_from((a.st.clock.now() + 91 * DAY_MS) / 1000).unwrap(), 0)),
    );
    for path in
        [format!("tmp/{}", id()), format!("{old}/snapshots/0.db.gz"), format!("{old}/files/{}", id()), format!("{later}/snapshots/0.db.gz")]
    {
        a.view.create(&path, b"x").unwrap();
    }
    a.ahead.store(91 * DAY_MS, Ordering::SeqCst);
    many(a, 200).await;
    until(|| !store.paths().iter().any(|p| p.starts_with(&old))).await;
    let paths = store.paths();
    assert_eq!(
        paths.iter().filter(|p| p.starts_with("g/snapshots/")).collect::<Vec<_>>(),
        ["g/snapshots/400.db.gz", "g/snapshots/600.db.gz"]
    );
    assert_eq!(log(&store).len(), 400);
    assert!(!has("g/log/200.json") && has("g/log/201.json"));
    assert!(!paths.iter().any(|p| p.starts_with("tmp/")), "{paths:?}");
    assert!(has(&format!("{later}/snapshots/0.db.gz")));

    b.view.set_offline(false);
    b.drive().pull();
    until(|| b.applied() == 600).await;
    assert_eq!(b.unsent(), 0);
    assert_same(&devices);
    assert_eq!(b.count("SELECT count(*) FROM tasks WHERE title = 'b 离开时改的'"), 1);
    let kept: i64 = b.db().hold(|c| c.query_row("SELECT seq FROM mutations WHERE id = ?1", [&mine_id], |r| r.get(0)).unwrap());
    assert_eq!(kept, mine.seq, "a change here keeps its number");
    assert!(b.count("SELECT pruned_seq FROM users") >= b.count("SELECT max(seq) FROM mutations"), "the pages download everything again");
    b.made(task("b 回来后改的")).await.unwrap();
    b.synced().await;
    a.drive().pull();
    until(|| a.applied() == 601).await;
    assert_same(&devices);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_log_cleared_without_word_of_it_is_not_cleared_again_as_a_snapshot_takes_the_place_of_what_came_after() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let has = |path: &str| store.paths().contains(&path.to_owned());
    b.view.fail_writes([Fault::AnswerLost]);
    let unheard = crate::spawn(b.drive().clear_log(b.maker(), None));
    until(|| has("g/log/1.json")).await;
    // Away for an hour, it looks for snapshots first as it comes back.
    b.view.set_offline(true);
    b.ahead.store(3600 * 1000, Ordering::SeqCst);
    many(a, 199).await;
    until(|| has("g/snapshots/200.db.gz")).await;
    b.view.set_offline(false);
    b.drive().pull();
    until(|| b.applied() == 200).await;
    unheard.await.unwrap().unwrap();
    b.made(task("清理以后的")).await.unwrap();
    caught_up(&store, &devices).await;
    assert_same(&devices);
    for d in &devices {
        assert_eq!(d.count("SELECT count(*) FROM deliveries"), 200, "what came after it is kept");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_snapshot_in_the_place_of_many_commits_goes_in_under_what_was_made_here_meanwhile() {
    let (store, devices) = devices_with(2, 8).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (t, gone, f) = (id(), id(), id());
    a.made(json!([{ "op": "task.create", "id": t, "title": "一" }, { "op": "task.create", "id": gone, "title": "二" }])).await.unwrap();
    caught_up(&store, &devices).await;
    b.view.set_offline(true);
    b.ahead.store(3600 * 1000, Ordering::SeqCst);
    b.made(json!([{ "op": "task.update", "id": t, "title": "一，在 b 上改过" }])).await.unwrap();
    b.made(json!([{ "op": "task.update", "id": gone, "title": "二，在 b 上改过" }])).await.unwrap();
    attach(b, &f).await;
    let number = b.count("SELECT number FROM tasks WHERE title = '看附件'");
    let mut page = Page::whole(b);
    a.made(json!([{ "op": "task.delete", "id": gone }])).await.unwrap();
    a.synced().await;
    many(a, 20).await;
    until(|| store.paths().contains(&"g/snapshots/16.db.gz".to_owned())).await;
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert!(!b.view.has_read("g/log/10.json"), "the commits it stands for are not read");
    assert_eq!(a.count("SELECT count(*) FROM tasks WHERE title = '一，在 b 上改过'"), 1);
    assert_eq!(a.count("SELECT number FROM tasks WHERE title = '看附件'"), number);
    assert_eq!(a.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
    assert_eq!(b.count("SELECT count(*) FROM dropped"), 1);
    assert!(!page.hears(b), "it downloads everything again");
}

/// A change to be in the drive first goes in with a file uploaded here, and the app stops before it hears of that; read back from the
/// commit, or from a snapshot, the file goes into the drive all the same.
async fn with_its_file(by_snapshot: bool) {
    let (store, devices) = devices_with(2, 4).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (f, t) = (id(), id());
    b.unnumbered();
    b.upload(&f, "你好").await.unwrap();
    b.view.fail_writes([Fault::AnswerLost]);
    let ops = json!([
        { "op": "task.create", "id": t, "title": "看附件" },
        { "op": "attachment.add", "id": f, "name": "a.txt", "type": "text/plain", "size": size("你好"), "task_id": t }
    ]);
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops })).unwrap();
    let asked = crate::spawn(b.drive().mutate(b.maker(), m, None, None));
    until(|| !log(&store).is_empty()).await;
    b.drive().stop().await;
    asked.await.unwrap().err().unwrap();
    for _ in 0..if by_snapshot { 5 } else { 0 } {
        a.made(task("二")).await.unwrap();
        a.synced().await;
    }
    b.start_with(4).await;
    caught_up(&store, &devices).await;
    assert_eq!(b.view.has_read("g/snapshots/4.db.gz"), by_snapshot);
    assert_eq!(a.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
}

#[tokio::test(start_paused = true)]
async fn a_change_read_back_as_the_app_starts_again_has_its_file_go_into_the_drive_too() {
    with_its_file(false).await;
    with_its_file(true).await;
}

#[tokio::test(start_paused = true)]
async fn a_change_that_went_in_without_word_of_it_and_was_made_again_here_is_as_in_the_drive_after_a_snapshot_took_its_place() {
    let (store, devices) = devices_with(2, 4).await;
    let (a, b) = (&devices[0], &devices[1]);
    let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": task("一") })).unwrap();
    b.unnumbered();
    b.view.fail_writes([Fault::AnswerLost]);
    let first = crate::spawn(b.drive().mutate(b.maker(), m.clone(), None, None));
    until(|| !log(&store).is_empty()).await;
    b.drive().stop().await;
    b.view.set_offline(true);
    assert_eq!(first.await.unwrap().err().unwrap().code(), "internal");
    // The page sends it again an hour later, still out of reach of the drive.
    b.ahead.fetch_add(3600 * 1000, Ordering::SeqCst);
    b.db().hold(|c| c.execute("INSERT INTO own_numbers (until, next) VALUES (101, 51)", []).unwrap());
    b.start_with(4).await;
    b.drive().mutate(b.maker(), m, None, None).await.unwrap();
    for _ in 0..5 {
        a.made(task("二")).await.unwrap();
        a.synced().await;
    }
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert!(b.view.has_read("g/snapshots/4.db.gz"));
    assert_same(&devices);
}

/// The copies kept of `d`'s data as it was made anew.
fn kept_before(d: &Device) -> Vec<PathBuf> {
    let there = std::fs::read_dir(&d.dir).unwrap().map(|e| e.unwrap().path());
    there.filter(|p| p.file_name().unwrap().to_string_lossy().starts_with("before-restore-")).collect()
}

#[tokio::test(start_paused = true)]
async fn data_that_is_not_the_drives_is_made_anew_from_it_with_what_was_made_here_on_top_and_kept_as_it_was() {
    let (store, devices) = devices_with(2, 8).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.view.create("g/snapshots/0.db.gz", &super::snapshot::take(a.db(), &a.dir).unwrap()).unwrap();
    let t = id();
    a.made(json!([{ "op": "task.create", "id": t, "title": "一" }])).await.unwrap();
    a.made(task("二")).await.unwrap();
    caught_up(&store, &devices).await;
    // What was changed here is not as it was left, as what another device did is to go in under it.
    b.view.set_offline(true);
    b.made(json!([{ "op": "task.update", "id": t, "title": "一，改过" }])).await.unwrap();
    b.db().hold(|c| c.execute("UPDATE tasks SET title = '不知怎么来的' WHERE id = ?1", [&t]).unwrap());
    a.made(task("三")).await.unwrap();
    a.synced().await;
    b.view.set_offline(false);
    caught_up(&store, &devices).await;
    assert_same(&devices);
    assert_eq!(a.titles().len(), 3);
    assert_eq!(a.count("SELECT count(*) FROM tasks WHERE title = '一，改过'"), 1);
    let [kept] = &kept_before(b)[..] else { panic!("kept once") };
    let kept = Db::open(&kept.join(backup::DB_FILE)).unwrap();
    assert_eq!(dump(&kept, "SELECT count(*) FROM tasks WHERE title = '不知怎么来的'"), [[Value::Integer(1)]]);

    // Nothing here comes across it: found out by the snapshot another device keeps.
    b.db().hold(|c| c.execute("DELETE FROM tasks WHERE title = '二'", []).unwrap());
    many(a, 8).await;
    caught_up(&store, &devices).await;
    assert_eq!((a.titles().len(), b.titles().len()), (11, 10));
    tokio::time::sleep(Duration::from_secs(10 * 60)).await;
    assert_same(&devices);
    assert_eq!((b.titles().len(), kept_before(b).len()), (11, 2));

    // And not again.
    many(a, 8).await;
    caught_up(&store, &devices).await;
    tokio::time::sleep(Duration::from_secs(10 * 60)).await;
    assert_eq!((kept_before(a).len(), kept_before(b).len()), (0, 2));
}

/// A drive in memory with commits 1 to `last` of generation `g`, all of them long ago, its snapshots
/// at `kept`, and `nexttodo.json` `pointing` to one.
fn old_drive(last: i64, kept: &[i64], pointing: &str) -> (Arc<Store>, View) {
    let store = Arc::new(Store::default());
    let view = View::new(store.clone());
    let long_ago = Uuid::new_v7(uuid::Timestamp::from_unix(uuid::NoContext, 1_000_000, 0));
    for n in 1..=last {
        view.create(&super::commit::path("g", n), json!({ "id": long_ago, "format": 1, "items": [] }).to_string().as_bytes()).unwrap();
    }
    for n in kept {
        view.create(&format!("g/snapshots/{n}.db.gz"), b"x").unwrap();
    }
    view.create(POINTER, &pointer(pointing)).unwrap();
    (store, view)
}

#[test]
fn clearing_takes_the_commits_of_a_snapshot_that_was_never_kept_too() {
    // The one at 200 failed to upload.
    let (store, view) = old_drive(800, &[400, 600, 800], "g");
    super::worker::clear(&view, "g", Clock::system().now(), super::SNAPSHOT_EVERY).unwrap();
    let left = numbers_in(&store, "g");
    assert_eq!((left.len(), left.iter().min()), (400, Some(&401)));
    assert!(!store.paths().contains(&"g/snapshots/400.db.gz".to_owned()));
}

#[test]
fn generations_left_behind_are_cleared_only_by_a_device_of_the_one_nexttodo_json_points_to() {
    let other = Uuid::new_v7(uuid::Timestamp::from_unix(uuid::NoContext, 1_000_000, 0)).to_string();
    for (pointer, kept) in [("g", false), (other.as_str(), true)] {
        let (store, view) = old_drive(0, &[], pointer);
        view.create(&format!("{other}/snapshots/0.db.gz"), b"x").unwrap();
        super::worker::clear(&view, "g", Clock::system().now(), super::SNAPSHOT_EVERY).unwrap();
        assert_eq!(store.paths().contains(&format!("{other}/snapshots/0.db.gz")), kept, "pointing to {pointer}");
    }
}

#[test]
fn syncing_is_turned_on_in_an_empty_folder_or_one_of_nexttodos_own_only() {
    let store = Arc::new(Store::default());
    let view = View::new(store.clone());
    // Left by enabling cut short.
    view.create(&format!("{}/snapshots/0.db.gz", id()), b"x").unwrap();
    assert!(setup::probe(&view).unwrap().is_none());
    // Named by a UUID with a time in it too, yet not one of NextTodo's.
    for other in ["f81d4fae-7dec-11d0-a765-00a0c91e6bf6/a.txt", "照片/1.jpg"] {
        let view = View::new(Arc::new(Store::default()));
        view.create(other, b"x").unwrap();
        let Err(e) = setup::probe(&view) else { panic!("turned on in a folder with {other}") };
        assert_eq!(e.to_string(), "该文件夹中有其他文件，请更换为空文件夹或新的文件夹名");
    }
}

#[test]
fn a_folder_or_commit_of_a_newer_format_asks_for_an_update_whatever_else_changed() {
    let newer = json!({ "format": 3, "generation": { "name": "g" }, "entries": [{ "kind": "unknown" }] }).to_string();
    assert!(matches!(Place::read(newer.as_bytes()), Err(Trouble::NewerVersion)));
    let newer = json!({ "format": super::commit::FORMAT + 1, "id": id(), "entries": [] }).to_string();
    assert!(matches!(super::worker::parse(newer.as_bytes()), Err(Trouble::NewerVersion)));
}

/// A commit says the oldest format that has all there is in it: the devices not updated yet go on with every other (docs/local.md#格式版本).
#[tokio::test(flavor = "multi_thread")]
async fn only_what_an_older_version_cannot_read_asks_it_for_an_update() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    a.installs_plugin().await;
    let [Value::Text(f)] = &dump(a.db(), "SELECT package ->> '$.file' FROM plugins")[0][..] else { panic!("installed") };
    let plugin = |mut op: serde_json::Value| {
        op["plugin"] = json!("file/habit-tracker");
        op["generation"] = json!(f);
        json!([op])
    };
    let task = |id: &str, unit: &str| {
        let repeat = json!({ "every": 30, "unit": unit, "from": "done" });
        json!([{ "op": "task.create", "id": id, "title": r#""unit":"hour""#, "due": { "date": "2026-11-20", "time": "08:00", "repeat": repeat } }])
    };
    let card = |rows: serde_json::Value| {
        plugin(json!({ "op": "plugin.card", "name": "today", "card": { "title": "习惯", "text": "3", "rows": rows } }))
    };
    let (daily, hourly) = (id(), id());
    let format = async || {
        caught_up(&store, &devices).await;
        let commit = a.view.get(&super::commit::path("g", a.applied())).unwrap().unwrap();
        serde_json::from_slice::<serde_json::Value>(&commit).unwrap()["format"].as_i64().unwrap()
    };
    let changes = [
        (task(&daily, "day"), 43),
        (task(&hourly, "minute"), 44),
        // What it is before counts too: the older one reads that as well.
        (json!([{ "op": "task.update", "id": hourly, "due": null }]), 44),
        (json!([{ "op": "task.update", "id": hourly, "title": "换药" }]), 43),
        (card(json!([{ "id": "run", "title": "跑步" }])), 44),
        (plugin(json!({ "op": "plugin.card", "name": "today", "card": null })), 44),
        // A card of that name is no list; and what a plugin keeps may say anything.
        (plugin(json!({ "op": "plugin.card", "name": "rows", "card": { "title": "习惯", "text": "3" } })), 43),
        (plugin(json!({ "op": "plugin.set", "key": "goals", "value": { "rows": [{ "unit": "hour" }] } })), 43),
    ];
    for (ops, expected) in changes {
        a.made(ops.clone()).await.unwrap();
        assert_eq!(format().await, expected, "{ops}");
    }
    // Updated, the plugin has the data of the version before with it.
    a.installs_version("1.1.0").await;
    assert_eq!(format().await, 43);
    assert_eq!(a.count("SELECT count(*) FROM plugins WHERE package ->> '$.previous.data.goals.rows[0].unit' = 'hour'"), 1);
}

/// Commits of versions before the built-in plugins: what they did to the settings' switches that are
/// plugins now turns them on and off; not what they asked for and did not change.
#[test]
fn an_older_versions_switches_turn_the_built_in_plugins_on_and_off() {
    let (db, user) = (own(), "019a0000-0000-7000-8000-00000000a11c");
    db.hold(|c| {
        c.execute_batch(&format!("UPDATE users SET id = '{user}'; INSERT INTO sync_state (id, generation, applied) VALUES (1, 'g', 0);"))
            .unwrap()
    });
    let made = |ops: serde_json::Value, effects: serde_json::Value| json!({ "id": id(), "format": 14, "items": [{ "mutation": { "id": id(), "at": 1, "via": null, "ops": ops, "effects": effects } }] });
    let prefs = |before: serde_json::Value, after: serde_json::Value| json!([{ "kind": "prefs", "before": before, "after": after }]);
    let birthday = json!([{ "name": "生日", "countdown": true }]);
    let commits = [
        // Set before: the older server changed nothing.
        made(json!([{ "op": "prefs.set", "lunar": false, "if_unset": true }]), json!([])),
        made(json!([{ "op": "prefs.set", "holidays": false }]), prefs(json!({}), json!({ "holidays": false }))),
        made(json!([{ "op": "prefs.set", "tag_styles": birthday }]), prefs(json!({}), json!({ "tag_styles": birthday }))),
    ];
    for (n, commit) in (1..).zip(&commits) {
        let commit = super::worker::parse(commit.to_string().as_bytes()).unwrap();
        db.hold(|c| super::unsent::read_in(c, &[commit], n).unwrap());
    }
    let text = |s: &str| Value::Text(s.into());
    assert_eq!(
        dump(&db, r#"SELECT id, "on" FROM plugins ORDER BY id"#),
        [[text("countdown"), text(r#""all""#)], [text("holidays"), text(r#""none""#)]]
    );
    // Said as the changes read in, for the devices to have them.
    assert_eq!(dump(&db, r#"SELECT count(*) FROM log WHERE effects LIKE '%"kind":"plugin"%'"#), [[Value::Integer(2)]]);
}

/// Commits of format 1 as this version wrote them, one of each kind of item and of most operations:
/// every later version reads them in, so a change to what commits hold that this would not read gets
/// a format of its own (docs/local.md#格式版本).
#[test]
fn commits_of_format_1_are_read_in() {
    let commits: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../../fixtures/drive-commits-1.json")).unwrap();
    let (db, user) = (own(), "019a0000-0000-7000-8000-00000000a11c");
    db.hold(|c| {
        c.execute_batch(&format!("UPDATE users SET id = '{user}'; INSERT INTO sync_state (id, generation, applied) VALUES (1, 'g', 0);"))
            .unwrap()
    });
    for (n, commit) in (1..).zip(&commits) {
        let commit = super::worker::parse(commit.to_string().as_bytes()).unwrap();
        db.hold(|c| super::unsent::read_in(c, &[commit], n).unwrap());
    }
    let text = |s: &str| Value::Text(s.into());
    assert_eq!(
        dump(&db, "SELECT title, done_at IS NOT NULL, due_date FROM tasks ORDER BY number"),
        [
            [text("订好搬家公司"), Value::Integer(1), text("2026-11-20")],
            // Repeating, done once: due a week on.
            [text("浇花"), Value::Integer(0), text("2026-11-26")],
            // Organized by AI.
            [text("设备 1"), Value::Integer(0), Value::Null],
        ]
    );
    // Both attachments went, one with its task, and their files and one never attached were cleared.
    assert_eq!(dump(&db, "SELECT count(*) FROM attachments"), [[Value::Integer(0)]]);
    assert_eq!(dump(&db, "SELECT count(*) FROM files WHERE purged"), [[Value::Integer(3)]]);
    assert_eq!(dump(&db, "SELECT text FROM ai_notes"), [[text("周末前搬完")]]);
    assert_eq!(dump(&db, "SELECT count(*) FROM mutations"), [[Value::Integer(15)]]);
}
