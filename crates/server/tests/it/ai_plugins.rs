//! What of a job plugins are to do (docs/ai.md#用插件的功能), with stand-ins for the model and for a device running a plugin.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::http::StatusCode;
use nexttodo_server::ai::actions::{ADD, TIDY};
use nexttodo_server::ai::{ACTOR, interrupted};
use nexttodo_server::ws;
use serde_json::{Value, json};
use tokio::sync::{Semaphore, mpsc};

use crate::ai::{Fake, config, create, job_state, server, settings, titles, until};
use crate::common::{Reply, TestApp, id};
use crate::plugins::{check, install, zipped};
use crate::transfer::{export, import, upload};

/// The habit the plugin has.
const RUNNING: &str = "01981c5e-3b0a-7c11-9a41-5a0e4f1b2c01";

/// Habits, whose actions list, add and check in.
fn habits() -> Vec<u8> {
    let name =
        json!({ "type": "object", "properties": { "name": { "type": "string" }, "times": { "type": "integer" } }, "required": ["name"] });
    let manifest = json!({
        "name": { "zh": "习惯打卡", "en": "Habits" }, "description": { "zh": "养成习惯" }, "author": { "name": "A" }, "version": "1.0.0",
        "api": "1.9", "categories": ["habit"], "icon": "icon.svg", "screens": ["phone"], "background": "background.html",
        "permissions": ["read", "write"],
        "agent": { "about": { "zh": "加习惯、打卡" }, "keywords": { "zh": ["卡"] }, "actions": [
            { "id": "habits", "description": { "zh": "列出习惯" }, "params": { "type": "object" }, "changes": false },
            { "id": "find", "description": { "zh": "找一个习惯" }, "params": name, "changes": false },
            { "id": "add_habit", "description": { "zh": "加一个习惯" }, "params": name },
            { "id": "check_in", "description": { "zh": "打卡" }, "params": { "type": "object" } },
        ] },
    });
    zipped(&[("plugin.json", manifest.to_string()), ("icon.svg", "<svg/>".into()), ("background.html", "<script></script>".into())])
}

/// What a device answers a run with, given what it is of: the changes the plugin makes, and its result or what it threw.
type Runs = Arc<Mutex<Box<dyn FnMut(&Value) -> (Vec<Value>, Result<Value, String>) + Send>>>;

struct Device {
    /// The runs it was given, as they came.
    given: Arc<Mutex<Vec<Value>>>,
    page: mpsc::UnboundedSender<String>,
    /// How many more runs it gets to.
    pace: Arc<Semaphore>,
    /// How many more it answers, having changed what it changes.
    answers: Arc<Semaphore>,
}

impl Device {
    /// Has it get to `runs` more runs only, till it is let go on, those given so far forgotten.
    fn hold(&self, runs: usize) {
        self.given.lock().unwrap().clear();
        self.pace.forget_permits(Semaphore::MAX_PERMITS);
        self.pace.add_permits(runs);
    }

    fn go_on(&self) {
        self.pace.add_permits(1000);
        self.answers.add_permits(1000);
    }

    /// How many runs it was given.
    fn count(&self) -> usize {
        self.given.lock().unwrap().len()
    }

    /// Waits till it has been given `runs` runs.
    async fn at(&self, runs: usize) {
        while self.count() < runs {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }
}

/// A device of `s`'s with NextTodo open and the plugin on, answering as `runs` has it.
async fn device(t: &TestApp, s: &str, runs: Runs) -> Device {
    let me = t.me(s).await;
    let (page, heard_by) = mpsc::unbounded_channel();
    let (say, mut said) = mpsc::unbounded_channel::<String>();
    nexttodo_server::spawn(ws::serve_page(
        t.state.clone(),
        ws::Page::new(heard_by, move |text| say.send(text).unwrap()),
        Some(s.to_owned()),
    ));
    page.send(json!({ "type": "hello", "since": 0, "user": me }).to_string()).unwrap();
    page.send(json!({ "type": "runs", "plugins": ["file/habits"] }).to_string()).unwrap();
    let given = Arc::new(Mutex::new(Vec::new()));
    let [pace, answers] = [(); 2].map(|()| Arc::new(Semaphore::new(1000)));
    let (kept, answering, waiting, holding) = (given.clone(), page.clone(), pace.clone(), answers.clone());
    nexttodo_server::spawn(async move {
        // Runs that came as it was at another.
        let mut later = VecDeque::new();
        loop {
            let m: Value = match later.pop_front() {
                Some(m) => m,
                None => match said.recv().await {
                    Some(text) => serde_json::from_str(&text).unwrap(),
                    None => return,
                },
            };
            if m["type"] != "run" {
                continue;
            }
            kept.lock().unwrap().push(m.clone());
            waiting.acquire().await.unwrap().forget();
            let (changes, result) = (runs.lock().unwrap())(&m);
            for ops in changes {
                let mutation = json!({ "id": id(), "ops": ops, "plugin": "file/habits", "run": m["id"] });
                answering.send(json!({ "type": "mutate", "mutation": mutation }).to_string()).unwrap();
                // Answered once its changes stand with the server, as devices do.
                loop {
                    let m: Value = serde_json::from_str(&said.recv().await.unwrap()).unwrap();
                    assert_ne!(m["type"], "reject", "{m}");
                    match m["type"].as_str().unwrap() {
                        "ack" => break,
                        "run" => later.push_back(m),
                        _ => {}
                    }
                }
            }
            holding.acquire().await.unwrap().forget();
            let answer = match result {
                Ok(result) => json!({ "type": "ran", "id": m["id"], "result": result }),
                Err(message) if message == "走了" => return,
                Err(message) => json!({ "type": "ran", "id": m["id"], "result": null, "error": { "code": "failed", "message": message } }),
            };
            answering.send(answer.to_string()).unwrap();
        }
    });
    // Until it is known to run the plugin's actions.
    for _ in 0..300 {
        if t.tool(s, "plugin_run", json!({ "plugin": "习惯打卡", "action": "habits" })).await.status == StatusCode::OK {
            given.lock().unwrap().clear();
            return Device { given, page, pace, answers };
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("no device came");
}

/// Puts habit `name` in what the plugin keeps, and in a hidden folder of its own the first time.
fn adding(generation: Value) -> Runs {
    let mut folder = Some(id());
    Arc::new(Mutex::new(Box::new(move |run| {
        let name = run["args"]["name"].clone();
        match run["action"].as_str().unwrap() {
            "habits" => (vec![], Ok(json!({ "habits": [{ "id": RUNNING, "name": "跑步" }] }))),
            "add_habit" if name == "坏的" => (vec![], Err("名字不能用".into())),
            "add_habit" if name == "断开" => (vec![], Err("走了".into())),
            "add_habit" if name == "半途" => {
                let set = json!({ "op": "plugin.set", "plugin": "file/habits", "generation": generation, "key": "last", "value": { "name": name } });
                (vec![json!([set])], Err("写到一半出错".into()))
            }
            "add_habit" => {
                let set = |key: &str| json!({ "op": "plugin.set", "plugin": "file/habits", "generation": generation, "key": key, "value": { "name": name } });
                let folder = folder.take().map(|id| json!({ "op": "folder.create", "id": id, "name": "习惯", "access": "hidden" }));
                let kept = [set(name.as_str().unwrap())].into_iter().chain(folder).collect::<Vec<_>>();
                (vec![json!([set("last")]), json!(kept)], Ok(json!({ "ok": true })))
            }
            _ => (vec![], Ok(json!({ "ok": true }))),
        }
    })))
}

/// A server with the plugin installed, one user's, and what its data is of.
async fn with_habits() -> (TestApp, Arc<Fake>, String, Value) {
    let (t, fake) = server();
    let s = t.admin().await;
    let put = t.call("PUT", "/ai/settings", Some(&s), Some(settings(config()))).await;
    assert_eq!(put.status, StatusCode::OK, "{}", put.body);
    let (status, checked) = check(&t, &s, &habits()).await;
    assert_eq!(status, StatusCode::OK, "{checked}");
    let on = json!({ "op": "plugin.enable", "plugin": "file/habits", "on": "all" });
    assert_eq!(t.mutate(&s, json!([install(&checked), on])).await.status, StatusCode::OK);
    (t, fake, s, checked["file"].clone())
}

/// The actions left on job `job`, as `[summary, state]`.
fn calls(snap: &Value, job: &str) -> Vec<(String, Value)> {
    let j = snap["ai_jobs"].as_array().unwrap().iter().find(|j| j["id"] == job).expect("the job is there");
    j["plugins"]["calls"].as_array().unwrap().iter().map(|c| (c["summary"].as_str().unwrap().to_owned(), c["state"].clone())).collect()
}

async fn has_done(t: &TestApp, s: &str, job: &str, ops: Value) -> Reply {
    let snap = t.snapshot(s).await;
    let j = snap["ai_jobs"].as_array().unwrap().iter().find(|j| j["id"] == job).expect("the job is there");
    let all: Vec<&Value> = j["plugins"]["calls"].as_array().unwrap().iter().map(|c| &c["id"]).collect();
    let body = json!({ "calls": all, "ops": ops, "today": "2026-11-04", "time": "16:40" });
    t.call("POST", &format!("/ai/jobs/{job}/calls"), Some(s), Some(body)).await
}

fn kept(snap: &Value) -> Vec<&str> {
    snap["plugin_data"].as_array().unwrap().iter().map(|d| d["key"].as_str().unwrap()).collect()
}

/// The name in each thing the plugin keeps, by its key.
fn names(snap: &Value) -> Vec<(&str, &str)> {
    snap["plugin_data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| (d["key"].as_str().unwrap(), d["value"]["name"].as_str().unwrap_or("none")))
        .collect()
}

/// A job with a call to add each of the habits `names`, to be confirmed.
async fn adding_habits(t: &TestApp, fake: &Fake, s: &str, names: &[&str]) -> String {
    let call = |name: &&str| json!({ "plugin": "习惯打卡", "action": "add_habit", "args": { "name": name }, "summary": name });
    fake.answer(Ok(r#"{"tasks": [{"title": "加几个习惯"}]}"#));
    fake.answer(Ok(&json!({ "calls": names.iter().map(call).collect::<Vec<_>>(), "drop": ["task-1"] }).to_string()));
    let job = id();
    t.mutate(s, json!([create(&job, "加几个习惯", None)])).await;
    until(t, s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;
    job
}

async fn undo(t: &TestApp, s: &str, change: &Value) {
    let r = t.mutate(s, json!([{ "op": "undo", "mutation": change }])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
}

const WATER: &str = r#"{"calls": [{"plugin": "习惯打卡", "action": "add_habit", "args": {"name": "喝水", "times": 8}, "summary": "添加习惯“喝水”，每天 8 次"}], "drop": ["task-1"]}"#;

#[tokio::test]
async fn what_the_text_asks_of_a_plugin_waits_to_be_seen_and_is_undone_with_all_the_plugin_did() {
    let (t, fake, s, generation) = with_habits().await;
    let set = json!({ "op": "plugin.set", "plugin": "file/habits", "generation": generation, "key": "last", "value": { "name": "跑步" } });
    let by_plugin = json!({ "id": id(), "ops": [set], "plugin": "file/habits" });
    assert_eq!(t.call("POST", "/mutations", Some(&s), Some(by_plugin)).await.status, StatusCode::OK);
    let device = device(&t, &s, adding(generation)).await;
    fake.answer(Ok(
        r#"{"tasks": [{"ref": "a", "title": "喝水 8 杯", "due": "2026-11-04", "repeat": "1d"}, {"title": "交周报", "due": "2026-11-05", "after": ["a"]}]}"#,
    ));
    fake.answer(Ok(WATER));
    let job = id();
    t.mutate(&s, json!([create(&job, "加一个习惯：每天喝水 8 杯，另外明天交周报", None)])).await;
    let snap = until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;
    assert_eq!(titles(&snap), ["交周报"], "the rest is added as ever");
    assert_eq!(calls(&snap, &job), [("添加习惯“喝水”，每天 8 次".into(), json!("waiting"))]);

    // Asked once more, after the prompt as it always was: the plugin named, with what it holds, its ids short.
    let (systems, asked) = (fake.systems(), fake.asked());
    assert!(!systems[0].contains("插件") && systems[1] == ADD && systems.len() == 2);
    let shown: Value = serde_json::from_str(&asked[1].1).unwrap();
    assert_eq!(
        shown["tasks"],
        json!([{ "id": "task-1", "title": "喝水 8 杯", "due": "2026-11-04", "repeat": "1d" }, { "id": "task-2", "title": "交周报", "due": "2026-11-05" }])
    );
    assert_eq!(shown["plugins"][0]["now"], json!({ "habits": { "habits": [{ "id": "id-1", "name": "跑步" }] } }));
    let actions: Vec<&Value> = shown["plugins"][0]["actions"].as_array().unwrap().iter().map(|a| &a["id"]).collect();
    assert_eq!(actions, ["add_habit", "check_in"]);
    assert_eq!(device.count(), 1, "nothing is done yet");

    // Seen and had done: the job is over, and the plugin has the habit.
    let r = has_done(&t, &s, &job, json!([])).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let run = device.given.lock().unwrap()[1].clone();
    assert_eq!((&run["action"], &run["args"], &run["agent"]), (&json!("add_habit"), &json!({ "name": "喝水", "times": 8 }), &json!(ACTOR)));
    let snap = t.snapshot(&s).await;
    assert_eq!(
        (snap["ai_jobs"].as_array().unwrap().len(), kept(&snap), snap["folders"].as_array().unwrap().len()),
        (0, vec!["last", "喝水"], 1)
    );

    // The history has it in the user's words and the model's, and tells it undone with what the plugin did in it.
    let log = t.ok(&s, "log", json!({})).await;
    let text = log["text"].as_str().unwrap();
    assert!(text.contains("执行插件动作 添加习惯“喝水”，每天 8 次") && text.contains("确认插件动作 添加习惯“喝水”，每天 8 次"), "{text}");
    assert!(!text.contains("移除 AI 整理请求"), "{text}");

    // Undone, so is all the plugin did in it, its hidden folder too, and the action waits again; and done again as that is undone.
    let undo = async |change: &Value| {
        let undone = id();
        let m = json!({ "id": undone, "ops": [{ "op": "undo", "mutation": change }] });
        assert_eq!(t.call("POST", "/mutations", Some(&s), Some(m)).await.status, StatusCode::OK);
        json!(undone)
    };
    let (without, with) = ([("last", "跑步")], [("last", "喝水"), ("喝水", "喝水")]);
    let undone = undo(&r.body["change"]).await;
    assert_eq!(names(&t.snapshot(&s).await), without);
    let log = t.ok(&s, "log", json!({})).await;
    let undone_of = |what: &str| {
        log["data"].as_array().unwrap().iter().filter(|b| b["changes"].to_string().contains(what)).all(|b| b["undone"] == true)
    };
    assert!(undone_of("plugin_call_done") && undone_of("plugin_call_confirmed"), "{log}");
    let again = undo(&undone).await;
    let snap = t.snapshot(&s).await;
    assert_eq!((snap["ai_jobs"].as_array().unwrap().len(), names(&snap), snap["folders"].as_array().unwrap().len()), (0, with.to_vec(), 1));
    undo(&again).await;
    let snap = t.snapshot(&s).await;
    assert_eq!((names(&snap), snap["folders"].as_array().unwrap().len(), titles(&snap)), (without.to_vec(), 0, vec!["交周报"]));
    assert_eq!(calls(&snap, &job), [("添加习惯“喝水”，每天 8 次".into(), json!("waiting"))]);

    // Not to be organized again, which would add the rest twice; but added as a task, as it would have been.
    let r = t.mutate(&s, json!([{ "op": "ai_job.retry", "id": job }])).await;
    assert_eq!(r.status, StatusCode::CONFLICT, "{}", r.body);
    let mut instead = snap["ai_jobs"][0]["plugins"]["instead"].as_array().unwrap().clone();
    instead.push(json!({ "op": "ai_job.delete", "id": job }));
    assert_eq!(t.mutate(&s, instead.into()).await.status, StatusCode::OK);
    let snap = t.snapshot(&s).await;
    assert_eq!(titles(&snap), ["交周报", "喝水 8 杯"]);
    assert_eq!(snap["dependencies"].as_array().unwrap().len(), 1, "with what it is linked to");
}

#[tokio::test]
async fn a_task_a_plugin_has_instead_may_be_one_that_would_not_hold() {
    let (t, fake, s, _) = with_habits().await;
    // Repeating with no due date, which a task can't.
    fake.answer(Ok(r#"{"tasks": [{"ref": "a", "title": "喝水 8 杯", "repeat": "1d"}, {"title": "交周报", "after": ["a"]}]}"#));
    fake.answer(Ok(WATER));
    let job = id();
    t.mutate(&s, json!([create(&job, "加个习惯，每天喝水 8 杯，交周报", None)])).await;
    let snap = until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;
    assert_eq!((titles(&snap), &snap["ai_jobs"][0]["plugins"]["instead"]), (vec!["交周报"], &Value::Null));
}

#[tokio::test]
async fn a_change_since_keeps_what_it_changed_as_the_rest_is_undone() {
    let (t, fake, s, generation) = with_habits().await;
    let _device = device(&t, &s, adding(generation.clone())).await;
    fake.answer(Ok(r#"{"tasks": [{"title": "喝水 8 杯"}]}"#));
    fake.answer(Ok(WATER));
    let job = id();
    t.mutate(&s, json!([create(&job, "加个习惯，喝水 8 杯", None)])).await;
    until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;
    let r = has_done(&t, &s, &job, json!([])).await;
    let set = json!({ "op": "plugin.set", "plugin": "file/habits", "generation": generation, "key": "last", "value": { "name": "跑步" } });
    let by_plugin = json!({ "id": id(), "ops": [set], "plugin": "file/habits" });
    assert_eq!(t.call("POST", "/mutations", Some(&s), Some(by_plugin)).await.status, StatusCode::OK);
    assert_eq!(t.mutate(&s, json!([{ "op": "undo", "mutation": r.body["change"] }])).await.status, StatusCode::OK);
    let snap = t.snapshot(&s).await;
    assert_eq!(
        snap["plugin_data"].as_array().unwrap().iter().map(|d| (&d["key"], &d["value"])).collect::<Vec<_>>(),
        [(&json!("last"), &json!({ "name": "跑步" }))]
    );
}

#[tokio::test]
async fn a_plugin_named_is_asked_about_only_while_it_may_be_used() {
    let (t, fake, s, _) = with_habits().await;
    let organized = async |text: &str| {
        let (before, job) = (fake.asked().len(), id());
        t.mutate(&s, json!([create(&job, text, None)])).await;
        until(&t, &s, |s| job_state(s, &job).is_none()).await;
        fake.asked().len() - before
    };
    let task = r#"{"tasks": [{"title": "写文章", "requires": []}]}"#;
    fake.answer(Ok(r#"{"tasks": [{"title": "写完文章", "due": "2026-11-13"}]}"#));
    assert_eq!(organized("下周五前写完文章").await, 1, "no plugin is named");
    // Named in passing, there is nothing for it to do; no device says what it holds.
    fake.answer(Ok(task));
    fake.answer(Ok(r#"{"calls": [], "drop": ["task-1"]}"#));
    assert_eq!(organized("写一篇讲习惯养成的文章").await, 2);
    assert!(!fake.asked().pop().unwrap().1.contains("\"now\""));
    for use_ in [
        json!({ "op": "plugin.ai", "plugin": "file/habits", "use": "off" }),
        json!({ "op": "plugin.enable", "plugin": "file/habits", "on": "none" }),
    ] {
        assert_eq!(t.mutate(&s, json!([use_])).await.status, StatusCode::OK);
        fake.answer(Ok(task));
        assert_eq!(organized("写一篇讲习惯养成的文章").await, 1, "{use_}");
        t.mutate(&s, json!([{ "op": "plugin.ai", "plugin": "file/habits", "use": "confirm" }])).await;
    }
    assert_eq!(titles(&t.snapshot(&s).await).len(), 4);
}

#[tokio::test]
async fn a_plugin_trusted_acts_at_once_the_others_wait() {
    let (t, fake, s, generation) = with_habits().await;
    let device = device(&t, &s, adding(generation)).await;
    t.mutate(&s, json!([{ "op": "plugin.ai", "plugin": "file/habits", "use": "run" }])).await;
    // It says what it holds, and takes its time with what it is to do.
    device.hold(1);
    fake.answer(Ok(r#"{"tasks": [{"title": "喝水 8 杯"}]}"#));
    fake.answer(Ok(WATER));
    let job = id();
    t.mutate(&s, json!([create(&job, "加个习惯，喝水 8 杯", None)])).await;
    device.at(2).await;
    // The model is done with by then.
    until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "running")).await;
    assert_eq!(t.call("GET", "/ai/usage", Some(&s), None).await.body["calls"].as_array().unwrap().len(), 2);
    device.go_on();
    let snap = until(&t, &s, |s| job_state(s, &job).is_none() && !kept(s).is_empty()).await;
    assert!(titles(&snap).is_empty());
}

#[tokio::test]
async fn an_action_that_goes_wrong_stays_and_says_why_those_after_it_too() {
    let (t, fake, s, generation) = with_habits().await;
    let device = device(&t, &s, adding(generation)).await;
    let job = adding_habits(&t, &fake, &s, &["喝水", "坏的", "早起"]).await;
    let r = has_done(&t, &s, &job, json!([])).await;
    assert_eq!((&r.body["done"], &r.body["failed"]), (&json!(1), &json!("名字不能用")));
    let snap = t.snapshot(&s).await;
    let failed = json!({ "failed": { "why": "名字不能用", "unsure": false } });
    let left = calls(&snap, &job);
    assert!(left[0].1["done"].is_object() && left[1].1 == failed && left[2].1 == "waiting", "{left:?}");
    // Undone, only what was done is taken back.
    assert_eq!(t.mutate(&s, json!([{ "op": "undo", "mutation": r.body["change"] }])).await.status, StatusCode::OK);
    let snap = t.snapshot(&s).await;
    assert_eq!((kept(&snap).len(), calls(&snap, &job).iter().filter(|(_, s)| s == "waiting").count()), (0, 3));

    // The device gone as it runs, it may have been done.
    let job = adding_habits(&t, &fake, &s, &["断开"]).await;
    let (r, ()) = tokio::join!(has_done(&t, &s, &job, json!([])), async {
        while device.given.lock().unwrap().last().is_none_or(|m| m["args"]["name"] != "断开") {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        device.page.send("不是消息".into()).unwrap();
    });
    assert_eq!((&r.body["done"], &r.body["failed"]), (&json!(0), &json!("可能已执行，请在插件中确认")));
    assert_eq!(calls(&t.snapshot(&s).await, &job)[0].1["failed"]["unsure"], true);
    // With no device, it says what to do.
    let r = has_done(&t, &s, &job, json!([])).await;
    assert!(r.body["failed"].as_str().unwrap().contains("打开 NextTodo"), "{}", r.body);
}

#[tokio::test]
async fn a_tidying_moves_tasks_into_a_plugin_along_with_its_suggestions() {
    let (t, fake, s, generation) = with_habits().await;
    let _device = device(&t, &s, adding(generation)).await;
    t.ok(&s, "add", json!({ "title": "晨跑" })).await;
    t.ok(&s, "add", json!({ "title": "交报告" })).await;
    let suggestions = json!({ "suggestions": [
        { "number": 1, "title": "每天晨跑", "reason": "改成习惯" },
        // Repeating with no due date it would not hold, were it not the plugin's.
        { "ref": "x", "title": "晨跑的习惯", "repeat": "1d", "reason": "改成习惯" },
        { "number": 2, "due": "2026-11-09", "reason": "推迟" },
    ] });
    fake.answer(Ok(&suggestions.to_string()));
    fake.answer(Ok(r#"{"calls": [{"plugin": "习惯打卡", "action": "add_habit", "args": {"name": "晨跑"}, "summary": "添加习惯“晨跑”", "moved": ["task-1"]}], "drop": ["s2"]}"#));
    let job = id();
    let op = json!({ "op": "ai_job.create", "id": job, "kind": "tidy", "text": "把晨跑改成习惯，报告推迟到下周一", "local_time": "2026-11-04 16:30 星期三" });
    t.mutate(&s, json!([op])).await;
    let snap = until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;
    assert!(fake.systems().pop().unwrap() == TIDY);
    let shown: Value = fake.shown();
    assert_eq!(shown["tasks"], json!([{ "id": "task-2", "title": "交报告" }, { "id": "task-1", "title": "晨跑" }]));
    assert_eq!(shown["suggestions"][0], json!({ "id": "s1", "task": "task-1", "title": "每天晨跑" }));
    let j = &snap["ai_jobs"][0];
    let report = snap["tasks"].as_array().unwrap().iter().find(|t| t["title"] == "交报告").unwrap()["id"].clone();
    assert_eq!(j["suggestions"].as_array().unwrap().iter().map(|s| &s["task"]).collect::<Vec<_>>(), [&report], "not what is the plugin's");

    // The suggestions taken first, then the plugin's, then the task that is in the plugin now goes.
    let later = json!([{ "op": "task.update", "id": report, "due": { "date": "2026-11-09" } }]);
    let r = has_done(&t, &s, &job, later).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let snap = t.snapshot(&s).await;
    assert_eq!((titles(&snap), kept(&snap).len(), snap["ai_jobs"].as_array().unwrap().len()), (vec!["交报告"], 2, 0));
    assert_eq!(snap["tasks"][0]["due"], json!({ "date": "2026-11-09" }));

    // One undoing takes all of it back, and the suggestions are there again.
    assert_eq!(t.mutate(&s, json!([{ "op": "undo", "mutation": r.body["change"] }])).await.status, StatusCode::OK);
    let snap = t.snapshot(&s).await;
    assert_eq!((titles(&snap), kept(&snap).len()), (vec!["交报告", "晨跑"], 0));
    assert!(snap["tasks"].as_array().unwrap().iter().all(|t| t["due"].is_null()));
    let j = &snap["ai_jobs"][0];
    assert_eq!(
        (&j["state"], j["suggestions"].as_array().unwrap().len(), &j["plugins"]["calls"][0]["state"]),
        (&json!("ready"), 1, &json!("waiting"))
    );
}

#[tokio::test]
async fn an_answer_about_plugins_that_cannot_be_read_is_asked_for_again_and_then_nothing_is_added() {
    let (t, fake, s, _) = with_habits().await;
    let task = r#"{"tasks": [{"title": "喝水"}]}"#;
    fake.answer(Ok(task));
    fake.answer(Ok(r#"{"calls": [{"plugin": "天气", "action": "x"}]}"#));
    fake.answer(Ok(r#"{"calls": [{"plugin": "习惯打卡", "action": "habits"}]}"#));
    let job = id();
    t.mutate(&s, json!([create(&job, "加个习惯喝水", None)])).await;
    let snap = until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "failed")).await;
    let (_, error) = job_state(&snap, &job).unwrap();
    assert_eq!(error, "判断是否使用插件“习惯打卡”失败：模型返回的动作 habits 在插件“习惯打卡”中不存在");
    assert!(titles(&snap).is_empty());
    // Each call is in the usage.
    let usage = t.call("GET", "/ai/usage", Some(&s), None).await.body;
    let failed: Vec<bool> = usage["calls"].as_array().unwrap().iter().map(|c| !c["error"].is_null()).collect();
    assert_eq!(failed, [true, true, false], "{usage}");

    // What it can't do is said, and is a task all the same.
    fake.answer(Ok(r#"{"tasks": [{"title": "删掉喝水的习惯"}]}"#));
    fake.answer(Ok(r#"{"calls": [], "drop": ["task-1"], "cannot": "不能删除习惯"}"#));
    let job = id();
    t.mutate(&s, json!([create(&job, "把喝水的习惯删掉", None)])).await;
    let snap = until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;
    let jobs = snap["ai_jobs"].as_array().unwrap();
    assert_eq!(jobs.iter().find(|j| j["id"] == job).unwrap()["plugins"], json!({ "calls": [], "cannot": ["不能删除习惯"] }));
    assert_eq!((titles(&snap), jobs.len()), (vec!["删掉喝水的习惯"], 2));
}

#[tokio::test]
async fn what_an_action_changed_before_it_failed_is_undone_with_what_was_done_before_it() {
    let (t, fake, s, generation) = with_habits().await;
    let _device = device(&t, &s, adding(generation)).await;
    t.ok(&s, "add", json!({ "title": "交报告" })).await;
    let report = t.snapshot(&s).await["tasks"][0]["id"].clone();
    let first = json!([{ "op": "task.update", "id": report, "title": "交周报" }]);
    let waiting = |snap: &Value, job: &str| calls(snap, job).iter().filter(|(_, state)| state == "waiting").count();

    let job = adding_habits(&t, &fake, &s, &["喝水", "半途", "早起"]).await;
    let r = has_done(&t, &s, &job, first.clone()).await;
    assert_eq!((&r.body["done"], &r.body["failed"]), (&json!(1), &json!("可能已执行，请在插件中确认")));
    assert_eq!(kept(&t.snapshot(&s).await).len(), 2);
    undo(&t, &s, &r.body["change"]).await;
    let snap = t.snapshot(&s).await;
    assert_eq!((kept(&snap).len(), titles(&snap), waiting(&snap, &job)), (0, vec!["交报告"], 3));

    // Nothing done, what was changed before can be undone still; with nothing changed, there is nothing to undo.
    let job = adding_habits(&t, &fake, &s, &["坏的"]).await;
    let r = has_done(&t, &s, &job, first).await;
    assert_eq!((&r.body["done"], titles(&t.snapshot(&s).await)), (&json!(0), vec!["交周报"]));
    undo(&t, &s, &r.body["change"]).await;
    let snap = t.snapshot(&s).await;
    assert_eq!((titles(&snap), waiting(&snap, &job)), (vec!["交报告"], 1));
    assert_eq!(has_done(&t, &s, &job, json!([])).await.body, json!({ "done": 0, "failed": "名字不能用" }));
}

#[tokio::test]
async fn cut_short_by_a_restart_a_job_knows_what_was_done_and_what_was_not_begun() {
    let (t, fake, s, generation) = with_habits().await;
    let device = device(&t, &s, adding(generation)).await;
    let job = adding_habits(&t, &fake, &s, &["喝水", "早起", "跑步"]).await;
    device.hold(1);
    let (r, ()) = tokio::join!(has_done(&t, &s, &job, json!([])), async {
        device.at(2).await;
        // As the server comes up again.
        interrupted(&t.state).await.unwrap();
        let states: Vec<Value> = calls(&t.snapshot(&s).await, &job).into_iter().map(|(_, state)| state).collect();
        assert!(states[0]["done"].is_object() && states[1]["failed"]["unsure"] == true && states[2] == "waiting", "{states:?}");
        device.go_on();
    });
    assert_eq!(r.body, json!({ "done": 1, "failed": "AI 整理请求已删除" }));
    let snap = t.snapshot(&s).await;
    assert_eq!((device.count(), &calls(&snap, &job)[2].1), (2, &json!("waiting")));

    // What one had changed as it was cut short is undone with it, and what was changed before it.
    t.ok(&s, "add", json!({ "title": "交报告" })).await;
    let report = t.snapshot(&s).await["tasks"].as_array().unwrap().iter().find(|t| t["title"] == "交报告").unwrap()["id"].clone();
    let job = adding_habits(&t, &fake, &s, &["看书"]).await;
    let had = kept(&t.snapshot(&s).await).len();
    device.hold(1);
    device.answers.forget_permits(Semaphore::MAX_PERMITS);
    tokio::join!(has_done(&t, &s, &job, json!([{ "op": "task.update", "id": report, "title": "交周报" }])), async {
        until(&t, &s, |s| kept(s).len() > had).await;
        interrupted(&t.state).await.unwrap();
        device.go_on();
    });
    let cut = "SELECT id FROM mutations ORDER BY seq DESC LIMIT 1";
    let cut: String = t.state.db.call(move |c| Ok(c.query_row(cut, [], |r| r.get(0))?)).await.unwrap();
    undo(&t, &s, &json!(cut)).await;
    let snap = t.snapshot(&s).await;
    assert_eq!((kept(&snap).len(), titles(&snap).contains(&"交报告"), &calls(&snap, &job)[0].1), (had, true, &json!("waiting")));
}

#[tokio::test]
async fn a_job_deleted_as_its_actions_run_has_no_more_of_them_done_not_even_brought_back() {
    let (t, fake, s, generation) = with_habits().await;
    let device = device(&t, &s, adding(generation)).await;
    let job = adding_habits(&t, &fake, &s, &["喝水", "早起"]).await;
    device.hold(0);
    let (r, ()) = tokio::join!(has_done(&t, &s, &job, json!([])), async {
        device.at(1).await;
        t.mutate(&s, json!([{ "op": "ai_job.delete", "id": job }])).await;
        device.go_on();
    });
    assert_eq!((r.body, device.count()), (json!({ "done": 1, "failed": "AI 整理请求已删除" }), 1));

    // Brought back and confirmed anew as the first still runs, it is that round's alone.
    let job = adding_habits(&t, &fake, &s, &["跑步", "看书"]).await;
    device.hold(0);
    let (old, new) = tokio::join!(has_done(&t, &s, &job, json!([])), async {
        device.at(1).await;
        let deleted = id();
        t.call("POST", "/mutations", Some(&s), Some(json!({ "id": deleted, "ops": [{ "op": "ai_job.delete", "id": job }] }))).await;
        undo(&t, &s, &json!(deleted)).await;
        let (r, ()) = tokio::join!(has_done(&t, &s, &job, json!([])), async {
            until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "running")).await;
            device.go_on();
        });
        r
    });
    assert_eq!((&old.body["failed"], &new.body["done"]), (&json!("AI 整理请求已删除"), &json!(2)));
    let snap = t.snapshot(&s).await;
    assert_eq!((device.count(), job_state(&snap, &job)), (3, None));
}

#[tokio::test]
async fn a_task_two_actions_move_goes_once_and_is_back_where_it_was_undone() {
    let (t, fake, s, generation) = with_habits().await;
    let _device = device(&t, &s, adding(generation)).await;
    t.ok(&s, "add", json!({ "title": "晨跑" })).await;
    t.ok(&s, "add", json!({ "title": "交报告" })).await;
    let place = |snap: &Value| {
        snap["tasks"].as_array().unwrap().iter().find(|t| t["title"] == "晨跑").map(|t| (t["id"].clone(), t["sort_key"].clone()))
    };
    let (run, before) = place(&t.snapshot(&s).await).unwrap();
    fake.answer(Ok(r#"{"suggestions": [{"order": [2, 1], "reason": "报告在前"}]}"#));
    let call =
        |name: &str| json!({ "plugin": "习惯打卡", "action": "add_habit", "args": { "name": name }, "summary": name, "moved": ["task-1"] });
    fake.answer(Ok(&json!({ "calls": [call("晨跑"), call("拉伸")] }).to_string()));
    let job = id();
    let op = json!({ "op": "ai_job.create", "id": job, "kind": "tidy", "text": "把晨跑改成晨跑和拉伸两个习惯，报告在前", "local_time": "2026-11-04 16:30 星期三" });
    t.mutate(&s, json!([op])).await;
    until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;

    let r = has_done(&t, &s, &job, json!([{ "op": "task.update", "id": run, "sort_key": "a9" }])).await;
    assert_eq!((&r.body["done"], &r.body["failed"]), (&json!(2), &Value::Null), "{}", r.body);
    let snap = t.snapshot(&s).await;
    assert_eq!((titles(&snap), snap["ai_jobs"].as_array().unwrap().len()), (vec!["交报告"], 0));
    undo(&t, &s, &r.body["change"]).await;
    assert_eq!(place(&t.snapshot(&s).await), Some((run, before)));
}

#[tokio::test]
async fn undoing_an_action_leaves_alone_what_the_plugin_keeps_since_it_was_installed_anew() {
    let (t, fake, s, generation) = with_habits().await;
    let _device = device(&t, &s, adding(generation)).await;
    let job = adding_habits(&t, &fake, &s, &["喝水"]).await;
    let r = has_done(&t, &s, &job, json!([])).await;
    t.ok(&s, "uninstall", json!({ "plugin": "习惯打卡" })).await;
    let (_, checked) = check(&t, &s, &habits()).await;
    t.mutate(&s, json!([install(&checked)])).await;
    // The same as was kept before, by chance.
    let set =
        json!({ "op": "plugin.set", "plugin": "file/habits", "generation": checked["file"], "key": "last", "value": { "name": "喝水" } });
    assert_eq!(t.mutate(&s, json!([set])).await.status, StatusCode::OK);
    undo(&t, &s, &r.body["change"]).await;
    assert_eq!(kept(&t.snapshot(&s).await), ["last"]);
}

#[tokio::test]
async fn what_plugins_are_to_do_goes_along_into_another_account() {
    let (t, fake, s, generation) = with_habits().await;
    let _device = device(&t, &s, adding(generation)).await;
    t.ok(&s, "add", json!({ "title": "晨跑" })).await;
    let run = t.snapshot(&s).await["tasks"][0]["id"].as_str().unwrap().to_owned();
    fake.answer(Ok(r#"{"tasks": [{"title": "喝水"}, {"title": "交周报"}]}"#));
    let call = |name: &str| json!({ "plugin": "习惯打卡", "action": "add_habit", "args": { "name": name }, "summary": name });
    fake.answer(Ok(&json!({ "calls": [call("喝水"), call(&run)], "drop": ["task-1"], "cannot": "不能删除习惯" }).to_string()));
    let job = id();
    t.mutate(&s, json!([create(&job, "加个习惯喝水，交周报", None)])).await;
    let snap = until(&t, &s, |s| job_state(s, &job).is_some_and(|(state, _)| state == "ready")).await;

    let bob = t.user(&s, "bob").await;
    let uploaded = upload(&t, &bob, &export(&t, &s).await).await;
    let r = import(&t, &bob, &id(), &uploaded).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let theirs = t.snapshot(&bob).await;
    let (had, has) = (&snap["ai_jobs"][0], &theirs["ai_jobs"][0]);
    assert_eq!((&has["state"], &has["plugins"]["cannot"]), (&json!("ready"), &json!(["不能删除习惯"])));
    let run = theirs["tasks"].as_array().unwrap().iter().find(|t| t["title"] == "晨跑").unwrap()["id"].clone();
    let args: Vec<&Value> = has["plugins"]["calls"].as_array().unwrap().iter().map(|c| &c["args"]["name"]).collect();
    assert_eq!(args, [&json!("喝水"), &run], "the task it names is the one there");
    for at in ["/plugins/calls/0/id", "/plugins/instead/0/id"] {
        assert_ne!(had.pointer(at), has.pointer(at), "{at}");
    }
    // The tasks there would be instead can be had there too.
    assert_eq!(t.mutate(&bob, has["plugins"]["instead"].clone()).await.status, StatusCode::OK);
}
