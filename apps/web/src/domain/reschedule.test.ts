import { expect, onTestFinished, test, vi } from "vitest";
import putOffs from "../../../../fixtures/put-off.json";
import cases from "../../../../fixtures/reschedule.json";
import type { Task } from "../api/types/Task";
import { Board } from "./board";
import { movedFromCard, pastUntil, putOff, rescheduled } from "./reschedule";
import { emptySnapshot } from "./data";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const ID = "019a4b2c-0000-7000-8000-000000000001";

const task = (extra: Partial<Task>): Task => ({
  id: ID,
  number: 1,
  folder_id: null,
  title: "交报告",
  description: "",
  done_at: null,
  dropped: false,
  start: null,
  due: null,
  sort_key: "a1",
  created_at: 0,
  updated_at: 0,
  assignees: [],
  created_by: ME,
  updated_by: ME,
  created_via: null,
  updated_via: null,
  ...extra,
});

/** The change moving `t` to `date`, at `time` or none if given, makes, on a board whose new due dates get a
 * reminder the day before. */
function moved(t: Task, date: string, time?: string | null) {
  return rescheduled(boardOf(t), t, date, time);
}

function boardOf(t: Task) {
  const prefs = { reminders: { timed: [{ before: 30 }], dated: [{ days: 1, time: "20:00" }] } };
  return new Board({ ...emptySnapshot(), tasks: [t], prefs }, { today: "2026-12-13" }, ME);
}

test("a task moved to another day comes to be as fixtures/reschedule.json has it", () => {
  for (const { name, task: t, date, expect: expected } of cases) expect(moved(task(t as Partial<Task>), date), name).toEqual(expected && { op: "task.update", id: ID, ...expected });
});

test("the start is taken along by the calendar and the clock, whatever the clocks are put forward in between", () => {
  vi.stubEnv("TZ", "America/New_York");
  onTestFinished(() => void vi.unstubAllEnvs());
  // At 02:00 on March 14 the clocks there go on to 03:00.
  expect(new Date("2027-03-14T02:30").getHours()).toBe(3);
  const t = task({ start: "2027-03-13", start_time: "02:30", due: { date: "2027-03-13", time: "03:00" } });
  expect(moved(t, "2027-03-14")).toMatchObject({ due: { date: "2027-03-14", time: "03:00" }, start: "2027-03-14", start_time: "02:30" });
  expect(moved(t, "2027-03-14", "05:00")).toMatchObject({ start: "2027-03-14", start_time: "04:30" });
});

test("a repeat ending before the day stops it", () => {
  const t = task({ due: { date: "2026-12-10", repeat: { every: 1, unit: "day", from: "due", until: "2026-12-12" } } });
  expect(pastUntil(t, "2026-12-14")).toBe(true);
  expect(pastUntil(t, "2026-12-12")).toBe(false);
});

test("a span follows the due date's time", () => {
  const night = task({ due: { date: "2026-12-11", time: "02:00", from: { date: "2026-12-10", time: "22:00", reminders: [{ before: 10 }] } } });
  expect(moved(night, "2026-12-14", "09:00")).toMatchObject({ due: { date: "2026-12-14", time: "09:00", from: { date: "2026-12-14", time: "05:00" } } });
  // Losing its time, one on the day goes; one before keeps its day.
  const meeting = task({ due: { date: "2026-12-10", time: "15:00", from: { date: "2026-12-10", time: "14:00" } } });
  expect(moved(meeting, "2026-12-10", null)).toEqual({ op: "task.update", id: ID, due: { date: "2026-12-10" } });
  expect(moved(night, "2026-12-11", null)).toMatchObject({ due: { date: "2026-12-11", from: { date: "2026-12-10" } } });
});

test("one repeating by the clock keeps its time on a day alone, having nothing else to go on from", () => {
  const due = { date: "2026-12-10", time: "14:00", repeat: { every: 4, unit: "hour", from: "done" } } as const;
  expect(moved(task({ due }), "2026-12-12", null)).toEqual({ op: "task.update", id: ID, due: { ...due, date: "2026-12-12" } });
});

test("the reminder card moves the time it reminded of, not the next one, should that one be done meanwhile", () => {
  const t = task({ due: { date: "2026-12-17", repeat: { every: 1, unit: "week", from: "due" } }, completions: { count: 3, last: "2026-12-10" } });
  const board = boardOf(t);
  expect(movedFromCard(board, ID, { due: "2026-12-17", completions: 3 }, "2026-12-14")).toMatchObject([{ due: { date: "2026-12-14" } }]);
  expect(movedFromCard(board, ID, { due: "2026-12-10", completions: 2 }, "2026-12-14")).toEqual([]);
  expect(() => movedFromCard(boardOf(task({ due: { date: "2026-12-13", repeat: { every: 1, unit: "day", from: "due", until: "2026-12-13" } } })), ID, undefined, "2026-12-14")).toThrow("重复到不能早于截止");
});

test("the tasks after one now due later than they are go along, as the agents' tool has them", () => {
  const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`;
  for (const c of putOffs as unknown as { name: string; tasks: Partial<Task>[]; links: [number, number][]; expect: { days: number; late: number; moved: Record<string, object> } | null }[]) {
    const tasks = c.tasks.map((extra, i) => task({ id: id(i + 1), number: i + 1, ...extra }));
    const dependencies = c.links.map(([before, after]) => ({ before: id(before), after: id(after), created_at: 0 }));
    const off = putOff(new Board({ ...emptySnapshot(), tasks, dependencies }, { today: "2026-12-13" }, ME), tasks[0]);
    const moved = off?.ops.map((op) => {
      const { op: _, id: of, ...to } = op as Extract<typeof op, { op: "task.update" }>;
      return [String(Number(of.slice(-12))), to];
    });
    expect(off && moved && { days: off.days, late: off.late, moved: Object.fromEntries(moved) }, c.name).toEqual(c.expect);
  }
});
