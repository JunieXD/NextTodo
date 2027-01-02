//! Dates, reminders and repeats as tools and models write them, made into a task's (docs/design/dates.md).

use nexttodo_core::board::Now;
use nexttodo_core::holidays::Region;
use nexttodo_core::model::{
    Date, DefaultReminders, Due, DueAfter, DueFrom, Every, Misfit, Monthdays, Period, Remind, RemindAt, RemindBefore, RemindOn, Repeat,
    RepeatFrom, Time, Weekdays, follow,
};
use nexttodo_core::tr;

use super::typed::{DueAfterText, DueText, FromText, Monthly, PeriodText, RemindText, RepeatText, WhenText};
use crate::error::ApiError;
use crate::mutate;

/// The date and time `w` stands for `now`, of a task repeating `monthly` if it is; `field` is where it
/// was given.
pub(crate) fn when(w: WhenText, now: &Now, monthly: Option<Monthly>, field: &str) -> Result<(Date, Option<Time>), ApiError> {
    Ok((w.date(now, monthly).map_err(|m| ApiError::invalid(m, Some(field.into())))?, w.time))
}

/// A due date as `d` gives it `now`, and where its span starts, if it has one: each a date and maybe a time.
pub(crate) struct DueWhen {
    pub date: Date,
    pub time: Option<Time>,
    pub from: Option<(Date, Option<Time>)>,
}

impl DueWhen {
    /// When `repeat` by the clock is first due with nothing said of it, set `now`.
    pub(super) fn from_now(repeat: &Repeat, now: &Now) -> Option<DueWhen> {
        let (date, time) = repeat.after(&now.today, now.time.as_ref()?)?;
        Some(DueWhen { date, time: Some(time), from: None })
    }

    /// Moved to the first day from it on that `repeat` falls on, its span starting as long before it: a rule given
    /// starts on one of its days (`Repeat::first_from`); by the clock, which takes a time, without one so long from `now`, or on a
    /// day to come at the time it is now, as its span then starts too (docs/design/dates.md#时段).
    pub(super) fn on_rule(self, repeat: &Repeat, now: &Now) -> DueWhen {
        let clock = match (repeat.minutes(), &self.time, &now.time) {
            (Some(_), None, Some(time)) if self.date > now.today => Some((self.date.clone(), time.clone())),
            (Some(_), None, Some(time)) => repeat.after(&now.today, time),
            _ => None,
        };
        let (date, time) = clock.map_or_else(|| (repeat.first_from(&self.date), self.time.clone()), |(date, time)| (date, Some(time)));
        let filled = self.time.is_none().then(|| time.clone()).flatten();
        let from = self.from.map(|(from, at)| (from.shifted(&self.date, &date), at.or(filled)));
        DueWhen { date, time, from }
    }
}

/// The due date `d` stands for `now`, as `when` reads it, with its span.
pub(crate) fn when_due(d: DueText, now: &Now, monthly: Option<Monthly>) -> Result<DueWhen, ApiError> {
    let (date, time) = when(d.due, now, monthly, "due")?;
    let from = match d.from {
        None => None,
        Some(FromText::SameDay(time)) => Some((date.clone(), Some(time))),
        Some(FromText::On(w)) => Some(when(w, now, None, "due")?),
    };
    Ok(DueWhen { date, time, from })
}

/// The days of every lunar month a repeat goes on, if that is what it does.
pub(super) fn lunar_days(every: Every, period: &Period) -> Option<Monthdays> {
    match period {
        Period::LunarMonth(days) if every.get() == 1 => Some(*days),
        _ => None,
    }
}

/// The due date `due` gives with reminders by it, `remind`, and by the start of its span, `by_from`.
pub(super) fn due(
    due: Option<DueWhen>,
    remind: Vec<Remind>,
    by_from: Vec<Remind>,
    repeat: Option<Repeat>,
) -> Result<Option<Due>, ApiError> {
    let Some(DueWhen { date, time, from }) = due else {
        return match repeat {
            _ if !remind.is_empty() => Err(ApiError::invalid(tr!("设置提醒需要截止时间"), Some("remind".into()))),
            _ if !by_from.is_empty() => Err(no_span()),
            None => Ok(None),
            Some(_) => Err(no_due_to_repeat()),
        };
    };
    let from = match from {
        Some((date, time)) => {
            let by_from = on_days(by_from, time.is_some());
            Some(DueFrom::new(date, time, by_from).map_err(|m| ApiError::invalid(m, Some("remind".into())))?)
        }
        None if by_from.is_empty() => None,
        None => return Err(no_span()),
    };
    let remind = on_days(remind, time.is_some());
    Due::new(date, time, remind, repeat, from).map(Some).map_err(|m| ApiError::invalid(m, Some("due".into())))
}

pub(super) fn no_span() -> ApiError {
    ApiError::invalid(tr!("按时段的开始算的提醒（from …）需要时段，时段写在截止里，如 2026-12-21 14:00-15:00"), Some("remind".into()))
}

fn no_due_to_repeat() -> ApiError {
    ApiError::invalid(tr!("设置重复需要截止时间"), Some("repeat".into()))
}

/// When the day is all there is, as long before as whole days, which is how models and people say a
/// reminder for a date (`1d`), at 09:00 so many days before, as the app's custom reminder has it.
pub(super) fn on_days(remind: Vec<Remind>, timed: bool) -> Vec<Remind> {
    if timed {
        return remind;
    }
    let nine = || Time::try_from("09:00".to_owned()).expect("a time of day");
    remind
        .into_iter()
        .map(|r| match r {
            Remind::Before(RemindBefore { before }) if before % 1440 == 0 => Remind::On(RemindOn { days: before / 1440, time: nine() }),
            r => r,
        })
        .collect()
}

/// A repeat as a tool or a model gives it.
pub(crate) struct RepeatGiven {
    pub rule: Option<RepeatText>,
    pub from: Option<RepeatFrom>,
    pub until: Option<Date>,
    /// The account's, for the repeats by its days off.
    pub region: Region,
    /// For a 大小周 by whether this week is a long one.
    pub today: Date,
}

/// A new task's due date as a plan gives it: a date, or some days after its prerequisites are done.
pub(crate) fn new_due(
    due_text: Option<DueText>,
    after: Option<DueAfterText>,
    remind: Vec<Remind>,
    by_from: Vec<Remind>,
    repeat_given: RepeatGiven,
    start: Option<&Date>,
    now: &Now,
) -> Result<(Option<Due>, Option<DueAfter>), ApiError> {
    if due_text.is_none() && !by_from.is_empty() {
        return Err(no_span());
    }
    let said = due_text.as_ref().and_then(|d| d.due.lunar_day());
    let days = repeat_given.rule.as_ref().and_then(|r| match &r.period {
        PeriodText::Is(period) => lunar_days(r.every, period),
        _ => None,
    });
    let monthly = days.map(|days| Monthly { days, start });
    let due_at = due_text.map(|d| when_due(d, now, monthly)).transpose()?;
    let repeat = repeat(repeat_given, due_at.as_ref().map(|d| (&d.date, said)))?;
    let due_at = match &repeat {
        Some(r) => due_at.map(|d| d.on_rule(r, now)).or_else(|| after.is_none().then(|| DueWhen::from_now(r, now))?),
        None => due_at,
    };
    match (due_at, after) {
        (due_at, None) => Ok((due(due_at, remind, by_from, repeat)?, None)),
        (Some(_), Some(_)) => Err(mutate::both_due()),
        (None, Some(_)) if repeat.is_some() => Err(repeating_after()),
        (None, Some(a)) => Ok((None, Some(due_after(a.days, a.time, remind)?))),
    }
}

/// Whether what `due` gives is at a time of day, none without one: repeating by the clock it is, whether it says one or not
/// (`DueWhen::on_rule`).
pub(crate) fn timed(due: Option<&DueText>, rule: Option<&RepeatText>) -> Option<bool> {
    let clock = rule.is_some_and(RepeatText::by_clock);
    due.map(|d| d.timed() || clock).or(clock.then_some(true))
}

/// The reminders a new task gets with none written, by `defaults` (docs/design/dates.md#提醒): for its due
/// date, the start of its span and when it can be done from, each at a time (`true`) or on a date alone,
/// if it has them; none of a kind that with the others would be too many.
pub(crate) fn defaults_for(defaults: Option<&DefaultReminders>, due: Option<bool>, from: Option<bool>, start: Option<bool>) -> RemindText {
    let Some(d) = defaults else { return RemindText::default() };
    let all = [due.map(|timed| d.for_due(timed)), from.map(|timed| d.for_from(timed)), start.map(|timed| d.for_start(timed))];
    let count = |i: usize| all.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, r)| r.as_ref().map_or(0, Vec::len)).sum();
    RemindText {
        due: follow(&[], None, due, |timed| d.for_due(timed), count(0)),
        from: follow(&[], None, from, |timed| d.for_from(timed), count(1)),
        start: follow(&[], None, start, |timed| d.for_start(timed), count(2)),
        at: Vec::new(),
    }
}

/// The reminders by when it can be done from and at times of their own given, for a task that can be done
/// from `start`, at its time if any, as a change keeps them: the times as `now` has them.
pub(crate) fn others(
    by_start: Vec<Remind>,
    at: Vec<WhenText>,
    start: Option<(&Date, Option<&Time>)>,
    now: &Now,
) -> Result<(Vec<Remind>, Vec<RemindAt>), ApiError> {
    let at = at
        .into_iter()
        .map(|w| {
            let (date, time) = when(w, now, None, "remind")?;
            Ok(RemindAt { date, time: time.expect("read with its time") })
        })
        .collect::<Result<Vec<_>, ApiError>>()?;
    let by_start = match start {
        Some((_, time)) => nexttodo_core::model::start_reminders(time, on_days(by_start, time.is_some()))
            .map_err(|m| ApiError::invalid(m, Some("remind".into())))?,
        None if by_start.is_empty() => by_start,
        None => return Err(ApiError::invalid(tr!("按可做时间算的提醒（start …）需要可做时间"), Some("remind".into()))),
    };
    Ok((by_start, mutate::at_times(&at)))
}

pub(super) fn due_after(days: u16, time: Option<Time>, remind: Vec<Remind>) -> Result<DueAfter, ApiError> {
    let remind = on_days(remind, time.is_some());
    DueAfter::new(days, time, remind).map_err(|m| ApiError::invalid(m, Some("due_after".into())))
}

pub(super) fn repeating_after() -> ApiError {
    ApiError::invalid(tr!("前置完成后几天内的截止不能重复：重复须从一个具体的截止日期往后推算"), Some("repeat".into()))
}

/// The repeat given, from the due date, or by the clock from when it is done, and on and on unless said, of a task due on `due`, a date and
/// the day of the lunar month it was given as, if it was: 三十 in a month of 29 days is still 三十.
pub(super) fn repeat(given: RepeatGiven, due: Option<(&Date, Option<u32>)>) -> Result<Option<Repeat>, ApiError> {
    let RepeatGiven { rule, from, until, region, today } = given;
    let r = match (rule, from, &until) {
        (None, Some(_), _) => return Err(ApiError::invalid(tr!("repeat_from 只能与 repeat 一起指定"), Some("repeat_from".into()))),
        (None, _, Some(_)) => return Err(ApiError::invalid(tr!("repeat_until 只能与 repeat 一起指定"), Some("repeat_until".into()))),
        (None, None, None) => return Ok(None),
        (Some(r), ..) => r,
    };
    let due_date = || due.map(|(date, _)| date.clone()).ok_or_else(no_due_to_repeat);
    let period = match r.period {
        PeriodText::Is(period) => period,
        PeriodText::ByDaysOff(days) => {
            let days = match days {
                Some(days) => days,
                None => Weekdays::try_from(vec![u8::try_from(due_date()?.weekday() + 1).expect("1–7")]).expect("a day of the week"),
            };
            Period::Week(Some((days, Some(region))))
        }
        PeriodText::Turns(turns, by) => Period::Turns(turns, today.minus(today.weekday()), by.then_some(region)),
        PeriodText::Shift(days) => Period::Shift(days, due_date()?),
        PeriodText::LunarDueDay => {
            let (date, said) = due.ok_or_else(no_due_to_repeat)?;
            let off = || ApiError::invalid(Misfit::OffTable.to_string(), Some("repeat".into()));
            let day = match said {
                Some(day) => day,
                None => date.lunar().ok_or_else(off)?.day,
            };
            Period::LunarMonth(Monthdays::lunar(vec![u8::try_from(day).expect("1–30")]).expect("a day of a lunar month"))
        }
    };
    let from = from.unwrap_or(if matches!(period, Period::Minute | Period::Hour) { RepeatFrom::Done } else { RepeatFrom::Due });
    let repeat = Repeat { every: r.every, period, from, until, moved_from: None };
    repeat.check().map_err(|m| ApiError::invalid(m, Some("repeat".into())))?;
    Ok(Some(repeat))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn given(typed: &str, today: &Date) -> Result<RepeatGiven, String> {
        Ok(RepeatGiven {
            rule: Some(RepeatText::try_from(typed.to_owned())?),
            from: None,
            until: None,
            region: Region::CHINA,
            today: today.clone(),
        })
    }

    /// Tidying shows a model its tasks' repeats as typed, and takes back what it copies of them (docs/ai.md#整理文件夹).
    #[test]
    fn a_repeat_reads_back_as_it_was_typed() {
        let [due, today] = ["2026-11-05", "2026-11-04"].map(|d| Date::try_from(d.to_owned()).unwrap());
        for typed in [
            "90min",
            "4h",
            "1d",
            "2w",
            "1w:1,3,5",
            "1m:1,15",
            "12lm:15",
            "workdays",
            "sixdays",
            "restdays",
            "bigweek",
            "smallweek",
            "2on2off",
            "3on1off@2026-11-03",
            "4d:1,3",
            "6d:2,3,5@2026-11-01",
            "1w:1,3,5-holidays",
            "2w:1,3-holidays",
            "2w:1,3/2,4",
            "3w:1//5",
            "2w:1,3/2,4-holidays",
            "1m:-1fr",
            "1m:1tu,1th,3tu,3th",
            "12m:2su",
        ] {
            let r = repeat(given(typed, &today).unwrap(), Some((&due, None))).unwrap().unwrap();
            assert_eq!(crate::ai::tidy::repeat_text(&r, &due, &today), typed);
        }
        // Next week this one's long weeks are the other ones.
        let r = repeat(given("bigweek", &today).unwrap(), Some((&due, None))).unwrap().unwrap();
        assert_eq!(crate::ai::tidy::repeat_text(&r, &due, &today.plus(7)), "smallweek");
    }

    #[test]
    fn a_repeat_typed_wrong_says_so() {
        let today = Date::try_from("2026-11-04".to_owned()).unwrap();
        for typed in [
            "min",
            "4h:1",
            "4d:1,5",
            "1d:1",
            "40on2off",
            "0on2off",
            "2on2off-holidays",
            "1d-holidays",
            "2w:1/2/3",
            "5w:1/2/3/4/5",
            "2w:/",
            "1m:-1fr,1mo",
            "1m:5fr",
            "1m:-1xx",
            "1lm:-1fr",
            "1w:1tu",
            "1m-holidays",
            "1ly-holidays",
            "workdays-holidays",
            "1w@2026-11-03",
            "2on2off@11-03",
        ] {
            assert!(given(typed, &today).is_err(), "{typed}");
        }
    }
}
