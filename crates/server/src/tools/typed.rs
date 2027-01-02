//! Dates, due dates, reminders and repeats as people and agents type them, and as they are written back.

use crate::mutate::check_completion_date;
use crate::reminders::Local;
use nexttodo_core::board::Now;
use nexttodo_core::lunar;
use nexttodo_core::model::{
    Date, Due, DueAfter, Every, Monthdays, Nths, Period, Remind, RemindBefore, RemindOn, Time, Turns, Weekdays, shift_days,
};
use nexttodo_core::reminders::Zone;
use nexttodo_core::tr;
use schemars::JsonSchema;
use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
#[serde(try_from = "String")]
pub struct DoneWhen {
    pub date: Date,
    time: Option<Time>,
}

impl TryFrom<String> for DoneWhen {
    type Error = String;

    fn try_from(value: String) -> Result<Self, String> {
        let (date, time) = value.split_once(' ').map_or((value.as_str(), None), |(d, t)| (d, Some(t)));
        let invalid = |_| tr!("完成时间请写作 YYYY-MM-DD 或 YYYY-MM-DD HH:MM");
        let date = Date::try_from(date.to_owned()).map_err(invalid)?;
        check_completion_date(&date)?;
        Ok(Self { date, time: time.map(|t| Time::try_from(t.to_owned()).map_err(invalid)).transpose()? })
    }
}

pub(crate) fn local_millis(date: &Date, time: &Time) -> i64 {
    (date.days_after(&Date::utc(0)) * 1440 + i64::from(time.minutes())) * 60_000
}

impl DoneWhen {
    /// The moment it stands for in `zone`; of a date alone, at the time of day of `previous`, or of `now`.
    pub(crate) fn at(&self, zone: &Local, now: i64, previous: Option<i64>) -> Result<i64, String> {
        let at = match &self.time {
            Some(time) => zone.moment(&self.date, time),
            None => zone.same_time(&self.date, previous.unwrap_or(now)),
        };
        at.filter(|at| *at <= now).ok_or_else(|| tr!("完成时间不能晚于当前时间"))
    }
}

/// A date as typed, with a time or without: `2026-11-20` or `2026-11-20 18:00`; or the next day so in
/// the lunar calendar, `农历八月十五`, `农历初一 09:00`.
#[derive(Clone, Deserialize)]
#[serde(try_from = "String")]
pub struct WhenText {
    day: DayText,
    pub time: Option<Time>,
}

/// A repeat on some days of every lunar month, and the start of the task repeating so: its first time
/// is the first of those days on both.
#[derive(Clone, Copy)]
pub struct Monthly<'a> {
    pub days: Monthdays,
    pub start: Option<&'a Date>,
}

#[derive(Clone)]
enum DayText {
    Date(Date),
    /// Day 1–30 of lunar month 1–12, a leap one or not, or of any month.
    Lunar(Option<(u32, bool)>, u32),
}

impl WhenText {
    /// The day of a lunar month it says, if it says one.
    pub fn lunar_day(&self) -> Option<u32> {
        match self.day {
            DayText::Lunar(_, day) => Some(day),
            DayText::Date(_) => None,
        }
    }

    /// The date it stands for `now`: a lunar day's next, today's only if its time hasn't passed; of a task
    /// repeating `monthly`, the first of its days from the month said on, and from its start.
    pub fn date(&self, now: &Now, monthly: Option<Monthly>) -> Result<Date, String> {
        let past = || tr!("农历日期最晚到 2100 年");
        let (month, day) = match &self.day {
            DayText::Date(d) => return Ok(d.clone()),
            DayText::Lunar(month, day) => (*month, *day),
        };
        let passed = self.time.as_ref().zip(now.time.as_ref()).is_some_and(|(at, now)| at < now);
        let from = if passed { now.today.plus(1) } else { now.today.clone() };
        let Some(Monthly { days, start }) = monthly else { return lunar::next(month, day, &from).ok_or_else(past) };
        // Of a month to come, from its first day; of the one it is, from now.
        let month_from = match month {
            Some(said) if now.today.lunar().is_some_and(|l| (l.month, l.leap) != said) => {
                Some(lunar::next(month, 1, &now.today).ok_or_else(past)?)
            }
            _ => None,
        };
        let from = [Some(from), month_from, start.cloned()].into_iter().flatten().max().expect("now is one");
        (1..=30).filter(|&d| days.has(d)).filter_map(|d| lunar::next(None, d, &from)).min().ok_or_else(past)
    }
}

impl TryFrom<String> for WhenText {
    type Error = String;

    fn try_from(s: String) -> Result<Self, String> {
        let s = s.trim();
        let (day, time) = match s.rsplit_once(char::is_whitespace) {
            Some((day, time)) if time.contains(':') => (day.trim_end(), Some(time)),
            _ => (s, None),
        };
        let day = match day.strip_prefix("农历") {
            Some(lunar) => lunar_day(lunar.trim()).ok_or_else(|| {
                tr!(
                    "农历日期“{{day}}”格式错误，应如 {{a}}、{{b}}、{{c}}，或不写月份的 {{first}}（下一个初一）",
                    day = day,
                    a = "农历八月十五",
                    b = "农历腊月廿三",
                    c = "农历闰六月初一",
                    first = "农历初一"
                )
            })?,
            None => DayText::Date(day.to_owned().try_into()?),
        };
        Ok(WhenText { day, time: time.map(|t| t.to_owned().try_into()).transpose()? })
    }
}

/// A due date as typed, a `WhenText`, or a span ending at it, the start and the due date either side of a
/// dash: `2026-12-21 14:00-15:00` on one day, `2026-12-21 22:00 - 2026-12-22 02:00`, `2026-12-01 -
/// 2026-12-15`; as `show` writes them too, with `–` (docs/agent.md#引用).
#[derive(Clone, Deserialize)]
#[serde(try_from = "String")]
pub struct DueText {
    pub due: WhenText,
    pub from: Option<FromText>,
}

/// Where a span starts: at a time on the day it is due, or when it says.
#[derive(Clone)]
pub enum FromText {
    SameDay(Time),
    On(WhenText),
}

impl DueText {
    pub fn timed(&self) -> bool {
        self.due.time.is_some()
    }

    /// Whether it has a span, at times (`true`) or on dates alone.
    pub fn span(&self) -> Option<bool> {
        self.from.as_ref().map(|_| self.timed())
    }
}

impl TryFrom<String> for DueText {
    type Error = String;

    fn try_from(s: String) -> Result<Self, String> {
        let s = s.trim().replace('–', "-");
        // What is wrong with the end of a span whose start reads, rather than that it isn't a date.
        let mut wrong = None;
        // The dash between them: the first after which both sides read, those inside dates not.
        for (i, _) in s.match_indices('-') {
            let (from, due) = (s[..i].trim(), s[i + 1..].trim());
            let Ok(from) = WhenText::try_from(from.to_owned()) else { continue };
            let end = match (&from.time, Time::try_from(due.to_owned())) {
                (Some(start), Ok(end)) => {
                    return Ok(DueText {
                        due: WhenText { day: from.day.clone(), time: Some(end) },
                        from: Some(FromText::SameDay(start.clone())),
                    });
                }
                (Some(_), Err(e)) if due.contains(':') && !due.contains(' ') => Err(e),
                _ => WhenText::try_from(due.to_owned()),
            };
            match end {
                Ok(due) => return Ok(DueText { due, from: Some(FromText::On(from)) }),
                Err(e) => wrong = wrong.or(Some(e)),
            }
        }
        WhenText::try_from(s).map(|due| DueText { due, from: None }).map_err(|e| wrong.unwrap_or(e))
    }
}

/// `d` as it is typed, the other way round from `DueText`: `2026-11-20 18:00`, `2026-12-21 14:00-15:00`,
/// `2026-12-21 22:00 - 2026-12-22 02:00`, `2026-12-01 - 2026-12-15`.
pub fn due_typed(d: &Due) -> String {
    let typed =
        |date: &Date, time: Option<&Time>| time.map_or_else(|| date.as_str().to_owned(), |t| format!("{} {}", date.as_str(), t.as_str()));
    let end = typed(&d.date, d.time());
    match &d.from {
        Some(f) if f.date == d.date => format!("{}-{}", typed(&f.date, f.time()), d.time().expect("timed on one day").as_str()),
        Some(f) => format!("{} - {end}", typed(&f.date, f.time())),
        None => end,
    }
}

/// The day of its month a lunar day is, as typed after 农历.
pub fn lunar_day_of(s: &str) -> Option<u32> {
    match lunar_day(s.trim())? {
        DayText::Lunar(_, day) => Some(day),
        DayText::Date(_) => None,
    }
}

/// The festivals of the lunar calendar by name, their month and day; 除夕 the last of 腊月, whichever that is.
pub(crate) const FESTIVALS: [(&str, u32, u32); 9] = [
    ("春节", 1, 1),
    ("元宵", 1, 15),
    ("端午", 5, 5),
    ("七夕", 7, 7),
    ("中元", 7, 15),
    ("中秋", 8, 15),
    ("重阳", 9, 9),
    ("腊八", 12, 8),
    ("除夕", 12, 30),
];

/// A lunar day as typed after 农历: `八月十五`, `腊月廿三`, `闰六月初一`, `8月15`, a festival, `中秋` or `中秋节`, or a day of any
/// month, `初一`.
fn lunar_day(s: &str) -> Option<DayText> {
    if let Some((_, month, day)) = FESTIVALS.iter().find(|(name, ..)| *name == s.strip_suffix('节').unwrap_or(s) || *name == s) {
        return Some(DayText::Lunar(Some((*month, false)), *day));
    }
    let (month, day) = match s.split_once('月') {
        Some((m, day)) => {
            let (m, leap) = m.strip_prefix('闰').map_or((m, false), |m| (m, true));
            let n = match m {
                "正" => 1,
                "冬" => 11,
                "腊" => 12,
                m => number(m).filter(|n| (1..=12).contains(n))?,
            };
            (Some((n, leap)), day)
        }
        None => (None, s),
    };
    let day = day.strip_suffix('日').unwrap_or(day);
    let day = match day.strip_prefix('初') {
        Some(d) => number(d).filter(|d| *d <= 10)?,
        None => number(day)?,
    };
    (1..=30).contains(&day).then_some(DayText::Lunar(month, day))
}

/// A number up to 99 as typed in digits or in Chinese, as lunar days are: `15`, `五`, `十五`, `二十三`,
/// `廿三`, `三十`.
pub fn number(s: &str) -> Option<u32> {
    if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) {
        return s.parse().ok();
    }
    let digit = |c: &char| Some("一二三四五六七八九".chars().position(|d| d == *c)? as u32 + 1);
    let tens = |c: &char| digit(c).filter(|t| (2..=3).contains(t));
    match s.chars().collect::<Vec<_>>().as_slice() {
        ['十'] => Some(10),
        ['卅'] => Some(30),
        [d] => digit(d),
        ['十', d] => Some(10 + digit(d)?),
        ['廿', d] => Some(20 + digit(d)?),
        [t, '十'] => Some(tens(t)? * 10),
        [t, '十', d] => Some(tens(t)? * 10 + digit(d)?),
        _ => None,
    }
}

/// A due date some days after the prerequisites are done, as typed: `30d`, by the week `2w`, or with a
/// time, `3d 18:00`.
#[derive(Clone, Deserialize)]
#[serde(try_from = "String")]
pub struct DueAfterText {
    pub days: u16,
    pub time: Option<Time>,
}

impl TryFrom<String> for DueAfterText {
    type Error = String;

    fn try_from(s: String) -> Result<Self, String> {
        let s = s.trim();
        let (days, time) = s.split_once(' ').map_or((s, None), |(d, t)| (d, Some(t.trim())));
        let count = |unit: char| days.strip_suffix(unit).and_then(|n| n.parse::<u16>().ok());
        let days = count('d')
            .or_else(|| count('w').and_then(|w| w.checked_mul(7)))
            .ok_or_else(|| tr!("前置完成后多久内，写作 30d、2w 或 3d 18:00"))?;
        Ok(DueAfterText { days, time: time.map(|t| t.to_owned().try_into()).transpose()? })
    }
}

/// `a` as it is typed: the other way round from `DueAfterText`.
pub fn due_after_text(a: &DueAfter) -> String {
    match &a.at {
        Some(at) => format!("{}d {}", a.days, at.time.as_str()),
        None => format!("{}d", a.days),
    }
}

/// Reminders as typed (docs/agent.md#引用): one or a list of minutes before the due time, `60`, or as
/// long in minutes, hours, days or weeks, `"30m"`, `"2h"`, `"1d"`, `"1w"`, `"2h30m"`; a time on the due
/// date, `"09:00"`, or so many days or weeks before it, `"1d 20:00"`, `"1w 09:00"`. By the start of the
/// span the same after `from`, `"from 15m"`, and by when it can be done from after `start`, `"start 30m"`;
/// at a time of its own, a date and the time, `"2026-12-15 10:00"`. A list may also be one string,
/// `"1d, 60"`: models write them all so.
#[derive(Clone, Default, Deserialize)]
#[serde(try_from = "RemindInput")]
pub struct RemindText {
    pub due: Vec<Remind>,
    pub from: Vec<Remind>,
    pub start: Vec<Remind>,
    /// Each with its time.
    pub at: Vec<WhenText>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum RemindInput {
    One(RemindItem),
    Many(Vec<RemindItem>),
}

#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum RemindItem {
    Minutes(u32),
    Text(String),
}

impl TryFrom<RemindInput> for RemindText {
    type Error = String;

    fn try_from(input: RemindInput) -> Result<Self, String> {
        let items = match input {
            RemindInput::One(item) => vec![item],
            RemindInput::Many(items) => items,
        };
        let mut all = RemindText::default();
        for item in items {
            match item {
                RemindItem::Minutes(before) => all.due.push(Remind::Before(RemindBefore { before })),
                RemindItem::Text(s) => {
                    for one in s.split([',', '，']).map(str::trim) {
                        if one.is_empty() && s.contains([',', '，']) {
                            return Err(tr!("提醒“{{s}}”中逗号之间不能留空", s = s));
                        }
                        let wrong = || {
                            tr!(
                                "提醒“{{one}}”格式错误，应为提前的分钟数如 60，提前时长如 \"30m\"、\"2h\"、\"1d\"、\"1w\"，截止当天的时间如 \"09:00\"，提前几天的时间如 \"1d 20:00\"；按时段的开始的在前面加 from，如 \"from 15m\"，按可做时间的在前面加 start，如 \"start 30m\"；指定时刻的写日期和时间，如 \"2026-12-15 10:00\"",
                                one = one
                            )
                        };
                        let by = |rest: &str| match rest.trim() {
                            "" => Some(Remind::Before(RemindBefore { before: 0 })),
                            rest => remind(rest),
                        };
                        if let Some(from) = one.strip_prefix("from") {
                            all.from.push(by(from).ok_or_else(wrong)?);
                        } else if let Some(start) = one.strip_prefix("start") {
                            all.start.push(by(start).ok_or_else(wrong)?);
                        } else if let Some(r) = remind(one) {
                            all.due.push(r);
                        } else {
                            let at = WhenText::try_from(one.to_owned()).map_err(|_| wrong())?;
                            if at.time.is_none() {
                                return Err(tr!("提醒“{{one}}”须指定时间，如 \"{{one}} 09:00\"", one = one));
                            }
                            all.at.push(at);
                        }
                    }
                }
            }
        }
        Ok(all)
    }
}

/// When to be reminded again as typed: so long from now, `30`, `"30m"`, `"2h"`, or at a date and time,
/// `"2026-12-15 10:00"`.
#[derive(Clone, Deserialize)]
#[serde(try_from = "RemindItem")]
pub enum LaterText {
    /// In so many minutes.
    In(u32),
    /// With its time.
    At(WhenText),
}

impl TryFrom<RemindItem> for LaterText {
    type Error = String;

    fn try_from(item: RemindItem) -> Result<Self, String> {
        let s = match item {
            RemindItem::Minutes(minutes) => return Ok(LaterText::In(minutes)),
            RemindItem::Text(s) => s,
        };
        if let Some(minutes) = s.trim().parse().ok().or_else(|| minutes(&s)) {
            return Ok(LaterText::In(minutes));
        }
        match WhenText::try_from(s.trim().to_owned()) {
            Ok(at) if at.time.is_some() => Ok(LaterText::At(at)),
            _ => Err(tr!(
                "稍后提醒的时间“{{s}}”格式错误，应为多久以后如 \"30m\"、\"2h\"、\"1d\"，或日期和时间如 \"2026-12-15 10:00\"",
                s = s
            )),
        }
    }
}

/// `r` as it is typed: the other way round from `remind`.
pub fn remind_text(r: &Remind) -> serde_json::Value {
    match r {
        Remind::Before(RemindBefore { before }) => (*before).into(),
        Remind::On(RemindOn { days: 0, time }) => time.as_str().into(),
        Remind::On(RemindOn { days, time }) => format!("{days}d {}", time.as_str()).into(),
    }
}

/// One by what `by` says as it is typed, `start` for when it can be done from and `from` for the start of
/// its span: `start 60`, `from 09:00`, `start 1d 20:00`.
pub fn by_remind_text(by: &str, r: &Remind) -> String {
    match r {
        Remind::Before(RemindBefore { before }) => format!("{by} {before}"),
        Remind::On(RemindOn { days: 0, time }) => format!("{by} {}", time.as_str()),
        Remind::On(RemindOn { days, time }) => format!("{by} {days}d {}", time.as_str()),
    }
}

/// One reminder as typed, if it is one.
fn remind(s: &str) -> Option<Remind> {
    // A time on the due date, or so many days or weeks before it: `09:00`, `1d 20:00`, `1w 09:00`.
    if s.contains(':') {
        let (before, time) = s.rsplit_once(char::is_whitespace).unwrap_or(("0d", s));
        let before = before.trim_end();
        let days = match before.strip_suffix('w') {
            Some(weeks) => weeks.parse::<u32>().ok()?.checked_mul(7)?,
            None => before.strip_suffix('d')?.parse().ok()?,
        };
        return Some(Remind::On(RemindOn { days, time: Time::try_from(time.to_owned()).ok()? }));
    }
    // So many minutes before the due time: `60`, or as long in minutes, hours, days or weeks, `2h30m`.
    s.parse().ok().or_else(|| minutes(s)).map(|before| Remind::Before(RemindBefore { before }))
}

/// The minutes in `s`, a length of time in minutes, hours, days and weeks: `30m`, `2h30m`, `1d 2h`.
fn minutes(s: &str) -> Option<u32> {
    let (mut total, mut number) = (0u32, None::<u32>);
    for c in s.chars() {
        let unit = match c {
            // Between a unit and the next number only: `1 2m` is no 12 minutes.
            _ if c.is_whitespace() && number.is_none() => continue,
            'm' => 1,
            'h' => 60,
            'd' => 1440,
            'w' => 7 * 1440,
            _ => {
                number = Some(number.unwrap_or(0).checked_mul(10)?.checked_add(c.to_digit(10)?)?);
                continue;
            }
        };
        total = total.checked_add(number.take()?.checked_mul(unit)?)?;
    }
    // Each number with its unit, and at least one.
    (number.is_none() && !s.trim().is_empty()).then_some(total)
}

/// How weekly repeats by a region's days off are typed (docs/design/repeat.md#重复): 每个法定工作日, 单休, 休息日; and
/// 大小周, this week a long one or a short one.
pub const WORKWEEKS: [(&str, Weekdays); 3] =
    [("workdays", Weekdays::WORKDAYS), ("sixdays", Weekdays::SIX_DAYS), ("restdays", Weekdays::WEEKEND)];
pub const ALTERNATE: [(&str, bool); 2] = [("bigweek", true), ("smallweek", false)];
/// After a weekly repeat, for it to go by the days off (按调休): `1w:1,3,5-holidays`.
pub const BY_DAYS_OFF: &str = "-holidays";
/// The days of the week, Monday first, as the nth of a month are typed: `1m:-1fr`, the last Friday.
pub const WEEKDAY_CODES: [&str; 7] = ["mo", "tu", "we", "th", "fr", "sa", "su"];

/// What a repeat every so many minutes is typed with, `90min`: `m` are months.
pub const MINUTES: &str = "min";

/// A repeat as typed: `90min`, `4h`, `1d`, `2w`, `3m`, `1y` (12 months); weekly on some days, Monday 1 to Sunday 7, `1w:1,3,5`, or every
/// 2–4 weeks on some of each in turn, this week first, `2w:1,3/2,4`; by the days off with `BY_DAYS_OFF` after them, or
/// as `WORKWEEKS` and `ALTERNATE`; monthly on some days of the month, `1m:1,15`, or the nth days of the week of a month,
/// 1–4 or -1 for the last before a day in `WEEKDAY_CODES`, `1m:-1fr`, `1y:2su`; by the lunar calendar on some days, 1–30,
/// `1lm:1,15`, `1ly:15`, or on the due date's, `1ly`; a shift on some days of a cycle of days, from the due date or the
/// date after `@`, `4d:1,3`, `4d:1,3@2026-12-19`, or so many days on and so many off, `2on2off`.
#[derive(Clone, Deserialize)]
#[serde(try_from = "String")]
pub struct RepeatText {
    pub every: Every,
    pub period: PeriodText,
}

/// What a repeat goes by: as typed, or by what is known only with the due date, today and the region set in the
/// settings.
#[derive(Clone)]
pub enum PeriodText {
    Is(Period),
    /// By the lunar calendar on the due date's day in it.
    LunarDueDay,
    /// Weekly by the region's days off, on some days or the due date's.
    ByDaysOff(Option<Weekdays>),
    /// Weeks in turn, the first this week; by the region's days off if `true`.
    Turns(Turns, bool),
    /// A shift from the due date.
    Shift(Monthdays),
}

impl RepeatText {
    pub fn by_clock(&self) -> bool {
        matches!(self.period, PeriodText::Is(Period::Minute | Period::Hour))
    }
}

impl TryFrom<String> for RepeatText {
    type Error = String;

    fn try_from(s: String) -> Result<Self, String> {
        let wrong = || {
            tr!(
                "重复“{{s}}”格式错误，应为间隔数加单位，如 90min、4h、1d、2w、3m、1y；按周的可在冒号后写星期，如 1w:1,3,5，每 2–4 周的可用 / 分开每一周，如 2w:1,3/2,4；按月的可写日期，如 1m:1,15，或第几个周几，如 1m:-1fr；按农历的在单位前加 l，可写日期，如 1ly、1lm:1,15；轮班写做几天休几天，如 2on2off，不是连着做的写几天一轮和第几天，如 4d:1,3；按周的加 -holidays 按调休，如 1w:1,3,5-holidays，也可写 workdays、sixdays、restdays、bigweek 或 smallweek",
                s = s
            )
        };
        let once = |period| Ok(RepeatText { every: Every::try_from(1)?, period });
        let typed = s.trim();
        if let Some(n) = typed.strip_suffix(MINUTES) {
            return Ok(RepeatText {
                every: Every::try_from(n.parse::<u32>().map_err(|_| wrong())?)?,
                period: PeriodText::Is(Period::Minute),
            });
        }
        if let Some((_, days)) = WORKWEEKS.iter().find(|(name, _)| *name == typed) {
            return once(PeriodText::ByDaysOff(Some(*days)));
        }
        if let Some((_, big)) = ALTERNATE.iter().find(|(name, _)| *name == typed) {
            let (long, short) = (Vec::from(Weekdays::SIX_DAYS), Vec::from(Weekdays::WORKDAYS));
            let every = Every::try_from(2)?;
            let turns = Turns::new(every, if *big { vec![long, short] } else { vec![short, long] })?;
            return Ok(RepeatText { every, period: PeriodText::Turns(turns, true) });
        }
        let (typed, by_days_off) = typed.strip_suffix(BY_DAYS_OFF).map_or((typed, false), |t| (t, true));
        let (typed, from) = match typed.split_once('@') {
            Some((t, from)) => (t, Some(Date::try_from(from.to_owned()).map_err(|_| wrong())?)),
            None => (typed, None),
        };
        let numbers =
            |list: &str| -> Result<Vec<u8>, String> { list.split(',').map(|d| d.trim().parse::<u8>().map_err(|_| wrong())).collect() };
        // `2on2off`: so many days on, from the first of a cycle, then so many off.
        let on_off = typed
            .strip_suffix("off")
            .and_then(|t| t.split_once("on"))
            .and_then(|(on, off)| Some((on.parse::<u8>().ok()?, off.parse::<u8>().ok()?)));
        let (n, unit, lunar, list) = match on_off {
            Some((on, off)) => {
                (u32::from(on) + u32::from(off), 'd', false, Some((1..=on).map(|d| d.to_string()).collect::<Vec<_>>().join(",")))
            }
            None => {
                let (interval, list) = typed.split_once(':').map_or((typed, None), |(i, d)| (i, Some(d.to_owned())));
                let Some(unit) = interval.chars().last() else { return Err(wrong()) };
                let n = &interval[..interval.len() - unit.len_utf8()];
                let (n, lunar) = n.strip_suffix('l').map_or((n, false), |n| (n, true));
                (n.parse().map_err(|_| wrong())?, unit, lunar, list)
            }
        };
        let every = |n: u32| Every::try_from(n);
        let lunar_on = |list: Option<String>| -> Result<PeriodText, String> {
            Ok(match list {
                Some(list) => PeriodText::Is(Period::LunarMonth(Monthdays::lunar(numbers(&list)?)?)),
                None => PeriodText::LunarDueDay,
            })
        };
        let (n, period) = match (unit, list, lunar, by_days_off, from) {
            (_, _, _, true, _) if unit != 'w' => return Err(tr!("仅按周的重复可按调休（-holidays）")),
            ('h', None, false, false, None) => (n, PeriodText::Is(Period::Hour)),
            ('d', None, false, false, None) => (n, PeriodText::Is(Period::Day)),
            ('d', Some(list), false, false, from) => {
                let days = shift_days(every(n)?, numbers(&list)?)?;
                (n, from.map_or(PeriodText::Shift(days), |from| PeriodText::Is(Period::Shift(days, from))))
            }
            ('w', None, false, by, None) => (n, if by { PeriodText::ByDaysOff(None) } else { PeriodText::Is(Period::Week(None)) }),
            ('w', Some(list), false, by, None) if list.contains('/') => {
                let weeks = list.split('/').map(|w| if w.trim().is_empty() { Ok(vec![]) } else { numbers(w) }).collect::<Result<_, _>>()?;
                (n, PeriodText::Turns(Turns::new(every(n)?, weeks)?, by))
            }
            ('w', Some(list), false, by, None) => {
                let days = Weekdays::try_from(numbers(&list)?)?;
                (n, if by { PeriodText::ByDaysOff(Some(days)) } else { PeriodText::Is(Period::Week(Some((days, None)))) })
            }
            ('m' | 'y', Some(list), false, false, None) if list.chars().any(|c| c.is_ascii_alphabetic()) => {
                let (nths, days) = nth_days(&list).ok_or_else(wrong)??;
                (if unit == 'y' { n.saturating_mul(12) } else { n }, PeriodText::Is(Period::Nth(nths, days)))
            }
            ('m', list, false, false, None) => {
                (n, PeriodText::Is(Period::Month(list.map(|l| Monthdays::try_from(numbers(&l)?)).transpose()?)))
            }
            ('y', None, false, false, None) => (n.saturating_mul(12), PeriodText::Is(Period::Month(None))),
            ('m', list, true, false, None) => (n, lunar_on(list)?),
            ('y', list, true, false, None) => (n.saturating_mul(12), lunar_on(list)?),
            _ => return Err(wrong()),
        };
        Ok(RepeatText { every: every(n)?, period })
    }
}

/// The nth days of the week of a month as typed, `-1fr`, `1tu,3tu`: none when an item isn't one, or an error when they
/// aren't the same nths of each day.
fn nth_days(list: &str) -> Option<Result<(Nths, Weekdays), String>> {
    let items = list
        .split(',')
        .map(|item| {
            let item = item.trim().to_ascii_lowercase();
            let (n, code) = item.split_at_checked(item.len().checked_sub(2)?)?;
            Some((n.parse::<i8>().ok()?, u8::try_from(WEEKDAY_CODES.iter().position(|c| *c == code)? + 1).expect("1–7")))
        })
        .collect::<Option<Vec<_>>>()?;
    let mut nths: Vec<i8> = items.iter().map(|&(n, _)| n).collect();
    let mut days: Vec<u8> = items.iter().map(|&(_, d)| d).collect();
    nths.sort_unstable();
    nths.dedup();
    days.sort_unstable();
    days.dedup();
    if nths.len() * days.len() != items.iter().collect::<std::collections::BTreeSet<_>>().len() {
        return Some(Err(tr!("第几个周几须每个周几都取同样的第几个，如 1tu,3tu,1th,3th；不同的分成几个事项")));
    }
    Some(Nths::try_from(nths).and_then(|nths| Ok((nths, Weekdays::try_from(days)?))))
}
