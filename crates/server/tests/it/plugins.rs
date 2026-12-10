//! Plugins installed from a file: checked, installed, updated and removed, with the files of their
//! packages kept while in use.

use std::io::{Cursor, Write};

use crate::common::{TestApp, id};
use axum::http::StatusCode;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use nexttodo_server::attachments;
use serde_json::{Value, json};
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

const DAY: i64 = 24 * 3600 * 1000;

/// A package of Pomodoro at `version`.
pub(crate) fn package(version: &str) -> Vec<u8> {
    let manifest = json!({
        "name": { "zh": "番茄钟", "en": "Pomodoro" }, "description": { "zh": "专注 25 分钟" }, "author": { "name": "A" },
        "version": version, "api": "1.0", "categories": ["focus"], "icon": "icon.svg", "screens": ["phone"],
        "permissions": ["read"], "pages": [{ "id": "timer", "title": { "zh": "番茄钟" }, "icon": "icon.svg", "file": "timer.html" }]
    });
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, text) in [("plugin.json", manifest.to_string()), ("icon.svg", "<svg/>".into()), ("timer.html", "<p>25:00</p>".into())] {
        z.start_file(name, SimpleFileOptions::default()).unwrap();
        z.write_all(text.as_bytes()).unwrap();
    }
    z.finish().unwrap().into_inner()
}

/// Uploads `zip` and has it checked: what `plugin.install` takes, or what was wrong.
pub(crate) async fn check(t: &TestApp, s: &str, zip: &[u8]) -> (StatusCode, Value) {
    let uploaded = id();
    assert_eq!(t.upload(s, &uploaded, "application/zip", zip).await.status, StatusCode::OK);
    let r = t.call("POST", "/plugins/check", Some(s), Some(json!({ "file": uploaded }))).await;
    (r.status, r.body)
}

pub(crate) fn install(checked: &Value) -> Value {
    json!({ "op": "plugin.install", "plugin": checked["plugin"], "manifest": checked["manifest"], "file": checked["file"], "size": checked["size"] })
}

#[tokio::test]
async fn a_plugin_from_a_file_is_installed_updated_and_removed_with_its_package() {
    let t = TestApp::new();
    let s = t.admin().await;
    let bob = t.user(&s, "bob").await;
    let (status, v1) = check(&t, &s, &package("1.0.0")).await;
    assert_eq!(status, StatusCode::OK, "{v1}");
    assert_eq!(v1["plugin"], "file/pomodoro");

    // Another's package, or under another name, is not installed.
    assert_eq!(t.mutate(&bob, json!([install(&v1)])).await.status, StatusCode::NOT_FOUND);
    let named =
        json!({ "op": "plugin.install", "plugin": "file/tomato", "manifest": v1["manifest"], "file": v1["file"], "size": v1["size"] });
    assert_eq!(t.mutate(&s, json!([named])).await.status, StatusCode::BAD_REQUEST);

    assert_eq!(t.mutate(&s, json!([install(&v1)])).await.status, StatusCode::OK);
    let plugin = &t.snapshot(&s).await["plugins"][0];
    // Made for phones alone, it is on them.
    assert_eq!(
        (&plugin["id"], &plugin["on"], &plugin["package"]["manifest"]["version"]),
        (&json!("file/pomodoro"), &json!("phones"), &json!("1.0.0"))
    );
    let installed_at = plugin["package"]["installed_at"].clone();
    // Its package is in use: attached to nothing else, and not cleared.
    let task = id();
    t.mutate(&s, json!([{ "op": "task.create", "id": task, "title": "x" }])).await;
    let attach = json!({ "op": "attachment.add", "id": v1["file"], "name": "p.zip", "type": "application/zip", "size": v1["size"], "task_id": task });
    assert_eq!(t.mutate(&s, json!([attach])).await.status, StatusCode::CONFLICT);

    t.mutate(&s, json!([{ "op": "plugin.enable", "plugin": "file/pomodoro", "on": "all" }])).await;
    t.advance(DAY);
    let (_, v2) = check(&t, &s, &package("1.1.0")).await;
    assert_eq!(t.mutate(&s, json!([install(&v2)])).await.status, StatusCode::OK);
    let plugin = &t.snapshot(&s).await["plugins"][0];
    assert_eq!(
        (&plugin["on"], &plugin["package"]["manifest"]["version"]),
        (&json!("all"), &json!("1.1.0")),
        "an update stays where it was on"
    );
    assert_eq!(plugin["package"]["installed_at"], installed_at);
    assert_ne!(plugin["package"]["updated_at"], installed_at);

    let clear = |days: i64| {
        let (db, files, now) = (t.state.db.clone(), t.state.files.clone(), t.state.clock.now() + days * DAY);
        async move { db.call(move |c| attachments::clear(c, &files, now)).await.unwrap() }
    };
    clear(91).await;
    let file = |v: &Value| v["file"].as_str().unwrap().to_owned();
    assert_eq!(t.download(&s, &file(&v1)).await.0, StatusCode::NOT_FOUND, "the version updated from goes in time");
    assert_eq!(t.download(&s, &file(&v2)).await.0, StatusCode::OK);

    assert_eq!(t.mutate(&s, json!([{ "op": "plugin.remove", "plugin": "calendar" }])).await.status, StatusCode::BAD_REQUEST);
    assert_eq!(t.mutate(&s, json!([{ "op": "plugin.remove", "plugin": "file/pomodoro" }])).await.status, StatusCode::OK);
    assert_eq!(t.snapshot(&s).await["plugins"], json!([]));
    let r = t.mutate(&s, json!([{ "op": "plugin.enable", "plugin": "file/pomodoro", "on": "all" }])).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND);
    clear(182).await;
    assert_eq!(t.download(&s, &file(&v2)).await.0, StatusCode::NOT_FOUND);
    // Not changes to the todos: the history leaves them out.
    assert_eq!(t.ok(&s, "log", json!({})).await["data"].as_array().unwrap().len(), 1, "the task alone");
}

#[tokio::test]
async fn a_package_that_cannot_be_installed_is_turned_down_saying_why() {
    let t = TestApp::new();
    let s = t.admin().await;
    let (status, body) = check(&t, &s, b"not a zip").await;
    assert_eq!((status, &body["details"]["field"]), (StatusCode::BAD_REQUEST, &json!("file")));
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    z.start_file("README.md", SimpleFileOptions::default()).unwrap();
    let (status, body) = check(&t, &s, &z.finish().unwrap().into_inner()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body["message"].as_str().unwrap().contains("plugin.json"), "{body}");
}

#[tokio::test]
async fn agents_install_list_turn_on_and_uninstall_plugins() {
    let t = TestApp::new();
    let s = t.admin().await;
    let r = t.ok(&s, "install", json!({ "data": BASE64.encode(package("1.0.0")) })).await;
    let text = r["text"].as_str().unwrap();
    assert!(text.contains("番茄钟 1.0.0（file/pomodoro）：所有手机") && text.contains("权限：读取你的事项、文件夹和共享"), "{text}");

    let r = t.ok(&s, "plugins", json!({})).await;
    assert!(r["text"].as_str().unwrap().contains("番茄钟 1.0.0（file/pomodoro）"), "{}", r["text"]);
    assert_eq!(r["data"].as_array().unwrap().last().unwrap()["permissions"], json!(["read"]));

    t.ok(&s, "enable", json!({ "plugin": "Pomodoro", "on": "none" })).await;
    assert_eq!(t.snapshot(&s).await["plugins"][0]["on"], "none");
    let r = t.ok(&s, "uninstall", json!({ "plugin": "番茄钟" })).await;
    assert!(r["text"].as_str().unwrap().contains("已删除插件：番茄钟 1.0.0（file/pomodoro）"), "{}", r["text"]);
    assert_eq!(t.tool(&s, "uninstall", json!({ "plugin": "lunar" })).await.status, StatusCode::BAD_REQUEST);
}
