// 改期: a task due on another day, as the menus, dragging and the reminder cards move it (docs/ui.md#改期).

import type { Due } from "../api/types/Due";
import type { Occurrence } from "../api/types/Occurrence";
import type { Op } from "../api/types/Op";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import { UserError, tr } from "../i18n";
import { dueDefaults, fromDefaults } from "../remind-settings";
import { type Board, type Dated, dueAfter, makes } from "./board";
import { follow, inOrder } from "./dates";
import { byClock, daysBefore, fromMoved, movedAlong, nextStart, occurrence, plus, usual } from "./repeat";

/** Whether it repeats until before `date`, which it cannot then be due on. */
export function pastUntil(t: Task, date: string) {
  const until = t.due?.repeat?.until;
  return !!until && until < date;
}

/** `t` due on `date`, at `time`, with none for `null`, but for one repeating by the clock, or as it is for none given; its span moved whole, when it
 * can be done from as far, a repeating one's this time only (docs/ui/drag.md). One with no due date yet gets the reminders a new
 * one does. None when it is due then already. */
export function rescheduled(board: Board, t: Task, date: string, time?: string | null): Op | null {
  const due = t.due;
  // Due some days after its prerequisites, it keeps the time and reminders, now on a day of its own.
  const was = due ?? t.due_after;
  const at = time === undefined || (time === null && due && byClock(due)) ? was?.time : (time ?? undefined);
  // Due some days after its prerequisites, it is due that day from now on, even the day worked out.
  if (due && !t.due_after && date === due.date && at === due.time) return null;
  let repeat = due?.repeat;
  if (due && repeat?.from === "due") {
    const { moved_from: _, ...rest } = repeat;
    repeat = date === usual(due) ? rest : { ...rest, moved_from: usual(due) };
  }
  const others = (t.start_reminders?.length ?? 0) + (t.remind_at?.length ?? 0);
  // Those by the start of its span follow it as those by the due date follow that.
  const span = due && fromMoved(due, date, at);
  const byFrom = span ? inOrder(follow(due.from?.reminders ?? [], !!due.from?.time, !!span.time, fromDefaults(board), others + (was?.reminders?.length ?? 0)), span.time) : [];
  const reminders = inOrder(follow(was?.reminders ?? [], was ? !!was.time : null, !!at, dueDefaults(board), others + byFrom.length), at);
  const from = span && { ...span, ...(byFrom.length && { reminders: byFrom }) };
  const moved: Due = { date, ...(at && { time: at }), ...(reminders.length && { reminders }), ...(repeat && { repeat }), ...(from && { from }) };
  // By the days, and by the minutes where both had a time and keep one. Repeating by its due date, it
  // goes along only where the later times still start where they would (docs/design/repeat.md#重复).
  let start = {};
  if (t.start && due) {
    const to = movedAlong({ date: t.start, time: t.start_time }, due, moved);
    if (repeat?.from !== "due" || nextStart(moved, to.date, to.time, date) === nextStart(due, t.start, t.start_time, date)) start = { start: to.date, ...(to.time && { start_time: to.time }) };
  } else if (t.start && t.start >= date) {
    // Not to start after it is due: that day, by its time at the latest.
    const late = !!t.start_time && !!at && t.start_time > at;
    if (t.start > date || late) start = { start: date, ...(late && { start_time: at }) };
  }
  return { op: "task.update", id: t.id, due: moved, ...start };
}

/** What puts off the tasks after `t` where it is due later than the first of them is to be done by
 * (docs/design/dates.md#后续一并顺延): that one by as few `days` as have `t` due in time, and the others by as many, the time
 * between them as it was, each at its own time of day. `late` can't be, repeating until before then. None where `t` is due in
 * time, or none can be. */
export function putOff(board: Board, t: Task): { days: number; ops: Op[]; late: number } | null {
  const after = board.toMakeAfter(t);
  if (t.done_at !== null || !t.due || !after.length || !dueAfter({ ...t, due: t.due }, after[0])) return null;
  const by = makes(after[0]);
  // Due on the same day, it may still be past the time.
  const days = daysBefore(by.date, t.due.date) + ((t.due.time ?? "24:00") > (by.time ?? "24:00") ? 1 : 0);
  const to = (a: Dated) => plus(a.due.date, days);
  const ops = after.flatMap((a) => (pastUntil(a, to(a)) ? [] : (rescheduled(board, a, to(a)) ?? [])));
  return ops.length ? { days, ops, late: after.length - ops.length } : null;
}

/** What moves `task` to `date` from a reminder card (docs/desktop.md#弹窗提醒), the reminder being of time
 * `was` of a repeating one: nothing once it is done, gone, or on to another time. */
export function movedFromCard(board: Board, task: TaskId, was: Occurrence | undefined, date: string): Op[] {
  const t = board.task(task);
  const now = t && occurrence(t);
  if (!t || t.done_at !== null || (was && (now?.due !== was.due || now.completions !== was.completions))) return [];
  if (pastUntil(t, date)) throw new UserError(tr("重复到不能早于截止"));
  const op = rescheduled(board, t, date);
  return op ? [op] : [];
}
