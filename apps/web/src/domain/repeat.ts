// A twin of `crates/core/src/repeat.rs`; both are checked against `fixtures/repeat.json` and `fixtures/repeat-clock.json`.

import type { Due } from "../api/types/Due";
import type { Occurrence } from "../api/types/Occurrence";
import type { Op } from "../api/types/Op";
import type { Repeat } from "../api/types/Repeat";
import type { Task } from "../api/types/Task";
import { same } from "./data";
import { type Moment, formatDue, minutesOf, monthOfYear, nthWeekday, timeAt } from "./dates";
import type { Region } from "../api/types/Region";
import { holidayIn, regionName } from "./holidays";
import { dayName, dayOf, lunarDate, monthName, monthOf, monthOn } from "./lunar";
import { tr } from "../i18n";

/** Midnight UTC of a day, years before 100 included (`Date.UTC` takes them for 19xx). */
function utc(y: number, m: number, d: number): Date {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t;
}

const DAY = 86_400_000;
const daysIn = (y: number, m: number) => utc(y, m + 1, 0).getUTCDate();
const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const iso = (t: Date) => `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;

/** Monday to Friday, Monday to Saturday and the weekend, as `Repeat.days` has them. */
export const WORKDAYS = [1, 2, 3, 4, 5];
export const SIX_DAYS = [1, 2, 3, 4, 5, 6];
export const WEEKEND = [6, 7];

/** Whether `day` is one of `days`, Monday 1 to Sunday 7; by `region`'s days off (按调休) if given: a day off counts as a
 * weekend day, so it is one of them if Saturday and Sunday both are, and a weekend day worked to make up for one as a
 * weekday, if Monday to Friday all are. Past the table, by the days of the week. As `on` in Rust. */
function on(day: Date, days: number[], region: Region | undefined): boolean {
  const h = region && holidayIn(iso(day), region);
  if (h === "off") return WEEKEND.every((d) => days.includes(d));
  if (h === "work") return WORKDAYS.every((d) => days.includes(d));
  return days.includes(((day.getUTCDay() + 6) % 7) + 1);
}

/** How many minutes after it is done the next time is due, of one by the clock: every so many hours or minutes
 * (docs/design/repeat.md#重复); null for one by days. As `Repeat::minutes` in Rust. */
export const minutesApart = (r: Pick<Repeat, "every" | "unit">): number | null => (r.unit === "hour" ? r.every * 60 : r.unit === "minute" ? r.every : null);

/** Whether `due` repeats by the clock, every so many hours or minutes. */
export const byClock = (due: Pick<Due, "repeat">) => !!due.repeat && minutesApart(due.repeat) !== null;

/** When one every `minutes` is due, done at `time` on `date`; null past the year 9999. */
export function momentAfter(date: string, time: string, minutes: number): Required<Moment> | null {
  const at = minutesOf(time) + minutes;
  const day = new Date(utcDay(date) + Math.floor(at / 1440) * DAY);
  return day.getUTCFullYear() > 9999 ? null : { date: iso(day), time: timeAt(at % 1440) };
}

/** The due date after `due`, the task done `today` (both `YYYY-MM-DD`), of one not by the clock: a step on from the start,
 * or as many as it takes to reach today, so that the times missed are made up for at once and today's
 * is still to do. On some days of the week or month, a step is to the next
 * of them: later that week or month, or in the first one `every` on; counted from the day done, from
 * `due` if done before it. Moved this time only, it steps
 * on from the day it was moved from, past `due`. Null when that was the last
 * time: the next is after `until`, past the year 9999, which dates don't go beyond, or past the lunar
 * calendar's table for a repeat by it; and for one by the clock, whose next time is known only once it is done
 * (`nextTime`). As `Repeat::next_day` in Rust. */
export function nextDue(r: Repeat, due: string, today: string): string | null {
  const next = minutesApart(r) === null ? stepped(r, due, today) : null;
  return next && !(r.until && next > r.until) ? next : null;
}

/** `nextDue`, until whenever. */
function stepped(r: Repeat, due: string, today: string): string | null {
  // Done early, the first of the days from today on may be this very time again.
  const from = r.from === "due" ? (r.moved_from ?? due) : (r.days || r.weeks) && due > today ? due : today;
  const [y, m, d] = from.split("-").map(Number);
  // The day `day` of the month `k` months on, or its last day if it has none.
  const inMonth = (k: number, day: number) => {
    const months = y * 12 + m - 1 + k;
    const [ny, nm] = [Math.floor(months / 12), (months % 12) + 1];
    return utc(ny, nm, Math.min(day, daysIn(ny, nm)));
  };
  const step = (k: number) =>
    r.unit === "month"
      ? // The end of a month stays the end of the month, the 28th or the 31st.
        inMonth(k * r.every, d === daysIn(y, m) ? 31 : d)
      : utc(y, m, d + k * r.every * (r.unit === "week" ? 7 : 1));
  const todayTime = r.from === "due" ? Math.max(utcDay(today), utcDay(due) + DAY) : utcDay(today);
  const startTime = utc(y, m, d).getTime();
  // After the start, and today or later.
  const counts = (day: Date) => day.getTime() > startTime && day.getTime() >= todayTime;
  const steppedOn = () => {
    let k = 1;
    while (step(k).getTime() < todayTime) k++;
    return step(k);
  };
  const region = r.legal ? (r.region ?? "CN") : undefined;
  const onWeekdays = (days: number[]) => {
    const monday = d - ((utc(y, m, d).getUTCDay() + 6) % 7);
    for (let w = 0; ; w += r.every)
      for (let i = 0; i < 7; i++) {
        const day = utc(y, m, monday + 7 * w + i);
        if (counts(day) && on(day, days, region)) return day;
      }
  };
  // Each of `every` weeks in turn on its days, the first the week of `first`.
  const onTurns = (weeks: number[][], first: string) => {
    const monday = utcDay(mondayOf(first));
    for (let i = 1; ; i++) {
      const day = utc(y, m, d + i);
      const w = Math.floor(Math.round((day.getTime() - monday) / DAY) / 7);
      if (counts(day) && on(day, weeks[((w % r.every) + r.every) % r.every], region)) return day;
    }
  };
  // The nth days of the week of every `every`th month: the first to the fourth, or the last, -1.
  const onNth = (nth: number[], days: number[]) => {
    for (let k = 0; ; k += r.every) {
      const [first, last] = [inMonth(k, 1).getTime(), inMonth(k, 31).getTime()];
      const weekday = (t: number) => (new Date(t).getUTCDay() + 6) % 7;
      const times = days
        .flatMap((day) => {
          const i = day - 1;
          const firstOn = first + ((((i - weekday(first)) % 7) + 7) % 7) * DAY;
          const lastOn = last - ((((weekday(last) - i) % 7) + 7) % 7) * DAY;
          return nth.map((n) => (n === -1 ? lastOn : firstOn + 7 * (n - 1) * DAY));
        })
        .sort((a, b) => a - b);
      const at = times.find((t) => counts(new Date(t)));
      if (at !== undefined) return new Date(at);
    }
  };
  const onMonthdays = (days: number[]) => {
    for (let k = 0; ; k += r.every)
      for (let i = 1; i <= 31; i++) {
        const day = inMonth(k, i);
        if (days.includes(i) && counts(day)) return day;
      }
  };
  const onLunarDays = (days: number[]) => {
    const month = monthOf(utc(y, m, d).getTime() / DAY);
    for (let k = 0; month !== undefined; k++) {
      const at = monthOn(month, k * r.every, r.every % 12 === 0);
      if (at === undefined) return undefined;
      for (let i = 1; i <= 30; i++) {
        const day = new Date(dayOf(at, i) * DAY);
        if (days.includes(i) && counts(day)) return day;
      }
    }
  };
  const onShift = (days: number[], first: string) => {
    for (let i = 1; ; i++) {
      const day = utc(y, m, d + i);
      const n = Math.round((day.getTime() - utcDay(first)) / DAY);
      if (counts(day) && days.includes((((n % r.every) + r.every) % r.every) + 1)) return day;
    }
  };
  const next = r.weeks
    ? onTurns(r.weeks, r.cycle_from!)
    : r.cycle_from
      ? onShift(r.days!, r.cycle_from)
      : r.nth
        ? onNth(r.nth, r.days!)
        : !r.days
          ? steppedOn()
          : r.lunar
            ? onLunarDays(r.days)
            : r.unit === "week"
              ? onWeekdays(r.days)
              : onMonthdays(r.days);
  return next && next.getUTCFullYear() <= 9999 ? iso(next) : null;
}

/** The day the time due `due` is in its repeat: the one it was moved from this time only, else its
 * own. As `Due::usual` in Rust. */
export const usual = (due: Due) => due.repeat?.moved_from ?? due.date;

/** Where `start`, at `startTime`, goes as `due` is due `next` time. As `Due::next_start` in Rust. */
export function nextStart(due: Due, start: string, startTime: string | undefined, next: string): string {
  const from = usual(due);
  const byUsual = start < from || (start === from && (!startTime || !due.time || startTime <= due.time));
  return shifted(start, byUsual ? from : due.date, next);
}

/** `due` the `next` time, no longer moved. As `Due::moved_on` in Rust. */
export function movedOn(due: Due, next: string): Due {
  const moved = moveTo(due, next);
  if (!due.repeat?.moved_from) return moved;
  const { moved_from: _, ...repeat } = due.repeat;
  return { ...moved, repeat };
}

/** `due` due on `date`, its span starting as long before it. As `Due::move_to` in Rust. */
export const moveTo = (due: Due, date: string): Due =>
  due.from ? { ...due, date, from: { ...due.from, date: shifted(due.from.date, due.date, date) } } : { ...due, date };

/** `m` moved as far as `was` moved to `to`: as many days, and minutes where all have a time. By the calendar and
 * the clock alone, whatever the clocks are put forward or back in between. */
export function movedAlong(m: Moment, was: Moment, to: Moment): Moment {
  if (!m.time || !was.time || !to.time) return { date: shifted(m.date, was.date, to.date), time: m.time };
  const at = (date: string, time: string) => utcDay(date) + minutesOf(time) * 60_000;
  const ms = at(m.date, m.time) + at(to.date, to.time) - at(was.date, was.time);
  const date = iso(new Date(ms));
  return { date, time: timeAt((ms - utcDay(date)) / 60_000) };
}

/** When `due`'s span starts as the whole span is moved, due on `date` at `time` (none for a date alone): as
 * many days, and minutes while both have a time; losing its time, gone on the day it is then due, else
 * keeping its day; getting one, starting at it (docs/design/dates.md#时段, docs/ui/drag.md). */
export function fromMoved(due: Due, date: string, time: string | undefined): Moment | undefined {
  if (!due.from) return undefined;
  const from = movedAlong(due.from, due, { date, time });
  if (!time) return from.date < date ? { date: from.date } : undefined;
  return due.from.time && due.time ? from : { date: from.date, time };
}

/** `due` gone on to be due `at`: on another day, or by the clock at another time too, its span as long as it is. As `Due::moved_to` in Rust. */
const movedTo = (due: Due, at: Moment): Due =>
  byClock(due) ? { ...due, ...at, ...(due.from && { from: { ...due.from, ...movedAlong(due.from, due, at) } }) } : movedOn(due, at.date);

/** As `due` is due next, done at `now`, without a time as if when it was due: on another day (`nextDue`), or by the clock, so long after.
 * Null when that was the last time. As `Due::next` in Rust. */
export function nextTime(due: Due, now: Moment): Due | null {
  if (!due.repeat) return null;
  const minutes = minutesApart(due.repeat);
  if (minutes === null) {
    const date = nextDue(due.repeat, due.date, now.date);
    return date === null ? null : movedTo(due, { date });
  }
  const at = momentAfter(now.date, now.time ?? due.time!, minutes);
  return at && !(due.repeat.until && at.date > due.repeat.until) ? movedTo(due, at) : null;
}

/** As `due` was due the time recorded as due on `date`: of one by the clock on no more than the day, as the record has no time. As
 * `Due::recorded` in Rust. */
export const recordedAs = (due: Due, date: string): Due => (byClock(due) ? { date } : movedOn(due, date));

/** Where `start` goes as `due` is due as `next`: as far before it (`nextStart`), by the clock to the minute. As `Due::start_then` in
 * Rust. */
export const startThen = (due: Due, start: Moment, next: Due): Moment =>
  byClock(due) ? movedAlong(start, due, next) : { date: nextStart(due, start.date, start.time, next.date), time: start.time };

/** Whether a task due `due`, done at `now`, is done for good: it repeats, and this was the last time. */
export const lastTime = (due: Due, now: Moment) => due.repeat !== undefined && nextTime(due, now) === null;

const isBefore = (a: Moment, b: Moment) => a.date < b.date || (a.date === b.date && (a.time ?? "") < (b.time ?? ""));

/** As `due` is due next, this time skipped at `now`: never back, skipped early one counted from when it is done is counted from when
 * it is due. Null when that was the last time. As `Due::skipped` in Rust. */
export const skipTo = (due: Due, now: Moment): Due | null => nextTime(due, isBefore(now, due) ? due : now);

/** As a paused task due `due` is due taken up again at `now`, as `Due::resumed` in Rust (docs/design.md#暂停); null when it stays as
 * it is. */
export function resumeTo(due: Due, now: Moment): Due | null {
  const r = due.repeat;
  if (!r) return null;
  if (byClock(due)) return isBefore(due, now) ? nextTime(due, now) : null;
  if (due.date >= now.date) return null;
  const next = r.from === "due" ? nextDue(r, due.date, now.date) : now.date;
  return next !== null && !(r.until && next > r.until) ? movedTo(due, { date: next }) : null;
}

type Update = Extract<Op, { op: "task.update" }>;

/** The change having task `t`, due as `due`, due as `next`, the start moved on with it. */
function onTo(t: Task, due: Due, next: Due): Update {
  const start = t.start === null ? null : startThen(due, { date: t.start, time: t.start_time }, next);
  return { op: "task.update", id: t.id, due: next, ...(start && { start: start.date, ...(start.time !== t.start_time && { start_time: start.time }) }) };
}

/** The change taking repeating task `t` up again `now`, its due date past: that, and the start with it, moved on from
 * now (docs/design.md#暂停); null when it stays as it is. */
export function fromToday(t: Task, now: Moment): Update | null {
  const next = t.due && resumeTo(t.due, now);
  return t.due && next && onTo(t, t.due, next);
}

/** The change taking paused task `t` up again `now`. */
export const resumeOp = (t: Task, now: Moment): Update => ({ ...(fromToday(t, now) ?? { op: "task.update", id: t.id }), paused: false });

/** Whether a task can skip to its next time `now`: it repeats, is to do, and this isn't the last time. */
export const skippable = (t: Task, now: Moment) => t.done_at === null && t.due !== null && skipTo(t.due, now) !== null;

/** The change skipping task `t`'s time due now, `now`, the start moved on with it; none when that is its last time
 * (docs/design/repeat.md#重复). */
export function skipOp(t: Task, now: Moment): Update | null {
  const next = t.due && skipTo(t.due, now);
  return t.due && next && onTo(t, t.due, next);
}

/** The time a task is due now, should it repeat, as `Task::occurrence` in Rust has it. */
export const occurrence = (t: Task): Occurrence | undefined => (t.due?.repeat ? { due: t.due.date, completions: t.completions?.count ?? 0 } : undefined);

/** Whether `o`, a time of `t` as a list from before has it, is past, as `Task::past` in Rust has it: by the clock, only once it was done since. */
export function past(t: Task, o: Occurrence): boolean {
  const now = occurrence(t);
  return !!now && (now.completions !== o.completions || (now.due !== o.due && !byClock(t.due!)));
}

/** Whether `after`, `before` changed, is due another time of it, as `Task::turned` in Rust has it: repeating by the clock, maybe later the same day. */
export function turned(before: Task, after: Task): boolean {
  const [was, is] = [occurrence(before), occurrence(after)];
  const clocks = [before, after].map((t) => t.due && byClock(t.due) && t.due.time);
  return was?.due !== is?.due || was?.completions !== is?.completions || (clocks.every(Boolean) && clocks[0] !== clocks[1]);
}

/** The date `days` days after `date`, but no later than 9999-12-31: dates go no further. */
export function plus(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = utc(y, m, d + days);
  return t.getUTCFullYear() > 9999 ? "9999-12-31" : iso(t);
}

/** The moment `date` begins in UTC, to count days by alike in every time zone. */
function utcDay(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return utc(y, m, d).getTime();
}

/** How many days `date` is before `due`; below 0 for one after it. */
export const daysBefore = (date: string, due: string) => Math.round((utcDay(due) - utcDay(date)) / 864e5);

/** `date` moved as many days as `from` moved to `to`: a start date kept as far before its due date. */
export function shifted(date: string, from: string, to: string): string {
  return iso(new Date(utcDay(date) + utcDay(to) - utcDay(from)));
}

/** The first day from `date` on that `fits`; `date` itself when none is before 10000, as `Repeat::first_from`. */
function firstFitting(date: string, fits: (d: string) => boolean): string {
  for (let d = date; ; d = plus(d, 1)) {
    if (fits(d)) return d;
    if (d === "9999-12-31") return date;
  }
}

const isoWeekday = (date: string) => ((new Date(utcDay(date)).getUTCDay() + 6) % 7) + 1;

/** The first day from `date` on that a repeat on `days` falls on: days of the week, 1 for Monday, or of
 * the month, a month's last for those it lacks (docs/ui/dialogs.md). */
export function firstPicked(date: string, weekly: boolean, days: number[]): string {
  return firstFitting(date, (d) => {
    const [y, m, n] = d.split("-").map(Number);
    return weekly ? days.includes(isoWeekday(d)) : days.some((k) => Math.min(k, daysIn(y, m)) === n);
  });
}

/** The first day from `date` on that weeks in turn, `weeks`, fall on, the first of them the week of `first`. */
export function firstInTurn(date: string, first: string, weeks: number[][]): string {
  return firstFitting(date, (d) => weeks[turnOf(first, d, weeks.length)].includes(isoWeekday(d)));
}

/** Which of the days of its week of the month `date` is: the first to the fourth, or the last, -1, from the 29th. */
export const nthOf = (date: string) => (Number(date.slice(8)) >= 29 ? -1 : Math.floor((Number(date.slice(8)) - 1) / 7) + 1);

/** The first day from `date` on that is one of the `nth` (1–4, or -1 for the last) `days` of the week of its month. */
export function firstNth(date: string, nth: number[], days: number[]): string {
  return firstFitting(date, (d) => {
    const [y, m, n] = d.split("-").map(Number);
    return days.includes(isoWeekday(d)) && ((nth.includes(-1) && n + 7 > daysIn(y, m)) || nth.includes(Math.floor((n - 1) / 7) + 1));
  });
}

/** `weeks` from the `k`th of them on, round again. */
export const rotated = <T,>(weeks: T[], k: number) => weeks.map((_, i) => weeks[(i + k) % weeks.length]);

/** `weeks` made `n` of them: none in those added, and none when those left have no days. */
export function resized(weeks: number[][], n: number): number[][] | null {
  const kept = Array.from({ length: n }, (_, i) => weeks[i] ?? []);
  return kept.some((w) => w.length > 0) ? kept : null;
}

/** The first day from `date` on that a shift (轮班) of `every` days from `first` is on, `days` of each. */
export function firstOnShift(date: string, first: string, every: number, days: number[]): string {
  const n = daysBefore(first, date);
  const k = Array.from({ length: every }, (_, i) => i).find((i) => days.includes((((n + i) % every) + every) % every + 1))!;
  const d = plus(date, k);
  return daysBefore(date, d) === k ? d : date;
}

/** The days a weekly one picked go by, whatever their order, as a plugin may write them. */
const sameDays = (days: number[] | undefined, as: number[]) => !!days && [...new Set(days)].sort((a, b) => a - b).join() === as.join();

/** The name of a weekly repeat by the days off on the days that have one (docs/ui/dialogs.md): 每个法定工作日, 单休,
 * 休息日 and 大小周. */
function legalName(r: Repeat): string | null {
  if (!r.legal) return null;
  if (r.every === 1 && sameDays(r.days, WORKDAYS)) return tr("每个法定工作日");
  if (r.every === 1 && sameDays(r.days, SIX_DAYS)) return tr("单休");
  if (r.every === 1 && sameDays(r.days, WEEKEND)) return tr("休息日");
  const [a, b] = r.weeks ?? [];
  const alternate = r.every === 2 && ((sameDays(a, SIX_DAYS) && sameDays(b, WORKDAYS)) || (sameDays(a, WORKDAYS) && sameDays(b, SIX_DAYS)));
  return alternate ? tr("大小周") : null;
}

/** `每天`, `每 2 周`, `每 3 个月`, `每个工作日`, `每个法定工作日`, `单休（香港）`, `大小周`, `每周一、三、五，按调休`,
 * `4 天一轮的第 1、2 天`, `每 2 周的周二、四`, `每 2 周轮流：周一、三；周二、四` (from the week of `due`), `每月 1、15 号`,
 * `每月 15 号、最后一天`, `每月最后一个周五`, `每年五月的第二个周日`, `每年`; by the lunar calendar `农历每月初一、十五`,
 * `每年农历八月十五`, its month that of the task `due`. As the command line has them too. */
export function repeatLabel(r: Repeat, due: string): string {
  const region = r.legal ? (r.region ?? "CN") : null;
  const name = legalName(r);
  if (name) return region === "CN" ? name : tr("{{v1}}（{{v2}}）", { v1: name, v2: regionName(region!) });
  const label = periodLabel(r, due);
  if (!region) return label;
  return region === "CN" ? tr("{{repeat}}，按调休", { repeat: label }) : tr("{{repeat}}，按调休（{{region}}）", { repeat: label, region: regionName(region) });
}

/** The Monday of `date`'s week. */
export const mondayOf = (date: string) => plus(date, -((new Date(utcDay(date)).getUTCDay() + 6) % 7));

/** Which of the weeks in turn from the week of `first`, `every` of them, `date` is in. */
export const turnOf = (first: string, date: string, every: number) => ((Math.floor(daysBefore(mondayOf(first), mondayOf(date)) / 7) % every) + every) % every;

const weekdayNames = (days: number[]) => [...days].sort((a, b) => a - b).map((d) => nthWeekday(d - 1)).join(tr("、"));

/** Which weeks of a month, -1 the last. */
function nthNames(nth: number[]) {
  const words = [tr("第一"), tr("第二"), tr("第三"), tr("第四"), tr("最后一")];
  return [1, 2, 3, 4, -1].filter((n) => nth.includes(n)).map((n) => words[n === -1 ? 4 : n - 1]).join(tr("、"));
}

/** Which days of the month a repeat goes by: `1、15 号`, `15 号、最后一天`, `最后一个周五`, `农历初一、十五`. */
export function monthDays({ days, nth, lunar }: { days: number[]; nth: number[] | null; lunar: boolean }): string {
  if (lunar) return tr("农历{{days}}", { days: days.map(dayName).join(tr("、")) });
  if (nth) return tr("{{nths}}个周{{days}}", { nths: nthNames(nth), days: weekdayNames(days) });
  // The 31st is the last day of every month.
  const dated = days.filter((d) => d !== 31).join(tr("、"));
  if (!dated) return tr("最后一天");
  return days.includes(31) ? tr("{{days}} 号、最后一天", { days: dated }) : tr("{{days}} 号", { days: dated });
}

/** `repeatLabel` but for the days off and the names by them. */
export function periodLabel(r: Repeat, due: string): string {
  if (r.days && r.lunar) {
    const days = r.days.map(dayName).join(tr("、"));
    // Picked past the table in the editor, which says so before it is saved.
    const l = lunarDate(due);
    const month = l ? monthName(l.month) : "";
    if (r.every === 1) return tr("农历每月{{days}}", { days });
    if (r.every === 12) return tr("每年农历{{month}}{{days}}", { month, days });
    return r.every % 12 === 0 ? tr("每 {{count}} 年的农历{{month}}{{days}}", { count: r.every / 12, month, days }) : tr("农历每 {{count}} 个月的{{days}}", { count: r.every, days });
  }
  if (r.weeks) {
    const at = turnOf(r.cycle_from!, due, r.every);
    const weeks = r.weeks.map((_, w) => r.weeks![(at + w) % r.every]).map((days) => (days.length ? tr("周{{names}}", { names: weekdayNames(days) }) : tr("无")));
    return tr("每 {{count}} 周轮流：{{weeks}}", { count: r.every, weeks: weeks.join(tr("；")) });
  }
  if (r.nth) {
    const nths = nthNames(r.nth);
    const days = weekdayNames(r.days!);
    const month = monthOfYear(Number(due.slice(5, 7)));
    if (r.every === 1) return tr("每月{{nths}}个周{{days}}", { nths, days });
    if (r.every === 12) return tr("每年{{month}}的{{nths}}个周{{days}}", { month, nths, days });
    return r.every % 12 === 0
      ? tr("每 {{count}} 年{{month}}的{{nths}}个周{{days}}", { count: r.every / 12, month, nths, days })
      : tr("每 {{count}} 个月的{{nths}}个周{{days}}", { count: r.every, nths, days });
  }
  if (r.cycle_from) return tr("{{count}} 天一轮的第 {{days}} 天", { count: r.every, days: r.days!.join(tr("、")) });
  if (r.days && r.unit === "week") {
    if (r.every === 1 && sameDays(r.days, WORKDAYS)) return tr("每个工作日");
    return r.every > 1 ? tr("每 {{count}} 周的周{{names}}", { count: r.every, names: weekdayNames(r.days) }) : tr("每周{{names}}", { names: weekdayNames(r.days) });
  }
  if (r.days) {
    // The 31st is the last day of every month.
    const [days, last] = [r.days.filter((d) => d !== 31).join(tr("、")), r.days.includes(31)];
    const count = r.every;
    if (count > 1) {
      if (!days) return tr("每 {{count}} 个月的最后一天", { count });
      return last ? tr("每 {{count}} 个月的 {{days}} 号、最后一天", { count, days }) : tr("每 {{count}} 个月的 {{days}} 号", { count, days });
    }
    if (!days) return tr("每月最后一天");
    return last ? tr("每月 {{days}} 号、最后一天", { days }) : tr("每月 {{days}} 号", { days });
  }
  if (r.unit === "month" && r.every % 12 === 0) return r.every === 12 ? tr("每年") : tr("每 {{count}} 年", { count: r.every / 12 });
  const count = r.every;
  if (r.unit === "minute") return tr("每 {{count}} 分钟", { count });
  if (r.unit === "hour") return count > 1 ? tr("每 {{count}} 小时", { count }) : tr("每小时");
  if (r.unit === "day") return count > 1 ? tr("每 {{count}} 天", { count }) : tr("每天");
  if (r.unit === "week") return count > 1 ? tr("每 {{count}} 周", { count }) : tr("每周");
  return count > 1 ? tr("每 {{count}} 个月", { count }) : tr("每月");
}

/** `每天，到12月19日`: how a task due `due` repeats, and until when if it ends. */
export const repeatText = (r: Repeat, due: string, now: Date) =>
  r.until ? tr("{{repeat}}，到{{until}}", { repeat: repeatLabel(r, due), until: formatDue({ date: r.until }, now) }) : repeatLabel(r, due);

/** Whether two repeats go by the same rule, wherever this time was moved. */
export const sameRule = (a: Repeat | undefined, b: Repeat | undefined) => same(a && { ...a, moved_from: undefined }, b && { ...b, moved_from: undefined });
