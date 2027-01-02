// What a task has to be like, whatever changed it.

import type { Due } from "../../api/types/Due";
import type { Remind } from "../../api/types/Remind";
import type { Tag } from "../../api/types/Tag";
import type { Task } from "../../api/types/Task";
import { tr } from "../../i18n";
import { MAX_REMINDERS, startInOrder } from "../dates";
import { lunarDate } from "../lunar";
import { byClock, plus } from "../repeat";
import { MAX_TAGS } from "../tags";
import { Rejected } from "./cx";

/** As in mutate/check.rs: `tags` with `add` after them and `remove` taken off, each once. */
export function retag(tags: Tag[], add: Tag[], remove: Tag[]): Tag[] {
  return [...new Set([...tags, ...add])].filter((t) => !remove.includes(t));
}

/** A due date it can repeat from: not after the last day it repeats on, and in the lunar calendar's
 * table for a repeat by it. */
export function checkRepeat(title: string, due: Due | null) {
  if (due?.repeat?.until && due.repeat.until < due.date) throw new Rejected("invalid", tr("“{{title}}”的重复到不能早于截止日期", { title }));
  if (due && byClock(due) && !due.time) throw new Rejected("invalid", tr("“{{title}}”：{{problem}}", { title, problem: tr("每隔几小时、几分钟的重复需要具体的截止时间") }));
  if (due?.repeat?.lunar && !lunarDate(due.date)) throw new Rejected("invalid", tr("“{{title}}”的按农历重复的截止日期应在 1900-01-31 到 2101-01-28 之间", { title }));
}

export function checkDoneAt(at: number, now: number) {
  if (at < 0) throw new Rejected("invalid", tr("完成时间不能早于 1970-01-01"));
  if (at > now) throw new Rejected("invalid", tr("完成时间不能晚于当前时间"));
}

export const bothDue = () => new Rejected("invalid", tr("due 和 due_after 只能指定一个：截止日期，或前置完成后几天内"));

/** `t` with the due date its `due_after` gives it, when it has that: none while its prerequisites are
 * not all done, then counting from the day they were, or its start if later (docs/design/dates.md#前置完成后的截止). */
export function dueAfter(t: Task): Task {
  if (!t.due_after) return t;
  const on = t.unlocked_on;
  if (!on) return { ...t, due: null };
  const { days, ...timing } = t.due_after;
  return { ...t, due: { date: dueAfterOn(on, t.start, days), ...timing } };
}

/** The due date `days` after `on`, the day the prerequisites were all done, or after `start` if later. */
export const dueAfterOn = (on: string, start: string | null, days: number) => plus(start && start > on ? start : on, days);

/** Reminders by when it can be done from, at `time`, as given, as the server keeps them. */
export function byStart(time: string | undefined, given: Remind[]): Remind[] | undefined {
  if (time === undefined && given.some((r) => "before" in r)) throw new Rejected("invalid", tr("提前多久的提醒需要具体的可做时间"));
  return listed(startInOrder(given));
}

/** `t`'s reminders by when it can be done from that still have something to go by: none without that, those
 * so long before only with its time (docs/design/dates.md#提醒). */
export const fitStart = (t: Task) => listed((t.start_reminders ?? []).filter((r) => t.start && (t.start_time || "days" in r)));

/** A list as the server has it: none when empty. */
export const listed = <T>(l: T[]) => (l.length ? l : undefined);

/** What the server rejects too, so that a change it would refuse isn't applied here meanwhile. */
export function checkTask(t: Task) {
  if (t.done_at !== null && t.due?.repeat) throw new Rejected("invalid", (t.dropped ? tr("“{{title}}”已放弃，无法设置重复，请先重新打开", { title: t.title }) : tr("“{{title}}”已完成，无法设置重复，请先重新打开", { title: t.title })));
  checkRepeat(t.title, t.due);
  if ((t.tags?.length ?? 0) > MAX_TAGS) throw new Rejected("invalid", tr("“{{title}}”的标签最多 {{MAX_TAGS}} 个", { title: t.title, MAX_TAGS }));
  const reminders =
    ((t.due_after ?? t.due)?.reminders?.length ?? 0) + (t.due?.from?.reminders?.length ?? 0) + (t.start_reminders?.length ?? 0) + (t.remind_at?.length ?? 0);
  if (reminders > MAX_REMINDERS) throw new Rejected("invalid", tr("“{{title}}”的提醒最多 {{MAX_REMINDERS}} 个", { title: t.title, MAX_REMINDERS }));
  // Some time before needs a time of day to count back from, as `Due` in Rust has it.
  const untimed = (d: { time?: string; reminders?: Remind[] } | undefined) => d && !d.time && d.reminders?.some((r) => "before" in r);
  if (untimed(t.due_after ?? t.due ?? undefined)) throw new Rejected("invalid", tr("提前多久的提醒需要具体的截止时间"));
  if (untimed(t.due?.from)) throw new Rejected("invalid", tr("提前多久的提醒需要具体的开始时间"));
  if (!t.start) {
    if (t.start_time) throw new Rejected("invalid", tr("可做时间要先有日期才能设几点"));
    if (t.start_reminders) throw new Rejected("invalid", tr("按可做时间算的提醒需要先设可做时间"));
  }
  checkTimes(t);
}

/** That `t`'s span starts before it is due, and it has none while due some days after its prerequisites
 * (docs/design/dates.md#时段), and it can be done from no later than it is due, a due date without a time lasting
 * all day (docs/design/dates.md#可做时间). As `check_times` in Rust. */
export function checkTimes(t: Task) {
  const from = t.due?.from;
  if (t.due && from) {
    if (t.due_after) throw new Rejected("invalid", tr("前置完成后截止的不能设开始"));
    if (!from.time !== !t.due.time) throw new Rejected("invalid", tr("“{{title}}”：{{problem}}", { title: t.title, problem: tr("开始和截止要么都有几点，要么都只有日期") }));
    if (from.date > t.due.date || (from.date === t.due.date && (from.time ?? "") >= (t.due.time ?? ""))) {
      throw new Rejected("invalid", tr("“{{title}}”：{{problem}}", { title: t.title, problem: tr("开始要早于截止") }));
    }
  }
  if (!t.start) return;
  const late = () => new Rejected("invalid", tr("“{{title}}”的可做时间不能晚于截止", { title: t.title }));
  // Due the day they are done, it may come to be due the day it can be done from (docs/design/dates.md#前置完成后的截止).
  if (t.due_after?.days === 0 && t.due_after.time && t.start_time && t.start_time > t.due_after.time) throw late();
  if (t.due && t.start > t.due.date) throw late();
  if (t.due?.time && t.start_time && t.start === t.due.date && t.start_time > t.due.time) throw late();
}
