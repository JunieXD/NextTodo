// Copying tasks, to do much the same again (docs/design.md#事项), and a folder with all in it, to use
// a flow again (docs/design.md#文件夹); and what a folder's file has, copies too (docs/design/folder-file.md).

import { v7 as uuidv7 } from "uuid";
import type { Attachment } from "../api/types/Attachment";
import type { Folder } from "../api/types/Folder";
import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { Board } from "./board";
import { lastKeys } from "./keys";
import { rekey } from "./reorder";
import { tr } from "../i18n";
import { MAX_NAME } from "./text";

/** What a copy of a folder named `name` is called where `taken` says which names are in use: its own
 * name, else "名字 副本", "名字 副本 2" and on, in the interface's language. As `copy_name` in
 * crates/server/src/tools/write/copy.rs. */
export function copyName(name: string, taken: (n: string) => boolean): string {
  // A long name is cut short to leave room for what tells the copy apart.
  const copy = (mark: string) => [...name].slice(0, MAX_NAME - [...mark].length).join("") + mark;
  for (let n = 0; ; n++) {
    const candidate = n === 0 ? name : copy(` ${n === 1 ? tr("副本") : tr("副本 {{n}}", { n })}`);
    if (!taken(candidate)) return candidate;
  }
}

/** Where a copy of `f` goes unless said: beside it, out of an archived folder, or, shared with the user, at their root. */
export function copyPlace(board: Board, f: FolderId): FolderId | null {
  if (board.sharedWithMe().some((s) => s.id === f)) return null;
  let place = board.parent(f);
  for (let away = board.archived(place); away; away = board.archived(place)) place = board.parent(away);
  return place;
}

/** What a task's copy keeps of it besides what it is: who it is assigned to; and that it is done, given up or paused, to do again
 * without. */
interface Kept {
  assignees: boolean;
  state: boolean;
}

/** The changes that make copies, and the attachments whose files are to be copied, each with the one it copies. */
export interface Copies {
  ops: Op[];
  files: [string, Attachment][];
}

/** The changes that copy folder `f` into `parent` as folder `root`, named `name`, at `sort_key`
 * there: its subfolders, its tasks open again, the dependencies between them, and their attachments. For a file (`saved`), its
 * tasks are nobody's, and as they are where it keeps their `state`. As `folder_copies` in crates/server/src/tools/write/copy.rs. */
export function copyFolder(
  board: Board,
  f: FolderId,
  parent: FolderId | null,
  root: { id: FolderId; name: string; sort_key?: string },
  saved?: { state: boolean },
): Copies {
  /** What a copy keeps of a folder besides its name. */
  const own = ({ sort_by, color, icon, description }: Folder) => ({ ...(sort_by && { sort_by }), ...(color && { color }), ...(icon && { icon }), ...(description && { description }) });
  const ops: Op[] = [{ op: "folder.create", ...root, ...own(board.folder(f)!), ...(parent && { parent_id: parent }) }];
  const tasks: [Task, TaskId, FolderId][] = [];
  const stack: [FolderId, FolderId][] = [[f, root.id]];
  while (stack.length) {
    const [old, folder] = stack.pop()!;
    tasks.push(...board.contents(old).map((t): [Task, TaskId, FolderId] => [t, uuidv7(), folder]));
    for (const sub of board.subfolders(old)) {
      const id = uuidv7();
      ops.push({ op: "folder.create", id, name: sub.name, parent_id: folder, sort_key: sub.sort_key, ...own(sub) });
      stack.push([sub.id, id]);
    }
  }
  // Still in the shared folder it was in, a task keeps who it is assigned to.
  const kept = (t: Task): Kept => (saved ? { assignees: false, ...saved } : { assignees: board.sharedRoot(t.folder_id) === board.sharedRoot(parent), state: false });
  const made = tasks.map(([t, id, folder]) => taskCopy(board, t, { id, folder_id: folder, sort_key: t.sort_key }, kept(t)));
  return together(board, ops, new Map(tasks.map(([t, id]) => [t.id, id])), made);
}

/** What a file of `tasks` has: a folder named `name` with them in it, in the manual order given, as they are where it keeps their
 * `state`, with the dependencies between them and no others. As `gathered_copies` in crates/server/src/tools/write/copy.rs. */
export function gatherTasks(board: Board, tasks: Task[], name: string, state: boolean): Copies {
  const folder_id = uuidv7();
  const copied = new Map(tasks.map((t): [TaskId, TaskId] => [t.id, uuidv7()]));
  const keys = lastKeys([], tasks.length);
  const made = tasks.map((t, i) => taskCopy(board, t, { id: copied.get(t.id)!, folder_id, sort_key: keys[i] }, { assignees: false, state }));
  return together(board, [{ op: "folder.create", id: folder_id, name }], copied, made);
}

/** `before`, then what makes the copies `made` of tasks, `copied` having the id of each one's, then the dependencies between them,
 * then their attachments. */
function together(board: Board, before: Op[], copied: Map<TaskId, TaskId>, made: ReturnType<typeof taskCopy>[]): Copies {
  return {
    ops: [...before, ...made.flatMap((m) => m.ops), ...dependencyCopies(board, copied), ...made.flatMap((m) => m.adds)],
    files: made.flatMap((m) => m.files),
  };
}

/** The changes that copy `tasks`, open again, each in its folder, with the dependencies between them and no others: made in
 * the order given; and in the manual order they are in, right after the last of those there that wait for none of the others
 * there. And the attachments whose files are to be copied, each with the one it copies; and the copies, as `tasks` has them. */
export function copyTasks(board: Board, tasks: Task[]): Copies & { copies: TaskId[] } {
  const copied = new Map(tasks.map((t): [TaskId, TaskId] => [t.id, uuidv7()]));
  const keys = new Map<string, string>();
  for (const folder of new Set(tasks.map((t) => t.folder_id))) {
    const chosen = board.sort(tasks.filter((t) => t.folder_id === folder));
    const last = chosen.filter((t) => !board.before(t).some((p) => p.folder_id === folder && copied.has(p.id))).at(-1)!;
    const wanted: { id: string; sort_key: string | null }[] = board.sort([...board.contents(folder)]);
    wanted.splice(wanted.findIndex((x) => x.id === last.id) + 1, 0, ...chosen.map((t) => ({ id: copied.get(t.id)!, sort_key: null })));
    for (const { id, sort_key } of rekey(wanted, "")) keys.set(id, sort_key);
  }
  const made = tasks.map((t) => {
    const id = copied.get(t.id)!;
    return taskCopy(board, t, { id, folder_id: t.folder_id, sort_key: keys.get(id)! }, { assignees: true, state: false });
  });
  const copies = [...copied.values()];
  const moved = [...keys].flatMap(([id, sort_key]): Op[] => (copies.includes(id) ? [] : [{ op: "task.update", id, sort_key }]));
  return { copies, ...together(board, moved, copied, made) };
}

/** The dependencies between the tasks `copied` has, each with its copy, between the copies. */
const dependencyCopies = (board: Board, copied: Map<TaskId, TaskId>): Op[] =>
  [...copied].flatMap(([id, before]) =>
    board.after(board.task(id)!).flatMap((a): Op[] => (copied.has(a.id) ? [{ op: "dep.add", before, after: copied.get(a.id)! }] : [])),
  );

/** Task `t` made again as `to.id` in `to.folder_id`, put as it is where `kept` says so, or else to do; with copies of its
 * attachments, which are to be added after it, and the attachments whose files are to be copied. As `task_copy` in
 * crates/server/src/tools/write/copy.rs. */
function taskCopy(board: Board, t: Task, to: { id: TaskId; folder_id: FolderId | null; sort_key: string }, kept: Kept) {
  let description = t.description;
  const files: [string, Attachment][] = [];
  const adds: Op[] = [];
  for (const a of board.attachments(t.id)) {
    const copy = uuidv7();
    files.push([copy, a]);
    adds.push({ op: "attachment.add", id: copy, name: a.name, type: a.type, size: a.size, task_id: to.id });
    description = description.replaceAll(`attachment:${a.id}`, `attachment:${copy}`);
  }
  // One due after its prerequisites counts anew (docs/design/dates.md#前置完成后的截止), unless they are as they were, and it has
  // its due date of them already.
  const counted = t.due_after && !(kept.state && t.due);
  const ended = kept.state && t.done_at !== null;
  const ops: Op[] = [{
    op: "task.create",
    id: to.id,
    title: t.title,
    ...(to.folder_id && { folder_id: to.folder_id }),
    ...(description && { description }),
    ...(t.start && { start: t.start }),
    ...(t.start_time && { start_time: t.start_time }),
    ...(t.start_reminders && { start_reminders: t.start_reminders }),
    ...(t.remind_at && { remind_at: t.remind_at }),
    ...(t.tags && { tags: t.tags }),
    ...(t.starred && { starred: true }),
    ...(counted ? { due_after: t.due_after } : t.due && { due: t.due }),
    sort_key: to.sort_key,
    ...(ended && { done: true, done_at: t.done_at! }),
    ...(kept.assignees && t.assignees.length && { assignees: t.assignees }),
  }];
  if (ended && t.dropped) ops.push({ op: "task.drop", id: to.id });
  else if (kept.state && t.paused) ops.push({ op: "task.update", id: to.id, paused: true, ...(t.pause_note && { pause_note: t.pause_note }) });
  return { ops, adds, files };
}
