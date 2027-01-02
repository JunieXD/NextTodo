// What the calendar's time grid shows (docs/ui/calendar.md): a week of the user's tasks by the minute they
// are due, from the start of their span; those due on a date alone in a row of their own, with the spans of
// days across it.

import type { Completion } from "../api/types/Completion";
import type { Due } from "../api/types/Due";
import type { Task } from "../api/types/Task";
import { type Board, cmp } from "./board";
import { type Shows, dueBetween, endedBetween, showsAll } from "./calendar";
import { dueKind, minutesOf, timeAt } from "./dates";
import { daysBefore, moveTo, movedOn, nextDue, plus, recordedAs } from "./repeat";

/** In minutes: a day; and the half hour things are picked and dragged by, one due with no start being drawn as long. */
export const DAY = 24 * 60;
export const HALF = 30;

/** The minutes `[from, to)` of a day the grid shows: all of them, or, `8-22` in the account's settings, those between two hours, the
 * others folded away. */
export type Shown = readonly [from: number, to: number];
export const WHOLE: Shown = [0, DAY];
export const shownBy = (hours = "0-24"): Shown => {
  const [from, to] = hours.split("-").map((h) => Number(h) * 60);
  return [from, to];
};

/** How a block looks, by what it is: also how much it matters, the first most. */
const LOOKS = ["overdue", "ready", "waiting", "later", "done", "dropped"] as const;
export type Look = (typeof LOOKS)[number];

/** A task on a day: as it is now, a time a repeating one will be due (`later`), or one it was done
 * (`record`). */
export interface Block {
  task: Task;
  look: Look;
  /** `HH:MM` it is due, or none for one due on a date alone. */
  time: string | null;
  /** `HH:MM` it is drawn from, the start of its span that day. */
  start?: string;
  /** Of a span ending the day after it starts, within a day: the piece on the day it starts, drawn on to
   * midnight, or the one on the day it ends, drawn from midnight. */
  part?: "head" | "tail";
  /** Drawn across the days of its span in the row of whole days, not among the hours: a span of dates, or
   * one of a day or more (`spansBetween`). */
  across?: true;
  later?: boolean;
  record?: Completion;
  /** Not the user's to do, in a shared folder (docs/ui/sharing.md). */
  theirs?: boolean;
}

/** Of a span, whether the month with titles draws it across days: starting and ending on different days, one
 * ending at midnight ending the day before. */
export const crossing = (d: Due) => !!d.from && d.from.date < lastDay(d);

/** The last day `d` covers: one due at midnight ends the day before. */
const lastDay = (d: Due) => (d.time === "00:00" ? plus(d.date, -1) : d.date);

/** Of a span, whether it is drawn across days as a bar in the row of whole days: of dates, or a day long or longer. */
const lasting = (d: Due) => !!d.from && (!d.from.time || !d.time || daysBefore(d.from.date, d.date) * 1440 + minutesOf(d.time) - minutesOf(d.from.time) >= 1440);

/** Of `due`, its time due on `on`, what is drawn on `day`, or nothing: a piece of a span within a day
 * that starts the day before and ends at midnight. */
function pieceOf(due: Due, day: string): Pick<Block, "start" | "part" | "across"> | null {
  const f = due.from;
  if (!f) return {};
  if (lasting(due)) return { across: true };
  if (f.date === due.date) return { start: f.time };
  if (day === f.date) return { start: f.time, part: "head" };
  return due.time === "00:00" ? null : { part: "tail" };
}

/** What is picked on a day of the time grid to add to: the half hour `time` begins, or a stretch dragged out, `from` a time
 * to `time`. */
export type Slot = { time: string; from?: string };

/** The stretch of a day from the half hour `a` to `b`, both in, whichever comes first. */
export const stretch = (a: number, b: number): Required<Slot> => ({ from: slotTime(Math.min(a, b)), time: timeAt(Math.min(DAY - 1, (Math.max(a, b) + 1) * HALF)) });

/** `HH:MM` where half hour `slot` begins. */
export const slotTime = (slot: number) => `${String(Math.floor(slot / 2)).padStart(2, "0")}:${slot % 2 ? "30" : "00"}`;

/** The blocks of each of `days` (`YYYY-MM-DD`, in order), by the time they start or are due and then as the
 * lists have them, of what the calendar `shows`: the tasks due that day, or whose span covers it, open, done
 * or given up; the times repeating ones will be; and those they were done, on the day that time was due, at
 * the task's time. A task done for good the last time it repeated is there once, as the task, as in `doneByDay`. */
export function weekBlocks(board: Board, days: string[], now: Date, shows = showsAll(board)): Map<string, Block[]> {
  const week = new Map(days.map((d) => [d, [] as Block[]]));
  const [from, to] = [days[0], days[days.length - 1]];
  const put = (day: string, block: Block | null) => block && week.get(day)!.push(block);
  for (const [day, list] of dueBetween(board, from, to, shows)) for (const { task, later, due } of list) put(day, blockOf(board, task, day, due, now, later));
  for (const [day, list] of endedBetween(board, from, to, shows)) {
    for (const { task, record } of list) {
      const look = task.dropped && !record ? "dropped" : "done";
      // A record on the day its time was due alone, at its time of day; within it, from its start.
      const due = task.due && (record ? recordedAs(task.due, record.due) : task.due);
      const piece = !due ? {} : record ? (due.from?.date === due.date && due.from.time ? { start: due.from.time } : {}) : pieceOf(due, day);
      if (piece) put(day, { task, look, time: due?.time ?? null, ...piece, ...(record && { record }), ...(!board.mine(task) && { theirs: true }) });
    }
  }
  const drawn = (b: Block) => (b.part === "tail" ? "00:00" : (b.start ?? b.time ?? ""));
  for (const list of week.values()) list.sort((a, b) => cmp(drawn(a), drawn(b)));
  return week;
}

/** The block of `task` on `day`, the time of it due on `on`: as it is now, open or ended, or a time it will
 * be due (`later`); none for the day a span ends at its midnight. */
function blockOf(board: Board, task: Task, day: string, on: string, now: Date, later: boolean): Block | null {
  const piece = pieceOf(moveTo(task.due!, on), day);
  if (!piece) return null;
  const look: Look =
    task.done_at !== null ? (task.dropped ? "dropped" : "done") : later ? "later" : dueKind(task.due!, now) === "overdue" ? "overdue" : board.status(task) === "ready" ? "ready" : "waiting";
  return { task, look, time: task.due!.time ?? null, ...piece, ...(later && { later }), ...(!board.mine(task) && { theirs: true }) };
}

/** A block drawn across the days from the one its span starts on, `from`, to the last one it covers, `to`. */
export interface Span {
  block: Block;
  from: string;
  to: string;
}

/** The spans drawn across days from `from` to `to` (both in), of what the calendar `shows` (docs/ui/calendar.md):
 * those `across` days in the time grid's row of whole days, or, for the month with titles (`month`), all
 * starting and ending on different days, one ending at midnight ending the day before; open or ended, and the
 * times repeating ones will be, their span moved with them; in folder order and manual order. */
export function spansBetween(board: Board, from: string, to: string, now: Date, shows: Shows, month: boolean): Span[] {
  const spans: Span[] = [];
  for (const task of board.sort(board.snapshot.tasks.filter((t) => t.due?.from && shows.task(t) && (t.done_at === null ? !board.aside(t) : shows.ended)))) {
    const add = (due: Due, later: boolean) => {
      const [start, end] = [due.from!.date, lastDay(due)];
      if ((month ? crossing(due) : lasting(due)) && end >= from && start <= to) spans.push({ block: blockOf(board, task, start, due.date, now, later)!, from: start, to: end });
    };
    add(task.due!, false);
    // As it goes on when done each time, while the times start within the days.
    for (let at = task.due!; task.done_at === null && shows.later && at.repeat; ) {
      const next = nextDue(at.repeat, at.date, at.date);
      if (!next) break;
      at = movedOn(at, next);
      if (at.from!.date > to) break;
      add(at, true);
    }
  }
  return spans;
}

/** A span in a week: from its `first` day there for `days` days, `from` where it starts and `to` where it is
 * due within them; else it goes on from the week before, or on into the next. */
export interface Piece {
  span: Span;
  days: number;
  from: boolean;
  to: boolean;
}

/** `spans` laid out over `days`, whole weeks, as the month with titles draws them: in each week the ones
 * starting first on top, those going on from the week before too, of those the longest; each in the first
 * lane free on all its days there, `most` lanes at most. By day, its lanes down to the last it has one in:
 * the piece starting there, or none, for one going on from an earlier day or a lane kept for those below;
 * and how many spans in lanes past `most` are on it. */
export function laneSpans(spans: Span[], days: string[], most: number): { lanes: Map<string, (Piece | null)[]>; over: Map<string, number> } {
  const lanes = new Map(days.map((d) => [d, [] as (Piece | null)[]]));
  const over = new Map<string, number>();
  for (let w = 0; w < days.length; w += 7) {
    const week = days.slice(w, w + 7);
    const pieces = spans
      .filter((s) => s.from <= week[6] && s.to >= week[0])
      .map((span) => ({ span, a: span.from < week[0] ? 0 : week.indexOf(span.from), b: span.to > week[6] ? 6 : week.indexOf(span.to) }))
      .sort((x, y) => cmp(x.span.from, y.span.from) || cmp(y.span.to, x.span.to));
    // By lane, the last day taken in it.
    const ends: number[] = [];
    for (const { span, a, b } of pieces) {
      const free = ends.findIndex((end) => end < a);
      const lane = free < 0 ? ends.length : free;
      ends[lane] = b;
      for (let i = a; i <= b; i++) {
        const day = week[i];
        if (lane >= most) {
          over.set(day, (over.get(day) ?? 0) + 1);
          continue;
        }
        const list = lanes.get(day)!;
        while (list.length <= lane) list.push(null);
        if (i === a) list[lane] = { span, days: b - a + 1, from: span.from === day, to: span.to === week[b] };
      }
    }
  }
  return { lanes, over };
}

/** `blocks` in one place, as many as `room` takes: when there are more, the last of those shown and the
 * rest go together in `merged`, which looks as the one of them that matters most. With room for one,
 * all of them go together. */
export function fit(blocks: Block[], room: number): { shown: Block[]; merged: Block[] } {
  if (blocks.length <= room) return { shown: blocks, merged: [] };
  const n = room <= 1 ? 0 : room - 1;
  return { shown: blocks.slice(0, n), merged: blocks.slice(n) };
}

export type Timed = Block & { time: string };
/** Of a block at a time, what it is drawn from and to; and when it can be done from on the day it is due, which its
 * due time can't come before (docs/design/dates.md#可做时间). */
export type Drawn = Pick<Timed, "time" | "start" | "part"> & { opens?: string };
/** Drawn among the hours: at a time, not across days. */
export const timed = (b: Block): b is Timed => b.time !== null && !b.across;

/** The minutes of its day a block is from and till: its span, from midnight for the piece it ends on and till midnight for the one it
 * starts on; with no start, when it is due, both. */
export const spanOf = (b: Drawn) => [b.part === "tail" ? 0 : minutesOf(b.start ?? b.time), b.part === "head" ? DAY : minutesOf(b.time)] as const;

/** The minutes `[from, to)` of its day a block is drawn over: its span, or, with no start, half an hour from when it is due; as much of
 * it as is `shown`, at least `least` of them, for its title to be read. */
export function drawnOver(b: Drawn, least = 0, [first, last]: Shown = WHOLE): [from: number, to: number] {
  const [start, end] = spanOf(b);
  const from = Math.max(first, start);
  const to = Math.max(from + (start === end ? Math.max(least, HALF) : least), Math.min(last, end));
  return to > last ? [from - (to - last), last] : [from, to];
}

/** The hours folded away before those shown, or after. */
export type Fold = "early" | "late";

/** The fold all of a block is in, if any. */
export function foldOf(b: Drawn, [first, last]: Shown): Fold | undefined {
  const [from, to] = spanOf(b);
  return from < first && to <= first ? "early" : from >= last ? "late" : undefined;
}

/** The minute of its day a block's `edge` is at: its start or when it is due; with no start, half an hour is drawn from when it is due. */
export function edgeAt(b: Drawn, edge: "top" | "bottom"): number {
  const due = minutesOf(b.time);
  if (edge === "bottom") return b.part || b.start !== undefined ? due : due + HALF;
  return b.part === "tail" ? 0 : b.start === undefined ? due : minutesOf(b.start);
}

/** The start and due time of block `b` with its `edge` dragged to minute `to` of the day (docs/ui/drag.md): moved by half hours, so
 * that each keeps its minutes, the nearest there that can be: a start before the due time, a due time before midnight and not before it
 * `opens`, both within what is `shown`, some of it in sight still. One with no start gets one: where its top is, or is dragged to. Of a span within a day ending the day after it starts, only
 * the start of the piece it starts on and the end of the one it ends on, the start left as it is (`undefined`). None where it stays as
 * it is. */
export function resized(b: Drawn, edge: "top" | "bottom", to: number, [first, last]: Shown = WHOLE): { start: string | undefined; due: string } | null {
  if (b.part === (edge === "top" ? "tail" : "head")) return null;
  const [was, start, due] = [edgeAt(b, edge), edgeAt(b, "top"), minutesOf(b.time)];
  const opens = b.opens === undefined ? 0 : minutesOf(b.opens);
  const can = (m: number) => (edge === "top" ? m >= first && m < Math.min(b.part ? DAY : due, last) : m > Math.max(start, first) && m >= opens && m <= last);
  let by = Math.round((to - was) / HALF);
  while (by && !can(was + by * HALF)) by -= Math.sign(by);
  if (!by) return null;
  const at = was + by * HALF;
  return edge === "top" ? { start: timeAt(at), due: b.time } : { start: b.part ? undefined : timeAt(start), due: timeAt(Math.min(at, DAY - 1)) };
}

/** Where a block goes on its day: over minutes `[from, to)`, `i`th of `k` side by side. */
export type Placed = { from: number; to: number; i: number; k: number } & ({ block: Timed } | { merged: Timed[] });

/** What each of a day's `blocks` is drawn over of the minutes `shown`, at least `least` of them, but those folded away: the first to start first,
 * the longer of those starting together. One with no start, whose half hour is made up, ends where the next begins, if within it. */
export function spread(blocks: Timed[], least = 0, shown = WHOLE): { block: Timed; from: number; to: number }[] {
  const spans = blocks
    .filter((b) => !foldOf(b, shown))
    .map((block) => ({ block, span: drawnOver(block, least, shown) }))
    .sort((a, b) => a.span[0] - b.span[0] || b.span[1] - a.span[1]);
  return spans.map(({ block, span: [from, to] }) => {
    const [start, end] = spanOf(block);
    const next = start === end ? spans.find((s) => s.span[0] > from) : undefined;
    return { block, from, to: next ? Math.min(to, Math.max(from + least, next.span[0])) : to };
  });
}

/** A day's `blocks` as they are `spread` over the minutes `shown`: those overlapping go side by side, each in the first column free when it
 * starts, the longer first of those starting together, splitting the day's width; with more columns than `room` takes, those past the last but one go
 * together in it, from the first of them to start to the last to end, looking as the one that matters
 * most. With room for one, all overlapping go together. */
export function layOut(blocks: Timed[], room: number, least = 0, shown = WHOLE): Placed[] {
  const placed: Placed[] = [];
  let group: { block: Timed; from: number; to: number; column: number }[] = [];
  let ends: number[] = [];
  const close = () => {
    const k = ends.length;
    if (k <= room) {
      for (const { block, from, to, column } of group) placed.push({ block, from, to, i: column, k });
    } else {
      const shown = group.filter((g) => g.column < room - 1);
      const merged = group.filter((g) => g.column >= room - 1);
      for (const { block, from, to, column } of shown) placed.push({ block, from, to, i: column, k: room });
      placed.push({ merged: merged.map((g) => g.block), from: Math.min(...merged.map((g) => g.from)), to: Math.max(...merged.map((g) => g.to)), i: room - 1, k: room });
    }
    group = [];
    ends = [];
  };
  for (const { block, from, to } of spread(blocks, least, shown)) {
    if (group.length && from >= Math.max(...ends)) close();
    let column = ends.findIndex((end) => end <= from);
    if (column < 0) column = ends.push(to) - 1;
    else ends[column] = to;
    group.push({ block, from, to, column });
  }
  if (group.length) close();
  return placed;
}

/** What matters most of `blocks`. */
export const firstLook = (blocks: Block[]): Look => LOOKS[Math.min(...blocks.map((b) => LOOKS.indexOf(b.look)))];

/** Where the grid opens, in minutes from midnight: this week, an hour and a half before now; another,
 * an hour before the first thing at a time that week, where it is drawn from; with none, 8:00. */
export function opensAt(week: Map<string, Block[]>, now: Date, today: string): number {
  if (week.has(today)) return Math.max(0, now.getHours() * 60 + now.getMinutes() - 90);
  const times = [...week.values()].flat().flatMap((b) => (timed(b) ? [b.part === "tail" ? "00:00" : (b.start ?? b.time)] : []));
  return times.length ? Math.max(0, minutesOf(times.reduce((a, b) => (b < a ? b : a))) - 60) : 8 * 60;
}
