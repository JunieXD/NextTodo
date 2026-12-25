// Changes to tasks, and to what the user has on them of their own.

import type { Completion } from "../../api/types/Completion";
import type { FolderId } from "../../api/types/FolderId";
import type { NextOrder } from "../../api/types/NextOrder";
import type { ReminderHandle } from "../../api/types/ReminderHandle";
import type { Task } from "../../api/types/Task";
import type { TaskId } from "../../api/types/TaskId";
import { tr } from "../../i18n";
import { same } from "../data";
import { MAX_UNTIL, timesInOrder } from "../dates";
import { firstKeys, lastKey } from "../keys";
import { movedOn, nextDue, nextStart, occurrence } from "../repeat";
import { deleteAttachment } from "./attachments";
import { bothDue, byStart, checkDoneAt, checkRepeat, checkTask, dueAfter, fitStart, listed, retag } from "./check";
import { type Cx, type OpOf, push, Rejected } from "./cx";
import { cutDependency } from "./dependencies";
import { type Space, areaAt, edits, getFolder, getTask, seenTask, spaceOf, stays } from "./places";
import { deleteCompletion, nextAgain, recordCompletion } from "./records";

export function taskCreate(cx: Cx, op: OpOf<"task.create">) {
  if (cx.d.tasks.has(op.id)) throw new Rejected("conflict", tr("事项 ID 已存在"));
  if (op.due && op.due_after) throw bothDue();
  if (op.done_at !== undefined) {
    checkDoneAt(op.done_at, cx.now);
    if (!op.done) throw new Rejected("invalid", tr("新建事项时，仅标为完成的事项可指定完成时间"));
    if (op.due?.repeat) throw new Rejected("invalid", tr("重复的事项须修改完成记录中的日期"));
  }
  const folder = op.folder_id ?? null;
  if (folder) getFolder(cx, folder);
  const keys = [...cx.d.tasks.values()].filter((t) => t.folder_id === folder).map((t) => t.sort_key);
  const assignees = [...new Set(op.assignees)].sort();
  checkAssignees(spaceOf(cx, folder), assignees);
  createTask(cx, {
    id: op.id,
    number: 0,
    folder_id: folder,
    title: op.title,
    description: op.description ?? "",
    done_at: op.done ? (op.done_at ?? cx.now) : null,
    dropped: false,
    start: op.start ?? null,
    start_time: op.start_time,
    start_reminders: byStart(op.start_time, op.start_reminders ?? []),
    remind_at: listed(timesInOrder(op.remind_at ?? [])),
    due_after: op.due_after,
    due: op.due ?? null,
    sort_key: op.sort_key ?? newTaskKey(cx, folder, keys),
    assignees,
    tags: listed(retag([], op.tags ?? [], [])),
    starred: op.starred || undefined,
    created_at: cx.now,
    updated_at: cx.now,
    created_by: cx.me,
    updated_by: cx.me,
    created_via: null,
    updated_via: null,
  });
}

export function taskUpdate(cx: Cx, op: OpOf<"task.update">) {
  const before = getTask(cx, op.id);
  const t = { ...before };
  if (op.folder_id !== undefined) t.folder_id = op.folder_id;
  if (op.title !== undefined) t.title = op.title;
  if (op.description !== undefined) t.description = op.description;
  if (op.start !== undefined) {
    // The time goes with the date; a new date keeps it.
    if (op.start === null) t.start_time = undefined;
    t.start = op.start;
  }
  if (op.start_time !== undefined) t.start_time = op.start_time ?? undefined;
  t.start_reminders = op.start_reminders ? byStart(t.start_time, op.start_reminders) : fitStart(t);
  if (op.remind_at) t.remind_at = listed(timesInOrder(op.remind_at));
  if (op.due !== undefined && op.due_after !== undefined) throw bothDue();
  if (op.due !== undefined) {
    // As given, before doing it the last time could take the repeat away.
    checkRepeat(t.title, op.due);
    t.due = op.due;
    t.due_after = undefined;
    t.unlocked_on = undefined;
  }
  if (op.due_after !== undefined) {
    // As in mutate/tasks.rs: turned to or from counting after the prerequisites, the due date goes.
    if (!t.due_after !== (op.due_after === null)) {
      t.unlocked_on = undefined;
      t.due = null;
    }
    t.due_after = op.due_after ?? undefined;
  }
  if (op.paused !== undefined) {
    if (op.paused && t.done_at !== null) throw new Rejected("invalid", tr("只有待办的事项能暂停"));
    t.paused = op.paused || undefined;
  }
  if (op.pause_note !== undefined) {
    if (op.pause_note !== null && !t.paused) throw new Rejected("invalid", tr("只有暂停的事项能写在等什么"));
    t.pause_note = op.pause_note ?? undefined;
  }
  if (op.sort_key !== undefined) t.sort_key = op.sort_key;
  // Moved in with no place given, it goes where a new task there would, as in mutate/tasks.rs.
  else if (t.folder_id !== before.folder_id) {
    if (t.folder_id) getFolder(cx, t.folder_id);
    t.sort_key = newTaskKey(cx, t.folder_id, [...cx.d.tasks.values()].filter((x) => x.folder_id === t.folder_id).map((x) => x.sort_key));
  }
  if (op.assign?.length || op.unassign?.length) {
    if (t.folder_id !== before.folder_id && t.folder_id) getFolder(cx, t.folder_id);
    checkAssignees(spaceOf(cx, t.folder_id), op.assign ?? []);
    t.assignees = [...new Set([...t.assignees, ...(op.assign ?? [])])].filter((u) => !op.unassign?.includes(u)).sort();
  }
  if (op.tag?.length || op.untag?.length) t.tags = listed(retag(t.tags ?? [], op.tag ?? [], op.untag ?? []));
  if (op.starred !== undefined) t.starred = op.starred || undefined;
  if (op.done_at !== undefined) {
    checkDoneAt(op.done_at, cx.now);
    if (t.due?.repeat) throw new Rejected("invalid", tr("重复的事项须修改完成记录中的日期"));
    if (op.done === false || (op.done !== true && t.done_at === null)) {
      throw new Rejected("invalid", tr("仅已结束或标为完成的事项可指定完成时间"));
    }
  }
  let record: Completion | undefined;
  // Done from a list behind the task: that time of a repeating one is done already, or gone
  // (docs/api.md#改动).
  const time = occurrence(before);
  const behind = !!op.occurrence && (!!t.paused || (!!time && (op.occurrence.due !== time.due || op.occurrence.completions !== time.completions)));
  // One that doesn't repeat ends, whether paused or not; when a repeating one goes on from is told as it is resumed.
  if (op.done && t.paused && t.due?.repeat && !op.occurrence) throw new Rejected("invalid", tr("“{{title}}”已暂停，请先恢复", { title: t.title }));
  // Done once given up, it was done after all, ending when it did; not a time of a repeating one
  // a list behind showed, which giving it up ended (docs/api.md#改动).
  if (op.done && t.dropped) {
    if (!op.occurrence) t.dropped = false;
  }
  else if (op.done !== undefined && op.done !== (t.done_at !== null) && !(op.done && behind)) {
    t.dropped = false;
    const repeat = t.due?.repeat;
    // Done, a repeating task stays open, due next time; done the last time, it is done
    // (docs/design/repeat.md#重复).
    if (op.done && t.due && repeat) {
      if (!op.today) throw new Rejected("invalid", tr("完成重复的事项须提供今天的日期"));
      record = { task_id: t.id, due: t.due.date, done: op.today, again: nextAgain(cx, t.id, t.due.date) };
      const date = nextDue(repeat, t.due.date, op.today);
      if (date) {
        // When it can be done from keeps as far before it, at the same time
        // (docs/design/dates.md#可做时间); the span moves with it.
        if (t.start) t.start = nextStart(t.due, t.start, t.start_time, date);
        t.due = movedOn(t.due, date);
      } else {
        const { repeat: ended, ...rest } = t.due;
        t.due = rest;
        t.done_at = cx.now;
      }
      t.completions = { count: (t.completions?.count ?? 0) + 1, last: op.today };
    } else t.done_at = op.done ? cx.now : null;
  }
  if (op.done_at !== undefined) t.done_at = op.done_at;
  updateTask(cx, before, t);
  if (record) recordCompletion(cx, record);
}

export function taskDrop(cx: Cx, op: OpOf<"task.drop">) {
  const before = getTask(cx, op.id);
  // Done already, it ends given up as it did; for good, with no next time (docs/design.md#放弃).
  const t = { ...before, done_at: before.done_at ?? cx.now, dropped: true };
  if (t.due?.repeat) {
    const { repeat, ...rest } = t.due;
    t.due = rest;
  }
  updateTask(cx, before, t);
}

export function taskDelete(cx: Cx, op: OpOf<"task.delete">) {
  getTask(cx, op.id);
  deleteTask(cx, op.id);
}

export function reminderHandle(cx: Cx, op: OpOf<"reminder.handle">) {
  if (op.until !== undefined && (op.until <= op.at || op.until > MAX_UNTIL)) throw new Rejected("invalid", tr("推迟到的时刻须晚于提醒的时刻，不晚于 9999 年"));
  const t = seenTask(cx, op.task);
  if (!t) throw new Rejected("not_found", tr("事项不存在"));
  // Ended, it has none to handle, nor once reopened.
  if (t.done_at !== null) return;
  const was = cx.d.reminder_handles.get(op.task);
  let { until, asked } = op;
  // One asked for still comes once one before it is seen, unless that is the one it was asked for with, as it is
  // called off; and put off, it is still asked for. A notification says neither.
  if (was?.asked) {
    if (until === undefined && was.at !== op.at && was.until! > op.at) ({ until, asked } = was);
    else if (until !== undefined && was.until === op.at) asked = true;
  }
  const after: ReminderHandle = { task: op.task, at: op.at, ...(until !== undefined && { until, ...(asked && { asked }) }) };
  if (!same(was, after)) push(cx, { kind: "reminder_handle", before: was ?? null, after });
}

export function nextOrder(cx: Cx, op: OpOf<"next.order">) {
  if (!seenTask(cx, op.task)) throw new Rejected("not_found", tr("事项不存在"));
  const was = cx.d.next_order.get(op.task);
  const after: NextOrder = { task: op.task, sort_key: op.sort_key };
  if (!same(was, after)) push(cx, { kind: "next_order", before: was ?? null, after });
}

/** As mutate/tasks.rs has it: where a task made in `folder`, among `keys`, with no place given goes. */
function newTaskKey(cx: Cx, folder: FolderId | null, keys: string[]): string {
  if (cx.d.prefs?.new_tasks === "bottom") return lastKey(keys);
  let left = cx.tops.get(folder);
  if (!left) cx.tops.set(folder, (left = firstKeys(keys, cx.unplaced.get(folder)!)));
  return left.shift()!;
}

export function createTask(cx: Cx, task: Task) {
  const t = dueAfter(task);
  checkTask(t);
  const space = spaceOf(cx, t.folder_id);
  push(cx, { kind: "task", before: null, after: { ...t, assignees: t.assignees.filter((u) => space.root && edits(space, u)) } });
}

/** Changes a task. One moved into or out of a shared folder loses its dependencies on what stays behind and the
 * assignees who can't see it now, and belongs to the owner of where it is. */
export function updateTask(cx: Cx, before: Task, changed: Task) {
  const given = dueAfter(changed);
  // Paused only while it is to do (docs/design.md#暂停), however it came to end, and with a note only while paused.
  const paused = given.paused && given.done_at === null;
  const after = paused || !(given.paused || given.pause_note) ? given : { ...given, paused: undefined, pause_note: undefined };
  if (same(before, after)) return;
  checkTask(after);
  if (after.folder_id !== before.folder_id && after.folder_id !== null) getFolder(cx, after.folder_id);
  const [from, to] = [spaceOf(cx, before.folder_id), spaceOf(cx, after.folder_id)];
  if (after.folder_id !== before.folder_id) stays(areaAt(cx, before.folder_id), areaAt(cx, after.folder_id));
  if (from.root !== to.root) {
    for (const dep of [...cx.d.dependencies.values()]) if (dep.before === before.id || dep.after === before.id) cutDependency(cx, dep);
  }
  const t = { ...after, assignees: after.assignees.filter((u) => to.root && edits(to, u)) };
  // The number the new owner gives it, or gives back, comes with the server's copy.
  if (to.owner !== from.owner) t.number = 0;
  push(cx, { kind: "task", before, after: { ...t, updated_at: cx.now, updated_by: cx.me, updated_via: null } });
  // Done, or a time of it done or moved, its reminders seen or put off count no more, nor once it is reopened, nor as
  // the next time's at the same moment (docs/design/dates.md#提醒).
  const movedOn = (before.done_at === null && t.done_at !== null) || !same(occurrence(before), occurrence(t));
  const handled = movedOn && cx.d.reminder_handles.get(t.id);
  if (handled) push(cx, { kind: "reminder_handle", before: handled, after: null });
}

export function deleteTask(cx: Cx, id: TaskId) {
  for (const dep of [...cx.d.dependencies.values()].filter((dep) => dep.before === id || dep.after === id)) {
    push(cx, { kind: "dependency", before: dep, after: null });
  }
  for (const a of [...cx.d.attachments.values()]) if (a.task_id === id) deleteAttachment(cx, a);
  for (const c of [...cx.d.completions.values()]) if (c.task_id === id) deleteCompletion(cx, c);
  for (const b of [...cx.d.plugin_badges.values()]) if (b.task === id) push(cx, { kind: "plugin_badge", before: b, after: null });
  const handled = cx.d.reminder_handles.get(id);
  if (handled) push(cx, { kind: "reminder_handle", before: handled, after: null });
  const placed = cx.d.next_order.get(id);
  if (placed) push(cx, { kind: "next_order", before: placed, after: null });
  push(cx, { kind: "task", before: getTask(cx, id), after: null });
}

/** The people `users` may be assigned to a task in `space`: some of those it is shared with. */
function checkAssignees(space: Space, users: string[]) {
  if (!users.length) return;
  if (!space.root) throw new Rejected("invalid", tr("仅共享文件夹中的事项可设负责人"));
  if (!users.every((u) => edits(space, u))) throw new Rejected("invalid", tr("负责人须是该文件夹的共享人或可编辑的成员"));
}
