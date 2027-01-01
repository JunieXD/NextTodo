//! Folders and tasks as files, and such files added to one's data (docs/design/folder-file.md). What a file has is as
//! `fixtures/folder-file.json` says; the page is checked against the same (apps/web/src/folder-file.test.ts).

use std::collections::{HashMap, HashSet};

use crate::common::{Reply, TestApp, id};
use crate::transfer::entries;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use serde::Deserialize;
use serde_json::{Map, Value, json};

/// Names stand for ids: of a folder its name, of a task its title, of an attachment its name.
#[derive(Deserialize)]
struct Fixture {
    given: Value,
    exports: Vec<Export>,
    refused: Vec<Refused>,
}

#[derive(Deserialize)]
struct Export {
    name: String,
    folder: Option<String>,
    #[serde(default)]
    tasks: Vec<String>,
    /// What the folder of the tasks is called.
    r#as: Option<String>,
    #[serde(default)]
    keep_done: bool,
    ops: Value,
}

#[derive(Deserialize)]
struct Refused {
    name: String,
    ops: Value,
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!("../../../../fixtures/folder-file.json")).unwrap()
}

/// The fields of operations that have ids.
const IDS: [&str; 6] = ["id", "folder_id", "parent_id", "task_id", "before", "after"];

/// `ops` with the ids `names` has in place of names, and in what descriptions refer to, or the other way round.
fn renamed(ops: &Value, names: &HashMap<String, String>) -> Value {
    let swap = |s: &str| names.get(s).cloned().unwrap_or_else(|| s.to_owned());
    let of = |(key, value): (&String, &Value)| {
        let value = match (key.as_str(), value) {
            (key, Value::String(s)) if IDS.contains(&key) => swap(s).into(),
            ("description", Value::String(s)) => {
                names.iter().fold(s.clone(), |s, (from, to)| s.replace(&format!("attachment:{from})"), &format!("attachment:{to})"))).into()
            }
            _ => value.clone(),
        };
        (key.clone(), value)
    };
    ops.as_array().unwrap().iter().map(|op| Value::Object(op.as_object().unwrap().iter().map(of).collect())).collect()
}

/// What each thing `ops` make is called, by its id.
fn called(ops: &Value) -> HashMap<String, String> {
    let named = |op: &Value| Some((op["id"].as_str()?.to_owned(), op["name"].as_str().or(op["title"].as_str())?.to_owned()));
    ops.as_array().unwrap().iter().filter_map(named).collect()
}

/// An id for each thing `ops` name, in the order they come.
fn ids(ops: &Value) -> HashMap<String, String> {
    let mut ids = HashMap::new();
    for name in ops.as_array().unwrap().iter().flat_map(|op| IDS.iter().filter_map(|key| op[key].as_str())) {
        ids.entry(name.to_owned()).or_insert_with(id);
    }
    ids
}

/// A file as `GET /export/folder` gives it: what it is called, its `folder.json`, and its attachments' files by their ids.
struct Saved {
    called: String,
    json: Value,
    files: Vec<(String, Vec<u8>)>,
}

async fn export(t: &TestApp, secret: &str, query: &str) -> Saved {
    let req = Request::builder().uri(format!("/api/v1/export/folder?{query}")).header(header::AUTHORIZATION, format!("Bearer {secret}"));
    let (status, headers, bytes) = t.raw(req, Body::empty()).await;
    assert_eq!(status, StatusCode::OK, "{query}: {}", String::from_utf8_lossy(&bytes));
    let mut entries = entries(&bytes).into_iter();
    let (first, json) = entries.next().unwrap();
    assert_eq!(first, "folder.json");
    Saved {
        called: headers[header::CONTENT_DISPOSITION].to_str().unwrap().to_owned(),
        json: serde_json::from_slice(&json).unwrap(),
        files: entries.map(|(name, bytes)| (name.strip_prefix("files/").unwrap().to_owned(), bytes)).collect(),
    }
}

/// Adds `saved` to the data of who has `secret`, as change `change`.
async fn import(t: &TestApp, secret: &str, change: &str, saved: &Saved) -> Reply {
    let mut files = Map::new();
    for (old, bytes) in &saved.files {
        let op = saved.json["ops"].as_array().unwrap().iter().find(|op| op["op"] == "attachment.add" && op["id"] == **old).unwrap();
        let new = id();
        assert_eq!(t.upload(secret, &new, op["type"].as_str().unwrap(), bytes).await.status, StatusCode::OK);
        files.insert(old.clone(), new.into());
    }
    let body = json!({ "id": change, "file": saved.json, "files": files, "today": "2025-11-01" });
    t.call("POST", "/import/folder", Some(secret), Some(body)).await
}

/// Percent-encoded, as a query has it.
fn encoded(s: &str) -> String {
    s.bytes().map(|b| format!("%{b:02X}")).collect()
}

#[tokio::test]
async fn what_a_file_has_and_an_import_of_it_makes_it_again() {
    let f = fixture();
    let t = TestApp::new();
    let alice = t.admin().await;
    let names = ids(&f.given);
    for op in f.given.as_array().unwrap().iter().filter(|op| op["op"] == "attachment.add") {
        t.upload(&alice, &names[op["id"].as_str().unwrap()], op["type"].as_str().unwrap(), b"12345").await;
    }
    let r = t.mutate(&alice, renamed(&f.given, &names)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let snapshot = t.snapshot(&alice).await;
    let number = |title: &str| snapshot["tasks"].as_array().unwrap().iter().find(|t| t["title"] == title).unwrap()["number"].to_string();
    for (i, e) in f.exports.iter().enumerate() {
        let what = match (&e.folder, &e.r#as) {
            (Some(path), None) => format!("folder={}", encoded(&format!("/{path}"))),
            (None, Some(name)) => {
                format!("tasks={}&name={}", e.tasks.iter().map(|t| number(t)).collect::<Vec<_>>().join(","), encoded(name))
            }
            _ => unreachable!("one of the two"),
        };
        let saved = export(&t, &alice, &format!("{what}&keep_done={}", e.keep_done)).await;
        let root = e.folder.as_ref().or(e.r#as.as_ref()).unwrap();
        assert_eq!(saved.called, format!("attachment; filename*=UTF-8''{}.nexttodo", encoded(root)), "{}", e.name);
        assert_eq!(saved.json["format"], 1, "{}", e.name);
        let ops = &saved.json["ops"];
        assert_eq!(renamed(ops, &called(ops)), e.ops, "{}", e.name);
        assert!(saved.files.iter().all(|(_, bytes)| bytes == b"12345"), "{}", e.name);

        // To someone else, who saves it in turn as it is.
        let other = t.user(&alice, &format!("user{i}")).await;
        let r = import(&t, &other, &id(), &saved).await;
        assert_eq!(r.status, StatusCode::OK, "{}: {}", e.name, r.body);
        let again = export(&t, &other, &format!("folder={}&keep_done=true", encoded(&format!("/{root}")))).await;
        assert_eq!(renamed(&again.json["ops"], &called(&again.json["ops"])), e.ops, "{}", e.name);
        assert_eq!(again.files.len(), saved.files.len(), "{}", e.name);
    }
}

#[tokio::test]
async fn what_no_export_gives_is_refused_whole() {
    let t = TestApp::new();
    let alice = t.admin().await;
    for Refused { name, ops } in fixture().refused {
        let names = ids(&ops);
        let files: Map<String, Value> = ops
            .as_array()
            .unwrap()
            .iter()
            .filter(|op| op["op"] == "attachment.add")
            .map(|op| (names[op["id"].as_str().unwrap()].clone(), id().into()))
            .collect();
        let body = json!({ "id": id(), "file": { "format": 1, "ops": renamed(&ops, &names) }, "files": files });
        let r = t.call("POST", "/import/folder", Some(&alice), Some(body)).await;
        assert_eq!(
            (r.status, &r.body["code"], &r.body["details"]["field"]),
            (StatusCode::BAD_REQUEST, &json!("invalid"), &json!("file")),
            "{name}: {}",
            r.body
        );
    }
    let snapshot = t.snapshot(&alice).await;
    assert_eq!((snapshot["folders"].as_array().unwrap().len(), snapshot["tasks"].as_array().unwrap().len()), (0, 0));
}

/// `/回归测试` of Alice's, with a task done at `done_at` that has a file.
async fn checklist(t: &TestApp, alice: &str, done_at: i64) {
    let (folder, task) = (id(), id());
    let ops = json!([
        { "op": "folder.create", "id": folder, "name": "回归测试" },
        { "op": "task.create", "id": task, "title": "扫码登录", "folder_id": folder, "done": true, "done_at": done_at },
    ]);
    assert_eq!(t.mutate(alice, ops).await.status, StatusCode::OK);
    t.attach(alice, &task, "说明.txt", b"12345").await;
}

#[tokio::test]
async fn an_import_goes_beside_one_of_the_same_name_once_and_is_undone_whole() {
    let t = TestApp::new();
    let alice = t.admin().await;
    let now = t.state.clock.now();
    checklist(&t, &alice, now).await;
    let mut saved = export(&t, &alice, &format!("folder={}&keep_done=true", encoded("/回归测试"))).await;
    // Done by a clock ahead of the server's.
    saved.json["ops"][1]["done_at"] = (now + 3_600_000).into();
    let change = id();
    let made = import(&t, &alice, &change, &saved).await;
    let batch = made.body["batch"].as_i64().unwrap();
    let said = json!({ "name": "回归测试 副本", "tasks": 1, "folders": 0, "attachments": 1, "batch": batch });
    assert_eq!((made.status, made.body), (StatusCode::OK, said.clone()));
    // Its answer lost, and sent again.
    assert_eq!(import(&t, &alice, &change, &saved).await.body, said);

    let snapshot = t.snapshot(&alice).await;
    let list = |kind: &str| snapshot[kind].as_array().unwrap().clone();
    assert_eq!((list("folders").len(), list("tasks").len(), list("attachments").len()), (2, 2, 2));
    let copy = list("folders").into_iter().find(|f| f["name"] == "回归测试 副本").unwrap();
    let task = list("tasks").into_iter().find(|t| t["folder_id"] == copy["id"]).unwrap();
    assert_eq!((copy["parent_id"].clone(), task["done_at"].as_i64()), (Value::Null, Some(now)));
    let attachment = list("attachments").into_iter().find(|a| a["task_id"] == task["id"]).unwrap();
    assert_eq!(t.download(&alice, attachment["file"].as_str().unwrap()).await.2, b"12345");

    // Several at once are each one of their own.
    let changes = [id(), id(), id()];
    let [a, b, c] = changes.each_ref().map(|change| import(&t, &alice, change, &saved));
    let (a, b, c) = tokio::join!(a, b, c);
    let names: HashSet<String> =
        [a, b, c].iter().map(|r| r.body["name"].as_str().unwrap_or_else(|| panic!("{}", r.body)).to_owned()).collect();
    assert_eq!(names.len(), 3, "{names:?}");
    for change in changes {
        assert_eq!(t.mutate(&alice, json!([{ "op": "undo", "mutation": change }])).await.status, StatusCode::OK);
    }

    t.ok(&alice, "undo", json!({ "batch": batch })).await;
    let snapshot = t.snapshot(&alice).await;
    let left = ["folders", "tasks", "attachments"].map(|kind| snapshot[kind].as_array().unwrap().len());
    assert_eq!(left, [1, 1, 1]);
}

#[tokio::test]
async fn what_cannot_be_saved_or_added_says_why() {
    let t = TestApp::new();
    let alice = t.admin().await;
    checklist(&t, &alice, 0).await;
    for (query, field) in [
        (format!("folder={}", encoded("/")), json!("folder")),
        ("tasks=1".to_owned(), json!("name")),
        (format!("tasks=x&name={}", encoded("几项")), json!("tasks")),
        (String::new(), Value::Null),
    ] {
        let r = t.call("GET", &format!("/export/folder?{query}"), Some(&alice), None).await;
        assert_eq!((r.status, &r.body["details"]["field"]), (StatusCode::BAD_REQUEST, &field), "{query}: {}", r.body);
    }
    // What a folder's name may have, a file's may not.
    let named = export(&t, &alice, &format!("tasks=1&name={}", encoded("读\\写"))).await;
    assert_eq!(named.called, format!("attachment; filename*=UTF-8''{}_{}.nexttodo", encoded("读"), encoded("写")));
    let hidden = export(&t, &alice, &format!("tasks=1&name={}", encoded(".net"))).await;
    assert_eq!(hidden.called, "attachment; filename*=UTF-8''_net.nexttodo");
    let saved = export(&t, &alice, &format!("folder={}", encoded("/回归测试"))).await;
    let sent = |file: &Value| json!({ "id": id(), "file": file });
    let missing = t.call("POST", "/import/folder", Some(&alice), Some(sent(&saved.json))).await;
    assert_eq!(missing.body["message"], "附件“说明.txt”的文件未上传");
    let newer = t.call("POST", "/import/folder", Some(&alice), Some(sent(&json!({ "format": 2, "what": [] })))).await;
    assert_eq!(newer.body["message"], "该文件来自更新版本的 NextTodo，请先更新服务端");

    // One who may only read saves it, and adds none.
    let token = json!({ "name": "只读", "scope": "read" });
    let reader = t.call("POST", "/tokens", Some(&alice), Some(token)).await.body["secret"].as_str().unwrap().to_owned();
    assert_eq!(export(&t, &reader, "folder=%2F%E5%9B%9E%E5%BD%92%E6%B5%8B%E8%AF%95").await.json["ops"].as_array().unwrap().len(), 3);
    let r = t.call("POST", "/import/folder", Some(&reader), Some(sent(&saved.json))).await;
    assert_eq!(r.status, StatusCode::FORBIDDEN);
}
