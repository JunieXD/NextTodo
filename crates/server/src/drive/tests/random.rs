//! Devices syncing at random through a drive that goes wrong (docs/random-tests.md#借网盘同步).

use std::collections::HashMap;

use nexttodo_core::ops::Op;
use rand::rngs::ChaCha8Rng;
use rand::{RngExt, SeedableRng};
use tokio::task::JoinHandle;

use super::super::unsent;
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
    let mut pages: Vec<Page> = devices.iter().map(Page::whole).collect();
    let (mut tasks, mut folders, mut made): (Vec<String>, Vec<String>, Vec<Random>) = Default::default();
    // The number each task was given first.
    let mut numbers: HashMap<String, i64> = HashMap::new();
    let mut cut = false;
    for step in 0..var("RANDOM_STEPS", STEPS) {
        let on = rng.random_range(0..3);
        let d = &devices[on];
        match rng.random_range(0..24) {
            0 => d.view.fail_writes([Fault::AnswerLost]),
            1 => d.view.fail_writes([Fault::RequestLost]),
            2 => d.view.fail_writes([Fault::Refused]),
            3 => d.view.lose_read(&format!("g/log/{}.json", d.applied() + 1)),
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
                let (most, least) = devices.iter().map(Device::applied).fold((0, i64::MAX), |(a, b), n| (a.max(n), b.min(n)));
                if least < most {
                    store.cut_short(&format!("g/log/{most}.json"));
                    cut = true;
                }
            }
            13 => d.unnumbered(),
            _ => {
                let (task, folder) = (any(rng, &tasks), any(rng, &folders));
                let mut undoes = None;
                let ops = match (rng.random_range(0..20), task) {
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
                let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops })).unwrap();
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
        d.view.set_offline(false);
        d.view.fail_no_more();
        // Opened again, it sees whether another asks for a snapshot.
        d.ahead.fetch_add(3600 * 1000, Ordering::SeqCst);
        d.drive().pull();
    }
    let stuck = || devices.iter().map(|d| (d.applied(), d.unsent(), d.drive().status().problem)).collect::<Vec<_>>();
    let mut taken = Vec::new();
    for Random { id, device, undoes, made } in made {
        let Ok(made) = tokio::time::timeout(Duration::from_secs(4 * 3600), made).await else { panic!("{:?} {:?}", stuck(), store.paths()) };
        taken.push((id, device, undoes, made.unwrap()));
    }
    let late = Instant::now() + Duration::from_secs(4 * 3600);
    let through = || {
        let last = numbers_in(&store).max().unwrap_or(0);
        devices.iter().all(|d| d.unsent() == 0 && d.count("SELECT count(*) FROM to_upload") == 0 && d.applied() == last)
    };
    while !through() {
        assert!(Instant::now() < late, "{:?} of {}", stuck(), log(&store).len());
        tokio::time::sleep(Duration::from_secs(10)).await;
    }
    assert_same(&devices);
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
