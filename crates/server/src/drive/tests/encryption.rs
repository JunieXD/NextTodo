//! The drive's data encrypted, and its history moved to another generation for that (docs/local/drive.md#加密, #换一代).

use super::super::encryption::{self, Encryption};
use super::super::setup::UNNEEDED_MS;
use super::*;

pub(super) const PASSWORD: &str = "correct horse";
const CODE: &str = "7KQ2-M9XD-4TPW-H3RC";

fn by(password: &str) -> Encryption {
    Encryption { password: password.into(), recovery: CODE.into() }
}

impl Device {
    pub(super) async fn encrypt(&self, password: &str) -> Result<StatusCode, ApiError> {
        self.encrypt_by(by(password)).await
    }

    async fn encrypt_by(&self, by: Encryption) -> Result<StatusCode, ApiError> {
        encryption::put(State(self.st.clone()), self.session(), Json(by)).await
    }

    /// Has something else open the data: `to` as the page sends it.
    async fn opens_by(&self, to: serde_json::Value) -> Result<StatusCode, ApiError> {
        encryption::patch(State(self.st.clone()), self.session(), Json(serde_json::from_value(to).unwrap())).await
    }

    pub(super) async fn decrypt(&self) -> Result<StatusCode, ApiError> {
        encryption::delete(State(self.st.clone()), self.session()).await
    }

    /// Leaves the history where it is, should it be moving it.
    pub(super) async fn stay(&self) {
        encryption::stay(State(self.st.clone()), self.session()).await.unwrap();
    }

    /// Goes on with the encrypted data, given `secret`.
    pub(super) async fn unlock(&self, secret: &str) -> Result<StatusCode, ApiError> {
        let given = serde_json::from_value(json!({ "password": secret })).unwrap();
        encryption::unlock(State(self.st.clone()), self.session(), Json(given)).await
    }

    pub(super) fn encrypted(&self) -> bool {
        self.drive().reached().key.is_some()
    }

    /// Waits until it asks for what opens the drive's data.
    async fn locked(&self) {
        let until = Instant::now() + Duration::from_secs(60);
        while !self.drive().status().locked {
            assert!(Instant::now() < until, "{:?}", self.drive().status().problem);
            self.drive().pull();
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    }

    /// Whether it is still to move the history on, as the settings asked it to.
    pub(super) fn moving(&self) -> bool {
        setup::kept(&self.dir).unwrap().unwrap().moving().is_some()
    }

    /// Waits until it is in the generation `nexttodo.json` points to.
    async fn there(&self) {
        let pointed = || Place::read(&self.view.get(POINTER).unwrap().unwrap()).unwrap().id;
        let until = Instant::now() + Duration::from_secs(3600);
        while self.generation() != pointed() || self.moving() {
            assert!(Instant::now() < until, "{:?}", self.drive().status().problem);
            self.drive().pull();
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }

    /// Joins the drive that is given `on`, as the app starts again with its data.
    async fn joined(self, store: &Arc<Store>, on: setup::TurnOn) -> Result<Device, ApiError> {
        setup::turn_on(&self.st, &self.dir, on, self.view.clone()).await?;
        Ok(self.restarted(store).await)
    }
}

/// A device of its own data, not syncing.
fn alone(store: &Arc<Store>) -> Device {
    device(own(), store, model(1), data_dir())
}

/// Joining an encrypted drive with `password`, if one is given.
fn with(password: Option<&str>) -> setup::TurnOn {
    setup::TurnOn { password: password.map(str::to_owned), ..on(true) }
}

/// The generations there is anything of in the drive.
fn generations(store: &Store) -> BTreeSet<String> {
    store.paths().iter().filter_map(|p| Some(p.split_once('/')?.0.to_owned())).collect()
}

pub(super) fn pointed(store: &Arc<Store>) -> Place {
    Place::read(&View::new(store.clone()).get(POINTER).unwrap().unwrap()).unwrap()
}

/// All made on every device is in the drive, and all of that on every device.
async fn all_same(devices: &[Device]) {
    for _ in 0..2 {
        for d in devices {
            d.synced().await;
        }
    }
    assert_same(devices);
}

#[tokio::test(start_paused = true)]
async fn nothing_in_an_encrypted_drive_can_be_read_without_what_opens_it_which_joins_other_devices() {
    let store = Arc::new(Store::default());
    let a = alone(&store);
    attach(&a, &id()).await;
    setup::turn_on(&a.st, &a.dir, setup::TurnOn { encryption: Some(by(PASSWORD)), ..on(false) }, a.view.clone()).await.unwrap();
    until(|| !a.drive().status().enabling).await;
    a.made(task("写进网盘的")).await.unwrap();
    a.synced().await;
    let g = a.generation();
    assert!(pointed(&store).encrypted);
    let key = setup::key(&a.dir, &g).unwrap().unwrap();
    for path in store.paths() {
        let there = a.view.get(&path).unwrap().unwrap();
        for secret in [PASSWORD, CODE, &CODE.replace('-', ""), &String::from(key.clone())] {
            assert!(!there.windows(secret.len()).any(|w| w == secret.as_bytes()), "{path}");
        }
        if path == POINTER || path.starts_with(&format!("{g}/keys/")) {
            continue;
        }
        let plain = key.open(&path, &there).unwrap_or_else(|| panic!("{path} is not encrypted"));
        // Neither gzipped, nor JSON, nor as attached.
        assert!(!there.windows(4).any(|w| w == &plain[..4]), "{path}");
    }

    let refused = async |on| alone(&store).joined(&store, on).await.err().unwrap();
    assert_eq!(refused(setup::TurnOn { check: true, ..with(None) }).await.code(), "encrypted");
    assert_eq!(refused(with(None)).await.code(), "encrypted");
    assert_eq!(refused(with(Some("correct horsf"))).await.code(), "invalid");
    assert_eq!(refused(setup::TurnOn { replace: false, ..with(Some(PASSWORD)) }).await.code(), "has_data");
    let mut devices = vec![a];
    let key = setup::TurnOn { key: Some(key.into()), ..on(true) };
    for on in [with(Some(PASSWORD)), with(Some("7kq2 m9xd4tpw h3rc")), key] {
        devices.push(alone(&store).joined(&store, on).await.unwrap());
    }
    devices[2].made(task("用恢复码加入的设备加的")).await.unwrap();
    all_same(&devices).await;
    assert_eq!(devices[3].titles().len(), 3);
}

#[tokio::test(start_paused = true)]
async fn devices_go_on_in_the_encrypted_drive_once_given_the_password_with_all_they_made_meanwhile() {
    let (store, devices) = devices(3).await;
    let [a, b, c] = &devices[..] else { unreachable!() };
    let (first, second) = (id(), id());
    attach(a, &first).await;
    b.made(task("一")).await.unwrap();
    all_same(&devices).await;
    let mut page = Page::whole(b);
    c.view.set_offline(true);
    c.made(task("离线时加的")).await.unwrap();
    attach(c, &second).await;

    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    let h = a.generation();
    assert_ne!(h, "g");
    b.locked().await;
    assert!(a.encrypted() && !a.drive().status().locked && !b.encrypted());
    // Changed all the same, for the drive once it is open.
    b.made(task("等密码时加的")).await.unwrap();
    assert_eq!(b.unlock("correct horsf").await.unwrap_err().code(), "invalid");
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices[..2]).await;
    assert!(page.hears(b), "what it had is what the new generation begins with: nothing is downloaded anew");
    assert_eq!(page, Page::whole(b));
    assert_eq!(b.view.read_in(&format!("{h}/snapshots")), 0);
    assert!(generations(&store).contains("g"), "for those still reading it");

    // What was there before is gone from the drive by the time the third is back.
    a.ahead.fetch_add(UNNEEDED_MS, Ordering::SeqCst);
    a.drive().pull();
    until(|| generations(&store) == BTreeSet::from([h.clone()])).await;
    c.view.set_offline(false);
    c.drive().pull();
    c.locked().await;
    c.unlock(&CODE.to_lowercase()).await.unwrap();
    all_same(&devices).await;
    assert_eq!(a.titles().len(), 5);
    assert_eq!(a.st.files.read(file(&second), size("你好")).unwrap(), "你好".as_bytes());
    assert_eq!(alone(&store).joined(&store, with(Some(PASSWORD))).await.unwrap().titles().len(), 5);
}

#[tokio::test(start_paused = true)]
async fn a_folder_is_looked_at_before_a_password_is_thought_of_for_it() {
    let store = Arc::new(Store::default());
    let looks = || setup::TurnOn { check: true, ..on(true) };
    let a = alone(&store);
    setup::turn_on(&a.st, &a.dir, looks(), a.view.clone()).await.unwrap();
    assert!(store.paths().is_empty() && a.syncing().is_none());
    setup::turn_on(&a.st, &a.dir, on(false), a.view.clone()).await.unwrap();
    until(|| !a.drive().status().enabling).await;
    let b = alone(&store);
    assert_eq!(setup::turn_on(&b.st, &b.dir, looks(), b.view.clone()).await.unwrap_err().code(), "has_data");
    assert!(!setup::configured(&b.dir));
}

#[test]
fn encrypting_goes_on_wherever_it_was_cut_short() {
    // Each on a thread of its own, being one after another a while.
    let through = std::thread::scope(|s| {
        let cases = (1..=21).flat_map(|n| [(n, false), (n, true)]);
        let run = |n, lost| {
            let alone = tokio::runtime::Builder::new_current_thread().enable_all().start_paused(true).build().unwrap();
            alone.block_on(cut_short_after(n, lost))
        };
        let runs: Vec<_> = cases.map(|(n, lost)| s.spawn(move || run(n, lost))).collect();
        runs.into_iter().map(|r| r.join().unwrap()).filter(|through| *through).count()
    });
    assert!(through > 0, "it takes more requests than those tried");
}

/// Encrypts on a device that is out of reach of the drive after `n` requests, the answer to the last one `lost`, stops the app there, and
/// has it go on. Whether it took no more than these.
async fn cut_short_after(n: usize, lost: bool) -> bool {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    attach(a, &id()).await;
    attach(b, &id()).await;
    all_same(&devices).await;
    a.view.offline_after(n, lost);
    // Cut short as it is asked for, it is asked for again.
    while a.encrypt(PASSWORD).await.is_err() {
        assert!(!a.moving());
        a.view.set_offline(false);
    }
    let until = Instant::now() + Duration::from_secs(60);
    while a.view.still_to_go_offline() && a.moving() {
        assert!(Instant::now() < until);
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let through = a.view.still_to_go_offline();
    a.drive().stop().await;
    a.view.set_offline(false);
    a.made(task("停下时加的")).await.unwrap();
    a.start().await;
    a.made(task("接着做时加的")).await.unwrap();
    b.made(task("另一台加的")).await.unwrap();
    a.there().await;
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
    assert_eq!((a.titles().len(), a.unsent() + b.unsent()), (5, 0), "after {n} requests");
    let new = alone(&store).joined(&store, with(Some(PASSWORD))).await.unwrap();
    assert_same_in(a.db(), new.db(), None);
    let files = store.paths().iter().filter(|p| p.starts_with(&format!("{}/files/", a.generation()))).count();
    assert_eq!(files, 2);
    through
}

#[tokio::test(start_paused = true)]
async fn a_history_that_moved_is_not_moved_again_though_the_app_stopped_before_it_noted_that() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    a.made(task("一")).await.unwrap();
    a.synced().await;
    let gate = a.view.gate_next_write_in("snapshots");
    a.encrypt(PASSWORD).await.unwrap();
    arrived(gate.arrived).await;
    let settings = std::fs::read(a.dir.join("sync.json")).unwrap();
    gate.open.send(()).unwrap();
    a.there().await;
    a.made(task("二")).await.unwrap();
    a.synced().await;
    let (h, paths) = (a.generation(), store.paths());
    assert_eq!((numbers_in(&store, "g"), snapshots_in(&store, &h), numbers_in(&store, &h)), (vec![1, 2], vec![2], vec![3]));

    a.drive().stop().await;
    std::fs::write(a.dir.join("sync.json"), settings).unwrap();
    a.start().await;
    a.there().await;
    a.synced().await;
    assert_eq!((a.generation(), store.paths()), (h.clone(), paths));
    a.ahead.fetch_add(UNNEEDED_MS, Ordering::SeqCst);
    a.drive().pull();
    until(|| generations(&store) == BTreeSet::from([h.clone()])).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_another_device_writes_as_the_history_is_about_to_move_goes_with_it() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let gate = a.view.gate_next_write_in("snapshots");
    a.encrypt(PASSWORD).await.unwrap();
    arrived(gate.arrived).await;
    b.made(task("最后一刻加的")).await.unwrap();
    let f = id();
    attach(b, &f).await;
    b.synced().await;
    gate.open.send(()).unwrap();
    a.there().await;
    // The snapshot from before those is another file than the one with them: late, it takes the place of nothing.
    let last = *numbers_in(&store, "g").last().unwrap();
    assert_eq!(snapshots_in(&store, &a.generation()).len(), 2);
    assert_eq!(snapshots_in(&store, &a.generation()).last(), Some(&last));
    // From the one the new generation begins with, and its files.
    let new = alone(&store).joined(&store, with(Some(PASSWORD))).await.unwrap();
    assert_eq!(new.titles().len(), 2);
    assert_eq!(new.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn of_two_devices_encrypting_at_once_the_first_does_and_what_the_other_put_there_is_cleared() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let gate = a.view.gate_next_write_in("snapshots");
    let late = "AAAA-BBBB-CCCC-DDDD";
    a.encrypt_by(Encryption { password: "the late one's".into(), recovery: late.into() }).await.unwrap();
    arrived(gate.arrived).await;
    b.encrypt("the first one's").await.unwrap();
    b.there().await;
    gate.open.send(()).unwrap();
    a.locked().await;
    // For its page to say so: what was set here opens nothing.
    let shown = async || serde_json::to_value(setup::get(State(a.st.clone()), a.session()).await.unwrap().0).unwrap();
    assert_eq!(shown().await["moving"]["encrypted"], true);
    for its_own in ["the late one's", late] {
        assert_eq!(a.unlock(its_own).await.unwrap_err().code(), "invalid");
    }
    a.unlock("the first one's").await.unwrap();
    all_same(&devices).await;
    assert_eq!(a.generation(), b.generation());
    for d in [a, b] {
        d.ahead.fetch_add(UNNEEDED_MS, Ordering::SeqCst);
        d.drive().pull();
    }
    until(|| generations(&store) == BTreeSet::from([a.generation()])).await;
}

#[tokio::test(start_paused = true)]
async fn encrypting_can_be_called_off_and_begun_again() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    attach(a, &id()).await;
    a.synced().await;
    a.view.refuse("g/files", true);
    let gate = a.view.gate_next_write_in("files");
    a.encrypt(PASSWORD).await.unwrap();
    arrived(gate.arrived).await;
    assert_eq!(a.decrypt().await.unwrap_err().code(), "conflict");
    a.stay().await;
    gate.open.send(()).unwrap();
    a.made(task("照常")).await.unwrap();
    a.synced().await;
    assert_eq!((a.generation().as_str(), a.encrypted(), a.moving()), ("g", false, false));
    assert_eq!(generations(&store).len(), 2);
    a.ahead.fetch_add(UNNEEDED_MS, Ordering::SeqCst);
    a.drive().pull();
    until(|| generations(&store) == BTreeSet::from(["g".to_owned()])).await;

    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    a.synced().await;
    assert!(a.encrypted());
    assert_eq!(alone(&store).joined(&store, with(Some(PASSWORD))).await.unwrap().titles().len(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_on_its_way_as_encrypting_was_called_off_is_not_taken_to_be_where_it_goes_the_next_time() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let f = id();
    attach(b, &f).await;
    all_same(&devices).await;
    b.view.set_offline(true);
    let gate = a.view.gate_next_write_in("files");
    a.encrypt(PASSWORD).await.unwrap();
    arrived(gate.arrived).await;
    a.stay().await;
    a.synced().await;
    a.encrypt(PASSWORD).await.unwrap();
    let h = pointed_to_be(a);
    a.synced().await;
    gate.open.send(()).unwrap();
    a.there().await;
    assert!(store.paths().contains(&format!("{h}/files/{f}")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_on_its_way_as_the_history_moves_goes_there_too() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let f = id();
    let gate = b.view.gate_next_write_in("g/files");
    attach(b, &f).await;
    arrived(gate.arrived).await;
    a.drive().pull();
    until(|| a.titles().len() == 1).await;
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    b.there().await;
    gate.open.send(()).unwrap();
    b.synced().await;
    assert!(store.paths().contains(&format!("{}/files/{f}", a.generation())));
}

#[tokio::test(start_paused = true)]
async fn a_file_goes_into_the_next_generation_once_while_changes_wait_to_go_into_this_one() {
    let (_, devices) = devices(1).await;
    let a = &devices[0];
    attach(a, &id()).await;
    a.synced().await;
    a.made(task("一")).await.unwrap();
    until(|| a.unsent() == 0).await;
    a.encrypt(PASSWORD).await.unwrap();
    let h = pointed_to_be(a);
    a.made(task("等着一起写进网盘")).await.unwrap();
    a.there().await;
    assert_eq!(a.view.asked_in(&format!("{h}/files")), 1);
}

#[tokio::test(start_paused = true)]
async fn a_file_cut_short_in_the_drive_is_whole_in_the_next_generation() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let f = id();
    attach(b, &f).await;
    all_same(&devices).await;
    store.cut_short(&format!("g/files/{f}"));
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
    assert_eq!(a.st.files.read(file(&f), size("你好")).unwrap(), "你好".as_bytes());
}

#[tokio::test(start_paused = true)]
async fn encrypting_is_asked_for_offline_too_and_left_where_another_device_was_first() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    all_same(&devices).await;
    a.view.set_offline(true);
    a.encrypt("only on this one").await.unwrap();
    b.encrypt(PASSWORD).await.unwrap();
    b.there().await;
    a.view.set_offline(false);
    a.locked().await;
    a.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
    assert_eq!((a.generation(), a.moving()), (b.generation(), false));
    // With no other before it, it is done once the drive is back.
    a.view.set_offline(true);
    a.decrypt().await.unwrap();
    a.view.set_offline(false);
    a.there().await;
    assert!(!pointed(&store).encrypted);
}

#[tokio::test(flavor = "multi_thread")]
async fn encrypting_called_off_just_as_it_goes_on_leaves_no_drive_that_does_not_open() {
    // Held at each write in turn, called off there, and begun again with another password.
    for nth in 0..4 {
        for again in [false, true] {
            let (store, devices) = devices(1).await;
            let a = &devices[0];
            a.view.create("g/snapshots/0.db.gz", &super::super::snapshot::take(a.db(), &a.dir).unwrap()).unwrap();
            a.made(task("一")).await.unwrap();
            a.synced().await;
            let mut gate = a.view.gate_next_write();
            a.encrypt(PASSWORD).await.unwrap();
            arrived(gate.arrived).await;
            for _ in 0..nth {
                let next = a.view.gate_next_write();
                gate.open.send(()).unwrap();
                gate = next;
                arrived(gate.arrived).await;
            }
            a.stay().await;
            if again {
                a.encrypt("another password").await.unwrap();
            }
            gate.open.send(()).unwrap();
            until(|| !a.moving()).await;
            a.synced().await;
            a.there().await;
            // Too late once its last commit is going in.
            let (too_late, opens) = (nth == 3, if nth == 3 { PASSWORD } else { "another password" });
            assert_eq!(pointed(&store).encrypted, again || too_late, "{nth}");
            assert_eq!(alone(&store).joined(&store, with(Some(opens))).await.unwrap().titles(), a.titles(), "{nth}");
        }
    }
}

#[tokio::test(start_paused = true)]
async fn an_encrypted_history_goes_on_in_plain_only_where_someone_with_its_key_had_it_go() {
    let (store, devices) = devices(3).await;
    let [a, b, c] = &devices[..] else { unreachable!() };
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    for d in [b, c] {
        d.locked().await;
        d.unlock(PASSWORD).await.unwrap();
    }
    all_same(&devices).await;
    let h = a.generation();
    // Whoever can write into the drive has it point to data of their own, in plain.
    let theirs = id();
    a.view.create(&format!("{theirs}/snapshots/0.db.gz"), &super::super::snapshot::take(a.db(), &a.dir).unwrap()).unwrap();
    let forged = Place { from: vec!["g".into(), h.clone()], ..Place::first(theirs.clone(), false) };
    let pointer = store.replace(POINTER, &forged.pointer());
    b.made(task("不该明文写进网盘")).await.unwrap();
    until(|| b.st.drive.stopped().is_some()).await;
    assert_eq!(b.st.drive.stopped().unwrap(), Trouble::Replaced.message());
    assert!(!store.paths().iter().any(|p| p.starts_with(&format!("{theirs}/log"))));
    store.replace(POINTER, &pointer);

    // As it is turned off by one that syncs, another away till all there was is gone goes there.
    c.view.set_offline(true);
    a.decrypt().await.unwrap();
    a.there().await;
    assert_eq!((a.encrypted(), pointed(&store).encrypted), (false, false));
    a.view.clear(&h).unwrap();
    c.view.set_offline(false);
    c.made(task("回来后加的")).await.unwrap();
    c.synced().await;
    a.synced().await;
    assert_same_in(a.db(), c.db(), None);
    assert_eq!((c.encrypted(), c.generation()), (false, a.generation()));
    assert_eq!(alone(&store).joined(&store, on(true)).await.unwrap().titles(), a.titles());
}

#[tokio::test(start_paused = true)]
async fn a_new_password_or_recovery_code_takes_the_place_of_the_one_before_alone() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    assert_eq!(a.opens_by(json!({ "password": "another one" })).await.unwrap_err().code(), "conflict");
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    let opens = async |secret: &str| {
        let r = alone(&store).joined(&store, with(Some(secret))).await;
        r.map_err(|e| assert_eq!(e.code(), "invalid")).is_ok()
    };
    a.opens_by(json!({ "password": "another one" })).await.unwrap();
    assert_eq!([opens(PASSWORD).await, opens("another one").await, opens(CODE).await], [false, true, true]);
    a.opens_by(json!({ "recovery": "AAAA-BBBB-CCCC-DDDD" })).await.unwrap();
    assert_eq!([opens(CODE).await, opens("another one").await, opens("aaaabbbbccccdddd").await], [false, true, true]);
    for not_one in [json!({ "password": "short" }), json!({ "recovery": "AAAA-BBBB" })] {
        assert_eq!(a.opens_by(not_one).await.unwrap_err().code(), "invalid");
    }
}

#[tokio::test(start_paused = true)]
async fn a_new_password_is_for_the_data_there_is_in_the_drive_now_or_for_none() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
    // It is encrypted anew while the other is away.
    b.view.set_offline(true);
    a.decrypt().await.unwrap();
    a.there().await;
    a.encrypt("the one from now on").await.unwrap();
    a.there().await;
    b.view.set_offline(false);
    assert_eq!(b.opens_by(json!({ "password": "another one" })).await.unwrap_err().code(), "conflict");
    b.locked().await;
    assert_eq!(b.unlock("another one").await.unwrap_err().code(), "invalid");
    b.unlock("the one from now on").await.unwrap();
    all_same(&devices).await;
    b.opens_by(json!({ "password": "another one" })).await.unwrap();
    assert!(alone(&store).joined(&store, with(Some("another one"))).await.is_ok());
}

#[tokio::test(start_paused = true)]
async fn a_password_changed_before_the_app_noted_that_the_first_generation_is_there_stays() {
    let store = Arc::new(Store::default());
    let a = alone(&store);
    let gate = a.view.gate_next_write_in("snapshots");
    setup::turn_on(&a.st, &a.dir, setup::TurnOn { encryption: Some(by(PASSWORD)), ..on(false) }, a.view.clone()).await.unwrap();
    arrived(gate.arrived).await;
    let settings = std::fs::read(a.dir.join("sync.json")).unwrap();
    gate.open.send(()).unwrap();
    until(|| !a.drive().status().enabling).await;
    a.opens_by(json!({ "password": "another one" })).await.unwrap();
    // As if it had stopped in between.
    a.drive().stop().await;
    std::fs::write(a.dir.join("sync.json"), settings).unwrap();
    a.db().hold(|c| c.execute("UPDATE sync_state SET made = 0", [])).unwrap();
    a.start().await;
    until(|| !a.drive().status().enabling).await;
    a.made(task("再次打开后加的")).await.unwrap();
    a.synced().await;
    assert_eq!(alone(&store).joined(&store, with(Some("another one"))).await.unwrap().titles(), a.titles());
}

#[tokio::test(start_paused = true)]
async fn nothing_is_encrypted_with_a_key_the_drive_did_not_keep() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    a.made(task("一")).await.unwrap();
    a.synced().await;
    // Of the two it is wrapped in, one at a time.
    for nth in 0..2 {
        let mut gate = a.view.gate_next_write_in("keys");
        a.encrypt(PASSWORD).await.unwrap();
        arrived(gate.arrived).await;
        for _ in 0..nth {
            let next = a.view.gate_next_write_in("keys");
            gate.open.send(()).unwrap();
            gate = next;
            arrived(gate.arrived).await;
        }
        a.view.fail_writes([Fault::NotKept]);
        gate.open.send(()).unwrap();
        a.there().await;
        for secret in [PASSWORD, CODE] {
            assert!(alone(&store).joined(&store, with(Some(secret))).await.is_ok(), "{nth}");
        }
        a.decrypt().await.unwrap();
        a.there().await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn files_only_in_the_drive_and_those_another_device_was_still_to_upload_are_in_the_new_one_too() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let (theirs, late) = (id(), id());
    attach(b, &theirs).await;
    all_same(&devices).await;
    assert!(!a.st.files.is_here(file(&theirs)).unwrap());
    // Attached before it is there: it goes later, or not at all by then.
    b.view.refuse("g/files", true);
    attach(b, &late).await;
    until(|| b.unsent() == 0).await;
    a.drive().pull();
    until(|| a.titles().len() == 2).await;
    let gate = a.view.gate_next_write_in("snapshots");
    a.encrypt(PASSWORD).await.unwrap();
    arrived(gate.arrived).await;
    let h = pointed_to_be(a);
    assert!(store.paths().contains(&format!("{h}/files/{theirs}")) && !store.paths().contains(&format!("{h}/files/{late}")));
    assert!(!a.st.files.is_here(file(&theirs)).unwrap(), "carried over, not kept");
    // There by the time another commit has it looked for again.
    b.view.refuse("g/files", false);
    b.made(task("又加了一个")).await.unwrap();
    b.synced().await;
    gate.open.send(()).unwrap();
    a.there().await;
    assert!(store.paths().contains(&format!("{h}/files/{late}")));
}

#[tokio::test(start_paused = true)]
async fn what_was_written_where_a_generation_was_cleared_is_not_taken_to_be_in_the_drive_as_the_app_starts_again() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    b.synced().await;
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    a.view.clear("g").unwrap();
    // It looked at the drive just before.
    b.made(task("刚加的")).await.unwrap();
    b.locked().await;
    assert_eq!(numbers_in(&store, "g"), [1], "an object store has no folders to be gone");
    b.drive().stop().await;
    b.start().await;
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
    assert_eq!(a.titles().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_generation_that_has_ended_is_written_into_by_no_device_however_it_got_there() {
    // The last commit has the number a snapshot is kept at; and a device far behind, or away till that generation was all it could go by.
    let (store, devices) = devices_with(3, 4).await;
    let [a, b, c] = &devices[..] else { unreachable!() };
    for d in [b, c] {
        d.view.set_offline(true);
        d.made(task("离线时加的")).await.unwrap();
    }
    for _ in 0..3 {
        a.made(task("一")).await.unwrap();
        a.synced().await;
    }
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    let (h, there) = (a.generation(), a.view.get(POINTER).unwrap().unwrap());
    assert_eq!(numbers_in(&store, "g"), [1, 2, 3, 4]);
    // As when whoever moved it was cut short before `nexttodo.json` said so.
    store.replace(POINTER, &pointer("g"));
    b.view.set_offline(false);
    b.locked().await;
    assert_eq!((numbers_in(&store, "g"), b.view.get(POINTER).unwrap().unwrap()), (vec![1, 2, 3, 4], there.clone()));
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices[..2]).await;

    a.decrypt().await.unwrap();
    a.there().await;
    let ended = numbers_in(&store, &h);
    a.view.clear("g").unwrap();
    store.replace(POINTER, &there);
    c.view.set_offline(false);
    c.locked().await;
    c.unlock(PASSWORD).await.unwrap();
    c.synced().await;
    all_same(&devices).await;
    assert_eq!((numbers_in(&store, &h), c.generation(), c.titles().len()), (ended, a.generation(), 5));
}

/// The generation `d` is moving the history to.
fn pointed_to_be(d: &Device) -> String {
    setup::kept(&d.dir).unwrap().unwrap().moving().unwrap().id.clone()
}

#[tokio::test(start_paused = true)]
async fn a_pointer_put_there_late_is_put_right_and_a_device_held_up_by_a_broken_commit_goes_on() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    b.view.set_offline(true);
    a.made(task("一")).await.unwrap();
    a.synced().await;
    let whole = a.view.get("g/log/1.json").unwrap().unwrap();
    store.cut_short("g/log/1.json");
    b.view.set_offline(false);
    b.drive().pull();
    until(|| b.drive().status().problem.is_some_and(|p| p == Trouble::Broken.message())).await;
    a.encrypt(PASSWORD).await.unwrap();
    a.there().await;
    let (h, there) = (a.generation(), a.view.get(POINTER).unwrap().unwrap());
    b.locked().await;
    b.unlock(PASSWORD).await.unwrap();
    all_same(&devices).await;
    drop(whole);

    for restarts in [false, true] {
        store.replace(POINTER, &pointer("g"));
        if restarts {
            for d in &devices {
                d.drive().stop().await;
                d.start().await;
            }
        }
        a.made(task("二")).await.unwrap();
        all_same(&devices).await;
        assert_eq!((a.generation(), a.view.get(POINTER).unwrap().unwrap()), (h.clone(), there.clone()));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_snapshot_that_comes_late_takes_nothing_from_the_one_the_history_goes_on_from() {
    let (store, devices) = devices(2).await;
    let (a, b) = (&devices[0], &devices[1]);
    let gate = a.view.gate_next_write_in("snapshots");
    a.encrypt(PASSWORD).await.unwrap();
    arrived(gate.arrived).await;
    a.view.fail_writes([Fault::Late]);
    b.made(task("抢在前面的")).await.unwrap();
    b.synced().await;
    gate.open.send(()).unwrap();
    a.there().await;
    store.late_ones_come();
    let new = alone(&store).joined(&store, with(Some(PASSWORD))).await.unwrap();
    assert_eq!((new.titles().len(), new.titles()), (1, a.titles()));
}

#[tokio::test(start_paused = true)]
async fn the_drive_reached_another_way_as_it_is_encrypted_opens_with_the_password_there() {
    let (old, devices) = devices(1).await;
    let a = &devices[0];
    attach(a, &id()).await;
    a.view.create("g/snapshots/0.db.gz", &super::super::snapshot::take(a.db(), &a.dir).unwrap()).unwrap();
    a.synced().await;
    // A copy of the folder from before.
    let new = Arc::new(Store::default());
    let (from, to) = (View::new(old.clone()), View::new(new.clone()));
    for path in old.paths() {
        to.create(&path, &from.get(&path).unwrap().unwrap()).unwrap();
    }
    a.view.refuse(&format!("{}/files", "g"), false);
    a.view.fail_writes([Fault::Refused; 40]);
    a.encrypt(PASSWORD).await.unwrap();
    until(|| a.drive().status().problem.is_some()).await;
    setup::change(&a.st, &a.dir, config(), Arc::new(View::new(new.clone()))).await.unwrap();
    a.synced().await;
    let b = device(own(), &new, model(2), data_dir());
    until(|| pointed(&new).encrypted).await;
    let b = b.joined(&new, with(Some(PASSWORD))).await.unwrap();
    assert_same_in(a.db(), b.db(), None);
}

#[tokio::test(start_paused = true)]
async fn many_files_keep_to_the_drives_pace_after_the_first() {
    let (store, devices) = devices(1).await;
    let a = &devices[0];
    *a.view.between_files.lock().unwrap() = Duration::from_secs(12);
    for _ in 0..70 {
        attach(a, &id()).await;
    }
    let files = || i32::try_from(store.paths().iter().filter(|p| p.contains("/files/")).count()).unwrap();
    tokio::time::sleep(Duration::from_secs(30)).await;
    let first = files();
    tokio::time::sleep(Duration::from_secs(60)).await;
    let then = files();
    assert!((60..=64).contains(&first) && (4..=6).contains(&(then - first)), "{first} at first, {then} a minute after");
    tokio::time::sleep(Duration::from_secs(120)).await;
    assert_eq!(files(), 70);
}
