//! How a task repeats, and the times it was done.

use super::{Date, TaskId, Time};
use crate::holidays::Region;
use crate::tr;
use serde::{Deserialize, Serialize};
use std::num::NonZeroU32;
use ts_rs::TS;

/// A repeating task stays open: done, its due date moves on, until the last time (docs/design/repeat.md#重复).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "RepeatFields", into = "RepeatFields")]
#[ts(export, as = "RepeatFields")]
pub struct Repeat {
    pub every: Every,
    pub period: Period,
    pub from: RepeatFrom,
    /// The last day it may fall on, if it ends; not before the due date.
    pub until: Option<Date>,
    /// The day this time was due before it was moved, this time only: the next comes on from it
    /// (docs/design/repeat.md#重复). Counted from the due date only.
    pub moved_from: Option<Date>,
}

/// The shortest a repeat by the clock may be, in minutes.
pub const MIN_MINUTES: u32 = 10;

impl Repeat {
    /// Why it can't repeat from the due date `date`, at `time` if any, if it can't. An undo, setting back the date, the
    /// time or the repeat alone, may come to any.
    pub fn misfit(&self, date: &Date, time: Option<&Time>) -> Option<Misfit> {
        if self.until.as_ref().is_some_and(|until| until < date) {
            return Some(Misfit::Late);
        }
        if self.minutes().is_some() && time.is_none() {
            return Some(Misfit::Untimed);
        }
        (matches!(self.period, Period::LunarMonth(_)) && date.lunar().is_none()).then_some(Misfit::OffTable)
    }

    /// Whether one by the clock counts from when it is done, as it only can, and takes long enough.
    pub fn check(&self) -> Result<(), String> {
        let Some(minutes) = self.minutes() else { return Ok(()) };
        if self.from == RepeatFrom::Due {
            return Err(tr!("每隔几小时、几分钟的重复只能从完成时算起"));
        }
        if minutes < MIN_MINUTES { Err(tr!("重复至少间隔 {{MIN_MINUTES}} 分钟", MIN_MINUTES = MIN_MINUTES)) } else { Ok(()) }
    }

    /// How many minutes after it is done the next time is due, of one by the clock: every so many hours or minutes
    /// (docs/design/repeat.md#重复).
    pub fn minutes(&self) -> Option<u32> {
        match self.period {
            Period::Hour => Some(self.every.get() * 60),
            Period::Minute => Some(self.every.get()),
            _ => None,
        }
    }
}

/// Why a repeat can't go from a due date.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Misfit {
    /// The date is after the day it repeats until.
    Late,
    /// It goes by the clock, and there is no time of day.
    Untimed,
    /// It goes by the lunar calendar, and the date is outside its table.
    OffTable,
}

impl std::fmt::Display for Misfit {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&match self {
            Misfit::Late => tr!("重复到不能早于截止日期"),
            Misfit::Untimed => tr!("每隔几小时、几分钟的重复需要具体的截止时间"),
            Misfit::OffTable => tr!("按农历重复的截止日期应在 1900-01-31 到 2101-01-28 之间"),
        })
    }
}

/// What `every` counts (docs/design/repeat.md#重复): minutes, 10 or more, or hours, from when it is done alone; days, or a cycle of `every` of them, 2–31, on some days of it (轮班),
/// the first cycle starting on the date; weeks, on the due date's day of the week or on some, or 2–4 of them in turn on
/// some days of each, the first the week of the date; months, on some days of the month or the due date's, or on some
/// days of the week of some weeks of it; lunar months, always on some days of them, the 1st to the 30th. A year is 12
/// months. Weekly ones on some days may go by a region's public holidays (按调休).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Period {
    Minute,
    Hour,
    Day,
    Shift(Monthdays, Date),
    Week(Option<(Weekdays, Option<Region>)>),
    Turns(Turns, Date, Option<Region>),
    Month(Option<Monthdays>),
    Nth(Nths, Weekdays),
    LunarMonth(Monthdays),
}

impl Period {
    pub fn unit(&self) -> RepeatUnit {
        match self {
            Period::Minute => RepeatUnit::Minute,
            Period::Hour => RepeatUnit::Hour,
            Period::Day | Period::Shift(..) => RepeatUnit::Day,
            Period::Week(_) | Period::Turns(..) => RepeatUnit::Week,
            Period::Month(_) | Period::Nth(..) | Period::LunarMonth(_) => RepeatUnit::Month,
        }
    }

    /// The region whose days off it goes by (按调休).
    pub fn region(&self) -> Option<Region> {
        match self {
            Period::Week(Some((_, region))) | Period::Turns(_, _, region) => *region,
            _ => None,
        }
    }
}

/// The days of a shift of `every` days (轮班) it is on, `days`, each of them 1 to `every`, which is 2–31.
pub fn shift_days(every: Every, days: Vec<u8>) -> Result<Monthdays, String> {
    if !(2..=31).contains(&every.get()) {
        return Err(tr!("轮班应 2–31 天一轮"));
    }
    if days.iter().any(|&d| u32::from(d) > every.get()) {
        return Err(tr!("轮班的第几天应在 1 到一轮的天数之间"));
    }
    Monthdays::try_from(days)
}

/// The days of the week of each of 2–4 weeks in turn, some of them none but not all: seven bits a week, the first
/// week's lowest, Monday the lowest of each.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Turns(u32);

impl Turns {
    /// `weeks`, Monday 1 to Sunday 7, one list for each of `every` weeks.
    pub fn new(every: Every, weeks: Vec<Vec<u8>>) -> Result<Self, String> {
        if !(2..=4).contains(&every.get()) || u32::try_from(weeks.len()) != Ok(every.get()) {
            return Err(tr!("每一周分开选周几的，应每 2–4 周，几周就写几组周几"));
        }
        if weeks.iter().flatten().any(|d| !(1..=7).contains(d)) {
            return Err(tr!("重复的周几应为 1–7（周一到周日）"));
        }
        let bits =
            weeks.iter().enumerate().fold(0, |bits, (w, days)| days.iter().fold(bits, |bits, d| bits | 1 << (7 * w + usize::from(d - 1))));
        if bits == 0 {
            return Err(tr!("重复的周几至少选一天"));
        }
        Ok(Turns(bits))
    }

    /// The days of the week `w` weeks on in the turn, as bits.
    pub fn week(self, w: u32) -> u8 {
        u8::try_from(self.0 >> (7 * w) & 0b111_1111).expect("seven bits")
    }

    /// As bits, seven a week, the first week's Monday the lowest.
    pub fn bits(self) -> u32 {
        self.0
    }

    /// Its days, as `RepeatFields` has them: for each of `every` weeks.
    pub fn weeks(self, every: Every) -> Vec<Vec<u8>> {
        (0..every.get()).map(|w| (1..=7).filter(|&d| self.week(w) & 1 << (d - 1) != 0).collect()).collect()
    }
}

/// Which of the days of the week of a month a monthly repeat falls on: the first to the fourth, or the last. In JSON 1–4
/// and -1; as bits the first the lowest, the last the fifth.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Nths(u8);

impl Nths {
    /// Whether it has the `n`th, 1–4, or the last for 5.
    pub fn has(self, n: u32) -> bool {
        self.0 & 1 << (n - 1) != 0
    }
}

impl TryFrom<Vec<i8>> for Nths {
    type Error = String;

    fn try_from(nth: Vec<i8>) -> Result<Self, Self::Error> {
        let bit = |n: i8| match n {
            1..=4 => Ok(1 << (n - 1)),
            -1 => Ok(1 << 4),
            _ => Err(tr!("第几个周几应为 1–4 或 -1（最后一个）")),
        };
        if nth.is_empty() {
            return Err(tr!("第几个周几至少选一个"));
        }
        nth.into_iter().try_fold(0, |bits, n| Ok(bits | bit(n)?)).map(Nths)
    }
}

impl From<Nths> for Vec<i8> {
    fn from(n: Nths) -> Vec<i8> {
        (1..=4i8).filter(|&i| n.has(u32::from(i.unsigned_abs()))).chain(n.has(5).then_some(-1)).collect()
    }
}

/// How `Repeat` looks in JSON. Its schema has what `Repeat::try_from` checks too, for plugins' values to be checked
/// by it on the device (apps/web/src/plugins/ops.ts).
#[derive(Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(rename = "RepeatFields")]
#[schemars(extend("allOf" = [
    {
        "if": { "properties": { "unit": { "enum": ["minute", "hour"] } } },
        "then": {
            "properties": { "from": { "const": "done" }, "days": false },
            "if": { "properties": { "unit": { "const": "minute" } } },
            "then": { "properties": { "every": { "minimum": 10 } } }
        }
    },
    {
        "if": { "properties": { "unit": { "const": "week" } } },
        "then": { "properties": { "days": { "items": { "maximum": 7 } }, "nth": false } }
    },
    {
        "if": { "properties": { "lunar": { "const": true } }, "required": ["lunar"] },
        "then": { "properties": { "unit": { "const": "month" }, "days": { "items": { "maximum": 30 } }, "nth": false }, "required": ["days"] }
    },
    {
        "if": { "properties": { "legal": { "const": true } }, "required": ["legal"] },
        "then": { "properties": { "unit": { "const": "week" } }, "anyOf": [{ "required": ["days"] }, { "required": ["weeks"] }] }
    },
    {
        "if": { "required": ["weeks"] },
        "then": {
            "properties": { "unit": { "const": "week" }, "days": false },
            "required": ["cycle_from"],
            "oneOf": [
                { "properties": { "every": { "const": 2 }, "weeks": { "minItems": 2, "maxItems": 2 } } },
                { "properties": { "every": { "const": 3 }, "weeks": { "minItems": 3, "maxItems": 3 } } },
                { "properties": { "every": { "const": 4 }, "weeks": { "minItems": 4, "maxItems": 4 } } }
            ]
        }
    },
    {
        "if": { "required": ["nth"] },
        "then": {
            "properties": { "unit": { "const": "month" }, "days": { "items": { "maximum": 7 } }, "nth": { "items": { "not": { "const": 0 } } }, "cycle_from": false },
            "required": ["days"]
        }
    },
    {
        "if": { "required": ["cycle_from"] },
        "then": {
            "anyOf": [
                {
                    "properties": { "unit": { "const": "day" }, "every": { "minimum": 2, "maximum": 31 }, "lunar": { "const": false }, "legal": { "const": false } },
                    "required": ["days"]
                },
                { "properties": { "unit": { "const": "week" } }, "required": ["weeks"] }
            ]
        },
        "else": { "if": { "properties": { "unit": { "const": "day" } } }, "then": { "properties": { "days": false } } }
    },
    { "if": { "required": ["region"] }, "then": { "properties": { "legal": { "const": true } }, "required": ["legal"] } },
    { "if": { "required": ["moved_from"] }, "then": { "properties": { "from": { "const": "due" } } } }
]))]
pub struct RepeatFields {
    every: Every,
    unit: RepeatUnit,
    from: RepeatFrom,
    /// A weekly one's days of the week, Monday 1 to Sunday 7, or a monthly one's days of the month,
    /// 1–31, when not just the due date's; with `nth`, its days of the week; a lunar one's always, 1–30; a shift's
    /// days of its cycle, 1 to `every`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    #[schemars(length(min = 1), inner(range(min = 1, max = 31)))]
    days: Option<Vec<u8>>,
    /// One every 2–4 weeks: the days of the week of each of them in turn, the first the week of `cycle_from`; some may
    /// have none, not all.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    #[schemars(length(min = 2, max = 4), inner(length(max = 7), inner(range(min = 1, max = 7))))]
    weeks: Option<Vec<Vec<u8>>>,
    /// A monthly one's weeks of the month for its days of the week, `days`: the first to the fourth, 1–4, or the last, -1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    #[schemars(length(min = 1), inner(range(min = -1, max = 4)))]
    nth: Option<Vec<i8>>,
    /// Whether a monthly one goes by the lunar calendar.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    lunar: bool,
    /// Whether one on some days of the week goes by a region's days off (按调休): a day off counts as a weekend day,
    /// a weekend day worked as a weekday.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    legal: bool,
    /// A shift's (轮班): the day its first cycle of `every` days starts; one with `weeks`: a day of the first of them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    cycle_from: Option<Date>,
    /// Whose days off `legal` goes by, when not mainland China's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    region: Option<Region>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    until: Option<Date>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    moved_from: Option<Date>,
}

impl TryFrom<RepeatFields> for Repeat {
    type Error = String;

    fn try_from(f: RepeatFields) -> Result<Self, Self::Error> {
        if f.moved_from.is_some() && f.from == RepeatFrom::Done {
            return Err(tr!("按完成日期重复的事项不支持仅修改本次"));
        }
        if f.region.is_some() && !f.legal {
            return Err(tr!("仅按调休的重复可指定地区"));
        }
        let by = f.legal.then(|| f.region.unwrap_or(Region::CHINA));
        if f.legal && (f.unit != RepeatUnit::Week || (f.days.is_none() && f.weeks.is_none())) {
            return Err(tr!("仅选了周几的按周重复可按调休"));
        }
        let period = match (f.unit, f.days, f.weeks, f.nth, f.lunar, f.cycle_from) {
            (RepeatUnit::Minute, None, None, None, false, None) => Period::Minute,
            (RepeatUnit::Hour, None, None, None, false, None) => Period::Hour,
            (RepeatUnit::Minute | RepeatUnit::Hour, Some(_), None, None, false, None) => {
                return Err(tr!("每隔几小时、几分钟的重复不能选择星期或日期"));
            }
            (RepeatUnit::Day, None, None, None, false, None) => Period::Day,
            (RepeatUnit::Day, Some(days), None, None, false, Some(start)) => Period::Shift(shift_days(f.every, days)?, start),
            (RepeatUnit::Day, None, None, None, false, Some(_)) => return Err(tr!("轮班须选择一轮里的第几天")),
            (RepeatUnit::Day, Some(_), None, None, false, None) => return Err(tr!("按天重复不能选择星期或日期，轮班须写从哪天算起")),
            (RepeatUnit::Week, days, None, None, false, None) => {
                Period::Week(days.map(|d| Ok::<_, String>((Weekdays::try_from(d)?, by))).transpose()?)
            }
            (RepeatUnit::Week, None, Some(weeks), None, false, Some(start)) => Period::Turns(Turns::new(f.every, weeks)?, start, by),
            (RepeatUnit::Week, None, Some(_), None, false, None) => return Err(tr!("每一周分开选周几的须写从哪天算第一周")),
            (RepeatUnit::Month, days, None, None, false, None) => Period::Month(days.map(Monthdays::try_from).transpose()?),
            (RepeatUnit::Month, Some(days), None, Some(nth), false, None) => Period::Nth(Nths::try_from(nth)?, Weekdays::try_from(days)?),
            (RepeatUnit::Month, None, None, Some(_), false, None) => return Err(tr!("第几个周几须选择周几")),
            (RepeatUnit::Month, Some(days), None, None, true, None) => Period::LunarMonth(Monthdays::lunar(days)?),
            (RepeatUnit::Month, None, None, None, true, None) => return Err(tr!("按农历重复须选择日期（初一到三十）")),
            (_, _, _, _, true, _) => return Err(tr!("仅按月重复可按农历，按农历的不能选第几个周几")),
            (_, _, Some(_), ..) => return Err(tr!("仅按周重复可每一周分开选周几，分开选的不写 days")),
            (_, _, _, Some(_), ..) => return Err(tr!("仅按月重复可选第几个周几")),
            (..) => return Err(tr!("仅轮班和每一周分开选周几的可写从哪天算起")),
        };
        let repeat = Repeat { every: f.every, period, from: f.from, until: f.until, moved_from: f.moved_from };
        repeat.check().map(|()| repeat)
    }
}

impl From<Repeat> for RepeatFields {
    fn from(r: Repeat) -> Self {
        let unit = r.period.unit();
        let region = r.period.region();
        let (days, weeks, nth, lunar, cycle_from) = match r.period {
            Period::Minute | Period::Hour | Period::Day => (None, None, None, false, None),
            Period::Shift(days, start) => (Some(Vec::from(days)), None, None, false, Some(start)),
            Period::Week(days) => (days.map(|(d, _)| Vec::from(d)), None, None, false, None),
            Period::Turns(turns, start, _) => (None, Some(turns.weeks(r.every)), None, false, Some(start)),
            Period::Month(days) => (days.map(Vec::from), None, None, false, None),
            Period::Nth(nth, days) => (Some(Vec::from(days)), None, Some(Vec::from(nth)), false, None),
            Period::LunarMonth(days) => (Some(Vec::from(days)), None, None, true, None),
        };
        RepeatFields {
            every: r.every,
            unit,
            from: r.from,
            days,
            weeks,
            nth,
            lunar,
            legal: region.is_some(),
            cycle_from,
            region: region.filter(|&r| r != Region::CHINA),
            until: r.until,
            moved_from: r.moved_from,
        }
    }
}

/// How many times a repeating task has been done, and the last day it was, on the device that did
/// it: done, it moves on instead (docs/design/repeat.md#重复).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Completions {
    pub count: NonZeroU32,
    pub last: Date,
}

/// A time of a repeating task: the one due on `due` after it was done `completions` times. The date
/// alone does not tell: done early, from the day it is done, the next can be due on the same day.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Occurrence {
    pub due: Date,
    pub completions: u32,
}

/// A time a repeating task was done (docs/design/repeat.md#重复): the time `due` on a day, `done` on a day, on
/// the device that did it. Each time it was done is kept: `again` is how often that time was done
/// before, 0 the first time.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Completion {
    pub task_id: TaskId,
    pub due: Date,
    pub done: Date,
    // Missing in what was recorded while a time kept only its latest record: the only one.
    #[serde(default)]
    pub again: u32,
    /// No longer counted nor shown, kept so that no later record takes its `again`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub deleted: bool,
}

/// How many units apart the due dates of a repeating task are: 1–365.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "u32", into = "u32")]
#[ts(export, type = "number")]
#[schemars(extend("minimum" = 1, "maximum" = 365))]
pub struct Every(u32);

impl Every {
    pub fn get(self) -> u32 {
        self.0
    }
}

impl TryFrom<u32> for Every {
    type Error = String;

    fn try_from(n: u32) -> Result<Self, Self::Error> {
        if (1..=365).contains(&n) { Ok(Every(n)) } else { Err(tr!("重复的间隔应为 1–365")) }
    }
}

impl From<Every> for u32 {
    fn from(e: Every) -> u32 {
        e.0
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum RepeatUnit {
    Minute,
    Hour,
    Day,
    Week,
    Month,
}

/// The days of the week a weekly repeat falls on, at least one: in JSON Monday is 1 and Sunday 7.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Weekdays(u8);

impl Weekdays {
    /// Monday to Friday.
    pub const WORKDAYS: Weekdays = Weekdays(0b001_1111);
    /// Monday to Saturday.
    pub const SIX_DAYS: Weekdays = Weekdays(0b011_1111);
    /// Saturday and Sunday.
    pub const WEEKEND: Weekdays = Weekdays(0b110_0000);

    /// Whether it has the day `i` days after Monday.
    pub fn has(self, i: u32) -> bool {
        self.0 & 1 << i != 0
    }

    /// As bits, Monday the lowest.
    pub fn bits(self) -> u8 {
        self.0
    }
}

impl TryFrom<Vec<u8>> for Weekdays {
    type Error = String;

    fn try_from(days: Vec<u8>) -> Result<Self, Self::Error> {
        if days.is_empty() || days.iter().any(|d| !(1..=7).contains(d)) {
            return Err(tr!("重复的周几应为 1–7（周一到周日），至少一天"));
        }
        Ok(Weekdays(days.iter().fold(0, |bits, d| bits | 1 << (d - 1))))
    }
}

impl From<Weekdays> for Vec<u8> {
    fn from(w: Weekdays) -> Vec<u8> {
        (1..=7).filter(|&d| w.has(u32::from(d) - 1)).collect()
    }
}

/// The days of the month a monthly repeat falls on, 1–31, at least one. A month without one of them
/// has its last day instead. A shift's days of its cycle too.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Monthdays(u32);

impl Monthdays {
    /// Whether it has the day `d`, 1–31.
    pub fn has(self, d: u32) -> bool {
        self.0 & 1 << (d - 1) != 0
    }
}

impl Monthdays {
    /// The days of a lunar month: 1–30, 初一 to 三十.
    pub fn lunar(days: Vec<u8>) -> Result<Self, String> {
        if days.iter().any(|&d| d > 30) {
            return Err(tr!("农历的几号应为 1–30（初一到三十）"));
        }
        Monthdays::try_from(days)
    }
}

impl TryFrom<Vec<u8>> for Monthdays {
    type Error = String;

    fn try_from(days: Vec<u8>) -> Result<Self, Self::Error> {
        if days.is_empty() || days.iter().any(|d| !(1..=31).contains(d)) {
            return Err(tr!("重复的几号应为 1–31，至少一天"));
        }
        Ok(Monthdays(days.iter().fold(0, |bits, d| bits | 1 << (d - 1))))
    }
}

impl From<Monthdays> for Vec<u8> {
    fn from(m: Monthdays) -> Vec<u8> {
        (1..=31).filter(|&d| m.has(u32::from(d))).collect()
    }
}

/// What the next due date counts from: the one before, keeping to the schedule, or the day it is
/// done.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum RepeatFrom {
    Due,
    Done,
}

sql_text_enum!(RepeatUnit { Minute = "minute", Hour = "hour", Day = "day", Week = "week", Month = "month" });
sql_text_enum!(RepeatFrom { Due = "due", Done = "done" });

/// Stored as bits, Monday the lowest.
#[cfg(feature = "sql")]
impl rusqlite::types::FromSql for Weekdays {
    fn column_result(v: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
        match u8::column_result(v)? {
            bits @ 1..=0b111_1111 => Ok(Weekdays(bits)),
            bits => Err(rusqlite::types::FromSqlError::OutOfRange(bits.into())),
        }
    }
}

#[cfg(feature = "sql")]
impl rusqlite::ToSql for Weekdays {
    fn to_sql(&self) -> rusqlite::Result<rusqlite::types::ToSqlOutput<'_>> {
        Ok(self.0.into())
    }
}

/// Stored as bits, the 1st the lowest.
#[cfg(feature = "sql")]
impl rusqlite::types::FromSql for Monthdays {
    fn column_result(v: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
        match u32::column_result(v)? {
            bits @ 1..=0x7fff_ffff => Ok(Monthdays(bits)),
            bits => Err(rusqlite::types::FromSqlError::OutOfRange(bits.into())),
        }
    }
}

#[cfg(feature = "sql")]
impl rusqlite::ToSql for Monthdays {
    fn to_sql(&self) -> rusqlite::Result<rusqlite::types::ToSqlOutput<'_>> {
        Ok(self.0.into())
    }
}

/// Stored as bits, seven a week, the first week's Monday the lowest.
#[cfg(feature = "sql")]
impl rusqlite::types::FromSql for Turns {
    fn column_result(v: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
        match u32::column_result(v)? {
            bits @ 1..=0xfff_ffff => Ok(Turns(bits)),
            bits => Err(rusqlite::types::FromSqlError::OutOfRange(bits.into())),
        }
    }
}

/// Stored as bits, the first the lowest, the last the fifth.
#[cfg(feature = "sql")]
impl rusqlite::types::FromSql for Nths {
    fn column_result(v: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
        match u8::column_result(v)? {
            bits @ 1..=0b1_1111 => Ok(Nths(bits)),
            bits => Err(rusqlite::types::FromSqlError::OutOfRange(bits.into())),
        }
    }
}

#[cfg(feature = "sql")]
impl rusqlite::ToSql for Nths {
    fn to_sql(&self) -> rusqlite::Result<rusqlite::types::ToSqlOutput<'_>> {
        Ok(self.0.into())
    }
}

#[cfg(feature = "sql")]
impl rusqlite::types::FromSql for Every {
    fn column_result(v: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
        Every::try_from(u32::column_result(v)?).map_err(|e| rusqlite::types::FromSqlError::Other(e.into()))
    }
}

#[cfg(feature = "sql")]
impl rusqlite::ToSql for Every {
    fn to_sql(&self) -> rusqlite::Result<rusqlite::types::ToSqlOutput<'_>> {
        Ok(self.0.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, from_value, json, to_value};

    fn repeat(written: &Value) -> Result<Repeat, serde_json::Error> {
        from_value::<Repeat>(written.clone())
    }

    #[test]
    fn every_statutory_working_day_keeps_the_form_older_versions_know() {
        let workdays = json!({ "every": 1, "unit": "week", "from": "due", "days": [1, 2, 3, 4, 5], "legal": true });
        let r = repeat(&workdays).unwrap();
        assert_eq!((r.period.clone(), to_value(&r).unwrap()), (Period::Week(Some((Weekdays::WORKDAYS, Some(Region::CHINA)))), workdays));
        let hong_kong = json!({ "every": 1, "unit": "week", "from": "due", "days": [1, 2, 3, 4, 5], "legal": true, "region": "HK" });
        let hk = Region::try_from("HK".to_owned()).unwrap();
        assert_eq!(repeat(&hong_kong).unwrap().period.region(), Some(hk));
        assert_eq!(to_value(repeat(&hong_kong).unwrap()).unwrap(), hong_kong);
        // Not written for others: servers from before refuse what they don't know.
        let plain = repeat(&json!({ "every": 1, "unit": "week", "from": "due", "days": [1, 2, 3, 4, 5] })).unwrap();
        assert_eq!(to_value(plain).unwrap().get("legal"), None);
    }

    #[test]
    fn the_kinds_are_kept_as_written() {
        let monday = || Date::try_from("2026-12-21".to_owned()).unwrap();
        let days = |d: Vec<u8>| Weekdays::try_from(d).unwrap();
        for (written, period) in [
            (
                json!({ "every": 2, "unit": "week", "from": "done", "days": [1, 3], "legal": true }),
                Period::Week(Some((days(vec![1, 3]), Some(Region::CHINA)))),
            ),
            (
                json!({ "every": 2, "unit": "week", "from": "due", "weeks": [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5]], "legal": true, "cycle_from": "2026-12-21" }),
                Period::Turns(Turns((31 << 7) | 63), monday(), Some(Region::CHINA)),
            ),
            (
                json!({ "every": 3, "unit": "week", "from": "due", "weeks": [[1], [], [7]], "cycle_from": "2026-12-21" }),
                Period::Turns(Turns(1 | 0b100_0000 << 14), monday(), None),
            ),
            (
                json!({ "every": 1, "unit": "month", "from": "due", "days": [2, 5], "nth": [1, 3, -1] }),
                Period::Nth(Nths(0b1_0101), days(vec![2, 5])),
            ),
            (
                json!({ "every": 4, "unit": "day", "from": "due", "days": [1, 2], "cycle_from": "2026-12-21" }),
                Period::Shift(Monthdays::try_from(vec![1, 2]).unwrap(), monday()),
            ),
        ] {
            let r = repeat(&written).unwrap();
            assert_eq!((r.period.clone(), to_value(&r).unwrap()), (period, written));
        }
        for wrong in [
            // 按调休 only on some days of the week, and a region only with it.
            json!({ "every": 1, "unit": "week", "from": "due", "legal": true }),
            json!({ "every": 1, "unit": "day", "from": "due", "legal": true }),
            json!({ "every": 1, "unit": "month", "from": "due", "days": [1], "legal": true }),
            json!({ "every": 4, "unit": "day", "from": "due", "days": [1, 2], "cycle_from": "2026-12-21", "legal": true }),
            json!({ "every": 1, "unit": "week", "from": "due", "days": [1, 2, 3, 4, 5], "region": "HK" }),
            json!({ "every": 1, "unit": "week", "from": "due", "days": [1, 2, 3, 4, 5], "legal": true, "region": "XX" }),
            // Weeks in turn: as many as `every`, 2–4, from a day, some day in them, and no `days` beside.
            json!({ "every": 2, "unit": "week", "from": "due", "weeks": [[1], [2], [3]], "cycle_from": "2026-12-21" }),
            json!({ "every": 5, "unit": "week", "from": "due", "weeks": [[1], [], [], [], []], "cycle_from": "2026-12-21" }),
            json!({ "every": 2, "unit": "week", "from": "due", "weeks": [[], []], "cycle_from": "2026-12-21" }),
            json!({ "every": 2, "unit": "week", "from": "due", "weeks": [[1], [8]], "cycle_from": "2026-12-21" }),
            json!({ "every": 2, "unit": "week", "from": "due", "weeks": [[1], [2]] }),
            json!({ "every": 2, "unit": "week", "from": "due", "days": [1], "weeks": [[1], [2]], "cycle_from": "2026-12-21" }),
            json!({ "every": 2, "unit": "month", "from": "due", "weeks": [[1], [2]], "cycle_from": "2026-12-21" }),
            json!({ "every": 2, "unit": "week", "from": "due", "days": [1], "cycle_from": "2026-12-21" }),
            // The nth days of the week of a month: some of the first to the fourth and the last, of some days.
            json!({ "every": 1, "unit": "month", "from": "due", "nth": [1] }),
            json!({ "every": 1, "unit": "month", "from": "due", "days": [1], "nth": [] }),
            json!({ "every": 1, "unit": "month", "from": "due", "days": [1], "nth": [0] }),
            json!({ "every": 1, "unit": "month", "from": "due", "days": [1], "nth": [5] }),
            json!({ "every": 1, "unit": "month", "from": "due", "days": [8], "nth": [1] }),
            json!({ "every": 1, "unit": "week", "from": "due", "days": [1], "nth": [1] }),
            json!({ "every": 1, "unit": "month", "from": "due", "days": [1], "nth": [1], "lunar": true }),
            // A shift's days past its cycle, a cycle too short or long, or none of its days.
            json!({ "every": 4, "unit": "day", "from": "due", "days": [5], "cycle_from": "2026-12-21" }),
            json!({ "every": 1, "unit": "day", "from": "due", "days": [1], "cycle_from": "2026-12-21" }),
            json!({ "every": 32, "unit": "day", "from": "due", "days": [1], "cycle_from": "2026-12-21" }),
            json!({ "every": 4, "unit": "day", "from": "due", "cycle_from": "2026-12-21" }),
            json!({ "every": 4, "unit": "day", "from": "due", "days": [1, 2] }),
        ] {
            assert!(repeat(&wrong).is_err(), "{wrong}");
        }
    }
}
