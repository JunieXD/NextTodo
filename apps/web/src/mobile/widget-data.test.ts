import { expect, test } from "vitest";
import type { FilterDue } from "../api/types/FilterDue";
import type { Folder } from "../api/types/Folder";
import type { Plugin } from "../api/types/Plugin";
import type { Snapshot } from "../api/types/Snapshot";
import type { Task } from "../api/types/Task";
import { Board } from "../domain/board";
import { everyList, widgetAgenda, widgetLists } from "./widget-data";
import { ALL, type WidgetFilter, chosenFilter, showing } from "../next-filter";
import { emptySnapshot } from "../domain/data";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`;
const task = (n: number, title: string, extra: Partial<Task>): Task => ({
  id: id(n), number: n, folder_id: null, title, description: "", done_at: null, dropped: false, start: null, due: null, sort_key: `a${n}`,
  created_at: 0, updated_at: 0, assignees: [], created_by: ME, updated_by: ME, created_via: null, updated_via: null, ...extra,
});
const folder = (n: number, name: string, parent: string | null = null): Folder => ({
  id: id(n), parent_id: parent, name, sort_key: `a${n}`, color: null, icon: null, description: "", created_at: 0, updated_at: 0,
});

test("the agenda widget lists what is due and what has ended in the folders picked, from last month's six weeks to the end of the month after next's, with the later times of repeating ones, and only days with some", () => {
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    folders: [folder(10, "工作"), folder(11, "生活")],
    tasks: [
      task(1, "开例会", { folder_id: id(10), due: { date: "2026-11-19", time: "10:00", repeat: { every: 1, unit: "week", from: "due" } } }),
      task(2, "交报告", { folder_id: id(10), due: { date: "2026-11-19" } }),
      task(3, "买菜", { folder_id: id(11), due: { date: "2026-11-21" } }),
      task(4, "写周报", { folder_id: id(10), due: { date: "2026-11-13" }, done_at: 1 }),
      task(5, "旧报告", { folder_id: id(10), due: { date: "2026-09-27" } }),
    ],
  };
  const { overdue, days } = widgetAgenda(new Board(snapshot, { today: "2026-11-20" }, ME), { ...ALL, folders: [id(10)] }, []);
  // October's six weeks begin on Monday 28 September.
  expect(overdue.map((t) => t.title)).toEqual(["旧报告"]);
  expect(days[0]).toMatchObject({ date: "2026-11-13", tasks: [], done: [{ title: "写周报", status: "done" }] });
  expect(days[1].tasks.map((t) => [t.title, t.folder, "later" in t])).toEqual([["开例会", "/工作", false], ["交报告", "/工作", false]]);
  // January's six weeks end on Sunday 7 February.
  expect(days.slice(2).map((d) => d.date)).toEqual(["2026-11-26", "2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24", "2026-12-31", "2027-01-07", "2027-01-14", "2027-01-21", "2027-01-28", "2027-02-04"]);
  expect(days.slice(2).every((d) => d.tasks.every((t) => "later" in t))).toBe(true);
});

test("the agenda widget gives a later time of a repeating task its own due date, start and span on each day the span covers, as the agenda tool does", () => {
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    tasks: [task(1, "出差", { start: "2026-11-20", due: { date: "2026-11-25", repeat: { every: 1, unit: "week", from: "due" }, from: { date: "2026-11-23" } } })],
  };
  const { days } = widgetAgenda(new Board(snapshot, { today: "2026-11-20" }, ME), ALL, []);
  const later = ["2026-12-02", "2026-11-27", { date: "2026-11-30" }];
  expect(days.slice(0, 6).map((d) => [d.date, d.tasks[0].later_due, d.tasks[0].later_start, d.tasks[0].later_from])).toEqual([
    ["2026-11-23", undefined, undefined, undefined],
    ["2026-11-24", undefined, undefined, undefined],
    ["2026-11-25", undefined, undefined, undefined],
    ["2026-11-30", ...later],
    ["2026-12-01", ...later],
    ["2026-12-02", ...later],
  ]);
});

test("the agenda widget says which tasks can be done now, and which time of a repeating one, to tick them off", () => {
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    tasks: [
      task(1, "背单词", { due: { date: "2026-11-19", repeat: { every: 1, unit: "day", from: "due" } }, completions: { count: 2, last: "2026-11-18" } }),
      task(2, "写总结", { due: { date: "2026-11-19" } }),
      task(3, "收集数据", {}),
    ],
    dependencies: [{ before: id(3), after: id(2), created_at: 0 }],
  };
  const { days } = widgetAgenda(new Board(snapshot, { today: "2026-11-20" }, ME), ALL, []);
  const due = days.find((d) => d.date === "2026-11-19")!.tasks;
  expect(due.map((t) => [t.title, t.status, t.completions?.count])).toEqual([["背单词", "ready", 2], ["写总结", "waiting", undefined]]);
});

test("the agenda widget has the badges after titles and the marks of the plugins it is given, the first given first, as the agenda tool does", () => {
  const [a, b] = ["file/a", "file/b"];
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    tasks: [task(1, "写", { due: { date: "2026-11-21" } })],
    plugin_badges: [
      { plugin: a, task: id(1), text: "A", color: "primary", place: "title" },
      { plugin: b, task: id(1), text: "B", color: "neutral", place: "title" },
      { plugin: "file/c", task: id(1), text: "C", color: "neutral", place: "title" },
    ],
    plugin_marks: [
      { plugin: a, day: "2026-11-21", text: "a", color: "warn" },
      { plugin: b, day: "2026-11-21", text: "b", color: "warn" },
      { plugin: b, day: "2026-11-22", text: "b2", color: "warn" },
      { plugin: b, day: "2027-03-01", text: "out", color: "warn" },
    ],
  };
  const { days, plugin_marks } = widgetAgenda(new Board(snapshot, { today: "2026-11-20" }, ME), ALL, [b, a].map((id) => ({ id, on: "all" })));
  expect(days[0].tasks[0].badges).toEqual([{ plugin: b, text: "B", color: "neutral" }, { plugin: a, text: "A", color: "primary" }]);
  expect(plugin_marks).toEqual([{ date: "2026-11-21", plugin: b, text: "b", color: "warn" }, { date: "2026-11-22", plugin: b, text: "b2", color: "warn" }]);
});

test("a “接下来” widget lists what is to be made within the days picked, overdue too, by the deadline of a task after it, as the next tool does", () => {
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    tasks: [
      task(1, "交报告", { due: { date: "2026-11-10" } }),
      task(2, "买菜", { due: { date: "2026-11-12", time: "18:00" } }),
      task(3, "订机票", { due: { date: "2026-11-19" } }),
      task(4, "体检", { due: { date: "2026-11-20" } }),
      task(5, "读书", {}),
      task(6, "写初稿", {}),
      task(7, "定稿", { due: { date: "2026-11-13" } }),
    ],
    dependencies: [{ before: id(6), after: id(7), created_at: 0 }],
  };
  const board = new Board(snapshot, { today: "2026-11-12", time: "09:00" }, ME);
  const list = (due?: FilterDue, days?: number, undated?: boolean) => {
    const [{ tasks, tasks_switch: _, filter: __, ...by }] = widgetLists(board, [{ id: 1, kind: "next", filter: chosenFilter({ ...ALL, due, days, undated }) }], []);
    return [tasks!.map((t) => t.title), by];
  };
  expect(list("today")).toEqual([["交报告", "买菜"], { within: 0 }]);
  expect(list("tomorrow")).toEqual([["写初稿"], { due: "tomorrow" }]);
  expect(list("week")).toEqual([["交报告", "买菜", "写初稿", "订机票"], { within: 7 }]);
  expect(list("none")).toEqual([["读书"], { due: "none" }]);
  expect(list("week", 8, true)).toEqual([["交报告", "买菜", "写初稿", "订机票", "体检", "读书"], { within: 8, undated: true }]);
  expect(list()).toEqual([["交报告", "买菜", "写初稿", "订机票", "体检", "读书"], {}]);
});

test("the “接下来” widget has a repeating task done today with the day to list it again, tomorrow, whatever is set, but for the days to come", () => {
  const daily = { date: "2026-11-21", repeat: { every: 1, unit: "day", from: "due" } } as const;
  const tasks = [task(1, "背单词", { due: daily, completions: { count: 2, last: "2026-11-20" } }), task(2, "买菜", { due: { date: "2026-11-21" } })];
  const listed = (rest_repeats: boolean, due?: FilterDue) => {
    const board = new Board({ ...emptySnapshot(), tasks, prefs: { rest_repeats } }, { today: "2026-11-20" }, ME);
    return widgetLists(board, [{ id: 1, kind: "next", filter: chosenFilter({ ...ALL, due }) }], [])[0].tasks!.map((t) => [t.title, "back_on" in t ? t.back_on : undefined]);
  };
  for (const now of [listed(true), listed(false)]) expect(now).toEqual([["背单词", "2026-11-21"], ["买菜", undefined]]);
  for (const now of [listed(true, "week"), listed(false, "tomorrow")]) expect(now).toEqual([["背单词", undefined], ["买菜", undefined]]);
});

test("a “接下来” widget showing a filter's page lists what can be done, then what can't yet, by its name; nothing once it is gone", () => {
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    tasks: [task(1, "买菜", { tags: ["家"] }), task(2, "做饭", { tags: ["家"] }), task(3, "交报告", {})],
    dependencies: [{ before: id(1), after: id(2), created_at: 0 }],
    prefs: { filters: [{ name: "家里", page: "p1", tags: ["家"] }, { name: "卡住的", page: "p2", state: "waiting" }] },
  };
  const board = new Board(snapshot, { today: "2026-11-12", time: "09:00" }, ME);
  const shown = (page: string) => {
    const [{ tasks, tasks_switch, filter, ...asks }] = widgetLists(board, [{ id: 1, kind: "next", filter: showing({ page }) }], []);
    expect([filter, tasks_switch]).toEqual([showing({ page }), { folders: [] }]);
    return [tasks!.map((t) => [t.title, "waiting" in t]), asks];
  };
  expect(shown("p1")).toEqual([[["买菜", false], ["做饭", true]], { page: { id: "p1", name: "家里", adds: true } }]);
  expect(shown("p2")).toEqual([[["做饭", true]], { page: { id: "p2", name: "卡住的", adds: false } }]);
  expect(shown("p3")).toEqual([[], { page: { id: "p3" } }]);
});

test("an iPhone's widgets are handed all they can be set to show: what is in the folders hidden from “接下来” too, each folder and filter's page, a long list's first tasks with how many it has, and this month's weeks and the next's", () => {
  const daily = { date: "2026-11-30", repeat: { every: 1, unit: "month", from: "due" } } as const;
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    folders: [folder(200, "工作"), folder(201, "书单", id(200)), folder(202, "生活")],
    tasks: [
      task(3, "交房租", { folder_id: id(202), due: daily }),
      ...Array.from({ length: 60 }, (_, i) => task(10 + i, `家务 ${i}`, { tags: ["家"] })),
      ...Array.from({ length: 70 }, (_, i) => task(100 + i, `读第 ${i} 章`, { folder_id: id(201) })),
      task(190, "交报告", { folder_id: id(200) }),
    ],
    prefs: { hidden_from_next: [id(201)], filters: [{ name: "家里", page: "p1", tags: ["家"] }, { name: "卡住的", page: "p2", state: "waiting" }] },
  };
  const { tasks, total, agenda, pages, folders } = everyList(new Board(snapshot, { today: "2026-11-12", time: "09:00" }, ME), []);
  const handed = (JSON.parse(tasks) as { tasks: { title: string; folder: string }[] }).tasks;
  const within = (path: string) => handed.filter((t) => t.folder === path).map((t) => t.title);
  expect([within("/生活"), within("/").length, within("/工作/书单").length, within("/工作")]).toEqual([["交房租"], 49, 50, ["交报告"]]);
  // Those hidden count for their own folder alone.
  expect(total).toBe(62);
  expect(folders).toEqual([
    { id: id(200), path: "/工作", name: "工作", total: 1 },
    { id: id(201), path: "/工作/书单", name: "工作 / 书单", total: 70, hidden: true },
    { id: id(202), path: "/生活", name: "生活", total: 1 },
  ]);
  const listed = ({ list, ...p }: (typeof pages)[number]) => {
    const { tasks, total } = JSON.parse(list) as { tasks: unknown[]; total: number };
    return [p, tasks.length, total];
  };
  expect(pages.map(listed)).toEqual([[{ id: "p1", name: "家里", adds: true }, 50, 60], [{ id: "p2", name: "卡住的", adds: false }, 0, 0]]);
  // December's six weeks end on Sunday 10 January.
  expect((JSON.parse(agenda) as { days: { date: string }[] }).days.map((d) => d.date)).toEqual(["2026-11-30", "2026-12-31"]);
});

test("those back tomorrow come all of them with a long list's first tasks, taking no room of what there is to do today", () => {
  const daily = { date: "2026-11-13", repeat: { every: 1, unit: "day", from: "due" } } as const;
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    tasks: [
      ...Array.from({ length: 55 }, (_, i) => task(10 + i, `打卡 ${i}`, { tags: ["家"], due: daily, completions: { count: 1, last: "2026-11-12" } })),
      ...Array.from({ length: 52 }, (_, i) => task(100 + i, `家务 ${i}`, { tags: ["家"] })),
    ],
    prefs: { filters: [{ name: "家里", page: "p1", tags: ["家"] }] },
  };
  const { tasks, total, pages } = everyList(new Board(snapshot, { today: "2026-11-12", time: "09:00" }, ME), []);
  const counted = (list: string) => {
    const back = (JSON.parse(list) as { tasks: { back_on?: string }[] }).tasks.map((t) => t.back_on !== undefined);
    return [back.filter((b) => b).length, back.filter((b) => !b).length];
  };
  expect([counted(tasks), total]).toEqual([[55, 50], 107]);
  expect([counted(pages[0].list), (JSON.parse(pages[0].list) as { total: number }).total]).toEqual([[55, 50], 107]);
});

test("a “接下来” widget showing a plugin's card lists its rows and its tasks as the plugin has them, by its title; nothing once it is gone", () => {
  const rows = [{ id: "water", title: "喝水", done: false }];
  const card = { plugin: "file/p", name: "today", title: "今天", text: "3 项", rows, tasks: [id(3), id(2), id(1), id(4), id(5), id(9)] };
  const snapshot: Snapshot = {
    ...emptySnapshot(),
    folders: [{ ...folder(10, "课程表"), plugin: { id: "file/p", access: "view" } }],
    tasks: [task(1, "买菜", {}), task(2, "做饭", {}), task(3, "交报告", { due: { date: "2026-11-12" }, paused: true }), task(4, "洗碗", { done_at: 1 }), task(5, "上课", { folder_id: id(10) })],
    dependencies: [{ before: id(1), after: id(2), created_at: 0 }],
    plugin_cards: [card],
  };
  const board = new Board(snapshot, { today: "2026-11-12", time: "09:00" }, ME);
  const shown = (name: string, plugins: string[]) => {
    const kept = showing({ card: { plugin: "file/p", name } });
    const [{ tasks, tasks_switch, filter, ...asks }] = widgetLists(board, [{ id: 1, kind: "next", filter: kept }], plugins.map((id) => ({ id }) as Plugin));
    expect([filter, tasks_switch]).toEqual([kept, { folders: [] }]);
    return [tasks!.map((t) => [t.title, "waiting" in t, !("editable" in t), t.due]), asks];
  };
  const page = { id: "today", plugin: "file/p" };
  // Paused, one has no deadline to make.
  expect(shown("today", ["file/p"])).toEqual([[["交报告", true, true, null], ["做饭", true, true, null], ["买菜", false, true, null], ["上课", false, false, null]], { rows, page: { ...page, name: "今天", adds: false } }]);
  expect(shown("today", [])).toEqual([[], { rows: [], page }]);
  expect(shown("gone", ["file/p"])).toEqual([[], { rows: [], page: { ...page, id: "gone" } }]);
});

test("a widget can be switched to the folders picked, or those in the only one, but not to those it leaves out", () => {
  const folders = [folder(10, "工作"), folder(11, "项目", id(10)), folder(12, "周报", id(10)), folder(13, "生活"), folder(14, "备忘")];
  const board = new Board({ ...emptySnapshot(), folders, prefs: { hidden_from_next: [id(14)] } }, { today: "2026-11-20" }, ME);
  const switches = (kind: "next" | "week", filter: Partial<WidgetFilter> = {}) => {
    const [{ tasks_switch, agenda_switch }] = widgetLists(board, [{ id: 1, kind, filter: chosenFilter({ ...ALL, ...filter }) }], []);
    const { into, folders } = (tasks_switch ?? agenda_switch)!;
    return [into, folders.map((f) => f.name)];
  };
  expect(switches("next")).toEqual([undefined, ["工作", "生活"]]);
  expect(switches("week")).toEqual([undefined, ["工作", "生活", "备忘"]]);
  expect(switches("next", { folders: [id(10)] })).toEqual([id(10), ["项目", "周报"]]);
  expect(switches("next", { folders: [id(10)], except_folders: [id(12)] })).toEqual([id(10), ["项目"]]);
  expect(switches("next", { folders: [id(13), id(12)] })).toEqual([undefined, ["工作 / 周报", "生活"]]);
  expect(switches("next", { folders: [id(10)], direct: true })).toEqual([id(10), []]);
});
