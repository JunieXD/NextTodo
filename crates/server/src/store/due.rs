//! A due date in the columns of its task.

use nexttodo_core::holidays::Region;
use nexttodo_core::model::{Date, Due, DueFrom, Every, Monthdays, Nths, Period, Remind, Repeat, RepeatFrom, RepeatUnit, Time, Weekdays};
use rusqlite::Row;

use super::columns::{Bind, Columns, columns, invalid, of_bits};

/// A due date's columns, with its repeat's and those of the start of its span.
#[derive(Default)]
struct DueColumns {
    date: Option<Date>,
    time: Option<Time>,
    reminders: Vec<Remind>,
    every: Option<Every>,
    unit: Option<RepeatUnit>,
    from: Option<RepeatFrom>,
    /// Of the week, of weeks in turn, or with `nth` of the weeks of the month, as bits.
    days: Option<u32>,
    /// Of the month, or of a shift's cycle.
    monthdays: Option<Monthdays>,
    until: Option<Date>,
    lunar: bool,
    legal: bool,
    /// Whose days off `legal` goes by, when not mainland China's.
    region: Option<Region>,
    moved_from: Option<Date>,
    cycle_from: Option<Date>,
    nth: Option<Nths>,
    start: Option<Date>,
    start_time: Option<Time>,
    start_reminders: Vec<Remind>,
}

columns!(DueColumns {
    date as "due_date",
    time as "due_time",
    reminders: json,
    every as "repeat_every",
    unit as "repeat_unit",
    from as "repeat_from",
    days as "repeat_days",
    monthdays as "repeat_monthdays",
    until as "repeat_until",
    lunar as "repeat_lunar",
    legal as "repeat_legal",
    region as "repeat_region",
    moved_from as "repeat_moved_from",
    cycle_from as "repeat_cycle_from",
    nth as "repeat_nth",
    start as "due_from_date",
    start_time as "due_from_time",
    start_reminders as "due_from_reminders": json
});

impl Columns for Option<Due> {
    fn names() -> Vec<&'static str> {
        DueColumns::names()
    }

    fn read(r: &Row, i: &mut usize) -> rusqlite::Result<Self> {
        let at = *i;
        let c = DueColumns::read(r, i)?;
        let Some(date) = c.date else { return Ok(None) };
        // Set together or not at all, as the table checks.
        let repeat = match (c.every, c.unit, c.from) {
            (Some(every), Some(unit), Some(from)) => {
                let monthdays = || c.monthdays.ok_or_else(|| invalid(at, "no days"));
                let by = c.legal.then(|| c.region.unwrap_or(Region::CHINA));
                let period = match (unit, c.cycle_from) {
                    (RepeatUnit::Minute, _) => Period::Minute,
                    (RepeatUnit::Hour, _) => Period::Hour,
                    (RepeatUnit::Day, Some(start)) => Period::Shift(monthdays()?, start),
                    (RepeatUnit::Day, None) => Period::Day,
                    (RepeatUnit::Week, Some(start)) => Period::Turns(of_bits(c.days)?, start, by),
                    (RepeatUnit::Week, None) => Period::Week(of_bits::<Option<Weekdays>>(c.days)?.map(|days| (days, by))),
                    (RepeatUnit::Month, _) => match c.nth {
                        Some(nth) => Period::Nth(nth, of_bits(c.days)?),
                        None if c.lunar => Period::LunarMonth(monthdays()?),
                        None => Period::Month(c.monthdays),
                    },
                };
                Some(Repeat { every, period, from, until: c.until, moved_from: c.moved_from })
            }
            _ => None,
        };
        let from = c.start.map(|d| DueFrom::new(d, c.start_time, c.start_reminders)).transpose().map_err(|e| invalid(at, e))?;
        Due::new(date, c.time, c.reminders, repeat, from).map(Some).map_err(|e| invalid(at, e))
    }

    fn bind(&self, to: &mut Bind) -> rusqlite::Result<()> {
        self.as_ref().map(DueColumns::from).unwrap_or_default().bind(to)
    }
}

impl From<&Due> for DueColumns {
    fn from(d: &Due) -> Self {
        let mut c = DueColumns {
            date: Some(d.date.clone()),
            time: d.time().cloned(),
            reminders: d.reminders(),
            start: d.from.as_ref().map(|f| f.date.clone()),
            start_time: d.from.as_ref().and_then(|f| f.time().cloned()),
            start_reminders: d.from.as_ref().map(DueFrom::reminders).unwrap_or_default(),
            ..DueColumns::default()
        };
        let Some(r) = &d.repeat else { return c };
        (c.every, c.unit, c.from, c.until, c.moved_from) =
            (Some(r.every), Some(r.period.unit()), Some(r.from), r.until.clone(), r.moved_from.clone());
        match &r.period {
            Period::Minute | Period::Hour | Period::Day => {}
            Period::Shift(days, start) => (c.monthdays, c.cycle_from) = (Some(*days), Some(start.clone())),
            Period::Week(days) => c.days = days.map(|(days, _)| days.bits().into()),
            Period::Turns(turns, start, _) => (c.days, c.cycle_from) = (Some(turns.bits()), Some(start.clone())),
            &Period::Month(days) => c.monthdays = days,
            &Period::Nth(nth, days) => (c.days, c.nth) = (Some(days.bits().into()), Some(nth)),
            &Period::LunarMonth(days) => (c.monthdays, c.lunar) = (Some(days), true),
        }
        let region = r.period.region();
        c.legal = region.is_some();
        c.region = region.filter(|&r| r != Region::CHINA);
        c
    }
}
