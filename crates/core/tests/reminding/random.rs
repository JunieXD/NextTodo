//! A phone and what happens around it at random: tasks changed elsewhere, lists handed over late or fetched, reminders done, put off, seen
//! and opened on it, alarms on time and hours late. What each rule promises is looked at after every step, and two phones that are to do the
//! same are compared: one told ahead what shows, one woken for each.

use std::collections::{BTreeMap, HashMap, HashSet};

use rand::rngs::ChaCha8Rng;
use rand::seq::IndexedRandom;
use rand::{RngExt, SeedableRng};
use serde_json::{Value, json};

use crate::{HOUR, MIN, Phone, T0, occurrence, reminder, task};

const RUNS: u64 = 12;
const STEPS: usize = 80;
const TASKS: u32 = 4;
const CATCH_UP: i64 = 72 * HOUR;

fn var(name: &str, usual: u64) -> u64 {
    std::env::var(name).map_or(usual, |s| s.parse().unwrap())
}

/// A task as the server has it.
#[derive(Clone)]
struct Task {
    n: u32,
    repeats: bool,
    completions: u32,
    done: bool,
    times: Vec<i64>,
    /// The reminder handled last, and when it comes again, if it was put off.
    handled: Option<(i64, Option<i64>)>,
}

impl Task {
    fn occurrence(&self) -> Value {
        if self.repeats { occurrence(self.completions) } else { Value::Null }
    }

    fn finish(&mut self) {
        self.handled = None;
        if self.repeats {
            self.completions += 1;
            self.times.iter_mut().for_each(|at| *at += 24 * HOUR);
        } else {
            self.done = true;
        }
    }
}

/// A change made on the phone that the server has not had yet.
struct Sending {
    id: String,
    task: u32,
    /// The time done, or the reminder handled.
    what: Result<Value, (i64, Option<i64>)>,
}

/// What the lists a phone is given say, as of a change, and what of it is the page's alone.
#[derive(Clone)]
struct Lists {
    seq: i64,
    tasks: Vec<Task>,
}

impl Lists {
    fn reminders(&self, now: i64) -> Vec<Value> {
        let mut all = Vec::new();
        for t in self.tasks.iter().filter(|t| !t.done) {
            let past = t.times.iter().filter(|at| **at <= now).max();
            for &at in &t.times {
                let handled = t.handled.filter(|h| h.0 == at);
                if handled.is_some_and(|h| h.1.is_none()) {
                    continue;
                }
                let mut r = reminder(t.n, at);
                if t.repeats {
                    r["occurrence"] = t.occurrence();
                }
                if let Some((_, Some(until))) = handled.filter(|_| past.is_none_or(|past| *past <= at)) {
                    r["until"] = json!(until);
                }
                all.push(r);
            }
        }
        all.sort_by_key(|r| r["at"].as_i64());
        all
    }

    fn digest(&self, now: i64) -> Value {
        let day = now - (now - T0).rem_euclid(24 * HOUR);
        let listed = |t: &Task| {
            let mut listed = json!({ "task": task(t.n), "title": format!("T{}", t.n) });
            if t.repeats {
                listed["occurrence"] = t.occurrence();
            }
            listed
        };
        let tasks: Vec<Value> = self.tasks.iter().filter(|t| !t.done).map(listed).collect();
        let list: Vec<Value> = if tasks.is_empty() {
            Vec::new()
        } else {
            (0..3).map(|i| json!({ "at": day + i * 24 * HOUR + 13 * HOUR, "tasks": tasks })).collect()
        };
        json!({ "hide": false, "list": list })
    }
}

struct World {
    rng: ChaCha8Rng,
    now: i64,
    /// Every state the server was in, the last as it is.
    was: Vec<Lists>,
    /// Which of them the page has.
    page: usize,
    every: Option<u32>,
    notices: Vec<Value>,
    made: i64,
    badge: Vec<(u32, i64, Option<i64>)>,
    sending: Vec<Sending>,
    changes: u32,
}

impl World {
    fn new(seed: u64) -> World {
        let mut rng = ChaCha8Rng::seed_from_u64(seed);
        let tasks = (1..=TASKS).map(|n| Task { n, repeats: rng.random(), completions: 0, done: false, times: Vec::new(), handled: None });
        let was = vec![Lists { seq: 1, tasks: tasks.collect() }];
        let every = if rng.random() { Some(10) } else { None };
        World { rng, now: T0, was, page: 0, every, notices: Vec::new(), made: 0, badge: Vec::new(), sending: Vec::new(), changes: 0 }
    }

    /// A time around now, on the minute, often one another reminder has.
    fn time(&mut self) -> i64 {
        let minutes = *[-120, -7, 0, 3, 3, 5, 10, 15, 20, 30, 60, 200, 2000].choose(&mut self.rng).unwrap();
        (self.now + minutes * MIN) / MIN * MIN
    }

    fn change(&mut self, change: impl FnOnce(&mut Vec<Task>)) -> i64 {
        let mut next = self.was.last().unwrap().clone();
        next.seq += 1;
        change(&mut next.tasks);
        let seq = next.seq;
        self.was.push(next);
        seq
    }

    /// Something changes elsewhere.
    fn elsewhere(&mut self) {
        let (n, at, until) = (self.rng.random_range(0..TASKS as usize), self.time(), self.time());
        let what = self.rng.random_range(0..10);
        let now = self.now;
        self.change(|tasks| {
            let t = &mut tasks[n];
            let past = t.times.iter().copied().filter(|at| *at <= now).max();
            match (what, past) {
                (0..5, _) if t.times.len() < 4 && !t.times.contains(&at) => t.times.push(at),
                (5, _) => drop(t.times.pop()),
                (6, _) if !t.done => t.finish(),
                (7, _) => t.done = false,
                (8, Some(past)) if until > now => t.handled = Some((past, Some(until))),
                (9, Some(past)) => t.handled = Some((past, None)),
                _ => {}
            }
        });
    }

    /// The page hands over what it has, the server's up to now or not.
    fn handed(&mut self) -> Value {
        self.page = self.rng.random_range(self.page..self.was.len());
        if self.rng.random_bool(0.1) {
            self.every = *[None, Some(5), Some(10)].choose(&mut self.rng).unwrap();
        }
        if self.rng.random_bool(0.2) {
            self.made += 1;
            let at = self.time().max(self.now);
            let key = format!("p {}", self.rng.random_range(0..3));
            self.notices.retain(|n| n["key"] != key.as_str());
            self.notices.push(json!({ "key": key, "at": at, "made": self.made, "title": "" }));
        }
        if self.rng.random_bool(0.2) {
            self.badge = (1..=TASKS).map(|n| (n, self.time(), self.rng.random::<bool>().then(|| self.time()))).collect();
        }
        let counted = |(n, at, until): &(u32, i64, Option<i64>)| {
            let mut counted = json!({ "task": task(*n), "at": at });
            if let Some(until) = until {
                counted["until"] = json!(until);
            }
            counted
        };
        let lists = &self.was[self.page];
        json!({
            "do": "handed", "reminders": lists.reminders(self.now), "digest": lists.digest(self.now), "seq": lists.seq, "every": self.every,
            "notices": self.notices, "made": self.made, "badge": self.badge.iter().map(counted).collect::<Vec<_>>(),
        })
    }

    fn fetched(&self) -> Value {
        let lists = self.was.last().unwrap();
        json!({ "do": "fetched", "reminders": lists.reminders(self.now), "digest": lists.digest(self.now), "seq": lists.seq })
    }

    /// The server hears of a change made on the phone, or turns it down.
    fn sent(&mut self) -> Option<Value> {
        if self.sending.is_empty() {
            return None;
        }
        let Sending { id, task, what } = self.sending.remove(0);
        if self.rng.random_bool(0.1) {
            return Some(json!({ "do": "refused", "id": id }));
        }
        let seq = self.change(|tasks| {
            let t = &mut tasks[task as usize - 1];
            match what {
                // Done by then, elsewhere, it is not done twice.
                Ok(occurrence) if !t.done && t.occurrence() == occurrence => t.finish(),
                Err(handled) if t.times.contains(&handled.0) => t.handled = Some(handled),
                _ => {}
            }
        });
        Some(json!({ "do": "sent", "id": id, "seq": seq }))
    }

    /// The user does something with a reminder shown.
    fn touched(&mut self, shown: &Value) -> Vec<Value> {
        let n: u32 = shown["title"].as_str().unwrap()[1..].parse().unwrap();
        let (of, at) = (task(n), shown["at"].as_i64().unwrap());
        self.changes += 1;
        let id = format!("c{}", self.changes);
        match self.rng.random_range(0..4) {
            0 => {
                let occurrence = shown.get("occurrence").cloned().unwrap_or_default();
                self.sending.push(Sending { id: id.clone(), task: n, what: Ok(occurrence.clone()) });
                vec![json!({ "do": "done", "id": id, "task": of, "occurrence": occurrence })]
            }
            1 => {
                let until = self.now + self.rng.random_range(1..90) * MIN;
                self.sending.push(Sending { id: id.clone(), task: n, what: Err((at, Some(until))) });
                vec![json!({ "do": "handled", "id": id, "task": of }), json!({ "do": "snoozed", "task": of, "at": at, "until": until })]
            }
            2 => {
                self.sending.push(Sending { id: id.clone(), task: n, what: Err((at, None)) });
                vec![json!({ "do": "handled", "id": id, "task": of }), json!({ "do": "seen", "task": of, "at": at })]
            }
            _ => vec![json!({ "do": "opened", "task": of, "at": at })],
        }
    }
}

type Key = (String, i64);

fn key(r: &Value) -> Key {
    (r["task"].as_str().unwrap().to_owned(), r["at"].as_i64().unwrap())
}

fn list<'a>(reply: &'a Value, of: &str, what: &str) -> &'a Vec<Value> {
    reply[of][what].as_array().unwrap()
}

/// What the phone is known to have, kept by the test on its own.
#[derive(Default)]
struct Seen {
    /// The list given last, by reminder: its time of a repeating task; and the change it is as of.
    list: HashMap<Key, Value>,
    seq: i64,
    seen: HashSet<Key>,
    /// What was done here and is not in the list: the change's number, once sent.
    done: BTreeMap<String, (String, Value, Option<i64>)>,
    /// When each reminder scheduled for its own time is to show, neither shown, put off nor past as it came.
    waiting: HashSet<Key>,
    /// When each was put off to, and how many times it showed the first time: once, and once for each of those.
    put_off: HashMap<Key, HashSet<i64>>,
    shows: HashMap<Key, usize>,
    again: HashMap<String, (i64, i64, i64)>,
    last: i64,
    /// When the last list came.
    listed: i64,
}

impl Seen {
    fn hidden(&self, task: &str, occurrence: &Value) -> bool {
        self.done.values().any(|(t, o, seq)| t == task && (o.is_null() || o == occurrence) && seq.is_none_or(|seq| seq > self.seq))
    }

    fn event(&mut self, event: &Value, now: i64) {
        let text = |k: &str| event[k].as_str().unwrap().to_owned();
        match event["do"].as_str().unwrap() {
            what @ ("handed" | "fetched") => {
                self.seq = event["seq"].as_i64().unwrap();
                let given = event["reminders"].as_array().unwrap();
                self.list = given.iter().map(|r| (key(r), r.get("occurrence").cloned().unwrap_or_default())).collect();
                self.seen.retain(|k| self.list.contains_key(k));
                for r in given {
                    if let Some(until) = r["until"].as_i64().filter(|until| *until > now) {
                        self.put_off.entry(key(r)).or_default().insert(until);
                    }
                }
                if what == "handed" {
                    let seq = self.seq;
                    self.done.retain(|_, (_, _, sent)| sent.is_none_or(|sent| sent > seq));
                }
            }
            "done" => drop(self.done.insert(text("id"), (text("task"), event["occurrence"].clone(), None))),
            "refused" => drop(self.done.remove(&text("id"))),
            "sent" => {
                if let Some(d) = self.done.get_mut(&text("id")) {
                    d.2 = event["seq"].as_i64();
                }
            }
            "snoozed" => drop(self.put_off.entry(key(event)).or_default().insert(event["until"].as_i64().unwrap())),
            "seen" => drop(self.seen.insert(key(event))),
            _ => {}
        }
    }

    /// Holds `reply`, to `event` at `now`, to what the rules promise.
    fn check(&mut self, event: &Value, reply: &Value, now: i64) {
        let kept: Value = serde_json::from_str(reply["kept"].as_str().unwrap()).unwrap();
        let snoozed = |k: &Key| kept["snoozed"][&k.0].as_object().map(|s| (s["at"].as_i64().unwrap(), s["until"].as_i64().unwrap()));
        let there = |s: &Seen, k: &Key| !s.seen.contains(k) && s.list.get(k).is_some_and(|o| !s.hidden(&k.0, o));
        let before = std::mem::replace(&mut self.last, now);
        let known: HashSet<Key> = self.list.keys().cloned().collect();
        self.event(event, now);

        let came = list(reply, "came", "reminders");
        for r in came {
            let (k, n, since) = (key(r), r["n"].as_i64().unwrap(), r["since"].as_i64().unwrap());
            assert!(there(self, &k), "shown, though done, deleted or seen: {r}");
            assert!(since <= now && now - since < CATCH_UP, "shown at no time of its own: {r}");
            assert_eq!(came.iter().filter(|o| o["task"] == r["task"]).count(), 1, "two of a task at once");
            if n == 0 {
                let shows = self.shows.entry(k.clone()).or_default();
                *shows += 1;
                assert!(*shows <= 1 + self.put_off.get(&k).map_or(0, HashSet::len), "shown twice: {r}");
            } else {
                let (at, shown, was) = self.again[&k.0];
                assert!(at == k.1 && n == was + 1 && n <= 5 && now - shown >= 5 * MIN, "again out of turn: {r}");
            }
            self.again.insert(k.0, (k.1, now, n));
        }
        // None is missed: one that was waiting as its time came, still wanted, shows at the first look after it, or a later one of its task.
        let due: Vec<Key> = self.waiting.iter().filter(|k| k.1 > before && k.1 <= now && now - k.1 < CATCH_UP).cloned().collect();
        for k in due {
            let covered = came.iter().any(|r| r["task"] == k.0.as_str() && r["at"].as_i64().unwrap() >= k.1);
            let off = snoozed(&k).is_some_and(|(at, _)| at >= k.1);
            assert!(covered || off || !there(self, &k), "missed: {k:?}");
        }
        // Nor one of a list fetched that came since the last, late as it is.
        let listed = self.listed;
        if matches!(event["do"].as_str(), Some("handed" | "fetched")) {
            self.listed = now;
        }
        if event["do"] == "fetched" {
            for k in self.list.keys().filter(|k| !known.contains(k) && k.1 > listed && k.1 <= now && now - k.1 < CATCH_UP && there(self, k))
            {
                let covered = came.iter().any(|r| r["task"] == k.0.as_str() && r["at"].as_i64().unwrap() >= k.1);
                assert!(covered || snoozed(k).is_some_and(|(at, _)| at >= k.1), "missed, set elsewhere: {k:?}");
            }
        }
        self.waiting = self.list.keys().filter(|k| k.1 > now && there(self, k)).cloned().collect();

        let stays: HashSet<Key> = list(reply, "stays", "reminders").iter().map(key).collect();
        for k in self.list.keys() {
            let stay = there(self, k) && k.1 <= now && snoozed(k).is_none_or(|(at, _)| at < k.1);
            assert_eq!(stays.contains(k), stay, "stays, or not: {k:?}");
        }
        for d in list(reply, "stays", "digests").iter().chain(reply["came"]["digest"].as_object().map(|_| &reply["came"]["digest"])) {
            for t in d["tasks"].as_array().unwrap() {
                assert!(
                    !self.hidden(t["task"].as_str().unwrap(), &t.get("occurrence").cloned().unwrap_or_default()),
                    "in a digest, though done"
                );
            }
        }
        if let Some(next) = reply["next"].as_i64() {
            assert!(next > now, "due already");
        }
        // Nothing is kept of what is no more.
        for (what, notes) in ["snoozed", "again", "shown"].map(|what| (what, kept[what].as_object().unwrap())) {
            for (task, note) in notes {
                let at = note["at"].as_i64().or(note.as_i64()).unwrap();
                assert!(there(self, &(task.clone(), at)), "{what} still, {task} at {at}");
            }
        }
        if event["do"] == "handed" {
            let behind = |c: &Value| c["seq"].as_i64().is_some_and(|seq| seq <= self.seq);
            assert!(
                !["done", "handled"].iter().any(|what| kept[what].as_array().unwrap().iter().any(behind)),
                "a change the list has, still"
            );
        }
        self.badge(&kept, reply, now);
    }

    fn badge(&self, kept: &Value, reply: &Value, now: i64) {
        let counted = |at: i64| {
            let counts = |c: &&Value| {
                let from = c["at"].as_i64().unwrap();
                let until = c["until"].as_i64().unwrap_or(i64::MAX);
                from <= at && at < until && !self.hidden(c["task"].as_str().unwrap(), &Value::Null)
            };
            kept["badge"].as_array().unwrap().iter().filter(counts).count()
        };
        assert_eq!(reply["badge"], counted(now));
        let times = kept["badge"].as_array().unwrap().iter().flat_map(|c| [c["at"].as_i64(), c["until"].as_i64()]).flatten();
        assert_eq!(reply["recount"].as_i64(), times.filter(|at| *at > now && counted(*at) != counted(at - 1)).min());
    }
}

/// Wakes `phone` for each of what came by `now`, as it came.
fn woken(phone: &mut Phone, now: i64) {
    while let Some(next) = phone.next.filter(|at| *at <= now) {
        phone.passed(next);
    }
}

#[test]
fn a_phone_does_what_the_rules_promise() {
    let (first, runs) = (var("RANDOM_SEED", 1), var("RANDOM_RUNS", RUNS));
    let mut shown = 0;
    for seed in first..first + runs {
        let mut w = World::new(seed);
        // One woken as it happens, one told ahead; and that one's like, woken for each on time.
        let mut phone = Phone::default();
        let mut told = Phone { on_time: true, ..Phone::default() };
        let mut each = Phone::default();
        let (mut seen, mut stays) = (Seen { last: T0, listed: T0, ..Seen::default() }, Vec::<Value>::new());
        for _ in 0..8 {
            w.elsewhere();
        }
        for step in 0..STEPS {
            let wait = *[0, 1, 3, 3, 5, 5, 10, 10, 15, 30, 60, 240, 1500].choose(&mut w.rng).unwrap();
            let wait = if w.rng.random_bool(0.01) { 6000 } else { wait };
            w.now += wait * MIN;
            let events = match w.rng.random_range(0..12) {
                what @ 0..6 => {
                    w.elsewhere();
                    vec![if what == 0 { w.fetched() } else { w.handed() }]
                }
                6 => w.sent().into_iter().collect(),
                7..10 if !stays.is_empty() => {
                    let r = stays.choose(&mut w.rng).unwrap().clone();
                    w.touched(&r)
                }
                _ => vec![json!({ "do": "passed" })],
            };
            for event in events {
                let at = format!("seed {seed}, step {step}, {} at +{}", event["do"], (w.now - T0) / MIN);
                let reply = phone.call(w.now, event.clone());
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| seen.check(&event, &reply, w.now)));
                assert!(result.is_ok(), "{at}");
                shown += list(&reply, "came", "reminders").len();
                stays.clone_from(list(&reply, "stays", "reminders"));
                // Nothing to show till it says so, and something then.
                if let Some(next) = reply["next"].as_i64() {
                    let early = phone.clone().passed(next - 1);
                    assert!(nothing(&early["came"]), "{at}: shown before {next}");
                    assert!(!nothing(&phone.clone().passed(next)["came"]), "{at}: nothing at {next}");
                }

                woken(&mut each, w.now);
                let (a, b) = (told.call(w.now, event.clone()), each.call(w.now, event.clone()));
                assert!(a == b, "{at}: told ahead, and woken for each: {}", differ(&a, &b));
                if step % 8 > 0 {
                    continue;
                }
                let mut asked = told.clone();
                asked.ahead = Some(json!({ "most": 12, "again": true }));
                let ahead = asked.passed(w.now)["ahead"].as_array().unwrap().clone();
                let mut later = told.clone();
                for m in &ahead[..ahead.len().saturating_sub(1)] {
                    let came = later.call(m["at"].as_i64().unwrap(), json!({ "do": "passed" }));
                    assert!(nothing(&came["came"]), "{at}: left to show, told ahead");
                    let came = each_at(&mut each.clone(), m["at"].as_i64().unwrap());
                    for what in ["reminders", "digest", "notices"] {
                        assert_eq!(m[what], came[what], "{at}: {what} told ahead for {}", m["at"]);
                    }
                }
            }
        }
    }
    assert!(shown as u64 > runs * 10, "only {shown} reminders shown");
}

/// Where two replies differ.
fn differ(a: &Value, b: &Value) -> String {
    let kept = |r: &Value| serde_json::from_str::<Value>(r["kept"].as_str().unwrap()).unwrap();
    let (x, y) = (kept(a), kept(b));
    let of = |a: &Value, b: &Value| -> Vec<String> {
        let keys = a.as_object().unwrap().iter().filter(|(k, v)| *k != "kept" && b[k.as_str()] != **v);
        keys.map(|(k, v)| format!("{k}: {v}\n  and {}", b[k])).collect()
    };
    [of(a, b), of(&x, &y)].concat().join("\n")
}

fn nothing(came: &Value) -> bool {
    came["reminders"].as_array().unwrap().is_empty() && came["notices"].as_array().unwrap().is_empty() && came["digest"].is_null()
}

/// What `phone`, woken for each, shows at `at`.
fn each_at(phone: &mut Phone, at: i64) -> Value {
    woken(phone, at - 1);
    phone.passed(at)["came"].clone()
}
