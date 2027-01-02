// Changes to the records of repeating tasks' times done.

import { tr } from "../../i18n";
import { compareCompletion } from "../board";
import { completionKey } from "../data";
import { byClock, moveTo, nextDue, shifted } from "../repeat";
import { type Cx, type OpOf, Rejected } from "./cx";
import { getTask } from "./places";
import { deleteCompletion, recordCompletion } from "./records";
import { updateTask } from "./tasks";

export function completionUpdate(cx: Cx, op: OpOf<"completion.update">) {
  const before = getTask(cx, op.task_id);
  const old = cx.d.completions.get(completionKey(op));
  if (!old || old.deleted) throw new Rejected("not_found", tr("该完成记录不存在"));
  if (op.done < "1970-01-01") throw new Rejected("invalid", tr("完成日期不能早于 1970-01-01"));
  if (op.done > cx.local.today) throw new Rejected("invalid", tr("完成日期不能晚于今天"));
  if (op.done === old.done) return;
  const others = [...cx.d.completions.values()].filter((c) => c.task_id === op.task_id && c !== old);
  const latest = !others.some((c) => compareCompletion(c, old) > 0);
  const t = { ...before };
  deleteCompletion(cx, old);
  recordCompletion(cx, { ...old, done: op.done });
  if (t.completions) t.completions = { ...t.completions, last: others.reduce((last, c) => c.done > last ? c.done : last, op.done) };
  // By the clock, it went on from a time of day, which the record doesn't keep.
  if (latest && t.due?.repeat?.from === "done" && !byClock(t.due)) {
    const next = nextDue(t.due.repeat, op.due, op.done);
    const date = next ?? op.due;
    if (t.start) t.start = shifted(t.start, t.due.date, date);
    if (next) {
      t.due = moveTo(t.due, date);
    } else {
      const { repeat, ...due } = t.due;
      t.due = moveTo(due, date);
      t.done_at = cx.now;
    }
  }
  updateTask(cx, before, t);
}

export function completionDeleteOrRestore(cx: Cx, op: OpOf<"completion.delete" | "completion.restore">) {
  // The record alone: how often the task was done stays as doing it and undoing that left it, which undoing
  // goes by; what is shown leaves deleted records out (`Board.completionsOf`, docs/design/repeat.md#重复).
  const deleted = op.op === "completion.delete";
  getTask(cx, op.task_id);
  const old = cx.d.completions.get(completionKey(op));
  if (!old) throw new Rejected("not_found", tr("该完成记录不存在"));
  if (!!old.deleted === deleted) return;
  deleteCompletion(cx, old);
  const { deleted: _, ...kept } = old;
  recordCompletion(cx, deleted ? { ...kept, deleted } : kept);
}
