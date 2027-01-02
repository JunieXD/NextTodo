// What can be done to tasks from anywhere: complete or reopen, move, copy, delete, open or close, link.

import type { Due } from "../api/types/Due";
import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import { v7 as uuidv7 } from "uuid";
import { useLocation } from "wouter";
import { inWidget } from "../desktop";
import { newTaskKeys } from "../domain/keys";
import { copyTasks } from "../domain/copy";
import { checkPauseNote } from "../domain/text";
import { daysText, follow, formatSpan, inOrder, isoDate, momentOf, startLabel, took, upperFirst } from "../domain/dates";
import { dueDefaults, fromDefaults } from "../remind-settings";
import { occurrence, resumeOp, skipOp, skippable } from "../domain/repeat";
import { useCommit, useCommitCopy, useSession, useUndo } from "../session";
import { useFeedback } from "../ui/feedback";
import { useWide } from "../ui/hooks";
import { inPlain } from "../ui/lazy-markdown";
import { useMarking } from "./marks";
import { folderUrl, useSelection } from "./nav";
import type { RowActions } from "./rows";
import { momentLabel, remindLater, toCome } from "../domain/reminders";
import { pastUntil, putOff, rescheduled } from "../domain/reschedule";
import { dayLabel, sameDue } from "./reschedule";
import { lost } from "./share";
import { tr } from "../i18n";
import { useCopy } from "../ui/clipboard";
import { playDone } from "../ui/sounds";
import { type PagedFilter, doneWith, listedIn, nextFilter, pageFilter, putOn } from "../next-filter";

/** “解锁“写周报””, “解锁 3 项”, or nothing. */
const unlocking = (unlocked: Task[]) => (unlocked.length === 1 ? tr("解锁“{{title}}”", { title: unlocked[0].title }) : unlocked.length ? tr("解锁 {{count}} 项", { count: unlocked.length, context: "snack" }) : "");

export function useTaskActions(): RowActions & {
  link(before: TaskId, after: TaskId): void;
  linkNew(task: Task, dir: "pred" | "succ", title: string, folder: FolderId | null): void;
  unlink(before: TaskId, after: TaskId): void;
  resize(t: Task, start: string | undefined, due: string): void;
  putOn(t: Task, to: PagedFilter): void;
} {
  const { store } = useSession();
  const commit = useCommit();
  const commitCopy = useCommitCopy();
  const undo = useUndo();
  const { snack, confirm, choose, prompt } = useFeedback();
  const copyText = useCopy();
  const marking = useMarking();
  const { selected, select, close } = useSelection();
  const [location, navigate] = useLocation();
  const wide = useWide();
  const board = () => store.getView().board;

  const undoLastDone = (t: Task) => {
    const r = commit([{ op: "completion.undo", task_id: t.id }]);
    if (r) snack({ text: tr("已撤销上一次完成"), action: tr("撤销"), onAction: () => undo(r.id) });
  };

  /** Completes the task or reopens it; `endRepeat` stops a repeating one so that it is done, rather
   * than due next time. */
  const setDone = async (task: Task, endRepeat: boolean) => {
    const t = board().task(task.id);
    if (!t) return;
    const completing = t.done_at === null;
    // A time a repeating task was done, as a row shows it a moment after, ticked: taking it back
    // (docs/ui.md#交互细节).
    if (!endRepeat && task.done_at !== null && completing && t.due?.repeat) return undoLastDone(t);
    if (completing && board().status(t) === "waiting") {
      const on = board().waitingOn(t);
      const waits = [on > 0 && tr("尚有 {{count}} 项前置未完成", { count: on }), board().notStarted(t) && startLabel(t.start!, t.start_time, new Date()),
      ];
      const ok = await confirm({
        title: on > 0 ? tr("前置尚未完成") : tr("未到可做时间"),
        body: tr("“{{title}}”{{v1}}，仍要标为完成吗？", { title: t.title, v1: waits.filter(Boolean).join(tr("，")) }),
        ok: tr("标为完成"),
      });
      if (!ok) return;
      // A repeating one paused elsewhere meanwhile can only end (docs/design.md#暂停).
      const now = board().task(t.id);
      if (!endRepeat && now?.paused && now.due?.repeat) return void snack(tr("“{{title}}”已暂停，请先恢复", { title: t.title }));
    }
    const before = board().next();
    const readyBefore = new Set(before.map((x) => x.id));
    // Of what “接下来” lists, whether any is left for today: the next time of a repeating task done today isn't.
    const left = (ready: Task[]) => {
      const [listed, done] = [listedIn(board(), nextFilter(board())), doneWith(board())];
      return ready.some((x) => listed(x) && !done(x));
    };
    const leftBefore = left(before);
    const by = board().dueBy().get(t.id);
    // Ending the repeat keeps the rest of the due date.
    let ended: Due | null = null;
    if (endRepeat && t.due?.repeat) {
      const { repeat, ...rest } = t.due;
      ended = rest;
    }
    const repeating = completing && !ended && t.due?.repeat !== undefined;
    const r = commit([
      {
        op: "task.update",
        id: t.id,
        done: completing,
        ...(ended && { due: ended }),
        // The day here: a repeating task's next due date counts from it, as does a due date some days
        // after this is done, also once sent later. The time done is the one seen, not one after it
        // done meanwhile elsewhere.
        ...(completing && { today: isoDate(new Date()) }),
        ...(repeating && { occurrence: occurrence(t) }),
      },
    ]);
    if (!r) return;
    if (!completing) {
      marking.pop(t.id);
      snack({ text: tr("已重新打开“{{title}}”", { title: t.title }), action: tr("撤销"), onAction: () => undo(r.id) });
      return;
    }
    const after = board().next();
    const unlocked = after.filter((x) => !readyBefore.has(x.id));
    // Done meanwhile elsewhere, or that time of it, it changed nothing.
    if (r.effects.length) playDone({ clear: leftBefore && !left(after), unlock: unlocked.length > 0 });
    // Done the last time, a repeating task is done for good (docs/design/repeat.md#重复).
    const last = repeating && board().task(t.id)?.done_at !== null;
    if (repeating && !last) {
      // This time stays a moment, done, as a task done does, before the next takes its place.
      marking.completed(
        t.id,
        unlocked.map((x) => x.id),
        by,
        { ...t, done_at: Date.now() },
      );
      const text = [tr("下一次：{{v1}}", { v1: formatSpan(board().task(t.id)!.due!, new Date()) }), unlocking(unlocked)].filter(Boolean).join(tr("，"));
      snack({ text, more: marking.viewing(unlocked), action: tr("撤销"), onAction: () => undo(r.id) });
      return;
    }
    marking.completed(
      t.id,
      unlocked.map((x) => x.id),
      by,
    );
    const unlocks = unlocking(unlocked);
    const duration = took(board().task(t.id)!);
    const spent = duration && tr("用时 {{duration}}", { duration });
    const text = last
      ? (unlocks ? tr("已完成最后一次，{{unlocks}}", { unlocks }) : tr("“{{title}}”已完成最后一次", { title: t.title }))
      : (unlocks ? [spent, upperFirst(unlocks)] : [tr("已完成“{{title}}”", { title: t.title }), spent]).filter(Boolean).join("\n");
    snack({ text, more: marking.viewing(unlocked), action: tr("撤销"), onAction: () => undo(r.id) });
  };

  /** Asks what a task is paused for, `was` till now; empty for nothing said, `null` as it is called off. */
  const askPause = (title: string, ok: string, hint?: string, was?: string) =>
    prompt({ title, label: tr("在等什么（可不填）"), value: was, placeholder: tr("如：房东回复"), hint, ok, check: checkPauseNote });

  /** Takes a paused task up again, a past due date of a repeating one moving on from today (docs/design.md#暂停). */
  const resume = (task: Task) => {
    const t = board().task(task.id);
    if (!t) return;
    const op = resumeOp(t, momentOf(new Date()));
    const r = commit([op]);
    if (!r) return;
    const text = op.due ? tr("已恢复，下一次：{{v1}}", { v1: formatSpan(op.due, new Date()) }) : tr("已恢复");
    snack({ text, action: tr("撤销"), onAction: () => undo(r.id) });
  };

  /** Puts off the tasks after `task`, which is due later than the first of them is to be done by
   * (docs/design/dates.md#后续一并顺延). */
  const putOffAfter = (task: Task) => {
    const t = board().task(task.id);
    const off = t && putOff(board(), t);
    const r = off && commit(off.ops);
    if (!r) return;
    const text = [tr("已将 {{count}} 项后续顺延 {{days}}", { count: off.ops.length, days: daysText(off.days) }), off.late > 0 && tr("{{count}} 项重复到早于这天，未改", { count: off.late })].filter(Boolean).join(tr("，"));
    snack({ text, action: tr("撤销"), onAction: () => undo(r.id) });
  };

  /** Moves a repeating task on to its next time, this one not counted as done (docs/design/repeat.md#重复). */
  const skip = (task: Task) => {
    const t = board().task(task.id);
    const op = t && skipOp(t, momentOf(new Date()));
    if (!op?.due) return;
    const moved = op.due;
    const readyBefore = new Set(board().next().map((x) => x.id));
    const r = commit([op]);
    if (!r) return;
    // Skipped while its time had begun, the tasks after it can start, as when it is done.
    const unlocked = board()
      .next()
      .filter((x) => !readyBefore.has(x.id));
    marking.flash(unlocked.map((x) => x.id));
    const text = [tr("已跳过，下一次：{{v1}}", { v1: formatSpan(moved, new Date()) }), unlocking(unlocked)].filter(Boolean).join(tr("，"));
    snack({ text, more: marking.viewing(unlocked), action: tr("撤销"), onAction: () => undo(r.id) });
  };

  return {
    // Opening the open task again closes it.
    open: (t) => (selected === t.id ? close() : select(t.id)),

    /** On a computer the middle column turns to the folder, with the details as they are; on a phone
     * the folder's page takes the place of the details. The same page again is no step back. */
    reveal(t) {
      const to = folderUrl(t.folder_id);
      const url = wide && selected ? `${to}?t=${selected}` : to;
      if (location === to) navigate(url, { replace: true, state: { ...history.state, reveal: t.id } });
      else navigate(url, { replace: !wide && history.state?.sheet === true, state: { reveal: t.id } });
    },

    // Paused, in an archived folder too, it is taken up again rather than done (docs/design.md#暂停).
    toggle: (t) => (t.paused ? resume(t) : setDone(t, false)),
    resume: (t) => resume(t),

    /** Pauses it: the tasks after a repeating one no longer wait for it; one that doesn't repeat often waits for something,
     * which it can say. */
    async pause(task) {
      const note = task.due?.repeat ? "" : await askPause(tr("暂停“{{title}}”", { title: task.title }), tr("暂停"), tr("暂停期间不进“接下来”、日历和小组件，也不提醒。"));
      if (note === null) return;
      const t = board().task(task.id);
      if (!t || t.done_at !== null) return;
      const readyBefore = new Set(board().next().map((x) => x.id));
      const r = commit([{ op: "task.update", id: t.id, paused: true, ...(note && { pause_note: note }) }]);
      if (!r) return;
      const unlocked = board()
        .next()
        .filter((x) => !readyBefore.has(x.id));
      marking.flash(unlocked.map((x) => x.id));
      const text = [tr("已暂停“{{title}}”", { title: t.title }), unlocking(unlocked)].filter(Boolean).join(tr("，"));
      snack({ text, more: marking.viewing(unlocked), action: tr("撤销"), onAction: () => undo(r.id) });
    },
    async notePause(task) {
      const note = await askPause(tr("在等什么"), tr("保存"), undefined, task.pause_note);
      const t = board().task(task.id);
      if (note === null || !t?.paused || note === (t.pause_note ?? "")) return;
      commit([{ op: "task.update", id: t.id, pause_note: note || null }]);
    },
    endRepeat: (t) => setDone(t, true),

    /** Puts the star on it, or takes it off (docs/design/tags.md#星标). */
    star(task) {
      const t = board().task(task.id);
      if (!t) return;
      const on = !t.starred;
      const r = commit([{ op: "task.update", id: t.id, starred: on }]);
      if (!r) return;
      const text = on ? tr("已标星“{{title}}”", { title: t.title }) : tr("已取消标星“{{title}}”", { title: t.title });
      snack({ text, action: tr("撤销"), onAction: () => undo(r.id) });
    },
    undoLastDone,

    /** Gives the task up, asking first whether those after it still open go too: one change; and of one that repeats,
     * whether it is only not done this time, as giving it up ends it for good (docs/design.md#放弃). */
    async drop(task) {
      const t = board().task(task.id);
      if (!t || t.done_at !== null) return;
      const after = board().openAfter(t);
      const skips = !t.paused && skippable(t, momentOf(new Date()));
      let along = false;
      if (after.length || skips) {
        const chosen = await choose({
          title: tr("放弃“{{title}}”？", { title: t.title }),
          body: [skips && tr("放弃后不再重复。只是这次不做，请选“跳过这一次”。"), after.length > 0 && tr("该事项尚有 {{count}} 项后续未结束。", { count: after.length })].filter(Boolean).join(""),
          options: [
            ...(skips ? [tr("跳过这一次")] : []),
            after.length ? tr("仅放弃此项") : tr("放弃，不再重复"),
            ...(after.length ? [tr("连同 {{count}} 项后续一并放弃", { count: after.length })] : []),
          ],
        });
        if (chosen === null) return;
        if (skips && chosen === 0) {
          // Its time moved on elsewhere while this was asked, that one is not this one.
          const now = board().task(t.id);
          return now && sameDue(now, t) ? skip(now) : undefined;
        }
        along = chosen === (skips ? 2 : 1);
      }
      // As things are once answered: done meanwhile elsewhere, it or one after it is left as it is.
      const now = board().task(t.id);
      if (!now || now.done_at !== null) return;
      const going = along ? [now, ...board().openAfter(now)] : [now];
      const readyBefore = new Set(board().next().map((x) => x.id));
      const by = board().dueBy().get(t.id);
      const r = commit(going.map((x) => ({ op: "task.drop", id: x.id })));
      if (!r) return;
      const unlocked = board()
        .next()
        .filter((x) => !readyBefore.has(x.id));
      marking.completed(
        t.id,
        unlocked.map((x) => x.id),
        by,
      );
      const text = [
        going.length > 1 ? tr("已放弃 {{count}} 项", { count: going.length }) : t.due?.repeat ? tr("已放弃“{{title}}”，不再重复", { title: t.title }) : tr("已放弃“{{title}}”", { title: t.title }),
        unlocking(unlocked),
      ]
        .filter(Boolean)
        .join(tr("，"));
      snack({ text, more: marking.viewing(unlocked), action: tr("撤销"), onAction: () => undo(r.id) });
    },

    /** Moves `t`'s due date to `date`, at `time`, with none for `null` or as it is for none given
     * (docs/ui.md#改期). */
    reschedule(task: Task, date: string, time?: string | null) {
      const t = board().task(task.id);
      // Done or moved on elsewhere while a day was being picked, say.
      if (!t || (t.done_at === null) !== (task.done_at === null) || !sameDue(t, task)) return;
      if (pastUntil(t, date)) return snack(tr("重复到不能早于截止"));
      const op = rescheduled(board(), t, date, time);
      const r = op && commit([op]);
      if (!r) return;
      const at = time === undefined ? (t.due ?? t.due_after)?.time : time;
      // Now due later than a task after it is to be done by, those can go along.
      const more = putOff(board(), board().task(t.id)!) ? { label: tr("后续一并顺延"), onClick: () => putOffAfter(t) } : undefined;
      snack({ text: tr("已移到 {{when}}", { when: [dayLabel(date), at].filter(Boolean).join(" ") }), more, action: tr("撤销"), onAction: () => undo(r.id) });
    },
    putOffAfter,

    setDates(task, fields) {
      const r = commit([{ op: "task.update", id: task.id, ...fields }]);
      if (!r) return;
      const t = board().task(task.id)!;
      const text = board().notStarted(t)
        ? tr("“{{title}}”{{when}}", { title: t.title, when: startLabel(t.start!, t.start_time, new Date()) })
        : tr("已修改“{{title}}”的日期", { title: t.title });
      snack({ text, action: tr("撤销"), onAction: () => undo(r.id) });
    },

    remindLater(task, until) {
      const t = board().task(task.id);
      // Ended or put aside elsewhere while a time was being picked, say.
      if (!t || !board().active(t)) return;
      const now = new Date();
      const was = toCome(board(), t, now)?.handle;
      const off = (at: number): Op => ({ op: "reminder.handle", task: t.id, at });
      const op = until === null ? was && off(was.at) : remindLater(board(), t, until, now.getTime());
      if (!op || !commit([op])) return;
      const made = board().handled(t.id)!;
      const text = until === null ? tr("已取消稍后提醒") : tr("将在 {{when}} 提醒", { when: momentLabel(until, now) });
      // In no change log to undo (docs/design/dates.md#提醒): what there was before is made so again.
      snack({ text, action: tr("撤销"), onAction: () => void commit([was ? { op: "reminder.handle", ...was } : off(made.at)]) });
    },

    /** Its span to start at `start` (as it does for none) and be due at `due`, on their days: its block on the
     * time grid made longer or shorter (docs/ui/drag.md). One without a span gets one on the day it is due,
     * with the reminders a new start gets. */
    resize(task: Task, start: string | undefined, due: string) {
      const t = board().task(task.id);
      const was = t?.due;
      if (!t || !was) return;
      const f = was.from;
      const starts = start !== undefined && start !== f?.time;
      const ends = was.time !== due;
      const others = (t.start_reminders?.length ?? 0) + (t.remind_at?.length ?? 0);
      const byFrom = f ? (f.reminders ?? []) : inOrder(follow([], null, true, fromDefaults(board()), others + (was.reminders?.length ?? 0)), start);
      const reminders = inOrder(follow(was.reminders ?? [], !!was.time, true, dueDefaults(board()), others + byFrom.length), due);
      const from = start === undefined ? f : { date: f?.date ?? was.date, time: start, ...(byFrom.length && { reminders: byFrom }) };
      // Due some days after its prerequisites, it is due on that day from now on, as one dragged to another.
      const r = commit([
        { op: "task.update", id: t.id, due: { date: was.date, time: due, ...(reminders.length && { reminders }), ...(was.repeat && { repeat: was.repeat }), ...(from && { from }) } },
      ]);
      if (!r) return;
      const text = starts && ends ? tr("开始改为 {{start}}，截止改为 {{due}}", { start, due }) : starts ? tr("开始改为 {{time}}", { time: start }) : tr("截止改为 {{time}}", { time: due });
      snack({ text, action: tr("撤销"), onAction: () => undo(r.id) });
    },

    skip,

    /** Moves `t` into `folder`, where new tasks go there. */
    move(t: Task, folder: FolderId | null) {
      const r = commit([{ op: "task.update", id: t.id, folder_id: folder }]);
      if (r) snack({ text: tr("已移至“{{v1}}”{{v2}}", { v1: board().folderName(folder), v2: lost(r.effects) }), action: tr("撤销"), onAction: () => undo(r.id) });
    },

    /** Has the page of filter `to` list `task`, dropped on it, by what it lacks of what one added there has (docs/ui/drag.md). */
    putOn(task: Task, to: PagedFilter) {
      const t = board().task(task.id);
      const op = t && putOn(board(), pageFilter(board(), to), t);
      const r = op && commit([op]);
      if (!r) return;
      const changes = [
        op.folder_id !== undefined && tr("移至“{{folder}}”", { folder: board().folderName(op.folder_id) }) + lost(r.effects),
        op.due && tr("截止改为 {{when}}", { when: [dayLabel(op.due.date), op.due.time].filter(Boolean).join(" ") }),
        op.due === null && tr("清除截止"),
        op.starred && tr("标上星"),
        op.tag && tr("加上 {{tags}}", { tags: op.tag.map((g) => `#${g}`).join(" ") }),
      ];
      const more = op.due && putOff(board(), board().task(t.id)!) ? { label: tr("后续一并顺延"), onClick: () => putOffAfter(t) } : undefined;
      snack({ text: tr("已放入“{{name}}”：{{changes}}", { name: to.name, changes: changes.filter(Boolean).join(tr("，")) }), more, action: tr("撤销"), onAction: () => undo(r.id) });
    },

    /** Copies `t` right after it in manual order, open again, and opens the copy (docs/design.md#事项):
     * not from a widget, which would open it in the main window, yet to have it, and the snack there. */
    async copy(t) {
      const { copies, ops, files } = copyTasks(board(), [t]);
      const r = await commitCopy(ops, files, tr("复制事项"));
      if (!r) return;
      if (!inWidget) select(copies[0]);
      snack({ text: tr("已复制“{{title}}”", { title: t.title }), action: tr("撤销"), onAction: () => undo(r.id) });
    },

    copyTitle: (t) => void copyText(t.title, tr("标题")),

    copyAll: (t) => void copyText(inPlain((plain) => [t.title, plain(t.description).trim()].filter(Boolean).join("\n\n")), tr("标题和描述")),

    remove(t) {
      const r = commit([{ op: "task.delete", id: t.id }]);
      if (!r) return;
      if (selected === t.id) close();
      snack({ text: tr("已删除“{{title}}”", { title: t.title }), action: tr("撤销"), onAction: () => undo(r.id) });
    },

    link(before, after) {
      const r = commit([{ op: "dep.add", before, after }]);
      if (!r) return;
      const [a, b] = [board().task(before)!, board().task(after)!];
      snack({ text: tr("已将“{{title}}”排在“{{title2}}”之后", { title: b.title, title2: a.title }), action: tr("撤销"), onAction: () => undo(r.id) });
    },

    /** Creates a task in `folder`, where new tasks go there, before (`pred`) or after (`succ`) `task`: one change. */
    linkNew(task, dir, title, folder) {
      const id = uuidv7();
      const [before, after] = dir === "pred" ? [id, task.id] : [task.id, id];
      const r = commit([
        { op: "task.create", id, title, sort_key: newTaskKeys(board(), folder, 1)[0], ...(folder && { folder_id: folder }) },
        { op: "dep.add", before, after },
      ]);
      if (r) snack({ text: (dir === "pred" ? tr("已新建前置“{{title}}”", { title }) : tr("已新建后续“{{title}}”", { title })), action: tr("撤销"), onAction: () => undo(r.id) });
    },

    unlink(before, after) {
      const r = commit([{ op: "dep.remove", before, after }]);
      if (r) snack({ text: tr("已移除依赖"), action: tr("撤销"), onAction: () => undo(r.id) });
    },
  };
}
