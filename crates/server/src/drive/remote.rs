//! The drive as a store of files by path, each written only where none is yet
//! (docs/local/drive.md#只在不存在时写入). Calls block; the sync task makes them on blocking threads.

use std::time::Duration;

/// How writing a file where none may be went.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Created {
    Written,
    /// One was there already, and is left as it is.
    Exists,
}

/// A request that did not go through.
#[derive(Debug)]
pub(crate) enum Failed {
    /// It never reached the drive: nothing was done.
    Unsent(String),
    /// Turned away, not done either, for asking too often: to be asked less.
    #[cfg_attr(target_family = "wasm", expect(dead_code, reason = "the browser reaches no drive"))]
    Limited(String),
    /// It was sent, and may or may not have been done.
    Unknown(String),
}

impl Failed {
    pub(crate) fn message(&self) -> &str {
        match self {
            Failed::Unsent(m) | Failed::Limited(m) | Failed::Unknown(m) => m,
        }
    }

    /// The same, where it doesn't matter whether that request was done: what it was for is not.
    #[cfg(not(target_family = "wasm"))]
    pub(crate) fn not_done(self) -> Failed {
        match self {
            Failed::Unknown(m) => Failed::Unsent(m),
            f => f,
        }
    }
}

pub(crate) trait Remote: Send + Sync {
    /// The file at `path`, `None` when there is none.
    fn get(&self, path: &str) -> Result<Option<Vec<u8>>, Failed>;
    /// Writes `body` at `path` unless a file is there.
    fn create(&self, path: &str, body: &[u8]) -> Result<Created, Failed>;
    /// Writes `body` at `path`, in place of what is there: for what may come late, being the same whoever writes it.
    fn replace(&self, path: &str, body: &[u8]) -> Result<(), Failed>;
    /// Deletes the file at `path`; one already gone is no error.
    fn delete(&self, path: &str) -> Result<(), Failed>;
    /// Deletes folder `dir` with everything in it: on an object store a folder is only what the names of its files begin with, and goes
    /// once they do.
    fn clear(&self, dir: &str) -> Result<(), Failed> {
        for name in self.list(dir)? {
            self.clear(&format!("{dir}/{name}"))?;
        }
        self.delete(dir)
    }
    /// The names of the files and folders in folder `dir`.
    fn list(&self, dir: &str) -> Result<Vec<String>, Failed>;
    /// Makes folder `dir`, whose parent is there; one there already is no error. WebDAV writes into
    /// folders that are there only.
    fn mkdir(&self, dir: &str) -> Result<(), Failed>;
    /// Lets go of the connections kept, which may be gone without a word: the device was away for a while.
    fn renew(&self) {}
    /// How often it may be looked at while the app is used here: some drives count the requests
    /// (docs/local/drive.md#用量).
    fn often(&self) -> Duration {
        Duration::from_secs(10)
    }
    /// How far apart files go into it as many do, for the requests it takes to be left for the changes too.
    fn between_files(&self) -> Duration {
        Duration::ZERO
    }
}

/// A drive in memory, for tests: one store several devices share, each through a `View` that can be
/// taken offline, told to lose its next writes, or hold one until the test lets it go on.
#[cfg(test)]
pub(crate) mod memory {
    use std::collections::btree_map::Entry;
    use std::collections::{BTreeMap, VecDeque};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Condvar, Mutex, mpsc};
    use std::time::Duration;

    use super::{Created, Failed, Remote};

    #[derive(Default)]
    pub(crate) struct Store(Mutex<BTreeMap<String, Vec<u8>>>, Mutex<Vec<Late>>);

    /// A write still on its way: where to, whether only where none is, and what.
    type Late = (String, bool, Vec<u8>);

    impl Store {
        /// The writes on their way (`Fault::Late`) come.
        pub(crate) fn late_ones_come(&self) {
            let mut files = self.0.lock().unwrap();
            for (path, only_new, body) in self.1.lock().unwrap().drain(..) {
                if !(only_new && files.contains_key(&path)) {
                    files.insert(path, body);
                }
            }
        }

        pub(crate) fn paths(&self) -> Vec<String> {
            self.0.lock().unwrap().keys().cloned().collect()
        }

        /// Puts `body` in place of the file at `path`, which it gives.
        pub(crate) fn replace(&self, path: &str, body: &[u8]) -> Vec<u8> {
            self.0.lock().unwrap().insert(path.to_owned(), body.to_vec()).expect("there")
        }

        /// Leaves half of the file at `path`.
        pub(crate) fn cut_short(&self, path: &str) {
            let mut files = self.0.lock().unwrap();
            let file = files.get_mut(path).expect("there");
            file.truncate(file.len() / 2);
        }
    }

    #[derive(Clone, Copy, Debug)]
    pub(crate) enum Fault {
        /// The write is done, but its answer is lost.
        AnswerLost,
        /// The write is lost on the way: nothing is done, and no answer comes.
        RequestLost,
        /// The write is turned away: nothing is done, as the answer says.
        Refused,
        /// No answer comes, and the write is done much later (`Store::late_ones_come`).
        Late,
        /// The answer says it is done, and it is not.
        NotKept,
    }

    #[derive(Clone, Copy)]
    enum Odd {
        Lost,
        /// Finds nothing, as one sent before the file was written.
        Early,
    }

    type TurnedAway = fn(String) -> Failed;
    type Held = (String, mpsc::Sender<()>, mpsc::Receiver<()>);

    pub(crate) struct View {
        store: Arc<Store>,
        writes: Mutex<VecDeque<Fault>>,
        /// Files whose next read goes otherwise.
        odd_reads: Mutex<Vec<(String, Odd)>>,
        /// The folder nothing can be written into now, if any.
        full: Mutex<Option<String>>,
        /// How every request is turned away now, if they are.
        away: Mutex<Option<TurnedAway>>,
        /// Requests turned away so.
        refused: AtomicUsize,
        /// All requests, whatever came of them.
        requests: AtomicUsize,
        /// How many requests are to meet before any is answered, and how many are there.
        meeting: (Mutex<(usize, usize)>, Condvar),
        /// The paths asked to be written, in order.
        asked: Mutex<Vec<String>>,
        /// The paths read, in order.
        read: Mutex<Vec<String>>,
        /// The folder whose next write is held, and the gate it is held at.
        gate: Mutex<Option<Held>>,
        /// How far apart files go into it as many do.
        pub(crate) between_files: Mutex<Duration>,
        /// How many more requests go through before it is offline, and whether the answer to the last one is lost, if that writes.
        last: Mutex<Option<(usize, bool)>>,
    }

    /// A write held at the gate: `arrived` once it is there, and it goes on once `open` is sent to.
    pub(crate) struct Gate {
        pub arrived: mpsc::Receiver<()>,
        pub open: mpsc::Sender<()>,
    }

    impl View {
        pub(crate) fn new(store: Arc<Store>) -> View {
            View {
                store,
                writes: Mutex::default(),
                odd_reads: Mutex::default(),
                full: Mutex::default(),
                away: Mutex::default(),
                refused: AtomicUsize::new(0),
                requests: AtomicUsize::new(0),
                meeting: Default::default(),
                asked: Mutex::default(),
                read: Mutex::default(),
                gate: Mutex::default(),
                between_files: Mutex::default(),
                last: Mutex::default(),
            }
        }

        /// The next writes go so.
        pub(crate) fn fail_writes(&self, faults: impl IntoIterator<Item = Fault>) {
            self.writes.lock().unwrap().extend(faults);
        }

        /// No more of them do.
        pub(crate) fn fail_no_more(&self) {
            self.writes.lock().unwrap().clear();
        }

        /// The next read of `path` is lost on the way.
        pub(crate) fn lose_read(&self, path: &str) {
            self.odd_reads.lock().unwrap().push((path.to_owned(), Odd::Lost));
        }

        /// The next read of `path` finds nothing, as one sent before it was written.
        pub(crate) fn read_early(&self, path: &str) {
            self.odd_reads.lock().unwrap().push((path.to_owned(), Odd::Early));
        }

        /// Refuses what is written into folder `dir`, or no longer.
        pub(crate) fn refuse(&self, dir: &str, refuse: bool) {
            *self.full.lock().unwrap() = refuse.then(|| super::super::http::folder(dir));
        }

        /// Reaches the drive with no request, or again.
        pub(crate) fn set_offline(&self, offline: bool) {
            *self.last.lock().unwrap() = None;
            *self.away.lock().unwrap() = offline.then_some(Failed::Unsent);
        }

        /// Reaches the drive with `n` more requests, and with none after them; the answer to the last one is `lost`, if that writes.
        pub(crate) fn offline_after(&self, n: usize, lost: bool) {
            *self.last.lock().unwrap() = Some((n, lost));
        }

        /// Whether some of those are left to go through.
        pub(crate) fn still_to_go_offline(&self) -> bool {
            self.last.lock().unwrap().is_some()
        }

        /// Has the drive turn every request away for being too many, or no longer.
        pub(crate) fn set_limited(&self, limited: bool) {
            *self.away.lock().unwrap() = limited.then_some(Failed::Limited);
        }

        pub(crate) fn refused(&self) -> usize {
            self.refused.load(Ordering::SeqCst)
        }

        /// How many requests there were since last asked.
        pub(crate) fn requests(&self) -> usize {
            self.requests.swap(0, Ordering::SeqCst)
        }

        /// Answers the next `n` requests only once all of them are there: one waiting for another's answer fails the test.
        pub(crate) fn meet(&self, n: usize) {
            *self.meeting.0.lock().unwrap() = (n, 0);
        }

        /// A request is there: whether its answer is lost, if it writes.
        fn arrive(&self) -> bool {
            self.requests.fetch_add(1, Ordering::SeqCst);
            let mut last = self.last.lock().unwrap();
            let lost = match last.as_mut() {
                Some((0, _)) => {
                    *last = None;
                    *self.away.lock().unwrap() = Some(Failed::Unsent);
                    false
                }
                Some((n, lost)) => {
                    *n -= 1;
                    *n == 0 && *lost
                }
                None => false,
            };
            drop(last);
            let mut meeting = self.meeting.0.lock().unwrap();
            if meeting.1 == meeting.0 {
                return lost;
            }
            meeting.1 += 1;
            self.meeting.1.notify_all();
            let (met, late) = self.meeting.1.wait_timeout_while(meeting, Duration::from_secs(5), |(n, there)| there < n).unwrap();
            drop(met);
            assert!(!late.timed_out(), "the requests did not go at once");
            lost
        }

        /// How a write goes wrong, if it does.
        fn fault(&self, lost: bool) -> Option<Fault> {
            if lost { Some(Fault::AnswerLost) } else { self.writes.lock().unwrap().pop_front() }
        }

        /// How often a file in folder `dir` was asked to be written.
        pub(crate) fn asked_in(&self, dir: &str) -> usize {
            self.asked.lock().unwrap().iter().filter(|p| p.starts_with(&super::super::http::folder(dir))).count()
        }

        /// How often a file in folder `dir` was read, there or not.
        pub(crate) fn read_in(&self, dir: &str) -> usize {
            self.read.lock().unwrap().iter().filter(|p| p.starts_with(&super::super::http::folder(dir))).count()
        }

        pub(crate) fn has_read(&self, path: &str) -> bool {
            self.read.lock().unwrap().iter().any(|p| p == path)
        }

        /// Holds the next write until the gate is opened.
        pub(crate) fn gate_next_write(&self) -> Gate {
            self.gate(String::new())
        }

        /// The same for the next into folder `dir`, whichever that is in.
        pub(crate) fn gate_next_write_in(&self, dir: &str) -> Gate {
            self.gate(super::super::http::folder(dir))
        }

        fn gate(&self, dir: String) -> Gate {
            let (arrived_tx, arrived) = mpsc::channel();
            let (open, open_rx) = mpsc::channel();
            *self.gate.lock().unwrap() = Some((dir, arrived_tx, open_rx));
            Gate { arrived, open }
        }

        /// Holds a write to `path` at the gate, if there is one for it.
        fn hold(&self, path: &str) {
            let gate = self.gate.lock().unwrap().take_if(|(dir, ..)| path.contains(dir.as_str()));
            if let Some((_, arrived, open)) = gate {
                arrived.send(()).unwrap();
                open.recv().unwrap();
            }
        }

        /// Has the write be done later, where that is its fault.
        fn delay(&self, fault: Option<Fault>, path: &str, only_new: bool, body: &[u8]) {
            if let Some(Fault::Late) = fault {
                self.store.1.lock().unwrap().push((path.to_owned(), only_new, body.to_vec()));
            }
        }

        /// Runs request `f`: as `fault` says, or turned away while they are.
        fn request<T>(&self, fault: Option<Fault>, f: impl FnOnce(&mut BTreeMap<String, Vec<u8>>) -> T) -> Result<T, Failed> {
            let mut files = self.store.0.lock().unwrap();
            let away = *self.away.lock().unwrap();
            match (fault, away) {
                (Some(Fault::RequestLost | Fault::Late), _) => Err(Failed::Unknown("no answer".into())),
                (Some(Fault::Refused), _) => Err(Failed::Unsent("refused".into())),
                (Some(Fault::AnswerLost), _) => {
                    f(&mut files);
                    Err(Failed::Unknown("no answer".into()))
                }
                (Some(Fault::NotKept), _) => Ok(f(&mut files.clone())),
                (None, Some(turned_away)) => {
                    self.refused.fetch_add(1, Ordering::SeqCst);
                    Err(turned_away("offline".into()))
                }
                (None, None) => Ok(f(&mut files)),
            }
        }
    }

    impl Remote for View {
        fn get(&self, path: &str) -> Result<Option<Vec<u8>>, Failed> {
            self.arrive();
            self.read.lock().unwrap().push(path.to_owned());
            let odd = {
                let mut odd = self.odd_reads.lock().unwrap();
                odd.iter().position(|(p, _)| p == path).map(|i| odd.remove(i).1)
            };
            match odd {
                Some(Odd::Lost) => self.request(Some(Fault::RequestLost), |_| None),
                Some(Odd::Early) => self.request(None, |_| None),
                None => self.request(None, |files| files.get(path).cloned()),
            }
        }

        fn create(&self, path: &str, body: &[u8]) -> Result<Created, Failed> {
            let lost = self.arrive();
            self.asked.lock().unwrap().push(path.to_owned());
            self.hold(path);
            let refused = self.full.lock().unwrap().as_ref().is_some_and(|dir| path.starts_with(dir));
            let fault = if refused { Some(Fault::Refused) } else { self.fault(lost) };
            self.delay(fault, path, true, body);
            self.request(fault, |files| match files.entry(path.to_owned()) {
                Entry::Occupied(_) => Created::Exists,
                Entry::Vacant(v) => {
                    v.insert(body.to_vec());
                    Created::Written
                }
            })
        }

        fn replace(&self, path: &str, body: &[u8]) -> Result<(), Failed> {
            let lost = self.arrive();
            self.hold(path);
            let fault = self.fault(lost);
            self.delay(fault, path, false, body);
            self.request(fault, |files| _ = files.insert(path.to_owned(), body.to_vec()))
        }

        fn delete(&self, path: &str) -> Result<(), Failed> {
            self.arrive();
            self.request(None, |files| files.retain(|p, _| p != path && !p.starts_with(&format!("{path}/"))))
        }

        fn mkdir(&self, _: &str) -> Result<(), Failed> {
            self.request(None, |_| ())
        }

        fn between_files(&self) -> Duration {
            *self.between_files.lock().unwrap()
        }

        fn list(&self, dir: &str) -> Result<Vec<String>, Failed> {
            self.arrive();
            let prefix = super::super::http::folder(dir);
            self.request(None, |files| {
                let mut names: Vec<String> = files
                    .keys()
                    .filter_map(|p| p.strip_prefix(&prefix))
                    .map(|rest| rest.split('/').next().unwrap_or(rest).to_owned())
                    .collect();
                names.dedup();
                names
            })
        }
    }
}
