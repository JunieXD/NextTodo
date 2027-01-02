//! Reminders, and the daily digests, while the app runs. The web app hands over the ones to
//! come whenever they change (`apps/web/src/desktop.ts`); a thread waits for the earliest, has the web
//! app catch up and hand them over anew, and shows it: on the reminder card (`card.rs`), or as a
//! notification. Those not shown yet are kept on disk, for the ones that come due while the app is not
//! running; and those on the card not handled yet, and those put off from it. The plugins' notifications
//! come with them, and show as the reminders do (docs/design/plugins/runtime.md).

use std::path::PathBuf;
use std::sync::{Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use nexttodo_server::error::for_user;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(not(windows))]
use tauri_plugin_notification::NotificationExt;

use crate::card;
use crate::dirs;

/// The longest wait between looks at the clock. The wait's own clock stops while the computer sleeps, so
/// a reminder due meanwhile would otherwise come as late as the sleep was long.
const LOOK_AGAIN: Duration = Duration::from_secs(30);

/// How often the card waiting for the screen to be free looks again (docs/desktop.md#弹窗提醒).
const LOOK_HELD: Duration = Duration::from_secs(5);

/// How long after its time a reminder missed is still shown (docs/design/dates.md#提醒).
const CATCH_UP_MS: i64 = 72 * 3600 * 1000;

/// How late a plugin's notification may come for the main window to open with it: later, the computer slept or the
/// app was closed meanwhile, and the user is at something else by then (docs/design/plugins/runtime.md).
#[cfg(not(target_os = "linux"))]
const WINDOW_LATE_MS: i64 = 60 * 1000;

/// How many times a reminder not handled comes again at most.
const MOST_AGAIN: u32 = 5;

/// What asks the page to catch up and hand the reminders over anew, before they are shown: what changed
/// elsewhere counts, as while the computer slept (docs/desktop.md#提醒). And how long they wait for it,
/// in local mode for the drive too.
const FRESH: &str = "reminders-due";
const FRESH_WAIT: Duration = Duration::from_secs(5);
const FRESH_WAIT_LOCAL: Duration = Duration::from_secs(15);

/// What has the main window's page mark a task done from the card, its page having no copy of the data.
const COMPLETE: &str = "complete-reminder";
/// And move it to another day.
const MOVE: &str = "move-reminder";
/// Tells the main window's page a reminder on the card was seen or put off, for the user's other devices to
/// follow (docs/design/dates.md#提醒).
const HANDLED: &str = "reminder-handled";
/// Has the main window's page hand a button of a plugin's notification clicked on the card to the plugin's
/// background, by the link the button would open, the page staying where it is.
const TAPPED: &str = "notice-tapped";

#[derive(Clone, PartialEq, Deserialize, Serialize)]
pub struct Reminder {
    title: String,
    body: String,
    /// The first line of the task's description, when reminders show it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    /// When to show it, in Unix milliseconds.
    at: i64,
    /// The task, which a click on the reminder opens; none for a daily digest, which opens 接下来.
    task: Option<String>,
    /// Put off elsewhere until then (docs/design/dates.md#提醒).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    until: Option<i64>,
    /// What else the card shows of the task, as the page hands it over (`DeviceReminder`): which time of
    /// it, should it repeat, whether it can be done there, what it waits for. Only passed on.
    #[serde(flatten)]
    card: serde_json::Map<String, serde_json::Value>,
}

impl Reminder {
    /// What a notification says under the title: when and where, and the line of the description.
    fn text(&self) -> String {
        [Some(self.body.as_str()), self.note.as_deref()].into_iter().flatten().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n")
    }

    /// Whether it is `task`'s at `at`, or the daily digest's with none.
    fn is(&self, task: Option<&str>, at: i64) -> bool {
        self.task.as_deref() == task && self.at == at
    }
}

/// A plugin's notification as `apps/web/src/plugins/here.ts` gives it: `key`, which it is; `made`, when it was
/// scheduled; `from`, the plugin's name, none where the content is hidden; `open`, the `nexttodo://page` link to
/// the page a click opens; `actions`, its buttons, which only the card shows; `card`, false where the plugin
/// has it a notification only.
#[derive(Clone, PartialEq, Deserialize, Serialize)]
pub struct Notice {
    key: String,
    at: i64,
    made: i64,
    title: String,
    body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    from: Option<String>,
    open: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    actions: Vec<NoticeAction>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    card: Option<bool>,
    /// The link to the page the main window opens on as it comes, where the plugin asks to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    window: Option<String>,
}

/// A button of a plugin's notification: what it says, and the link to its page that says which it was.
#[derive(Clone, PartialEq, Deserialize, Serialize)]
struct NoticeAction {
    title: String,
    open: String,
}

impl Notice {
    /// What the notification says under the title: whose it is, and what.
    fn text(&self) -> String {
        [self.from.as_deref(), Some(self.body.as_str())].into_iter().flatten().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n")
    }
}

/// The plugins' notifications, and the latest `made` on the page's device as they were handed over: one later
/// and due already as the next list comes was scheduled for now since. Kept on signing out, lest those handed
/// back on signing in again show again.
#[derive(Default, Deserialize, Serialize)]
pub struct Notices {
    list: Vec<Notice>,
    made: i64,
}

#[derive(Default)]
pub struct Reminders {
    queue: Mutex<Queue>,
    changed: Condvar,
}

#[derive(Default)]
struct Queue {
    list: Vec<Reminder>,
    /// When the thread last looked at the clock and showed what was due by then.
    looked: i64,
    /// Whether the web app has handed them over since the app started: until then, `list` is what was
    /// kept from before, which may have been done or changed since.
    handed: bool,
    notices: Notices,
    /// Where `list` is kept, `notices` and `cards`.
    file: Written,
    notices_file: Written,
    cards_file: Written,
    /// Minutes after which a reminder shown and not handled comes again; none for never.
    every: Option<u32>,
    /// The reminders shown and not handled, one a task, to come again (docs/desktop.md#提醒).
    again: Vec<Again>,
    /// How many times the page has been asked to hand them over anew, and the last it answered.
    asked: u64,
    answered: u64,
    /// Whether they show on the reminder card rather than as notifications (docs/desktop.md#弹窗提醒).
    card: bool,
    cards: Cards,
    /// Come due and not on the card: shown as notifications one by one, with the queue let go (`start`). Till
    /// then they go as handed over, as the card's do: hidden once locked, gone once signed out.
    told: Vec<OnCard>,
    /// Closed with ×: the card shows again as another comes, or from the tray.
    away: bool,
    /// Whether the card rings as it next shows: one has come since it last did.
    ring: bool,
    /// Whether it waits for the screen, which something full screen has.
    held: bool,
    /// What its page was last told of, and how high it has drawn that since, to be placed so.
    drawn: Vec<OnCard>,
    height: Option<f64>,
}

/// The reminder card's: those shown and not handled yet, in the order they came, a task's latest, the latest
/// daily digest and the plugins' notifications; and those put off from it, to come again `until` then.
#[derive(Default, Deserialize, Serialize)]
struct Cards {
    shown: Vec<OnCard>,
    snoozed: Vec<Snoozed>,
}

/// One on the card. Told apart by their fields, a notice first: a reminder has no `key`, `made` nor `open`,
/// whereas it would take a notice in, keeping what it doesn't know. So the card kept before notices came on
/// it reads as it was.
#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum OnCard {
    Notice(Notice),
    Reminder(Reminder),
}

impl OnCard {
    fn reminder(&self) -> Option<&Reminder> {
        match self {
            OnCard::Reminder(r) => Some(r),
            OnCard::Notice(_) => None,
        }
    }

    fn is_notice(&self, key: &str, made: i64) -> bool {
        matches!(self, OnCard::Notice(n) if n.key == key && n.made == made)
    }
}

#[derive(Deserialize, Serialize)]
struct Snoozed {
    reminder: Reminder,
    until: i64,
    /// Taken from the list, put off elsewhere: it goes as the list does (docs/design/dates.md#提醒).
    #[serde(default)]
    listed: bool,
}

struct Again {
    reminder: Reminder,
    /// When it comes again, and the how manyth time that is.
    at: i64,
    n: u32,
}

impl Queue {
    /// `r` has just been shown: it comes again, unless handled, in place of its task's one before.
    fn shown(&mut self, r: &Reminder, n: u32, now: i64) {
        self.again.retain(|a| a.reminder.task != r.task);
        if let Some(every) = self.every
            && n < MOST_AGAIN
        {
            self.again.push(Again { reminder: r.clone(), at: now + i64::from(every) * 60_000, n: n + 1 });
        }
    }

    /// The page handed over `reminders`, to come again `every` so many minutes, on the `card` or not.
    /// Those coming again, on the card and put off go on as handed over now; not those done, deleted or
    /// moved since. None come again with the setting off or another interval, which counts afresh from the
    /// next shown; the card turned off takes what is on it away.
    fn hand(&mut self, reminders: Vec<Reminder>, every: Option<u32>, card: bool, now: i64) {
        let handed = |r: &Reminder| reminders.iter().find(|h| h.is(r.task.as_deref(), r.at)).cloned();
        let again = std::mem::take(&mut self.again);
        if every.is_some() && every == self.every {
            self.again = again.into_iter().filter_map(|a| Some(Again { reminder: handed(&a.reminder)?, ..a })).collect();
        }
        self.every = every;
        let shown = std::mem::take(&mut self.cards.shown);
        // The plugins' notifications go on as they are handed over (`take_notices`).
        let on_card = |c: OnCard| match c {
            OnCard::Reminder(r) => handed(&r).map(OnCard::Reminder),
            notice => Some(notice),
        };
        self.cards.shown = if card { shown.into_iter().filter_map(&on_card).collect() } else { Vec::new() };
        self.told = std::mem::take(&mut self.told).into_iter().filter_map(on_card).collect();
        let snoozed = std::mem::take(&mut self.cards.snoozed);
        self.cards.snoozed = snoozed.into_iter().filter_map(|s| Some(Snoozed { reminder: handed(&s.reminder)?, ..s })).collect();
        self.card = card;
        // Put off elsewhere, as one put off here: off the card, not coming again, and not due till then. Not once
        // that time has gone by: shown then, or set elsewhere too late to. Taken so from the list, it goes as the list
        // does; put off here, it stays as it was, the list saying so or not (docs/design/dates.md#提醒).
        let (put_off, reminders): (Vec<_>, Vec<_>) = reminders.into_iter().partition(|r| r.until.is_some_and(|until| until > now));
        for r in put_off {
            let until = r.until.expect("partitioned");
            // Not shown yet either: as off the card. Come due again meanwhile, it may be waiting anew.
            self.told.retain(|c| !c.reminder().is_some_and(|c| c.task == r.task && c.at <= r.at));
            if self.cards.snoozed.iter().any(|s| s.reminder.is(r.task.as_deref(), r.at) && s.until == until) {
                continue;
            }
            self.cards.shown.retain(|c| !c.reminder().is_some_and(|c| c.task == r.task && c.at <= r.at));
            self.again.retain(|a| !(a.reminder.task == r.task && a.reminder.at <= r.at));
            self.cards.snoozed.retain(|s| s.reminder.task != r.task);
            self.cards.snoozed.push(Snoozed { reminder: r, until, listed: true });
        }
        for r in &reminders {
            self.cards.snoozed.retain(|s| !(s.listed && s.reminder.is(r.task.as_deref(), r.at) && Some(s.until) != r.until));
        }
        // Before its task's put off, a reminder is past, its place taken: not missed.
        let reminders = reminders
            .into_iter()
            .filter(|r| !self.cards.snoozed.iter().any(|s| s.reminder.task == r.task && s.reminder.at > r.at))
            .collect();
        self.list = kept(&self.list, reminders, self.looked, now);
        self.handed = true;
    }

    /// The page handed over the plugins' notifications: those on the card go on as handed over; not those
    /// cancelled, scheduled anew or taken away with their plugin since.
    fn take_notices(&mut self, notices: Notices, now: i64) {
        let shown = std::mem::take(&mut self.cards.shown);
        let handed = |c: OnCard| match c {
            OnCard::Notice(n) => notices.list.iter().find(|h| h.key == n.key && h.made == n.made).cloned().map(OnCard::Notice),
            reminder => Some(reminder),
        };
        self.cards.shown = shown.into_iter().filter_map(&handed).collect();
        self.told = std::mem::take(&mut self.told).into_iter().filter_map(handed).collect();
        self.notices = Notices { list: kept_notices(&self.notices, notices.list, self.looked, now), made: notices.made };
    }

    /// Puts `r`, come due, on the card, in place of its task's there or the daily digest before, and has
    /// the card show and ring; unless reminders are notifications here. Its task's reminder put off no
    /// longer comes, this one come. Returns whether it went on the card.
    fn on_card(&mut self, r: &Reminder) -> bool {
        self.cards.snoozed.retain(|s| s.reminder.task != r.task);
        if !self.card {
            return false;
        }
        match self.cards.shown.iter_mut().find(|c| c.reminder().is_some_and(|c| c.task == r.task)) {
            Some(on) => *on = OnCard::Reminder(r.clone()),
            None => self.cards.shown.push(OnCard::Reminder(r.clone())),
        }
        self.away = false;
        self.ring = true;
        true
    }

    /// Puts the plugin's notification `n`, come due, on the card, in place of the one of the same ID there,
    /// and has the card show and ring; unless reminders are notifications here, or the plugin has it one.
    /// Returns whether it went on the card.
    fn notice_on_card(&mut self, n: &Notice) -> bool {
        if !self.card || n.card == Some(false) {
            return false;
        }
        match self.cards.shown.iter_mut().find(|c| matches!(c, OnCard::Notice(o) if o.key == n.key)) {
            Some(on) => *on = OnCard::Notice(n.clone()),
            None => self.cards.shown.push(OnCard::Notice(n.clone())),
        }
        self.away = false;
        self.ring = true;
        true
    }

    /// Takes the next to show as a notification of those waiting to: the tasks' reminders, which come at once, as one, the
    /// others each alone.
    fn next_told(&mut self) -> Vec<OnCard> {
        let of_task = |c: &OnCard| c.reminder().is_some_and(|r| r.task.is_some());
        if !self.told.first().is_some_and(of_task) {
            return self.told.drain(..self.told.len().min(1)).collect();
        }
        let (tasks, rest) = std::mem::take(&mut self.told).into_iter().partition(of_task);
        self.told = rest;
        tasks
    }

    /// Takes `task`'s reminder at `at` off the card, handled: it no longer comes again.
    fn handled(&mut self, task: Option<&str>, at: i64) -> Option<Reminder> {
        let i = self.cards.shown.iter().position(|c| c.reminder().is_some_and(|c| c.is(task, at)))?;
        self.again.retain(|a| a.reminder.task.as_deref() != task);
        let OnCard::Reminder(r) = self.cards.shown.remove(i) else { unreachable!("found as a reminder") };
        Some(r)
    }

    /// Takes the plugin's notification `key` scheduled as `made` off the card.
    fn notice_handled(&mut self, key: &str, made: i64) -> Option<Notice> {
        let i = self.cards.shown.iter().position(|c| c.is_notice(key, made))?;
        let OnCard::Notice(n) = self.cards.shown.remove(i) else { unreachable!("found as a notice") };
        Some(n)
    }

    /// How many reminders on the card wait to be handled, for the tray; none until the page has said which of
    /// those kept from before it still wants.
    fn waiting(&self) -> usize {
        if self.handed { self.cards.shown.len() } else { 0 }
    }

    /// Whether the card is to be in sight: there are reminders on it, and it wasn't closed.
    fn showing(&self) -> bool {
        !self.cards.shown.is_empty() && !self.away
    }

    /// Writes the list down for the next start, which shows what of it came due meanwhile.
    fn keep(&mut self) -> std::io::Result<()> {
        self.file.put(&self.list)?;
        self.notices_file.put(&self.notices)
    }

    /// Writes the card's down, for them to be there after a restart too.
    fn keep_cards(&mut self) {
        if let Err(e) = self.cards_file.put(&self.cards) {
            tracing::warn!("reminder card not kept: {e}");
        }
    }

    /// What the card is to do now, with a window `made` for it, `placed` once its page has drawn it, and the screen `busy` with
    /// something full screen: its page is told of what has changed on it alone, and once it has drawn that, the card comes in.
    fn step(&mut self, made: bool, placed: bool, busy: bool) -> Step {
        if !self.showing() {
            self.held = false;
            // How high it was drawn on its way out.
            self.height = None;
            return Step::Close;
        }
        if !made || self.drawn != self.cards.shown {
            self.drawn = self.cards.shown.clone();
            self.height = None;
            return if made { Step::Tell } else { Step::Make };
        }
        let height = self.height.take();
        if height.is_none() && !placed {
            return Step::Come { height, show: false, ring: false };
        }
        self.held = busy;
        Step::Come { height, show: !busy, ring: !busy && std::mem::take(&mut self.ring) }
    }
}

/// What the reminder card is to do.
#[derive(Debug, PartialEq)]
enum Step {
    Close,
    Make,
    /// Have its page draw what is on it now.
    Tell,
    /// Be placed `height` high, where that is new, and `show` or not, `ring`ing for one come since.
    Come {
        height: Option<f64>,
        show: bool,
        ring: bool,
    },
}

impl Step {
    fn take(self, app: &AppHandle) -> tauri::Result<()> {
        let Some(card) = app.get_webview_window(card::LABEL) else {
            if self == Self::Make {
                card::make(app);
            }
            return Ok(());
        };
        match self {
            Self::Close => card::close(card)?,
            Self::Make => {}
            Self::Tell => card::tell(&card),
            Self::Come { height, show, ring } => {
                if let Some(height) = height {
                    card::place(&card, height)?;
                }
                if show {
                    card::show(&card)?;
                }
                if ring {
                    card::ring(&card);
                }
            }
        }
        Ok(())
    }
}

/// Has the tray icon and the card follow the queue.
pub fn follow(app: &AppHandle) {
    crate::in_turn(app, |app| {
        let (made, placed, busy) = (app.get_webview_window(card::LABEL).is_some(), card::placed(), card::busy());
        let state = app.state::<Reminders>();
        let mut queue = state.queue.lock().expect("never poisoned");
        let (waiting, held) = (queue.waiting(), queue.held);
        let step = queue.step(made, placed, busy);
        if queue.held && !held {
            // From now on the thread looks again every few seconds.
            state.changed.notify_one();
        }
        // With the queue let go, which the pages' calls wait for.
        drop(queue);
        card::mark(app, waiting);
        if let Err(e) = step.take(app) {
            tracing::warn!("reminder card not in step: {e}");
        }
    });
}

/// The link to the page the main window opens on for the plugins' notifications `noticed`, come due at `now`: the
/// latest's of those asking to, should several come at once, but not of those come late.
#[cfg(not(target_os = "linux"))]
fn window_page(noticed: &[Notice], now: i64) -> Option<&str> {
    noticed.iter().filter(|n| n.at > now - WINDOW_LATE_MS && n.window.is_some()).max_by_key(|n| n.at).and_then(|n| n.window.as_deref())
}

/// Where a part of the queue is kept, once there is a data directory, and what it holds: the page hands the queue over far more often
/// than it changes.
#[derive(Default)]
struct Written {
    file: Option<PathBuf>,
    holds: Vec<u8>,
}

impl Written {
    /// At `file`, with what was kept there: the default when there is nothing, or it can't be read.
    fn at<T: DeserializeOwned + Default>(file: PathBuf) -> (Self, T) {
        let kept = crate::kept::json(&file).unwrap_or_else(|e| {
            tracing::warn!("{} not read: {e}", file.display());
            None
        });
        (Self { file: Some(file), holds: Vec::new() }, kept.unwrap_or_default())
    }

    fn put(&mut self, value: &impl Serialize) -> std::io::Result<()> {
        let Some(file) = &self.file else { return Ok(()) };
        let now = serde_json::to_vec(value).expect("plain data");
        if now != self.holds {
            crate::kept::put_soon(file, &now)?;
            self.holds = now;
        }
        Ok(())
    }
}

/// The kind of notification a reminder is: one with an 打开 button. Only with a button does macOS
/// wait for a click on the notification and report it.
#[cfg(not(windows))]
pub const KIND: &str = "reminder";
#[cfg(not(windows))]
pub const OPEN: &str = "open";

/// The page of the web app a click on a reminder of `tasks` opens: its task; 接下来 for several, and for a daily digest,
/// of none.
pub fn page<T: AsRef<str>>(tasks: &[T]) -> String {
    match tasks {
        [task] => format!("/?open={}", task.as_ref()),
        _ => "/".into(),
    }
}

/// The link a reminder opens on Windows, as on the phones (docs/android.md): `nexttodo://task/<id>`, or
/// `nexttodo://home` for a daily digest, and for several `tasks` at once, which are in it. Windows hands it to the app,
/// started anew when it has quit, also from the notification center, where a click no longer reaches the app that showed
/// the toast.
#[cfg(windows)]
fn link(tasks: &[&str]) -> String {
    match tasks {
        [] => "nexttodo://home".into(),
        [task] => format!("nexttodo://task/{task}"),
        _ => format!("nexttodo://home?tasks={}", tasks.join(",")),
    }
}

/// The page of the web app a `nexttodo://` link opens: a task's; a plugin's or its settings, as a plugin's
/// notification's link has it (`nexttodo://page/plugins/…`), with which notification it is for the plugin; 接下来
/// or the tasks AI organizing added, as its notification's has it (`nexttodo://page/added/…?ai=…`, ai-notices.ts),
/// with which notification it is for the app; 接下来 for any other.
#[cfg(windows)]
pub fn page_of(url: &tauri::Url) -> String {
    let path = url.path();
    let linked = url.host_str() == Some("page");
    let plugin = linked && (path.starts_with("/plugins/") || path.starts_with("/settings/plugins/"));
    let ai = linked && (path == "/" || path.starts_with("/added/")) && url.query_pairs().any(|(k, _)| k == "ai");
    match url.query() {
        _ if !plugin && !ai => page(&tasks_of(url)),
        Some(query) => format!("{path}?{query}"),
        None => path.to_owned(),
    }
}

/// The tasks whose reminders a `nexttodo://` link is of; none for any other, as a daily digest's. Anyone can start the
/// app with a link: only IDs are taken from it.
#[cfg(windows)]
pub fn tasks_of(url: &tauri::Url) -> Vec<String> {
    let is_id = |id: &&str| id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    let ids = |list: &str| list.split(',').filter(is_id).map(str::to_owned).collect();
    match url.host_str() {
        Some("task") => ids(url.path().trim_start_matches('/')),
        Some("home") => url.query_pairs().find(|(k, _)| k == "tasks").map_or_else(Vec::new, |(_, v)| ids(&v)),
        _ => Vec::new(),
    }
}

/// Shows reminders `rs`, come at once, as one notification: one as it is, several under how many, by their titles. Its 打开
/// button, and on Windows the notification itself, opens the task, or 接下来 for several and for a daily digest.
fn notify_reminders(app: &AppHandle, rs: &[&Reminder]) -> Shown {
    let tasks: Vec<&str> = rs.iter().filter_map(|r| r.task.as_deref()).collect();
    if let [r] = rs {
        return notify(app, &r.title, &r.text(), &tasks);
    }
    let mut titles: Vec<&str> = rs.iter().map(|r| r.title.as_str()).collect();
    // All alike with their content hidden.
    titles.dedup();
    notify(app, &nexttodo_core::tr!("{{count}} 项提醒", count = rs.len()), &titles.join(&nexttodo_core::tr!("、")), &tasks)
}

#[cfg(not(windows))]
type Shown = tauri_plugin_notification::Result<()>;
#[cfg(windows)]
type Shown = windows::core::Result<()>;

/// Shows a notification of the reminders of `tasks`: on macOS the notification plugin hears the click (`lib.rs`).
#[cfg(not(windows))]
fn notify(app: &AppHandle, title: &str, text: &str, tasks: &[&str]) -> Shown {
    app.notification().builder().title(title).body(text).action_type_id(KIND).extra("tasks", tasks).show()
}

/// Shows `n` as a notification whose 打开 button opens its page, as a reminder's opens its task.
#[cfg(not(windows))]
fn notify_notice(app: &AppHandle, n: &Notice) -> Shown {
    app.notification()
        .builder()
        .title(&n.title)
        .body(n.text())
        .action_type_id(KIND)
        .extra("page", n.open.trim_start_matches(PAGE_LINK))
        .show()
}

/// What a plugin's notification's `open` starts with, before the page.
const PAGE_LINK: &str = "nexttodo://page";

#[cfg(windows)]
fn notify(app: &AppHandle, title: &str, text: &str, tasks: &[&str]) -> Shown {
    toast(app, &link(tasks), title, text)
}

/// Shows `n` as a notification that, and whose 打开 button, opens its page by its link (`page_of`).
#[cfg(windows)]
fn notify_notice(app: &AppHandle, n: &Notice) -> Shown {
    toast(app, &n.open, &n.title, &n.text())
}

#[cfg(windows)]
fn toast(app: &AppHandle, link: &str, title: &str, text: &str) -> Shown {
    use windows::Data::Xml::Dom::{XmlDocument, XmlElement};
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    use windows::core::{HSTRING, Interface, h};
    let toast = XmlDocument::new()?;
    toast.LoadXml(h!(
        r#"<toast activationType="protocol"><visual><binding template="ToastGeneric"><text/><text/></binding></visual><actions><action activationType="protocol"/></actions></toast>"#
    ))?;
    toast.DocumentElement()?.SetAttribute(h!("launch"), &HSTRING::from(link))?;
    let texts = toast.GetElementsByTagName(h!("text"))?;
    texts.Item(0)?.SetInnerText(&HSTRING::from(title))?;
    texts.Item(1)?.SetInnerText(&HSTRING::from(text))?;
    let open = toast.GetElementsByTagName(h!("action"))?.Item(0)?.cast::<XmlElement>()?;
    open.SetAttribute(h!("arguments"), &HSTRING::from(link))?;
    open.SetAttribute(h!("content"), &HSTRING::from(nexttodo_core::tr!("打开")))?;
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&app.config().identifier))?;
    notifier.Show(&ToastNotification::CreateToastNotification(&toast)?)
}

/// Whether Windows shows the app's notifications. It has no setting for the app until the app has shown
/// one, and says the setting is not found: they are on then, as for any app new to it.
#[cfg(windows)]
fn notifying(app: &AppHandle) -> windows::core::Result<bool> {
    use windows::UI::Notifications::{NotificationSetting, ToastNotificationManager};
    use windows::Win32::Foundation::ERROR_NOT_FOUND;
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&windows::core::HSTRING::from(&app.config().identifier))?;
    match notifier.Setting() {
        Err(e) if e.code() == ERROR_NOT_FOUND.to_hresult() => Ok(true),
        setting => Ok(setting? == NotificationSetting::Enabled),
    }
}

/// Started at login on Windows, where a new tray icon goes behind “^”: says so, once, for the app not
/// to seem not to have started. A click opens it (docs/desktop.md#开机自启).
#[cfg(windows)]
pub fn tell_started_hidden(app: &AppHandle) {
    let told = match dirs::config(app) {
        Ok(dir) => dir.join("told-hidden"),
        Err(e) => return tracing::warn!("not told where the app is, no config directory: {e}"),
    };
    if told.exists() {
        return;
    }
    // With the app's notifications turned off, it tells the next time, once they are on.
    match notifying(app) {
        Ok(true) => {}
        Ok(false) => return,
        Err(e) => return tracing::warn!("not told where the app is: {e}"),
    }
    let (title, text) = (nexttodo_core::tr!("NextTodo 已在后台运行"), nexttodo_core::tr!("图标位于右下角，收在“^”中时可拖到任务栏上"));
    if let Err(e) = notify(app, &title, &text, &[]) {
        return tracing::warn!("not told where the app is: {e}");
    }
    if let Err(e) = std::fs::create_dir_all(told.parent().expect("in the config directory")).and_then(|()| std::fs::write(&told, "")) {
        tracing::warn!("told where the app is, not noted: {e}");
    }
}

/// Takes over the reminders to come, and those due since the last handover that are still wanted; and the
/// plugins' `notices`. Not written down, they are shown all the same while the app runs. `fresh`, the time the page was asked to hand them over anew that this answers,
/// caught up; `card`, whether they show on the reminder card.
#[tauri::command]
pub fn set_reminders(
    app: AppHandle,
    state: State<Reminders>,
    reminders: Vec<Reminder>,
    again: Option<u32>,
    card: bool,
    notices: Notices,
    fresh: Option<u64>,
) -> Result<(), String> {
    let mut queue = state.queue.lock().expect("never poisoned");
    let now = now_ms();
    queue.hand(reminders, again, card, now);
    queue.take_notices(notices, now);
    queue.answered = queue.answered.max(fresh.unwrap_or(0));
    state.changed.notify_one();
    queue.keep_cards();
    follow(&app);
    queue.keep().map_err(|e| for_user(&nexttodo_core::tr!("保存提醒"), &e))
}

/// Of `reminders`, those to come, and those due since the thread last `looked` that `list` had already,
/// as when the computer has just woken or the app started again: they are still shown, once, if not
/// longer ago than `CATCH_UP_MS`. One just set in the app for a time already past is not, as on
/// Android. Those due before it looked were shown then, if they were to be; unless the clock has gone
/// back since.
fn kept(list: &[Reminder], reminders: Vec<Reminder>, looked: i64, now: i64) -> Vec<Reminder> {
    let shown = looked.min(now).max(now - CATCH_UP_MS);
    let scheduled = |r: &Reminder| list.iter().any(|s| s.is(r.task.as_deref(), r.at));
    reminders.into_iter().filter(|r| r.at > now || (r.at > shown && scheduled(r))).collect()
}

/// Of the plugins' `notices`, those `kept` keeps of reminders, and those due scheduled since `before` was
/// handed over: for now. Not those handed over before and taken away since, as their plugin was turned off.
fn kept_notices(before: &Notices, notices: Vec<Notice>, looked: i64, now: i64) -> Vec<Notice> {
    let shown = looked.min(now).max(now - CATCH_UP_MS);
    let scheduled = |n: &Notice| before.list.iter().any(|b| b.key == n.key && b.at == n.at);
    notices.into_iter().filter(|n| n.at > now || n.made > before.made || (n.at > shown && scheduled(n))).collect()
}

/// Takes back every reminder, those due but not shown yet too, and those on the card: signed out. `made`, the
/// latest on the page's device then, as a handover has it.
#[tauri::command]
pub fn clear_reminders(app: AppHandle, state: State<Reminders>, made: i64) -> Result<(), String> {
    let mut queue = state.queue.lock().expect("never poisoned");
    queue.list.clear();
    queue.notices = Notices { list: Vec::new(), made };
    queue.again.clear();
    queue.cards = Cards::default();
    queue.told.clear();
    queue.keep_cards();
    follow(&app);
    queue.keep().map_err(|e| for_user(&nexttodo_core::tr!("清除提醒"), &e))
}

/// The reminders of `tasks` clicked: they no longer come again.
pub fn opened(app: &AppHandle, tasks: &[String]) {
    let state = app.state::<Reminders>();
    state.queue.lock().expect("never poisoned").again.retain(|a| a.reminder.task.as_ref().is_none_or(|task| !tasks.contains(task)));
}

/// What is on the reminder card, for its page.
#[tauri::command]
pub fn reminder_cards(state: State<Reminders>) -> Vec<OnCard> {
    state.queue.lock().expect("never poisoned").cards.shown.clone()
}

/// The card's page has drawn what is on it `height` high: placed so, it comes in, unless it is not to be in sight.
#[tauri::command]
pub fn place_card(app: AppHandle, state: State<Reminders>, height: f64) {
    state.queue.lock().expect("never poisoned").height = Some(height);
    follow(&app);
}

/// Closes the card: with ×, the reminders on it left to the tray; or once its page has nothing left to show.
#[tauri::command]
pub fn close_card(app: AppHandle, state: State<Reminders>) {
    let mut queue = state.queue.lock().expect("never poisoned");
    queue.away = true;
    follow(&app);
}

/// Brings the card back, from the tray: not ringing, nothing having come.
pub fn show_cards(app: &AppHandle) {
    let state = app.state::<Reminders>();
    let mut queue = state.queue.lock().expect("never poisoned");
    queue.away = false;
    follow(app);
}

/// Whether there are reminders on the card, and it is closed: a click on the tray icon brings it back.
pub fn cards_away(app: &AppHandle) -> bool {
    let state = app.state::<Reminders>();
    let queue = state.queue.lock().expect("never poisoned");
    !queue.cards.shown.is_empty() && queue.away
}

pub fn waiting(app: &AppHandle) -> usize {
    app.state::<Reminders>().queue.lock().expect("never poisoned").waiting()
}

/// Takes `task`'s reminder at `at` off the card, handled, and does `then` with it.
fn handle(app: &AppHandle, task: Option<&str>, at: i64, then: impl FnOnce(&mut Queue, Reminder)) {
    let state = app.state::<Reminders>();
    let mut queue = state.queue.lock().expect("never poisoned");
    // Gone meanwhile, as done elsewhere.
    let Some(r) = queue.handled(task, at) else { return };
    then(&mut queue, r);
    state.changed.notify_one();
    queue.keep_cards();
    follow(app);
}

/// One on the card, as its page names it: a plugin's notification, or a reminder.
#[derive(Deserialize)]
#[serde(untagged)]
pub enum Which {
    Notice { key: String, made: i64 },
    Reminder { task: Option<String>, at: i64 },
}

/// “知道了” on each of `cards`: seen, a plugin's notification without its plugin told (docs/design/plugins/runtime.md).
#[tauri::command]
pub fn dismiss_cards(app: AppHandle, state: State<Reminders>, cards: Vec<Which>) {
    let mut queue = state.queue.lock().expect("never poisoned");
    for card in cards {
        match card {
            Which::Notice { key, made } => drop(queue.notice_handled(&key, made)),
            Which::Reminder { task, at } => {
                if let Some(r) = queue.handled(task.as_deref(), at) {
                    handled(&app, &r, None);
                }
            }
        }
    }
    state.changed.notify_one();
    queue.keep_cards();
    follow(&app);
}

/// Tells the main window's page that `r`, a task's, was seen, or put off `until` then.
fn handled(app: &AppHandle, r: &Reminder, until: Option<i64>) {
    let Some(task) = &r.task else { return };
    if let Err(e) = app.emit_to("main", HANDLED, serde_json::json!({ "task": task, "at": r.at, "until": until })) {
        tracing::warn!("reminder handled on the card not told to the other devices: {e}");
    }
}

/// Marks the reminder's task done, by the main window's page, which has the data.
#[tauri::command]
pub fn complete_card(app: AppHandle, task: String, at: i64) {
    handle(&app, Some(&task), at, |_, r| {
        if let Err(e) = app.emit_to("main", COMPLETE, r) {
            tracing::warn!("task not marked done from the reminder card: {e}");
        }
    });
}

/// Moves the reminder's task to be due on `date`, by the main window's page, as `complete_card` does.
#[tauri::command]
pub fn move_card(app: AppHandle, task: String, at: i64, date: String) {
    handle(&app, Some(&task), at, |_, r| {
        if let Err(e) = app.emit_to("main", MOVE, serde_json::json!({ "reminder": r, "date": date })) {
            tracing::warn!("task not moved from the reminder card: {e}");
        }
    });
}

/// Puts each of the reminders `cards`, of tasks, off `until` (ms), in place of its task's put off before.
#[tauri::command]
pub fn snooze_cards(app: AppHandle, state: State<Reminders>, cards: Vec<(String, i64)>, until: i64) {
    let mut queue = state.queue.lock().expect("never poisoned");
    for (task, at) in cards {
        // Gone meanwhile, as done elsewhere.
        let Some(reminder) = queue.handled(Some(&task), at) else { continue };
        handled(&app, &reminder, Some(until));
        queue.cards.snoozed.retain(|s| s.reminder.task.as_deref() != Some(&task));
        queue.cards.snoozed.push(Snoozed { reminder, until, listed: false });
    }
    state.changed.notify_one();
    queue.keep_cards();
    follow(&app);
}

/// Opens the reminder's task in the main window, or 接下来 for a daily digest.
#[tauri::command]
pub fn open_card(app: AppHandle, task: Option<String>, at: i64) {
    handle(&app, task.as_deref(), at, |_, _| crate::open_main(app.clone(), page(task.as_slice())));
}

/// Takes the plugin's notification `key` scheduled as `made` off the card, and does `then` with it.
fn handle_notice(app: &AppHandle, key: &str, made: i64, then: impl FnOnce(Notice)) {
    let state = app.state::<Reminders>();
    let mut queue = state.queue.lock().expect("never poisoned");
    // Gone meanwhile, as cancelled by its plugin.
    let Some(n) = queue.notice_handled(key, made) else { return };
    then(n);
    queue.keep_cards();
    follow(app);
}

/// Opens the page of a plugin's notification in the main window, as a click on the notification does: the page
/// hands the click to the plugin's background.
#[tauri::command]
pub fn open_notice(app: AppHandle, key: String, made: i64) {
    handle_notice(&app, &key, made, |n| crate::open_main(app.clone(), n.open.trim_start_matches(PAGE_LINK).to_owned()));
}

/// The plugin's notification's button `action`, the how manyth, clicked: the main window's page hands it to the
/// plugin's background, the window not coming to the front.
#[tauri::command]
pub fn tap_notice(app: AppHandle, key: String, made: i64, action: usize) {
    handle_notice(&app, &key, made, |n| {
        let Some(a) = n.actions.get(action) else { return };
        if let Err(e) = app.emit_to("main", TAPPED, &a.open) {
            tracing::warn!("button of a plugin's notification not handed to its background: {e}");
        }
    });
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).expect("after 1970").as_millis() as i64
}

/// Takes back the reminders kept from before, which the web app's first handover is checked against: so
/// before any window is made, whose page may hand them over at once. And those on the card, which show
/// once it has.
pub fn load(app: &AppHandle) {
    let state = app.state::<Reminders>();
    let mut queue = state.queue.lock().expect("never poisoned");
    match dirs::data(app) {
        Ok(dir) => {
            (queue.file, queue.list) = Written::at(dir.join("reminders.json"));
            (queue.notices_file, queue.notices) = Written::at(dir.join("notices.json"));
            (queue.cards_file, queue.cards) = Written::at(dir.join("cards.json"));
        }
        Err(e) => tracing::warn!("reminders not kept, no data directory: {e}"),
    }
}

/// Shows each reminder when its time comes, once the web app has handed them over: of those kept from
/// before, the ones it still wants.
pub fn start(app: AppHandle) {
    // Local mode is switched on or off as the app restarts.
    let fresh_wait = if matches!(crate::local::local_mode(app.clone()), Ok(true)) { FRESH_WAIT_LOCAL } else { FRESH_WAIT };
    std::thread::spawn(move || {
        let state = app.state::<Reminders>();
        let mut queue = state.changed.wait_while(state.queue.lock().expect("never poisoned"), |q| !q.handed).expect("never poisoned");
        loop {
            // Something full screen may have left it.
            if queue.held {
                follow(&app);
            }
            let now = now_ms();
            let due = |at: i64| at <= now && at > now - CATCH_UP_MS;
            if queue.list.iter().any(|r| due(r.at))
                || queue.again.iter().any(|a| due(a.at))
                || queue.cards.snoozed.iter().any(|s| due(s.until))
            {
                queue.asked += 1;
                let asked = queue.asked;
                // Handovers meanwhile may be of the page's copy before it caught up.
                if app.emit_to("main", FRESH, asked).is_ok() {
                    queue = state.changed.wait_timeout_while(queue, fresh_wait, |q| q.answered < asked).expect("never poisoned").0;
                }
            }
            let now = now_ms();
            let (due, rest): (Vec<_>, Vec<_>) = queue.list.drain(..).partition(|r| r.at <= now);
            queue.list = rest;
            let (noticed, rest): (Vec<_>, Vec<_>) = queue.notices.list.drain(..).partition(|n| n.at <= now);
            queue.notices.list = rest;
            queue.looked = now;
            if !(due.is_empty() && noticed.is_empty())
                && let Err(e) = queue.keep()
            {
                tracing::warn!("reminders shown not kept: {e}");
            }
            // Not those missed long ago, as while the computer slept for days.
            let due: Vec<_> = due.into_iter().filter(|r| r.at > now - CATCH_UP_MS).collect();
            // Of the daily digests come due while the computer slept, the last: the others are of days gone.
            let digest = due.iter().filter(|r| r.task.is_none()).map(|r| r.at).max();
            let due: Vec<_> = due.into_iter().filter(|r| r.task.is_some() || Some(r.at) == digest).collect();
            // Once, should several times have gone by while the computer slept; not missed long ago, as the
            // reminders are not.
            let (again, rest): (Vec<_>, Vec<_>) = std::mem::take(&mut queue.again).into_iter().partition(|a| a.at <= now);
            queue.again = rest;
            let again: Vec<_> = again.into_iter().filter(|a| a.at > now - CATCH_UP_MS).collect();
            let (snoozed, rest): (Vec<_>, Vec<_>) = std::mem::take(&mut queue.cards.snoozed).into_iter().partition(|s| s.until <= now);
            queue.cards.snoozed = rest;
            let came = !due.is_empty() || !again.is_empty() || !snoozed.is_empty();
            // On the card, or else as notifications. The oldest first, for a task's reminder come anew to take the
            // place of its own put off or come again, should they come at once. Come again, a reminder put off
            // comes again as one come anew does.
            let remind = |queue: &mut Queue, r: &Reminder| {
                if !queue.on_card(r) {
                    queue.told.push(OnCard::Reminder(r.clone()));
                }
            };
            for s in &snoozed {
                remind(&mut queue, &s.reminder);
                queue.shown(&s.reminder, 0, now);
            }
            for a in &again {
                remind(&mut queue, &a.reminder);
                queue.shown(&a.reminder, a.n, now);
            }
            for r in &due {
                remind(&mut queue, r);
                if r.task.is_some() {
                    queue.shown(r, 0, now);
                }
            }
            let mut carded = false;
            for n in noticed.iter().filter(|n| n.at > now - CATCH_UP_MS) {
                if queue.notice_on_card(n) {
                    carded = true;
                } else {
                    queue.told.push(OnCard::Notice(n.clone()));
                }
            }
            if came || carded {
                queue.keep_cards();
                follow(&app);
            }
            // Linux's page never asks: its windows can't come to the front by themselves (`can.notifyWindow`).
            #[cfg(not(target_os = "linux"))]
            if let Some(page) = window_page(&noticed, now) {
                crate::bring_main(&app, page.trim_start_matches(PAGE_LINK).to_owned());
            }
            // With the queue let go: showing one may keep the system a while, and the pages' calls wait for the
            // queue, the main window's on the thread every window shares.
            while !queue.told.is_empty() {
                let next = queue.next_told();
                drop(queue);
                let shown = match &next[..] {
                    [OnCard::Notice(n)] => notify_notice(&app, n),
                    reminders => notify_reminders(&app, &reminders.iter().filter_map(OnCard::reminder).collect::<Vec<_>>()),
                };
                if let Err(e) = shown {
                    tracing::warn!("notification not shown: {e}");
                }
                queue = state.queue.lock().expect("never poisoned");
            }
            // As of now: handed over meanwhile, some may have come due already.
            let now = now_ms();
            let next = queue
                .list
                .iter()
                .map(|r| r.at)
                .chain(queue.notices.list.iter().map(|n| n.at))
                .chain(queue.again.iter().map(|a| a.at))
                .chain(queue.cards.snoozed.iter().map(|s| s.until))
                .min();
            let most = if queue.held { LOOK_HELD } else { LOOK_AGAIN };
            let wait = next.map_or(most, |at| most.min(Duration::from_millis((at - now).max(0) as u64)));
            queue = state.changed.wait_timeout(queue, wait).expect("never poisoned").0;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reminder(task: &str, at: i64) -> Reminder {
        Reminder {
            title: task.into(),
            body: String::new(),
            note: None,
            at,
            task: Some(task.into()),
            until: None,
            card: serde_json::Map::new(),
        }
    }

    fn tasks(list: Vec<Reminder>) -> Vec<String> {
        list.into_iter().filter_map(|r| r.task).collect()
    }

    #[test]
    fn keeps_what_is_to_come_and_what_was_scheduled_and_missed() {
        let list = [reminder("missed", 150), reminder("moved", 150)];
        let handed = vec![
            reminder("shown", 50),
            reminder("missed", 150),
            reminder("moved", 160),
            reminder("set-past", 150),
            reminder("to-come", 300),
        ];
        assert_eq!(tasks(kept(&list, handed, 100, 200)), ["missed", "to-come"]);
    }

    #[test]
    fn reminders_come_at_once_are_one_notification_and_the_others_each_their_own() {
        let mut queue = Queue {
            told: vec![
                OnCard::Reminder(reminder("a", 100)),
                OnCard::Reminder(digest(100)),
                OnCard::Notice(notice("n", 100, 1)),
                OnCard::Reminder(reminder("b", 100)),
            ],
            ..Queue::default()
        };
        let title = |c: &OnCard| match c {
            OnCard::Reminder(r) => r.title.clone(),
            OnCard::Notice(n) => n.key.clone(),
        };
        let told: Vec<Vec<String>> =
            std::iter::from_fn(|| (!queue.told.is_empty()).then(|| queue.next_told().iter().map(title).collect())).collect();
        assert_eq!(told, [vec!["a".to_owned(), "b".into()], vec![title(&OnCard::Reminder(digest(100)))], vec!["n".into()]]);
    }

    #[test]
    fn notifications_waiting_to_be_shown_go_as_handed_over() {
        let mut queue = Queue {
            told: vec![
                OnCard::Reminder(reminder("kept", 100)),
                OnCard::Reminder(reminder("done", 100)),
                OnCard::Notice(notice("n", 100, 1)),
            ],
            ..Queue::default()
        };
        // Locked, say, while the first was being shown: the page hands them over with their titles hidden.
        queue.hand(vec![Reminder { title: "hidden".into(), ..reminder("kept", 100) }], None, false, 200);
        queue.take_notices(Notices { list: vec![Notice { title: "hidden".into(), ..notice("n", 100, 1) }], made: 1 }, 200);
        let titles: Vec<_> = queue
            .told
            .iter()
            .map(|c| match c {
                OnCard::Reminder(r) => r.title.as_str(),
                OnCard::Notice(n) => n.title.as_str(),
            })
            .collect();
        assert_eq!(titles, ["hidden", "hidden"]);
    }

    #[test]
    fn a_notification_waiting_to_be_shown_goes_once_put_off_elsewhere() {
        let put_off = |r: Reminder| Reminder { until: Some(5000), ..r };
        for handed in [vec![put_off(reminder("a", 100))], vec![reminder("a", 100), put_off(reminder("a", 200))]] {
            let mut queue = Queue { told: vec![OnCard::Reminder(reminder("a", 100))], ..Queue::default() };
            queue.hand(handed.clone(), None, false, 300);
            assert!(queue.told.is_empty(), "{:?}", handed.iter().map(|r| r.at).collect::<Vec<_>>());
            // Handed over so again, as each change does.
            queue.told.push(OnCard::Reminder(reminder("a", 100)));
            queue.hand(handed, None, false, 300);
            assert!(queue.told.is_empty());
        }
    }

    fn notice(key: &str, at: i64, made: i64) -> Notice {
        Notice {
            key: key.into(),
            at,
            made,
            title: key.into(),
            body: String::new(),
            from: None,
            open: String::new(),
            actions: Vec::new(),
            card: None,
            window: None,
        }
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn the_main_window_opens_on_the_page_of_the_latest_notice_asking_to_but_not_for_one_come_late() {
        let asking = |key: &str, at: i64| Notice { window: Some(format!("{PAGE_LINK}/plugins/{key}")), ..notice(key, at, 1) };
        let now = 10 * WINDOW_LATE_MS;
        let noticed = [asking("a", now - 2000), asking("b", now - 1000), notice("c", now, 1)];
        assert_eq!(window_page(&noticed, now), Some("nexttodo://page/plugins/b"));
        assert_eq!(window_page(&[asking("slept", now - WINDOW_LATE_MS), notice("c", now, 1)], now), None);
    }

    #[test]
    fn keeps_the_plugins_to_come_missed_and_scheduled_for_now_since_but_not_those_taken_away_meanwhile() {
        let before = Notices { list: vec![notice("missed", 150, 10), notice("moved", 150, 10)], made: 20 };
        let handed = vec![
            notice("missed", 150, 10),
            notice("moved", 160, 11),
            notice("off-and-back", 150, 20),
            notice("now", 190, 21),
            notice("to-come", 300, 12),
        ];
        let kept = kept_notices(&before, handed, 100, 200);
        assert_eq!(kept.iter().map(|n| n.key.as_str()).collect::<Vec<_>>(), ["missed", "now", "to-come"]);
    }

    #[test]
    fn keeps_what_was_missed_only_for_a_while() {
        let day = 24 * 3600 * 1000;
        let now = 10 * day;
        let list = [reminder("days-ago", now - 4 * day), reminder("yesterday", now - day)];
        // Started again: nothing looked since then.
        let handed = vec![reminder("days-ago", now - 4 * day), reminder("yesterday", now - day)];
        assert_eq!(tasks(kept(&list, handed, 0, now)), ["yesterday"]);
    }

    #[test]
    fn handed_again_before_shown_keeps_what_was_missed_while_wanted() {
        let now = 1_000_000;
        let list = [reminder("missed", now - 100)];
        let again = kept(&list, vec![reminder("missed", now - 100)], 0, now);
        assert_eq!(tasks(kept(&again, vec![reminder("missed", now - 100)], 0, now + 10)), ["missed"]);
        assert!(kept(&again, Vec::new(), 0, now + 10).is_empty());
    }

    #[test]
    fn a_reminder_comes_again_five_times_at_most_and_only_its_tasks_last() {
        let mut queue = Queue { every: Some(5), ..Queue::default() };
        queue.shown(&reminder("a", 100), 0, 1000);
        queue.shown(&reminder("a", 200), 0, 2000);
        assert_eq!(queue.again.iter().map(|a| (a.reminder.at, a.at, a.n)).collect::<Vec<_>>(), [(200, 2000 + 300_000, 1)]);
        for n in 1..5 {
            queue.shown(&reminder("a", 200), n, 3000);
        }
        assert_eq!(queue.again[0].n, 5);
        queue.shown(&reminder("a", 200), 5, 4000);
        assert!(queue.again.is_empty());
    }

    #[test]
    fn coming_again_goes_on_as_handed_over_but_stops_for_another_interval() {
        let mut queue = Queue { every: Some(5), ..Queue::default() };
        queue.shown(&reminder("a", 100), 0, 1000);
        queue.shown(&reminder("b", 100), 0, 1000);
        queue.hand(vec![reminder("a", 100)], Some(5), false, 2000);
        assert_eq!(queue.again.iter().map(|a| a.reminder.task.as_deref()).collect::<Vec<_>>(), [Some("a")]);
        queue.hand(vec![reminder("a", 100)], Some(10), false, 3000);
        assert!(queue.again.is_empty());
    }

    #[test]
    fn clock_gone_back_keeps_only_what_is_to_come() {
        let list = [reminder("a", 150)];
        assert_eq!(tasks(kept(&list, vec![reminder("a", 150), reminder("b", 250)], 300, 200)), ["b"]);
    }

    /// A queue showing on the card, as the page has it.
    fn on_card() -> Queue {
        Queue { card: true, ..Queue::default() }
    }

    fn digest(at: i64) -> Reminder {
        Reminder { task: None, ..reminder("digest", at) }
    }

    fn shown(queue: &Queue) -> Vec<(Option<&str>, i64)> {
        queue.cards.shown.iter().filter_map(OnCard::reminder).map(|r| (r.task.as_deref(), r.at)).collect()
    }

    #[test]
    fn the_card_has_a_tasks_latest_reminder_and_the_latest_digest_in_the_order_they_came() {
        let mut queue = on_card();
        for r in [reminder("a", 100), digest(150), reminder("b", 200), reminder("a", 300), digest(400)] {
            assert!(queue.on_card(&r));
        }
        assert_eq!(shown(&queue), [(Some("a"), 300), (None, 400), (Some("b"), 200)]);
        // Notifications here, it is for one.
        assert!(!Queue::default().on_card(&reminder("a", 100)));
    }

    #[test]
    fn the_card_goes_on_as_handed_over_and_without_what_is_done_or_moved() {
        let mut queue = on_card();
        for r in [reminder("kept", 100), reminder("done", 100), reminder("moved", 100), digest(100)] {
            queue.on_card(&r);
        }
        queue.cards.snoozed = vec![
            Snoozed { reminder: reminder("put-off", 100), until: 500, listed: false },
            Snoozed { reminder: reminder("deleted", 100), until: 500, listed: false },
        ];
        let renamed = Reminder { title: "renamed".into(), ..reminder("kept", 100) };
        let handed = vec![renamed, reminder("moved", 200), digest(100), reminder("put-off", 100)];
        queue.hand(handed.clone(), None, true, 300);
        assert_eq!(shown(&queue), [(Some("kept"), 100), (None, 100)]);
        assert_eq!(queue.cards.shown[0].reminder().map(|r| r.title.as_str()), Some("renamed"));
        assert_eq!(queue.cards.snoozed.iter().map(|s| (s.reminder.task.as_deref(), s.until)).collect::<Vec<_>>(), [(Some("put-off"), 500)]);
        // Turned off, the card shows nothing; what is put off still comes, as a notification.
        queue.hand(handed, None, false, 300);
        assert!(queue.cards.shown.is_empty());
        assert_eq!(queue.cards.snoozed.len(), 1);
    }

    #[test]
    fn handled_it_leaves_the_card_and_comes_no_more_again() {
        let mut queue = Queue { every: Some(5), ..on_card() };
        for r in [reminder("a", 100), reminder("b", 100)] {
            queue.on_card(&r);
            queue.shown(&r, 0, 1000);
        }
        assert!(queue.handled(Some("a"), 200).is_none());
        assert_eq!(queue.handled(Some("a"), 100).map(|r| r.at), Some(100));
        assert_eq!(shown(&queue), [(Some("b"), 100)]);
        assert_eq!(queue.again.iter().map(|a| a.reminder.task.as_deref()).collect::<Vec<_>>(), [Some("b")]);
    }

    #[test]
    fn a_tasks_reminder_come_takes_the_place_of_its_put_off_one() {
        let mut queue = on_card();
        queue.cards.snoozed = vec![
            Snoozed { reminder: reminder("a", 100), until: 500, listed: false },
            Snoozed { reminder: reminder("b", 100), until: 500, listed: false },
        ];
        queue.on_card(&reminder("a", 300));
        assert_eq!(queue.cards.snoozed.iter().map(|s| s.reminder.task.as_deref()).collect::<Vec<_>>(), [Some("b")]);
    }

    #[test]
    fn put_off_elsewhere_it_leaves_the_card_and_comes_then_but_not_once_that_has_gone_by() {
        let mut queue = Queue { every: Some(5), ..on_card() };
        for r in [reminder("a", 100), reminder("b", 100)] {
            queue.on_card(&r);
            queue.shown(&r, 0, 1000);
        }
        queue.cards.snoozed = vec![Snoozed { reminder: reminder("a", 100), until: 3000, listed: false }];
        let put_off = Reminder { until: Some(5000), ..reminder("a", 100) };
        queue.hand(vec![put_off.clone(), reminder("b", 100)], Some(5), true, 2000);
        assert_eq!(shown(&queue), [(Some("b"), 100)]);
        assert_eq!(queue.again.iter().map(|a| a.reminder.task.as_deref()).collect::<Vec<_>>(), [Some("b")]);
        assert_eq!(queue.cards.snoozed.iter().map(|s| (s.reminder.task.as_deref(), s.until)).collect::<Vec<_>>(), [(Some("a"), 5000)]);
        // Come since, and on the card again: a list still saying so leaves it there.
        queue.cards.snoozed.clear();
        queue.on_card(&reminder("a", 100));
        queue.hand(vec![put_off, reminder("b", 100)], Some(5), true, 6000);
        assert_eq!(shown(&queue), [(Some("b"), 100), (Some("a"), 100)]);
        assert!(queue.cards.snoozed.is_empty());
        // Missed here, and put off elsewhere till a time gone by as well: missed all the same.
        let mut asleep = Queue::default();
        asleep.hand(vec![reminder("a", 100)], None, false, 50);
        asleep.hand(vec![Reminder { until: Some(5000), ..reminder("a", 100) }], None, false, 6000);
        assert_eq!(tasks(asleep.list), ["a"]);
    }

    fn snoozed(queue: &Queue) -> Vec<(Option<&str>, i64)> {
        queue.cards.snoozed.iter().map(|s| (s.reminder.task.as_deref(), s.until)).collect()
    }

    #[test]
    fn taken_from_the_list_a_put_off_goes_as_the_list_does_and_one_put_off_here_stays() {
        let mut queue = on_card();
        let listed = |task, until| Snoozed { reminder: reminder(task, 100), until, listed: true };
        queue.cards.snoozed = vec![
            listed("revoked", 5000),
            listed("overtaken", 5000),
            listed("same", 3000),
            Snoozed { listed: false, ..listed("here", 5000) },
        ];
        let handed = vec![
            reminder("revoked", 100),
            Reminder { until: Some(3000), ..reminder("overtaken", 100) },
            Reminder { until: Some(3000), ..reminder("same", 100) },
            Reminder { until: Some(3000), ..reminder("here", 100) },
        ];
        queue.hand(handed, None, true, 4000);
        assert_eq!(snoozed(&queue), [(Some("same"), 3000), (Some("here"), 5000)]);
        // Said so by the page as it sends it, then taken back, as by an older server: put off here, it stays.
        let mut queue = on_card();
        queue.cards.snoozed = vec![Snoozed { reminder: reminder("a", 100), until: 5000, listed: false }];
        queue.hand(vec![Reminder { until: Some(5000), ..reminder("a", 100) }], None, true, 2000);
        queue.hand(vec![reminder("a", 100)], None, true, 2100);
        assert_eq!(snoozed(&queue), [(Some("a"), 5000)]);
    }

    #[test]
    fn a_later_reminder_put_off_elsewhere_while_asleep_takes_the_place_of_the_earlier_missed() {
        let mut queue = Queue { every: Some(5), ..on_card() };
        queue.hand(vec![reminder("a", 100), reminder("a", 200)], Some(5), true, 50);
        queue.hand(vec![reminder("a", 100), Reminder { until: Some(400), ..reminder("a", 200) }], Some(5), true, 220);
        assert!(queue.list.is_empty());
        assert_eq!(snoozed(&queue), [(Some("a"), 400)]);
        // Shown here already, the earlier leaves the card and comes no more again.
        let mut queue = Queue { every: Some(5), ..on_card() };
        queue.on_card(&reminder("a", 100));
        queue.shown(&reminder("a", 100), 0, 150);
        queue.hand(vec![reminder("a", 100), Reminder { until: Some(400), ..reminder("a", 200) }], Some(5), true, 220);
        assert!(queue.cards.shown.is_empty() && queue.again.is_empty());
    }

    /// What is on the card, in order: a reminder by its task, a digest as `digest`, a notice by its key and made.
    #[test]
    fn the_cards_page_is_told_of_what_has_changed_alone_and_the_card_comes_in_once_drawn() {
        let mut queue = on_card();
        assert_eq!(queue.step(false, false, false), Step::Close, "nothing on it");
        queue.on_card(&reminder("a", 1));
        assert_eq!(queue.step(false, false, false), Step::Make);
        assert_eq!(queue.step(true, false, false), Step::Come { height: None, show: false, ring: false }, "its page is still to draw it");
        queue.height = Some(120.0);
        assert_eq!(queue.step(true, false, false), Step::Come { height: Some(120.0), show: true, ring: true });
        // Handed over again, nothing changed: nothing of it goes to the page.
        queue.hand(vec![reminder("a", 1)], None, true, 2);
        assert_eq!(queue.step(true, true, false), Step::Come { height: None, show: true, ring: false });
        queue.on_card(&reminder("b", 2));
        assert_eq!(queue.step(true, true, false), Step::Tell);
        assert_eq!(queue.step(true, true, false), Step::Come { height: None, show: true, ring: true });
    }

    #[test]
    fn the_same_reminder_come_again_rings_with_nothing_drawn_anew() {
        let mut queue = on_card();
        queue.on_card(&reminder("a", 1));
        queue.step(false, false, false);
        queue.height = Some(120.0);
        queue.step(true, false, false);
        queue.on_card(&reminder("a", 1));
        assert_eq!(queue.step(true, true, false), Step::Come { height: None, show: true, ring: true });
    }

    #[test]
    fn the_card_waits_something_full_screen_out_and_then_comes_in_and_rings_by_itself() {
        let mut queue = on_card();
        queue.on_card(&reminder("a", 1));
        queue.step(false, false, true);
        queue.height = Some(120.0);
        assert_eq!(queue.step(true, false, true), Step::Come { height: Some(120.0), show: false, ring: false });
        assert!(queue.held);
        assert_eq!(queue.step(true, true, true), Step::Come { height: None, show: false, ring: false });
        assert_eq!(queue.step(true, true, false), Step::Come { height: None, show: true, ring: true });
        assert!(!queue.held);
    }

    #[test]
    fn closed_the_card_goes_whatever_its_page_still_says_and_comes_back_with_another() {
        let mut queue = on_card();
        queue.on_card(&reminder("a", 1));
        queue.step(false, false, false);
        queue.away = true;
        queue.height = Some(120.0);
        assert_eq!(queue.step(true, true, false), Step::Close);
        queue.on_card(&reminder("b", 2));
        assert_eq!(queue.step(false, false, false), Step::Make);
        assert_eq!(
            queue.step(true, false, false),
            Step::Come { height: None, show: false, ring: false },
            "not as high as the one before was"
        );
    }

    fn on(queue: &Queue) -> Vec<String> {
        let one = |c: &OnCard| match c {
            OnCard::Notice(n) => format!("{} {}", n.key, n.made),
            OnCard::Reminder(r) => r.task.clone().unwrap_or_else(|| "digest".into()),
        };
        queue.cards.shown.iter().map(one).collect()
    }

    #[test]
    fn a_plugins_notice_goes_on_the_card_in_place_of_its_own_unless_it_is_for_a_notification() {
        let mut queue = on_card();
        assert!(queue.notice_on_card(&notice("p a", 100, 1)));
        assert!(queue.on_card(&reminder("t", 150)));
        assert!(queue.notice_on_card(&notice("p a", 200, 2)));
        assert!(!queue.notice_on_card(&Notice { card: Some(false), ..notice("p b", 200, 3) }));
        assert_eq!(on(&queue), ["p a 2", "t"]);
        // Notifications here, it is one.
        assert!(!Queue::default().notice_on_card(&notice("p a", 100, 1)));
    }

    #[test]
    fn a_notice_on_the_card_goes_on_as_handed_over_and_leaves_it_cancelled_or_scheduled_anew() {
        let mut queue = on_card();
        for n in [notice("kept", 100, 1), notice("cancelled", 100, 2), notice("anew", 100, 3)] {
            queue.notice_on_card(&n);
        }
        queue.on_card(&reminder("t", 100));
        // Locked now, it says only whose it is.
        let hidden = Notice { title: "Plugin".into(), ..notice("kept", 100, 1) };
        queue.hand(vec![reminder("t", 100)], None, true, 300);
        queue.take_notices(Notices { list: vec![hidden, notice("anew", 400, 4)], made: 4 }, 300);
        assert_eq!(on(&queue), ["kept 1", "t"]);
        assert!(matches!(&queue.cards.shown[0], OnCard::Notice(n) if n.title == "Plugin"));
        // Handled, it leaves the card; the reminder stays.
        assert!(queue.notice_handled("kept", 2).is_none());
        assert_eq!(queue.notice_handled("kept", 1).map(|n| n.made), Some(1));
        assert_eq!(on(&queue), ["t"]);
        // Turned off, the card shows none of them.
        queue.notice_on_card(&notice("anew", 400, 4));
        queue.hand(vec![reminder("t", 100)], None, false, 500);
        assert!(queue.cards.shown.is_empty());
    }

    #[test]
    fn the_card_kept_reads_as_it_was_with_notices_and_without() {
        let before: Cards = serde_json::from_str(r#"{"shown":[{"title":"t","body":"","at":100,"task":"t","completable":true},{"title":"d","body":"","at":100,"task":null}],"snoozed":[]}"#)
            .expect("kept before notices came on the card");
        assert!(
            matches!(&before.shown[..], [OnCard::Reminder(t), OnCard::Reminder(d)] if t.task.as_deref() == Some("t") && t.card.contains_key("completable") && d.task.is_none())
        );
        let mut queue = on_card();
        queue.notice_on_card(&Notice {
            actions: vec![NoticeAction { title: "Go".into(), open: "nexttodo://page/x".into() }],
            ..notice("n", 100, 1)
        });
        queue.on_card(&digest(100));
        let kept: Cards = serde_json::from_str(&serde_json::to_string(&queue.cards).expect("written")).expect("read back");
        assert!(matches!(&kept.shown[..], [OnCard::Notice(n), OnCard::Reminder(d)] if n.actions.len() == 1 && d.task.is_none()));
    }
}
