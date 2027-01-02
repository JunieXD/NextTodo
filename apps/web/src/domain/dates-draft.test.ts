import { expect, test } from "vitest";
import type { Remind } from "../api/types/Remind";
import {
  type Dated,
  type DatesTab,
  backFrom,
  datesDraft,
  dueAfter,
  dueOn,
  fieldsOf,
  freshThatDay,
  fromOn,
  problemOf,
  startBack,
  startOn,
  withDue,
  withFrom,
  withFromThatDay,
  withRepeat,
  withStart,
  without,
} from "./dates-draft";
import { byEvery, byMenu, byUnit, inTurns, onDays, onNth, onShift, presets, repeatDraft, ruleOf } from "./repeat-draft";

const NOW = new Date(2026, 11, 25, 10); // A Friday
const TODAY = "2026-12-25";
const given = { due: (timed: boolean): Remind[] => (timed ? [{ before: 30 }] : [{ days: 0, time: "09:00" }]), from: (): Remind[] => [{ before: 10 }], start: (): Remind[] => [] };
const none: Dated = { due: null, start: null };
const open = (t: Partial<Dated>, tab: DatesTab = "due", adding?: { day?: string; time?: string }) => datesDraft({ ...none, ...t }, tab, adding, given, NOW);
const rule = (was: Parameters<typeof repeatDraft>[0], date = TODAY) => repeatDraft(was, date, TODAY);
const repeat = (d: ReturnType<typeof rule>) => ruleOf(d, null, TODAY).repeat;

test("the side opened on is set with its default reminders, and saved as it shows", () => {
  expect(fieldsOf(open({}), null, none, false)).toEqual({ due: { date: TODAY, reminders: [{ days: 0, time: "09:00" }] } });
  expect(fieldsOf(open({}, "due", { day: "2026-12-31", time: "15:00" }), null, none, true)).toEqual({ due: { date: "2026-12-31", time: "15:00", reminders: [{ before: 30 }] } });
  expect(fieldsOf(open({}, "start"), null, none, false)).toEqual({ start: TODAY });
});

test("nothing changed, nothing saved", () => {
  const t: Dated = { due: { date: "2026-12-28", time: "18:00", reminders: [{ before: 5 }], from: { date: "2026-12-28", time: "17:00" } }, start: "2026-12-26", start_time: "08:00", remind_at: [{ date: "2026-12-27", time: "09:00" }] };
  for (const tab of ["due", "from", "start"] as const) expect(fieldsOf(open(t, tab), null, t, false)).toEqual({});
});

// docs/design/dates.md#时段
test("the start of the span moves with the due date, and follows its time", () => {
  const t: Dated = { due: { date: "2026-12-28", time: "15:00", from: { date: "2026-12-28", time: "14:00" } }, start: null };
  const saved = (d: ReturnType<typeof open>) => fieldsOf(d, null, t, false).due;
  expect(saved(dueOn(open(t), "2026-12-30"))).toMatchObject({ date: "2026-12-30", from: { date: "2026-12-30", time: "14:00" } });
  // The due's time gone, one on the same day goes; one before stays, without its own.
  expect(saved(withDue(open(t), ""))).toEqual({ date: "2026-12-28" });
  expect(saved(withDue(fromOn(open(t), "2026-12-27"), ""))).toMatchObject({ from: { date: "2026-12-27" } });
  expect(saved(without(open(t), "from"))).toEqual({ date: "2026-12-28", time: "15:00" });
});

test("a start set beside the due's time is on its day, with its default reminders, and gone again with none", () => {
  const t: Partial<Dated> = { due: { date: "2026-12-28", time: "15:00", reminders: [] } };
  const saved = (d: ReturnType<typeof open>) => fieldsOf(d, null, { ...none, ...t }, false).due;
  expect(freshThatDay(open(t))).toBe("14:00");
  const set = withFromThatDay(open(t), "13:00");
  expect(saved(set)).toEqual({ date: "2026-12-28", time: "15:00", from: { date: "2026-12-28", time: "13:00", reminders: [{ before: 10 }] } });
  expect(saved(withFromThatDay(set, "13:30"))).toMatchObject({ time: "15:00", from: { time: "13:30" } });
  expect(saved(withFromThatDay(set, ""))).toBeUndefined();
  // Turned past the due and back, that goes along, an hour after, and back.
  const late = withFromThatDay(open(t), "16:00");
  expect(saved(late)).toMatchObject({ date: "2026-12-28", time: "17:00", from: { date: "2026-12-28", time: "16:00" } });
  expect(saved(withFromThatDay(late, "14:30"))).toMatchObject({ time: "15:00", from: { time: "14:30" } });
  // Due soon after midnight: from then, not the day before.
  const early: Partial<Dated> = { due: { date: "2026-12-28", time: "00:30" } };
  expect(freshThatDay(open(early))).toBe("00:00");
  expect(fieldsOf(withFromThatDay(open(early), "00:00"), null, { ...none, ...early }, false).due).toMatchObject({ date: "2026-12-28", time: "00:30", from: { date: "2026-12-28", time: "00:00" } });
});

// docs/ui/dialogs.md
test("a start at the due or after it takes the due along, the span as long as it was", () => {
  const span = (d: ReturnType<typeof open>, t: Partial<Dated>) => {
    const { due } = { ...t, ...fieldsOf(d, null, { ...none, ...t }, false) };
    return due && [due.from?.date, due.from?.time, due.date, due.time];
  };
  const timed: Partial<Dated> = { due: { date: "2026-12-28", time: "15:00", from: { date: "2026-12-28", time: "14:00" } } };
  expect(span(fromOn(open(timed), "2026-12-30"), timed)).toEqual(["2026-12-30", "14:00", "2026-12-30", "15:00"]);
  expect(span(withFrom(open(timed), "14:30"), timed)).toEqual(["2026-12-28", "14:30", "2026-12-28", "15:00"]);
  expect(span(withFrom(open(timed), "15:00"), timed)).toEqual(["2026-12-28", "15:00", "2026-12-28", "16:00"]);
  expect(span(withFrom(open(timed), "23:30"), timed)).toEqual(["2026-12-28", "23:30", "2026-12-29", "00:30"]);
  const days: Partial<Dated> = { due: { date: "2026-12-28", from: { date: "2026-12-26" } } };
  expect(span(fromOn(open(days), "2026-12-28"), days)).toEqual(["2026-12-28", undefined, "2026-12-30", undefined]);
  // Picking on, a day or a time, goes by the due as it was set, until that is set itself.
  const late = withFrom(fromOn(open(timed), "2026-12-30"), "14:30");
  expect(span(late, timed)).toEqual(["2026-12-30", "14:30", "2026-12-30", "15:30"]);
  expect(span(fromOn(late, "2026-12-28"), timed)).toEqual(["2026-12-28", "14:30", "2026-12-28", "15:00"]);
  expect(span(withFrom(fromOn(late, "2026-12-27"), "14:00"), timed)).toEqual(["2026-12-27", "14:00", "2026-12-28", "15:00"]);
  expect(span(fromOn(dueOn(late, "2026-12-31"), "2026-12-28"), timed)).toEqual(["2026-12-28", "14:30", "2026-12-31", "15:30"]);
  // As long as made before by the other of the two, not by one tried of the same.
  const night: Partial<Dated> = { due: { date: "2026-12-27", time: "02:00", from: { date: "2026-12-26", time: "22:00" } } };
  const shorter = withFrom(withFrom(open(night), "01:00"), "23:30");
  expect(span(fromOn(fromOn(shorter, "2026-12-20"), "2026-12-27"), night)).toEqual(["2026-12-27", "23:30", "2026-12-28", "02:00"]);
  expect(span(withFrom(withFrom(fromOn(shorter, "2026-12-27"), "01:00"), "15:00"), night)).toEqual(["2026-12-27", "15:00", "2026-12-27", "17:30"]);
  // Set to where it was too.
  expect(span(fromOn(dueOn(dueOn(late, "2026-12-31"), "2026-12-30"), "2026-12-28"), timed)).toEqual(["2026-12-28", "14:30", "2026-12-30", "15:30"]);
  // Not set before, as long as one set anew: an hour, or a day.
  const [at, on]: Partial<Dated>[] = [{ due: { date: TODAY, time: "18:00" } }, { due: { date: TODAY } }];
  expect(span(fromOn(open(at), "2026-12-26"), at)).toEqual(["2026-12-26", "17:00", "2026-12-26", "18:00"]);
  expect(span(fromOn(open(on), TODAY), on)).toEqual([TODAY, undefined, "2026-12-26", undefined]);
});

test("what can't be saved is said on the side that is open", () => {
  const t: Dated = { due: { date: "2026-12-28", time: "15:00" }, start: null };
  const from = withDue(fromOn(open(t, "due"), "2026-12-28"), "14:00");
  expect(problemOf(from, null, "due")?.[0]).toBe("due");
  expect(problemOf(from, null, "start")?.[0]).toBe("from");
  const late = withStart(startOn(open(t), "2026-12-28"), "16:00");
  expect(problemOf(late, null, "due")?.[0]).toBe("due");
  expect(problemOf(late, null, "from")?.[0]).toBe("start");
  expect(problemOf(without(late, "due"), null, "due")).toBeNull();
});

// docs/design/dates.md#可做时间
test("counted back from the due date, when it can be done from is a day all the same", () => {
  const t: Dated = { due: { date: "2026-12-30" }, start: "2026-12-28" };
  const back = startBack(open(t, "start"), "2026-12-30", true);
  expect(backFrom(back)).toBe("2026-12-30");
  expect(fieldsOf(dueOn(back, "2027-01-05"), null, t, false)).toEqual({ due: { date: "2027-01-05" } });
  // Once the due counts from the prerequisites, there is nothing to count back from.
  expect(backFrom(dueAfter(back, true))).toBeNull();
});

test("a rule moves the due date to its first day, from the day picked rather than from where the last one moved it", () => {
  const friday = rule(undefined);
  const mondays = onDays(byMenu(friday, "week"), [1], true);
  expect([mondays.date, repeat(mondays)]).toEqual(["2026-12-28", { every: 1, unit: "week", from: "due", days: [1] }]);
  expect(onDays(mondays, [6], true).date).toBe("2026-12-26");
  expect(onNth(byMenu(friday, "month"), [1], [3]).date).toBe("2027-01-06");
  expect(byMenu(mondays, "off")).toMatchObject({ date: TODAY, days: null });
});

test("by the clock it is due so long from now, going along with the rule until picked itself, and not without a time", () => {
  const now = { date: TODAY, time: "22:00" };
  const every = (d: ReturnType<typeof open>, n: number) => withRepeat(d, byEvery(d.repeat, n, TODAY), now);
  const due = (d: ReturnType<typeof open>) => [d.repeat.date, d.due.time, ruleOf(d.repeat, null, TODAY).repeat];
  const opened = open({ due: { date: TODAY, reminders: [{ days: 0, time: "09:00" }] } });
  const hours = withRepeat(opened, byUnit(opened.repeat, "hour"), now);
  expect(due(hours)).toEqual(["2026-12-26", "00:00", { every: 2, unit: "hour", from: "done" }]);
  expect(hours.reminders.due).toEqual([{ before: 30 }]);
  expect(due(every(hours, 1))).toEqual([TODAY, "23:00", { every: 1, unit: "hour", from: "done" }]);
  const minutes = withRepeat(hours, byUnit(hours.repeat, "minute"), now);
  expect(due(minutes)).toEqual([TODAY, "22:30", { every: 30, unit: "minute", from: "done" }]);
  expect(due(every(withDue(minutes, "23:15"), 45))).toEqual([TODAY, "23:15", { every: 45, unit: "minute", from: "done" }]);
  expect(due(withRepeat(minutes, byMenu(minutes.repeat, "day"), now))).toEqual([TODAY, "", { every: 1, unit: "day", from: "due" }]);
  expect(due(withDue(minutes, ""))).toEqual([TODAY, "", null]);
  const later = dueOn(opened, "2026-12-30");
  expect(due(withRepeat(later, byUnit(later.repeat, "hour"), now)).slice(0, 2)).toEqual(["2026-12-30", "22:00"]);
});

test("weeks in turn go by this week, and fall back to plain days as they no longer take turns", () => {
  const big = inTurns({ ...byMenu(rule(undefined), "custom"), unit: "week", every: 2 }, [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5]], TODAY);
  expect(repeat(big)).toEqual({ every: 2, unit: "week", from: "due", weeks: [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5]], cycle_from: "2026-12-21" });
  expect(repeat(byEvery(big, 5, TODAY))).toEqual({ every: 5, unit: "week", from: "due" });
});

test("a shift loses the days past a shorter cycle", () => {
  const [, twoOn] = presets(null, TODAY).at(-1)!;
  const shift = twoOn(rule(undefined));
  expect(repeat(shift)).toEqual({ every: 4, unit: "day", from: "due", days: [1, 2], cycle_from: TODAY });
  expect(repeat(byEvery(onShift(shift, [3, 4], 4), 2, TODAY))).toMatchObject({ every: 2, days: [1] });
});

test("a plain month's rule goes by the due date's day, a month's last day by the last", () => {
  const days = (date: string) => ruleOf(byMenu(rule(undefined, date), "month"), null, TODAY).days;
  expect([days("2027-02-27"), days("2027-02-28"), days("2027-04-30"), days("2027-05-30")]).toEqual([[27], [31], [31], [30]]);
});

test("the menu names what the task has", () => {
  const menu = (was: Parameters<typeof repeatDraft>[0]) => ruleOf(rule(was), null, TODAY).menu;
  expect(menu({ every: 1, unit: "week", from: "due", days: [1, 2, 3, 4, 5] })).toBe("workdays");
  expect(menu({ every: 12, unit: "month", from: "due" })).toBe("year");
  expect(menu({ every: 1, unit: "month", from: "due", days: [15], lunar: true })).toBe("days");
  // Read and written back, a rule stays as it was.
  for (const was of [{ every: 24, unit: "month", from: "done" }, { every: 3, unit: "week", from: "due", weeks: [[1], [], [5]], cycle_from: "2026-12-07" }] as const) expect(ruleOf(rule(was as never), { date: TODAY, repeat: was as never }, TODAY).repeat).toEqual(was);
});
