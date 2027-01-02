//! Moving a repeating task's due date on when it is done (docs/design/repeat.md#重复), and the counting of
//! days it takes. The web app has a TypeScript twin, `apps/web/src/domain/repeat.ts`; both are checked
//! against `fixtures/repeat.json` and `fixtures/resume.json`.

use crate::holidays::{Holiday, Region};
use crate::lunar;
use crate::model::{Date, Due, Period, Repeat, RepeatFrom, Time, Weekdays, days_in_month};

/// What moves a repeating task on, `today` at `time` on the device that does, if known: by the clock, without one, as if when it was due.
impl Due {
    /// As it is due next, done then: on another day (`Repeat::next_day`), or by the clock, so long after. None when this was the last time.
    pub fn next(&self, today: &Date, time: Option<&Time>) -> Option<Due> {
        let repeat = self.repeat.as_ref()?;
        if !self.by_clock() {
            return Some(self.moved_to(repeat.next_day(&self.date, today)?, None));
        }
        let (date, time) = repeat.after(today, time.or(self.time())?)?;
        repeat.until.as_ref().is_none_or(|until| &date <= until).then(|| self.moved_to(date, Some(time)))
    }

    /// As it is due next, this time skipped: never back, skipped early one counted from when it is done is counted from when it is due.
    pub fn skipped(&self, today: &Date, time: Option<&Time>) -> Option<Due> {
        let (today, time) = (today, time).max((&self.date, self.time()));
        self.next(today, time)
    }

    /// As a paused task due so is due taken up again (docs/design.md#暂停), when this is past: the first time from today on, as if done
    /// today, or today when it counts from the day done; by the clock, as if done now. None when it stays as it is: not past yet, or no
    /// time left before the day it repeats until.
    pub fn resumed(&self, today: &Date, time: Option<&Time>) -> Option<Due> {
        let repeat = self.repeat.as_ref()?;
        if self.by_clock() {
            return ((&self.date, self.time()) < (today, time)).then(|| self.next(today, time))?;
        }
        if &self.date >= today {
            return None;
        }
        let date = match repeat.from {
            RepeatFrom::Due => repeat.next_day(&self.date, today)?,
            RepeatFrom::Done => today.clone(),
        };
        repeat.misfit(&date, self.time()).is_none().then(|| self.moved_to(date, None))
    }

    /// Where `start`, at `start_time`, goes as this is due as `next`: as far before it (`next_start`), by the clock to the minute.
    pub fn start_then(&self, start: &Date, start_time: Option<&Time>, next: &Due) -> (Date, Option<Time>) {
        match (start_time, self.time(), next.time()) {
            (Some(at), Some(was), Some(to)) if self.by_clock() => {
                let (date, time) = start.later(at, minutes_between((&self.date, was), (&next.date, to))).expect("before it is due");
                (date, Some(time))
            }
            _ => (self.next_start(start, start_time, &next.date), start_time.cloned()),
        }
    }

    /// Gone on to be due on `date`, by the clock at `time`, its span as long as it is, this time no longer moved from another day.
    pub fn moved_to(&self, date: Date, time: Option<Time>) -> Due {
        let mut due = self.clone();
        let (Some(at), Some(time)) = (&mut due.at, time) else {
            due.moved_on(date);
            return due;
        };
        if let Some(from) = &mut due.from
            && let Some(start) = &mut from.at
        {
            (from.date, start.time) =
                from.date.later(&start.time, minutes_between((&due.date, &at.time), (&date, &time))).expect("before it is due");
        }
        (due.date, at.time) = (date, time);
        due
    }

    /// As it was due the time recorded as due on `date`: of one by the clock on no more than the day, as the record has no time.
    pub fn recorded(&self, date: Date) -> Due {
        if self.by_clock() { Due { date, at: None, remind_on: Vec::new(), repeat: None, from: None } } else { self.moved_to(date, None) }
    }
}

/// From one moment to another.
fn minutes_between((from, at): (&Date, &Time), (to, then): (&Date, &Time)) -> i64 {
    to.days_after(from) * 1440 + i64::from(then.minutes()) - i64::from(at.minutes())
}

impl Repeat {
    /// The moment one by the clock is due, done at `time` on `date`; none for one by days.
    pub fn after(&self, date: &Date, time: &Time) -> Option<(Date, Time)> {
        date.later(time, i64::from(self.minutes()?))
    }

    /// The due date after `due`, the task done `today`, of one not by the clock: a step on from the start, or as many as it
    /// takes to reach today, so that the times missed are made up for at once and today's is still to
    /// do. On some days of the week or month, a step is to the next of them: later
    /// that week or month, or in the first one `every` on; counted from the day done, from `due` if done
    /// before it. Moved this time only, it steps on from the
    /// day it was moved from, past `due`. None when that was the last time: the next
    /// is after `until`, past the year 9999, which dates don't go beyond, or past the lunar calendar's
    /// table for a repeat by it; and for one by the clock, whose next time is known only once it is done (`Due::next`).
    pub fn next_day(&self, due: &Date, today: &Date) -> Option<Date> {
        let next = self.stepped(due, today)?;
        self.until.as_ref().is_none_or(|until| &next <= until).then_some(next)
    }

    /// The first day from `date` on that it falls on, by its days of the week or month, its nth days of the week of a
    /// month or the days of its shift, as the dialog moves the due date to when they are picked (docs/ui/dialogs.md):
    /// not by the days off, which leave a due date where it is set (docs/design/repeat.md#重复). Any day for those
    /// without such days, and a lunar one keeps the day it was given; `date` itself when none is left before the year
    /// 9999 ends. `fixtures/first.json` has the cases, which the dialog's are checked against too.
    pub fn first_from(&self, date: &Date) -> Date {
        let every = i64::from(self.every.get());
        let fits = |n: i64| {
            let (y, m, d) = civil(n);
            let day = 1 << weekday(n);
            match &self.period {
                Period::Minute | Period::Hour | Period::Day | Period::Week(None) | Period::Month(None) | Period::LunarMonth(_) => true,
                Period::Week(Some((days, _))) => days.bits() & day != 0,
                Period::Turns(turns, first, _) => {
                    let week = (n - monday_of(day_number(parts(first)))).div_euclid(7).rem_euclid(every);
                    turns.week(u32::try_from(week).expect("under 4")) & day != 0
                }
                Period::Month(Some(days)) => (1..=31).any(|k| days.has(k) && k.min(days_in_month(y, m)) == d),
                Period::Nth(nths, days) => {
                    let k = (d - 1) / 7 + 1;
                    days.bits() & day != 0 && (k <= 4 && nths.has(k) || nths.has(5) && d + 7 > days_in_month(y, m))
                }
                Period::Shift(days, first) => {
                    days.has(u32::try_from((n - day_number(parts(first))).rem_euclid(every)).expect("under 31") + 1)
                }
            }
        };
        let start = day_number(parts(date));
        let first = (start..=day_number((9999, 12, 31))).find(|&n| fits(n)).unwrap_or(start);
        date.plus(u32::try_from(first - start).expect("on or after it"))
    }

    /// `next_day`, until whenever.
    fn stepped(&self, due: &Date, today: &Date) -> Option<Date> {
        let (y, m, d) = parts(match self.from {
            RepeatFrom::Due => self.moved_from.as_ref().unwrap_or(due),
            // Done early, the first of the days from today on may be this very time again.
            RepeatFrom::Done if !matches!(self.period, Period::Day | Period::Week(None) | Period::Month(None)) => today.max(due),
            RepeatFrom::Done => today,
        });
        let start = day_number((y, m, d));
        let today = match self.from {
            RepeatFrom::Due => day_number(parts(today)).max(day_number(parts(due)) + 1),
            RepeatFrom::Done => day_number(parts(today)),
        };
        let every = self.every.get();
        // The day `d` of the month `k` months on, or its last day if it has none.
        let in_month = |k: u32, d: u32| {
            let months = y * 12 + m - 1 + k;
            let (y, m) = (months / 12, months % 12 + 1);
            day_number((y, m, d.min(days_in_month(y, m))))
        };
        // A step on from the start, as many as it takes to reach today.
        let stepped = |step: &dyn Fn(u32) -> i64| (1..).map(step).find(|&n| n >= today);
        let next = match &self.period {
            Period::Minute | Period::Hour => return None,
            Period::Day => stepped(&|k| start + i64::from(k * every)),
            Period::Week(None) => stepped(&|k| start + i64::from(7 * k * every)),
            // The end of a month stays the end of the month, the 28th or the 31st.
            Period::Month(None) => stepped(&|k| in_month(k * every, if d == days_in_month(y, m) { 31 } else { d })),
            &Period::Week(Some((days, region))) => {
                let monday = monday_of(start);
                (0..)
                    .flat_map(|w: i64| (0..7).map(move |i| monday + 7 * w * i64::from(every) + i))
                    .find(|&n| n > start && n >= today && on(n, days.bits(), region))
            }
            &Period::Turns(turns, ref first, region) => {
                let first = monday_of(day_number(parts(first)));
                let week = |n: i64| u32::try_from((n - first).div_euclid(7).rem_euclid(i64::from(every))).expect("under 4");
                (start + 1..).find(|&n| n >= today && on(n, turns.week(week(n)), region))
            }
            &Period::Month(Some(days)) => (0..)
                .flat_map(|k: u32| (1..=31).filter(move |&d| days.has(d)).map(move |d| in_month(k * every, d)))
                .find(|&n| n > start && n >= today),
            &Period::Nth(nths, days) => (0..)
                .flat_map(|k: u32| {
                    let (first, last) = (in_month(k * every, 1), in_month(k * every, 31));
                    let mut month: Vec<i64> = (0..7)
                        .filter(|&i| days.has(i))
                        .flat_map(|i| {
                            let i = i64::from(i);
                            let nth = first + (i - weekday(first)).rem_euclid(7);
                            (1..=4)
                                .filter(|&o| nths.has(o))
                                .map(move |o| nth + 7 * i64::from(o - 1))
                                .chain(nths.has(5).then(|| last - (weekday(last) - i).rem_euclid(7)))
                        })
                        .collect();
                    month.sort_unstable();
                    month
                })
                .find(|&n| n > start && n >= today),
            Period::Shift(days, first) => {
                let first = day_number(parts(first));
                (start + 1..)
                    .find(|&n| n >= today && days.has(u32::try_from((n - first).rem_euclid(i64::from(every))).expect("under 31") + 1))
            }
            &Period::LunarMonth(days) => {
                let month = lunar::Month::of(start)?;
                (0..)
                    .map_while(|k: u32| month.on(k * every, every.is_multiple_of(12)))
                    .flat_map(|month| (1..=30).filter(move |&d| days.has(d)).map(move |d| month.day(d)))
                    .find(|&n| n > start && n >= today)
            }
        };
        let (y, m, d) = civil(next?);
        Date::try_from(format!("{y:04}-{m:02}-{d:02}")).ok()
    }
}

impl Date {
    /// This date moved as many days as `from` moved to `to`: a start date kept as far before its due
    /// date, which it is not after.
    pub fn shifted(&self, from: &Date, to: &Date) -> Date {
        let days = day_number(parts(self)) + day_number(parts(to)) - day_number(parts(from));
        let (y, m, d) = civil(days);
        Date::try_from(format!("{y:04}-{m:02}-{d:02}")).expect("no later than `to`")
    }

    /// The date `days` days on, but no later than 9999-12-31: dates go no further.
    pub fn plus(&self, days: u32) -> Date {
        let (y, m, d) = civil((day_number(parts(self)) + i64::from(days)).min(day_number((9999, 12, 31))));
        Date::try_from(format!("{y:04}-{m:02}-{d:02}")).expect("a date up to 9999-12-31")
    }

    /// The moment `minutes` after `time` on this date, or before it, if there is a date for it.
    fn later(&self, time: &Time, minutes: i64) -> Option<(Date, Time)> {
        let at = i64::from(time.minutes()) + minutes;
        let (y, m, d) = civil(day_number(parts(self)) + at.div_euclid(1440));
        Some((
            Date::try_from(format!("{y:04}-{m:02}-{d:02}")).ok()?,
            Time::of_minutes(u32::try_from(at.rem_euclid(1440)).expect("under a day")),
        ))
    }

    /// The date `days` days back, but no earlier than 0000-01-01.
    pub fn minus(&self, days: u32) -> Date {
        let (y, m, d) = civil((day_number(parts(self)) - i64::from(days)).max(day_number((0, 1, 1))));
        Date::try_from(format!("{y:04}-{m:02}-{d:02}")).expect("a date from 0000-01-01")
    }

    /// Its month, 1–12.
    pub fn month(&self) -> u32 {
        parts(self).1
    }

    /// Its day of the week, 0 for Monday to 6 for Sunday.
    pub fn weekday(&self) -> u32 {
        u32::try_from(weekday(day_number(parts(self)))).expect("0 to 6")
    }

    /// How many days this is after `other`; before it, less than 0.
    pub fn days_after(&self, other: &Date) -> i64 {
        day_number(parts(self)) - day_number(parts(other))
    }

    /// The day in UTC at `ms` milliseconds since 1970-01-01: today for those who don't say where they are.
    pub fn utc(ms: i64) -> Date {
        let (y, m, d) = civil(ms.div_euclid(86_400_000));
        Date::try_from(format!("{y:04}-{m:02}-{d:02}")).expect("a time this side of the year 9999")
    }
}

/// Whether day `n` is one of `days`, as bits, Monday the lowest; by `region`'s days off (按调休) if it has one: a day off
/// counts as a weekend day, so it is one of them if Saturday and Sunday both are, and a weekend day worked to make up
/// for one as a weekday, if Monday to Friday all are. Past the table, by the days of the week.
fn on(n: i64, days: u8, region: Option<Region>) -> bool {
    let (y, m, d) = civil(n);
    let all = |of: Weekdays| days & of.bits() == of.bits();
    match region.and_then(|r| Date::try_from(format!("{y:04}-{m:02}-{d:02}")).ok()?.holiday_in(r)) {
        Some(Holiday::Off) => all(Weekdays::WEEKEND),
        Some(Holiday::Work) => all(Weekdays::WORKDAYS),
        None => days & 1 << weekday(n) != 0,
    }
}

/// Day `n`'s day of the week, 0 for Monday to 6 for Sunday.
fn weekday(n: i64) -> i64 {
    // 1970-01-01 was a Thursday.
    (n + 3).rem_euclid(7)
}

/// The Monday of day `n`'s week.
fn monday_of(n: i64) -> i64 {
    n - weekday(n)
}

/// Year, month and day of a date, which is valid.
pub(crate) fn parts(d: &Date) -> (u32, u32, u32) {
    let n = |r: std::ops::Range<usize>| d.as_str()[r].parse().expect("a valid date");
    (n(0..4), n(5..7), n(8..10))
}

/// Days since 1970-01-01 (Howard Hinnant's `days_from_civil`).
pub(crate) fn day_number((y, m, d): (u32, u32, u32)) -> i64 {
    let y = i64::from(y) - i64::from(m <= 2);
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (i64::from(m) + 9) % 12;
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

/// The date `days` after 1970-01-01, back again (`civil_from_days`).
fn civil(days: i64) -> (u32, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = (mp + 2) % 12 + 1;
    let y = yoe + era * 400 + i64::from(m <= 2);
    let int = |v: i64| u32::try_from(v).expect("dates after year 0");
    (int(y), int(m), int(d))
}
