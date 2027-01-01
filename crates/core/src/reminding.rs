//! What a phone does with the reminders (docs/reminders.md): when each of those the app hands over shows, and shows again; which are put
//! off, done or seen; what of those shown stays. By moments and lists alone, the same on every phone: how it is shown is each one's own.
//! A phone keeps `Reminding` as the JSON `run` gives, and hands it back with what happens next.

use std::collections::{BTreeMap, BTreeSet, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::model::{Occurrence, TaskId};
use crate::reminders::{DeviceDigest, DeviceDigests, DeviceReminder, DigestTask};

/// How long after its time one missed is still shown (docs/design/dates.md#提醒).
const CATCH_UP_MS: i64 = 72 * 3600 * 1000;

/// How many times a reminder not handled comes again at most.
const MOST_AGAIN: u32 = 5;

/// The reminders as the app handed them over last, or as the server had them last, and what was done with them here since.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Reminding {
    list: Vec<DeviceReminder>,
    digest: DeviceDigests,
    /// The change `list` and `digest` are as of; none from a web app that doesn't say. And when they came.
    seq: Option<i64>,
    listed: i64,
    /// The tasks the number on the app's icon counts.
    badge: Vec<Counted>,
    /// The plugins' notifications, and the latest `made` on the device as they were handed over: one made later and due by the next time
    /// was scheduled for now. Kept as all goes, lest those handed back on signing in again show again.
    notices: Vec<Notice>,
    made: i64,
    /// Minutes after which a reminder not handled comes again; none for never.
    every: Option<u32>,
    /// Up to when all that came has been shown; none before the first.
    mark: Option<i64>,
    /// The tasks' times done here, and the reminders handled here, by the changes that tell the server.
    done: Vec<Done>,
    handled: Vec<Handled>,
    /// Those seen and let go here, while the list still has them.
    seen: BTreeSet<(TaskId, i64)>,
    /// Those put off, those to come again, and the one shown last, of each task: the next of its reminders takes the place of the one before.
    snoozed: BTreeMap<TaskId, Snoozed>,
    again: BTreeMap<TaskId, Again>,
    shown: BTreeMap<TaskId, i64>,
}

/// A plugin's notification (docs/design/plugins/runtime.md): `key`, which it is; `made`, when it was scheduled. What it says is the phone's.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Notice {
    key: String,
    at: i64,
    made: i64,
    #[serde(flatten)]
    says: Map<String, Value>,
}

/// A task the number on the icon counts from `at` on, until `until` (docs/ui.md#应用图标上的数字).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Counted {
    task: TaskId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    occurrence: Option<Occurrence>,
    at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    until: Option<i64>,
}

/// `task`'s time `occurrence`, every time of it without one, done here by change `id`, which became change `seq` on the server.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Done {
    id: String,
    task: TaskId,
    #[serde(default)]
    occurrence: Option<Occurrence>,
    #[serde(default)]
    seq: Option<i64>,
}

/// A reminder of `task` put off or seen here, by change `id`, which became change `seq`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Handled {
    id: String,
    task: TaskId,
    #[serde(default)]
    seq: Option<i64>,
}

/// The reminder at `at` put off until `until`; `listed`, as the list has it, put off elsewhere: it goes as the list does.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Snoozed {
    at: i64,
    until: i64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    listed: bool,
}

/// The reminder at `at` comes again at `until`, for the `n`th time.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Again {
    at: i64,
    until: i64,
    n: u32,
}

/// What happened.
#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "snake_case")]
enum Event {
    /// The app handed the reminders over, as of its copy.
    Handed {
        #[serde(flatten)]
        lists: Lists,
        #[serde(default)]
        notices: Vec<Notice>,
        #[serde(default)]
        made: i64,
        every: Option<u32>,
        #[serde(default)]
        badge: Vec<Counted>,
    },
    /// The server was asked for them, with the app not running.
    Fetched {
        #[serde(flatten)]
        lists: Lists,
    },
    /// Nothing but time.
    Passed,
    /// Nothing: what has come since is asked, not taken as shown; and whether `task`'s time `occurrence`, any without one, is listed still.
    Look {
        task: Option<TaskId>,
        occurrence: Option<Occurrence>,
    },
    /// A task's time is being done here, or a reminder of it was put off or seen; the server has the change, or turned it down.
    Done {
        id: String,
        task: TaskId,
        occurrence: Option<Occurrence>,
    },
    Handled {
        id: String,
        task: TaskId,
    },
    Sent {
        id: String,
        seq: i64,
    },
    Refused {
        id: String,
    },
    /// `task`'s reminder at `at` put off; seen and let go; or opened, the last of it without `at`.
    Snoozed {
        task: TaskId,
        at: i64,
        until: i64,
    },
    Seen {
        task: TaskId,
        at: i64,
    },
    Opened {
        task: TaskId,
        at: Option<i64>,
    },
    /// Signed out, or the data is gone.
    Cleared {
        made: i64,
    },
}

#[derive(Deserialize)]
struct Lists {
    reminders: Vec<DeviceReminder>,
    digest: DeviceDigests,
    seq: Option<i64>,
}

#[derive(Deserialize)]
struct Call {
    /// The moment it is, in milliseconds.
    now: i64,
    #[serde(flatten)]
    event: Event,
    /// The system shows by itself what it was given ahead, each on time: nothing that came since is still to be shown.
    #[serde(default)]
    on_time: bool,
    /// What is to come is asked for too.
    ahead: Option<Ahead>,
}

/// How much of what is to come: at most `most` of them; `again`, with those coming again should nothing be done; `badge`, with the moments
/// only the number on the icon changes at.
#[derive(Deserialize)]
struct Ahead {
    most: usize,
    #[serde(default)]
    again: bool,
    #[serde(default)]
    badge: bool,
}

/// What to do about it.
#[derive(Serialize)]
struct Reply {
    /// To be kept, and handed back the next time.
    kept: String,
    /// What came since the last time: to be shown now.
    came: Came,
    /// What may stay where it was shown, as it is now: all else shown goes.
    stays: Stays,
    #[serde(skip_serializing_if = "Option::is_none")]
    listed: Option<bool>,
    /// When something shows next, and when the number on the icon next changes by itself; and that number.
    next: Option<i64>,
    recount: Option<i64>,
    badge: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    ahead: Option<Vec<Moment>>,
}

/// What comes at once: a task's latest reminder, and of several days' digests, as after days switched off, the last.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
struct Came {
    reminders: Vec<Reminded>,
    digest: Option<DeviceDigest>,
    notices: Vec<Notice>,
}

/// A reminder come: due since `since`, for the `n`th time again, 0 the first.
#[derive(Clone, Debug, PartialEq, Serialize)]
struct Reminded {
    #[serde(flatten)]
    reminder: DeviceReminder,
    since: i64,
    n: u32,
}

#[derive(Serialize)]
struct Stays {
    /// Those come, none done, deleted, seen or put off since.
    reminders: Vec<Staying>,
    digests: Vec<DeviceDigest>,
    notices: Vec<Notice>,
    /// Whether the content is hidden: a digest shown before may say titles.
    hide: bool,
}

/// A reminder that may stay; `last`, its task's shown last.
#[derive(Serialize)]
struct Staying {
    #[serde(flatten)]
    reminder: DeviceReminder,
    last: bool,
}

/// What shows at `at`, and the number on the icon from then on.
#[derive(Debug, PartialEq, Serialize)]
struct Moment {
    at: i64,
    badge: usize,
    #[serde(flatten)]
    came: Came,
}

/// What was scheduled before a list came: of that alone, what is past by then shows; and with the app not running, of what that list was not
/// known to have, set elsewhere, what came `since` the last one.
struct Before {
    reminders: HashSet<(TaskId, i64, i64)>,
    known: HashSet<(TaskId, i64)>,
    digests: HashSet<i64>,
    notices: HashSet<(String, i64)>,
    made: i64,
    since: Option<i64>,
}

impl Before {
    /// Whether `r` showing at `at` is to be shown, `due` since the last time.
    fn shows(&self, r: &DeviceReminder, at: i64, due: bool) -> bool {
        let new = || !self.known.contains(&(r.task, r.at)) && self.since.is_some_and(|since| at > since);
        if self.reminders.contains(&(r.task, r.at, at)) { due } else { new() }
    }
}

impl Reminding {
    /// Whether a change made here is not in the list: not sent yet, or after it. One sent counts as in a list that doesn't say what it is as
    /// of, lest a task reopened since stay hidden.
    fn after_list(&self, seq: Option<i64>) -> bool {
        seq.is_none_or(|seq| self.seq.is_some_and(|list| seq > list))
    }

    /// Whether `task`'s time `occurrence` is left to do, as far as is known here.
    fn left(&self, task: TaskId, occurrence: Option<&Occurrence>) -> bool {
        !self.done.iter().any(|d| d.task == task && covers(d.occurrence.as_ref(), occurrence) && self.after_list(d.seq))
    }

    fn reminders(&self) -> impl Iterator<Item = &DeviceReminder> {
        self.list.iter().filter(|r| self.left(r.task, r.occurrence.as_ref()) && !self.seen.contains(&(r.task, r.at)))
    }

    /// What is left of the tasks digest `d` lists.
    fn left_of<'a>(&'a self, d: &'a DeviceDigest) -> impl Iterator<Item = &'a DigestTask> {
        d.tasks.iter().filter(|t| self.left(t.task, t.occurrence.as_ref()))
    }

    /// The digests: none of a day with nothing left.
    fn digests(&self) -> impl Iterator<Item = &DeviceDigest> {
        self.digest.list.iter().filter(|d| self.left_of(d).next().is_some())
    }

    fn digest(&self, d: &DeviceDigest) -> DeviceDigest {
        DeviceDigest { at: d.at, tasks: self.left_of(d).cloned().collect() }
    }

    /// When `r` was put off to.
    fn put_off(&self, r: &DeviceReminder) -> Option<i64> {
        self.snoozed.get(&r.task).filter(|s| s.at == r.at).map(|s| s.until)
    }

    /// Whether a later reminder of its task was put off: `r` is past, its place taken.
    fn overtaken(&self, r: &DeviceReminder) -> bool {
        self.snoozed.get(&r.task).is_some_and(|s| s.at > r.at)
    }

    /// When each shows: at its time, or when it was put off to; and again, the how manyth time.
    fn times(&self) -> impl Iterator<Item = (i64, u32, &DeviceReminder)> {
        self.reminders().filter(|r| !self.overtaken(r)).flat_map(|r| {
            let again = self.again.get(&r.task).filter(|a| a.at == r.at).map(|a| (a.until, a.n, r));
            [(self.put_off(r).unwrap_or(r.at), 0, r)].into_iter().chain(again)
        })
    }

    fn before(&self) -> Before {
        Before {
            reminders: self.times().map(|(at, _, r)| (r.task, r.at, at)).collect(),
            known: self.list.iter().map(|r| (r.task, r.at)).collect(),
            digests: self.digests().map(|d| d.at).collect(),
            notices: self.notices.iter().map(|n| (n.key.clone(), n.at)).collect(),
            made: self.made,
            since: None,
        }
    }

    /// Up to when all is shown, as far back as is caught up on; before the first, nothing is missed.
    fn shown_to(&self, now: i64) -> i64 {
        self.mark.unwrap_or(now).max(now - CATCH_UP_MS)
    }

    /// Takes what came by `now` since the last time, only what was scheduled `before` a list that just came.
    fn come(&mut self, now: i64, before: Option<&Before>) -> Came {
        let mark = self.shown_to(now);
        let due = |at: i64| mark < at && at <= now;
        let mut reminders: Vec<Reminded> = Vec::new();
        for (at, n, r) in self.times().filter(|(at, ..)| *at <= now) {
            if !before.map_or(due(at), |b| b.shows(r, at, due(at))) {
                continue;
            }
            let come = Reminded { reminder: r.clone(), since: at, n };
            match reminders.iter_mut().find(|c| c.reminder.task == r.task) {
                None => reminders.push(come),
                Some(c) => {
                    let since = c.since.min(at);
                    if (r.at, n) > (c.reminder.at, c.n) {
                        *c = come;
                    }
                    c.since = since;
                }
            }
        }
        let digest = self.digests().filter(|d| due(d.at) && before.is_none_or(|b| b.digests.contains(&d.at))).max_by_key(|d| d.at);
        let digest = digest.map(|d| self.digest(d));
        let fresh = |n: &Notice| match before {
            None => due(n.at),
            Some(b) => n.at <= now && (n.made > b.made || n.at > mark && b.notices.contains(&(n.key.clone(), n.at))),
        };
        let notices = self.notices.iter().filter(|n| fresh(n)).cloned().collect();
        for Reminded { reminder: r, n, .. } in &reminders {
            self.snoozed.remove(&r.task);
            self.again.remove(&r.task);
            self.shown.entry(r.task).and_modify(|at| *at = r.at.max(*at)).or_insert(r.at);
            if let Some(every) = self.every.filter(|_| *n < MOST_AGAIN) {
                self.again.insert(r.task, Again { at: r.at, until: now + i64::from(every) * 60_000, n: n + 1 });
            }
        }
        // None waits for a time gone by: shown, or missed too long ago.
        self.snoozed.retain(|_, s| s.until > now);
        self.again.retain(|_, a| a.until > now);
        self.mark = Some(now);
        Came { reminders, digest, notices }
    }

    /// Takes `lists` in, in place of those before. What is past in them is not shown, but for what was scheduled already; those put off
    /// elsewhere are so here, unless one of the task's has been handled here since, and not once that time has gone by: shown then, or set
    /// elsewhere too late to be.
    fn take(&mut self, lists: Lists, now: i64) {
        (self.list, self.digest, self.seq, self.listed) = (lists.reminders, lists.digest, lists.seq, now);
        let mine: HashSet<TaskId> = self.handled.iter().filter(|h| self.after_list(h.seq)).map(|h| h.task).collect();
        for r in self.list.iter().filter(|r| !mine.contains(&r.task)) {
            let here = self.snoozed.get(&r.task).filter(|s| s.at == r.at);
            match r.until.filter(|until| *until > now) {
                None if here.is_some_and(|s| s.listed && Some(s.until) != r.until) => drop(self.snoozed.remove(&r.task)),
                Some(until) if here.is_none_or(|s| s.until != until) => {
                    self.snoozed.insert(r.task, Snoozed { at: r.at, until, listed: true });
                    self.again.remove(&r.task);
                }
                _ => {}
            }
        }
    }

    /// Forgets what was noted of reminders not in the list any more.
    fn tidy(&mut self) {
        let there: HashSet<(TaskId, i64)> = self.reminders().map(|r| (r.task, r.at)).collect();
        self.snoozed.retain(|task, s| there.contains(&(*task, s.at)));
        self.again.retain(|task, a| there.contains(&(*task, a.at)));
        self.shown.retain(|task, at| there.contains(&(*task, *at)));
        let listed: HashSet<(TaskId, i64)> = self.list.iter().map(|r| (r.task, r.at)).collect();
        self.seen.retain(|r| listed.contains(r));
    }

    fn happen(&mut self, event: Event, now: i64) -> Came {
        let mut before = self.before();
        match event {
            Event::Look { .. } => return self.clone().come(now, None),
            Event::Passed => return self.come(now, None),
            Event::Handed { lists, notices, made, every, badge } => {
                // Another interval counts afresh from the next shown.
                if self.every != every {
                    self.again.clear();
                }
                (self.notices, self.badge, self.every, self.made) = (notices, badge, every, self.made.max(made));
                self.take(lists, now);
                // What the app's copy has is the list's from here on. Not one fetched: the app may hand over one behind it yet.
                let (done, handled) = (std::mem::take(&mut self.done), std::mem::take(&mut self.handled));
                self.done = done.into_iter().filter(|d| self.after_list(d.seq)).collect();
                self.handled = handled.into_iter().filter(|h| self.after_list(h.seq)).collect();
            }
            Event::Fetched { lists } => {
                before.since = Some(self.listed.max(now - CATCH_UP_MS));
                self.take(lists, now);
            }
            Event::Done { id, task, occurrence } => self.done.push(Done { id, task, occurrence, seq: None }),
            Event::Handled { id, task } => self.handled.push(Handled { id, task, seq: None }),
            Event::Sent { id, seq } => {
                self.done.iter_mut().filter(|d| d.id == id).for_each(|d| d.seq = Some(seq));
                self.handled.iter_mut().filter(|h| h.id == id).for_each(|h| h.seq = Some(seq));
            }
            Event::Refused { id } => {
                self.done.retain(|d| d.id != id);
                self.handled.retain(|h| h.id != id);
            }
            Event::Snoozed { task, at, until } => {
                self.snoozed.insert(task, Snoozed { at, until, listed: false });
                self.again.remove(&task);
            }
            Event::Seen { task, at } => drop(self.seen.insert((task, at))),
            Event::Opened { task, at } => {
                if self.again.get(&task).is_some_and(|a| at.is_none_or(|at| a.at == at)) {
                    self.again.remove(&task);
                }
            }
            Event::Cleared { made } => *self = Reminding { mark: self.mark, made: self.made.max(made), ..Reminding::default() },
        }
        self.tidy();
        self.come(now, Some(&before))
    }

    /// When something shows next after `mark`.
    fn next(&self, mark: i64) -> Option<i64> {
        let notices = self.notices.iter().map(|n| n.at);
        self.times().map(|(at, ..)| at).chain(self.digests().map(|d| d.at)).chain(notices).filter(|at| *at > mark).min()
    }

    /// The number on the icon, from each moment it changes at, earliest first.
    fn counts(&self) -> Counts {
        let mut steps = BTreeMap::<i64, isize>::new();
        for c in self.badge.iter().filter(|c| c.until.is_none_or(|until| until > c.at) && self.left(c.task, c.occurrence.as_ref())) {
            *steps.entry(c.at).or_default() += 1;
            if let Some(until) = c.until {
                *steps.entry(until).or_default() -= 1;
            }
        }
        let mut count = 0usize;
        let from = |(at, by)| {
            count = count.checked_add_signed(by).expect("counted before");
            (at, count)
        };
        Counts(steps.into_iter().filter(|(_, by)| *by != 0).map(from).collect())
    }

    /// What shows after `now` should nothing be done, as `ahead` asks.
    fn ahead(&self, now: i64, ahead: &Ahead) -> Vec<Moment> {
        let (mut then, counts) = (self.clone(), self.counts());
        if !ahead.again {
            then.every = None;
        }
        let (mut moments, mut left, mut mark) = (Vec::new(), ahead.most, now);
        while left > 0 {
            let (next, recount) = (then.next(mark), if ahead.badge { counts.next(mark) } else { None });
            let Some(at) = next.into_iter().chain(recount).min() else { break };
            let mut came = if next == Some(at) { then.come_at(at) } else { Came::default() };
            left -= came.keep(left).max(1);
            moments.push(Moment { at, badge: counts.at(at), came });
            mark = at;
        }
        moments
    }

    /// What comes at just `at`, shown on time.
    fn come_at(&mut self, at: i64) -> Came {
        self.mark = Some(at - 1);
        self.come(at, None)
    }

    /// Takes all that came by `now` as shown, each on time.
    fn on_time(&mut self, now: i64) {
        let mut mark = self.mark.unwrap_or(now);
        while let Some(at) = self.next(mark).filter(|at| *at <= now) {
            self.come_at(at);
            mark = at;
        }
    }

    fn reply(&self, now: i64, came: Came, listed: Option<bool>, ahead: Option<&Ahead>) -> Reply {
        let stays = |r: &DeviceReminder| r.at <= now && self.put_off(r).is_none() && !self.overtaken(r);
        let last = |r: &DeviceReminder| self.shown.get(&r.task) == Some(&r.at);
        let counts = self.counts();
        Reply {
            kept: serde_json::to_string(self).expect("plain data"),
            came,
            stays: Stays {
                reminders: self.reminders().filter(|r| stays(r)).map(|r| Staying { reminder: r.clone(), last: last(r) }).collect(),
                digests: self.digests().filter(|d| d.at <= now).map(|d| self.digest(d)).collect(),
                notices: self.notices.iter().filter(|n| n.at <= now).cloned().collect(),
                hide: self.digest.hide,
            },
            listed,
            next: self.next(now),
            recount: counts.next(now),
            badge: counts.at(now),
            ahead: ahead.map(|ahead| self.ahead(now, ahead)),
        }
    }
}

/// How the number on the icon goes: what it is from each moment it changes at.
struct Counts(Vec<(i64, usize)>);

impl Counts {
    fn at(&self, at: i64) -> usize {
        self.0.iter().rev().find(|(from, _)| *from <= at).map_or(0, |(_, count)| *count)
    }

    fn next(&self, mark: i64) -> Option<i64> {
        self.0.iter().map(|(from, _)| *from).find(|from| *from > mark)
    }
}

impl Came {
    /// Keeps the first `most` of them: how many there are then.
    fn keep(&mut self, most: usize) -> usize {
        self.reminders.truncate(most);
        self.notices.truncate(most - self.reminders.len());
        if self.reminders.len() + self.notices.len() == most {
            self.digest = None;
        }
        self.reminders.len() + self.notices.len() + usize::from(self.digest.is_some())
    }
}

/// Whether a time marked `this`, every time of the task without one, is time `occurrence`.
fn covers(this: Option<&Occurrence>, occurrence: Option<&Occurrence>) -> bool {
    this.is_none() || this == occurrence
}

/// Takes in what happened, `call`, with what was kept, nothing at first: what to do, and to keep. Both as JSON, for the apps to call from
/// their own languages.
pub fn run(kept: Option<&str>, call: &str) -> serde_json::Result<String> {
    // Kept by a newer version in a way this one can't read, it counts as none: the app hands the lists over anew as it opens.
    let mut reminding: Reminding = kept.and_then(|kept| serde_json::from_str(kept).ok()).unwrap_or_default();
    let Call { now, event, on_time, ahead } = serde_json::from_str(call)?;
    if on_time {
        reminding.on_time(now);
    }
    let listed = match &event {
        Event::Look { task: Some(task), occurrence } => {
            Some(reminding.reminders().any(|r| r.task == *task && covers(occurrence.as_ref(), r.occurrence.as_ref())))
        }
        _ => None,
    };
    let came = reminding.happen(event, now);
    serde_json::to_string(&reminding.reply(now, came, listed, ahead.as_ref()))
}
