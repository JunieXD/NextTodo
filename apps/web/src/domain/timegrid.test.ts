import { expect, test } from "vitest";
import type { Completion } from "../api/types/Completion";
import type { Task } from "../api/types/Task";
import { Board } from "./board";
import { type Block, type Drawn, drawnOver, firstLook, fit, foldOf, laneSpans, layOut, opensAt, type Placed, resized, shownBy, type Span, spansBetween, stretch, type Timed, timed, weekBlocks, WHOLE } from "./timegrid";
import { showsAll } from "./calendar";
import { emptySnapshot } from "./data";
import { minutesOf, timeAt } from "./dates";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`;
const task = (n: number, title: string, extra: Partial<Task>): Task => ({
  id: id(n), number: n, folder_id: null, title, description: "", done_at: null, dropped: false, start: null, due: null, sort_key: `a${n}`,
  created_at: 0, updated_at: 0, assignees: [], created_by: ME, updated_by: ME, created_via: null, updated_via: null, ...extra,
});
const board = (tasks: Task[], deps: [number, number][] = [], completions: Completion[] = []) =>
  new Board(
    {
      ...emptySnapshot(),
      tasks,
      dependencies: deps.map(([b, a]) => ({ before: id(b), after: id(a), created_at: 0 })),
      completions,
    },
    { today: "2026-11-25", time: "10:20" },
    ME,
  );
const WEEK = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"];
const NOW = new Date(2026, 10, 25, 10, 20);
const shown = (week: Map<string, Block[]>) =>
  Object.fromEntries([...week].filter(([, list]) => list.length).map(([day, list]) => [day, list.map((b) => `${b.task.title} ${b.time ?? "全天"} ${b.look}`)]));

test("a week's blocks: what is due each day at its time, done, given up, to come again and done before", () => {
  const b = board(
    [
      task(1, "交报告", { due: { date: "2026-11-24", time: "18:00" } }),
      task(2, "牙医复诊", { due: { date: "2026-11-26", time: "14:15" } }),
      task(3, "改稿", { due: { date: "2026-11-26", time: "14:00" } }),
      task(4, "订票", { due: { date: "2026-11-27" } }),
      task(5, "买菜", { due: { date: "2026-11-23", time: "09:00" }, done_at: 1 }),
      task(6, "退货", { due: { date: "2026-11-28" }, done_at: 1, dropped: true }),
      task(7, "开周会", { due: { date: "2026-11-25", time: "10:00", repeat: { every: 1, unit: "day", from: "due", until: "2026-11-27" } }, completions: { count: 1, last: "2026-11-24" } }),
      // Done for good the last time: there once, as the task.
      task(8, "喝药", { due: { date: "2026-11-24", time: "08:00" }, done_at: 1, completions: { count: 2, last: "2026-11-24" } }),
      // Another week.
      task(9, "交房租", { due: { date: "2026-12-01" } }),
      task(10, "没日子", {}),
    ],
    [[1, 3]],
    [
      { task_id: id(7), due: "2026-11-24", done: "2026-11-24", again: 0 },
      { task_id: id(8), due: "2026-11-23", done: "2026-11-23", again: 0 },
      { task_id: id(8), due: "2026-11-24", done: "2026-11-24", again: 0 },
    ],
  );
  expect(shown(weekBlocks(b, WEEK, NOW))).toEqual({
    "2026-11-23": ["喝药 08:00 done", "买菜 09:00 done"],
    "2026-11-24": ["喝药 08:00 done", "开周会 10:00 done", "交报告 18:00 overdue"],
    "2026-11-25": ["开周会 10:00 overdue"],
    "2026-11-26": ["开周会 10:00 later", "改稿 14:00 waiting", "牙医复诊 14:15 ready"],
    "2026-11-27": ["订票 全天 ready", "开周会 10:00 later"],
    "2026-11-28": ["退货 全天 dropped"],
  });
});

test("a time done twice before it ended the task is there for the first; given up, every time done is", () => {
  const b = board(
    [
      task(1, "跑步", { due: { date: "2026-11-26", time: "07:00" }, done_at: 1, completions: { count: 3, last: "2026-11-26" } }),
      task(2, "背单词", { due: { date: "2026-11-26", time: "21:00" }, done_at: 1, dropped: true, completions: { count: 1, last: "2026-11-25" } }),
    ],
    [],
    [
      { task_id: id(1), due: "2026-11-26", done: "2026-11-25", again: 0 },
      { task_id: id(1), due: "2026-11-26", done: "2026-11-26", again: 1 },
      { task_id: id(2), due: "2026-11-26", done: "2026-11-25", again: 0 },
    ],
  );
  const day = weekBlocks(b, WEEK, NOW).get("2026-11-26")!;
  expect(day.map((x) => `${x.task.title} ${x.look} ${x.record ? x.record.again : "task"}`)).toEqual(["跑步 done task", "跑步 done 0", "背单词 dropped task", "背单词 done 0"]);
});

test("one of several in a place goes with the rest; with room for one, all go together", () => {
  const blocks = (n: number) => Array.from({ length: n }, (_, i) => ({ task: task(i, `${i}`, {}), look: "ready", time: "14:00" }) as Block);
  const count = ({ shown, merged }: ReturnType<typeof fit>) => [shown.length, merged.length];
  expect(count(fit(blocks(2), 2))).toEqual([2, 0]);
  expect(count(fit(blocks(5), 3))).toEqual([2, 3]);
  expect(count(fit(blocks(3), 1))).toEqual([0, 3]);
  expect(count(fit(blocks(1), 1))).toEqual([1, 0]);
  const looks = (...l: Block["look"][]) => l.map((look) => ({ ...blocks(1)[0], look }));
  expect(firstLook(looks("done", "later", "waiting"))).toBe("waiting");
  expect(firstLook(looks("dropped", "ready", "overdue"))).toBe("overdue");
});

test("a span within a day goes from its start; one ending the next day in two pieces, none at midnight; of a day or more, or of dates, across the days", () => {
  const b = board([
    task(1, "开会", { due: { date: "2026-11-26", time: "15:10", from: { date: "2026-11-26", time: "14:00" } } }),
    // When it can be done from draws nothing.
    task(2, "抢票", { start: "2026-11-26", start_time: "14:00", due: { date: "2026-11-26", time: "16:00" } }),
    task(3, "夜车", { due: { date: "2026-11-27", time: "02:00", from: { date: "2026-11-26", time: "22:00" } } }),
    task(4, "晚班", { due: { date: "2026-11-27", time: "00:00", from: { date: "2026-11-26", time: "20:00" } } }),
    task(5, "出差", { due: { date: "2026-11-28", from: { date: "2026-11-26" } } }),
    task(6, "值守", { due: { date: "2026-11-27", time: "09:00", from: { date: "2026-11-26", time: "09:00" } } }),
  ]);
  const at = (x: Block) => {
    if (!timed(x)) return `${x.task.title} ${x.across ? "横条" : "全天"}`;
    const [from, to] = drawnOver(x);
    return `${x.task.title} ${timeAt(from)}–${timeAt(to)}`;
  };
  const week = weekBlocks(b, WEEK, NOW);
  expect(week.get("2026-11-26")!.map(at)).toEqual(["出差 横条", "值守 横条", "开会 14:00–15:10", "抢票 16:00–16:30", "晚班 20:00–24:00", "夜车 22:00–24:00"]);
  expect(week.get("2026-11-27")!.map(at)).toEqual(["出差 横条", "夜车 00:00–02:00", "值守 横条"]);
  expect(week.get("2026-11-28")!.map(at)).toEqual(["出差 横条"]);
});

test("a day laid out by the minute: what overlaps side by side; with no room, together from the first start to the last end", () => {
  const at = (title: string, time: string, start?: string): Timed => ({ task: task(0, title, {}), look: "ready", time, ...(start && { start }) });
  const where = (placed: Placed[]) => placed.map((p) => `${"block" in p ? p.block.task.title : `+${p.merged.map((b) => b.task.title).join("")}`} ${timeAt(p.from)}–${timeAt(p.to)} ${p.i}/${p.k}`);
  // Due alone, it takes half an hour from then.
  const day = [at("会", "15:10", "14:00"), at("电话", "14:20"), at("饭", "18:00"), at("短", "14:10", "14:00"), at("晚", "15:00")];
  expect(where(layOut(day, 4))).toEqual(["会 14:00–15:10 0/2", "短 14:00–14:10 1/2", "电话 14:20–14:50 1/2", "晚 15:00–15:30 1/2", "饭 18:00–18:30 0/1"]);
  expect(where(layOut(day, 1))).toEqual(["+会短电话晚 14:00–15:30 0/1", "饭 18:00–18:30 0/1"]);
  // One too short for its title takes what it needs, beside what it then overlaps; at the day's end, from before.
  expect(where(layOut(day, 4, 25))).toEqual(["会 14:00–15:10 0/3", "短 14:00–14:25 1/3", "电话 14:20–14:50 2/3", "晚 15:00–15:30 1/3", "饭 18:00–18:30 0/1"]);
  expect(drawnOver(at("末", "23:59", "23:50"), 25)).toEqual([1415, 1440]);
  expect(drawnOver(at("末", "23:45"))).toEqual([1410, 1440]);
  // Starting together, the longer goes first; ending as the next starts, they don't overlap.
  expect(where(layOut([at("短", "14:10", "14:00"), at("长", "16:00", "14:00")], 2))).toEqual(["长 14:00–16:00 0/2", "短 14:00–14:10 1/2"]);
  expect(where(layOut([at("上", "15:00", "14:00"), at("下", "16:00", "15:00")], 1))).toEqual(["上 14:00–15:00 0/1", "下 15:00–16:00 0/1"]);
});

test("one due with no start gives way to what begins within its half hour, as far as its title allows; one with a start doesn't", () => {
  const at = (title: string, time: string, start?: string): Timed => ({ task: task(0, title, {}), look: "ready", time, ...(start && { start }) });
  const where = (...day: Timed[]) => layOut(day, 1, 15).map((p) => `${"block" in p ? p.block.task.title : p.merged.map((b) => b.task.title).join("+")} ${timeAt(p.from)}–${timeAt(p.to)}`);
  expect(where(at("药", "14:00"), at("水", "14:15"), at("会", "15:30", "14:35"))).toEqual(["药 14:00–14:15", "水 14:15–14:35", "会 14:35–15:30"]);
  // Too close for a title each, or at once: together as ever.
  expect(where(at("药", "14:00"), at("水", "14:10"))).toEqual(["药+水 14:00–14:40"]);
  expect(where(at("药", "14:00"), at("水", "14:00"), at("饭", "14:20"))).toEqual(["药+水 14:00–14:20", "饭 14:20–14:50"]);
  // What has a start is as long as it is.
  expect(where(at("会", "14:30", "14:00"), at("水", "14:20"))).toEqual(["会+水 14:00–14:50"]);
});

test("with some hours shown: a block is cut where they begin and end, and one all before or after them is folded away", () => {
  const at = (time: string, start?: string): Timed => ({ task: task(0, time, {}), look: "ready", time, ...(start && { start }) });
  const hours = shownBy("8-22");
  expect([hours, shownBy(undefined)]).toEqual([[480, 1320], WHOLE]);
  expect(drawnOver(at("09:00", "07:00"), 0, hours)).toEqual([480, 540]);
  expect(drawnOver(at("23:00", "21:00"), 0, hours)).toEqual([1260, 1320]);
  // As much as its title needs, of the hours shown.
  expect(drawnOver(at("08:05", "07:00"), 25, hours)).toEqual([480, 505]);
  expect(drawnOver(at("22:30", "21:55"), 25, hours)).toEqual([1295, 1320]);
  // With no start, by when it is due; then half an hour, up from where the hours end.
  const due = ["07:30", "07:45", "08:00", "21:59", "22:00"].map((time) => at(time));
  expect(due.map((b) => foldOf(b, hours))).toEqual(["early", "early", undefined, undefined, "late"]);
  expect(layOut(due, 4, 0, hours).map((p) => [p.from, p.to])).toEqual([[480, 510], [1290, 1320]]);
  expect(["00:00", "23:59"].map((time) => foldOf(at(time), WHOLE))).toEqual([undefined, undefined]);
});

test("a stretch dragged out, either way: to the end of the last half hour, by the day's last minute", () => {
  expect(stretch(28, 30)).toEqual({ from: "14:00", time: "15:30" });
  expect(stretch(30, 28)).toEqual({ from: "14:00", time: "15:30" });
  expect(stretch(46, 47)).toEqual({ from: "23:00", time: "23:59" });
});

test("the grid opens before now this week, before the first time of another, at 8 with none", () => {
  const timed = new Map([["2026-12-01", [{ task: task(1, "a", {}), look: "ready", time: "13:30" } as Block]], ["2026-12-02", []]]);
  expect(opensAt(new Map([["2026-11-25", []]]), NOW, "2026-11-25")).toBe(10 * 60 + 20 - 90);
  expect(opensAt(timed, NOW, "2026-11-25")).toBe(12 * 60 + 30);
  expect(opensAt(new Map([["2026-12-01", []]]), NOW, "2026-11-25")).toBe(8 * 60);
  expect(opensAt(new Map([["2026-11-25", []]]), new Date(2026, 10, 25, 0, 30), "2026-11-25")).toBe(0);
});

test("a block's edge dragged: by half hours, minutes kept, to the nearest that can be; one with no start gets one", () => {
  const at = (time: string, start?: string): Drawn => ({ time, ...(start && { start }) });
  const cases: [Drawn, "top" | "bottom", string, ReturnType<typeof resized>][] = [
    // Longer and shorter at the bottom.
    [at("15:10", "14:00"), "bottom", "16:00", { start: "14:00", due: "16:10" }],
    [at("15:00", "14:00"), "bottom", "16:10", { start: "14:00", due: "16:00" }],
    [at("16:00", "14:00"), "bottom", "14:35", { start: "14:00", due: "14:30" }],
    [at("15:10", "14:00"), "bottom", "15:20", null],
    // With no start, from when it is due, the half hour it is drawn over growing.
    [at("14:15"), "bottom", "15:20", { start: "14:15", due: "15:15" }],
    [at("14:00"), "bottom", "15:30", { start: "14:00", due: "15:30" }],
    [at("14:15"), "bottom", "10:00", null],
    // The due time after the start: 14:10 would come before 14:20.
    [at("15:10", "14:20"), "bottom", "14:00", { start: "14:20", due: "14:40" }],
    // Before midnight.
    [at("23:00", "22:00"), "bottom", "24:00", { start: "22:00", due: "23:59" }],
    [at("23:10", "22:00"), "bottom", "24:00", { start: "22:00", due: "23:40" }],
    // At the top, the start.
    [at("16:00", "14:20"), "top", "13:15", { start: "13:20", due: "16:00" }],
    [at("16:00", "14:20"), "top", "20:00", { start: "15:50", due: "16:00" }],
    [at("16:00", "00:20"), "top", "00:00", null],
    // With no start, one where it was dragged.
    [at("14:00"), "top", "13:00", { start: "13:00", due: "14:00" }],
    [at("14:15"), "top", "15:00", null],
    // The start before the due time: 14:20 would not be.
    [at("14:10", "13:50"), "top", "14:15", null],
    // A start at the due time.
    [at("15:10", "15:10"), "bottom", "16:10", { start: "15:10", due: "16:10" }],
    [at("15:10", "15:10"), "top", "14:00", { start: "14:10", due: "15:10" }],
    // Of a span ending the next day, the start of the piece it starts on, before midnight, and the end of the
    // one it ends on, its start left as it is.
    [{ time: "02:00", start: "22:00", part: "head" }, "top", "20:00", { start: "20:00", due: "02:00" }],
    [{ time: "02:00", start: "22:00", part: "head" }, "top", "24:00", { start: "23:30", due: "02:00" }],
    [{ time: "02:00", start: "22:00", part: "head" }, "bottom", "20:00", null],
    [{ time: "02:00", part: "tail" }, "bottom", "03:00", { start: undefined, due: "03:00" }],
    [{ time: "02:00", part: "tail" }, "bottom", "00:00", { start: undefined, due: "00:30" }],
    [{ time: "02:00", part: "tail" }, "top", "01:00", null],
    // Not due before it can be done from that day: it stops there.
    [{ time: "18:00", start: "14:00", opens: "16:00" }, "bottom", "15:00", { start: "14:00", due: "16:00" }],
    [{ time: "18:00", start: "14:00", opens: "17:59" }, "bottom", "15:00", null],
  ];
  for (const [b, edge, to, want] of cases) expect(resized(b, edge, minutesOf(to)), `${b.start ?? "-"}–${b.time} ${edge} to ${to}`).toEqual(want);
  // Within the hours shown, which its half hours may not end on.
  const shown = [8 * 60, 22 * 60] as const;
  expect(resized(at("10:20", "09:20"), "top", 6 * 60, shown)).toEqual({ start: "08:20", due: "10:20" });
  expect(resized(at("21:40", "20:40"), "bottom", 24 * 60, shown)).toBeNull();
  expect(resized(at("21:00", "20:00"), "bottom", 24 * 60, shown)).toEqual({ start: "20:00", due: "22:00" });
  // One reaching into the hours folded away stays in sight.
  expect(resized(at("23:20", "21:20"), "top", 22 * 60 + 13, shown)).toEqual({ start: "21:50", due: "23:20" });
  expect(resized(at("09:20", "07:20"), "bottom", 7 * 60 + 47, shown)).toEqual({ start: "07:20", due: "08:20" });
});

test("the spans across days: of dates or a day or more in the row of whole days; in the month, all ending another day than they start, open or ended, and the times they repeat", () => {
  const b = board([
    task(1, "写方案", { due: { date: "2026-11-24", from: { date: "2026-11-20" } } }),
    task(2, "装修", { due: { date: "2026-12-02", from: { date: "2026-11-25" } } }),
    task(3, "当天", { due: { date: "2026-11-26", time: "18:00", from: { date: "2026-11-26", time: "14:00" } } }),
    // Weekly, starting two days before: the next time starts within the days, due after them.
    task(4, "周报", { due: { date: "2026-11-24", from: { date: "2026-11-22" }, repeat: { every: 1, unit: "week", from: "due" } } }),
    task(5, "备课", { due: { date: "2026-11-25", from: { date: "2026-11-23" } }, done_at: 1 }),
    task(6, "以后", { due: { date: "2026-12-03", from: { date: "2026-11-30" } } }),
    task(7, "夜车", { due: { date: "2026-11-27", time: "02:00", from: { date: "2026-11-26", time: "22:00" } } }),
    task(8, "晚班", { due: { date: "2026-11-27", time: "00:00", from: { date: "2026-11-26", time: "20:00" } } }),
    // When it can be done from is no span.
    task(9, "抢票", { start: "2026-11-20", due: { date: "2026-11-26" } }),
  ]);
  const spans = (month: boolean, shows = showsAll(b)) => spansBetween(b, WEEK[0], WEEK[6], NOW, shows, month).map((s) => `${s.block.task.title} ${s.from}→${s.to} ${s.block.look}`);
  const days = ["写方案 2026-11-20→2026-11-24 overdue", "装修 2026-11-25→2026-12-02 ready", "周报 2026-11-22→2026-11-24 overdue", "周报 2026-11-29→2026-12-01 later", "备课 2026-11-23→2026-11-25 done"];
  expect(spans(false)).toEqual(days);
  expect(spans(true)).toEqual([...days, "夜车 2026-11-26→2026-11-27 ready"]);
  expect(spans(false, { ...showsAll(b), later: false, ended: false })).toEqual(days.slice(0, 3));
});

test("spans in lanes, week by week: the first to start on top, the longer of those, lanes kept for those below", () => {
  const span = (title: string, from: string, to: string): Span => ({ block: { task: task(0, title, {}), look: "ready", time: null }, from, to });
  const days = [...WEEK, "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
  const { lanes, over } = laneSpans(
    [
      span("短", "2026-11-24", "2026-11-25"),
      span("长", "2026-11-24", "2026-12-01"),
      span("后", "2026-11-26", "2026-11-27"),
      span("挤", "2026-11-26", "2026-11-26"),
      span("前", "2026-11-20", "2026-11-23"),
      // Starting on the next week's first day, below the one going on there.
      span("新", "2026-11-30", "2026-12-04"),
    ],
    days,
    2,
  );
  const drawn = Object.fromEntries([...lanes].filter(([, l]) => l.length).map(([d, l]) => [d.slice(5), l.map((p) => (p ? `${p.span.block.task.title}${p.days}${p.from ? "(" : ""}${p.to ? ")" : ""}` : "·"))]));
  expect(drawn).toEqual({
    "11-23": ["前1)"],
    "11-24": ["长6(", "短2()"],
    "11-25": ["·", "·"],
    "11-26": ["·", "后2()"],
    "11-27": ["·", "·"],
    "11-28": ["·"],
    "11-29": ["·"],
    "11-30": ["长2)", "新5()"],
    "12-01": ["·", "·"],
    "12-02": ["·", "·"],
    "12-03": ["·", "·"],
    "12-04": ["·", "·"],
  });
  expect(Object.fromEntries(over)).toEqual({ "2026-11-26": 1 });
});
