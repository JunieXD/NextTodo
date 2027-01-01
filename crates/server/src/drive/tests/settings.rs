//! Syncing only when asked (docs/local/drive.md#自动同步), and the account kept once it has stopped (docs/local/drive.md#留下的账号).

use super::*;

const HOUR: Duration = Duration::from_secs(3600);

impl Device {
    /// Has it sync by itself, or only when asked, as in the settings.
    pub(super) async fn set_auto(&self, auto: bool) {
        let to = serde_json::from_value(json!({ "auto": auto })).unwrap();
        setup::patch(State(self.st.clone()), self.session(), Json(to)).await.unwrap();
    }

    /// How syncing is, as the settings show it.
    async fn shown(&self) -> serde_json::Value {
        let Json(shown) = setup::get(State(self.st.clone()), self.session()).await.unwrap();
        serde_json::to_value(shown).unwrap()
    }

    /// Stops the sync task, and starts it again as the app does.
    async fn starts_again(&self) {
        self.drive().stop().await;
        self.start().await;
    }
}

#[tokio::test(start_paused = true)]
async fn the_drive_is_left_alone_till_asked_where_it_is_not_synced_with_by_itself() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    caught_up(&store, &devices).await;
    a.set_auto(false).await;
    let _page = a.st.drive.page();
    let theirs = id();
    attach(b, &theirs).await;
    b.synced().await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    a.view.requests();
    let (t, f) = (id(), id());
    a.made(json!([{ "op": "task.create", "id": t, "title": "一" }])).await.unwrap();
    a.upload(&f, "你好").await.unwrap();
    a.made(json!([{ "op": "attachment.add", "id": f, "name": "a.txt", "type": "text/plain", "size": size("你好"), "task_id": t }]))
        .await
        .unwrap();
    // The app comes to the front, its page catches up, an agent reads, what it names is not here, and the app starts again.
    a.drive().pull();
    let by_itself = serde_json::from_value(json!({ "auto": true })).unwrap();
    setup::sync_now(State(a.st.clone()), a.session(), Query(by_itself)).await.unwrap();
    a.tool("next", json!({}), MutationId(Uuid::now_v7())).await.unwrap();
    assert!(a.tool("edit", json!({ "task": 99, "title": "没有这一项" }), MutationId(Uuid::now_v7())).await.is_err());
    assert_eq!(requests_in(a, HOUR).await, 0);
    a.starts_again().await;
    assert_eq!(requests_in(a, HOUR).await, 0);
    let device = id();
    let says = |locked| json!({ "op": "device.set", "id": device, "name": "电脑", "app": "desktop", "kind": "computer", "locked": locked });
    a.made(json!([says(true)])).await.unwrap();
    a.made(json!([says(false), { "op": "task.create", "id": id(), "title": "和设备一起提交的" }])).await.unwrap();
    let shown = a.shown().await;
    assert_eq!((a.titles().len(), a.unsent()), (2, 4));
    assert_eq!(
        (&shown["auto"], &shown["unsent"], &shown["uploads"]),
        (&json!(false), &json!(3), &json!(1)),
        "what the app says by itself aside"
    );

    // Asked, it reads in what is new and writes what was made here, its file too, and rests again.
    let daily = crate::spawn(crate::start::shared(a.st.clone()));
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(!daily.is_finished(), "what the day has to do waits for it");
    a.synced().await;
    daily.await.unwrap();
    assert_eq!((a.titles().len(), a.unsent()), (3, 0));
    assert!(store.paths().contains(&format!("g/files/{f}")));
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(requests_in(a, HOUR).await, 0);
    assert_eq!(a.st.files.read(file(&theirs), size("你好")).unwrap(), "你好".as_bytes(), "opened, it is fetched all the same");

    // Held up, it says so and doesn't try again by itself.
    a.view.set_offline(true);
    a.made(task("断网时加的")).await.unwrap();
    let Err(e) = a.tool("sync", json!({}), MutationId(Uuid::now_v7())).await else { panic!("said it synced") };
    assert_eq!(e.to_string(), "同步受阻：offline；1 项改动已保存在这台设备上，再次同步时写入网盘");
    let refused = a.view.refused();
    tokio::time::sleep(HOUR).await;
    assert_eq!(a.view.refused(), refused);
    a.view.set_offline(false);

    // By itself again, it goes at once, and as often as before.
    a.set_auto(true).await;
    until(|| a.unsent() == 0).await;
    assert_eq!(a.drive().status().problem, None);
    assert!(requests_in(a, HOUR).await >= 120);
    caught_up(&store, &devices).await;
    assert_same(&devices);
}

#[tokio::test(start_paused = true)]
async fn what_someone_waits_for_goes_into_the_drive_all_the_same() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    caught_up(&store, &devices).await;
    a.set_auto(false).await;
    a.made(task("存在本机的")).await.unwrap();
    // No number left for a task: the drive is to give the next, and what waited goes too.
    a.unnumbered();
    a.made(task("编号用完时加的")).await.unwrap();
    assert_eq!((a.unsent(), log(&store).len()), (0, 1));
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(requests_in(a, HOUR).await, 0);
    // A round of organizing, which the drive says whose it is, though its answer is lost.
    let job = id();
    a.made(job_create(&job)).await.unwrap();
    a.synced().await;
    a.view.fail_writes([Fault::AnswerLost]);
    a.run(&job).await.unwrap();
    until(|| a.job(&job).is_none()).await;
    assert_eq!(a.unsent(), 0);
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(requests_in(a, HOUR).await, 0);
    // Moving the history takes a while, and goes on to its end, though cut short.
    a.encrypt(encryption::PASSWORD).await.unwrap();
    a.starts_again().await;
    until(|| !a.moving() && a.encrypted()).await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    a.view.requests();
    assert_eq!(requests_in(a, HOUR).await, 0);
    // Given the password, the one that was locked out syncs, though it does nothing by itself.
    b.set_auto(false).await;
    assert!(matches!(b.drive().sync(WAIT).await, Synced::HeldUp(_)));
    assert!(b.drive().status().locked);
    b.unlock(encryption::PASSWORD).await.unwrap();
    until(|| b.encrypted() && b.titles().len() == a.titles().len()).await;
}

#[tokio::test(start_paused = true)]
async fn what_each_day_does_by_itself_goes_along_when_the_user_next_has_it_sync() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    caught_up(&store, &devices).await;
    a.set_auto(false).await;
    a.view.set_offline(true);
    let daily = crate::spawn(crate::start::shared(a.st.clone()));
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(matches!(a.drive().sync(WAIT).await, Synced::HeldUp(_)));
    // Files are cleared and plugins updated after a look that failed, too: in line now, no one waiting for them.
    daily.await.unwrap();
    let update = crate::spawn(a.drive().daily_step(a.maker(), MutationId(Uuid::now_v7()), Box::new(|_, _, _| Ok(None))));
    let purge = crate::spawn(a.drive().purge(a.st.clock.now()));
    tokio::time::sleep(Duration::from_secs(1)).await;
    let refused = a.view.refused();
    tokio::time::sleep(HOUR).await;
    assert_eq!(a.view.refused(), refused);
    assert!(!update.is_finished() && !purge.is_finished());
    a.view.set_offline(false);
    a.synced().await;
    assert!(!update.await.unwrap().unwrap());
    purge.await.unwrap().unwrap();
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(requests_in(a, HOUR).await, 0);
}

/// The settings for WebDAV at `url` as `user` with `password`.
fn dav(url: &str, user: &str, password: &str) -> setup::Config {
    setup::Config::Webdav { url: url.into(), user: user.into(), password: password.into(), folder: "NextTodo".into() }
}

fn s3(endpoint: &str, access_key: &str, secret_key: &str) -> setup::Config {
    serde_json::from_value(json!({
        "kind": "s3", "endpoint": endpoint, "region": "", "bucket": "b", "access_key": access_key, "secret_key": secret_key, "path_style": false,
        "folder": "NextTodo",
    }))
    .unwrap()
}

#[test]
fn the_password_kept_stands_in_only_for_the_same_account_at_the_same_address() {
    let (a, b) = ("https://dav.example.com/dav/", "https://evil.example.com/dav/");
    let kept = dav(a, "u", "p");
    let completed = |given: setup::Config, kept: &setup::Config| match given.completed(Some(kept)) {
        Ok(config) => Ok(serde_json::to_value(config).unwrap()),
        Err(e) => Err((e.code(), e.to_string())),
    };
    let password = |given| completed(given, &kept).map(|c| c["password"].as_str().unwrap().to_owned());
    let refused = Err(("invalid", "地址或用户名已更改，请重新填写密码".to_owned()));
    assert_eq!(password(dav(a, "u", "")), Ok("p".into()));
    assert_eq!(password(dav(" https://dav.example.com/dav ", "u ", "")), Ok("p".into()));
    assert_eq!(password(dav(a, "u", "另一个")), Ok("另一个".into()));
    assert_eq!(password(dav(b, "u", "")), refused);
    assert_eq!(password(dav(a, "v", "")), refused);
    // One that asks for no account.
    assert_eq!(password(dav(b, "", "")), Ok(String::new()));
    let key =
        |given| completed(given, &s3("https://s3.example.com", "id", "k")).map(|c| c["secret_key"].as_str().unwrap_or_default().to_owned());
    assert_eq!(key(s3("https://s3.example.com/", "id", "")), Ok("k".into()));
    assert!(key(s3("https://s3.example.com", "other", "")).is_err());
    assert!(key(s3("https://evil.example.com", "id", "")).is_err());
    // Another kind of drive has nothing to do with it.
    assert_eq!(key(dav(a, "u", "")), Ok(String::new()));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_account_stays_once_syncing_stopped_till_it_is_on_again_or_the_user_has_it_go() {
    let (store, devices) = devices(1).await;
    let d = &devices[0];
    d.synced().await;
    assert_eq!(d.shown().await["saved"], json!(null));
    d.stop(false).await.unwrap();
    let saved = json!({ "kind": "webdav", "url": "https://dav.example.com/dav/", "user": "u", "folder": "NextTodo" });
    let shown = d.shown().await;
    assert_eq!((&shown["drive"], &shown["saved"]), (&json!(null), &saved), "without the password");
    // A folder deleted and made anew by another device: it stops by itself, and the account stays all the same.
    d.view.delete("g").unwrap();
    d.view.delete(POINTER).unwrap();
    setup::turn_on(&d.st, &d.dir, on(false), d.view.clone()).await.unwrap();
    until(|| !d.drive().status().enabling).await;
    assert_eq!(d.shown().await["saved"], json!(null));
    assert!(!d.dir.join("sync-off.json").exists());
    View::new(store.clone()).replace(POINTER, &pointer(&id())).unwrap();
    d.made(task("一")).await.unwrap();
    until(|| d.syncing().is_none()).await;
    assert_eq!(d.shown().await["saved"], saved);
    let status = setup::delete_left(State(d.st.clone()), d.session()).await.unwrap();
    assert_eq!((status, d.shown().await["saved"].clone()), (StatusCode::NO_CONTENT, json!(null)));
}

#[tokio::test(start_paused = true)]
async fn a_device_back_in_an_encrypted_drive_is_not_asked_for_the_password_again() {
    let (store, devices) = devices(1).await;
    let d = devices.into_iter().next().unwrap();
    d.made(task("一")).await.unwrap();
    d.encrypt(encryption::PASSWORD).await.unwrap();
    until(|| !d.moving() && d.encrypted()).await;
    d.stop(false).await.unwrap();
    setup::turn_on(&d.st, &d.dir, on(true), d.view.clone()).await.unwrap();
    let d = d.restarted(&store).await;
    d.synced().await;
    assert!(d.encrypted());
    // Its key with the account gone, it is asked for.
    d.stop(false).await.unwrap();
    setup::delete_left(State(d.st.clone()), d.session()).await.unwrap();
    assert_eq!(setup::turn_on(&d.st, &d.dir, on(true), d.view.clone()).await.unwrap_err().code(), "encrypted");
}
