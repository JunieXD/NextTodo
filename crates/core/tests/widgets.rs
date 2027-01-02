//! What the phones' widgets say of the lists they keep (docs/android/widgets.md).

use nexttodo_core::widgets::says;
use serde_json::{Value, json};

/// What a widget shown `show` says of `list` at 18:05 on Wednesday 2026-12-02, with what `more` the phone asks.
fn said(show: Value, more: Value, list: &Value, written: Option<&Value>) -> Value {
    let mut ask = json!({ "show": show, "today": "2026-12-02", "time": "18:05", "language": "zh", "most": 40 });
    ask.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    let written = written.map(Value::to_string);
    serde_json::from_str(&says(&ask.to_string(), &list.to_string(), written.as_deref()).unwrap()).unwrap()
}

/// A task in a list, with what `more` it has.
fn task(id: &str, more: Value) -> Value {
    let mut task = json!({ "id": id, "title": format!("做 {id}"), "folder": "/", "due": null, "completions": null, "status": "ready" });
    task.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    task
}

fn due(date: &str, time: &str) -> Value {
    if time.is_empty() { json!({ "date": date }) } else { json!({ "date": date, "time": time }) }
}

/// With a span from `date` at `time`.
fn from(due: Value, date: &str, time: &str) -> Value {
    let mut due = due;
    due["from"] = self::due(date, time);
    due
}

fn of<'a>(rows: &'a Value, key: &str) -> Vec<&'a Value> {
    rows.as_array().unwrap().iter().map(|row| &row[key]).collect()
}

mod next {
    use super::*;

    /// As it says it, its rows taken out of the one group it has, should it have any.
    fn next(more: Value, list: Value) -> Value {
        let mut said = said(json!("next"), more, &list, None);
        said["rows"] = said["groups"].get(0).map_or(json!([]), |g| g["rows"].clone());
        said
    }

    /// What is said of when a task is due: whole, short, and in what colour.
    fn when(more: Value, task: Value) -> [String; 3] {
        let said = next(more, json!({ "tasks": [task] }));
        let row = &said["rows"][0];
        [&row["due"]["text"], &row["due"]["short"], &row["tone"]].map(|v| v.as_str().unwrap_or_default().to_owned())
    }

    #[test]
    fn a_deadline_is_written_by_how_far_off_it_is() {
        let of = |due: Value| when(json!({}), task("a", json!({ "due": due })));
        assert_eq!(of(due("2026-12-02", "18:30")), ["今天 18:30", "18:30", "today"]);
        assert_eq!(of(due("2026-12-02", "18:05")), ["今天 18:05", "18:05", "overdue"]);
        assert_eq!(of(due("2026-12-02", "")), ["今天", "今天", "today"]);
        assert_eq!(of(due("2026-12-01", "")), ["昨天", "昨天", "overdue"]);
        assert_eq!(of(due("2026-12-03", "09:00")), ["明天 09:00", "明天", "later"]);
        assert_eq!(of(due("2026-12-06", "09:00")), ["周日 09:00", "周日", "later"]);
        assert_eq!(of(due("2026-12-07", "09:00")), ["12月7日 09:00", "12月7日", "later"]);
        assert_eq!(of(due("2027-03-15", "")), ["2027年3月15日", "2027年3月15日", "later"]);
    }

    #[test]
    fn a_span_is_written_from_its_start() {
        let of = |due: Value| when(json!({}), task("a", json!({ "due": due })));
        assert_eq!(of(from(due("2026-12-02", "20:30"), "2026-12-02", "18:00")), ["今天 18:00–20:30", "18:00–20:30", "today"]);
        assert_eq!(of(from(due("2026-12-03", "02:00"), "2026-12-02", "22:00")), ["今天 22:00–明天 02:00", "明天", "later"]);
        assert_eq!(of(from(due("2026-12-24", ""), "2026-12-20", "")), ["12月20日–24日", "12月24日", "later"]);
        assert_eq!(of(from(due("2027-01-05", "18:00"), "2026-12-20", "14:00"))[0], "12月20日 14:00–2027年1月5日 18:00");
        assert_eq!(of(from(due("2026-12-24", "18:00"), "2026-12-20", "14:00"))[0], "12月20日 14:00–24日 18:00");
    }

    #[test]
    fn the_days_left_are_counted_of_all_or_of_those_with_a_tag() {
        let far = |more: Value, tags: Value| when(more, task("a", json!({ "due": due("2026-12-22", "09:00"), "tags": tags })))[0].clone();
        let tagged = json!({ "countdown": { "all": false, "tags": ["考试"] } });
        assert_eq!(far(json!({ "countdown": { "all": true } }), json!([])), "剩余 20 天");
        assert_eq!([far(tagged.clone(), json!(["考试"])), far(tagged, json!(["作业"]))], ["剩余 20 天", "12月22日 09:00"]);
        let all = json!({ "countdown": { "all": true } });
        assert_eq!(when(all.clone(), task("a", json!({ "due": due("2026-11-29", "") }))), ["逾期 3 天", "逾期 3 天", "overdue"]);
        assert_eq!(when(all, task("a", json!({ "due": due("2026-12-03", "09:00") })))[0], "明天 09:00");
    }

    #[test]
    fn what_the_task_after_it_needs_is_said_where_it_has_no_deadline_or_a_later_one() {
        let by = json!({ "date": "2026-12-02", "time": "18:00", "from": true });
        assert_eq!(when(json!({}), task("a", json!({ "due_by": by }))), ["后续 今天 18:00", "后续 18:00", "overdue"]);
        // A span of dates is begun as its first day does.
        assert_eq!(when(json!({}), task("a", json!({ "due_by": { "date": "2026-12-02", "from": true } })))[2], "overdue");
        assert_eq!(when(json!({}), task("a", json!({ "due_by": { "date": "2026-12-02" } })))[2], "today");
        assert_eq!(when(json!({}), task("a", json!({ "due_by": due("2026-12-03", "09:00") }))), ["后续 明天 09:00", "后续 明天", "later"]);
        let both = json!([task("a", json!({ "due": due("2026-12-09", ""), "due_by": by })), task("b", json!({ "due_by": by }))]);
        assert_eq!(of(&next(json!({}), json!({ "tasks": both }))["rows"], "late"), [&json!("晚于后续"), &Value::Null]);
    }

    #[test]
    fn done_for_today_it_says_so_and_goes_till_the_day_it_is_back() {
        let daily = |due: &str, back: Value| {
            task(
                "a",
                json!({ "due": { "date": due, "repeat": { "every": 1 } }, "completions": { "count": 3, "last": "2026-12-02" }, "back_on": back }),
            )
        };
        let said = next(json!({}), json!({ "tasks": [daily("2026-12-03", Value::Null)] }));
        assert_eq!(
            (&said["rows"][0]["also"], &said["rows"][0]["faint"], &said["rows"][0]["occurrence"]),
            (&json!("今天已完成"), &json!(true), &json!({ "due": "2026-12-03", "completions": 3 }))
        );
        // Caught up with till today, today's is to do.
        assert_eq!(next(json!({}), json!({ "tasks": [daily("2026-12-02", Value::Null)] }))["rows"][0]["also"], Value::Null);
        let resting = next(json!({}), json!({ "tasks": [daily("2026-12-03", json!("2026-12-03"))] }));
        assert_eq!((&resting["rows"], &resting["until"]), (&json!([]), &json!("2026-12-03T00:00")));
        let back = next(json!({ "today": "2026-12-03" }), json!({ "tasks": [daily("2026-12-03", json!("2026-12-03"))] }));
        assert_eq!(of(&back["rows"], "id"), ["a"]);
    }

    #[test]
    fn the_servers_answer_is_put_together_as_the_page_hands_it_over() {
        let t = |id: &str| task(id, json!({}));
        let answer = json!({
            "tasks": [t("a"), t("b")], "total": 5,
            "resting": [{ "id": "r", "title": "", "folder": "/", "back_on": "2026-12-02", "index": 1 }],
            "waiting": [task("w", json!({ "status": "waiting" })), task("p", json!({ "status": "paused", "due": due("2026-12-01", "") }))], "waiting_total": 3,
        });
        let said = next(json!({}), answer.clone());
        assert_eq!(of(&said["rows"], "id"), ["a", "r", "b", "w", "p"]);
        assert_eq!(of(&said["rows"], "circle"), ["tick", "tick", "tick", "dashed", "dashed"]);
        assert_eq!(of(&said["rows"], "faint"), [false, false, false, true, true]);
        // Paused, it has no deadline to make.
        assert_eq!((&said["rows"][4]["due"], &said["rows"][4]["tone"]), (&Value::Null, &json!("later")));
        assert_eq!((&said["more"], &said["more_text"]), (&json!(4), &json!("另有 4 项")));
        assert_eq!(next(json!({ "most": 2 }), answer)["more"], 7);
    }

    #[test]
    fn it_shows_what_is_in_a_folder_and_not_in_others() {
        let at = |id: &str, folder: &str| task(id, json!({ "folder": folder }));
        let list = json!({ "tasks": [at("a", "/学习"), at("b", "/学习/论文"), at("c", "/学习组"), at("d", "/")], "total": 9 });
        let ids = |more: Value| {
            let said = next(more, list.clone());
            (
                of(&said["rows"], "id").into_iter().map(|v| v.as_str().unwrap().to_owned()).collect::<String>(),
                said["more"].as_u64().unwrap(),
            )
        };
        assert_eq!(ids(json!({})), ("abcd".into(), 5));
        // Which folders the others are in isn't known.
        assert_eq!(ids(json!({ "within": { "path": "/学习" } })), ("ab".into(), 0));
        assert_eq!(ids(json!({ "within": { "path": "/学习", "direct": true } })), ("a".into(), 0));
        assert_eq!(ids(json!({ "without": ["/学习"] })).0, "cd");
        assert_eq!(of(&next(json!({}), list)["rows"], "folder"), [&json!("学习"), &json!("学习 / 论文"), &json!("学习组"), &Value::Null]);
    }

    #[test]
    fn told_how_many_there_are_of_what_it_shows_it_counts_those_the_list_lacks() {
        let at = |id: &str, folder: &str| task(id, json!({ "folder": folder }));
        // As the iPhone keeps them: the first of each folder's.
        let list = json!({ "tasks": [at("a", "/学习"), at("b", "/学习/书单"), at("c", "/生活"), at("d", "/学习")] });
        let more = |ask: Value| next(ask, list.clone())["more"].as_u64().unwrap();
        assert_eq!(more(json!({ "without": ["/学习/书单"], "total": 62 })), 59);
        assert_eq!(more(json!({ "within": { "path": "/学习" }, "without": ["/学习/书单"], "total": 12 })), 10);
        // With those it has no room for; and not those done on the phone since.
        assert_eq!(more(json!({ "within": { "path": "/学习/书单" }, "total": 70, "most": 0 })), 70);
        assert_eq!(more(json!({ "within": { "path": "/学习/书单" }, "total": 70, "done": { "b": null } })), 69);
    }

    #[test]
    fn those_back_tomorrow_are_counted_as_they_are_back_however_many_the_list_lacks() {
        let back = json!({ "due": { "date": "2026-12-03", "repeat": {} }, "completions": { "count": 2, "last": "2026-12-02" }, "back_on": "2026-12-03" });
        let list = json!({ "tasks": [task("a", back.clone()), task("b", json!({})), task("c", back)], "total": 5 });
        let shown = |ask: Value| {
            let said = next(ask, list.clone());
            (said["rows"].as_array().unwrap().len(), said["more"].as_u64().unwrap())
        };
        // By the total the list has, and by what the iPhone keeps of it.
        assert_eq!([shown(json!({})), shown(json!({ "today": "2026-12-03" }))], [(1, 2), (3, 2)]);
        assert_eq!([shown(json!({ "total": 5 })), shown(json!({ "today": "2026-12-03", "total": 5 }))], [(1, 2), (3, 2)]);
    }

    #[test]
    fn a_cards_own_rows_come_before_its_tasks_one_tapped_turned_till_the_plugin_says() {
        let rows = json!([
            { "id": "water", "title": "喝水", "value": "3/8", "text": "连续 12 天", "done": false, "open": "today" },
            { "id": "run", "title": "跑步", "done": true },
            { "id": "note", "title": "今天下雨" },
        ]);
        let list = json!({ "rows": rows, "tasks": [task("a", json!({ "waiting": true }))] });
        let shown = |more: Value| {
            let said = next(more, list.clone());
            said["groups"][0]["rows"].as_array().unwrap().iter().map(|r| json!([r["id"], r["circle"], r["faint"]])).collect::<Vec<_>>()
        };
        let task = json!(["a", "dashed", true]);
        assert_eq!(
            shown(json!({})),
            [json!(["water", "tick", false]), json!(["run", "ticked", true]), json!(["note", "none", false]), task.clone()]
        );
        let tapped = json!({ "ticked": [{ "task": "water" }, { "task": "run" }] });
        assert_eq!(shown(tapped)[..2], [json!(["water", "ticked", false]), json!(["run", "tick", true])]);
        let water = next(json!({}), list.clone())["groups"][0]["rows"][0].clone();
        assert_eq!(
            (&water["step"], &water["due"]["text"], &water["card"]),
            (&json!("3/8"), &json!("连续 12 天"), &json!({ "page": "today", "done": false }))
        );
        assert_eq!(
            next(json!({}), json!({ "rows": rows, "tasks": [] }))["groups"][0]["rows"][1]["card"],
            json!({ "done": true }),
            "the plugin itself"
        );
    }

    #[test]
    fn what_was_done_on_the_phone_is_hidden_from_a_list_of_before() {
        let list = json!({ "tasks": [task("a", json!({})), task("b", json!({ "due": { "date": "2026-12-02", "repeat": {} }, "completions": { "count": 2, "last": "2026-12-01" } }))] });
        let ids = |more: Value| {
            of(&next(more, list.clone())["rows"], "id").into_iter().map(|v| v.as_str().unwrap().to_owned()).collect::<String>()
        };
        assert_eq!(ids(json!({ "seq": 5, "done": { "a": 6 } })), "b");
        assert_eq!(ids(json!({ "seq": 6, "done": { "a": 6 } })), "ab");
        assert_eq!(ids(json!({ "seq": 6, "done": { "a": null } })), "b");
        assert_eq!(ids(json!({ "seq": 5, "done": { "b 2026-12-02 2": 6 } })), "a");
        // The time after is another; done at no time in particular, all of them are.
        assert_eq!(ids(json!({ "seq": 5, "done": { "b 2026-12-01 1": 6 } })), "ab");
        assert_eq!(ids(json!({ "seq": 5, "done": { "b": 6 } })), "a");
        let ticked = |ticked: Value| {
            let said = next(json!({ "seq": 5, "done": { "a": 6 }, "ticked": ticked }), list.clone());
            of(&said["rows"], "ticked").into_iter().map(|t| t == true).collect::<Vec<_>>()
        };
        let b = |due: &str, completions: u32| json!({ "task": "b", "occurrence": { "due": due, "completions": completions } });
        assert_eq!(ticked(json!([{ "task": "a" }, b("2026-12-01", 1)])), [true, false]);
        assert_eq!(ticked(json!([b("2026-12-02", 2)])), [true]);
    }

    #[test]
    fn it_holds_until_something_falls_due_or_midnight_or_for_good() {
        let until = |tasks: Value| next(json!({}), json!({ "tasks": tasks }))["until"].clone();
        assert_eq!(until(json!([task("a", json!({}))])), Value::Null);
        assert_eq!(until(json!([task("a", json!({ "due": due("2026-12-09", "") }))])), "2026-12-03T00:00");
        assert_eq!(
            until(json!([
                task("a", json!({ "due": due("2026-12-02", "20:00") })),
                task("b", json!({ "due_by": due("2026-12-02", "19:00") }))
            ])),
            "2026-12-02T19:00"
        );
        assert_eq!(until(json!([task("a", json!({ "due": due("2026-12-02", "17:00") }))])), "2026-12-03T00:00");
    }

    #[test]
    fn in_english_it_is_written_as_english_has_it() {
        let en = |due: Value| when(json!({ "language": "en" }), task("a", json!({ "due": due })));
        assert_eq!(en(due("2026-12-02", "18:30"))[0], "Today 18:30");
        assert_eq!(en(from(due("2026-12-24", ""), "2026-12-20", ""))[0], "Dec 20–24");
        assert_eq!(when(json!({ "language": "en" }), task("a", json!({ "due_by": due("2026-12-03", "") })))[0], "Follow-up tomorrow");
    }
}

mod calendar {
    use super::*;

    /// On a day's list, a time a repeating task is due later.
    fn later(id: &str, date: &str) -> Value {
        task(id, json!({ "due": { "date": "2026-12-02", "time": "09:00", "repeat": {} }, "later": true, "later_due": date }))
    }

    fn day(date: &str, tasks: Value, done: Value) -> Value {
        json!({ "date": date, "tasks": tasks, "done": done })
    }

    fn agenda(overdue: Value, days: Value) -> Value {
        json!({ "overdue": overdue, "days": days })
    }

    /// The groups of a list: each's title and its tasks, with when each is due.
    fn groups(list: &Value) -> Vec<(String, Vec<String>)> {
        let row = |r: &Value| format!("{} {}", r["id"].as_str().unwrap(), r["due"]["text"].as_str().unwrap_or("-"));
        list["groups"]
            .as_array()
            .unwrap()
            .iter()
            .map(|g| (g["title"].as_str().unwrap().into(), g["rows"].as_array().unwrap().iter().map(row).collect()))
            .collect()
    }

    fn group(title: &str, rows: &[&str]) -> (String, Vec<String>) {
        (title.into(), rows.iter().map(|&r| r.into()).collect())
    }

    #[test]
    fn the_agenda_has_the_days_from_today_after_what_is_overdue() {
        let on = |id: &str, date: &str, time: &str| task(id, json!({ "due": due(date, time) }));
        let list = agenda(
            json!([on("old", "2026-10-01", "08:00")]),
            json!([
                day("2026-12-01", json!([on("yesterday", "2026-12-01", ""), later("gone", "2026-12-01")]), json!([])),
                day(
                    "2026-12-02",
                    json!([on("a", "2026-12-02", "18:00"), on("b", "2026-12-02", "")]),
                    json!([on("ended", "2026-12-02", "")])
                ),
                day("2026-12-03", json!([on("c", "2026-12-03", "09:00")]), json!([])),
                day("2026-12-08", json!([later("d", "2026-12-08")]), json!([])),
                day("2026-12-09", json!([on("past the 7th", "2026-12-09", "")]), json!([])),
            ]),
        );
        let said = said(json!("agenda"), json!({}), &list, None);
        assert_eq!(
            groups(&said),
            [
                group("已逾期", &["old 10月1日 08:00", "yesterday 昨天"]),
                group("今天", &["a 18:00", "b -"]),
                group("明天", &["c 09:00"]),
                group("周二 12月8日", &["d 09:00"]),
            ]
        );
        assert_eq!(of(&said["groups"], "overdue"), [true, false, false, false]);
        let rows = &said["groups"][3]["rows"][0];
        assert_eq!((&rows["also"], &rows["circle"], &rows["occurrence"]), (&json!("之后的一次"), &json!("dashed"), &Value::Null));
        assert_eq!(said["until"], "2026-12-03T00:00");
        let most = super::said(json!("agenda"), json!({ "most": 3 }), &list, None);
        assert_eq!((groups(&most).len(), &most["more"], &most["more_text"]), (2, &json!(3), &json!("另有 3 项")));
        let none = super::said(json!("agenda"), json!({}), &agenda(json!([]), json!([])), None);
        assert_eq!((&none["groups"], &none["nothing"]), (&json!([]), &json!("这 7 天内无截止的事项")));
    }

    #[test]
    fn past_midnight_or_with_the_clock_turned_back_what_is_kept_is_listed_anew() {
        let on = |id: &str, date: &str| task(id, json!({ "due": due(date, "") }));
        let list = agenda(
            json!([on("old", "2026-12-01")]),
            json!([
                day("2026-12-02", json!([on("a", "2026-12-02"), later("b", "2026-12-02")]), json!([])),
                day("2026-12-03", json!([on("c", "2026-12-03")]), json!([])),
            ]),
        );
        let at = |today: &str| groups(&said(json!("agenda"), json!({ "today": today }), &list, None));
        assert_eq!(at("2026-12-03"), [group("已逾期", &["old 12月1日", "a 昨天"]), group("今天", &["c -"])]);
        assert_eq!(at("2026-12-01"), [group("今天", &["old -"]), group("明天", &["a -", "b 09:00"]), group("周四 12月3日", &["c -"])]);
        // `b`, a later time, says the same once it is past.
        assert_eq!(said(json!("agenda"), json!({ "time": "08:00" }), &list, None)["until"], "2026-12-03T00:00");
    }

    #[test]
    fn a_span_is_on_each_day_it_covers_and_overdue_once() {
        let span = |due: Value| task("s", json!({ "due": due }));
        let night = span(from(due("2026-12-03", "02:00"), "2026-12-02", "22:00"));
        let list = agenda(json!([]), json!([day("2026-12-02", json!([night]), json!([])), day("2026-12-03", json!([night]), json!([]))]));
        let said_ = said(json!("agenda"), json!({}), &list, None);
        assert_eq!(groups(&said_), [group("今天", &["s 今天 22:00–明天 02:00"]), group("明天", &["s 今天 22:00–明天 02:00"])]);
        assert_eq!(of(&said_["groups"], "rows").iter().map(|r| &r[0]["due"]["short"]).collect::<Vec<_>>(), ["22:00–", "–02:00"]);
        // On a day between, all of it; under way since yesterday, it isn't overdue.
        let days = |dates: &[&str], task: &Value| agenda(json!([]), dates.iter().map(|d| day(d, json!([task]), json!([]))).collect());
        let long = span(from(due("2026-12-04", "18:00"), "2026-12-01", "14:00"));
        let said_ = said(json!("agenda"), json!({}), &days(&["2026-12-01", "2026-12-02", "2026-12-04"], &long), None);
        let text = "s 昨天 14:00–周五 18:00";
        assert_eq!(groups(&said_), [group("今天", &[text]), group("周五 12月4日", &[text])]);
        assert_eq!(of(&said_["groups"], "rows").iter().map(|r| &r[0]["due"]["short"]).collect::<Vec<_>>(), ["全天", "–18:00"]);
        let over = span(from(due("2026-12-01", "20:00"), "2026-11-29", "10:00"));
        assert_eq!(
            groups(&said(json!("agenda"), json!({}), &days(&["2026-11-29", "2026-11-30", "2026-12-01"], &over), None)),
            [group("已逾期", &["s 11月29日 10:00–昨天 20:00"])]
        );
        // A later time has its own.
        let mut again = later("s", "2026-12-08");
        again["later_from"] = due("2026-12-08", "08:00");
        assert_eq!(
            groups(&said(json!("agenda"), json!({}), &days(&["2026-12-08"], &again), None)),
            [group("周二 12月8日", &["s 08:00–09:00"])]
        );
        let within = span(from(due("2026-12-02", "15:00"), "2026-12-02", "14:00"));
        let list = agenda(json!([]), json!([day("2026-12-02", json!([within]), json!([]))]));
        let row = &said(json!("agenda"), json!({}), &list, None)["groups"][0]["rows"][0];
        assert_eq!((&row["due"]["text"], &row["due"]["short"], &row["tone"]), (&json!("14:00–15:00"), &json!("14:00"), &json!("overdue")));
    }

    #[test]
    fn a_week_has_its_days_and_the_list_of_those_asked_for() {
        let on = |id: &str, date: &str, more: Value| {
            let mut t = task(id, json!({ "due": due(date, "") }));
            t.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            t
        };
        let list = agenda(
            json!([on("old", "2026-10-01", json!({}))]),
            json!([
                day(
                    "2026-11-30",
                    json!([on("open", "2026-11-30", json!({ "folder": "/家" })), later("x", "2026-11-30")]),
                    json!([on("ended", "2026-11-30", json!({}))])
                ),
                day(
                    "2026-12-02",
                    json!([
                        on("a", "2026-12-02", json!({ "status": "waiting" })),
                        on("b", "2026-12-02", json!({ "mine": false, "editable": false }))
                    ]),
                    json!([])
                ),
            ]),
        );
        let written =
            json!({ "from": "2026-11-30", "week_start": "monday", "days": [{ "text": "廿一" }, { "text": "廿二", "holiday": "off" }] });
        let show =
            json!({ "days": { "whole": true, "by": 0, "days": 7, "lists": ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-04"] } });
        let said = said(show, json!({}), &list, Some(&written));
        assert_eq!(of(&said["days"], "weekday"), ["一", "二", "今", "四", "五", "六", "日"]);
        assert_eq!(of(&said["days"], "number"), [30, 1, 2, 3, 4, 5, 6]);
        assert_eq!((&said["days"][1]["holiday"], &said["days"][2]["today"]), (&json!("off"), &json!(true)));
        assert_eq!(said["days"][0]["dots"], json!([{ "path": "/家", "mine": true, "overdue": true }]));
        assert_eq!(groups(&said["lists"]["2026-11-30"]), [group("周一 11月30日", &["open -"])]);
        assert_eq!(
            groups(&said["lists"]["2026-12-02"]),
            [group("已逾期", &["old 10月1日", "open 11月30日"]), group("今天", &["a -", "b -"])]
        );
        assert_eq!(
            (&said["lists"]["2026-12-04"]["title"], &said["lists"]["2026-12-04"]["nothing"]),
            (&json!("周五 12月4日"), &json!("这天无截止的事项"))
        );
        assert_eq!(said["lists"]["2026-12-01"]["nothing"], "这天无未完成的事项");
        let rows = &said["lists"]["2026-12-02"]["groups"][1]["rows"];
        assert_eq!((of(rows, "circle"), of(rows, "mine")), (vec![&json!("dashed"), &json!("view")], vec![&json!(true), &json!(false)]));
    }

    #[test]
    fn in_english_days_are_named_as_english_has_them() {
        let on = |id: &str, date: &str| task(id, json!({ "due": due(date, "") }));
        let days = ["2026-12-02", "2026-12-03", "2026-12-06"].map(|d| day(d, json!([on(d, d)]), json!([])));
        let list = agenda(json!([on("old", "2026-12-01")]), json!(days));
        let said = |show: Value| said(show, json!({ "language": "en" }), &list, Some(&json!({ "week_start": "sunday" })));
        assert_eq!(of(&said(json!("agenda"))["groups"], "title"), ["Overdue", "Today", "Tomorrow", "Sun, Dec 6"]);
        assert_eq!(
            of(&said(json!({ "hours": { "whole": true, "by": 0 } }))["days"], "weekday"),
            ["Sun", "Mon", "Tue", "Today", "Thu", "Fri", "Sat"]
        );
        assert_eq!(said(json!({ "hours": { "whole": true, "by": 0 } }))["rows"][0]["text"], "All day");
        let month = said(json!({ "month": { "by": 0, "lists": [] } }));
        assert_eq!((&month["title"], &month["overdue"]), (&json!("Dec"), &json!("1 overdue")));
    }

    #[test]
    fn what_a_widget_is_set_not_to_show_is_left_out() {
        let list = agenda(
            json!([]),
            json!([day(
                "2026-12-03",
                json!([later("a", "2026-12-03"), task("b", json!({ "due": due("2026-12-03", ""), "folder": "/家" }))]),
                json!([])
            )]),
        );
        assert_eq!(groups(&said(json!("agenda"), json!({ "no_later": true }), &list, None)), [group("明天", &["b -"])]);
        assert_eq!(groups(&said(json!("agenda"), json!({ "within": { "path": "/家" } }), &list, None)), [group("明天", &["b -"])]);
        // Done on the phone, the time due now goes, the later ones stay.
        let daily = task("a", json!({ "due": { "date": "2026-12-02", "time": "09:00", "repeat": {} } }));
        let list = agenda(
            json!([]),
            json!([day("2026-12-02", json!([daily]), json!([])), day("2026-12-03", json!([later("a", "2026-12-03")]), json!([]))]),
        );
        assert_eq!(
            groups(&said(json!("agenda"), json!({ "seq": 1, "done": { "a 2026-12-02 0": null } }), &list, None)),
            [group("明天", &["a 09:00"])]
        );
    }

    #[test]
    fn the_hours_go_from_those_shown_to_as_early_and_late_as_anything_is() {
        let at = |id: &str, due: Value, more: Value| {
            let mut t = task(id, json!({ "due": due, "folder": "/家" }));
            t.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            t
        };
        let night = at("night", from(due("2026-12-03", "01:30"), "2026-12-02", "22:30"), json!({}));
        let midnight = at("midnight", from(due("2026-12-03", "00:00"), "2026-12-02", "21:00"), json!({}));
        let days = at("days", from(due("2026-12-03", "00:00"), "2026-11-30", "09:30"), json!({}));
        let list = agenda(
            json!([]),
            json!([
                day(
                    "2026-12-02",
                    json!([
                        at("a", due("2026-12-02", "10:30"), json!({})),
                        night,
                        midnight,
                        days,
                        at("c", due("2026-12-02", "20:10"), json!({ "mine": false, "status": "waiting" })),
                        at("d", due("2026-12-02", "20:20"), json!({ "mine": false })),
                        at("whole", due("2026-12-02", ""), json!({})),
                        at("b", due("2026-12-02", "10:00"), json!({ "mine": false }))
                    ]),
                    json!([])
                ),
                day(
                    "2026-12-03",
                    json!([night, midnight, days, at("long", from(due("2026-12-04", "12:00"), "2026-12-03", "12:00"), json!({}))]),
                    json!([])
                ),
            ]),
        );
        let said = said(json!({ "hours": { "whole": false, "by": 0 } }), json!({}), &list, Some(&json!({ "hours": [9, 12] })));
        let rows = said["rows"].as_array().unwrap();
        assert_eq!(rows.iter().map(|r| r["text"].as_str().unwrap()).collect::<Vec<_>>()[..3], ["全天", "0:00", "1:00"]);
        assert_eq!(
            (&rows.last().unwrap()["text"], rows.iter().filter(|r| r["now"] == true).map(|r| &r["text"]).collect::<Vec<_>>()),
            (&json!("23:00"), vec![&json!("18:00")])
        );
        let cells = |hour: u64, day: usize| &rows.iter().find(|r| r["hour"] == hour).unwrap()["cells"][day];
        assert_eq!(
            rows[0]["cells"].as_array().unwrap()[..3].iter().map(|c| &c["text"]).collect::<Vec<_>>(),
            [&json!("2 项"), &json!("做 long"), &Value::Null]
        );
        assert_eq!(cells(10, 0), &json!({ "text": "2 项", "mine": true, "state": "overdue" }));
        assert_eq!(cells(20, 0), &json!({ "text": "2 项", "mine": false, "state": "ready" }));
        assert_eq!(cells(21, 0), &json!({ "id": "midnight", "text": "做 midnight", "path": "/家", "mine": true, "state": "ready" }));
        // Over at midnight, one is on no hour of the day after, nor on all of it.
        assert_eq!(
            [cells(22, 0), cells(23, 0), cells(0, 1), cells(1, 1)].map(|c| c["text"].as_str().unwrap()),
            ["2 项", "2 项", "做 night", "做 night"]
        );
        assert_eq!(cells(2, 1), &Value::Null);
        // Of eight, a dot for three.
        assert_eq!(of(&said["days"][0]["dots"], "overdue"), [true, true, false]);
        assert_eq!(said["until"], "2026-12-02T19:00");
        // As late as it is now; in another week, no hour is.
        let list = agenda(json!([]), json!([day("2026-12-03", json!([midnight]), json!([]))]));
        let hours = |by: i32, more: Value| {
            super::said(json!({ "hours": { "whole": false, "by": by } }), more, &list, Some(&json!({ "hours": [9, 12] })))
        };
        let (this, other) = (hours(0, json!({})), hours(1, json!({})));
        let ends = |said: &Value| [said["rows"][0]["text"].clone(), said["rows"].as_array().unwrap().last().unwrap()["text"].clone()];
        assert_eq!([ends(&this), ends(&other)], [["9:00", "18:00"], ["9:00", "11:00"]]);
        assert_eq!(of(&other["rows"], "now"), [false; 3]);
        assert_eq!(hours(0, json!({ "time": "23:30" }))["until"], "2026-12-03T00:00");
    }

    fn month(by: i32, more: Value, list: &Value, written: &Value) -> Value {
        said(json!({ "month": { "by": by, "lists": [] } }), more, list, Some(written))
    }

    #[test]
    fn a_month_has_the_weeks_it_is_in() {
        let none = agenda(json!([]), json!([]));
        let weeks = |by: i32, start: &str| {
            let said = month(by, json!({}), &none, &json!({ "week_start": start }));
            let weeks = said["weeks"].as_array().unwrap();
            (
                weeks.len(),
                weeks[0]["days"][0]["date"].as_str().unwrap().to_owned(),
                weeks.last().unwrap()["days"][6]["date"].as_str().unwrap().to_owned(),
            )
        };
        assert_eq!(weeks(0, "monday"), (5, "2026-11-30".into(), "2027-01-03".into()));
        assert_eq!(weeks(1, "sunday"), (6, "2026-12-27".into(), "2027-02-06".into()));
        assert_eq!(weeks(2, "monday"), (4, "2027-02-01".into(), "2027-02-28".into()));
        let said = month(1, json!({}), &none, &json!({ "week_start": "sunday" }));
        assert_eq!((&said["title"], &said["weekdays"]), (&json!("1月"), &json!(["日", "一", "二", "三", "四", "五", "六"])));
        assert_eq!(of(&said["weeks"][0]["days"], "in_month"), [false, false, false, false, false, true, true]);
    }

    #[test]
    fn tasks_over_several_days_are_bars_each_in_the_first_lane_free() {
        let span = |id: &str, first: &str, last: &str| task(id, json!({ "due": from(due(last, ""), first, "") }));
        let (a, b, c, d) = (
            span("a", "2026-12-01", "2026-12-03"),
            span("b", "2026-12-02", "2026-12-09"),
            span("c", "2026-12-04", "2026-12-05"),
            span("d", "2026-12-02", "2026-12-04"),
        );
        // Due at midnight, it is over the day before.
        let e = task("e", json!({ "due": from(due("2026-12-05", "00:00"), "2026-12-03", "20:00") }));
        let one = task("one", json!({ "due": from(due("2026-12-06", "00:00"), "2026-12-05", "20:00") }));
        let mut again = task("f", json!({ "due": from(due("2026-12-16", ""), "2026-12-15", "") }));
        let f = again.clone();
        (again["later"], again["later_due"], again["later_from"]) = (json!(true), json!("2026-12-23"), due("2026-12-22", ""));
        let days = json!([
            day("2026-12-01", json!([a]), json!([])),
            day("2026-12-02", json!([a, d, b]), json!([])),
            day("2026-12-03", json!([a, b, d, e]), json!([])),
            day("2026-12-04", json!([b, c, d, e]), json!([])),
            day("2026-12-05", json!([c, b, e, one]), json!([])),
            day("2026-12-06", json!([b, one]), json!([])),
            day("2026-12-07", json!([b]), json!([])),
            day("2026-12-15", json!([f]), json!([])),
            day("2026-12-16", json!([f]), json!([])),
            day("2026-12-22", json!([again]), json!([])),
        ]);
        let said = month(0, json!({}), &agenda(json!([]), days), &json!({ "week_start": "monday" }));
        let bars = |w: usize| {
            let of = |b: &Value| {
                let (starts, ends) = (if b["starts"] == true { "[" } else { "" }, if b["ends"] == true { "]" } else { "" });
                format!("{}{} {}-{} {starts}{ends}", b["id"].as_str().unwrap(), b["lane"], b["a"], b["b"])
            };
            said["weeks"][w]["bars"].as_array().unwrap().iter().map(of).collect::<Vec<_>>()
        };
        assert_eq!(bars(0), ["a0 1-3 []", "b1 2-6 [", "d2 2-4 []", "e3 3-4 []", "c0 4-5 []"]);
        assert_eq!([bars(1), bars(2), bars(3)], [["b0 0-2 ]"], ["f0 1-2 []"], ["f0 1-2 []"]]);
        let titles = |i: usize| {
            said["weeks"][0]["days"][i]["titles"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| format!("{}{}", t["id"].as_str().unwrap(), if t["across"] == true { "-" } else { "" }))
                .collect::<Vec<_>>()
        };
        // `one`, on its day alone, and not on the day it ends at the start of.
        assert_eq!([titles(5), titles(6)], [vec!["one", "c-", "b-"], vec!["b-"]]);
        assert_eq!(said["weeks"][0]["days"][5]["all"], json!({ "text": "3 项", "mine": true, "state": "ready" }));
    }

    #[test]
    fn a_day_of_the_month_has_what_is_due_and_what_ended_and_a_note() {
        let on = |id: &str, more: Value| {
            let mut t = task(id, json!({ "due": due("2026-12-02", "") }));
            t.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            t
        };
        let given_up = on("x", json!({ "status": "dropped", "tags": ["考试"] }));
        let mut again = later("l", "2026-12-05");
        again["tags"] = json!(["生日"]);
        let days = json!([
            day(
                "2026-12-02",
                json!([
                    on("b", json!({})),
                    on("a", json!({ "due": due("2026-12-02", "09:00") })),
                    on("s", json!({ "due": from(due("2026-12-02", "18:00"), "2026-12-02", "08:00") }))
                ]),
                json!([
                    given_up,
                    on("y", json!({ "done_on": "2026-12-02", "due": from(due("2026-12-05", "00:00"), "2026-12-03", "22:00") }))
                ])
            ),
            day(
                "2026-12-04",
                json!([]),
                json!([on("z", json!({ "due": due("2026-12-04", ""), "status": "done", "tags": ["生日", "考试"] }))])
            ),
            day("2026-12-05", json!([again]), json!([])),
        ]);
        let mut list = agenda(json!([]), days);
        list["plugin_marks"] = json!([{ "date": "2026-12-02", "plugin": "o/r", "text": "跑步", "color": "warn" }, { "date": "2026-12-04", "plugin": "o/r", "text": "跑步", "color": "warn" }]);
        let written = json!({ "from": "2026-11-30", "week_start": "monday", "marks": ["考试", "生日"],
            "days": [{ "text": "廿一" }, { "text": "廿二" }, { "text": "补假", "name": "元旦补假", "note": true, "holiday": "off" }, { "text": "下元节", "note": true }, { "text": "廿五" }] });
        let said = month(0, json!({}), &list, &written);
        let days = &said["weeks"][0]["days"];
        assert_eq!(
            days[2]["titles"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| (t["id"].as_str().unwrap(), t["state"].as_str().unwrap()))
                .collect::<Vec<_>>(),
            [("s", "overdue"), ("a", "overdue"), ("b", "ready"), ("y", "done"), ("x", "done")]
        );
        // The time of `y` done was that day's alone, whatever the span of the next.
        assert_eq!(said["weeks"][0]["bars"], json!([]));
        assert_eq!(
            (&days[2]["note"], &days[2]["holiday"]),
            (&json!({ "text": "跑步", "say": "跑步 元旦补假", "color": "warn", "festive": false }), &json!("off"))
        );
        assert_eq!(days[3]["note"], json!({ "text": "下元节", "say": "下元节", "festive": true }));
        assert_eq!(days[4]["note"], json!({ "text": "考试", "say": "考试 廿五", "tag": "考试", "festive": false }));
        assert_eq!(
            days[2]["dots"],
            json!([{ "path": "/", "mine": true, "overdue": true }, { "path": "/", "mine": true, "overdue": true }, { "path": "/", "mine": true, "overdue": false }])
        );
        assert_eq!(
            (&days[4]["all"], &days[5]["note"]["tag"], &days[5]["titles"][0]["state"]),
            (&Value::Null, &json!("生日"), &json!("later"))
        );
        // Of what it is set not to show, nothing is said.
        let without = |more: Value| {
            let said = month(0, more, &list, &written);
            let days = said["weeks"][0]["days"].as_array().unwrap().clone();
            days.into_iter().skip(2).map(|d| (of(&d["titles"], "id").len(), d["note"]["tag"].clone())).take(4).collect::<Vec<_>>()
        };
        let (none, exam, birthday) = (Value::Null, json!("考试"), json!("生日"));
        assert_eq!(without(json!({ "no_ended": true })), [(3, none.clone()), (0, none.clone()), (0, none.clone()), (1, birthday)]);
        assert_eq!(without(json!({ "no_later": true })), [(5, none.clone()), (0, none.clone()), (1, exam), (0, none.clone())]);
        assert_eq!(without(json!({ "within": { "path": "/家" } })), [(0, none.clone()), (0, none.clone()), (0, none.clone()), (0, none)]);
        assert_eq!(
            (&said["overdue"], &month(0, json!({ "today": "2026-12-03" }), &list, &written)["overdue"]),
            (&Value::Null, &json!("逾期 3"))
        );
    }

    #[test]
    fn the_phone_asks_for_the_weeks_of_last_month_to_those_of_the_month_after_next() {
        let span =
            |today: &str, start: &str| said(json!("span"), json!({ "today": today }), &json!({}), Some(&json!({ "week_start": start })));
        assert_eq!(span("2026-12-02", "monday"), json!({ "from": "2026-10-26", "days": 140 }));
        assert_eq!(span("2026-12-31", "sunday"), json!({ "from": "2026-11-01", "days": 133 }));
        assert_eq!(span("2027-01-31", "monday")["from"], "2026-11-30");
    }
}
