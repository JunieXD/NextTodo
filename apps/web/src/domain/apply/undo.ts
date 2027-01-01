// Undoing a change: setting back what it changed, part by part, each still as it left it, and leaving what changed since
// (docs/design/history.md). As mutate/undo.rs.

import type { AiJobId } from "../../api/types/AiJobId";
import type { Dependency } from "../../api/types/Dependency";
import type { Due } from "../../api/types/Due";
import type { Effect } from "../../api/types/Effect";
import type { Folder } from "../../api/types/Folder";
import type { FolderId } from "../../api/types/FolderId";
import type { MutationId } from "../../api/types/MutationId";
import type { PluginData } from "../../api/types/PluginData";
import type { Prefs } from "../../api/types/Prefs";
import type { Repeat } from "../../api/types/Repeat";
import type { Role } from "../../api/types/Role";
import type { Share } from "../../api/types/Share";
import type { Task } from "../../api/types/Task";
import { tr } from "../../i18n";
import { madeBy } from "../calls";
import { completionKey, depKey, inPlaceOf, same } from "../data";
import { createAttachment, deleteAttachment, updateAttachment, visibleAttachment } from "./attachments";
import { checkTimes, fitStart, listed } from "./check";
import { type Cx, type OpOf, push, Rejected } from "./cx";
import { createDependency, deleteDependency, isCut, stayCut, together } from "./dependencies";
import { createFolder, deleteFolder, unclaimed, updateFolder } from "./folders";
import { deleteJob, jobBack, undoCalls, updateJob, was } from "./jobs";
import { getJob, getTask, seenTask, subtreeOf, visibleFolder, visibleTask } from "./places";
import { checkStyles } from "./prefs";
import { completionReplacement, completionsSince, deleteCompletion, recordCompletion, sameRecord, stillLast } from "./records";
import { addMember, removeMember, setRole } from "./shares";
import { createTask, deleteTask, updateTask } from "./tasks";

export function completionUndo(cx: Cx, op: OpOf<"completion.undo">) {
  const t = getTask(cx, op.task_id);
  const id = cx.lastDone(t, (c) => cx.d.completions.get(completionKey(c)));
  if (!id) throw new Rejected("conflict", tr("“{{title}}”没有能撤销的那次完成", { title: t.title }));
  undo(cx, id);
}

/** As `Cx::undo`: undoes change `id`, going into plugins' view-only and hidden folders as it did: made by no
 * plugin, only as the rules have it. */
export function undo(cx: Cx, id: MutationId) {
  const unbarred = cx.unbarred;
  cx.unbarred = cx.pluginOf(id) === null;
  undoEffects(cx, id);
  cx.unbarred = unbarred;
}

/** Restores what a mutation changed, newest change first, as the server does: removed entities
 * come back unchanged; changes whose target is already gone or back are skipped; bringing
 * something back into a folder or onto a task that is gone fails. */
function undoEffects(cx: Cx, id: MutationId) {
  const effects = cx.effectsOf(id);
  if (!effects) throw new Rejected("not_found", tr("待撤销的改动不存在或已过期"));
  const now = cx.now;
  const soFar = [...cx.effects];
  // A folder it made goes empty, in turn, freeing its name for one it deleted. Holding what was put
  // in it since, it waits for the end: what it made goes in turn before, what else stays, and the
  // folder with that.
  const ours = new Set(effects.flatMap((e) => (e.kind === "folder" && !e.before ? [e.after!.id] : [])));
  // Nothing in it but folders in `only`, and in them the same: no task, no AI job.
  const onlyFoldersOf = (id: FolderId, only: Set<FolderId>) => {
    const inside = subtreeOf(cx, id);
    const ids = new Set(inside.map((f) => f.id));
    return inside.every((f) => only.has(f.id)) && ![...cx.d.tasks.values(), ...cx.d.ai_jobs.values()].some((x) => x.folder_id !== null && ids.has(x.folder_id));
  };
  const made: FolderId[] = [];
  // The tasks this brings back, or sets back to how often they were done: only their records come
  // back, one back from elsewhere having those it came back with. A deletion took the records out
  // before the task, so going backwards the task comes back first; a count is known up front, as a
  // time done again before a time kept a record each had its earlier record taken out after the
  // count went up.
  const counted = new Set(effects.flatMap((e) => (e.kind === "task" && e.before && e.after && !same(e.before.completions, e.after.completions) ? [e.before.id] : [])));
  // Made by it, a task goes with its records: whatever they are now.
  const madeTasks = new Set(effects.flatMap((e) => (e.kind === "task" && !e.before && e.after ? [e.after.id] : [])));
  const edited = new Set(effects.flatMap((e, i) => {
    const record = completionReplacement(effects[i - 1], e);
    return record ? [record.task_id] : [];
  }));
  const met = new Map<string, { found: unknown; left: unknown }>();
  const step = <X>(key: string, cur: X, before: X, after: X): Step<X> => {
    const { found, left } = (met.get(key) ?? { found: cur, left: after }) as Pick<Step<X>, "found" | "left">;
    met.set(key, { found, left });
    return { cur, before, after, found, left };
  };
  let skip: number | undefined;
  const keptToo = putsBackKept(cx.keptToo, effects);
  // As `Cx::undo`: undone by others than the plugin that made it, what went on in its hidden folders stays.
  const by = cx.pluginOf(id);
  const unseen = new Set(by && by.plugin !== cx.plugin ? by.hidden : []);
  // The steps that made or changed each task and folder. All of one it changed but where it is goes back at the first,
  // step by step, and only what comes of that is kept: what it was in between may not go with what changed since. One
  // it made goes as it is.
  const steps = new Map<string, number[]>();
  // Whether each dependency it added or removed was there before the change and after it.
  const linked = new Map<string, { before: boolean; after: boolean }>();
  for (const [i, e] of effects.entries()) {
    if (unseen.has(i)) continue;
    const key = (e.kind === "task" || e.kind === "folder") && e.after && `${e.kind} ${e.after.id}`;
    if (key) steps.set(key, [...(steps.get(key) ?? []), i]);
    if (e.kind !== "dependency") continue;
    const { before, after } = (e.before ?? e.after)!;
    linked.set(depKey(before, after), { before: linked.get(depKey(before, after))?.before ?? !!e.before, after: !!e.after });
  }
  // The dependencies to come back, once all else has: those it added may make a cycle with them.
  const unlinked: Dependency[] = [];
  for (const [i, e] of [...effects.entries()].reverse()) {
    if (i === skip || unseen.has(i)) continue;
    if (e.kind === "folder") {
      if (!e.before) {
        const id = e.after!.id;
        if (visibleFolder(cx, id)) {
          if (onlyFoldersOf(id, new Set([id]))) deleteFolder(cx, id);
          else made.push(id);
        }
      } else if (!e.after) {
        const f = e.before;
        // Its ID taken again by one it made, which still holds what was put in it since.
        if (made.includes(f.id)) throw new Rejected("conflict", tr("文件夹“{{name}}”无法恢复：取代它的文件夹中已加入内容，请先移出", { name: f.name }));
        if (cx.d.folders.has(f.id)) continue;
        if (f.parent_id !== null && !cx.d.folders.has(f.parent_id)) {
          throw new Rejected("not_found", tr("文件夹“{{name}}”原所在的文件夹已删除", { name: f.name }));
        }
        createFolder(cx, { ...unclaimed(cx, f), updated_at: now });
      } else {
        const cur = visibleFolder(cx, e.before.id);
        if (cur) {
          const key = `folder ${cur.id}`;
          // Where it is, with its place there.
          const place = backWith(step(key, cur, e.before, e.after), false, (f) => f.parent_id, ({ parent_id, sort_key }) => ({ parent_id, sort_key }));
          let restored = cur;
          const all = steps.get(key)!;
          if (all[0] === i) {
            for (const i of [...all].reverse()) {
              const { before, after } = effects[i] as Extract<Effect, { kind: "folder" }>;
              if (before && after) restored = restoreFolder(step(key, restored, before, after));
            }
          }
          updateFolder(cx, cur, { ...restored, ...place });
        }
      }
    } else if (e.kind === "task") {
      if (!e.before) {
        if (visibleTask(cx, e.after!.id)) deleteTask(cx, e.after!.id);
      } else if (!e.after) {
        const t = e.before;
        if (cx.d.tasks.has(t.id)) continue;
        if (t.folder_id !== null && !cx.d.folders.has(t.folder_id)) {
          throw new Rejected("not_found", tr("“{{title}}”原所在的文件夹已删除", { title: t.title }));
        }
        counted.add(t.id);
        createTask(cx, { ...t, updated_at: now, updated_by: cx.me, updated_via: null });
      } else {
        const cur = visibleTask(cx, e.before.id);
        if (!cur) continue;
        const key = `task ${cur.id}`;
        // Where it is, with its place there.
        const place = backWith(step(key, cur, e.before, e.after), false, (t) => t.folder_id, ({ folder_id, sort_key }) => ({ folder_id, sort_key }));
        let restored = cur;
        const all = steps.get(key)!;
        if (all[0] === i) {
          for (const i of [...all].reverse()) {
            const { before, after } = effects[i] as Extract<Effect, { kind: "task" }>;
            if (!before || !after) continue;
            // It is to be that time once more, whatever its dates are now; a date correction may reschedule a repeat even
            // when its summary stays the same.
            const again = !same(before.completions, after.completions) || (edited.has(before.id) && (!same(before.due, after.due) || before.start !== after.start || before.done_at !== after.done_at));
            if (again && (!same(restored.completions, after.completions) || !stillLast(before.completions, after.completions, completionsSince(cx, id, cur.id, soFar)))) {
              throw new Rejected("conflict", tr("“{{title}}”此后又完成或撤销过，请先撤销之后的那次", { title: cur.title }));
            }
            restored = restoreTask(step(key, restored, before, after), again);
          }
          // Reminders by when it can be done from go with nothing to go by; so does the day prerequisites were done, without
          // a due date counting from it.
          restored = { ...restored, start_reminders: fitStart(restored), unlocked_on: restored.due_after && restored.unlocked_on };
          // Set back part by part, the times may no longer fit together (docs/design/history.md).
          try {
            checkTimes(restored);
          } catch (e) {
            throw e instanceof Rejected ? new Rejected("conflict", tr("之后又改了时间，无法撤销")) : e;
          }
        }
        updateTask(cx, cur, { ...restored, ...place });
      }
    } else if (e.kind === "attachment") {
      if (!e.before) {
        const cur = visibleAttachment(cx, e.after!.id);
        if (cur) deleteAttachment(cx, cur);
      } else if (!e.after) {
        const a = e.before;
        if (cx.d.attachments.has(a.id)) continue;
        // Whether its file is still kept, only the server knows.
        if (a.task_id !== null ? !cx.d.tasks.has(a.task_id) : !cx.d.ai_jobs.has(a.job_id!)) {
          throw new Rejected("not_found", tr("附件“{{name}}”所属的事项已删除", { name: a.name }));
        }
        createAttachment(cx, a);
      } else {
        const cur = visibleAttachment(cx, e.before.id);
        // What it belongs to is one thing, in two fields, as the server has it.
        if (!cur) continue;
        const s = step(`attachment ${cur.id}`, cur, e.before, e.after);
        updateAttachment(cx, cur, {
          ...restore(s, ["name"]),
          ...back(s, false, ({ task_id, job_id }) => ({ task_id, job_id })),
          // The file it had, with what that is; whether it is still kept, only the server knows.
          ...back(s, false, ({ file, type, size }) => ({ file, type, size })),
        });
      }
    } else if (e.kind === "ai_job") {
      if (!e.before) {
        if (cx.d.ai_jobs.has(e.after!.id)) deleteJob(cx, getJob(cx, e.after!.id));
      } else if (!e.after) {
        if (!cx.d.ai_jobs.has(e.before.id)) jobBack(cx, e.before);
      } else if (e.before.plugins) {
        // The calls it had done, undone with what they made (docs/ai.md#确认和执行).
        checkCallsRest(cx, e.after.id);
        const stood = new Map(e.before.plugins.calls.map((c) => [c.id, c.state]));
        for (const c of [...(e.after.plugins?.calls ?? [])].reverse()) {
          if (stood.has(c.id) && !same(stood.get(c.id), c.state)) for (const m of [...madeBy(c.state)].reverse()) undoWhole(cx, m);
        }
        undoCalls(cx, e.before, e.after);
      } else if (e.after.plugins && e.before.folder_id === e.after.folder_id) {
        // Kept with what plugins are to do, the tasks organizing added in the same change: as it was, while as it was
        // left; back if gone (docs/ai.md#用插件的功能).
        const cur = cx.d.ai_jobs.get(e.after.id);
        if (cur?.plugins) checkCallsRest(cx, cur.id);
        if (!cur) jobBack(cx, e.before);
        else if (same({ ...cur, updated_at: e.after.updated_at }, e.after)) updateJob(cx, cur, was(e.before, now));
      }
      // Starting, failing and retrying are the job's own course, not undone.
    } else if (e.kind === "share") {
      const { folder_id, owner } = (e.before ?? e.after)!;
      if (owner !== cx.me) throw new Rejected("forbidden", tr("仅共享人可添加、移除成员或修改权限"));
      if (!cx.d.folders.has(folder_id)) continue;
      // Those it added go, those it took off come back as they were, and those whose role it changed
      // have it back, as far as nothing has done so since.
      const unshared: Pick<Share, "members" | "viewers"> = { members: [], viewers: [] };
      const s = step(`share ${folder_id}`, cx.d.shares.get(folder_id) ?? unshared, e.before ?? unshared, e.after ?? unshared);
      const isIn = (u: string) => s.cur.members.includes(u);
      const wasIn = (u: string) => back(s, false, (x) => x.members.includes(u));
      const role = (u: string): Role => (s.before.viewers.includes(u) ? "view" : "edit");
      for (const u of s.after.members.filter((u) => isIn(u) && !wasIn(u))) removeMember(cx, folder_id, u);
      for (const u of s.before.members.filter((u) => !isIn(u) && wasIn(u))) {
        addMember(cx, folder_id, u);
        setRole(cx, folder_id, u, role(u));
      }
      for (const u of s.before.members.filter((u) => s.after.members.includes(u) && isIn(u))) {
        if (back(s, false, (x) => x.viewers.includes(u)) !== s.cur.viewers.includes(u)) setRole(cx, folder_id, u, role(u));
      }
      // Settings set as such are not undone (docs/ui/settings.md#跟着账号的设置), but for what renaming or deleting a tag
      // changed in the tag styles and kept filters; those set along with other things are. Each as long as it is as the
      // change left it, each tag's style and each filter by itself; put back beside those set since, the styles may be too
      // many.
    } else if (e.kind === "prefs") {
      const cur = cx.d.prefs;
      if (!cur || !e.before || !e.after) continue;
      const s = step("prefs", cur, e.before, e.after);
      const alone = effects.every((e) => e.kind === "prefs");
      const prefs = {
        ...(alone ? cur : restore(s, [...Object.keys(e.before), ...Object.keys(e.after)] as (keyof Prefs)[])),
        tag_styles: putBack(part(s, (p) => p.tag_styles), (style) => style.name),
        filters: putBack(part(s, (p) => p.filters), (f) => f.name),
      };
      checkStyles(prefs, "conflict");
      if (!same(cur, prefs)) push(cx, { kind: "prefs", before: cur, after: prefs });
    } else if (keptToo && ofPlugin(e)) {
      undoKept(cx, e);
    } else if (keptByUndo(e)) {
      continue;
    } else if (e.kind === "next_order") {
      // Where the user had put a task deleted comes back with it; put there anew, it stays as the user's other
      // settings do.
      const was = e.before;
      if (was && !e.after && visibleTask(cx, was.task) && !cx.d.next_order.has(was.task)) push(cx, { kind: "next_order", before: null, after: was });
    } else if (e.kind === "completion") {
      const cur = cx.d.completions.get(completionKey((e.before ?? e.after)!));
      if (!e.before) {
        const added = e.after!;
        const replaced = completionReplacement(effects[i - 1], e);
        if (replaced) skip = i - 1;
        if (cur && visibleTask(cx, cur.task_id)) {
          if (!madeTasks.has(cur.task_id) && !sameRecord(cur, added)) throw new Rejected("conflict", tr("该完成记录此后又被修改，请先撤销之后的改动"));
          deleteCompletion(cx, cur);
          if (replaced) recordCompletion(cx, replaced);
        }
      } else if (!cur && counted.has(e.before.task_id) && visibleTask(cx, e.before.task_id)) recordCompletion(cx, e.before);
    } else {
      const dep = (e.before ?? e.after)!;
      const { before, after } = linked.get(depKey(dep.before, dep.after))!;
      // Only what it did in all: linked it, or took off the link there was.
      if (before === after || before !== !!e.before) continue;
      if (before) unlinked.push(dep);
      else {
        // Cut as its tasks were moved back just now, it was still there.
        stayCut(cx, dep);
        const now = cx.d.dependencies.get(depKey(dep.before, dep.after));
        if (now && visibleTask(cx, now.before)) deleteDependency(cx, now);
      }
    }
  }
  // Of one it removed more than once, adding it anew in between, the last here is the one there was.
  for (const dep of unlinked.reverse()) {
    const [before, after] = [visibleTask(cx, dep.before), visibleTask(cx, dep.after)];
    if (!before || !after) throw new Rejected("not_found", tr("待恢复的依赖所关联的事项已删除"));
    // Linked again since, or moved apart, they stay so.
    if (!cx.d.dependencies.has(depKey(dep.before, dep.after)) && !isCut(cx, dep) && together(cx, before, after)) createDependency(cx, dep);
  }
  for (const id of made) if (cx.d.folders.has(id) && onlyFoldersOf(id, ours)) deleteFolder(cx, id);
}

/** Throws while calls of job `id` are being done: what came of it isn't undone then. */
function checkCallsRest(cx: Cx, id: AiJobId) {
  if (cx.d.ai_jobs.get(id)?.state === "running") throw new Rejected("conflict", tr("插件动作正在执行，请稍后再撤销"));
}

/** As `puts_back_kept` in crates/server/src/mutate/undo.rs: whether undoing a change that did `effects` puts back what plugins keep too,
 * for which the log has it whole: one made in a `run` of a plugin's action, and one that did a job's calls or undid them. */
export const putsBackKept = (run: boolean, effects: Effect[]) => run || effects.some((e) => e.kind === "ai_job" && !!(e.before ?? e.after)!.plugins);

/** As `Cx::undo_whole`: undoes change `id`, made by a plugin's action or taken before it, whoever made it, with what the plugin keeps. */
function undoWhole(cx: Cx, id: MutationId) {
  const { plugin, keptToo } = cx;
  Object.assign(cx, { plugin: cx.pluginOf(id)?.plugin, keptToo: true });
  undo(cx, id);
  Object.assign(cx, { plugin, keptToo });
}

type Kept = Extract<Effect, { kind: "plugin_data" | "plugin_badge" | "plugin_mark" | "plugin_card" }>;

const ofPlugin = (e: Effect): e is Kept => e.kind === "plugin_data" || e.kind === "plugin_badge" || e.kind === "plugin_mark" || e.kind === "plugin_card";

/** Whichever change set it. */
const sameValue = (a: PluginData | null, b: PluginData | null) => (a && b ? same(a.value, b.value) : a === b);

/** As `Cx::undo_kept`: puts back what `e` changed of what a plugin keeps, still as it left it, while the plugin is there and the
 * task it is on. */
function undoKept(cx: Cx, e: Kept) {
  const of = (e.after ?? e.before)!;
  if (!cx.d.plugins.get(of.plugin)?.package) return;
  if ("task" in of && !seenTask(cx, of.task)) return;
  const cur = inPlaceOf(cx.d, e);
  if (e.kind === "plugin_data" ? sameValue(cur as PluginData | null, e.after) : same(cur, e.after)) push(cx, { ...e, before: cur, after: e.before } as Kept);
}

/** What a change made of a thing, undone a step at a time going backwards: the thing as it is now, before the step and
 * after it; and as undoing found it and the change had left it, which tell whether a part `of` it has been changed since,
 * however often the change changed it. */
interface Step<X> {
  cur: X;
  before: X;
  after: X;
  found: X;
  left: X;
}

/** The same step of a part of it. */
const part = <X, Y>(s: Step<X>, of: (x: X) => Y): Step<Y> => ({ cur: of(s.cur), before: of(s.before), after: of(s.after), found: of(s.found), left: of(s.left) });

/** Whether the part `of` it is still as the change left it. */
const asLeft = <X>(s: Step<X>, of: (x: X) => unknown) => same(of(s.found), of(s.left));

/** The part `of` it with the step undone: as it was before while it is still as the change left it, as it is once changed
 * since; `anyway`, as it was before if the step changed it at all. */
function back<X, T>(s: Step<X>, anyway: boolean, of: (x: X) => T): T {
  const was = of(s.before);
  return !same(was, of(s.after)) && (anyway || asLeft(s, of)) ? was : of(s.cur);
}

/** As `back`, of a part that is a `main` thing with a detail of it, as the folder a task is in and its place there: the
 * step having changed the main thing, that alone tells whether it is still as the change left it, the detail going with
 * it. */
function backWith<X, T>(s: Step<X>, anyway: boolean, main: (x: X) => unknown, of: (x: X) => T): T {
  if (!same(main(s.before), main(s.after)) && (anyway || asLeft(s, main))) return of(s.before);
  return back(s, false, of);
}

/** It with these fields as undoing the step leaves them, each a part of its own (`back`). */
function restore<T extends object>(s: Step<T>, fields: readonly (keyof T)[]): T {
  const restored = { ...s.cur };
  for (const f of fields) restored[f] = back(s, false, (x) => x[f]);
  return restored;
}

/** Folder `s.cur` with the step undone, but where it is. Where it shows, which its plugin set, not of one made again with
 * its ID since, nor one whose plugin is gone; a plugin's folder made the user's stays theirs. */
const restoreFolder = (s: Step<Folder>): Folder => ({
  ...restore(s, ["name", "sort_by", "archived_at", "color", "icon", "description"]),
  ...(s.before.plugin && s.after.plugin && { plugin: back(s, false, (f) => f.plugin) }),
});

/** Task `s.cur` with the step undone, but where it is; `again`, being that time of a repeating task once more. The times may
 * not fit together, changed since (`checkTimes`), nor go with the reminders. */
function restoreTask(s: Step<Task>, again: boolean): Task {
  // The dates as they are now, before the change and after it: part by part while all are set.
  const byDate = ![s.cur, s.before, s.after].some((t) => t.due_after);
  const deadline = byDate ? { due: restoreDue(part(s, (t) => t.due), again), due_after: undefined } : back(s, again, deadlineOf);
  return {
    ...restore(s, ["title", "description", "paused", "pause_note", "starred", "start_reminders", "remind_at", "unlocked_on", "completions"]),
    // Ended or not and how, with when.
    ...backWith(s, again, (t) => [t.done_at !== null, t.dropped], ({ done_at, dropped }) => ({ done_at, dropped })),
    ...back(s, again, ({ start, start_time }) => ({ start, start_time })),
    ...deadline,
    assignees: [...restoreList(part(s, (t) => t.assignees))].sort(),
    tags: listed(restoreList(part(s, (t) => t.tags ?? []))),
  };
}

/** A list of tags or people with the step undone, each being in it or not a part of its own, those back last; as it was,
 * in that order, while the whole is as the change left it. */
function restoreList<T>(s: Step<T[]>): T[] {
  if (asLeft(s, (list) => list)) return s.before;
  const isIn = (x: T) => back(s, false, (list) => list.includes(x));
  return [...s.cur.filter(isIn), ...s.before.filter((x) => !s.cur.includes(x) && isIn(x))];
}

/** The part of `t` that is its deadline: a due date set, or how it counts from its prerequisites, which gives its due
 * date again. */
const deadlineOf = ({ due, due_after }: Task) => ({ due: due_after ? null : due, due_after });

/** A task's due date with the step undone, part by part (`back`): the date with the day this time was moved from, the
 * time with the reminders, the start of its span with the reminders by it, and the repeat, which the day moved from is
 * under. Set or cleared as a whole, it is one part. The parts may not fit together, changed since (`checkTimes`).
 * `again`, it is to be due as it was then whatever changed since, being that time of a repeating task once more: with a
 * date to go on, but not what else was cleared since. As `restore_due` in Rust. */
function restoreDue(s: Step<Due | null>, again: boolean): Due | null {
  if (!s.before || !s.after || (!s.cur && !again)) return back(s, again, (d) => d);
  const piece = <T>(of: (d: Due) => T) => back(s, again, (d) => (d ? of(d) : undefined));
  const rule = (d: Due): Repeat | undefined => {
    if (!d.repeat) return undefined;
    const { moved_from: _, ...r } = d.repeat;
    return r;
  };
  const on = piece((d) => ({ date: d.date, moved: d.repeat?.moved_from ? { from: d.repeat.moved_from, under: rule(d) } : undefined }));
  if (!on) return null;
  const at = piece(({ time, reminders }) => ({ time, reminders }));
  const from = piece((d) => d.from);
  const repeat = piece(rule);
  return {
    date: on.date,
    ...(at?.time && { time: at.time }),
    ...(at?.reminders && { reminders: at.reminders }),
    ...(repeat && { repeat: { ...repeat, ...(on.moved && same(on.moved.under, repeat) && { moved_from: on.moved.from }) } }),
    ...(from && { from }),
  };
}

/** Tag styles or kept filters with the step undone, entry by entry, told apart by `key`: each it changed that is still as
 * the change left it. One it took away comes back where it was: after the one before it then that is still there, else
 * first. None stand for an empty list. */
function putBack<T>(s: Step<T[] | undefined>, key: (x: T) => string): T[] | undefined {
  const { cur: now, before, after } = s;
  const find = (list: T[] | undefined, k: string) => list?.find((x) => key(x) === k);
  let back = now ?? [];
  for (const k of new Set([...(before ?? []), ...(after ?? [])].map(key))) {
    const b = find(before, k);
    if (same(b, find(after, k)) || !asLeft(s, (list) => find(list, k))) continue;
    if (b === undefined) back = back.filter((x) => key(x) !== k);
    else if (find(back, k)) back = back.map((x) => (key(x) === k ? b : x));
    else {
      const earlier = before!.slice(0, before!.findIndex((x) => key(x) === k)).reverse();
      const at = earlier.map((x) => back.findIndex((y) => key(y) === key(x))).find((i) => i >= 0) ?? -1;
      back = [...back.slice(0, at + 1), b, ...back.slice(at + 1)];
    }
  }
  return same(back, now ?? []) ? now : back;
}

/** What undoing a change leaves as it is, as `Cx::undo`: who people are, the devices, what plugins have and keep, what
 * was done with reminders. */
const KEPT_KINDS = ["person", "device", "plugin", "plugin_data", "plugin_badge", "plugin_mark", "plugin_card", "reminder_handle"] as const;

const keptKinds = new Set<Effect["kind"]>(KEPT_KINDS);

export const keptByUndo = (e: Effect): e is Extract<Effect, { kind: (typeof KEPT_KINDS)[number] }> => keptKinds.has(e.kind);
