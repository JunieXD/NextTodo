//! What a phone shows of the reminders handed over, and what it takes back (docs/reminders.md): rule by rule, and with lists, times and
//! what is done on the phone at random.

mod reminding {
    mod random;
}

use nexttodo_core::reminding::run;
use serde_json::{Value, json};

const MIN: i64 = 60_000;
const HOUR: i64 = 60 * MIN;
/// When the tests begin.
const T0: i64 = 1_800_000_000_000;

fn task(n: u32) -> String {
    format!("01890000-0000-7000-8000-00000000000{n}")
}

/// Task `n`'s reminder at `at`.
fn reminder(n: u32, at: i64) -> Value {
    json!({ "task": task(n), "at": at, "completable": true, "title": format!("T{n}"), "body": "", "waiting": 0, "start": null })
}

/// The same, put off elsewhere until `until`.
fn put_off(n: u32, at: i64, until: i64) -> Value {
    let mut r = reminder(n, at);
    r["until"] = json!(until);
    r
}

fn occurrence(completions: u32) -> Value {
    json!({ "due": format!("2027-01-{:02}", completions + 1), "completions": completions })
}

fn with(mut value: Value, key: &str, is: Value) -> Value {
    value[key] = is;
    value
}

/// A phone: one that is woken as it asks, or one whose system shows by itself what it was given.
#[derive(Clone, Default)]
struct Phone {
    kept: Option<String>,
    on_time: bool,
    ahead: Option<Value>,
    /// When it asked to be woken, last.
    next: Option<i64>,
}

impl Phone {
    fn call(&mut self, now: i64, event: Value) -> Value {
        let mut call = event;
        call["now"] = json!(now);
        call["on_time"] = json!(self.on_time);
        call["ahead"] = json!(self.ahead);
        let reply: Value = serde_json::from_str(&run(self.kept.as_deref(), &call.to_string()).unwrap()).unwrap();
        self.kept = Some(reply["kept"].as_str().unwrap().to_owned());
        self.next = reply["next"].as_i64();
        reply
    }

    fn hand(&mut self, now: i64, reminders: &[Value]) -> Value {
        self.call(now, handed(reminders))
    }

    fn passed(&mut self, now: i64) -> Value {
        self.call(now, json!({ "do": "passed" }))
    }
}

/// The app hands `reminders` over, as of change 1, coming again after 10 minutes.
fn handed(reminders: &[Value]) -> Value {
    json!({ "do": "handed", "reminders": reminders, "digest": { "hide": false, "list": [] }, "seq": 1, "every": 10 })
}

/// Each reminder in `of`, as `T1 at +10`, in minutes from the start.
fn told(of: &Value) -> Vec<String> {
    let minutes = |ms: &Value| (ms.as_i64().unwrap() - T0) / MIN;
    of.as_array().unwrap().iter().map(|r| format!("{} at {:+}", r["title"].as_str().unwrap(), minutes(&r["at"]))).collect()
}

fn came(reply: &Value) -> Vec<String> {
    told(&reply["came"]["reminders"])
}

fn stays(reply: &Value) -> Vec<String> {
    told(&reply["stays"]["reminders"])
}

#[test]
fn each_shows_once_its_time_has_come() {
    let mut p = Phone::default();
    let r = p.hand(T0, &[reminder(1, T0 + 10 * MIN), reminder(2, T0 + HOUR)]);
    assert!(came(&r).is_empty());
    assert_eq!(r["next"], T0 + 10 * MIN);
    assert!(came(&p.passed(T0 + 10 * MIN - 1)).is_empty());
    // A little late, as alarms come.
    let r = p.passed(T0 + 11 * MIN);
    assert_eq!(came(&r), ["T1 at +10"]);
    assert_eq!(stays(&r), ["T1 at +10"]);
    assert!(came(&p.passed(T0 + 12 * MIN)).is_empty());
}

#[test]
fn one_past_as_it_is_handed_over_shows_only_if_it_was_scheduled() {
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, T0 + 10 * MIN)]);
    // Set in the app for a time gone by, or moved to one.
    let r = p.hand(T0 + 20 * MIN, &[reminder(1, T0 + 10 * MIN), reminder(2, T0 + 15 * MIN)]);
    assert_eq!(came(&r), ["T1 at +10"]);
    assert!(came(&p.passed(T0 + 21 * MIN)).is_empty());
}

#[test]
fn what_has_come_can_be_looked_at_before_it_is_shown() {
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, T0 + 10 * MIN)]);
    for _ in 0..2 {
        assert_eq!(came(&p.call(T0 + 20 * MIN, json!({ "do": "look" }))), ["T1 at +10"]);
    }
    assert_eq!(came(&p.passed(T0 + 20 * MIN)), ["T1 at +10"]);
    assert!(came(&p.call(T0 + 20 * MIN, json!({ "do": "look" }))).is_empty());
}

#[test]
fn one_missed_is_caught_up_on_for_three_days() {
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, T0 + HOUR), reminder(2, T0 + 30 * HOUR), reminder(3, T0)]);
    p.call(T0, json!({ "do": "snoozed", "task": task(3), "at": T0, "until": T0 + HOUR }));
    let r = p.passed(T0 + 74 * HOUR);
    assert_eq!(came(&r), ["T2 at +1800"]);
    // Put off till then it is no more.
    assert_eq!(stays(&r), ["T1 at +60", "T2 at +1800", "T3 at +0"]);
}

#[test]
fn a_tasks_latest_takes_the_place_of_those_before() {
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, T0 + 5 * MIN), reminder(1, T0 + 10 * MIN), reminder(2, T0 + 7 * MIN)]);
    assert_eq!(came(&p.passed(T0 + HOUR)), ["T1 at +10", "T2 at +7"]);
    let last: Vec<Value> = p.passed(T0 + HOUR)["stays"]["reminders"].as_array().unwrap().iter().map(|r| r["last"].clone()).collect();
    assert_eq!(last, [false, true, true]);
}

#[test]
fn not_handled_it_comes_again_five_times() {
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, T0 + MIN)]);
    let mut at = T0 + MIN;
    for n in 0..=5 {
        let r = p.passed(at);
        assert_eq!(r["came"]["reminders"][0]["n"], n);
        // Ten minutes after it showed, late or not.
        at += 2 * MIN;
        p.passed(at);
        at += 8 * MIN;
    }
    assert!(p.passed(at)["next"].is_null());
}

#[test]
fn opened_or_with_another_interval_it_no_longer_comes_again() {
    let of = [reminder(1, T0 + MIN)];
    let mut p = Phone::default();
    p.hand(T0, &of);
    p.passed(T0 + MIN);
    let mut q = p.clone();
    assert!(q.call(T0 + 2 * MIN, with(handed(&of), "every", json!(5)))["next"].is_null());
    assert!(p.call(T0 + 2 * MIN, json!({ "do": "opened", "task": task(1), "at": T0 }))["next"].is_i64());
    assert!(p.call(T0 + 2 * MIN, json!({ "do": "opened", "task": task(1), "at": null }))["next"].is_null());
}

#[test]
fn put_off_it_shows_then_and_gives_way_to_the_next_of_its_task() {
    let of = [reminder(1, T0 + MIN), reminder(1, T0 + HOUR)];
    let mut p = Phone::default();
    p.hand(T0, &of);
    p.passed(T0 + MIN);
    let snooze = |until: i64| json!({ "do": "snoozed", "task": task(1), "at": T0 + MIN, "until": until });
    let r = p.call(T0 + 2 * MIN, snooze(T0 + 30 * MIN));
    assert!(stays(&r).is_empty());
    assert_eq!(r["next"], T0 + 30 * MIN);
    let mut q = p.clone();
    assert_eq!(came(&p.passed(T0 + 30 * MIN)), ["T1 at +1"]);
    // Put off past the next, that comes, and the one put off no more.
    let r = q.call(T0 + 3 * MIN, snooze(T0 + 2 * HOUR));
    assert_eq!(r["next"], T0 + HOUR);
    assert_eq!(came(&q.passed(T0 + HOUR)), ["T1 at +60"]);
    q.call(T0 + HOUR, json!({ "do": "opened", "task": task(1) }));
    assert!(came(&q.passed(T0 + 2 * HOUR)).is_empty());
}

#[test]
fn seen_it_goes_whatever_a_list_from_before_that_says() {
    let fetched = |r: &[Value]| json!({ "do": "fetched", "reminders": r, "digest": { "hide": false, "list": [] }, "seq": 1 });
    let of = [reminder(1, T0 + MIN), reminder(1, T0 + HOUR)];
    let mut p = Phone::default();
    p.hand(T0, &of);
    p.passed(T0 + MIN);
    let r = p.call(T0 + 2 * MIN, json!({ "do": "seen", "task": task(1), "at": T0 + MIN }));
    assert!(stays(&r).is_empty());
    assert_eq!(r["next"], T0 + HOUR);
    for r in [p.hand(T0 + 3 * MIN, &of), p.call(T0 + 4 * MIN, fetched(&of))] {
        assert!(came(&r).is_empty() && stays(&r).is_empty());
    }
}

#[test]
fn put_off_elsewhere_it_follows_the_list_and_put_off_here_it_stays() {
    let (at, later) = (T0 + MIN, T0 + HOUR);
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, at)]);
    p.passed(at);
    let r = p.hand(T0 + 2 * MIN, &[put_off(1, at, later)]);
    assert!(stays(&r).is_empty());
    assert_eq!(r["next"], later);
    // Come then, it comes again: that it was put off till then is no news.
    let mut q = p.clone();
    q.passed(later);
    assert_eq!(q.hand(later + MIN, &[put_off(1, at, later)])["next"], later + 10 * MIN);
    // Called off elsewhere.
    let r = p.hand(T0 + 3 * MIN, &[reminder(1, at)]);
    assert_eq!(stays(&r), ["T1 at +1"]);
    assert!(r["next"].is_null());
    // Here: a list behind it, or from a server that doesn't keep it, changes nothing; one put off to another time since does.
    p.call(T0 + 4 * MIN, json!({ "do": "handled", "id": "c", "task": task(1) }));
    p.call(T0 + 4 * MIN, json!({ "do": "snoozed", "task": task(1), "at": at, "until": later }));
    assert_eq!(p.hand(T0 + 5 * MIN, &[put_off(1, at, later + HOUR)])["next"], later);
    p.call(T0 + 6 * MIN, json!({ "do": "sent", "id": "c", "seq": 2 }));
    assert_eq!(p.hand(T0 + 7 * MIN, &[put_off(1, at, later + HOUR)])["next"], later);
    assert_eq!(p.call(T0 + 8 * MIN, with(handed(&[reminder(1, at)]), "seq", json!(2)))["next"], later);
    assert_eq!(p.call(T0 + 9 * MIN, with(handed(&[put_off(1, at, later + HOUR)]), "seq", json!(3)))["next"], later + HOUR);
}

#[test]
fn put_off_elsewhere_as_the_phone_slept_it_takes_the_place_of_those_before() {
    let mut p = Phone::default();
    let (first, second) = (T0 + MIN, T0 + 5 * MIN);
    p.hand(T0, &[reminder(1, first), reminder(1, second)]);
    let r = p.hand(T0 + 10 * MIN, &[reminder(1, first), put_off(1, second, T0 + HOUR)]);
    assert!(came(&r).is_empty() && stays(&r).is_empty());
    assert_eq!(r["next"], T0 + HOUR);
}

#[test]
fn what_is_done_here_stays_away_till_a_list_has_it() {
    let of = |completions: u32, at: i64| with(reminder(1, at), "occurrence", occurrence(completions));
    let digest = json!({ "hide": false, "list": [
        { "at": T0 + 2 * HOUR, "tasks": [{ "task": task(1), "occurrence": occurrence(0), "title": "T1" }] },
        { "at": T0 + 26 * HOUR, "tasks": [{ "task": task(1), "occurrence": occurrence(0), "title": "T1" }, { "task": task(2), "title": "T2" }] },
    ] });
    let badge = json!([{ "task": task(1), "occurrence": occurrence(0), "at": 0 }, { "task": task(2), "at": 0 }]);
    let list = |seq: i64, r: Value| with(with(with(handed(&[r]), "digest", digest.clone()), "badge", badge.clone()), "seq", json!(seq));
    let mut p = Phone::default();
    assert_eq!(p.call(T0, list(1, of(0, T0 + MIN)))["badge"], 2);
    p.passed(T0 + MIN);
    let listed = |p: &Phone, occurrence: Value| {
        p.clone().call(T0, json!({ "do": "look", "task": task(1), "occurrence": occurrence }))["listed"].clone()
    };
    assert_eq!([occurrence(0), occurrence(1), Value::Null].map(|o| listed(&p, o)), [true, false, true]);
    // Of a notification that doesn't say which time it is of, any.
    let any = p.clone().call(T0 + 2 * MIN, json!({ "do": "done", "id": "c", "task": task(1), "occurrence": null }));
    let r = p.call(T0 + 2 * MIN, json!({ "do": "done", "id": "c", "task": task(1), "occurrence": occurrence(0) }));
    assert_eq!((&any["stays"], &any["next"]), (&r["stays"], &r["next"]));
    assert_eq!(listed(&p, Value::Null), false);
    assert!(stays(&r).is_empty());
    assert_eq!((&r["badge"], &r["next"]), (&json!(1), &json!(T0 + 26 * HOUR)));
    // Turned down, it is back.
    let r = p.clone().call(T0 + 3 * MIN, json!({ "do": "refused", "id": "c" }));
    assert_eq!(stays(&r), ["T1 at +1"]);
    assert_eq!(r["next"], T0 + 2 * HOUR);
    // A list from before it is no news, sent or not; its next time is.
    assert!(stays(&p.call(T0 + 3 * MIN, list(1, of(0, T0 + MIN)))).is_empty());
    p.call(T0 + 4 * MIN, json!({ "do": "sent", "id": "c", "seq": 2 }));
    assert!(stays(&p.call(T0 + 5 * MIN, list(1, of(0, T0 + MIN)))).is_empty());
    assert_eq!(p.clone().call(T0 + 6 * MIN, list(2, of(1, T0 + HOUR)))["next"], T0 + HOUR);
    // One fetched may have it; the app's copy, handed over after, be behind it yet.
    let fetched = |seq: i64, r: Value| json!({ "do": "fetched", "reminders": [r], "digest": digest, "seq": seq });
    p.call(T0 + 7 * MIN, fetched(2, of(1, T0 + HOUR)));
    assert!(stays(&p.call(T0 + 8 * MIN, list(1, of(0, T0 + MIN)))).is_empty());
    // Reopened elsewhere since.
    assert_eq!(stays(&p.call(T0 + 9 * MIN, fetched(3, of(0, T0 + MIN)))), ["T1 at +1"]);
}

#[test]
fn only_the_last_of_several_days_digests_shows() {
    let digest = |at: i64| json!({ "at": at, "tasks": [{ "task": task(1), "title": "T1" }] });
    let list = json!({ "hide": true, "list": [digest(T0 + HOUR), digest(T0 + 25 * HOUR), digest(T0 + 49 * HOUR)] });
    let mut p = Phone::default();
    let r = p.call(T0, with(handed(&[]), "digest", list));
    assert_eq!((&r["next"], &r["stays"]["hide"]), (&json!(T0 + HOUR), &json!(true)));
    assert_eq!(p.passed(T0 + 30 * HOUR)["came"]["digest"]["at"], T0 + 25 * HOUR);
    assert_eq!(p.passed(T0 + 50 * HOUR)["came"]["digest"]["at"], T0 + 49 * HOUR);
    // Turned on past its time today.
    let list = json!({ "hide": false, "list": [digest(T0 + 51 * HOUR), digest(T0 + 75 * HOUR)] });
    let r = p.call(T0 + 52 * HOUR, with(handed(&[]), "digest", list));
    assert_eq!((&r["came"]["digest"], &r["next"]), (&Value::Null, &json!(T0 + 75 * HOUR)));
}

#[test]
fn a_plugins_notification_scheduled_for_now_shows_and_one_handed_back_does_not() {
    let notice = |key: &str, at: i64, made: i64| json!({ "key": key, "at": at, "made": made, "title": key, "card": false });
    let list = |notices: &[Value], made: i64| with(with(handed(&[]), "notices", json!(notices)), "made", json!(made));
    let keys =
        |r: &Value| r["came"]["notices"].as_array().unwrap().iter().map(|n| n["key"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    let mut p = Phone::default();
    let (now, later) = (notice("p now", T0, 5), notice("p later", T0 + HOUR, 6));
    assert_eq!(keys(&p.call(T0, list(&[now.clone(), later.clone()], 6))), ["p now"]);
    assert!(keys(&p.call(T0 + MIN, list(&[now.clone(), later.clone()], 6))).is_empty());
    let (mut q, mut before) = (p.clone(), p.clone());
    let r = p.passed(T0 + HOUR);
    assert_eq!(keys(&r), ["p later"]);
    assert_eq!((&r["came"]["notices"][0], r["stays"]["notices"].as_array().unwrap().len()), (&later, 2));
    // Signed out and in again.
    q.call(T0 + MIN, json!({ "do": "cleared", "made": 6 }));
    assert!(keys(&q.call(T0 + 2 * HOUR, list(&[now.clone(), later.clone()], 6))).is_empty());
    // Or handed over in between by a web app from before there were any.
    before.hand(T0 + MIN, &[]);
    assert!(keys(&before.call(T0 + 2 * MIN, list(&[now, later], 6))).is_empty());
}

#[test]
fn one_set_elsewhere_that_came_since_the_last_list_shows_late_as_it_is_fetched() {
    let list = |r: &[Value]| json!({ "do": "fetched", "reminders": r, "digest": { "hide": false, "list": [] }, "seq": 2 });
    let of = [reminder(1, T0 + 5 * MIN), reminder(2, T0 + 20 * MIN), reminder(3, T0 - MIN)];
    for on_time in [false, true] {
        let mut p = Phone { on_time, ..Phone::default() };
        p.hand(T0, &[reminder(2, T0 + 8 * MIN)]);
        // Set for ten minutes later, and another moved; not one for a time gone by when the last list came.
        let r = p.call(T0 + 10 * MIN, list(&of));
        assert_eq!(came(&r), ["T1 at +5"]);
        assert_eq!(r["next"], T0 + 20 * MIN);
        assert!(came(&p.call(T0 + 11 * MIN, list(&of))).is_empty());
        // Shown since the last list, done here and open again elsewhere, it is known.
        p.hand(T0 + 12 * MIN, &[reminder(3, T0 + 13 * MIN)]);
        p.passed(T0 + 13 * MIN);
        p.call(T0 + 14 * MIN, json!({ "do": "done", "id": "c", "task": task(3), "occurrence": null }));
        p.call(T0 + 14 * MIN, json!({ "do": "sent", "id": "c", "seq": 2 }));
        let r = p.call(T0 + 15 * MIN, list(&[reminder(3, T0 + 13 * MIN)]));
        assert!(came(&r).is_empty());
        assert_eq!(stays(&r), ["T3 at +13"]);
    }
    // In the app the user has just set it.
    let mut p = Phone::default();
    p.hand(T0, &[]);
    assert!(came(&p.hand(T0 + 10 * MIN, &of)).is_empty());
}

#[test]
fn what_the_server_had_last_leaves_the_plugins_alone() {
    let mut p = Phone::default();
    let notice = json!({ "key": "p", "at": T0 + HOUR, "made": 1, "title": "" });
    p.call(T0, with(with(handed(&[reminder(1, T0 + MIN)]), "notices", json!([notice])), "made", json!(1)));
    let r = p.call(T0 + 2 * MIN, json!({ "do": "fetched", "reminders": [], "digest": { "hide": false, "list": [] }, "seq": 2 }));
    // Done elsewhere before it came here.
    assert!(came(&r).is_empty());
    assert_eq!(r["next"], T0 + HOUR);
}

#[test]
fn ahead_is_what_shows_should_nothing_be_done() {
    let mut p = Phone { ahead: Some(json!({ "most": 6, "again": true, "badge": true })), on_time: true, ..Phone::default() };
    let badge = json!([{ "task": task(3), "at": T0 + 15 * MIN }, { "task": task(4), "at": T0 + 20 * MIN, "until": T0 + 90 * MIN }]);
    let of = [reminder(1, T0 + 10 * MIN), reminder(2, T0 + 10 * MIN), reminder(1, T0 + 35 * MIN)];
    let r = p.call(T0, with(handed(&of), "badge", badge));
    let moment = |m: &Value| {
        let n = |r: &Value| format!("{}#{}", r["title"].as_str().unwrap(), r["n"]);
        let shown: Vec<String> = m["reminders"].as_array().unwrap().iter().map(n).collect();
        format!("+{} {} ({})", (m["at"].as_i64().unwrap() - T0) / MIN, shown.join(" "), m["badge"])
    };
    let ahead: Vec<String> = r["ahead"].as_array().unwrap().iter().map(moment).collect();
    // Six in all: the last moment has room for one.
    assert_eq!(ahead, ["+10 T1#0 T2#0 (0)", "+15  (1)", "+20 T1#1 T2#1 (2)", "+30 T1#2 (2)"]);
    // Opened after the system showed it and again: neither comes any more.
    let r = p.call(T0 + 21 * MIN, json!({ "do": "opened", "task": task(2), "at": T0 + 10 * MIN }));
    let ahead: Vec<String> = r["ahead"].as_array().unwrap().iter().map(moment).collect();
    assert_eq!(ahead[..2], ["+30 T1#2 (2)", "+35 T1#0 (2)"]);
    assert!(came(&r).is_empty());
}

#[test]
fn a_clock_gone_back_shows_what_is_to_come_then() {
    let mut p = Phone::default();
    p.hand(T0, &[reminder(1, T0 + 30 * MIN), reminder(2, T0 - 10 * MIN)]);
    p.passed(T0 + HOUR);
    assert_eq!(p.passed(T0)["next"], T0 + 30 * MIN);
    assert_eq!(came(&p.passed(T0 + 31 * MIN)), ["T1 at +30"]);
}
