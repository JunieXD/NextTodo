// A task's dates and reminders as their dialog sets them (docs/ui/dialogs.md), apart from what that draws: each change
// gives the draft anew, with what follows it.

import type { DueAfter } from "../api/types/DueAfter";
import type { Remind } from "../api/types/Remind";
import type { RemindAt } from "../api/types/RemindAt";
import type { Repeat } from "../api/types/Repeat";
import type { Task } from "../api/types/Task";
import { tr } from "../i18n";
import type { TaskFields } from "./apply";
import { dueAfterOn } from "./apply/check";
import { same } from "./data";
import { type Moment, follow, inOrder, isoDate, minutesOf, startInOrder, timeAt } from "./dates";
import { lunarDate } from "./lunar";
import type { Timing } from "./reminders";
import { type RepeatDraft, clockOf, onDay, repeatDraft } from "./repeat-draft";
import { daysBefore, momentAfter, plus } from "./repeat";

/** The sides of the dialog: the due date, the start of the span, and when it can be done from. */
export type DatesTab = "due" | "from" | "start";

/** The task whose dates are set: as it is, or as it is being added. */
export type Dated = Timing & Pick<Task, "unlocked_on">;

/** The default reminders of each kind, by whether what they go by has a time. */
type Given = Record<DatesTab, (timed: boolean) => Remind[]>;

/** A side: whether it is set, and at which time, "" for none. */
interface Side {
  on: boolean;
  time: string;
}

export interface DatesDraft {
  given: Given;
  /** The due date: on the day the repeat has it, or `after`, so many `days` once the prerequisites are done
   * (docs/design/dates.md#前置完成后的截止). */
  due: Side & { after: boolean; days: number };
  repeat: RepeatDraft;
  /** When it is due as repeating by the clock had it be, on `day` with no time before: while it is, it goes along with the rule. */
  clocked: (Required<Moment> & { day: string }) | null;
  /** The start of the span, `days` before the due date, moving with it (docs/design/dates.md#时段). */
  from: Side & { days: number };
  /** The due date as picking the start left it, with how the two were `set` before and how long the span is to stay: while it is
   * there, not picked itself, the next start picked goes by that, not by those tried on the way. */
  picked: { due: DueAt; set: { due: DueAt; from: StartAt }; long: number } | null;
  /** When it can be done from: a day, whatever becomes of the due date; `back`, picked by how long before that
   * (docs/design/dates.md#可做时间). */
  start: Side & { date: string; back: boolean };
  /** The task's reminders of each kind. */
  reminders: Record<DatesTab, Remind[]> & { at: RemindAt[] };
}

/** The due date and its time, "" for none, with the day its repeat is counted from. */
type DueAt = Pick<RepeatDraft, "anchor" | "date"> & Pick<Side, "time">;

/** The start of the span, its time "" for none. */
type StartAt = Pick<DueAt, "date" | "time">;

/** The longest a start is counted back from the due date. */
export const MAX_AHEAD = 365;

/** Where a start set anew is, as days before the due date and the time: an hour before a due `time`, the day
 * before a due date without one. */
function freshFrom(time: string): { days: number; time: string } {
  if (!time) return { days: 1, time: "" };
  const m = minutesOf(time) - 60;
  return m < 0 ? { days: 1, time: timeAt(m + 1440) } : { days: 0, time: timeAt(m) };
}

/** `t`'s dates to set, `adding` it from a calendar's day and time: the side `opened` on, not set, is set as it opens. */
export function datesDraft(t: Dated, opened: DatesTab, adding: { day?: string; time?: string } | undefined, given: Given, now: Date): DatesDraft {
  const today = isoDate(now);
  const timing = t.due_after ?? t.due;
  const due = t.due_after ? null : t.due;
  // The calendar's time only while it has no due: one set without a time keeps none.
  const time = timing ? (timing.time ?? "") : (adding?.time ?? "");
  const later = t.start && t.start > today ? t.start : today;
  // Counting back from the due date, as a repeating task's opens.
  const back = !!due?.repeat && (t.start !== null || opened === "start");
  const from = due?.from;
  const reminders = { due: timing?.reminders ?? [], from: from?.reminders ?? [], start: t.start_reminders ?? [], at: t.remind_at ?? [] };
  const d: DatesDraft = {
    given,
    due: { on: timing !== null, time, after: !!t.due_after, days: t.due_after?.days ?? 7 },
    repeat: repeatDraft(t.due?.repeat, t.due?.date ?? adding?.day ?? later, today),
    clocked: null,
    from: from ? { on: true, days: daysBefore(from.date, due.date), time: from.time ?? "" } : { on: false, days: freshFrom(time).days, time: "" },
    picked: null,
    start: { on: t.start !== null, date: t.start ?? (due && (back || due.date < today) ? due.date : today), time: t.start_time ?? "", back },
    reminders,
  };
  if (d[opened].on) return d;
  if (opened === "due") return withDue(d, time);
  if (opened === "start") return withStart(d, "");
  return due ? withFrom(d, freshFrom(time).time) : d;
}

/** Side `side` set at `time`, "" for none, or not set, `null`: its reminders follow (docs/design/dates.md#提醒). */
function withSide(d: DatesDraft, side: DatesTab, time: string | null): DatesDraft {
  const { [side]: its, ...others } = d.reminders;
  const followed = follow(its, d[side].on ? !!d[side].time : null, time === null ? null : !!time, d.given[side], Object.values(others).flat().length);
  return {
    ...d,
    [side]: { ...d[side], on: time !== null, time: time ?? "" },
    reminders: { ...d.reminders, [side]: side === "start" ? startInOrder(followed) : inOrder(followed, time || undefined) },
  };
}

/** Due at `time`, "" for none, the start of the span following as docs/design/dates.md#时段 says: a time only changed, it
 * stays; one given, it starts at the same; taken away, one on the day goes, one before loses its own. By the clock, it has nothing to
 * repeat from without one. */
export function withDue(d: DatesDraft, time: string): DatesDraft {
  const repeat: RepeatDraft = time || clockOf(d.repeat) === null ? d.repeat : { ...d.repeat, kind: "off" };
  const to = withSide({ ...d, picked: null, repeat }, "due", time);
  return d.from.on && !!time !== !!d.due.time ? withSide(to, "from", time || d.from.days > 0 ? time : null) : to;
}

/** Repeating as `repeat`: by the clock with no time of day to go from, due so long from `now`, or on a day to come at the time it is now,
 * till it repeats another way. */
export function withRepeat(d: DatesDraft, repeat: RepeatDraft, now: Required<Moment>): DatesDraft {
  const clocked = d.clocked?.date === d.repeat.date && d.clocked.time === d.due.time ? d.clocked : null;
  const minutes = clockOf(repeat);
  if (minutes === null && clocked) return withDue({ ...d, repeat }, "");
  if (minutes === null || (d.due.time && !clocked)) return { ...d, repeat };
  const day = clocked?.day ?? repeat.date;
  const at = day > now.date ? { date: day, time: now.time } : momentAfter(now.date, now.time, minutes);
  return at ? { ...withDue({ ...d, repeat: onDay(repeat, at.date) }, at.time), clocked: { ...at, day } } : { ...d, repeat };
}

/** To be done from `time`. */
export const withStart = (d: DatesDraft, time: string) => withSide(d, "start", time);

/** Side `side` set, as it is or anew. */
const set = (d: DatesDraft, side: "due" | "start"): DatesDraft => (d[side].on ? d : side === "due" ? withDue(d, d.due.time) : withSide(d, side, d.start.time));

/** Due on `date`. */
export const dueOn = (d: DatesDraft, date: string): DatesDraft => set({ ...d, picked: null, repeat: onDay(d.repeat, date) }, "due");

/** Due so long `after` the prerequisites are done, or by the day. */
export const dueAfter = (d: DatesDraft, after: boolean): DatesDraft => set({ ...d, picked: null, due: { ...d.due, after }, start: { ...d.start, back: !after && d.start.back } }, "due");

/** Its span starting on the day or at the time picked, `to`: not before the due any more, that moves along, the span as long as it was
 * with what is picked as it was set, or as one set anew. */
function spanFrom(d: DatesDraft, to: Partial<StartAt>): DatesDraft {
  const minutes = (time: string) => (time ? minutesOf(time) : 0);
  const till = (from: StartAt, due: StartAt) => daysBefore(from.date, due.date) * 1440 + minutes(due.time) - minutes(from.time);
  const now: DueAt = { anchor: d.repeat.anchor, date: d.repeat.date, time: d.due.time };
  const startOf = ({ days, time }: { days: number; time: string }): StartAt => ({ date: plus(now.date, -days), time });
  const fresh = startOf(freshFrom(now.time));
  const was = d.from.on ? startOf(d.from) : fresh;
  const { set, long: kept } = d.picked && same(d.picked.due, now) ? d.picked : { set: { due: now, from: was }, long: till(fresh, now) };
  const before = till({ ...was, ...(to.date === undefined ? { time: set.from.time } : to.time === undefined ? { date: set.from.date } : set.from) }, set.due);
  const long = before > 0 ? before : kept;
  const from = { ...was, ...to };
  const end = minutes(from.time) + long;
  const on = plus(from.date, Math.floor(end / 1440));
  const due = till(from, set.due) > 0 ? set.due : { anchor: on, date: on, time: now.time && timeAt(end % 1440) };
  const moved = { ...d, picked: { due, set, long }, from: { ...d.from, days: daysBefore(from.date, due.date) }, repeat: { ...d.repeat, anchor: due.anchor, date: due.date } };
  const spanned = withSide(moved, "from", from.time);
  return due.time === now.time ? spanned : withSide(spanned, "due", due.time);
}

/** Its span starting on `date`. */
export const fromOn = (d: DatesDraft, date: string) => spanFrom(d, { date });

/** Its span starting at `time`. */
export const withFrom = (d: DatesDraft, time: string) => spanFrom(d, { time });

/** Its span starting at `time` on the day it is due, or with none, "", no span: set beside the time it is due. */
export const withFromThatDay = (d: DatesDraft, time: string) =>
  !time ? withSide({ ...d, picked: null }, "from", null) : spanFrom(d, d.from.on && d.from.days === 0 ? { time } : { date: d.repeat.date, time });

/** Where a span set on the day it is due starts first: an hour before, or as that day does. */
export const freshThatDay = (d: DatesDraft) => (d.due.time < "01:00" ? "00:00" : freshFrom(d.due.time).time);

/** To be done from `date`, picked as a day. */
export const startOn = (d: DatesDraft, date: string): DatesDraft => set({ ...d, start: { ...d.start, date, back: false } }, "start");

/** The due date set, on a day: the start of the span is before it, when it can be done from is not after it, and may
 * count back from it. */
export const bound = (d: DatesDraft): string | null => (d.due.on && !d.due.after ? d.repeat.date : null);

/** The due date that when it can be done from counts back from: none for a day picked, nor after the due date or further
 * back than that goes. */
export function backFrom(d: DatesDraft): string | null {
  const due = bound(d);
  const ahead = due === null ? -1 : daysBefore(d.start.date, due);
  return d.start.back && ahead >= 0 && ahead <= MAX_AHEAD ? due : null;
}

/** When it can be done from counted back from the due date `due`, or a day picked: the same day, the other way; one not
 * set yet, the due date. */
export function startBack(d: DatesDraft, due: string, back: boolean): DatesDraft {
  const date = !back ? d.start.date : d.start.on ? plus(due, -Math.min(Math.max(daysBefore(d.start.date, due), 0), MAX_AHEAD)) : due;
  return set({ ...d, start: { ...d.start, date, back } }, "start");
}

/** Its span set, on a day: as the task has it. */
const spanOf = (d: DatesDraft) => (d.from.on && bound(d) !== null ? { date: plus(d.repeat.date, -d.from.days), ...(d.from.time && { time: d.from.time }), reminders: d.reminders.from } : null);

/** Whether it has a span, which one counting from its prerequisites hasn't. */
export const hasSpan = (d: DatesDraft) => spanOf(d) !== null;

/** Counting from the prerequisites' being done, `t`'s due date once they are. */
export const settledOn = (d: DatesDraft, t: Dated): string | null => (d.due.after && t.unlocked_on ? dueAfterOn(t.unlocked_on, d.start.on ? d.start.date : null, d.due.days) : null);

/** The dates as `t` would have them, for its reminders to go by. */
export function timingOf(d: DatesDraft, t: Dated): Timing {
  const timed = { ...(d.due.time && { time: d.due.time }), reminders: d.reminders.due };
  const span = spanOf(d);
  const date = d.due.after ? settledOn(d, t) : d.repeat.date;
  return {
    due: d.due.on && date ? { date, ...timed, ...(span && { from: span }) } : null,
    ...(d.due.on && d.due.after && { due_after: { days: d.due.days, ...timed } }),
    start: d.start.on ? d.start.date : null,
    ...(d.start.on && d.start.time && { start_time: d.start.time }),
    start_reminders: d.reminders.start,
    remind_at: d.reminders.at,
  };
}

/** The reminders as `f` changes them, picked for `timingOf`. */
export const withReminders = (d: DatesDraft, f: TaskFields): DatesDraft => ({
  ...d,
  reminders: {
    due: f.due !== undefined ? (f.due?.reminders ?? []) : f.due_after !== undefined ? (f.due_after?.reminders ?? []) : d.reminders.due,
    from: f.due !== undefined ? (f.due?.from?.reminders ?? []) : d.reminders.from,
    start: f.start_reminders ?? d.reminders.start,
    at: f.remind_at ?? d.reminders.at,
  },
});

/** Without side `cleared`: the due date with the start of its span. */
export const without = (d: DatesDraft, cleared: DatesTab | undefined): DatesDraft => (cleared ? { ...d, [cleared]: { ...d[cleared], on: false } } : d);

/** What keeps the dates from being saved, and the side to say it on: the one open, `tab`, if it is of two. */
export function problemOf(d: DatesDraft, repeat: Repeat | null, tab: DatesTab): [DatesTab, string] | null {
  const { due, from, start } = d;
  const { date } = d.repeat;
  if (due.on && !due.after && repeat?.until && repeat.until < date) return ["due", tr("重复到不能早于截止")];
  if (due.on && !due.after && d.repeat.lunar && !lunarDate(date)) return ["due", tr("按农历重复的截止日期应在 1900 年 1 月 31 日到 2101 年 1 月 28 日之间")];
  if (hasSpan(d) && from.days === 0 && from.time >= due.time) return tab === "due" ? ["due", tr("截止不能早于开始")] : ["from", tr("开始要早于截止")];
  // When it can be done from after the due date: on a later day, or the same at a later time.
  const by = bound(d);
  const sameDay = due.after ? due.days === 0 : date === start.date;
  if (due.on && start.on && ((by !== null && start.date > by) || (sameDay && due.time && start.time && start.time > due.time))) {
    return tab === "due" ? ["due", tr("截止不能早于可做时间")] : ["start", tr("可做时间不能晚于截止")];
  }
  return null;
}

/** As the dialog writes a due: with no reminders, no list of them. */
function listless<T extends { reminders?: Remind[] }>(d: T | null | undefined) {
  if (!d?.reminders || d.reminders.length) return d;
  const { reminders: _, ...rest } = d;
  return rest;
}

const listed = (reminders: Remind[]) => reminders.length > 0 && { reminders };

/** What the dates save of `t`, repeating as `repeat`: what changed; `adding`, the due always, for the draft of the add
 * box to keep what the dialog showed. */
export function fieldsOf(d: DatesDraft, repeat: Repeat | null, t: Dated, adding: boolean): TaskFields {
  const fields: TaskFields = {};
  const { due, start, reminders } = d;
  const timed = { ...(due.time && { time: due.time }), ...listed(inOrder(reminders.due, due.time || undefined)) };
  if (!due.on) {
    if (t.due_after ?? t.due) fields.due = null;
  } else if (due.after) {
    const to: DueAfter = { days: due.days, ...timed };
    if (adding || !same(to, listless(t.due_after))) fields.due_after = to;
  } else {
    const span = spanOf(d);
    const from = span && { date: span.date, ...(span.time && { time: span.time }), ...listed(inOrder(span.reminders, span.time)) };
    const to = { date: d.repeat.date, ...timed, ...(repeat && { repeat }), ...(from && { from }) };
    if (adding || t.due_after || !same(to, listless(t.due))) fields.due = to;
  }
  if (!start.on) {
    if (t.start) fields.start = null;
  } else {
    if (start.date !== t.start) fields.start = start.date;
    if (start.time !== (t.start_time ?? "")) fields.start_time = start.time || null;
    const by = startInOrder(reminders.start);
    if (!same(by, t.start_reminders ?? [])) fields.start_reminders = by;
  }
  if (!same(reminders.at, t.remind_at ?? [])) fields.remind_at = reminders.at;
  return fields;
}

/** What the dialog sets of `t`, to be compared. */
export const settable = (t: Timing) => [listless(t.due) ?? null, listless(t.due_after) ?? null, t.start, t.start_time ?? null, t.start_reminders ?? [], t.remind_at ?? []];
