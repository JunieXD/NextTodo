//! What a phone's widgets say (docs/android/widgets.md), by the clock there: of the lists the phone keeps, as the app handed them over or the
//! server's `next` and `agenda` tools gave them since. The same on every phone, which draws it: how large each part is, its colours and what
//! a tap does are each one's own.

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;

use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use crate::i18n;
use crate::model::{CardRow, Date, Language, Occurrence, Time};
use crate::reminders::format_due;
use crate::repeat::parts;
use crate::tr;

/// What a widget is to show, and how it says it.
#[derive(Deserialize)]
struct Ask {
    show: Show,
    /// The day and the time there.
    today: Date,
    time: Time,
    language: Language,
    #[serde(default)]
    countdown: Countdown,
    /// The folder it is switched to, and those left out of what is there.
    #[serde(default)]
    within: Option<Within>,
    #[serde(default)]
    without: Vec<String>,
    /// The change the list is as of.
    #[serde(default)]
    seq: Option<i64>,
    /// The tasks done on the phone, by task and time (`done_key`), each by the change that did it, or none while that waits to be sent: a
    /// list from before still has them.
    #[serde(default)]
    done: HashMap<String, Option<i64>>,
    /// Those ticked off and being completed, which stay meanwhile, shown done.
    #[serde(default)]
    ticked: Vec<Ticked>,
    /// How many there are of what it is to show, where the list has the first of them alone.
    #[serde(default)]
    total: Option<usize>,
    /// The most tasks in a list, the rest only counted.
    most: usize,
    /// Without the later times of repeating tasks, or what has ended.
    #[serde(default)]
    no_later: bool,
    #[serde(default)]
    no_ended: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Show {
    /// What can be done now, or is on a page: “接下来”.
    Next,
    /// The days a calendar's data is to have: from the first of last month's weeks to the last of the month after next's.
    Span,
    #[serde(untagged)]
    Calendar(Calendar),
}

/// What is shown of an agenda.
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Calendar {
    /// What is overdue, and due in the 7 days from today: “日程”.
    Agenda,
    /// So many days from today, or of a `whole` week the start, `by` weeks on; and what the days `lists` has list, or all of them: “一周”.
    Days { whole: bool, by: i32, days: u32, lists: Option<Vec<Date>> },
    /// Seven of those by the hour: “时间轴”.
    Hours { whole: bool, by: i32 },
    /// The weeks of the month `by` months on; and lists as of the days: “月历”.
    Month { by: i32, lists: Option<Vec<Date>> },
}

/// Which tasks' due dates are written as the days left: all, or those with one of `tags`.
#[derive(Default, Deserialize)]
struct Countdown {
    all: bool,
    #[serde(default)]
    tags: Vec<String>,
}

impl Countdown {
    fn of(&self, tags: &[String]) -> bool {
        self.all || tags.iter().any(|t| self.tags.contains(t))
    }
}

/// What is in the folder at `path`, or, `direct`, right there alone.
#[derive(Deserialize)]
struct Within {
    path: String,
    #[serde(default)]
    direct: bool,
}

/// Whether the folder at `path` is the one at `folder`, or in it.
fn in_folder(path: &str, folder: &str) -> bool {
    path.strip_prefix(folder).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

#[derive(Deserialize)]
struct Ticked {
    task: String,
    #[serde(default)]
    occurrence: Option<Occurrence>,
}

/// A day, with a time or not.
#[derive(Clone, PartialEq, Deserialize)]
struct Dated {
    date: Date,
    #[serde(default)]
    time: Option<Time>,
}

/// A due date as the lists have it: whether it repeats, and the start of its span.
#[derive(Clone, PartialEq, Deserialize)]
struct Due {
    #[serde(flatten)]
    at: Dated,
    #[serde(default, rename = "repeat", deserialize_with = "there")]
    repeats: bool,
    #[serde(default)]
    from: Option<Dated>,
}

/// Whether there is a value, whatever it is.
fn there<'de, D: serde::Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    Option::<IgnoredAny>::deserialize(d).map(|value| value.is_some())
}

/// A moment by the clock there.
type At = (Date, Time);

/// How many days from today “日程” lists.
const AGENDA_DAYS: u32 = 7;

/// When what is due `at` is late: a date alone at the end of that day; or as it begins, should it be the `start` of a span.
fn deadline(at: &Dated, start: bool) -> At {
    match &at.time {
        Some(time) => (at.date.clone(), time.clone()),
        None => (if start { at.date.clone() } else { at.date.plus(1) }, midnight()),
    }
}

fn midnight() -> Time {
    Time::try_from("00:00".to_owned()).expect("a time of day")
}

#[derive(Clone, PartialEq, Deserialize)]
struct Completions {
    count: u32,
    last: Date,
}

/// What a plugin puts after a title, or on a day.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
struct Badge {
    text: String,
    color: String,
}

/// The time a task is due now, should it repeat.
fn occurrence(due: Option<&Due>, completions: Option<&Completions>) -> Option<Occurrence> {
    due.filter(|d| d.repeats).map(|d| Occurrence { due: d.at.date.clone(), completions: completions.map_or(0, |c| c.count) })
}

/// The `next` tool's answer, or the page's list (`widgetTasks`), whose tasks are all in `tasks`.
#[derive(Deserialize)]
struct NextList {
    tasks: Vec<NextTask>,
    /// Of a plugin's card, what it lists of its own before its tasks (docs/design/plugins/runtime.md#卡片的清单).
    #[serde(default)]
    rows: Vec<CardRow>,
    /// Those back tomorrow, done with for today, each with where it goes among them.
    #[serde(default)]
    resting: Vec<NextTask>,
    /// Those that can't be done yet.
    #[serde(default)]
    waiting: Vec<NextTask>,
    #[serde(default)]
    total: usize,
    #[serde(default)]
    waiting_total: usize,
}

#[derive(Deserialize)]
struct NextTask {
    id: String,
    title: String,
    folder: String,
    #[serde(default)]
    due: Option<Due>,
    /// The deadline of a task after it that it is to make, or the start of its span, `from`.
    #[serde(default)]
    due_by: Option<DueBy>,
    #[serde(default)]
    completions: Option<Completions>,
    #[serde(default)]
    step: Option<(u32, u32)>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    badges: Vec<Badge>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    waiting: bool,
    #[serde(default = "yes")]
    editable: bool,
    #[serde(default)]
    back_on: Option<Date>,
    #[serde(default)]
    index: usize,
}

#[derive(Deserialize)]
struct DueBy {
    #[serde(flatten)]
    at: Dated,
    #[serde(default)]
    from: bool,
    #[serde(default)]
    tags: Vec<String>,
}

fn yes() -> bool {
    true
}

/// The `agenda` tool's answer with `done`, or the page's (`widgetAgenda`).
#[derive(Deserialize)]
struct Agenda {
    overdue: Vec<Entry>,
    days: Vec<AgendaDay>,
    #[serde(default)]
    plugin_marks: Vec<PluginMark>,
}

#[derive(Deserialize)]
struct AgendaDay {
    date: Date,
    tasks: Vec<Entry>,
    /// What was due then and has ended, or a time of a repeating one done.
    #[serde(default)]
    done: Vec<Entry>,
}

#[derive(Deserialize)]
struct PluginMark {
    date: Date,
    #[serde(flatten)]
    mark: Badge,
}

/// A task on a day; `later`, at a time a repeating one is due after the one due now, its `due` still that one's.
#[derive(Deserialize)]
struct Entry {
    id: String,
    title: String,
    folder: String,
    #[serde(default)]
    due: Option<Due>,
    #[serde(default)]
    completions: Option<Completions>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    badges: Vec<Badge>,
    #[serde(default = "yes")]
    mine: bool,
    #[serde(default = "yes")]
    editable: bool,
    #[serde(default)]
    later: bool,
    #[serde(default)]
    later_due: Option<Date>,
    #[serde(default)]
    later_from: Option<Dated>,
    #[serde(default)]
    done_on: Option<Date>,
}

/// What the page writes with the days (`widgetDays`), from `from` on.
#[derive(Default, Deserialize)]
struct Written {
    #[serde(default)]
    from: Option<Date>,
    /// `monday` or `sunday`.
    #[serde(default)]
    week_start: String,
    #[serde(default)]
    days: Vec<DayNote>,
    /// The tags marked on the month, in order.
    #[serde(default)]
    marks: Vec<String>,
    /// The hours “时间轴” shows, from one to another.
    #[serde(default)]
    hours: Option<(u32, u32)>,
}

/// Those it shows where the settings have none: from the morning to the evening.
const HOURS: (u32, u32) = (8, 21);

/// A day's festival, solar term or lunar day; `name`, the holiday in full for a screen reader where `text` only says 补假.
#[derive(Deserialize)]
struct DayNote {
    text: String,
    /// In the colour of a festival.
    #[serde(default)]
    note: bool,
    #[serde(default)]
    name: Option<String>,
    /// `off`, or `work`, made up for one.
    #[serde(default)]
    holiday: Option<String>,
}

impl Written {
    fn day(&self, date: &Date) -> Option<&DayNote> {
        usize::try_from(date.days_after(self.from.as_ref()?)).ok().and_then(|i| self.days.get(i))
    }

    /// The first day of `date`'s week.
    fn week_of(&self, date: &Date) -> Date {
        date.minus((date.weekday() + u32::from(self.week_start == "sunday")) % 7)
    }
}

/// A time a task is due, listed.
#[derive(Clone, Copy)]
struct Listed<'a> {
    task: &'a Entry,
    due: &'a Date,
    time: Option<&'a Time>,
    from: Option<&'a Dated>,
    ended: bool,
}

impl<'a> Listed<'a> {
    /// Of a repeating one, its time due now, or the later one.
    fn open(task: &'a Entry, on: &'a Date) -> Self {
        let due = task.due.as_ref();
        let time = due.and_then(|d| d.at.time.as_ref());
        match &task.later_due {
            Some(later) => Listed { task, due: later, time, from: task.later_from.as_ref(), ended: false },
            None => Listed { task, due: due.map_or(on, |d| &d.at.date), time, from: due.and_then(|d| d.from.as_ref()), ended: false },
        }
    }

    /// Ended `on` a day: a repeating one's time done is due on it, with no span.
    fn ended(task: &'a Entry, on: &'a Date) -> Self {
        let open = Listed::open(task, on);
        if task.done_on.is_some() { Listed { due: on, from: None, ended: true, ..open } } else { Listed { ended: true, ..open } }
    }

    fn at(&self) -> Dated {
        Dated { date: self.due.clone(), time: self.time.cloned() }
    }

    /// The last day it is on: one due at midnight ends the day before.
    fn last(&self) -> Date {
        if self.from.is_some() && self.time == Some(&midnight()) { self.due.minus(1) } else { self.due.clone() }
    }

    /// When it is on `day`: as it starts then, or else as it is due; those with no time last.
    fn when(&self, day: &Date) -> &str {
        let time = self.from.filter(|f| f.date == *day).map_or(self.time, |f| f.time.as_ref());
        time.map_or("24:00", Time::as_str)
    }

    /// The hours of `day` it is drawn in: the one it is due in, or those its span overlaps then, none on the day that ends at its midnight;
    /// nothing for one of whole days: with no time, or a span of a day or more.
    fn hours(&self, day: &Date) -> Option<Range<u32>> {
        let minutes = |t: &Time| t.as_str()[..2].parse::<u32>().expect("an hour") * 60 + t.as_str()[3..].parse::<u32>().expect("minutes");
        let end = minutes(self.time?);
        let Some(from) = self.from else { return Some(end / 60..end / 60 + 1) };
        let start = minutes(from.time.as_ref()?);
        let (first, past) = (if *day == from.date { start / 60 } else { 0 }, if day == self.due { end } else { 1440 });
        // Over at the midnight it starts with, it is on no hour of the day, nor on all of it.
        if past > 0 && i64::from(end) + 1440 * self.due.days_after(&from.date) - i64::from(start) >= 1440 {
            return None;
        }
        Some(first..past.div_ceil(60))
    }
}

/// How what is on a day is drawn: the first matters most, which several drawn as one take.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
enum State {
    Overdue,
    Ready,
    Waiting,
    Later,
    Done,
}

/// What of when a task is due it is written in: late, due today, or neither.
#[derive(Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Tone {
    Overdue,
    Today,
    #[default]
    Later,
}

/// When a task is due, as it is written, and `short`, where there is little room, unless it says nothing then.
#[derive(Serialize)]
struct When {
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    short: Option<String>,
}

/// A task in a list, or a row of a plugin's card.
#[derive(Default, Serialize)]
struct Row<'a> {
    id: &'a str,
    title: &'a str,
    /// The path of its folder, whose colours it has; and as it is written, unless that is the top level.
    path: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    folder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    occurrence: Option<Occurrence>,
    /// Which it is along those before and after it, `2/5`.
    #[serde(skip_serializing_if = "Option::is_none")]
    step: Option<String>,
    badges: &'a [Badge],
    /// The user's to do, not someone else's in a shared folder.
    mine: bool,
    circle: Circle,
    ticked: bool,
    /// Done for today, or not to be done yet.
    faint: bool,
    /// Said before when it is due: 今天已完成, 之后的一次.
    #[serde(skip_serializing_if = "Option::is_none")]
    also: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    due: Option<When>,
    tone: Tone,
    /// Said of one due later than a task after it.
    #[serde(skip_serializing_if = "Option::is_none")]
    late: Option<String>,
    /// Of a card's row, what is its own.
    #[serde(skip_serializing_if = "Option::is_none")]
    card: Option<OfCard<'a>>,
}

/// Of a row of a plugin's card: the page of the plugin's it opens, or the plugin itself; and whether it is `done` as the plugin has it, which
/// says what a tap on its circle asks, whatever it shows meanwhile.
#[derive(Serialize)]
struct OfCard<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    page: Option<&'a str>,
    done: bool,
}

/// The circle of a task: to be ticked, only to view, or dashed, of one that can't be done now. Of a card's row, to be ticked too, or
/// ticked and to be ticked off; or it has none.
#[derive(Default, Serialize)]
#[serde(rename_all = "snake_case")]
enum Circle {
    Tick,
    View,
    Dashed,
    Ticked,
    #[default]
    None,
}

impl Circle {
    fn of(ready: bool, editable: bool) -> Self {
        match (ready, editable) {
            (true, true) => Circle::Tick,
            (true, false) => Circle::View,
            (false, _) => Circle::Dashed,
        }
    }
}

/// What a list has under `title`: a day's name, that of what is overdue, or none.
#[derive(Serialize)]
struct Group<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    overdue: bool,
    rows: Vec<Row<'a>>,
}

#[derive(Serialize)]
struct Groups<'a> {
    groups: Vec<Group<'a>>,
    /// How many more there are, and as that is written.
    more: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    more_text: Option<String>,
    /// Said in place of none.
    #[serde(skip_serializing_if = "Option::is_none")]
    nothing: Option<String>,
}

/// A day's list, under its name.
#[derive(Serialize)]
struct DayList<'a> {
    title: String,
    #[serde(flatten)]
    list: Groups<'a>,
}

/// A day at the top of a week.
#[derive(Serialize)]
struct Day<'a> {
    date: &'a Date,
    weekday: String,
    number: u32,
    today: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    holiday: Option<&'a str>,
    dots: Vec<Dot<'a>>,
}

/// A task in little.
#[derive(Serialize)]
struct Dot<'a> {
    path: &'a str,
    mine: bool,
    overdue: bool,
}

/// What is drawn as one: a task, `id`, in the colours of its folder, or several.
#[derive(Serialize)]
struct Block<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<&'a str>,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<&'a str>,
    mine: bool,
    state: State,
}

#[derive(Serialize)]
struct Hour<'a> {
    /// `8:00`, or 全天 of what has no time.
    text: String,
    now: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    hour: Option<u32>,
    /// A day each.
    cells: Vec<Option<Block<'a>>>,
}

/// What is written with a day of the month.
#[derive(Serialize)]
struct Note<'a> {
    text: &'a str,
    /// For a screen reader.
    say: String,
    /// A tag's colour, by its name, or a plugin's; or else a festival's.
    #[serde(skip_serializing_if = "Option::is_none")]
    tag: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    color: Option<&'a str>,
    festive: bool,
}

#[derive(Serialize)]
struct MonthDay<'a> {
    date: Date,
    number: u32,
    today: bool,
    in_month: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    holiday: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<Note<'a>>,
    dots: Vec<Dot<'a>>,
    /// All on it as one, should there be several; and each, those `across` days too, which go over them where there is room.
    #[serde(skip_serializing_if = "Option::is_none")]
    all: Option<Block<'a>>,
    titles: Vec<Title<'a>>,
}

#[derive(Serialize)]
struct Title<'a> {
    #[serde(flatten)]
    block: Block<'a>,
    across: bool,
}

/// A task over several days of a week, from its day `a` to `b`, 0 to 6: in the first lane free on all of them, those starting first on top.
#[derive(Serialize)]
struct Bar<'a> {
    #[serde(flatten)]
    block: Block<'a>,
    lane: usize,
    a: usize,
    b: usize,
    /// Whether it starts and ends within the week.
    starts: bool,
    ends: bool,
}

#[derive(Serialize)]
struct Week<'a> {
    days: Vec<MonthDay<'a>>,
    bars: Vec<Bar<'a>>,
}

/// What each kind of widget says, and until when.
#[derive(Serialize)]
struct Says<'a> {
    #[serde(flatten)]
    list: Groups<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    until: Option<String>,
}

#[derive(Serialize)]
struct Days<'a> {
    days: Vec<Day<'a>>,
    lists: BTreeMap<Date, DayList<'a>>,
    until: String,
}

#[derive(Serialize)]
struct Hours<'a> {
    days: Vec<Day<'a>>,
    rows: Vec<Hour<'a>>,
    until: String,
}

#[derive(Serialize)]
struct Month<'a> {
    title: String,
    weekdays: Vec<String>,
    weeks: Vec<Week<'a>>,
    lists: BTreeMap<Date, DayList<'a>>,
    /// `逾期 3`, should anything be.
    #[serde(skip_serializing_if = "Option::is_none")]
    overdue: Option<String>,
    until: String,
}

/// What is due each day, and what is overdue, as of the day there; and what was due each day and has ended.
struct Lists<'a> {
    overdue: Vec<Listed<'a>>,
    days: BTreeMap<&'a Date, Vec<Listed<'a>>>,
    ended: BTreeMap<&'a Date, Vec<Listed<'a>>>,
}

impl<'a> Lists<'a> {
    fn on(&self, day: &Date) -> &[Listed<'a>] {
        self.days.get(day).map_or(&[], Vec::as_slice)
    }
}

/// By which a task done on the phone is known: itself, and the time of it should it repeat.
fn done_key(task: &str, occurrence: Option<&Occurrence>) -> String {
    occurrence.map_or_else(|| task.to_owned(), |o| format!("{task} {} {}", o.due.as_str(), o.completions))
}

/// How a folder is written; not the top level.
fn folder(path: &str) -> Option<String> {
    (path != "/").then(|| path.trim_start_matches('/').replace('/', " / "))
}

fn more_text(more: usize) -> Option<String> {
    (more > 0).then(|| tr!("另有 {{count}} 项", count = more))
}

impl Ask {
    fn late(&self, at: &Dated, start: bool) -> bool {
        deadline(at, start) <= (self.today.clone(), self.time.clone())
    }

    fn shows(&self, path: &str) -> bool {
        self.within.as_ref().is_none_or(|w| path == w.path || !w.direct && in_folder(path, &w.path))
            && !self.without.iter().any(|w| in_folder(path, w))
    }

    fn is_ticked(&self, task: &str, occurrence: Option<&Occurrence>) -> bool {
        self.ticked.iter().any(|t| t.task == task && t.occurrence.as_ref() == occurrence)
    }

    /// Whether `task`, at its time `occurrence`, was done on the phone since the list, and isn't being completed still.
    fn hides(&self, task: &str, occurrence: Option<&Occurrence>) -> bool {
        let since = |key: &str| self.done.get(key).is_some_and(|by| by.is_none_or(|by| self.seq.is_none_or(|seq| seq < by)));
        (since(task) || since(&done_key(task, occurrence))) && !self.is_ticked(task, occurrence)
    }

    /// `今天 18:00`, `周一 14:00–15:00`, `12月1日–15日`; `counted`, past tomorrow and before yesterday `剩余 20 天`, `逾期 3 天`: as `dueLabel`
    /// in the web app, within a sentence.
    fn label(&self, at: &Dated, from: Option<&Dated>, counted: bool) -> String {
        let days = at.date.days_after(&self.today);
        if counted && days.abs() > 1 {
            let amount = tr!("{{count}} 天", count = days.unsigned_abs());
            return if days > 0 { tr!("剩余 {{amount}}", amount = amount) } else { tr!("逾期 {{amount}}", amount = amount) };
        }
        let moment = |at: &Dated| format_due(&at.date, at.time.as_ref(), &self.today);
        let Some(from) = from else { return moment(at) };
        let time = at.time.as_ref().map_or("", Time::as_str);
        let end = if from.date == at.date {
            time.to_owned()
        } else if parts(&from.date).0 == parts(&at.date).0
            && from.date.month() == at.date.month()
            && format_due(&from.date, None, &self.today) == i18n::date(&from.date, parts(&self.today).0)
        {
            // In the month of a start written by its date, its day.
            [i18n::day_of_month(&at.date).as_str(), time].join(" ").trim_end().to_owned()
        } else {
            moment(at)
        };
        format!("{}–{end}", moment(from))
    }

    /// When something is due, standing alone; short, of today its time and of another day no time.
    fn when(&self, at: &Dated, from: Option<&Dated>, counted: bool) -> When {
        let short = match &at.time {
            Some(time) if at.date == self.today => {
                let start = from.filter(|f| f.date == at.date).and_then(|f| f.time.as_ref());
                start.map_or_else(|| time.as_str().to_owned(), |start| format!("{}–{}", start.as_str(), time.as_str()))
            }
            _ => self.label(&Dated { date: at.date.clone(), time: None }, None, counted),
        };
        When { text: i18n::upper_first(&self.label(at, from, counted)), short: Some(i18n::upper_first(&short)) }
    }

    /// When a task is to be done by for the one after it.
    fn when_after(&self, by: &DueBy) -> When {
        let counted = self.countdown.of(&by.tags);
        let said = |when: &str| tr!("后续 {{when}}", when = when);
        let short = match &by.at.time {
            Some(time) if by.at.date == self.today => time.as_str().to_owned(),
            _ => self.label(&Dated { date: by.at.date.clone(), time: None }, None, counted),
        };
        When { text: said(&self.label(&by.at, None, counted)), short: Some(said(&short)) }
    }

    /// What the list of the day `on` writes of when it is due: the time alone, or of a span its own; short, when it starts, or of one over more
    /// days what is on that day, `22:00–`, `–02:00`, or 全天, and nothing of one of dates.
    fn time_on(&self, l: &Listed, on: &Date) -> Option<When> {
        let time = l.time.map(Time::as_str);
        let Some(from) = l.from else { return time.map(|time| When { text: time.to_owned(), short: Some(time.to_owned()) }) };
        let start = from.time.as_ref().map_or("", Time::as_str);
        let within = from.date == *l.due;
        let text = match time.filter(|_| within) {
            Some(time) => format!("{start}–{time}"),
            None => i18n::upper_first(&self.label(&l.at(), Some(from), false)),
        };
        let short = time.map(|time| match () {
            () if within => start.to_owned(),
            () if from.date == *on => format!("{start}–"),
            () if l.due == on => format!("–{time}"),
            () => tr!("全天", context = "timeline"),
        });
        Some(When { text, short })
    }

    /// `今天`, `明天`, then `周日 11月22日`.
    fn heading(&self, day: &Date) -> String {
        match day.days_after(&self.today) {
            0 => tr!("今天"),
            1 => tr!("明天"),
            _ => tr!("{{weekday}} {{date}}", weekday = i18n::weekday_of(day), date = i18n::date(day, parts(&self.today).0)),
        }
    }

    fn next<'a>(&self, list: &'a NextList) -> Says<'a> {
        let mut tasks: Vec<(&NextTask, bool)> = list.tasks.iter().map(|t| (t, t.waiting)).collect();
        for t in &list.resting {
            tasks.insert(t.index.min(tasks.len()), (t, false));
        }
        tasks.extend(list.waiting.iter().map(|t| (t, true)));
        let (now, tomorrow) = ((self.today.clone(), self.time.clone()), (self.today.plus(1), midnight()));
        let (mut rows, mut ends): (Vec<_>, Vec<_>) = (list.rows.iter().map(|r| self.card_row(r)).collect(), Vec::new());
        let mut more = match self.total {
            Some(total) => total.saturating_sub(tasks.iter().filter(|(t, _)| self.shows(&t.folder)).count()),
            // In which folders those the server didn't give are isn't known.
            None if self.within.is_some() => 0,
            None => (list.total + list.waiting_total).saturating_sub(list.tasks.len() + list.waiting.len()),
        };
        for (t, waiting) in tasks {
            let time = occurrence(t.due.as_ref(), t.completions.as_ref());
            if !self.shows(&t.folder) || self.hides(&t.id, time.as_ref()) {
                continue;
            }
            if t.back_on.as_ref().is_some_and(|on| *on > self.today) {
                ends.push(tomorrow.clone());
                continue;
            }
            if rows.len() == self.most {
                more += 1;
                continue;
            }
            // Paused, it has no deadline to make.
            let (due, by) = if t.status.as_deref() == Some("paused") { (None, None) } else { (t.due.as_ref(), t.due_by.as_ref()) };
            let at = due.map(|d| (&d.at, false)).or_else(|| by.map(|b| (&b.at, b.from)));
            if at.is_some() {
                ends.push(tomorrow.clone());
            }
            let tone = at.map_or(Tone::Later, |(at, start)| {
                ends.push(deadline(at, start));
                if self.late(at, start) {
                    Tone::Overdue
                } else if at.date == self.today {
                    Tone::Today
                } else {
                    Tone::Later
                }
            });
            // Not when catching up left it due today still: today's time is to do (docs/design/repeat.md#重复).
            let done_today = t.completions.as_ref().is_some_and(|c| c.last == self.today) && due.is_some_and(|d| d.at.date > self.today);
            rows.push(Row {
                id: &t.id,
                title: &t.title,
                path: &t.folder,
                folder: folder(&t.folder),
                step: t.step.map(|(at, of)| format!("{at}/{of}")),
                badges: &t.badges,
                mine: true,
                circle: Circle::of(!waiting, t.editable),
                ticked: self.is_ticked(&t.id, time.as_ref()),
                occurrence: time,
                faint: done_today || waiting,
                also: done_today.then(|| tr!("今天已完成")),
                due: due.map(|d| self.when(&d.at, d.from.as_ref(), self.countdown.of(&t.tags))).or_else(|| by.map(|b| self.when_after(b))),
                tone,
                late: (due.is_some() && by.is_some()).then(|| tr!("晚于后续")),
                card: None,
            });
        }
        let groups = if rows.is_empty() { Vec::new() } else { vec![Group { title: None, overdue: false, rows }] };
        let until = ends.into_iter().filter(|at| *at > now).min().map(written_at);
        Says { list: Groups { groups, more, more_text: more_text(more), nothing: None }, until }
    }

    /// The row `r` of a card: one whose circle was tapped, the other way round meanwhile.
    fn card_row<'a>(&self, r: &'a CardRow) -> Row<'a> {
        let id = r.id.as_str();
        Row {
            id,
            title: r.title.as_str(),
            path: "/",
            step: r.value.as_ref().map(|v| v.as_str().to_owned()),
            mine: true,
            circle: r.done.map_or(Circle::None, |done| if done == self.is_ticked(id, None) { Circle::Tick } else { Circle::Ticked }),
            faint: r.done == Some(true),
            due: r.text.as_ref().map(|t| When { text: t.as_str().to_owned(), short: None }),
            card: Some(OfCard { page: r.open.as_ref().map(|p| p.as_str()), done: r.done == Some(true) }),
            ..Row::default()
        }
    }

    /// The tasks there are of `a`, as of today: what was due on the days before and is open still is overdue too.
    fn lists<'a>(&'a self, a: &'a Agenda) -> Lists<'a> {
        let shown = |t: &&Entry| {
            self.shows(&t.folder)
                && if t.later { !self.no_later } else { !self.hides(&t.id, occurrence(t.due.as_ref(), t.completions.as_ref()).as_ref()) }
        };
        let (mut overdue, early): (Vec<_>, Vec<_>) =
            a.overdue.iter().filter(shown).map(|t| Listed::open(t, &self.today)).partition(|l| *l.due < self.today);
        let mut days: BTreeMap<&Date, Vec<Listed>> = BTreeMap::new();
        // Not overdue after all, the clock having been turned back.
        for l in early {
            days.entry(l.due).or_default().push(l);
        }
        for d in &a.days {
            let gone = d.date < self.today;
            for t in d.tasks.iter().filter(shown).filter(|t| !(gone && t.later)) {
                let l = Listed::open(t, &d.date);
                // Once, a span over several of the days too.
                if gone && *l.due < self.today && !overdue.iter().any(|o| o.task.id == t.id) {
                    overdue.push(l);
                }
                days.entry(&d.date).or_default().push(l);
            }
        }
        let ended = a
            .days
            .iter()
            .filter(|_| !self.no_ended)
            .map(|d| (&d.date, d.done.iter().filter(|t| self.shows(&t.folder)).map(|t| Listed::ended(t, &d.date)).collect()));
        Lists { overdue, days, ended: ended.collect() }
    }

    fn state(&self, l: &Listed) -> State {
        match () {
            () if l.ended => State::Done,
            // Late only by the one due now, which is not its own.
            () if l.task.later => State::Later,
            () if self.late(&l.at(), false) => State::Overdue,
            () if l.task.status.as_deref() == Some("ready") => State::Ready,
            () => State::Waiting,
        }
    }

    /// The row of `l` in the list of the day `on`, or of what is overdue.
    fn row<'a>(&self, l: &Listed<'a>, on: Option<&Date>) -> Row<'a> {
        let t = l.task;
        let occurrence = occurrence(t.due.as_ref(), t.completions.as_ref()).filter(|_| !t.later);
        Row {
            id: &t.id,
            title: &t.title,
            path: &t.folder,
            folder: folder(&t.folder),
            step: None,
            badges: &t.badges,
            mine: t.mine,
            circle: Circle::of(t.status.as_deref() == Some("ready") && !t.later, t.editable),
            ticked: !t.later && self.is_ticked(&t.id, occurrence.as_ref()),
            occurrence,
            faint: false,
            also: t.later.then(|| tr!("之后的一次")),
            due: match on {
                Some(on) => self.time_on(l, on),
                None => Some(self.when(&l.at(), l.from, self.countdown.of(&t.tags))),
            },
            tone: if self.state(l) == State::Overdue { Tone::Overdue } else { Tone::Later },
            late: None,
            card: None,
        }
    }

    /// The first of `listed`, each under its title, that of a day, or none for what is overdue.
    fn groups<'a>(&self, listed: Vec<(Option<&Date>, &[Listed<'a>])>, nothing: impl FnOnce() -> String) -> Groups<'a> {
        let (mut left, mut more) = (self.most, 0);
        let mut groups = Vec::new();
        for (on, tasks) in listed {
            let rows: Vec<Row> = tasks.iter().take(left).map(|l| self.row(l, on)).collect();
            (left, more) = (left - rows.len(), more + tasks.len() - rows.len());
            if !rows.is_empty() {
                groups.push(Group { title: Some(on.map_or_else(|| tr!("已逾期"), |on| self.heading(on))), overdue: on.is_none(), rows });
            }
        }
        let nothing = groups.is_empty().then(nothing);
        Groups { groups, more, more_text: more_text(more), nothing }
    }

    /// The list of `day`, today's with what is overdue first.
    fn day_list<'a>(&self, lists: &Lists<'a>, day: &Date) -> DayList<'a> {
        let late: &[Listed] = if *day == self.today { &lists.overdue } else { &[] };
        let nothing = || if *day < self.today { tr!("这天无未完成的事项") } else { tr!("这天无截止的事项") };
        DayList { title: self.heading(day), list: self.groups(vec![(None, late), (Some(day), lists.on(day))], nothing) }
    }

    /// Three at most, those overdue first.
    fn dots<'a>(&self, listed: &[Listed<'a>]) -> Vec<Dot<'a>> {
        let dot = |l: &Listed<'a>| Dot { path: &l.task.folder, mine: l.task.mine, overdue: self.state(l) == State::Overdue };
        let mut dots: Vec<Dot> = listed.iter().map(dot).collect();
        dots.sort_by_key(|d| !d.overdue);
        dots.truncate(3);
        dots
    }

    fn block<'a>(&self, l: &Listed<'a>) -> Block<'a> {
        Block { id: Some(&l.task.id), text: l.task.title.clone(), path: Some(&l.task.folder), mine: l.task.mine, state: self.state(l) }
    }

    /// `listed` as one.
    fn several<'a>(&self, listed: &[Listed<'a>]) -> Option<Block<'a>> {
        match listed {
            [] => None,
            [one] => Some(self.block(one)),
            several => Some(Block {
                id: None,
                text: tr!("{{count}} 项", count = several.len()),
                path: None,
                mine: several.iter().any(|l| l.task.mine),
                state: several.iter().map(|l| self.state(l)).min().expect("several"),
            }),
        }
    }

    /// The days of a week at the top of it.
    fn heads<'a>(&self, days: &'a [Date], lists: &Lists<'a>, written: &'a Written) -> Vec<Day<'a>> {
        let head = |date: &'a Date| Day {
            weekday: if *date == self.today { tr!("今", context = "week") } else { i18n::weekday(date.weekday()) },
            number: parts(date).2,
            today: *date == self.today,
            holiday: written.day(date).and_then(|d| d.holiday.as_deref()),
            dots: self.dots(lists.on(date)),
            date,
        };
        days.iter().map(head).collect()
    }

    /// The hours `shown`, or as early and late as anything is due on `days`, and the hour it is, `now`, in their week; before them what has no
    /// time.
    fn hours<'a>(&self, days: &[Date], lists: &Lists<'a>, shown: Range<u32>, now: Option<u32>) -> Vec<Hour<'a>> {
        let on: Vec<(&Date, &[Listed<'a>])> = days.iter().map(|d| (d, lists.on(d))).collect();
        let taken = on.iter().flat_map(|(day, listed)| listed.iter().filter_map(|l| l.hours(day))).filter(|h| !h.is_empty());
        let shown = taken.chain(now.map(|now| now..now + 1)).fold(shown, |all, h| all.start.min(h.start)..all.end.max(h.end));
        let cells = |has: &dyn Fn(Option<Range<u32>>) -> bool| -> Vec<Option<Block<'a>>> {
            on.iter().map(|(day, listed)| self.several(&listed.iter().filter(|l| has(l.hours(day))).copied().collect::<Vec<_>>())).collect()
        };
        let all_day = Hour { text: tr!("全天", context = "timeline"), now: false, hour: None, cells: cells(&|h| h.is_none()) };
        let rows = shown.map(|hour| Hour {
            text: format!("{hour}:00"),
            now: now == Some(hour),
            hour: Some(hour),
            cells: cells(&|h| h.is_some_and(|h| h.contains(&hour))),
        });
        Some(all_day).filter(|a| a.cells.iter().any(Option::is_some)).into_iter().chain(rows).collect()
    }

    /// The weeks `first` of a month, and the rest of it, are in: four to six.
    fn month<'a>(&self, first: &Date, a: &'a Agenda, lists: &Lists<'a>, written: &'a Written) -> Vec<Week<'a>> {
        let start = written.week_of(first);
        let weeks = u32::try_from(month_on(first, 1).minus(1).days_after(&start)).expect("the month ends after it starts") / 7 + 1;
        // Those due, then those ended, each as they come that day; not a span on the day it ends at midnight.
        let on = |day: &Date| -> Vec<Listed<'a>> {
            let listed = |of: &BTreeMap<&Date, Vec<Listed<'a>>>| {
                let mut listed: Vec<_> =
                    of.get(day).into_iter().flatten().filter(|l| l.from.is_none() || l.last() >= *day).copied().collect();
                listed.sort_by(|a, b| a.when(day).cmp(b.when(day)));
                listed
            };
            [listed(&lists.days), listed(&lists.ended)].concat()
        };
        // Listed on each day it covers, a span is one bar.
        let mut across: Vec<(Listed, &Date, Date)> = Vec::new();
        for l in lists.days.values().chain(lists.ended.values()).flatten() {
            let Some(from) = l.from.map(|f| &f.date).filter(|from| **from < l.last()) else { continue };
            if !across.iter().any(|(x, ..)| x.task.id == l.task.id && x.due == l.due) {
                across.push((*l, from, l.last()));
            }
        }
        across.sort_by_key(|(_, from, to)| (*from, Reverse(to.clone())));
        let tagged = self.tagged(a, lists, written);
        let week = |w: u32| {
            let days: Vec<Date> = (0..7).map(|d| start.plus(7 * w + d)).collect();
            // By lane, the last day taken in it.
            let mut lanes: Vec<usize> = Vec::new();
            let bars = across.iter().filter(|(_, from, to)| **from <= days[6] && *to >= days[0]).map(|(l, from, to)| {
                let a = days.iter().position(|d| d == *from).unwrap_or(0);
                let b = days.iter().position(|d| d == to).unwrap_or(6);
                let lane = lanes.iter().position(|end| *end < a).unwrap_or(lanes.len());
                if lane == lanes.len() {
                    lanes.push(b)
                } else {
                    lanes[lane] = b
                }
                Bar { block: self.block(l), lane, a, b, starts: **from >= days[0], ends: *to <= days[6] }
            });
            let bars = bars.collect();
            let day = |date: &Date| {
                let listed = on(date);
                let label = written.day(date);
                let (tag, mark) = (tagged.get(date).copied(), a.plugin_marks.iter().find(|m| m.date == *date).map(|m| &m.mark));
                let text = tag.or(mark.map(|m| m.text.as_str())).or(label.map(|l| l.text.as_str())).filter(|text| !text.is_empty());
                let full = label.map(|l| l.name.as_deref().unwrap_or(&l.text));
                let own = tag.or(mark.map(|m| m.text.as_str()));
                MonthDay {
                    number: parts(date).2,
                    today: *date == self.today,
                    in_month: date.month() == first.month(),
                    holiday: label.and_then(|l| l.holiday.as_deref()),
                    note: text.map(|text| Note {
                        text,
                        say: own.into_iter().chain(full).collect::<Vec<_>>().join(" "),
                        tag,
                        color: mark.filter(|_| tag.is_none()).map(|m| m.color.as_str()),
                        festive: own.is_none() && label.is_some_and(|l| l.note),
                    }),
                    dots: self.dots(lists.on(date)),
                    all: self.several(&listed).filter(|_| listed.len() > 1),
                    titles: listed
                        .iter()
                        .map(|l| Title { block: self.block(l), across: l.from.is_some_and(|f| f.date < l.last()) })
                        .collect(),
                    date: date.clone(),
                }
            };
            Week { days: days.iter().map(day).collect(), bars }
        };
        (0..weeks).map(week).collect()
    }

    /// The tag written with each day: of those marked on the month, in their order, the first a task due then has, done on the phone since or
    /// not, or one that ended then, but for one given up.
    fn tagged<'a>(&self, a: &'a Agenda, lists: &Lists<'a>, written: &'a Written) -> BTreeMap<Date, &'a str> {
        let open = a.overdue.iter().map(|t| (t, &self.today)).chain(a.days.iter().flat_map(|d| d.tasks.iter().map(|t| (t, &d.date))));
        let open = open.filter(|(t, _)| self.shows(&t.folder) && !(t.later && self.no_later)).map(|(t, on)| Listed::open(t, on));
        let gone =
            lists.ended.values().flatten().copied().filter(|l| l.task.status.as_deref() != Some("dropped") || l.task.done_on.is_some());
        let mut tags: BTreeMap<Date, HashSet<&str>> = BTreeMap::new();
        for l in open.chain(gone) {
            tags.entry(l.due.clone()).or_default().extend(l.task.tags.iter().map(String::as_str));
        }
        tags.into_iter()
            .filter_map(|(day, tags)| Some((day, written.marks.iter().map(String::as_str).find(|m| tags.contains(m))?)))
            .collect()
    }

    fn calendar(&self, calendar: &Calendar, a: &Agenda, written: &Written) -> serde_json::Result<String> {
        let lists = self.lists(a);
        let days = |from: Date, days: u32| -> Vec<Date> { (0..days).map(|i| from.plus(i)).collect() };
        let week = |whole: bool, by: i32| weeks_on(&if whole { written.week_of(&self.today) } else { self.today.clone() }, by);
        let listed = |asked: &Option<Vec<Date>>, days: &[Date]| -> BTreeMap<Date, DayList> {
            asked.as_deref().unwrap_or(days).iter().map(|d| (d.clone(), self.day_list(&lists, d))).collect()
        };
        match calendar {
            Calendar::Agenda => {
                let days = days(self.today.clone(), AGENDA_DAYS);
                let listed = [(None, &lists.overdue[..])].into_iter().chain(days.iter().map(|d| (Some(d), lists.on(d)))).collect();
                let list = self.groups(listed, || tr!("这 {{count}} 天内无截止的事项", count = AGENDA_DAYS));
                serde_json::to_string(&Says { list, until: Some(self.until(&lists, false)) })
            }
            Calendar::Days { whole, by, days: count, lists: asked } => {
                let days = days(week(*whole, *by), *count);
                serde_json::to_string(&Days {
                    days: self.heads(&days, &lists, written),
                    lists: listed(asked, &days),
                    until: self.until(&lists, false),
                })
            }
            Calendar::Hours { whole, by } => {
                let days = days(week(*whole, *by), 7);
                let now = (*by == 0).then(|| self.time.as_str()[..2].parse().expect("an hour"));
                let (first, past) = written.hours.unwrap_or(HOURS);
                let rows = self.hours(&days, &lists, first..past, now);
                serde_json::to_string(&Hours { days: self.heads(&days, &lists, written), rows, until: self.until(&lists, true) })
            }
            Calendar::Month { by, lists: asked } => {
                let first = month_on(&self.today, *by);
                let weeks = self.month(&first, a, &lists, written);
                let days: Vec<Date> = weeks.iter().flat_map(|w| w.days.iter().map(|d| d.date.clone())).collect();
                serde_json::to_string(&Month {
                    title: i18n::month_short(first.month()),
                    weekdays: (0..7).map(|i| i18n::weekday((i + 7 - u32::from(written.week_start == "sunday")) % 7)).collect(),
                    weeks,
                    lists: listed(asked, &days),
                    overdue: (!lists.overdue.is_empty()).then(|| tr!("逾期 {{count}}", count = lists.overdue.len())),
                    until: self.until(&lists, false),
                })
            }
        }
    }

    /// When what is said of the time comes to be otherwise: as something falls due, but for a later time, which says the same after; at midnight; or,
    /// by the `hour`, as the next begins.
    fn until(&self, lists: &Lists, hourly: bool) -> String {
        let now = (self.today.clone(), self.time.clone());
        let hour = self.time.as_str()[..2].parse::<u32>().expect("an hour") + 1;
        let next = (hourly && hour < 24).then(|| (self.today.clone(), Time::try_from(format!("{hour:02}:00")).expect("an hour")));
        let due = lists.overdue.iter().chain(lists.days.values().flatten()).filter(|l| !l.task.later).map(|l| deadline(&l.at(), false));
        written_at(due.chain(next).filter(|at| *at > now).fold((self.today.plus(1), midnight()), |first, at| first.min(at)))
    }
}

fn written_at((date, time): At) -> String {
    format!("{}T{}", date.as_str(), time.as_str())
}

/// The first day of the month `by` months on from that of `day`.
fn month_on(day: &Date, by: i32) -> Date {
    let first = |d: Date| d.minus(parts(&d).2 - 1);
    (0..by.unsigned_abs()).fold(first(day.clone()), |month, _| first(if by > 0 { month.plus(31) } else { month.minus(1) }))
}

fn weeks_on(day: &Date, by: i32) -> Date {
    if by < 0 { day.minus(7 * by.unsigned_abs()) } else { day.plus(7 * by.unsigned_abs()) }
}

/// What a widget says of `list`, which the phone keeps as it came, as `ask` has it, its days as the page has them `written`: each as JSON,
/// for the apps to call from their own languages.
pub fn says(ask: &str, list: &str, written: Option<&str>) -> serde_json::Result<String> {
    let ask: Ask = serde_json::from_str(ask)?;
    i18n::answering_blocking(ask.language, || {
        let written: Written = written.map(serde_json::from_str).transpose()?.unwrap_or_default();
        match &ask.show {
            Show::Next => serde_json::to_string(&ask.next(&serde_json::from_str(list)?)),
            Show::Span => {
                let from = written.week_of(&month_on(&ask.today, -1));
                let last = written.week_of(&month_on(&ask.today, 2)).plus(41);
                serde_json::to_string(&serde_json::json!({ "from": from, "days": last.days_after(&from) + 1 }))
            }
            Show::Calendar(calendar) => ask.calendar(calendar, &serde_json::from_str(list)?, &written),
        }
    })
}
