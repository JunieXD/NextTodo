//! Plugins installed from a file or from GitHub: checked, installed, updated and removed, with the files of
//! their packages kept while in use.

use std::io::{Cursor, Write};
use std::sync::{Arc, Mutex};

use crate::common::{TestApp, id};
use axum::Router;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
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

/// Pomodoro installed for `s`: its generation.
async fn installed(t: &TestApp, s: &str) -> Value {
    let (_, checked) = check(t, s, &package("1.0.0")).await;
    assert_eq!(t.mutate(s, json!([install(&checked)])).await.status, StatusCode::OK);
    checked["file"].clone()
}

fn set(generation: &Value, key: &str, value: Value) -> Value {
    json!({ "op": "plugin.set", "plugin": "file/pomodoro", "generation": generation, "key": key, "value": value })
}

#[tokio::test]
async fn a_plugin_keeps_its_data_as_of_its_generation_up_to_a_megabyte() {
    let t = TestApp::new();
    let s = t.admin().await;
    let bob = t.user(&s, "bob").await;
    assert_eq!(t.mutate(&s, json!([set(&json!(id()), "k", json!(1))])).await.status, StatusCode::NOT_FOUND, "not installed");
    let generation = installed(&t, &s).await;

    let r = t.mutate(&s, json!([set(&generation, "week", json!({ "done": [1, 2] })), set(&generation, "count", json!(3))])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let data = |snap: &Value| {
        snap["plugin_data"]
            .as_array()
            .unwrap()
            .iter()
            .map(|d| (d["key"].as_str().unwrap().to_owned(), d["value"].clone()))
            .collect::<Vec<_>>()
    };
    assert_eq!(data(&t.snapshot(&s).await), [("count".to_owned(), json!(3)), ("week".to_owned(), json!({ "done": [1, 2] }))]);
    assert_eq!(t.snapshot(&bob).await["plugin_data"], json!([]), "the user's alone");
    t.mutate(&s, json!([set(&generation, "count", Value::Null)])).await;
    assert_eq!(data(&t.snapshot(&s).await).len(), 1, "null takes it away");

    // Written for other data, as after it was installed again: refused.
    assert_eq!(t.mutate(&s, json!([set(&json!(id()), "count", json!(4))])).await.status, StatusCode::CONFLICT);
    let big = "x".repeat(600_000);
    assert_eq!(t.mutate(&s, json!([set(&generation, "a", json!(big))])).await.status, StatusCode::OK);
    let r = t.mutate(&s, json!([set(&generation, "b", json!(big))])).await;
    assert_eq!((r.status, r.body["message"].as_str()), (StatusCode::BAD_REQUEST, Some("插件的数据不能超过 1 MB")));
    assert_eq!(t.mutate(&s, json!([set(&generation, "a", json!(big))])).await.status, StatusCode::OK, "in place of itself");
    // Not changes to the todos: the history leaves them out.
    assert_eq!(t.ok(&s, "log", json!({})).await["data"], json!([]));
}

#[tokio::test]
async fn badges_go_on_tasks_the_user_sees_and_with_them() {
    let t = TestApp::new();
    let s = t.admin().await;
    let bob = t.user(&s, "bob").await;
    let generation = installed(&t, &s).await;
    let (mine, theirs) = (id(), id());
    t.mutate(&s, json!([{ "op": "task.create", "id": mine, "title": "写" }])).await;
    t.mutate(&bob, json!([{ "op": "task.create", "id": theirs, "title": "Bob 的" }])).await;
    let badge = |task: &str, badge: Value| json!({ "op": "plugin.badge", "plugin": "file/pomodoro", "generation": generation, "task": task, "badge": badge });

    let r = t.mutate(&s, json!([badge(&mine, json!({ "text": "🍅 3", "color": "primary" }))])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    assert_eq!(
        t.snapshot(&s).await["plugin_badges"],
        json!([{ "plugin": "file/pomodoro", "task": mine, "text": "🍅 3", "color": "primary" }])
    );
    assert_eq!(t.mutate(&s, json!([badge(&theirs, json!({ "text": "x", "color": "warn" }))])).await.status, StatusCode::NOT_FOUND);
    assert_eq!(
        t.mutate(&s, json!([badge(&mine, json!({ "text": "九个字的小标签啊啊", "color": "warn" }))])).await.status,
        StatusCode::BAD_REQUEST
    );

    t.mutate(&s, json!([badge(&mine, Value::Null)])).await;
    assert_eq!(t.snapshot(&s).await["plugin_badges"], json!([]));
    t.mutate(&s, json!([badge(&mine, json!({ "text": "1", "color": "neutral" }))])).await;
    let r = t.mutate(&s, json!([{ "op": "task.delete", "id": mine }])).await;
    assert!(r.body["effects"].as_array().unwrap().iter().any(|e| e["kind"] == "plugin_badge" && e["after"].is_null()), "{}", r.body);
    assert_eq!(t.snapshot(&s).await["plugin_badges"], json!([]));
}

#[tokio::test]
async fn a_member_badges_what_they_see_and_the_badge_comes_and_goes_with_it() {
    let t = TestApp::new();
    let alice = t.admin().await;
    let bob = t.user(&alice, "bob").await;
    let (home, private, sub, task) = (id(), id(), id(), id());
    let r = t
        .mutate(
            &alice,
            json!([
                { "op": "folder.create", "id": home, "name": "装修" },
                { "op": "folder.create", "id": private, "name": "私人" },
                { "op": "folder.create", "id": sub, "name": "水电", "parent_id": private },
                { "op": "task.create", "id": task, "title": "量尺寸", "folder_id": home },
            ]),
        )
        .await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    t.ok(&alice, "share", json!({ "folder": "/装修", "users": ["bob"], "view": true })).await;
    let generation = installed(&t, &bob).await;
    let badge = json!({ "plugin": "file/pomodoro", "task": task, "text": "3", "color": "primary" });
    let op = json!({ "op": "plugin.badge", "plugin": "file/pomodoro", "generation": generation, "task": task, "badge": { "text": "3", "color": "primary" } });
    let r = t.mutate(&bob, json!([op])).await;
    assert_eq!(r.status, StatusCode::OK, "only viewing it, his own badge: {}", r.body);

    // Bob's badge effects of what Alice does next.
    let badges = async |ops: Value| {
        let since = t.snapshot(&bob).await["seq"].as_i64().unwrap();
        assert_eq!(t.mutate(&alice, ops).await.status, StatusCode::OK);
        let changes = t.call("GET", &format!("/changes?since={since}"), Some(&bob), None).await.body;
        let effects = changes["changes"].as_array().unwrap().iter().flat_map(|c| c["effects"].as_array().unwrap().clone());
        effects.filter(|e| e["kind"] == "plugin_badge").map(|e| (e["before"].clone(), e["after"].clone())).collect::<Vec<_>>()
    };
    let moved = |to: &str| json!([{ "op": "task.update", "id": task, "folder_id": to }]);
    assert_eq!(badges(moved(&private)).await, [(badge.clone(), Value::Null)], "out of his sight");
    assert_eq!(badges(moved(&home)).await, [(Value::Null, badge.clone())], "back in it");
    badges(moved(&sub)).await;
    let carried = json!([{ "op": "folder.update", "id": sub, "parent_id": home }]);
    assert_eq!(badges(carried).await, [(Value::Null, badge.clone())], "with its folder");
    assert_eq!(t.snapshot(&bob).await["plugin_badges"], json!([badge]));
    assert_eq!(badges(json!([{ "op": "folder.delete", "id": home }])).await, [(badge, Value::Null)], "gone with its folder");
    assert_eq!(t.snapshot(&bob).await["plugin_badges"], json!([]));
}

#[tokio::test]
async fn a_plugins_changes_say_so_and_are_found_by_it() {
    let t = TestApp::new();
    let s = t.admin().await;
    installed(&t, &s).await;
    let made = json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "番茄" }], "plugin": "file/pomodoro" });
    let r = t.call("POST", "/mutations", Some(&s), Some(made)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    t.mutate(&s, json!([{ "op": "task.create", "id": id(), "title": "自己加的" }])).await;

    let changes = t.call("GET", "/changes?since=0", Some(&s), None).await.body;
    let by: Vec<Value> = changes["changes"].as_array().unwrap().iter().rev().take(2).map(|c| c["plugin"].clone()).collect();
    assert_eq!(by, [Value::Null, json!("file/pomodoro")]);
    let log = t.ok(&s, "log", json!({})).await;
    assert_eq!(
        (&log["data"][1]["source"], &log["data"][1]["plugin"]),
        (&json!("插件“番茄钟”"), &json!("file/pomodoro")),
        "{}",
        log["text"]
    );
    let only = t.ok(&s, "log", json!({ "plugin": "file/pomodoro" })).await;
    assert_eq!(only["data"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn removing_a_plugin_takes_its_badges_and_its_data_unless_kept() {
    let t = TestApp::new();
    let s = t.admin().await;
    let generation = installed(&t, &s).await;
    let task = id();
    t.mutate(&s, json!([{ "op": "task.create", "id": task, "title": "写" }])).await;
    let badge = json!({ "op": "plugin.badge", "plugin": "file/pomodoro", "generation": generation, "task": task, "badge": { "text": "1", "color": "primary" } });
    t.mutate(&s, json!([set(&generation, "count", json!(3)), badge])).await;

    let r = t.mutate(&s, json!([{ "op": "plugin.remove", "plugin": "file/pomodoro", "keep_data": true }])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let snap = t.snapshot(&s).await;
    assert_eq!(
        (snap["plugins"].as_array().unwrap().len(), snap["plugin_data"].as_array().unwrap().len(), &snap["plugin_badges"]),
        (0, 1, &json!([]))
    );
    let listed = t.ok(&s, "plugins", json!({})).await;
    assert!(listed["text"].as_str().unwrap().contains("已删除、留着数据的插件：file/pomodoro"), "{}", listed["text"]);

    // Installed again, it goes on with its data, as other data: what was written for the one before is refused.
    let again = installed(&t, &s).await;
    assert_eq!(t.snapshot(&s).await["plugin_data"][0]["value"], 3);
    assert_eq!(t.mutate(&s, json!([set(&generation, "count", json!(4))])).await.status, StatusCode::CONFLICT);
    assert_eq!(t.mutate(&s, json!([set(&again, "count", json!(4))])).await.status, StatusCode::OK);
    t.mutate(&s, json!([{ "op": "plugin.remove", "plugin": "file/pomodoro" }])).await;
    assert_eq!(t.snapshot(&s).await["plugin_data"], json!([]));
}

#[tokio::test]
async fn agents_read_and_write_a_plugins_data() {
    let t = TestApp::new();
    let s = t.admin().await;
    installed(&t, &s).await;
    let r = t.ok(&s, "plugin_set", json!({ "plugin": "番茄钟", "key": "goal", "value": { "daily": 8 } })).await;
    assert!(r["text"].as_str().unwrap().contains("已保存插件的数据：goal"), "{}", r["text"]);
    let r = t.ok(&s, "plugin_data", json!({ "plugin": "Pomodoro" })).await;
    assert_eq!(r["data"], json!({ "plugin": "file/pomodoro", "data": { "goal": { "daily": 8 } } }));
    let r = t.ok(&s, "uninstall", json!({ "plugin": "番茄钟", "keep_data": true })).await;
    assert!(!r["text"].as_str().unwrap().contains("已删除插件的数据"), "{}", r["text"]);
    assert_eq!(t.ok(&s, "plugin_data", json!({ "plugin": "file/pomodoro" })).await["data"]["data"]["goal"]["daily"], 8);
    let r = t.ok(&s, "uninstall", json!({ "plugin": "file/pomodoro" })).await;
    assert!(r["text"].as_str().unwrap().contains("已删除插件的数据 1 项"), "{}", r["text"]);
}

/// The latest release of the stand-in for GitHub's repository `juniexd/pomodoro`: its tag and the package
/// attached, if any.
type Latest = Arc<Mutex<(String, Option<Vec<u8>>)>>;

/// A stand-in for GitHub's API, at the address it gives: `juniexd/pomodoro` and the community list.
async fn github(latest: Latest) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new()
        .route("/repos/juniexd/pomodoro/releases/latest", get(release))
        .route("/assets/1", get(asset))
        .route(
            "/repos/juniexd/pomodoro",
            get(|| async {
                axum::Json(json!({ "stargazers_count": 12, "homepage": "javascript:alert(1)", "license": { "spdx_id": "MIT" } }))
            }),
        )
        .route(
            "/repos/JunieXD/nexttodo-plugins/contents/plugins.json",
            get(|| async {
                json!({ "plugins": [
                { "id": "juniexd/pomodoro", "name": { "zh": "番茄钟" }, "description": { "zh": "专注 25 分钟" }, "author": { "name": "A" },
                  "categories": ["focus"], "screens": ["phone"], "added": "2026-12-01" },
                { "id": "juniexd/later", "name": { "zh": "以后的" }, "description": { "zh": "新写法" }, "author": { "name": "B" },
                  "categories": ["someday"], "screens": ["phone"], "added": "2026-12-02" }
            ] })
                .to_string()
            }),
        )
        .with_state((latest, base.clone()));
    nexttodo_server::spawn(axum::serve(listener, app).into_future());
    base
}

async fn release(State((latest, base)): State<(Latest, String)>) -> Response {
    let (tag, zip) = latest.lock().unwrap().clone();
    let assets: Vec<Value> =
        zip.iter().map(|z| json!({ "name": "plugin.zip", "url": format!("{base}/assets/1"), "size": z.len() })).collect();
    axum::Json(json!({ "tag_name": tag, "published_at": "2026-12-01T08:00:00Z", "body": "修好了计时", "assets": assets })).into_response()
}

async fn asset(State((latest, _)): State<(Latest, String)>, headers: HeaderMap) -> Response {
    if headers.get(header::ACCEPT).is_none_or(|a| a != "application/octet-stream") {
        return StatusCode::NOT_ACCEPTABLE.into_response();
    }
    latest.lock().unwrap().1.clone().map_or(StatusCode::NOT_FOUND.into_response(), IntoResponse::into_response)
}

async fn from_github(t: &TestApp, s: &str, repo: &str) -> (StatusCode, Value) {
    let r = t.call("POST", "/plugins/check", Some(s), Some(json!({ "repo": repo }))).await;
    (r.status, r.body)
}

#[tokio::test]
async fn a_plugin_from_github_is_installed_as_its_repository_with_its_release() {
    let latest: Latest = Arc::new(Mutex::new(("v1.0.0".into(), Some(package("1.0.0")))));
    let t = TestApp::with_github(&github(latest.clone()).await);
    let s = t.admin().await;
    let (status, v1) = from_github(&t, &s, "https://github.com/JunieXD/Pomodoro").await;
    assert_eq!(status, StatusCode::OK, "{v1}");
    assert_eq!(
        (&v1["plugin"], &v1["release"]),
        (&json!("juniexd/pomodoro"), &json!({ "published_at": 1_796_112_000_000_i64, "notes": "修好了计时" }))
    );

    // A package uploaded is not one from GitHub, whatever it is called.
    let (_, uploaded) = check(&t, &s, &package("1.0.0")).await;
    let posing = json!({ "op": "plugin.install", "plugin": "juniexd/pomodoro", "manifest": uploaded["manifest"], "file": uploaded["file"], "size": uploaded["size"] });
    let r = t.mutate(&s, json!([posing])).await;
    assert_eq!((r.status, &r.body["details"]["field"]), (StatusCode::BAD_REQUEST, &json!("file")), "{}", r.body);

    assert_eq!(t.mutate(&s, json!([install(&v1)])).await.status, StatusCode::OK);
    let package_ = &t.snapshot(&s).await["plugins"][0]["package"];
    assert_eq!((&package_["manifest"]["version"], &package_["release"]["notes"]), (&json!("1.0.0"), &json!("修好了计时")));

    // A release whose plugin.json says another version, or without a package, is turned down.
    *latest.lock().unwrap() = ("v1.1.0".into(), Some(package("1.0.0")));
    let (status, body) = from_github(&t, &s, "juniexd/pomodoro").await;
    assert_eq!((status, &body["details"]["field"]), (StatusCode::BAD_REQUEST, &json!("repo")), "{body}");
    *latest.lock().unwrap() = ("1.1.0".into(), None);
    assert_eq!(from_github(&t, &s, "juniexd/pomodoro").await.0, StatusCode::BAD_REQUEST);
    assert_eq!(from_github(&t, &s, "juniexd/none").await.0, StatusCode::NOT_FOUND);

    // Agents install from GitHub too: the newer release here.
    *latest.lock().unwrap() = ("1.1.0".into(), Some(package("1.1.0")));
    let request = id();
    let r = t.ok(&s, "install", json!({ "repo": "juniexd/pomodoro", "request_id": request })).await;
    assert!(r["text"].as_str().unwrap().contains("番茄钟 1.1.0（juniexd/pomodoro）"), "{}", r["text"]);
    // Sent again, it is answered as it was, whatever GitHub has now.
    *latest.lock().unwrap() = ("1.2.0".into(), None);
    assert_eq!(t.ok(&s, "install", json!({ "repo": "juniexd/pomodoro", "request_id": request })).await["text"], r["text"]);
    assert_eq!(t.tool(&s, "install", json!({})).await.status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn the_community_list_and_a_repository_are_read_from_github() {
    let t = TestApp::with_github(&github(Arc::new(Mutex::new(("v1.0.0".into(), None)))).await);
    let s = t.admin().await;
    let r = t.call("GET", "/plugins/listed", Some(&s), None).await;
    // The one written as a later list has it is left out.
    let ids: Vec<&Value> = r.body["plugins"].as_array().unwrap().iter().map(|p| &p["id"]).collect();
    assert_eq!(ids, [&json!("juniexd/pomodoro")], "{}", r.body);
    let r = t.call("GET", "/plugins/repository?plugin=juniexd/pomodoro", Some(&s), None).await;
    // Not a web address, the homepage is left out.
    assert_eq!(r.body, json!({ "stars": 12, "license": "MIT" }));
}
