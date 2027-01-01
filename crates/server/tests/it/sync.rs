use std::io::{Read, Write};
use std::net::SocketAddr;
use std::time::Duration;

use crate::common::{LOG_KEPT_MS, TestApp, id};
use axum::http::{Request, StatusCode};
use futures_util::{SinkExt, StreamExt};
use nexttodo_core::i18n;
use nexttodo_core::model::Language;
use nexttodo_core::ops::MAX_BYTES;
use nexttodo_server::ws;
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

pub(crate) async fn serve(t: &TestApp) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = t.app.clone();
    nexttodo_server::spawn(async move { axum::serve(listener, app).await.unwrap() });
    addr
}

pub(crate) struct Client(WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Client {
    /// Connects as the web app does, from a page of this server.
    pub(crate) async fn connect(addr: SocketAddr, cookie: Option<&str>) -> Self {
        Self::from_page(addr, cookie, Some(&format!("http://{addr}"))).await
    }

    /// Connects as a page that takes what `query` says.
    pub(crate) async fn taking(addr: SocketAddr, cookie: &str, query: &str) -> Self {
        Self::at(&format!("ws://{addr}/api/v1/sync?{query}"), Some(cookie), Some(&format!("http://{addr}"))).await
    }

    /// Connects as a browser would from a page at `origin`.
    async fn from_page(addr: SocketAddr, cookie: Option<&str>, origin: Option<&str>) -> Self {
        Self::at(&format!("ws://{addr}/api/v1/sync"), cookie, origin).await
    }

    async fn at(url: &str, cookie: Option<&str>, origin: Option<&str>) -> Self {
        let mut req = url.into_client_request().unwrap();
        if let Some(secret) = cookie {
            req.headers_mut().insert("Cookie", format!("nt_session={secret}").parse().unwrap());
        }
        if let Some(origin) = origin {
            req.headers_mut().insert("Origin", origin.parse().unwrap());
        }
        Client(tokio_tungstenite::connect_async(req).await.unwrap().0)
    }

    pub(crate) async fn send(&mut self, msg: Value) {
        self.0.send(Message::text(msg.to_string())).await.unwrap();
    }

    /// The next JSON message, or `None` once the server closes the connection.
    pub(crate) async fn recv(&mut self) -> Option<Value> {
        loop {
            match tokio::time::timeout(Duration::from_secs(5), self.0.next()).await.expect("a message within 5 s") {
                Some(Ok(Message::Text(text))) => return Some(serde_json::from_str(&text).unwrap()),
                Some(Ok(Message::Close(_))) | None => return None,
                Some(Ok(_)) => {}
                Some(Err(e)) => panic!("{e}"),
            }
        }
    }

    /// Says hello as `user` and returns the first reply.
    pub(crate) async fn hello(&mut self, user: &str, token: Option<&str>, since: i64) -> Value {
        self.send(json!({ "type": "hello", "token": token, "since": since, "user": user })).await;
        self.recv().await.unwrap()
    }
}

#[tokio::test]
async fn every_connection_gets_every_change() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut web = Client::connect(addr, Some(&s)).await;
    assert_eq!(
        web.hello(&me, None, 0).await,
        json!({ "type": "changes", "seq": 0, "changes": [], "prefs": {}, "devices": [], "plugins": [] }),
        "synced, nothing new"
    );
    let mut app = Client::connect(addr, None).await;
    app.hello(&me, Some(&s), 0).await;

    let (mutation, task) = (id(), id());
    web.send(json!({ "type": "mutate", "mutation": { "id": mutation, "ops": [{ "op": "task.create", "id": task, "title": "交电费" }] } }))
        .await;
    let mut replies = [web.recv().await.unwrap(), web.recv().await.unwrap()];
    replies.sort_by_key(|m| m["type"].as_str().unwrap().to_owned());
    assert_eq!(replies[0], json!({ "type": "ack", "id": mutation, "seq": 1 }));
    assert_eq!(replies[1]["changes"][0]["id"], mutation.as_str(), "the sender sees its own change too");
    let pushed = app.recv().await.unwrap();
    assert_eq!((pushed["seq"].as_i64(), pushed["changes"][0]["effects"][0]["after"]["title"].as_str()), (Some(1), Some("交电费")));

    t.mutate(&s, json!([{ "op": "task.update", "id": task, "done": true }])).await;
    for client in [&mut web, &mut app] {
        assert_eq!(client.recv().await.unwrap()["seq"], 2, "changes over HTTP are pushed as well");
    }

    let mut later = Client::connect(addr, Some(&s)).await;
    assert_eq!(later.hello(&me, None, 1).await["changes"].as_array().unwrap().len(), 1, "a reconnect gets only what it missed");
}

/// In the browser the page in the same tab is the client (docs/local/web.md#做法): the heartbeat is
/// answered for it, so a connection left idle stays, until the page closes it.
#[tokio::test(start_paused = true)]
async fn the_page_in_the_browser_stays_connected_until_it_closes() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let (page, heard) = mpsc::unbounded_channel();
    let (say, mut said) = mpsc::unbounded_channel();
    let served =
        nexttodo_server::spawn(ws::serve_page(t.state.clone(), ws::Page::new(heard, move |text| say.send(text).unwrap()), Some(s.clone())));
    let mut recv = async || serde_json::from_str::<Value>(&said.recv().await?).ok();
    page.send(json!({ "type": "hello", "since": 0, "user": me }).to_string()).unwrap();
    assert_eq!(recv().await.unwrap()["seq"], 0);

    tokio::time::sleep(Duration::from_secs(600)).await;
    t.mutate(&s, json!([{ "op": "task.create", "id": id(), "title": "交电费" }])).await;
    assert_eq!(recv().await.expect("still connected")["seq"], 1);

    drop(page);
    served.await.unwrap();
}

/// The text of a message gzipped.
fn gunzipped(msg: Message) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(msg.into_data().as_ref()).read_to_string(&mut text).unwrap();
    text
}

fn gzipped(text: &[u8]) -> Message {
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    gz.write_all(text).unwrap();
    Message::binary(gz.finish().unwrap())
}

#[tokio::test]
async fn long_messages_go_gzipped_to_a_page_that_asks_and_may_come_so() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut c = Client::taking(addr, &s, "gzip=true").await;
    c.send(json!({ "type": "hello", "since": 0, "user": me })).await;
    let first = c.0.next().await.unwrap().unwrap();
    assert!(first.is_binary(), "the first answer, short as it is, says that this server does so");
    assert_eq!(serde_json::from_str::<Value>(&gunzipped(first)).unwrap()["seq"], 0);

    let about = "把问卷改完，发给大家".repeat(200);
    let create = |about: &str| json!({ "type": "mutate", "mutation": { "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "发问卷", "description": about }] } });
    c.0.send(gzipped(create(&about).to_string().as_bytes())).await.unwrap();
    let answers = [c.0.next().await.unwrap().unwrap(), c.0.next().await.unwrap().unwrap()];
    let (long, short): (Vec<_>, Vec<_>) = answers.into_iter().partition(Message::is_binary);
    assert_eq!(serde_json::from_str::<Value>(short[0].to_text().unwrap()).unwrap()["type"], "ack", "a short one goes as it is");
    let told: Value = serde_json::from_str(&gunzipped(long[0].clone())).unwrap();
    assert_eq!(told["changes"][0]["effects"][0]["after"]["description"], about.as_str());

    // What is no such message, or longer than one may be once out of its gzip, ends the connection.
    for bad in [Message::binary(vec![1, 2, 3]), gzipped(&vec![b' '; MAX_BYTES + 2048])] {
        let mut c = Client::taking(addr, &s, "gzip=true").await;
        c.send(json!({ "type": "hello", "since": 1, "user": me })).await;
        c.0.next().await.unwrap().unwrap();
        c.0.send(bad).await.unwrap();
        assert_eq!(c.recv().await.unwrap()["code"], "invalid");
        assert_eq!(c.recv().await, None);
    }
}

/// One longer than a connection takes would end it, and be sent again on the next, for good.
#[tokio::test]
async fn a_mutation_as_long_as_may_be_gets_through() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let mut c = Client::connect(serve(&t).await, Some(&s)).await;
    c.hello(&me, None, 0).await;
    let mutation = json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "Pay the bill" }] }).to_string();
    let blank = " ".repeat(MAX_BYTES - mutation.len());
    c.0.send(Message::text(format!(r#"{{"type":"mutate","mutation":{mutation}{blank}}}"#))).await.unwrap();
    let replies = [c.recv().await.unwrap(), c.recv().await.unwrap()];
    assert!(replies.iter().any(|m| m["type"] == "ack"), "{replies:?}");
}

#[tokio::test]
async fn bad_mutations_are_rejected_and_bad_connections_closed() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let token = t.call("POST", "/tokens", Some(&s), Some(json!({ "name": "看板", "scope": "read" }))).await.body;
    let addr = serve(&t).await;

    let mut c = Client::connect(addr, Some(&s)).await;
    c.hello(&me, None, 0).await;
    let bad = id();
    c.send(json!({ "type": "mutate", "mutation": { "id": bad, "ops": [{ "op": "task.create", "id": id(), "title": "  " }] } })).await;
    let reply = c.recv().await.unwrap();
    assert_eq!(
        (reply["type"].as_str(), reply["id"].as_str(), reply["code"].as_str()),
        (Some("reject"), Some(bad.as_str()), Some("invalid"))
    );

    let mut reader = Client::connect(addr, None).await;
    reader.hello(&me, token["secret"].as_str(), 0).await;
    reader.send(json!({ "type": "mutate", "mutation": { "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "x" }] } })).await;
    assert_eq!(reader.recv().await.unwrap()["code"], "forbidden");

    let mut nobody = Client::connect(addr, None).await;
    assert_eq!(nobody.hello(&me, None, 0).await["code"], "unauthenticated");
    assert_eq!(nobody.recv().await, None);
    let mut rude = Client::connect(addr, Some(&s)).await;
    rude.send(json!({ "type": "mutate", "mutation": {} })).await;
    assert_eq!(rude.recv().await.unwrap()["type"], "error");
    assert_eq!(rude.recv().await, None);
}

#[tokio::test]
async fn a_connection_answers_in_the_language_it_asks_for() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    // As a page asks, which can't set the headers.
    let mut req = format!("ws://{addr}/api/v1/sync?language=en").into_client_request().unwrap();
    req.headers_mut().insert("Cookie", format!("nt_session={s}").parse().unwrap());
    req.headers_mut().insert("Origin", format!("http://{addr}").parse().unwrap());
    let mut c = Client(tokio_tungstenite::connect_async(req).await.unwrap().0);
    c.hello(&me, None, 0).await;
    c.send(json!({ "type": "mutate", "mutation": { "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": " " }] } })).await;
    assert_eq!(c.recv().await.unwrap()["message"], "Title can't be empty");
}

/// With no address to ask in, the page asks for the language of the process it shares with the server.
#[tokio::test]
async fn the_apps_own_page_is_answered_in_its_language() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    // Opened last on another device, whose system is in Chinese.
    t.mutate(&s, json!([{ "op": "prefs.set", "system_language": "zh" }])).await;
    let (page, heard) = mpsc::unbounded_channel();
    let (say, mut said) = mpsc::unbounded_channel();
    let served = ws::serve_page(t.state.clone(), ws::Page::new(heard, move |text| say.send(text).unwrap()), Some(s.clone()));
    let mut recv = async || serde_json::from_str::<Value>(&said.recv().await.unwrap()).unwrap();
    tokio::join!(i18n::answering(Language::En, served), async {
        page.send(json!({ "type": "hello", "since": 1, "user": me }).to_string()).unwrap();
        recv().await;
        let empty = json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": " " }] });
        page.send(json!({ "type": "mutate", "mutation": empty }).to_string()).unwrap();
        assert_eq!(recv().await["message"], "Title can't be empty");
        drop(page);
    });
}

#[tokio::test]
async fn connecting_brings_the_settings_that_go_with_the_account() {
    // For a copy downloaded while the server was too old to keep them: it has none.
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut c = Client::connect(addr, Some(&s)).await;
    c.hello(&me, None, 0).await;
    t.mutate(&s, json!([{ "op": "prefs.set", "keep_done": 3 }])).await;
    let pushed = c.recv().await.unwrap();
    assert_eq!((pushed["changes"][0]["effects"][0]["kind"].as_str(), pushed.get("prefs")), (Some("prefs"), None), "later, as changes");
    let mut later = Client::connect(addr, Some(&s)).await;
    assert_eq!(later.hello(&me, None, 1).await["prefs"], json!({ "keep_done": 3 }));
}

#[tokio::test]
async fn a_copy_from_before_the_first_change_is_told_to_resync() {
    // As the web app keeps a copy an earlier version kept, to download everything afresh.
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut c = Client::connect(addr, Some(&s)).await;
    assert_eq!(c.hello(&me, None, -1).await, json!({ "type": "resync" }));
}

#[tokio::test]
async fn a_client_too_far_behind_is_told_to_resync() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    t.mutate(&s, json!([{ "op": "task.create", "id": id(), "title": "一" }])).await;
    t.advance(LOG_KEPT_MS + 1);
    t.prune_log().await;
    let addr = serve(&t).await;

    let mut c = Client::connect(addr, Some(&s)).await;
    assert_eq!(c.hello(&me, None, 0).await, json!({ "type": "resync" }));
    assert_eq!(c.recv().await, None, "it reconnects after downloading the snapshot");
    let snap = t.call("GET", "/snapshot", Some(&s), None).await;
    assert_eq!(snap.status, StatusCode::OK);
    assert_eq!(snap.body["user"], me.as_str(), "it says whose data it is");
    let mut again = Client::connect(addr, Some(&s)).await;
    assert_eq!(again.hello(&me, None, snap.body["seq"].as_i64().unwrap()).await["changes"], json!([]));
}

#[tokio::test]
async fn a_revoked_token_stops_getting_changes() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let token = t.call("POST", "/tokens", Some(&s), Some(json!({ "name": "看板", "scope": "read" }))).await.body;
    let addr = serve(&t).await;
    let mut board = Client::connect(addr, None).await;
    board.hello(&me, token["secret"].as_str(), 0).await;

    let path = format!("/tokens/{}", token["token"]["id"].as_str().unwrap());
    assert_eq!(t.call("DELETE", &path, Some(&s), None).await.status, StatusCode::NO_CONTENT);
    assert_eq!(board.recv().await.unwrap()["code"], "unauthenticated", "told at once, before anything new happens");
    assert_eq!(board.recv().await, None);
}

/// The command line, in a process of its own, ends sessions with no word to the server's.
#[tokio::test(start_paused = true)]
async fn a_session_ended_by_another_process_ends_by_the_next_ping() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let (page, heard) = mpsc::unbounded_channel();
    let (say, mut said) = mpsc::unbounded_channel();
    let served =
        nexttodo_server::spawn(ws::serve_page(t.state.clone(), ws::Page::new(heard, move |text| say.send(text).unwrap()), Some(s.clone())));
    let mut recv = async || serde_json::from_str::<Value>(&said.recv().await?).ok();
    page.send(json!({ "type": "hello", "since": 0, "user": me }).to_string()).unwrap();
    assert_eq!(recv().await.unwrap()["seq"], 0);

    let user = me.clone();
    t.state.db.call(move |c| Ok(c.execute("DELETE FROM tokens WHERE user_id = ?1", [user])?)).await.unwrap();
    let told = tokio::time::timeout(Duration::from_secs(45), recv()).await.expect("told by the next ping");
    assert_eq!(told.unwrap()["code"], "unauthenticated");
    drop(page);
    served.await.unwrap();
}

#[tokio::test]
async fn a_change_after_the_session_ended_is_not_turned_down() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut web = Client::connect(addr, Some(&s)).await;
    web.hello(&me, None, 0).await;
    // Signed out a moment ago, before the connection heard of it.
    t.state.db.call(|c| Ok(c.execute("DELETE FROM tokens", [])?)).await.unwrap();
    web.send(json!({ "type": "mutate", "mutation": { "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "交电费" }] } }))
        .await;
    let reply = web.recv().await.unwrap();
    assert_eq!(
        (&reply["type"], &reply["code"]),
        (&json!("error"), &json!("unauthenticated")),
        "the change stays queued for the next session"
    );
    assert_eq!(web.recv().await, None);
}

#[tokio::test]
async fn a_change_the_server_fails_at_is_not_turned_down() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut web = Client::connect(addr, Some(&s)).await;
    web.hello(&me, None, 0).await;
    let read_only = |on: bool| t.state.db.call(move |c| Ok(c.pragma_update(None, "query_only", on)?));
    read_only(true).await.unwrap();
    let mutation = json!({ "id": id(), "ops": [{ "op": "task.create", "id": id(), "title": "交电费" }] });
    web.send(json!({ "type": "mutate", "mutation": mutation })).await;
    let reply = web.recv().await.unwrap();
    assert_eq!((&reply["type"], &reply["code"]), (&json!("error"), &json!("internal")), "it stays queued and goes again");
    assert_eq!(web.recv().await, None);

    read_only(false).await.unwrap();
    let mut again = Client::connect(addr, Some(&s)).await;
    again.hello(&me, None, 0).await;
    again.send(json!({ "type": "mutate", "mutation": mutation })).await;
    assert_eq!(again.recv().await.unwrap()["type"], "ack");
}

#[tokio::test]
async fn the_cookie_only_counts_from_this_site() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    let addr = serve(&t).await;
    let mut other = Client::from_page(addr, Some(&s), Some("https://evil.example.com")).await;
    assert_eq!(other.hello(&me, None, 0).await["code"], "unauthenticated");
    let mut no_page = Client::from_page(addr, Some(&s), None).await;
    assert_eq!(no_page.hello(&me, None, 0).await["code"], "unauthenticated", "browsers always say where the page is");
    let mut own = Client::from_page(addr, Some(&s), Some(&format!("http://{addr}"))).await;
    assert_eq!(own.hello(&me, None, 0).await["type"], "changes");
}

#[tokio::test]
async fn the_cookie_counts_from_the_page_it_signed_in_from_behind_a_proxy() {
    let t = TestApp::new();
    let elsewhere = t.admin().await;
    let me = t.me(&elsewhere).await;
    // NextTodo is at https://todo.example.com:8443; the proxy passes on its own address as the host.
    let page = "https://todo.example.com:8443";
    let login =
        Request::builder().method("POST").uri("/api/v1/auth/login").header("Origin", page).header("Content-Type", "application/json");
    let (_, _, body) =
        t.raw(login, json!({ "username": "alice", "password": "correct horse", "device": "Chrome" }).to_string().into()).await;
    let signed_in = serde_json::from_slice::<Value>(&body).unwrap()["secret"].as_str().unwrap().to_owned();
    let addr = serve(&t).await;
    let from = |origin: &str, secret: &str| {
        let mut req = format!("ws://{addr}/api/v1/sync").into_client_request().unwrap();
        req.headers_mut().insert("Host", "127.0.0.1:8080".parse().unwrap());
        req.headers_mut().insert("Origin", origin.parse().unwrap());
        req.headers_mut().insert("Cookie", format!("nt_session={secret}").parse().unwrap());
        req
    };
    let mut own = Client(tokio_tungstenite::connect_async(from(page, &signed_in)).await.unwrap().0);
    assert_eq!(own.hello(&me, None, 0).await["type"], "changes");
    let mut sibling = Client(tokio_tungstenite::connect_async(from("https://notes.example.com:8443", &signed_in)).await.unwrap().0);
    assert_eq!(sibling.hello(&me, None, 0).await["code"], "unauthenticated");
    let mut other_session = Client(tokio_tungstenite::connect_async(from(page, &elsewhere)).await.unwrap().0);
    assert_eq!(other_session.hello(&me, None, 0).await["code"], "unauthenticated");
}

#[tokio::test]
async fn a_local_copy_never_meets_another_account() {
    let t = TestApp::new();
    let s = t.admin().await;
    let me = t.me(&s).await;
    // Another tab signed in as someone else: the cookie now belongs to them.
    let other = t.user(&s, "xiaoming").await;
    let addr = serve(&t).await;
    let mut c = Client::connect(addr, Some(&other)).await;
    assert_eq!(c.hello(&me, None, 0).await["code"], "unauthenticated");
    assert_eq!(c.recv().await, None);
}
