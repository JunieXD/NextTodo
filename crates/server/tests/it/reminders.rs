//! The reminders the Android app fetches before it shows one (docs/android/reminders.md#弹出前先取最新的).

use axum::http::StatusCode;
use serde_json::json;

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

    let asked = json!({ "zone": "Mars/Olympus", "now": NOW, "telling": "brief", "digest": null });
    let got = t.call("POST", "/reminders", Some(&alice), Some(asked)).await;
    assert_eq!((got.status, got.body["details"]["field"].as_str()), (StatusCode::BAD_REQUEST, Some("zone")));
}
