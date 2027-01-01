//! Devices syncing at random through a drive that goes wrong (docs/random-tests.md#借网盘同步).

use std::collections::HashMap;

use nexttodo_core::ops::Op;
use rand::rngs::ChaCha8Rng;
use rand::{RngExt, SeedableRng};
use tokio::task::JoinHandle;

use super::super::unsent;
use super::encryption::{PASSWORD, pointed};
use super::*;

/// How many steps a run has, and every how many commits a snapshot is kept.
const STEPS: u64 = 80;
const EVERY: i64 = 8;

fn var(name: &str, usually: u64) -> u64 {
    std::env::var(name).map_or(usually, |v| v.parse().unwrap())
}

#[tokio::test(start_paused = true)]
async fn each_change_goes_in_once_and_the_devices_end_the_same_whatever_goes_wrong() {
    let seed = var("RANDOM_SEED", 1231);
    for run in var("DRIVE_FROM", 0)..var("DRIVE_RUNS", 6) {
        let mut rng = ChaCha8Rng::seed_from_u64(seed);
        rng.set_stream(run);
        println!("seed {seed}, run {run}");
        at_random(&mut rng).await;
    }
}

/// Makes `m` on the device of `st` as its page does: again, should the sync task end before it is answered. Whether it was
/// taken, not turned down.
fn change(d: &Device, m: Mutation) -> JoinHandle<bool> {
    let (st, maker) = (d.st.clone(), d.maker());
    crate::spawn(async move {
        loop {
            if let Some(drive) = st.drive.current().await {
                match drive.mutate(maker.clone(), m.clone(), None, None).await {
                    Ok(_) => return true,
                    Err(e) if e.code() == "internal" => {}
                    Err(_) => return false,
                }
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    })
}

/// A change made at random, and what it undoes, if that is all it does.
struct Random {
    id: MutationId,
    device: usize,
    undoes: Option<MutationId>,
    made: JoinHandle<bool>,
}

fn any<T: Clone>(rng: &mut ChaCha8Rng, of: &[T]) -> Option<T> {
    (!of.is_empty()).then(|| of[rng.random_range(0..of.len())].clone())
}

async fn at_random(rng: &mut ChaCha8Rng) {
    let (store, devices) = devices_with(3, EVERY).await;
    devices[0].view.create("g/snapshots/0.db.gz", &super::super::snapshot::take(devices[0].db(), &devices[0].dir).unwrap()).unwrap();
    devices[0].installs_plugin().await;
    caught_up(&store, &devices).await;
    let Value::Text(generation) = dump(devices[0].db(), "SELECT package ->> '$.generation' FROM plugins")[0][0].clone() else {
        panic!("installed")
    };
    let mut pages: Vec<Page> = devices.iter().map(Page::whole).collect();
    let (mut tasks, mut folders, mut made): (Vec<String>, Vec<String>, Vec<Random>) = Default::default();
    // The number each task was given first.
    let mut numbers: HashMap<String, i64> = HashMap::new();
    let mut cut = false;
    for step in 0..var("RANDOM_STEPS", STEPS) {
        let on = rng.random_range(0..3);
        let d = &devices[on];
        match rng.random_range(0..28) {
            0 => d.view.fail_writes([Fault::AnswerLost]),
            1 => d.view.fail_writes([Fault::RequestLost]),
            2 => d.view.fail_writes([Fault::Refused]),
            3 => d.view.lose_read(&format!("{}/log/{}.json", d.generation(), d.applied() + 1)),
            4 | 5 => d.view.set_offline(true),
            6 => d.view.set_limited(true),
            7 | 8 => d.view.set_offline(false),
            // Closed for an hour, or frozen; and opened again, a request it made still on its way.
            9 => _ = d.ahead.fetch_add(3600 * 1000, Ordering::SeqCst),
            10 => {
                d.drive().stop().await;
                // Or closed as the changes made here were taken back.
                if rng.random_bool(0.5) {
                    d.db().hold(|c| unsent::without(c).unwrap());
                }
                d.start_with(EVERY).await;
            }
            // A commit one device has and another is still to read.
            11 | 12 if !cut => {
                let g = d.generation();
                let most = devices.iter().filter(|d| d.generation() == g).map(Device::applied).max().expect("this one");
                let commit = format!("{g}/log/{most}.json");
                if d.applied() < most && store.paths().contains(&commit) {
                    store.cut_short(&commit);
                    cut = true;
                }
            }
            13 => d.unnumbered(),
            // Turned down as the drive is out of reach, or while it is at it.
            14 if d.moving() => d.stay().await,
            14 if d.encrypted() => _ = d.decrypt().await,
            14 => _ = d.encrypt(PASSWORD).await,
            15 => _ = d.unlock(PASSWORD).await,
            16 => d.view.fail_writes([Fault::Late]),
            17 => store.late_ones_come(),
            // Left to sync only when asked, and by itself again.
            18 => d.set_auto(rng.random_bool(0.5)).await,
            19 => d.drive().ask(),
            _ => {
                let (task, folder) = (any(rng, &tasks), any(rng, &folders));
                let (mut undoes, mut plugin) = (None, None);
                let ops = match (rng.random_range(0..22), task) {
                    (0..=2, Some(t)) => json!([{ "op": "task.update", "id": t, "title": format!("第 {step} 步改的") }]),
                    (3 | 4, Some(t)) => json!([{ "op": "task.update", "id": t, "done": true, "today": "2026-12-31" }]),
                    (5, Some(t)) => json!([{ "op": "task.delete", "id": t }]),
                    (6 | 7, Some(t)) => json!([{ "op": "task.update", "id": t, "folder_id": folder }]),
                    (8 | 9, Some(t)) => json!([{ "op": "dep.add", "before": t, "after": any(rng, &tasks) }]),
                    (10, Some(t)) => {
                        let (file, text) = (id(), format!("第 {step} 步的文件"));
                        d.upload(&file, &text).await.unwrap();
                        json!([{ "op": "attachment.add", "id": file, "name": "a.txt", "type": "text/plain", "size": size(&text), "task_id": t }])
                    }
                    (11 | 12, _) if !made.is_empty() => {
                        undoes = Some(made[rng.random_range(0..made.len())].id);
                        json!([{ "op": "undo", "mutation": undoes }])
                    }
                    (13, _) => {
                        folders.push(id());
                        json!([{ "op": "folder.create", "id": folders.last(), "name": format!("第 {step} 步建的"), "parent_id": folder }])
                    }
                    (14, _) if folder.is_some() => json!([{ "op": "folder.delete", "id": folder }]),
                    (15, _) if folder.is_some() => json!([{ "op": "folder.update", "id": folder, "parent_id": any(rng, &folders) }]),
                    (20 | 21, _) => {
                        // An older page doesn't say which plugin did.
                        plugin = rng.random_bool(0.8).then_some("file/habit-tracker");
                        let key = ["week", "records"][rng.random_range(0..2)];
                        let value = rng.random_bool(0.8).then(|| json!({ "step": step, "days": vec![1; rng.random_range(0..40)] }));
                        json!([{ "op": "plugin.set", "plugin": "file/habit-tracker", "generation": generation, "key": key, "value": value }])
                    }
                    _ => {
                        tasks.push(id());
                        let mut create =
                            json!({ "op": "task.create", "id": tasks.last(), "title": format!("第 {step} 步加的"), "folder_id": folder });
                        if rng.random_bool(0.3) {
                            create["due"] = json!({ "date": "2026-12-31", "repeat": { "every": 1, "unit": "day", "from": "due" } });
                        }
                        json!([create])
                    }
                };
                let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops, "plugin": plugin })).unwrap();
                assert!(!matches!(m.ops[..], [Op::Undo { .. }]) || undoes.is_some());
                made.push(Random { id: m.id, device: on, undoes, made: change(d, m) });
            }
        }
        tokio::time::sleep(Duration::from_millis(rng.random_range(0..20_000))).await;
        for (d, page) in devices.iter().zip(&mut pages) {
            for row in dump(d.db(), "SELECT id, number FROM tasks") {
                let [Value::Text(id), Value::Integer(n)] = &row[..] else { unreachable!() };
                assert_eq!(numbers.entry(id.clone()).or_insert(*n), n, "a task keeps the number it was given");
            }
            if rng.random_bool(0.5) && page.hears(d) {
                assert_eq!(*page, Page::whole(d), "a page told of each change has what there is");
            }
        }
    }
    for d in &devices {
        d.set_auto(true).await;
        d.view.set_offline(false);
        d.view.fail_no_more();
        // Opened again, it sees whether another asks for a snapshot.
        d.ahead.fetch_add(3600 * 1000, Ordering::SeqCst);
        d.drive().pull();
    }
    store.late_ones_come();
    let stuck = || devices.iter().map(|d| (d.applied(), d.unsent(), d.drive().status().problem)).collect::<Vec<_>>();
    let mut taken = Vec::new();
    for Random { id, device, undoes, made } in made {
        let waiting = async {
            // What is to be in the drive first waits for what opens it.
            loop {
                for d in &devices {
                    let _ = d.unlock(PASSWORD).await;
                }
                tokio::time::sleep(Duration::from_secs(10)).await;
            }
        };
        let made = tokio::select! {
            made = tokio::time::timeout(Duration::from_secs(4 * 3600), made) => made,
            () = waiting => unreachable!(),
        };
        let Ok(made) = made else { panic!("{:?} {:?}", stuck(), store.paths()) };
        taken.push((id, device, undoes, made.unwrap()));
    }
    let late = Instant::now() + Duration::from_secs(4 * 3600);
    let through = || {
        let g = pointed(&store).id;
        // The last one, or the one it begins after.
        let last = numbers_in(&store, &g).into_iter().chain(snapshots_in(&store, &g)).max().unwrap_or(0);
        let here = |d: &Device| d.generation() == g && d.applied() == last && !d.moving();
        devices.iter().all(|d| here(d) && d.unsent() == 0 && d.count("SELECT count(*) FROM to_upload") == 0)
    };
    while !through() {
        assert!(Instant::now() < late, "{:?} of {:?}", stuck(), log(&store));
        for d in &devices {
            let _ = d.unlock(PASSWORD).await;
        }
        tokio::time::sleep(Duration::from_secs(10)).await;
    }
    assert_same(&devices);
    println!("moved {} times, {} files", pointed(&store).from.len(), devices[0].count("SELECT count(*) FROM files WHERE NOT staged"));
    // A device joining has the same, and all the files are there for it.
    let here = Reached { plain: Arc::new(View::new(store.clone())), ..devices[0].drive().reached() };
    let (path, there) = (devices[0].dir.join("joining.db"), setup::read_all(here.remote().as_ref(), &here.generation).unwrap());
    setup::put_together(&path, &pointed(&store), there).unwrap();
    assert_same_in(devices[0].db(), &Db::open(&path).unwrap(), None);
    for (file, size) in devices[0].db().hold(|c| store::shared_files(c).unwrap()) {
        let there = here.remote().get(&super::super::commit::file_path(&here.generation, file)).unwrap();
        assert_eq!(there.map(|b| b.len()), Some(size.get() as usize), "{file}");
    }
    // Each change taken is there, or was told to have come to nothing on the device it was made on, unless it was undone there too.
    let there = |id: MutationId| devices[0].count(&format!("SELECT count(*) FROM mutations WHERE id = '{id}'"));
    let dropped: Vec<(usize, MutationId)> = (0..)
        .zip(&devices)
        .flat_map(|(i, d)| {
            let items =
                d.db().hold(|c| c.prepare("SELECT item FROM dropped").unwrap().query_map([], unsent::item).unwrap().collect::<Vec<_>>());
            items.into_iter().map(move |item| (i, item.unwrap().id().unwrap()))
        })
        .collect();
    let undone: Vec<MutationId> =
        taken.iter().filter(|(id, .., taken)| *taken && there(*id) == 0).filter_map(|(_, _, undoes, _)| *undoes).collect();
    for (id, device, undoes, taken) in taken {
        let told = dropped.contains(&(device, id));
        assert!(!told || there(id) == 0, "{id}");
        if !taken {
            assert!(there(id) == 0 && !told, "{id} was turned down");
        } else if there(id) == 0 && !told {
            assert!(undoes.is_some() || undone.contains(&id), "{id} is nowhere");
        }
    }
    for (d, page) in devices.iter().zip(&mut pages) {
        page.hears(d);
        assert_eq!(*page, Page::whole(d));
        assert!(kept_before(d).is_empty(), "nothing had to be made anew");
    }
}
