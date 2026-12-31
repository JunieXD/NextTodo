//! Devices syncing at random through a drive that goes wrong (docs/random-tests.md#借网盘同步).

use rand::rngs::ChaCha8Rng;
use rand::{RngExt, SeedableRng};
use tokio::task::JoinHandle;

use super::*;

/// How many steps a run has.
const STEPS: usize = 60;

fn var(name: &str, usually: u64) -> u64 {
    std::env::var(name).map_or(usually, |v| v.parse().unwrap())
}

#[tokio::test(start_paused = true)]
async fn each_change_goes_in_once_and_the_devices_end_the_same_whatever_goes_wrong() {
    let seed = var("RANDOM_SEED", 1231);
    for run in 0..var("DRIVE_RUNS", 6) {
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

async fn at_random(rng: &mut ChaCha8Rng) {
    let (store, devices) = devices(3).await;
    let (mut tasks, mut made): (Vec<String>, Vec<(MutationId, JoinHandle<bool>)>) = Default::default();
    let mut cut = false;
    for step in 0..STEPS {
        let d = &devices[rng.random_range(0..3)];
        match rng.random_range(0..20) {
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
                d.start().await;
            }
            // A commit one device has and another is still to read.
            11 | 12 if !cut => {
                let (most, least) = devices.iter().map(Device::applied).fold((0, i64::MAX), |(a, b), n| (a.max(n), b.min(n)));
                if least < most {
                    store.cut_short(&format!("g/log/{most}.json"));
                    cut = true;
                }
            }
            _ => {
                let known = (!tasks.is_empty()).then(|| tasks[rng.random_range(0..tasks.len())].clone());
                let ops = match (rng.random_range(0..10), known) {
                    (0..=2, Some(t)) => json!([{ "op": "task.update", "id": t, "title": format!("第 {step} 步改的") }]),
                    (3, Some(t)) => json!([{ "op": "task.update", "id": t, "done": true }]),
                    (4, Some(t)) => json!([{ "op": "task.delete", "id": t }]),
                    (5, _) if !made.is_empty() => json!([{ "op": "undo", "mutation": made[rng.random_range(0..made.len())].0 }]),
                    (6 | 7, Some(t)) => {
                        let (file, text) = (id(), format!("第 {step} 步的文件"));
                        d.upload(&file, &text).await.unwrap();
                        json!([{ "op": "attachment.add", "id": file, "name": "a.txt", "type": "text/plain", "size": size(&text), "task_id": t }])
                    }
                    _ => {
                        tasks.push(id());
                        json!([{ "op": "task.create", "id": tasks.last(), "title": format!("第 {step} 步加的") }])
                    }
                };
                let m: Mutation = serde_json::from_value(json!({ "id": id(), "ops": ops })).unwrap();
                made.push((m.id, change(d, m)));
            }
        }
        tokio::time::sleep(Duration::from_millis(rng.random_range(0..20_000))).await;
    }
    for d in &devices {
        d.view.set_offline(false);
        // Opened again, it sees whether another asks for a snapshot.
        d.ahead.fetch_add(3600 * 1000, Ordering::SeqCst);
        d.drive().pull();
    }
    let stuck = || devices.iter().map(|d| (d.applied(), d.drive().status().problem)).collect::<Vec<_>>();
    let mut taken = Vec::new();
    for (id, made) in made {
        let Ok(made) = tokio::time::timeout(Duration::from_secs(4 * 3600), made).await else { panic!("{:?} {:?}", stuck(), store.paths()) };
        taken.push((id, made.unwrap()));
    }
    let commits = i64::try_from(log(&store).len()).unwrap();
    let late = Instant::now() + Duration::from_secs(2 * 3600);
    while devices.iter().any(|d| d.applied() < commits) {
        assert!(Instant::now() < late, "{:?} of {commits}", stuck());
        tokio::time::sleep(Duration::from_secs(10)).await;
    }
    assert_same(&devices);
    for (id, taken) in taken {
        let there = devices[0].count(&format!("SELECT count(*) FROM mutations WHERE id = '{id}'"));
        assert_eq!(there, i64::from(taken), "{id}");
    }
}
