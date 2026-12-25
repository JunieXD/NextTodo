// AI organizing's jobs as data: what a job holds, and the task its text makes as it is (docs/ai.md#整理请求).

import type { AiJob } from "../api/types/AiJob";
import type { AiJobId } from "../api/types/AiJobId";
import type { Op } from "../api/types/Op";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import { split } from "../attach";
import { prefsOf, regionOf } from "../prefs";
import { tr } from "../i18n";
import { dueWithDefaults, jobReminders } from "../remind-settings";
import { newTaskKeys } from "./keys";
import { type Board, cmp } from "./board";
import { fromRemindLabel, localTime, remindLabel, startRemindLabel } from "./dates";
import { WORKDAYS, legalName, repeatLabel, turnOf } from "./repeat";
import { cutTitle } from "./text";

/** Who the server's changes for AI jobs are by, as kept (`ACTOR` in crates/server/src/ai/mod.rs). */
export const AI_ACTOR = "AI 整理";

export const firstLine = (j: AiJob) => j.text.trim().split("\n")[0];

/** Whether a job shows in “接下来” and its folder's list: not a recap's report, which the recap shows
 * (docs/ai.md#回顾总结). */
export const inLists = (j: AiJob) => j.kind !== "recap";

/** A job's files, in the order they were added. */
export const filesOf = (j: AiJob, board: Board) => board.snapshot.attachments.filter((a) => a.job_id === j.id).sort((a, b) => cmp(a.id, b.id));

/** The title a job's text makes as it is: its first line, or with none its first file's name, without
 * the extension. Empty when there is neither. */
export function asIs(j: AiJob, board: Board): string {
  const first = filesOf(j, board)[0];
  const line = firstLine(j) || (first ? split(first.name)[0] : "");
  return cutTitle(line);
}

export function originalTaskOps(j: AiJob, board: Board, id: TaskId) {
  const text = j.text.trim();
  const title = asIs(j, board);
  const ops: Op[] = [
    {
      op: "task.create",
      id,
      title,
      ...(text && text !== title && { description: text }),
      sort_key: newTaskKeys(board, j.folder_id, 1)[0],
      ...(j.folder_id && { folder_id: j.folder_id }),
      ...(j.day && { due: dueWithDefaults(board, j.day, j.time, j.from_time) }),
    },
    ...filesOf(j, board).map((a): Op => ({ op: "attachment.update", id: a.id, task_id: id })),
    { op: "ai_job.delete", id: j.id },
  ];
  return { title, ops };
}

/** Whether task `t` can go back to AI add as a job (docs/ai.md#重新添加): open, and with nothing the job's text
 * can't carry, which would be lost: links, records of its times done, people it is assigned to, a pause, days off of
 * a region other than the one a repeat made of the text goes by. */
export const readdable = (board: Board, t: Task) =>
  board.active(t) &&
  !t.due_after &&
  !t.due?.repeat?.moved_from &&
  !(t.due?.repeat?.legal && (t.due.repeat.region ?? "CN") !== regionOf(prefsOf(board))) &&
  t.assignees.length === 0 &&
  board.before(t).length === 0 &&
  board.after(t).length === 0 &&
  board.completionsOf(t) === undefined;

/** The text task `t` goes back to AI add with `today`: its title, its description, and when it can be done from and is
 * due, its span with it, its reminders, how it repeats and its tags, in a line, for the model to read as it reads the rest. */
export function readdText(t: Task, today: string): string {
  const at = (date: string, time?: string) => (time ? `${date} ${time}` : date);
  const { due } = t;
  const r = due?.repeat;
  // Dates written out, as the model is told to write them, not as the app says them (“明天”).
  const reminders = [
    ...(due?.reminders ?? []).map(remindLabel),
    ...(due?.from?.reminders ?? []).map(fromRemindLabel),
    ...(t.start_reminders ?? []).map(startRemindLabel),
    ...(t.remind_at ?? []).map((a) => at(a.date, a.time)),
  ];
  // A span as the model is told to write it in the due date (crates/server/src/tools/typed.rs).
  const f = due?.from;
  const span = due && f && (f.date === due.date ? `${at(f.date, f.time)}-${due.time}` : `${at(f.date, f.time)} - ${at(due.date, due.time)}`);
  // What the app calls “每个工作日”, Monday to Friday, which the model would take for working days, holidays off; weeks
  // in turn from this week, a 大小周 with which this week is, and a shift with where it is in its days.
  const label = due && r && (r.unit === "week" && !r.legal && r.every === 1 && r.days?.join() === WORKDAYS.join() ? tr("每周一到周五") : repeatLabel(r, r.weeks ? today : due.date));
  const thisWeek = r?.weeks?.[turnOf(r.cycle_from!, today, r.every)];
  const placed =
    label && thisWeek
      ? legalName(r!)
        ? tr("{{repeat}}，本周是{{week}}", { repeat: label, week: thisWeek.length === 6 ? tr("大周") : tr("小周") })
        : tr("{{repeat}}，从本周起", { repeat: label })
      : label && r?.cycle_from
        ? tr("{{repeat}}，从 {{date}} 算第 1 天", { repeat: label, date: r.cycle_from })
        : label;
  const repeat = placed && (r?.until ? tr("{{repeat}}，到{{until}}", { repeat: placed, until: r.until }) : placed);
  const facts = [
    t.start && tr("可做时间：{{when}}", { when: at(t.start, t.start_time) }),
    due && tr("截止：{{when}}", { when: span || at(due.date, due.time) }),
    reminders.length > 0 && tr("提醒：{{list}}", { list: reminders.join(tr("、")) }),
    repeat && tr("重复：{{how}}", { how: r?.from === "done" ? tr("{{repeat}}，下一次从完成那天算", { repeat }) : repeat }),
    t.tags?.length && tr("标签：{{tags}}", { tags: t.tags.map((tag) => `#${tag}`).join(" ") }),
  ].filter(Boolean);
  // Marked, for the model to keep them as they are (crates/server/src/ai/organize.rs).
  return [t.title, t.description, facts.length > 0 && tr("原来设好的：{{list}}", { list: facts.join(tr("；")) })].filter(Boolean).join("\n\n");
}

/** Task `t` back to AI add as job `id` with `text`, in its folder, its files the job's, and gone itself. */
export function readdOps(board: Board, t: Task, id: AiJobId, text: string, now: Date): Op[] {
  const reminders = jobReminders(board);
  return [
    { op: "ai_job.create", id, text, local_time: localTime(now), ...(t.folder_id && { folder_id: t.folder_id }), ...(reminders && { reminders }) },
    ...board.attachments(t.id).map((a): Op => ({ op: "attachment.update", id: a.id, job_id: id })),
    { op: "task.delete", id: t.id },
  ];
}
