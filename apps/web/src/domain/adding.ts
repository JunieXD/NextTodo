// What the quick add bar makes of the text in it (docs/ui.md#其他): what is written there besides the title, and the tasks
// it adds.

import { v7 as uuidv7 } from "uuid";
import type { Due } from "../api/types/Due";
import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { TaskId } from "../api/types/TaskId";
import type { WeekStart } from "../api/types/WeekStart";
import type { Setting } from "../sync/drafts";
import type { TaskFields } from "./apply";
import { folderIn } from "./at-folder";
import { type Board, nowOf } from "./board";
import { newTaskKeys } from "./keys";
import { tagsIn } from "./tags";
import { type Span, blank, checkDescription, checkTitle, cutTitle, oneLine, tooLongTitle, without } from "./text";
import type { Slot } from "./timegrid";
import { findDue } from "./when";

/** What `text` has in it besides the title: a folder, tags, and when it is due (docs/design/dates.md#写在标题里的时间),
 * unless written as one of `plain`. */
export function readIn(board: Board, text: string, now: Date, weekStart: WeekStart, plain?: string[]) {
  const named = folderIn(text, board);
  // Not one in the folder's name.
  const tagged = tagsIn(text).filter((s) => !named || s.to <= named.from || s.from >= named.to);
  return { named, tagged, written: findDue(text, nowOf(now), weekStart, plain, [...tagged, ...(named ? [named] : [])]) };
}

type Read = Partial<ReturnType<typeof readIn>>;

/** The title `text` makes, on a line, with what `readIn` found taken out, each unless that would leave none: as found in the
 * text as it is, for what is added to be what was marked. With which of it was: `tagged`, the tags were. */
function titleIn(text: string, { named, tagged, written }: Read) {
  const cut = (spans: Span[]) => [...spans].sort((a, b) => a.from - b.from).reduceRight(without, text).trim();
  const time = written && !blank(without(text, written)) ? [written] : [];
  const folder = named && cut([...time, named]) ? named : undefined;
  const filed = folder ? [...time, folder] : time;
  const left = cut([...filed, ...(tagged ?? [])]);
  // On a line, as pasted text is put; lines kept from AI adding too.
  return { title: oneLine(left || cut(filed)), folder: folder?.folder, dated: time.length > 0, tags: left ? (tagged ?? []).map((s) => s.tag) : [] };
}

/** The title and the description a task takes of `text`. Of a passage, shared or pasted say, its beginning is the title, and all
 * of it as written, `whole`, goes in the description before `described`, as AI organizing adds one as written; or why
 * the server would turn them down. */
function worded(text: string, whole: string, described = ""): { title: string; description: string; long: boolean } | { error: string } {
  const long = tooLongTitle(text);
  const title = checkTitle(long ? cutTitle(text) : text);
  if (!title.ok) return title;
  const description = checkDescription([long ? whole.trimEnd() : "", described].filter(Boolean).join("\n\n"));
  return description.ok ? { title: title.value, description: description.value, long } : description;
}

/** What the box's `set` is with the dates and reminders `f` sets. */
export const withDates = (set: Setting, f: TaskFields): Setting => ({
  ...set,
  ...(f.due !== undefined && { due: f.due, due_after: undefined }),
  ...(f.due_after && { due: null, due_after: f.due_after }),
  ...(f.start !== undefined && { start: f.start ?? undefined, ...(f.start === null && { start_time: undefined, start_reminders: undefined }) }),
  ...(f.start_time !== undefined && { start_time: f.start_time ?? undefined }),
  ...(f.start_reminders && { start_reminders: f.start_reminders }),
  ...(f.remind_at && { remind_at: f.remind_at }),
});

/** What a chip in the box says is set: the due and its repeat, the reminders, and what the new task page sets. */
export type Chip = "due" | "reminders" | "start" | "starred" | "tags" | "description" | "before" | "assignees";

/** What the box's `set` is without what `chip` says, `due` the task's, as set or as written in the text. */
export function withoutChip(set: Setting, chip: Chip, due: Due | undefined): Setting {
  if (chip === "due") return { ...set, due: null, due_after: undefined };
  if (chip === "start") return { ...set, start: undefined, start_time: undefined, start_reminders: undefined };
  if (chip === "before") return { ...set, before: undefined, made: undefined };
  if (chip !== "reminders") return { ...set, [chip]: undefined };
  const bare = <T extends { reminders?: unknown }>({ reminders: _, ...rest }: T) => rest;
  return {
    ...set,
    due: due ? { ...bare(due), ...(due.from && { from: bare(due.from) }) } : set.due,
    due_after: set.due_after && bare(set.due_after),
    start_reminders: undefined,
    remind_at: undefined,
  };
}

/** What tasks are added with on the page of the bar: the folder `into` which, and for them to show there, the day they are
 * due on, `at` a time or over a stretch of it, starred or with `tags` (docs/ui/next.md#接下来的筛选). `due` gives a due
 * date with the default reminders. */
export interface AddsWith {
  into: FolderId | null;
  day?: string;
  at: Slot | null;
  starred?: boolean;
  tags?: string[];
  due(date: string, time?: string, starts?: string): Due;
}

/** Tasks to add by `ops`; or why they can't be. */
type Adding<T> = ({ ops: Op[] } & T) | { error: string };

/** The task written as `text`, of which `read` is not its title, and `set`, `due` as written there; the tasks made for it
 * to come after go before it, in order among those new in its folder, where `in` theirs. */
export function addTask(board: Board, text: string, read: Read, due: Due | undefined, set: Setting, page: AddsWith): Adding<{ id: TaskId; title: string; into: FolderId | null; long: boolean; date?: string }> {
  const { title, folder, dated, tags: written } = titleIn(text, read);
  const words = worded(title, text, set.description);
  if ("error" in words) return words;
  const id = uuidv7();
  const into = folder ?? page.into;
  // None when cleared in the panel; the page's day when not set.
  const given = dated ? due : set.due;
  const root = board.sharedRoot(into);
  const tags = [...new Set([...(set.tags ?? []), ...written])];
  const fresh = [...(set.made ?? []), { id, folder: into }];
  const key = (n: TaskId, folder: FolderId | null) => {
    const same = fresh.filter((f) => f.folder === folder);
    return newTaskKeys(board, folder, same.length)[same.findIndex((f) => f.id === n)];
  };
  const made = (set.made ?? []).map((m): Op => ({ op: "task.create", id: m.id, title: m.title, sort_key: key(m.id, m.folder), ...(m.folder && { folder_id: m.folder }) }));
  const task: Op = {
    op: "task.create",
    id,
    title: words.title,
    sort_key: key(id, into),
    ...(into && { folder_id: into }),
    ...(set.due_after ? { due_after: set.due_after } : given ? { due: given } : given === undefined && page.day && { due: page.due(page.day, page.at?.time, page.at?.from) }),
    ...((set.starred ?? page.starred) && { starred: true }),
    ...(tags.length > 0 && { tags }),
    ...(words.description && { description: words.description }),
    ...(set.start && { start: set.start, ...(set.start_time && { start_time: set.start_time }) }),
    ...(set.start && set.start_reminders?.length && { start_reminders: set.start_reminders }),
    ...(set.remind_at?.length && { remind_at: set.remind_at }),
    // As a task moved there: those who can be assigned it there, and after those it can be linked to.
    ...(root && set.assignees?.length && { assignees: set.assignees.filter((u) => board.assignable(root).includes(u)) }),
  };
  // After those still there: one deleted meanwhile, elsewhere say, is not waited for.
  const after = (set.before ?? []).flatMap((b): Op[] => {
    const there = board.task(b);
    const at = there ? there.folder_id : set.made?.find((m) => m.id === b)?.folder;
    return at !== undefined && board.sharedRoot(at) === root ? [{ op: "dep.add", before: b, after: id }] : [];
  });
  return { ops: [...made, task, ...after], id, title: words.title, into, long: words.long, date: given?.date };
}

/** A task for each of `lines`, as it would be written by itself, of which `read` tells what is not its title; `chained`, each
 * waiting for the one before. */
export function addLines(board: Board, lines: string[], read: (line: string) => Read, chained: boolean, page: AddsWith): Adding<{ ids: TaskId[]; into: FolderId | null; linked: boolean }> {
  const tasks: { id: TaskId; into: FolderId | null; title: string; description: string; due: Due | null; tags: string[] }[] = [];
  for (const line of lines) {
    const found = read(line);
    const { title, folder, dated, tags } = titleIn(line, found);
    const words = worded(title, line);
    if ("error" in words) return words;
    const w = dated ? found.written! : page.day !== undefined ? { date: page.day, time: page.at?.time, starts: page.at?.from } : null;
    const due = w && { ...page.due(w.date, w.time, w.starts), ...("repeat" in w && { repeat: w.repeat }) };
    tasks.push({ title: words.title, description: words.description, id: uuidv7(), into: folder ?? page.into, due, tags: [...new Set([...(page.tags ?? []), ...tags])] });
  }
  const keys = new Map([...new Set(tasks.map((t) => t.into))].flatMap((into) => {
    const inIt = tasks.filter((t) => t.into === into);
    return newTaskKeys(board, into, inIt.length).map((key, i): [TaskId, string] => [inIt[i].id, key]);
  }));
  const ops = tasks.map((t): Op => ({
    op: "task.create",
    id: t.id,
    title: t.title,
    sort_key: keys.get(t.id)!,
    ...(t.into && { folder_id: t.into }),
    ...(t.due && { due: t.due }),
    ...(page.starred && { starred: true }),
    ...(t.tags.length > 0 && { tags: t.tags }),
    ...(t.description && { description: t.description }),
  }));
  // Not from one's own tasks to those of a folder shared, nor between two of those.
  const links = chained ? tasks.slice(1).flatMap((t, i): Op[] => (board.sharedRoot(t.into) === board.sharedRoot(tasks[i].into) ? [{ op: "dep.add", before: tasks[i].id, after: t.id }] : [])) : [];
  return { ops: [...ops, ...links], ids: tasks.map((t) => t.id), into: tasks[0].into, linked: links.length > 0 };
}
