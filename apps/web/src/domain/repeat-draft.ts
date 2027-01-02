// How a task repeats as the dialog of its dates sets it (docs/ui/dialogs.md), apart from what that draws: each change
// gives the draft anew, the due date moved to the first day the rule falls on.

import type { Due } from "../api/types/Due";
import type { Region } from "../api/types/Region";
import type { Repeat } from "../api/types/Repeat";
import type { RepeatFrom } from "../api/types/RepeatFrom";
import type { RepeatUnit } from "../api/types/RepeatUnit";
import { tr } from "../i18n";
import { day } from "./dates";
import { type LunarDate, lunarDate } from "./lunar";
import { SIX_DAYS, WEEKEND, WORKDAYS, firstInTurn, firstNth, firstOnShift, firstPicked, minutesApart, mondayOf, nthOf, plus, repeatLabel, resized, rotated, sameRule, turnOf, usual } from "./repeat";

export interface RepeatDraft {
  /** The day picked on the calendar, or the due date as it was: the first day of a rule is looked for from here, not
   * from where an earlier rule moved the due date. */
  anchor: string;
  /** The due date. */
  date: string;
  /** One of the units of days, every one of them; a year, every 12 months; or every so many of a unit, a year 12 months. */
  kind: Exclude<RepeatUnit, "minute" | "hour"> | "year" | "custom" | "off";
  every: number;
  unit: RepeatUnit | "year";
  from: RepeatFrom;
  /** A weekly repeat's days of the week; a monthly one's of the month, or with `nth` of the week; a shift's of its cycle;
   * null for a plain one, on the due date's day whichever it is moved to. One by the lunar calendar has them always, by
   * default the due date's lunar day. */
  days: number[] | null;
  /** Every 2–4 weeks on days of each in turn, this week's first; null while just the due date's week has days. */
  weeks: number[][] | null;
  /** The weeks of the month for `days`, 1–4 or -1 for the last. */
  nth: number[] | null;
  lunar: boolean;
  /** By the days off of a region (按调休): the one the task has, or once it is turned on, the settings'
   * (docs/design/repeat.md#其他地区). */
  legal: Region | null;
  /** 轮班: every so many days from a day 1, once days other than it have been picked; till then just every so many days,
   * by the due date. */
  cycleFrom: string | null;
  /** The last day it falls on, or none: on and on. */
  until: string | null;
}

/** What the menu of repeats has ticked: `days` for days picked, named by them. */
export type RepeatMenu = RepeatDraft["kind"] | "workdays" | "days";

/** Those of 轮班: every so many days with a day of its own to pick for each. */
const cycles = (n: number) => n >= 2 && n <= 31;
const weekday = (date: string) => ((day(date).getDay() + 6) % 7) + 1;
/** The day of the month a plain repeat goes by from `date`: from a month's last day the last of each, the 31st (`nextDue`). */
const monthday = (date: string) => (day(plus(date, 1)).getDate() === 1 ? 31 : day(date).getDate());

/** The draft of repeat `was`, none for a task that doesn't, due on `date`. */
export function repeatDraft(was: Repeat | undefined, date: string, today: string): RepeatDraft {
  const plain = { anchor: date, date, every: 2, unit: "day", from: "due", days: null, weeks: null, nth: null, lunar: false, legal: null, cycleFrom: null, until: null } as const;
  if (!was) return { ...plain, kind: "off" };
  const { every, unit, days = null, weeks, nth = null, lunar = false } = was;
  const yearly = every === 12 && unit === "month" && (!days || lunar || !!nth);
  const kind = unit === "minute" || unit === "hour" ? "custom" : every === 1 && !was.cycle_from ? unit : yearly ? "year" : "custom";
  const inYears = kind === "custom" && unit === "month" && every % 12 === 0;
  return {
    ...plain,
    kind,
    every: inYears ? every / 12 : every,
    unit: inYears ? "year" : unit,
    from: was.from,
    days,
    weeks: weeks ? rotated(weeks, turnOf(was.cycle_from!, today, every)) : null,
    nth,
    lunar,
    legal: was.legal ? (was.region ?? "CN") : null,
    cycleFrom: was.cycle_from && unit === "day" ? was.cycle_from : null,
    until: was.until ?? null,
  };
}

/** How many minutes apart draft `d` is by the clock (`minutesApart`); null for one by days or none. */
export const clockOf = (d: RepeatDraft): number | null => (d.kind === "custom" && d.unit !== "year" ? minutesApart({ every: d.every, unit: d.unit }) : null);

/** What a draft comes to: the repeat to save, none for no repeat, and what the dialog shows of it. */
export interface Rule {
  repeat: Repeat | null;
  menu: RepeatMenu;
  /** The rule by the days picked, as the menu names it. */
  named: string | null;
  /** Which settings it has: by the week, by the month, or a day of a cycle for each of `n`. */
  by: "week" | "month" | "cycle" | null;
  /** Every `n` days, weeks or months. */
  n: number;
  /** The days picked, or the due date's while there are none. */
  days: number[];
  /** The days of each of the 2–4 weeks in turn, this week's first; null for a rule not by those. */
  weeks: number[][] | null;
  /** The first day of a shift's cycle, once days of it have been picked. */
  cycleFrom: string | null;
  /** The due date's, in the years the lunar calendar is known for. */
  lunarDay: LunarDate | undefined;
}

/** What draft `d` of a task due as `was` comes to on `today`. */
export function ruleOf(d: RepeatDraft, was: Due | null, today: string): Rule {
  const { kind, date, weeks } = d;
  const on = kind === "custom" ? d.unit : kind;
  const monthly = on === "month" || on === "year";
  const n = kind === "custom" ? (d.unit === "year" ? d.every * 12 : d.every) : kind === "year" ? 12 : 1;
  const inTurn = on === "week" && n >= 2 && n <= 4;
  const cyclic = on === "day" && cycles(n);
  const lunarDay = lunarDate(date);
  const dayOf = (date: string) => (d.lunar ? (lunarDate(date)?.day ?? 1) : on === "week" || d.nth ? weekday(date) : on === "day" ? 1 : monthday(date));
  // Days in weeks other than the due date's go by the weeks from this one; those of its week alone, every so many
  // weeks from it, as any days of the week do.
  const monday = mondayOf(today);
  const dueWeek = turnOf(monday, date, n);
  const turns = inTurn && weeks?.some((w, i) => i !== dueWeek && w.length > 0) ? weeks : null;
  const region = on === "week" ? d.legal : null;
  const picked = ((): number[] | null => {
    if (d.lunar) return d.days ?? [dayOf(date)];
    if (cyclic) return d.cycleFrom ? d.days : null;
    if (on === "week") return turns ? null : ((inTurn && weeks ? weeks[dueWeek] : d.days) ?? (region ? [dayOf(date)] : null));
    return monthly ? (d.days ?? (d.nth && [dayOf(date)])) : null;
  })();
  // The task's own first week of the turn while it turns as before, for the same rule to stay the same.
  const first = was?.repeat?.weeks && was.repeat.every === n ? was.repeat.cycle_from! : monday;
  const repeat: Repeat | null =
    on === "off"
      ? null
      : {
          every: n,
          unit: on === "year" ? "month" : on,
          from: clockOf(d) === null ? d.from : "done",
          ...(picked && { days: picked }),
          ...(turns && { weeks: rotated(turns, (n - turnOf(first, today, n)) % n), cycle_from: first }),
          ...(monthly && d.nth && !d.lunar && { nth: d.nth }),
          ...(d.lunar && { lunar: true }),
          ...(region && { legal: true, ...(region !== "CN" && { region }) }),
          ...(cyclic && picked && { cycle_from: d.cycleFrom ?? d.anchor }),
          ...(d.until && { until: d.until }),
        };
  // The day the repeat goes by: the one this time was moved from, while the date and the rule are as they were.
  const ruled = was?.repeat && repeat && date === was.date && sameRule(repeat, was.repeat) ? usual(was) : date;
  // Days picked, by days off or not, are a menu item of their own, named by them as 每个工作日 is: picking any other
  // item is then a change, all the menu reports, and starts over without them.
  const workdays = kind === "week" && !region && repeat?.days?.join() === WORKDAYS.join();
  const named = repeat && (repeat.days || repeat.weeks || repeat.legal) && !workdays ? repeatLabel(repeat, ruled) : null;
  return {
    repeat,
    menu: workdays ? "workdays" : named ? "days" : kind,
    named,
    by: cyclic ? "cycle" : on === "week" ? "week" : monthly ? "month" : null,
    n,
    days: d.days ?? [dayOf(ruled)],
    weeks: inTurn ? (weeks ?? Array.from({ length: n }, (_, w) => (w === dueWeek ? (d.days ?? [dayOf(date)]) : []))) : null,
    cycleFrom: cyclic && picked ? (d.cycleFrom ?? d.anchor) : null,
    lunarDay,
  };
}

/** On day `date`, picked on the calendar: the rule stays. */
export const onDay = (d: RepeatDraft, date: string): RepeatDraft => ({ ...d, anchor: date, date });

/** On `days` of the week (`weekly`) or of the month. */
export const onDays = (d: RepeatDraft, days: number[], weekly: boolean): RepeatDraft => ({ ...d, days, date: firstPicked(d.anchor, weekly, days) });

/** On days of each of `weeks` in turn, the first the week of `today`. */
export const inTurns = (d: RepeatDraft, weeks: number[][], today: string): RepeatDraft => ({ ...d, weeks, date: firstInTurn(d.anchor, mondayOf(today), weeks) });

/** On `days` of a cycle of `every` days from `first`. */
export const onShift = (d: RepeatDraft, days: number[], every: number, first = d.cycleFrom ?? d.anchor): RepeatDraft => ({ ...d, days, every, cycleFrom: first, date: firstOnShift(d.anchor, first, every, days) });

/** On `days` of the week, the `nth` of the month. */
export const onNth = (d: RepeatDraft, nth = [nthOf(d.anchor)], days = [weekday(d.anchor)]): RepeatDraft => ({ ...d, nth, days, date: firstNth(d.anchor, nth, days) });

/** By the day of the month the due date is on, by the lunar calendar or not. */
export const onMonthday = (d: RepeatDraft, lunar: boolean): RepeatDraft => ({ ...d, lunar, days: null, nth: null, date: d.anchor });

/** Starting over on a rule of the menu or 常用: no days, weeks, nths or lunar days of the one before, nor its days off. */
const afresh = (d: RepeatDraft, kind: RepeatDraft["kind"]): RepeatDraft => ({ ...d, kind, days: null, weeks: null, nth: null, lunar: false, legal: null, cycleFrom: null, date: d.anchor });

/** The rule `menu` of the menu. */
export const byMenu = (d: RepeatDraft, menu: Exclude<RepeatMenu, "days">): RepeatDraft => (menu === "workdays" ? onDays(afresh(d, "week"), WORKDAYS, true) : afresh(d, menu));

/** The fewest minutes apart one may be. */
export const MIN_MINUTES = 10;

/** Every so many of `unit`. */
export const byUnit = (d: RepeatDraft, unit: RepeatDraft["unit"]): RepeatDraft => ({
  ...afresh(d, "custom"),
  unit,
  ...(unit === "year" && { every: Math.min(d.every, 30) }),
  ...(unit === "minute" && d.every < MIN_MINUTES && { every: 30 }),
});

/** Every `every` of its unit, what was picked going with what is left of it. */
export function byEvery(d: RepeatDraft, every: number, today: string): RepeatDraft {
  const weeks = d.weeks && resized(d.weeks, every);
  const to = { ...d, every, weeks };
  // A shift's days past its new cycle go; none left, its first. No longer a shift, the day picked.
  if (d.unit === "day" && d.days) {
    const kept = d.days.filter((day) => day <= every);
    return cycles(every) ? onShift(to, kept.length ? kept : [1], every) : { ...to, date: d.anchor };
  }
  if (weeks && every >= 2 && every <= 4) return inTurns(to, weeks, today);
  // Weeks in turn no longer in force: the due date goes by the days left, from the day picked.
  return d.weeks ? { ...to, date: d.days ? firstPicked(d.anchor, true, d.days) : d.anchor } : to;
}

type Preset = [string, (d: RepeatDraft) => RepeatDraft];

/** The rules of 常用: those by the days off of `region` where there is one. */
export function presets(region: Region | null, today: string): Preset[] {
  const others: Preset[] = [[tr("做二休二"), (d) => onShift({ ...afresh(d, "custom"), unit: "day" }, [1, 2], 4)]];
  if (!region) return others;
  const weekly = (d: RepeatDraft, every: number): RepeatDraft => ({ ...afresh(d, "custom"), unit: "week", every, legal: region });
  return [
    [tr("法定工作日"), (d) => onDays(weekly(d, 1), WORKDAYS, true)],
    [tr("单休"), (d) => onDays(weekly(d, 1), SIX_DAYS, true)],
    [tr("大小周"), (d) => inTurns(weekly(d, 2), [SIX_DAYS, WORKDAYS], today)],
    [tr("休息日"), (d) => onDays(weekly(d, 1), WEEKEND, true)],
    ...others,
  ];
}
