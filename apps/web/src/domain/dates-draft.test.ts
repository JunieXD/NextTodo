import { expect, test } from "vitest";
import type { Remind } from "../api/types/Remind";
import { type Dated, type DatesTab, backFrom, datesDraft, dueAfter, dueOn, fieldsOf, fromOn, problemOf, startBack, startOn, withDue, withFrom, withStart, without } from "./dates-draft";
import { byEvery, byMenu, inTurns, onDays, onNth, onShift, presets, repeatDraft, ruleOf } from "./repeat-draft";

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

test("what can't be saved is said on the side that is open", () => {
  const t: Dated = { due: { date: "2026-12-28", time: "15:00" }, start: null };
  const from = withFrom(fromOn(open(t, "due"), "2026-12-28"), "15:00");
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

test("the menu names what the task has", () => {
  const menu = (was: Parameters<typeof repeatDraft>[0]) => ruleOf(rule(was), null, TODAY).menu;
  expect(menu({ every: 1, unit: "week", from: "due", days: [1, 2, 3, 4, 5] })).toBe("workdays");
  expect(menu({ every: 12, unit: "month", from: "due" })).toBe("year");
  expect(menu({ every: 1, unit: "month", from: "due", days: [15], lunar: true })).toBe("days");
  // Read and written back, a rule stays as it was.
  for (const was of [{ every: 24, unit: "month", from: "done" }, { every: 3, unit: "week", from: "due", weeks: [[1], [], [5]], cycle_from: "2026-12-07" }] as const) expect(ruleOf(rule(was as never), { date: TODAY, repeat: was as never }, TODAY).repeat).toEqual(was);
});
