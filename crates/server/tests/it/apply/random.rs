//! Random changes, as docs/random-tests.md has them: made here from a seed and written for the web app
//! to read; what each batch comes to written for check.sh to compare with the web app's, and checked
//! against the rules of the design.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;

use axum::http::StatusCode;
use nexttodo_core::board::{Board, Now, Snapshot};
use nexttodo_core::model::{Date, Task, Time};
use nexttodo_core::reminders::{Telling, Zone, device_digests, device_reminders};
use nexttodo_core::{calendar, dag};
use nexttodo_server::store;
use rand::rngs::ChaCha8Rng;
use rand::seq::{IndexedRandom, SliceRandom};
use rand::{RngExt, SeedableRng};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use tokio::sync::Semaphore;

use super::{Batch, Case, World, give, kept};

/// The batch `fixtures/random/apply.jsonl` holds.
const SEED: u64 = 2;
const COUNT: usize = 100;
/// The batch a case ends with when the one before it undoes nothing: undoing that one.
const UNDO: &str = "undo-last";

fn var(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

#[derive(Deserialize)]
struct Random {
    #[serde(flatten)]
    case: Case,
    batches: Vec<Batch>,
}

// On threads of their own: each case has a server, and they are many.
#[tokio::test(flavor = "multi_thread")]
async fn random_changes() {
    // As the TypeScript types are: into the repository, unless check.sh or random.sh says where; a seed
    // and a count of their own only there, the repository's being the batch it holds.
    let (input, seed, count) = match var("RANDOM_INPUT_DIR") {
        Some(dir) => (
            PathBuf::from(dir),
            var("RANDOM_SEED").map_or(SEED, |s| s.parse().unwrap()),
            var("RANDOM_COUNT").map_or(COUNT, |s| s.parse().unwrap()),
        ),
        None => (PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/random")), SEED, COUNT),
    };
    let mut rng = ChaCha8Rng::seed_from_u64(seed);
    let cases: Vec<Value> = (0..count).map(|i| case(&mut rng, i)).collect();
    std::fs::create_dir_all(&input).unwrap();
    let (path, text) = (input.join("apply.jsonl"), lines(&cases));
    // Left alone when the same: a test reading it meanwhile, another session's, would find it cut short.
    if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
        std::fs::write(&path, text).unwrap();
    }

    // As many servers at once as there are cores: all of random.sh's would take gigabytes.
    let at_once = Arc::new(Semaphore::new(std::thread::available_parallelism().unwrap().get()));
    let mut runs = tokio::task::JoinSet::new();
    let mut cases_of = HashMap::new();
    for (i, raw) in cases.iter().cloned().enumerate() {
        let at_once = at_once.clone();
        let name = raw["name"].as_str().unwrap().to_owned();
        let run = runs.spawn(async move {
            let _turn = at_once.acquire_owned().await.unwrap();
            run(raw).await
        });
        cases_of.insert(run.id(), (i, name));
    }
    let mut done = Vec::new();
    while let Some(joined) = runs.join_next_with_id().await {
        match joined {
            Ok((id, out)) => done.push((cases_of[&id].0, out)),
            // A panic says what went wrong, not in which case.
            Err(e) => panic!("{}: {e}", cases_of[&e.id()].1),
        }
    }
    done.sort_by_key(|(i, _)| *i);
    let (results, broken): (Vec<Value>, Vec<Vec<String>>) = done.into_iter().map(|(_, r)| r).unzip();
    let broken = broken.concat();
    if let Some(dir) = var("RANDOM_OUTPUT_DIR") {
        std::fs::write(PathBuf::from(dir).join("apply-rust.jsonl"), lines(&results)).unwrap();
    }
    assert!(broken.is_empty(), "{} broken:\n{}", broken.len(), broken.iter().take(20).cloned().collect::<Vec<_>>().join("\n"));

    // What the batch has to have, so that a generator gone wrong doesn't test less unseen: each kind of
    // operation in a batch that went in, a repeating task done, a span, and refusals.
    let mut went = HashSet::new();
    let (mut recorded, mut spanned, mut refused) = (false, false, false);
    for (case, result) in cases.iter().zip(&results) {
        for (batch, got) in case["batches"].as_array().unwrap().iter().zip(result["batches"].as_array().unwrap()) {
            match got.get("seen") {
                Some(seen) => {
                    went.extend(batch["ops"].as_array().unwrap().iter().map(|op| op["op"].as_str().unwrap().to_owned()));
                    // The cases start with none.
                    recorded |= seen["records"] != json!([]);
                    spanned |= seen["dues"].as_object().unwrap().values().any(|d| !d["from"].is_null());
                }
                None => refused = true,
            }
        }
    }
    for op in KINDS.map(|(op, _)| op) {
        assert!(went.contains(op), "no random batch with a {op} went in");
    }
    assert!(recorded, "no random batch did a repeating task");
    assert!(spanned, "no random batch gave a task a span");
    assert!(refused, "no random batch was refused");
}

fn lines(values: &[Value]) -> String {
    values.iter().map(|v| v.to_string() + "\n").collect()
}

/// Makes what the case gives, then each of its batches: what each came to, and the rules broken.
async fn run(raw: Value) -> (Value, Vec<String>) {
    let Random { case: c, batches } = serde_json::from_value(raw).unwrap();
    let mut broken = Vec::new();
    let name = c.name.clone();
    let mut w = World::new().await;
    let me = c.me.clone().unwrap_or_else(|| "alice".into());
    give(&mut w, &c, &me).await;
    for b in &c.prior {
        let mutation = w.id(&b.id);
        let (status, body) = w.submit(&me, mutation, &b.ops, b.today.as_deref(), b.time.as_deref()).await;
        assert_eq!(status, StatusCode::OK, "{name}, {}: {body}", b.id);
    }
    let mut results = Vec::new();
    // What the user saw before each batch, and whether it went in.
    let mut before: Vec<(Map<String, Value>, bool)> = Vec::new();
    let mut snapshot = w.t.snapshot(&w.secrets[&me]).await;
    for b in &batches {
        let seen = w.seen_in(&snapshot);
        let mutation = w.id(&b.id);
        let (status, body) = w.submit(&me, mutation, &b.ops, b.today.as_deref(), b.time.as_deref()).await;
        let went = status == StatusCode::OK;
        let after = w.t.snapshot(&w.secrets[&me]).await;
        if went {
            let now = w.seen_in(&after);
            if kept(&snapshot, body["effects"].as_array().unwrap()) != kept(&after, &[]) {
                broken.push(format!("{name}, {}: its effects on what was there come to something else", b.id));
            }
            for problem in invalid(&w, &after) {
                broken.push(format!("{name}, {}: {problem}", b.id));
            }
            // docs/design/history.md: undoing a batch just made brings back what was seen before it, but where the
            // user put tasks in 接下来, which is not undone (docs/design.md#排序), and how they handled reminders
            // (docs/design/dates.md#提醒).
            if b.id == UNDO
                && let Some((was, true)) = before.last()
            {
                let ordered = batches[batches.len() - 2].ops.iter().any(|op| op["op"] == "next.order");
                let differ: Vec<&String> =
                    now.keys().filter(|k| now[*k] != was[*k] && !(ordered && *k == "next_order") && *k != "handles").collect();
                if !differ.is_empty() {
                    broken.push(format!("{name}: undoing the last batch leaves another {differ:?}"));
                }
            }
            results.push(json!({ "seen": now }));
        } else {
            if status.is_server_error() {
                broken.push(format!("{name}, {}: the server failed, {body}", b.id));
            }
            // docs/design.md#改动: a batch turned down leaves nothing behind.
            if after != snapshot {
                broken.push(format!("{name}, {}: refused, it left changes", b.id));
            }
            if b.id == UNDO && before.last().is_some_and(|(_, went)| *went) {
                broken.push(format!("{name}: undoing the last batch was refused, {body}"));
            }
            // Of cycles as long, either side may name another.
            let refusal = if body["code"] == "cycle" {
                json!({ "code": "cycle" })
            } else {
                json!({ "code": body["code"], "message": body["message"] })
            };
            results.push(json!({ "error": refusal }));
        }
        before.push((seen, went));
        snapshot = after;
    }
    for user in w.secrets.keys() {
        let id = w.ids[user].clone();
        let read = w.t.state.db.call(move |c| Ok([store::shown(c, &id)?, store::open(c, &id)?].map(|s| to_do(&s, &id)))).await;
        let [all, open] = read.unwrap();
        broken.extend(
            all.keys().filter(|k| all[*k] != open[*k]).map(|k| format!("{name}: of what is not ended only, another {k} for {user}")),
        );
    }
    (json!({ "name": name, "batches": results }), broken)
}

/// What there is to do as `snap` has it, which `store::open` is read for: at noon on 2026-11-20.
fn to_do(snap: &Snapshot, me: &str) -> Map<String, Value> {
    const NOW: i64 = 1_795_176_000_000;
    struct Utc;
    impl Zone for Utc {
        fn moment(&self, date: &Date, time: &Time) -> Option<i64> {
            let at: jiff::civil::DateTime = format!("{}T{}", date.as_str(), time.as_str()).parse().unwrap();
            Some(jiff::tz::TimeZone::UTC.to_timestamp(at).unwrap().as_millisecond())
        }
        fn now(&self, ms: i64) -> Option<Now> {
            Some(Now::utc(ms))
        }
    }
    let b = Board::new(snap, Now::utc(NOW), me);
    let ids = |tasks: Vec<&Task>| -> Value { tasks.iter().map(|t| json!(t.id)).collect() };
    let (steps, by) = (b.steps(), b.due_by());
    let mut each: Vec<&Task> = b.tasks().filter(|t| t.done_at.is_none()).collect();
    each.sort_by_key(|t| t.id);
    let each = each.into_iter().map(|t| {
        let by = by.get(&t.id).map(|(by, due)| (by.id, &due.date));
        json!([t.id, steps.get(&t.id), by, b.waiting_on(t, b.now()), ids(b.unlocks(t)), ids(b.before(t)), ids(b.after(t))])
    });
    let from = b.now().today.minus(30);
    let agenda = calendar::agenda(&b, &from, 90);
    let days: Value = agenda.days.values().flatten().map(|d| json!([d.task.id, d.due, d.later])).collect();
    let time = Time::try_from("08:00".to_owned()).unwrap();
    // Those of one moment come as the tasks were read, which two readings needn't do alike.
    let mut reminders = device_reminders(&b, &Utc, Telling::Described, NOW);
    reminders.sort_by_key(|r| (r.at, r.task));
    let Value::Object(to_do) = json!({
        "next": ids(b.next()),
        "waiting": ids(b.waiting()),
        "paused": ids(b.paused()),
        "each": each.collect::<Value>(),
        "next_start": b.next_start(),
        "overdue": ids(agenda.overdue),
        "days": days,
        "reminders": reminders,
        "digests": device_digests(&b, &Utc, Some(&time), false),
    }) else {
        unreachable!()
    };
    to_do
}

/// What no change may leave (docs/design.md#依赖, docs/design/sharing.md): folders in a cycle, and
/// dependencies in one or between places.
fn invalid(w: &World, snap: &Value) -> Vec<String> {
    let all = |key: &str| snap[key].as_array().unwrap().clone();
    let name = |id: &Value| w.names[id.as_str().unwrap()].clone();
    let parent: HashMap<String, Option<String>> =
        all("folders").iter().map(|f| (f["id"].as_str().unwrap().to_owned(), f["parent_id"].as_str().map(str::to_owned))).collect();
    let shared: HashSet<String> = all("shares").iter().map(|s| s["folder_id"].as_str().unwrap().to_owned()).collect();
    let mut problems = Vec::new();
    // The shared folder `f` is in, `None` for the user's own; `Err` in a cycle, through a shared one too.
    let place = |mut f: Option<String>| -> Result<Option<String>, ()> {
        let mut found = None;
        for _ in 0..=parent.len() {
            let Some(id) = f else { return Ok(found) };
            if found.is_none() && shared.contains(&id) {
                found = Some(id.clone());
            }
            f = parent.get(&id).cloned().flatten();
        }
        Err(())
    };
    for f in all("folders") {
        if place(Some(f["id"].as_str().unwrap().to_owned())).is_err() {
            problems.push(format!("folder {} in a cycle", name(&f["id"])));
        }
    }
    let task_place: HashMap<String, Result<Option<String>, ()>> =
        all("tasks").iter().map(|t| (t["id"].as_str().unwrap().to_owned(), place(t["folder_id"].as_str().map(str::to_owned)))).collect();
    let edges: Vec<(String, String)> =
        all("dependencies").iter().map(|d| (d["before"].as_str().unwrap().to_owned(), d["after"].as_str().unwrap().to_owned())).collect();
    for (b, a) in &edges {
        if task_place[b] != task_place[a] {
            problems.push(format!("{} → {} in two places", w.names[b], w.names[a]));
        }
    }
    let refs: Vec<(&str, &str)> = edges.iter().map(|(b, a)| (b.as_str(), a.as_str())).collect();
    if !dag::acyclic(&refs) {
        problems.push("dependencies in a cycle".to_owned());
    }
    problems
}

/// The operations made, how often each is among the others.
const KINDS: [(&str, u32); 18] = [
    ("task.create", 4),
    ("task.update", 8),
    ("task.drop", 1),
    ("task.delete", 1),
    ("dep.add", 3),
    ("dep.remove", 1),
    ("folder.create", 1),
    ("folder.update", 2),
    ("folder.delete", 1),
    ("tag.rename", 1),
    ("tag.delete", 1),
    ("completion.update", 1),
    ("completion.delete", 1),
    ("completion.restore", 1),
    ("completion.undo", 1),
    ("undo", 2),
    ("next.order", 1),
    ("reminder.handle", 2),
];

const TAGS: [&str; 3] = ["家", "工作", "急"];

/// What a case has made so far, for the operations to pick from.
struct Made {
    /// Whether it has a shared folder, the only place tasks have assignees.
    shared: bool,
    folders: Vec<String>,
    tasks: Vec<String>,
    deps: Vec<(String, String)>,
    /// The completions of the task done daily before the batches, by task, due and again.
    records: Vec<(String, String, u32)>,
    batches: Vec<String>,
    new: usize,
}

/// A case in `fixtures/apply.json`'s form, its batches all to compare: around 2026-11-20.
fn case(rng: &mut ChaCha8Rng, i: usize) -> Value {
    let mut folders: Vec<(String, Option<String>)> = Vec::new();
    for k in 0..rng.random_range(0..=3) {
        let parent = (k > 0 && rng.random_bool(0.5)).then(|| format!("F{}", rng.random_range(0..k)));
        folders.push((format!("F{k}"), parent));
    }
    let mut tasks: Vec<(String, Option<String>)> = Vec::new();
    for k in 0..rng.random_range(1..=5) {
        let folder = if folders.is_empty() || rng.random_bool(0.3) { None } else { Some(folders.choose(rng).unwrap().0.clone()) };
        tasks.push((format!("T{k}"), folder));
    }
    let mut c = json!({ "name": format!("random {i}") });
    // Half of them in a folder Alice shares with Bob, who can change it, and Carol, who may only view it,
    // as one of the three; what Bob and Carol are given is all in it, which is all they see.
    if !folders.is_empty() && rng.random_bool(0.5) {
        let viewers: Vec<&str> = if rng.random_bool(0.5) { vec!["carol"] } else { vec![] };
        c["shares"] = json!([["F0", "alice", ["bob", "carol"], viewers]]);
        let me = *["alice", "bob", "carol"].choose(rng).unwrap();
        c["me"] = me.into();
        if me != "alice" {
            for (k, f) in folders.iter_mut().enumerate().skip(1) {
                f.1.get_or_insert_with(|| format!("F{}", rng.random_range(0..k)));
            }
            for t in &mut tasks {
                t.1.get_or_insert_with(|| "F0".to_owned());
            }
        }
    }
    // Dependencies only within a place, along a random order, so that they make no cycle.
    let parents: HashMap<String, Option<String>> = folders.iter().cloned().collect();
    let shared = |mut f: Option<String>| {
        while let Some(id) = f {
            if c.get("shares").is_some() && id == "F0" {
                return true;
            }
            f = parents[&id].clone();
        }
        false
    };
    let mut order: Vec<usize> = (0..tasks.len()).collect();
    order.shuffle(rng);
    let mut deps = Vec::new();
    for a in 0..order.len() {
        for b in a + 1..order.len() {
            let (before, after) = (&tasks[order[a]], &tasks[order[b]]);
            if rng.random_bool(0.2) && shared(before.1.clone()) == shared(after.1.clone()) {
                deps.push((before.0.clone(), after.0.clone()));
            }
        }
    }

    let mut made = Made {
        shared: c.get("shares").is_some(),
        folders: folders.iter().map(|f| f.0.clone()).collect(),
        tasks: tasks.iter().map(|t| t.0.clone()).collect(),
        deps: deps.clone(),
        records: Vec::new(),
        batches: Vec::new(),
        new: 0,
    };
    // In half of them, a task done daily, twice already, for the completions to change; by someone who can
    // change what is there, and where the others' changes are.
    if c["me"] != "carol" && rng.random_bool(0.5) {
        let mut create = json!({ "op": "task.create", "id": "R", "title": "R",
            "due": { "date": day(-2), "repeat": { "every": 1, "unit": "day", "from": "due" } } });
        if c["me"] == "bob" {
            create["folder_id"] = "F0".into();
        }
        let done = |id: &str, today: i64| {
            let today = day(today);
            json!({ "id": id, "ops": [{ "op": "task.update", "id": "R", "done": true, "today": today }], "today": today })
        };
        c["prior"] = json!([{ "id": "p0", "ops": [create] }, done("p1", -1), done("p2", 0)]);
        made.tasks.push("R".into());
        made.records = vec![("R".into(), day(-2), 0), ("R".into(), day(-1), 0)];
    }
    let mut batches = Vec::new();
    for b in 0..rng.random_range(1..=5) {
        let ops: Vec<Value> = (0..rng.random_range(1..=3)).map(|_| op(rng, &mut made)).collect();
        // A completion's new date is checked against the device's day: the server's clock is a year off.
        let dated = ops.iter().any(|o| o["op"] == "completion.update");
        let mut batch = json!({ "id": format!("m{b}"), "ops": ops });
        if dated || rng.random_bool(0.5) {
            batch["today"] = day(rng.random_range(-2..=2)).into();
            if rng.random_bool(0.7) {
                batch["time"] = format!("{:02}:{:02}", rng.random_range(0..24u32), rng.random_range(0..60u32)).into();
            }
        }
        made.batches.push(format!("m{b}"));
        batches.push(batch);
    }
    // The days go forward to the last batch, for undoing it to bring back what was seen before it: a task due some days after a
    // repeating one waits for it by the day it is, and would be given its date on an earlier one.
    if let Some(latest) = batches.iter().filter_map(|b| b["today"].as_str()).max().map(str::to_owned) {
        batches.last_mut().unwrap()["today"] = latest.into();
    }
    let last = batches.last().unwrap().clone();
    if last["ops"].as_array().unwrap().iter().all(|op| op["op"] != "undo") {
        let mut undo = json!({ "id": UNDO, "ops": [{ "op": "undo", "mutation": last["id"] }] });
        for at in ["today", "time"] {
            if let Some(given) = last.get(at) {
                undo[at] = given.clone();
            }
        }
        batches.push(undo);
    }
    c["folders"] = json!(folders);
    c["tasks"] = json!(tasks);
    c["deps"] = json!(deps);
    c["batches"] = batches.into();
    c
}

fn day(off: i64) -> String {
    let base = Date::try_from("2026-11-20".to_owned()).unwrap();
    (if off < 0 { base.minus(off.unsigned_abs() as u32) } else { base.plus(off as u32) }).as_str().to_owned()
}

fn due(rng: &mut ChaCha8Rng) -> Value {
    let off = rng.random_range(-5..=10);
    let mut d = json!({ "date": day(off) });
    let hour = rng.random_bool(0.3).then(|| rng.random_range(0..24u32));
    if let Some(h) = hour {
        d["time"] = format!("{h:02}:00").into();
    }
    // The start of its span (docs/design/dates.md#时段): earlier, at a time just when it has one.
    if rng.random_bool(0.3) {
        d["from"] = match hour {
            Some(h) => {
                let start = rng.random_range(0..24u32);
                let back = rng.random_range(if start < h { 0..=2 } else { 1..=2 });
                json!({ "date": day(off - back), "time": format!("{start:02}:00") })
            }
            None => json!({ "date": day(off - rng.random_range(1..=3)) }),
        };
        if rng.random_bool(0.3) {
            d["from"]["reminders"] =
                if hour.is_some() { json!([{ "before": 0 }]) } else { json!([{ "days": rng.random_range(0..=1), "time": "08:00" }]) };
        }
    }
    if rng.random_bool(0.3) {
        // By the clock only at a time of day, and from when it is done.
        d["repeat"] = if hour.is_some() && rng.random_bool(0.4) {
            let (every, unit) = *[(90, "minute"), (2, "hour"), (30, "hour")].choose(rng).unwrap();
            json!({ "every": every, "unit": unit, "from": "done" })
        } else {
            let unit = *["day", "week", "month"].choose(rng).unwrap();
            let from = *["due", "done"].choose(rng).unwrap();
            json!({ "every": rng.random_range(1..=2u32), "unit": unit, "from": from })
        };
    }
    d
}

/// An operation on what is there, made, or not at all: rules or not, as long as the API takes its form.
fn op(rng: &mut ChaCha8Rng, made: &mut Made) -> Value {
    let kind = KINDS.choose_weighted(rng, |k| k.1).unwrap().0;
    let task = |rng: &mut ChaCha8Rng, made: &Made| made.tasks.choose(rng).unwrap().clone();
    let folder = |rng: &mut ChaCha8Rng, made: &Made| made.folders.choose(rng).cloned().filter(|_| rng.random_bool(0.8));
    match kind {
        "task.create" => {
            made.new += 1;
            let id = format!("N{}", made.new);
            let mut o = json!({ "op": kind, "id": id, "title": id });
            if let Some(f) = folder(rng, made).filter(|_| rng.random_bool(0.6)) {
                o["folder_id"] = f.into();
            }
            if rng.random_bool(0.3) {
                o["due"] = due(rng);
            }
            if rng.random_bool(0.2) {
                o["start"] = day(rng.random_range(-3..=3)).into();
            }
            if rng.random_bool(0.3) {
                let n = rng.random_range(1..=2);
                o["tags"] = json!(TAGS.sample(rng, n).collect::<Vec<_>>());
            }
            made.tasks.push(id);
            o
        }
        "task.update" => {
            let mut o = json!({ "op": kind, "id": task(rng, made) });
            let n = rng.random_range(1..=2);
            let fields: &[&str] = if made.shared {
                &["title", "done", "folder_id", "due", "due_after", "start", "paused", "pause_note", "tag", "untag", "assign", "unassign"]
            } else {
                &["title", "done", "folder_id", "due", "due_after", "start", "paused", "pause_note", "tag", "untag"]
            };
            let mut chosen: Vec<&str> = fields.sample(rng, n).copied().collect();
            // Never both, which only the API's form refuses (docs/api.md#前置完成后的截止).
            if chosen.contains(&"due") {
                chosen.retain(|f| *f != "due_after");
            }
            for field in chosen {
                o[field] = match field {
                    "title" => format!("t{}", rng.random_range(0..100)).into(),
                    "done" => rng.random_bool(0.7).into(),
                    "folder_id" => folder(rng, made).into(),
                    "due" => {
                        if rng.random_bool(0.8) {
                            due(rng)
                        } else {
                            Value::Null
                        }
                    }
                    "start" => {
                        if rng.random_bool(0.8) {
                            day(rng.random_range(-3..=6)).into()
                        } else {
                            Value::Null
                        }
                    }
                    "paused" => rng.random_bool(0.6).into(),
                    "pause_note" => {
                        // Refused of one not paused, as most are.
                        if rng.random_bool(0.7) {
                            o["paused"] = true.into();
                        }
                        if rng.random_bool(0.8) { format!("n{}", rng.random_range(0..9)).into() } else { Value::Null }
                    }
                    "due_after" => {
                        if rng.random_bool(0.8) {
                            json!({ "days": rng.random_range(0..=3) })
                        } else {
                            Value::Null
                        }
                    }
                    "tag" | "untag" => json!([TAGS.choose(rng).unwrap()]),
                    _ => {
                        let n = rng.random_range(1..=2);
                        json!(["alice", "bob", "carol"].sample(rng, n).collect::<Vec<_>>())
                    }
                };
            }
            // Done on a day the device gives, as the app does: a repeating task needs it.
            if o["done"] == true && rng.random_bool(0.8) {
                o["today"] = day(rng.random_range(-2..=2)).into();
            }
            o
        }
        "task.drop" | "task.delete" => json!({ "op": kind, "id": task(rng, made) }),
        "dep.add" | "dep.remove" => {
            let (before, after) = match made.deps.choose(rng) {
                Some(d) if kind == "dep.remove" && rng.random_bool(0.7) => d.clone(),
                _ => (task(rng, made), task(rng, made)),
            };
            json!({ "op": kind, "before": before, "after": after })
        }
        "folder.create" => {
            let id = format!("G{}", made.folders.len());
            let mut o = json!({ "op": kind, "id": id, "name": id });
            if let Some(p) = folder(rng, made) {
                o["parent_id"] = p.into();
            }
            made.folders.push(id);
            o
        }
        "folder.update" | "folder.delete" if made.folders.is_empty() => json!({ "op": "task.drop", "id": task(rng, made) }),
        "folder.update" => {
            let mut o = json!({ "op": kind, "id": made.folders.choose(rng).unwrap() });
            if rng.random_bool(0.4) {
                o["archived"] = rng.random_bool(0.7).into();
            } else if rng.random_bool(0.6) {
                o["parent_id"] = folder(rng, made).into();
            } else {
                o["name"] = format!("n{}", rng.random_range(0..5)).into();
            }
            o
        }
        "folder.delete" => json!({ "op": kind, "id": made.folders.choose(rng).unwrap() }),
        "tag.rename" => {
            let to = ["家", "工作", "急", "新"].choose(rng).unwrap();
            json!({ "op": kind, "from": TAGS.choose(rng).unwrap(), "to": to })
        }
        "tag.delete" => json!({ "op": kind, "name": TAGS.choose(rng).unwrap() }),
        "completion.update" | "completion.delete" | "completion.restore" => {
            let (task_id, due, again) = match made.records.choose(rng) {
                Some(r) if rng.random_bool(0.8) => r.clone(),
                _ => (task(rng, made), day(rng.random_range(-3..=0)), 0),
            };
            let mut o = json!({ "op": kind, "task_id": task_id, "due": due, "again": again });
            if kind == "completion.update" {
                o["done"] = day(rng.random_range(-3..=1)).into();
            }
            o
        }
        "completion.undo" => {
            let id = if !made.records.is_empty() && rng.random_bool(0.8) { "R".to_owned() } else { task(rng, made) };
            json!({ "op": kind, "task_id": id })
        }
        "next.order" => json!({ "op": kind, "task": task(rng, made), "sort_key": format!("a{}", rng.random_range(0..5)) }),
        // Few moments, so that those handled one after another are the same or before one asked for.
        "reminder.handle" => {
            let mut o = json!({ "op": kind, "task": task(rng, made), "at": rng.random_range(1..=4) });
            if rng.random_bool(0.6) {
                o["until"] = rng.random_range(2..=6).into();
                if rng.random_bool(0.6) {
                    o["asked"] = true.into();
                }
            }
            o
        }
        _ => match made.batches.choose(rng) {
            Some(b) => json!({ "op": "undo", "mutation": b }),
            None => json!({ "op": "task.update", "id": task(rng, made), "done": true }),
        },
    }
}
