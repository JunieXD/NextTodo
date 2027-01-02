//! The due dates repeating tasks move on to, as `fixtures/repeat.json` has them, and those by the clock `fixtures/repeat-clock.json`, and the
//! first day a rule given falls on, as `fixtures/first.json` has it; the web app checks the same cases.

use nexttodo_core::model::{Date, Due, DueAt, Repeat, Time};
use serde::Deserialize;

#[derive(Deserialize)]
struct Case {
    name: String,
    repeat: Repeat,
    due: Date,
    today: Date,
    /// `null` when that was the last time: past `until`, the year 9999, or the lunar calendar's table.
    next: Option<Date>,
    /// A start date, and where it moves with the due date.
    #[serde(default)]
    start: Option<Date>,
    #[serde(default)]
    next_start: Option<Date>,
    /// The times of the due date and the start, should they have one.
    #[serde(default)]
    time: Option<Time>,
    #[serde(default)]
    start_time: Option<Time>,
}

#[derive(Deserialize)]
struct First {
    name: String,
    repeat: Repeat,
    date: Date,
    first: Date,
}

#[derive(Deserialize)]
struct Resume {
    name: String,
    repeat: Repeat,
    due: Date,
    today: Date,
    /// `null` when the due date stays as it is.
    resumed: Option<Date>,
}

#[test]
fn takes_up_paused_tasks_as_the_fixtures_say() {
    let cases: Vec<Resume> = serde_json::from_str(include_str!("../../../fixtures/resume.json")).unwrap();
    for c in cases {
        let due = Due { date: c.due, at: None, remind_on: vec![], repeat: Some(c.repeat), from: None };
        assert_eq!(due.resumed(&c.today, None).map(|d| d.date), c.resumed, "{}", c.name);
    }
}

#[test]
fn repeats_as_the_fixtures_say() {
    let cases: Vec<Case> = serde_json::from_str(include_str!("../../../fixtures/repeat.json")).unwrap();
    for c in cases {
        assert_eq!(c.repeat.next_day(&c.due, &c.today), c.next, "{}", c.name);
        if let (Some(start), Some(next)) = (&c.start, &c.next) {
            let at = c.time.clone().map(|time| DueAt { time, remind_before: vec![] });
            let due = Due { date: c.due.clone(), at, remind_on: vec![], repeat: Some(c.repeat.clone()), from: None };
            assert_eq!(Some(due.next_start(start, c.start_time.as_ref(), next)), c.next_start, "{}", c.name);
        }
    }
}

/// A moment, the time only where there is one.
#[derive(Debug, PartialEq, Deserialize)]
#[serde(untagged)]
enum Moment {
    At(Date, Time),
    On([Date; 1]),
}

impl Moment {
    fn of(date: &Date, time: Option<&Time>) -> Moment {
        time.map_or_else(|| Moment::On([date.clone()]), |time| Moment::At(date.clone(), time.clone()))
    }

    fn parts(&self) -> (&Date, Option<&Time>) {
        match self {
            Moment::At(date, time) => (date, Some(time)),
            Moment::On([date]) => (date, None),
        }
    }
}

#[derive(Deserialize)]
struct Clock {
    name: String,
    due: Due,
    start: Option<Moment>,
    today: Date,
    time: Option<Time>,
    /// `null` when that was the last time, or when it stays as it is.
    next: Option<Moment>,
    next_from: Option<Moment>,
    next_start: Option<Moment>,
    skipped: Option<Moment>,
    resumed: Option<Moment>,
}

#[test]
fn repeats_by_the_clock_as_the_fixtures_say() {
    let cases: Vec<Clock> = serde_json::from_str(include_str!("../../../fixtures/repeat-clock.json")).unwrap();
    let moment = |d: Option<&Due>| d.map(|d| Moment::of(&d.date, d.time()));
    for c in cases {
        let (due, time) = (&c.due, c.time.as_ref());
        let next = due.next(&c.today, time);
        assert_eq!(moment(next.as_ref()), c.next, "{}", c.name);
        assert_eq!(moment(due.skipped(&c.today, time).as_ref()), c.skipped, "{}：跳过", c.name);
        assert_eq!(moment(due.resumed(&c.today, time).as_ref()), c.resumed, "{}：恢复", c.name);
        let Some(next) = next else { continue };
        assert_eq!(next.from.as_ref().map(|f| Moment::of(&f.date, f.time())), c.next_from, "{}：开始", c.name);
        let start = c.start.as_ref().map(|s| {
            let (date, time) = due.start_then(s.parts().0, s.parts().1, &next);
            Moment::of(&date, time.as_ref())
        });
        assert_eq!(start, c.next_start, "{}：可做时间", c.name);
    }
}

#[test]
fn rules_given_start_on_their_first_day_as_the_fixtures_say() {
    let cases: Vec<First> = serde_json::from_str(include_str!("../../../fixtures/first.json")).unwrap();
    for c in cases {
        assert_eq!(c.repeat.first_from(&c.date), c.first, "{}", c.name);
    }
}
