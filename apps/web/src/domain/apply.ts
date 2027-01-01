// Applies operations to a local copy the way the server does (`crates/server/src/mutate/`), and
// yields the same kind of effects, so the app shows a change at once and can undo it locally.
// What only the server knows stays unknown: a new task's number, or that of one moved to someone
// else's, is 0 until the server's copy arrives. Sharing and leaving a folder go to the server
// directly (`views/share.tsx`), as the people to add are only known there.

import type { Effect } from "../api/types/Effect";
import type { Folder } from "../api/types/Folder";
import type { FolderId } from "../api/types/FolderId";
import type { Mutation } from "../api/types/Mutation";
import type { Op } from "../api/types/Op";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { TaskUpdate } from "../api/types/TaskUpdate";
import { tr } from "../i18n";
import { attachmentAdd, attachmentDelete, attachmentSave, attachmentUpdate } from "./apply/attachments";
import { completionDeleteOrRestore, completionUpdate } from "./apply/completions";
import { type Context, type Cx, Rejected } from "./apply/cx";
import { depAdd, depRemove, relink } from "./apply/dependencies";
import { deviceAlias, deviceNote, deviceRemove, deviceRequest, deviceSet } from "./apply/devices";
import { folderCreate, folderDelete, folderUpdate } from "./apply/folders";
import { aiJobCreate, aiJobDelete, aiJobRetry } from "./apply/jobs";
import { archived, areaIn, subtreeTasks } from "./apply/places";
import { pluginAi, pluginAutoUpdate, pluginBadge, pluginCard, pluginEnable, pluginInstall, pluginMark, pluginPatch, pluginRemove, pluginRollback, pluginScope, pluginSet } from "./apply/plugins";
import { prefsSet } from "./apply/prefs";
import { retagAll } from "./apply/tags";
import { nextOrder, reminderHandle, taskCreate, taskDelete, taskDrop, taskUpdate, updateTask } from "./apply/tasks";
import { completionUndo, undo } from "./apply/undo";
import { type Now, comesRound, holdsUp } from "./board";
import { type Data, depKey, revert, same, tasksOf } from "./data";

export { type Context, Rejected };

/** What one change may hold, and take written as JSON, as crates/core/src/ops.rs has them. */
export const MAX_OPS = 1000;
export const MAX_BYTES = 8 << 20;

/** What a `task.update` changes. */
export type TaskFields = Omit<TaskUpdate, "id">;

/** The day and time on the device that made `m`, as the server takes them (`mutate::local`): as given
 * with it, or with a task done in it, or else UTC's at `at`. */
export function localOf(m: Mutation, at: number): Now {
  if (m.today) return { today: m.today, ...(m.time && { time: m.time }) };
  for (const op of m.ops) if (op.op === "task.update" && op.today) return { today: op.today };
  const utc = new Date(at).toISOString();
  return { today: utc.slice(0, 10), time: utc.slice(11, 16) };
}

/** Applies the operations to `d` and returns what changed. On failure `d` is left as it was. */
export function apply(d: Data, ops: Op[], context: Context): Effect[] {
  const cx: Cx = { ...context, d, effects: [], unbarred: false, keptToo: false, unplaced: new Map(), tops: new Map(), cut: [] };
  for (const op of ops) {
    // Moved ones too, as mutate/mod.rs counts them.
    if ((op.op === "task.create" || (op.op === "task.update" && op.folder_id !== undefined)) && op.sort_key === undefined) {
      cx.unplaced.set(op.folder_id ?? null, (cx.unplaced.get(op.folder_id ?? null) ?? 0) + 1);
    }
  }
  try {
    for (const op of ops) run(cx, op);
    relink(cx);
    settle(cx);
  } catch (e) {
    revert(d, cx.effects);
    throw e;
  }
  return cx.effects;
}

/** Makes the change `op`. What each does is in the file of what it changes, in a function called as it is:
 * `task.update` in `taskUpdate`; what that writes, in one the other way round: `updateTask`. */
function run(cx: Cx, op: Op) {
  switch (op.op) {
    case "folder.create":
      return folderCreate(cx, op);
    case "folder.update":
      return folderUpdate(cx, op);
    case "folder.delete":
      return folderDelete(cx, op);
    case "task.create":
      return taskCreate(cx, op);
    case "task.update":
      return taskUpdate(cx, op);
    case "task.drop":
      return taskDrop(cx, op);
    case "task.delete":
      return taskDelete(cx, op);
    case "completion.update":
      return completionUpdate(cx, op);
    case "completion.delete":
    case "completion.restore":
      return completionDeleteOrRestore(cx, op);
    case "completion.undo":
      return completionUndo(cx, op);
    case "dep.add":
      return depAdd(cx, op);
    case "dep.remove":
      return depRemove(cx, op);
    case "attachment.add":
      return attachmentAdd(cx, op);
    case "attachment.update":
      return attachmentUpdate(cx, op);
    case "attachment.save":
      return attachmentSave(cx, op);
    case "attachment.delete":
      return attachmentDelete(cx, op);
    case "ai_job.create":
      return aiJobCreate(cx, op);
    case "ai_job.retry":
      return aiJobRetry(cx, op);
    case "ai_job.delete":
      return aiJobDelete(cx, op);
    case "share.add":
    case "share.remove":
    case "share.role":
      throw new Rejected("offline", tr("添加、移除成员和改权限需要联网"));
    case "prefs.set":
      return prefsSet(cx, op);
    case "tag.rename":
      return retagAll(cx, op.from, op.to);
    case "tag.delete":
      return retagAll(cx, op.name, null);
    case "device.set":
      return deviceSet(cx, op);
    case "device.request":
      return deviceRequest(cx, op);
    case "device.alias":
      return deviceAlias(cx, op);
    case "device.note":
      return deviceNote(cx, op);
    case "device.remove":
      return deviceRemove(cx, op);
    case "plugin.enable":
      return pluginEnable(cx, op);
    case "plugin.scope":
      return pluginScope(cx, op);
    case "plugin.auto_update":
      return pluginAutoUpdate(cx, op);
    case "plugin.ai":
      return pluginAi(cx, op);
    case "plugin.install":
      return pluginInstall(cx, op);
    case "plugin.rollback":
      return pluginRollback(cx, op);
    case "plugin.remove":
      return pluginRemove(cx, op);
    case "plugin.set":
      return pluginSet(cx, op);
    case "plugin.patch":
      return pluginPatch(cx, op);
    case "plugin.badge":
      return pluginBadge(cx, op);
    case "plugin.mark":
      return pluginMark(cx, op);
    case "plugin.card":
      return pluginCard(cx, op);
    case "reminder.handle":
      return reminderHandle(cx, op);
    case "next.order":
      return nextOrder(cx, op);
    case "undo":
      return undo(cx, op.mutation);
    default:
      return op satisfies never;
  }
}

/** As `Board.holdsUp`, `t` in its folder as that is now, archived or not. */
const held = (cx: Cx, t: Task) => holdsUp(t, !!t.paused || archived(cx, t.folder_id), cx.local);

/** As `Cx::settle` in mutate/mod.rs: of the tasks due some days after their prerequisites are done that
 * the change concerns, gives those with all of them done the day it was made, and takes that back
 * from those a prerequisite came to hold up in it, but for a repeating one done before, its time come
 * round again (docs/design/dates.md#前置完成后的截止). */
function settle(cx: Cx) {
  const concerned = new Set<TaskId>();
  // A prerequisite that came to hold up a task, and the task, as `depKey` has them.
  const newly = new Set<string>();
  // Tasks that came to hold up those after them, or stopped.
  const turned: [TaskId, boolean][] = [];
  for (const e of cx.effects) {
    if (e.kind === "task" && e.after) {
      if (!same(e.before?.due_after, e.after.due_after)) concerned.add(e.after.id);
      const holds = held(cx, e.after);
      // Moved, by what it was in then, which the change may have restored or deleted since.
      if (e.before && (e.before.folder_id !== e.after.folder_id || holds !== held(cx, e.before))) turned.push([e.after.id, holds]);
    } else if (e.kind === "folder" && e.before && e.after) {
      // Archived or taken back out, itself or with where it is: the repeating tasks in it hold up nothing meanwhile.
      const as = (f: Folder) => [f.archived_at === undefined, f.parent_id];
      if (same(as(e.before), as(e.after)) || !cx.d.folders.has(e.after.id)) continue;
      for (const t of subtreeTasks(cx, e.after.id)) if (t.due?.repeat) turned.push([t.id, held(cx, t)]);
    } else if (e.kind === "dependency") {
      const dep = (e.before ?? e.after)!;
      concerned.add(dep.after);
      if (e.after) newly.add(depKey(dep.before, dep.after));
    }
  }
  for (const [id, holds] of turned) {
    for (const dep of cx.d.dependencies.values()) {
      if (dep.before !== id) continue;
      concerned.add(dep.after);
      if (holds) newly.add(depKey(dep.before, dep.after));
    }
  }
  for (const id of concerned) {
    const t = cx.d.tasks.get(id);
    if (!t?.due_after) continue;
    const holding = [...cx.d.dependencies.values()].filter((dep) => dep.after === id && held(cx, cx.d.tasks.get(dep.before)!));
    // As the rules have it, in a plugin's view-only folder too.
    const unbarred = cx.unbarred;
    cx.unbarred = true;
    if (!t.unlocked_on && !holding.length) updateTask(cx, t, { ...t, unlocked_on: cx.local.today });
    else if (t.unlocked_on && holding.some((dep) => newly.has(depKey(dep.before, id)) && !comesRound(cx.d.tasks.get(dep.before)!))) {
      updateTask(cx, t, { ...t, unlocked_on: undefined });
    }
    cx.unbarred = unbarred;
  }
}

/** As `mutate::hidden`: where in `effects`, made in `d` as it is now, what went on in plugins' hidden folders is,
 * what was deleted known by what they say of it. */
export function hiddenIn(d: Data, effects: Effect[]): number[] {
  const gone = new Map(effects.flatMap((e) => (e.kind === "folder" && e.before && !e.after ? [[e.before.id, e.before]] : [])));
  const tasks = new Map(effects.flatMap((e) => (e.kind === "task" ? [[(e.after ?? e.before)!.id, (e.after ?? e.before)!]] : [])));
  const folder = (f: FolderId | null): boolean => {
    for (let at = f; at !== null; ) {
      const g = gone.get(at);
      if (!g) return areaIn(d, at)?.access === "hidden";
      if (g.plugin?.access === "hidden") return true;
      at = g.parent_id;
    }
    return false;
  };
  const placed = (f: Folder) => f.plugin?.access === "hidden" || folder(f.parent_id);
  const task = (id: TaskId) => {
    const t = tasks.get(id) ?? d.tasks.get(id);
    return t !== undefined && folder(t.folder_id);
  };
  const hidden = (e: Effect): boolean => {
    if (e.kind === "folder") return [e.before, e.after].every((f) => !f || placed(f));
    if (e.kind === "task") return [e.before, e.after].every((t) => !t || folder(t.folder_id));
    const on = tasksOf(e);
    return on.length > 0 && on.every(task);
  };
  return effects.flatMap((e, i) => (hidden(e) ? [i] : []));
}
