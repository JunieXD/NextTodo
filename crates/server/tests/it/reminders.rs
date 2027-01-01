//! The reminders the phones' apps fetch while they are not open (docs/reminders.md#在后台取最新的).

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::common::TestApp;

/// 2025-11-01 20:26:40 in Shanghai.
const NOW: i64 = 1_762_000_000_000;

#[tokio::test]
async fn the_app_fetches_its_reminders_and_digests_as_they_are_now_by_its_own_clock() {
    let t = TestApp::new();
    let alice = t.admin().await;
    t.ok(&alice, "mkdir", json!({ "path": "/工作" })).await;
    t.ok(
        &alice,
        "add",
        json!({ "title": "交周报", "folder": "/工作", "due": "2025-11-02 09:00", "remind": 0, "description": "带上**合同**" }),
    )
    .await;
    let fetch = async |telling: &str, digest: Option<&str>| {
        let asked = json!({ "zone": "Asia/Shanghai", "now": NOW, "telling": telling, "digest": digest });
        let got = t.call("POST", "/reminders", Some(&alice), Some(asked)).await;
        assert_eq!(got.status, StatusCode::OK, "{}", got.body);
        got.body
    };

    let got = fetch("described", Some("21:00")).await;
    // 09:00 and 21:00 in Shanghai are 01:00 and 13:00 UTC; what it says, as of the day it comes.
    let reminder = json!({ "task": got["reminders"][0]["task"], "at": 1_762_045_200_000_i64, "completable": true, "title": "交周报", "body": "今天 09:00 截止 · 工作", "note": "带上合同", "waiting": 0, "start": null });
    assert_eq!(got["reminders"], json!([reminder]));
    let listed = json!([{ "task": reminder["task"], "title": "交周报" }]);
    let days: Vec<_> = (2..=7).map(|day| json!({ "at": 1_762_088_400_000_i64 + (day - 2) * 86_400_000, "tasks": listed })).collect();
    assert_eq!(got["digest"], json!({ "hide": false, "list": days }));
    let seq = got["seq"].as_i64().unwrap();

    // On the list, it gets the digests while the daily summary plugin is on for it, though asking for them.
    let phone = uuid::Uuid::now_v7().to_string();
    let set = json!([{ "op": "device.set", "id": phone, "name": "Android", "app": "android", "kind": "phone", "locked": false }]);
    assert_eq!(t.mutate(&alice, set).await.status, StatusCode::OK);
    assert_eq!(fetch("brief", Some("21:00")).await["digest"]["list"], json!([]));
    let on = json!([{ "op": "plugin.enable", "plugin": "daily_summary", "on": [phone] }]);
    assert_eq!(t.mutate(&alice, on).await.status, StatusCode::OK);
    assert_eq!(fetch("brief", Some("21:00")).await["digest"]["list"].as_array().unwrap().len(), 6);

    // Hidden, they say no more than that something is due.
    let got = fetch("hidden", None).await;
    assert_eq!((&got["reminders"][0]["title"], &got["reminders"][0]["body"]), (&json!("有事项提醒"), &json!("")));
    assert_eq!(got["digest"], json!({ "hide": true, "list": [] }));

    // Done elsewhere, it is gone, as of the change after.
    t.ok(&alice, "done", json!({ "tasks": [1], "today": "2025-11-01" })).await;
    let got = fetch("brief", Some("21:00")).await;
    assert_eq!((&got["reminders"], &got["digest"]["list"]), (&json!([]), &json!([])));
    assert!(got["seq"].as_i64().unwrap() > seq);

    // The zone fixed since goes before the phone's: 09:00 in Tokyo is 00:00 UTC.
    t.ok(&alice, "add", json!({ "title": "晨会", "due": "2025-11-02 09:00", "remind": 0 })).await;
    let r = t.mutate(&alice, json!([{ "op": "prefs.set", "fixed_time_zone": "Asia/Tokyo" }])).await;
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(fetch("brief", None).await["reminders"][0]["at"], 1_762_041_600_000_i64);

    let asked = json!({ "zone": "Mars/Olympus", "now": NOW, "telling": "brief", "digest": null });
    let got = t.call("POST", "/reminders", Some(&alice), Some(asked)).await;
    assert_eq!((got.status, got.body["details"]["field"].as_str()), (StatusCode::BAD_REQUEST, Some("zone")));
}

#[tokio::test]
async fn a_reminder_seen_or_put_off_on_one_device_is_so_on_the_others_of_the_user_alone() {
    let t = TestApp::new();
    let alice = t.admin().await;
    let bob = t.user(&alice, "bob").await;
    t.ok(&alice, "mkdir", json!({ "path": "/家" })).await;
    t.ok(&alice, "add", json!({ "title": "交电费", "folder": "/家", "due": "2025-11-01 20:00", "remind": 0 })).await;
    t.ok(&alice, "share", json!({ "folder": "/家", "users": ["bob"] })).await;
    let task = t.snapshot(&alice).await["tasks"][0]["id"].clone();
    // 20:00 in Shanghai, a little before `NOW`.
    let at = NOW - 1_600_000;
    let handle = |until: Option<i64>| json!([{ "op": "reminder.handle", "task": task, "at": at, "until": until }]);
    let fetch = async || {
        let asked = json!({ "zone": "Asia/Shanghai", "now": NOW, "telling": "brief", "digest": null });
        t.call("POST", "/reminders", Some(&alice), Some(asked)).await.body["reminders"].clone()
    };

    // Put off, it says until when, to Alice alone.
    let since = t.snapshot(&bob).await["seq"].as_i64().unwrap();
    let until = at + 1_800_000;
    let r = t.mutate(&alice, handle(Some(until))).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let handled = json!({ "task": task, "at": at, "until": until });
    assert_eq!(t.snapshot(&alice).await["reminder_handles"], json!([handled]));
    assert_eq!((fetch().await[0]["at"].as_i64(), fetch().await[0]["until"].as_i64()), (Some(at), Some(until)));
    let changes = t.call("GET", &format!("/changes?since={since}"), Some(&bob), None).await.body;
    let effects = changes["changes"].as_array().unwrap().iter().flat_map(|c| c["effects"].as_array().unwrap().clone());
    assert_eq!(effects.filter(|e| e["kind"] == "reminder_handle").count(), 0);
    assert_eq!(t.snapshot(&bob).await["reminder_handles"], json!([]));

    // Seen, it is not reminded of again.
    assert_eq!(t.mutate(&alice, handle(None)).await.status, StatusCode::OK);
    assert_eq!(fetch().await, json!([]));

    // Put off to no later than it came, or on a task she doesn't see, it is turned down.
    let r = t.mutate(&alice, handle(Some(at))).await;
    assert_eq!((r.status, r.body["details"]["field"].as_str()), (StatusCode::BAD_REQUEST, Some("until")), "{}", r.body);
    let bobs = uuid::Uuid::now_v7().to_string();
    assert_eq!(t.mutate(&bob, json!([{ "op": "task.create", "id": bobs, "title": "Bob 的" }])).await.status, StatusCode::OK);
    let r = t.mutate(&alice, json!([{ "op": "reminder.handle", "task": bobs, "at": at }])).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);

    // Done, it counts no more, reopened as well.
    assert_eq!(t.mutate(&alice, handle(Some(until))).await.status, StatusCode::OK);
    for done in [true, false] {
        assert_eq!(t.mutate(&alice, json!([{ "op": "task.update", "id": task, "done": done }])).await.status, StatusCode::OK);
        assert_eq!(t.snapshot(&alice).await["reminder_handles"], json!([]));
    }
    // Handled as it was done, sent late: it has none to handle.
    t.mutate(&alice, json!([{ "op": "task.update", "id": task, "done": true }])).await;
    assert_eq!(t.mutate(&alice, handle(Some(until))).await.status, StatusCode::OK);
    t.mutate(&alice, json!([{ "op": "task.update", "id": task, "done": false }])).await;
    assert_eq!(t.snapshot(&alice).await["reminder_handles"], json!([]));

    // It goes with its task.
    assert_eq!(t.mutate(&alice, handle(Some(until))).await.status, StatusCode::OK);
    let r = t.mutate(&alice, json!([{ "op": "task.delete", "id": task }])).await;
    assert!(r.body["effects"].as_array().unwrap().iter().any(|e| e["kind"] == "reminder_handle" && e["after"].is_null()), "{}", r.body);
    assert_eq!(t.snapshot(&alice).await["reminder_handles"], json!([]));
}

#[tokio::test]
async fn a_reminder_handled_goes_out_of_sight_with_its_task_and_is_not_told_gone_after() {
    let t = TestApp::new();
    let alice = t.admin().await;
    let bob = t.user(&alice, "bob").await;
    t.ok(&alice, "mkdir", json!({ "path": "/家" })).await;
    t.ok(&alice, "mkdir", json!({ "path": "/私人" })).await;
    for title in ["交电费", "交水费", "交燃气费"] {
        t.ok(&alice, "add", json!({ "title": title, "folder": "/家", "due": "2025-11-01 20:00", "remind": 0 })).await;
    }
    t.ok(&alice, "share", json!({ "folder": "/家", "users": ["bob"] })).await;
    let snapshot = t.snapshot(&alice).await;
    let id = |list: &str, field: &str, value: &str| {
        snapshot[list].as_array().unwrap().iter().find(|x| x[field] == value).unwrap()["id"].as_str().unwrap().to_owned()
    };
    let (power, water, gas) = (id("tasks", "title", "交电费"), id("tasks", "title", "交水费"), id("tasks", "title", "交燃气费"));
    let private = id("folders", "name", "私人");
    let at = NOW - 1_600_000;
    for task in [&power, &water, &gas] {
        assert_eq!(t.mutate(&bob, json!([{ "op": "reminder.handle", "task": task, "at": at }])).await.status, StatusCode::OK);
    }

    // Bob's handle effects of what Alice does next.
    let handles = async |ops: Value| {
        let since = t.snapshot(&bob).await["seq"].as_i64().unwrap();
        assert_eq!(t.mutate(&alice, ops).await.status, StatusCode::OK);
        let changes = t.call("GET", &format!("/changes?since={since}"), Some(&bob), None).await.body;
        let effects = changes["changes"].as_array().unwrap().iter().flat_map(|c| c["effects"].as_array().unwrap().clone());
        effects.filter(|e| e["kind"] == "reminder_handle").map(|e| (e["before"].clone(), e["after"].clone())).collect::<Vec<_>>()
    };
    let moved = |task: &str| json!([{ "op": "task.update", "id": task, "folder_id": private }]);
    assert_eq!(handles(moved(&power)).await, [(json!({ "task": power, "at": at }), Value::Null)], "out of his sight");
    handles(moved(&water)).await;
    assert_eq!(handles(json!([{ "op": "task.delete", "id": power }])).await, [], "deleted out of his sight");
    assert_eq!(handles(json!([{ "op": "folder.delete", "id": private }])).await, [], "gone with a folder out of his sight");
    let done_away = json!([{ "op": "task.update", "id": gas, "folder_id": t.ok(&alice, "mkdir", json!({ "path": "/别处" })).await["data"]["id"], "done": true }]);
    assert_eq!(handles(done_away).await, [(json!({ "task": gas, "at": at }), Value::Null)], "done as it goes out of his sight");
}

#[tokio::test]
async fn a_reminder_handled_counts_no_more_once_a_time_of_its_repeating_task_is_done() {
    let t = TestApp::new();
    let alice = t.admin().await;
    t.ok(&alice, "add", json!({ "title": "背单词", "due": "2025-11-01 20:00", "repeat": "1d", "remind": ["0", "1d"] })).await;
    let task = t.snapshot(&alice).await["tasks"][0]["id"].clone();
    // 20:00 in Shanghai, a little before `NOW`, which the next time's reminder a day before is at too.
    let at = NOW - 1_600_000;
    let r = t.mutate(&alice, json!([{ "op": "reminder.handle", "task": task, "at": at, "until": NOW + 600_000 }])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let r = t.mutate(&alice, json!([{ "op": "task.update", "id": task, "done": true, "today": "2025-11-01" }])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(t.snapshot(&alice).await["tasks"][0]["due"]["date"], "2025-11-02");
    assert_eq!(t.snapshot(&alice).await["reminder_handles"], json!([]));
}

#[tokio::test]
async fn an_agent_has_the_user_reminded_later_once_or_no_more() {
    let t = TestApp::new();
    let alice = t.admin().await;
    // By her clock in Shanghai, eight hours ahead of the server's.
    let snooze = async |task: i64, until: Value| {
        t.tool(&alice, "snooze", json!({ "task": task, "until": until, "today": "2025-11-01", "time": "20:26" })).await
    };
    let show = async |task: i64| t.ok(&alice, "show", json!({ "task": task, "today": "2025-11-01", "time": "20:26" })).await;
    t.ok(&alice, "add", json!({ "title": "取快递" })).await;
    t.ok(&alice, "add", json!({ "title": "交电费", "due": "2025-11-01 20:00", "remind": 0 })).await;

    // Of one with no reminder of its own, in so long.
    let r = snooze(1, json!("30m")).await;
    assert_eq!((r.status, r.body["data"]["remind_later"].as_str()), (StatusCode::OK, Some("2025-11-01 20:56")), "{}", r.body);
    let shown = show(1).await;
    assert_eq!(shown["data"]["remind_later"], "2025-11-01 20:56");
    assert!(shown["text"].as_str().unwrap().contains("提醒：2025-11-01 20:56 提醒一次"), "{}", shown["text"]);
    let handles = t.snapshot(&alice).await["reminder_handles"].clone();
    assert_eq!(handles, json!([{ "task": handles[0]["task"], "at": NOW, "until": NOW + 30 * 60_000, "asked": true }]));

    // At a time of her clock, of one whose own reminder has come: that is seen with it.
    let r = snooze(2, json!("2025-11-02 09:00")).await;
    assert_eq!(r.body["data"]["remind_later"], "2025-11-02 09:00", "{}", r.body);
    let asked = json!({ "zone": "Asia/Shanghai", "now": NOW, "telling": "brief", "digest": null });
    let to_come = t.call("POST", "/reminders", Some(&alice), Some(asked)).await.body["reminders"].clone();
    let said = |i: usize| (to_come[i]["title"].clone(), to_come[i]["at"].as_i64().unwrap(), to_come[i]["body"].clone());
    assert_eq!(said(0), (json!("取快递"), NOW + 30 * 60_000, json!("")));
    assert_eq!(said(1), (json!("交电费"), 1_762_045_200_000, json!("昨天 20:00 截止")));
    assert_eq!(to_come.as_array().unwrap().len(), 2);

    // Called off, once.
    let r = snooze(1, Value::Null).await;
    assert_eq!((r.status, &r.body["data"]["remind_later"]), (StatusCode::OK, &Value::Null), "{}", r.body);
    assert_eq!(show(1).await["data"].get("remind_later"), None);
    assert_eq!(snooze(1, Value::Null).await.status, StatusCode::CONFLICT);

    // To no later than now, for longer than there are dates, at no time of day.
    for until in [json!(0), json!("2025-11-01 20:26"), json!(u32::MAX), json!("2025-11-02"), json!("明天")] {
        let r = snooze(1, until.clone()).await;
        assert_eq!((r.status, r.body["details"]["field"].as_str()), (StatusCode::BAD_REQUEST, Some("until")), "{until}: {}", r.body);
    }
    // Without her clock, or by one nowhere has.
    for clock in [json!({}), json!({ "today": "2025-11-01" }), json!({ "today": "2025-10-01", "time": "20:26" })] {
        let mut args = json!({ "task": 1, "until": "30m" });
        args.as_object_mut().unwrap().extend(clock.as_object().unwrap().clone());
        let r = t.tool(&alice, "snooze", args).await;
        assert_eq!((r.status, r.body["details"]["field"].as_str()), (StatusCode::BAD_REQUEST, Some("time")), "{}", r.body);
    }
    // Ended, it reminds of nothing.
    t.ok(&alice, "done", json!({ "tasks": [1] })).await;
    assert_eq!(snooze(1, json!("30m")).await.status, StatusCode::CONFLICT);
}
