import { expect, test } from "vitest";
import type { Snapshot } from "../api/types/Snapshot";
import { type AddsWith, addLines, addTask, readIn, withDates, withoutChip } from "./adding";
import { Board } from "./board";
import { emptySnapshot } from "./data";

const NOW = new Date(2026, 11, 25, 10); // A Friday
const folder = (id: string, name: string) => ({ id, name, parent_id: null, sort_key: id });
const board = new Board({ ...emptySnapshot(), folders: [folder("a", "工作"), folder("b", "生活")] } as unknown as Snapshot, { today: "2026-12-25", time: "10:00" }, "me");
const page: AddsWith = { into: null, at: null, due: (date, time) => ({ date, ...(time && { time }), reminders: [{ before: 30 }] }) };
const read = (text: string) => readIn(board, text, NOW, "monday");
const add = (text: string, set = {}, on: Partial<AddsWith> = {}) => {
  const r = read(text);
  const added = addTask(board, text, r, r.written ? page.due(r.written.date, r.written.time) : undefined, set, { ...page, ...on });
  return "error" in added ? added.error : added.ops.at(-1);
};

// docs/design/dates.md#写在标题里的时间, docs/design/tags.md#加标签
test("the time, tags and folder written in the text go from the title", () => {
  expect(add("明天下午3点 交报告 #急 @工作")).toMatchObject({ title: "交报告", due: { date: "2026-12-26", time: "15:00" }, tags: ["急"], folder_id: "a" });
  // Unless that would leave none.
  expect(add("明天")).toMatchObject({ title: "明天" });
  expect(add("明天")).not.toHaveProperty("due");
});

test("the page's day is for a task without one, not for one whose due was cleared", () => {
  expect(add("买菜", {}, { day: "2026-12-31" })).toMatchObject({ due: { date: "2026-12-31" } });
  expect(add("买菜", { due: null }, { day: "2026-12-31" })).not.toHaveProperty("due");
});

test("a task is starred as set, or as all are on the page", () => {
  expect(add("买菜", { starred: true })).toMatchObject({ starred: true });
  expect(add("买菜", {}, { starred: true })).toMatchObject({ starred: true });
  expect(add("买菜", { starred: false }, { starred: true })).not.toHaveProperty("starred");
});

test("a text too long for a title goes in the description whole", () => {
  const text = "很长的一段话，".repeat(60);
  expect(add(text, { description: "另外写的" })).toMatchObject({ description: `${text}\n\n另外写的` });
});

test("each line is a task by itself, one after another if so asked", () => {
  const added = addLines(board, ["明天 买菜", "做饭 @生活"], read, true, page);
  if ("error" in added) throw new Error(added.error);
  const [first, second, link] = added.ops;
  expect([first, second]).toMatchObject([{ title: "买菜", due: { date: "2026-12-26" } }, { title: "做饭", folder_id: "b" }]);
  expect(link).toEqual({ op: "dep.add", before: added.ids[0], after: added.ids[1] });
});

test("the dates' dialog and the chips change what is set", () => {
  const set = withDates({ tags: ["急"] }, { due: { date: "2026-12-30", reminders: [{ before: 5 }] }, start: "2026-12-28", start_time: "08:00" });
  expect(withoutChip(set, "reminders", set.due!)).toMatchObject({ due: { date: "2026-12-30" }, start: "2026-12-28" });
  expect(withoutChip(set, "reminders", set.due!).due).not.toHaveProperty("reminders");
  expect(withDates(set, { due_after: { days: 3 } })).toMatchObject({ due: null, due_after: { days: 3 } });
  expect(withDates(set, { start: null })).toMatchObject({ start: undefined, start_time: undefined });
});
