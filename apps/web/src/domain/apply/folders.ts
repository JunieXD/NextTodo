// Changes to folders.

import type { Folder } from "../../api/types/Folder";
import type { FolderId } from "../../api/types/FolderId";
import { tr } from "../../i18n";
import { copyName } from "../copy";
import { same } from "../data";
import { lastKey } from "../keys";
import { namedAmong, outOfTree, placesIn } from "../plugins";
import { deleteAttachment } from "./attachments";
import { type Cx, type OpOf, push, Rejected } from "./cx";
import { cutDependency } from "./dependencies";
import { deleteJob } from "./jobs";
import { type Space, areaAt, areaToBe, checkItsPlugins, edits, getFolder, lockedArea, ownerIn, sharedRoot, spaceOf, stays, subtreeOf, subtreeTasks } from "./places";
import { deleteCompletion } from "./records";

export function folderCreate(cx: Cx, op: OpOf<"folder.create">) {
  if (cx.d.folders.has(op.id)) throw new Rejected("conflict", tr("文件夹 ID 已存在"));
  const parent = op.parent_id ?? null;
  const by = cx.plugin;
  if (op.access && !by) throw new Rejected("forbidden", tr("只有插件能有自己的文件夹"));
  if (op.show && !op.access) throw unownedShow();
  if (op.show && op.access === "hidden") throw hiddenShow();
  if (op.plugins && !op.access) throw unownedPlugins();
  if (op.plugins && op.access !== "hidden") throw openedNotHidden();
  if (parent) getFolder(cx, parent);
  const keys = [...cx.d.folders.values()].filter((f) => f.parent_id === parent).map((f) => f.sort_key);
  const sort_key = op.sort_key ?? lastKey(keys);
  createFolder(cx, {
    id: op.id,
    parent_id: parent,
    name: op.name,
    sort_key,
    color: op.color ?? null,
    icon: op.icon ?? null,
    description: op.description ?? "",
    created_at: cx.now,
    updated_at: cx.now,
    ...(op.sort_by && { sort_by: op.sort_by }),
    ...(op.access && by && { plugin: { id: by, access: op.access, ...(op.show && { show: placesIn(op.show) }), ...(op.plugins && { plugins: op.plugins }) } }),
  });
}

export function folderUpdate(cx: Cx, op: OpOf<"folder.update">) {
  const before = getFolder(cx, op.id);
  checkItsPlugins(cx, before);
  const f = { ...before };
  if (op.name !== undefined) f.name = op.name;
  if (op.parent_id !== undefined) f.parent_id = op.parent_id;
  if (op.sort_key !== undefined) f.sort_key = op.sort_key;
  if (op.sort_by !== undefined) f.sort_by = op.sort_by ?? undefined;
  if (op.color !== undefined) f.color = op.color;
  if (op.icon !== undefined) f.icon = op.icon;
  if (op.description !== undefined) f.description = op.description;
  if (op.archived !== undefined) f.archived_at = op.archived ? (f.archived_at ?? cx.now) : undefined;
  if (op.access !== undefined) {
    if (!f.plugin || f.plugin.id !== cx.plugin || ownerIn(cx, f.id) !== cx.me) throw unownedAccess();
    if (!outOfTree(f) || f.plugin.access === "hidden" || op.access === "hidden") {
      throw new Rejected("invalid", tr("插件的文件夹中，只有不在文件夹树里显示的能改 access，只能在 edit 和 view 之间改"));
    }
    f.plugin = { ...f.plugin, access: op.access };
  }
  if (op.show !== undefined) {
    // As in mutate/folders.rs: not another's, shared.
    if (!f.plugin || f.plugin.id !== cx.plugin || ownerIn(cx, f.id) !== cx.me) throw unownedShow();
    if (op.show && f.plugin.access === "hidden") throw hiddenShow();
    const { show: _, ...plugin } = f.plugin;
    f.plugin = { ...plugin, ...(op.show && { show: placesIn(op.show) }) };
    // As in mutate/folders.rs: in the folder tree or out of it as it was made.
    if (outOfTree(f) !== outOfTree(before)) throw new Rejected("invalid", tr("插件的文件夹在不在文件夹树里显示，建好就不能改"));
  }
  if (op.plugins !== undefined) {
    if (!f.plugin || f.plugin.id !== cx.plugin || ownerIn(cx, f.id) !== cx.me) throw unownedPlugins();
    const { plugins: _, ...plugin } = f.plugin;
    f.plugin = { ...plugin, ...(op.plugins && { plugins: op.plugins }) };
    if (op.plugins && f.plugin.access !== "hidden") throw openedNotHidden();
  }
  updateFolder(cx, before, f);
}

export function folderDelete(cx: Cx, op: OpOf<"folder.delete">) {
  checkItsPlugins(cx, getFolder(cx, op.id));
  deleteFolder(cx, op.id);
}

/** Folder `f` as it comes back, as `Cx::unclaimed` has it: a plugin's, the plugin removed since, as the
 * user's own; but a hidden one. Someone else's, as the server knows their plugins. */
export function unclaimed(cx: Cx, f: Folder): Folder {
  if (!f.plugin || f.plugin.access === "hidden" || cx.d.plugins.get(f.plugin.id)?.package || ownerIn(cx, f.parent_id) !== cx.me) return f;
  return disowned(cx, f);
}

/** As `Cx::disowned`: plugin folder `f` as the user's own, its plugin gone; one out of the folder tree, its
 * name apart from the user's, takes one free among them. */
export function disowned(cx: Cx, f: Folder): Folder {
  const { plugin: _, ...own } = f;
  return namedAmong(f) ? { ...own, name: copyName(f.name, (n) => !!named(cx, own, n)) } : own;
}

/** Another folder beside `f`, among the names it is to be unique among, called `name`. */
function named(cx: Cx, f: Folder, name: string): Folder | undefined {
  return [...cx.d.folders.values()].find((o) => {
    // Folders others share are at the top of no tree of the user's.
    const elsewhere = cx.d.shares.get(o.id)?.owner !== undefined && cx.d.shares.get(o.id)!.owner !== cx.me;
    return o.id !== f.id && o.parent_id === f.parent_id && o.name === name && !elsewhere && namedAmong(o) === namedAmong(f);
  });
}

function checkName(cx: Cx, f: Folder) {
  const other = named(cx, f, f.name);
  if (!other) return;
  const { name } = f;
  throw new Rejected("conflict", other.archived_at === undefined ? tr("同一层级已有名为“{{name}}”的文件夹", { name }) : tr("同一层级已有名为“{{name}}”的文件夹，它已归档", { name }));
}

/** As `Cx::placed`: a plugin's fenced folder at the root, and none in one. */
function checkPlace(cx: Cx, f: Folder) {
  if (!f.plugin || f.parent_id === null) return;
  if (lockedArea(f)) throw atRoot();
  if (areaAt(cx, f.parent_id)) throw nested();
}

export function createFolder(cx: Cx, f: Folder) {
  checkPlace(cx, f);
  spaceOf(cx, f.parent_id);
  checkName(cx, f);
  push(cx, { kind: "folder", before: null, after: f });
}

/** Changes a folder. One moved into or out of a shared folder takes along everything in it; its
 * tasks lose the dependencies on what stays behind, and the assignees who can't see them now. */
export function updateFolder(cx: Cx, before: Folder, after: Folder) {
  if (same(before, after)) return;
  const from = spaceOf(cx, before.id);
  const shared = from.root === before.id;
  // Its description and how it lists its tasks are of what is in it, which the members who can edit
  // change too.
  if (shared && from.owner !== cx.me && !same({ ...after, description: before.description, sort_by: before.sort_by }, before)) {
    throw new Rejected("forbidden", tr("仅共享人可改名、移动、归档或删除共享的文件夹"));
  }
  let to = from;
  if (after.parent_id !== before.parent_id && after.parent_id !== null) {
    getFolder(cx, after.parent_id);
    for (let cur: FolderId | null = after.parent_id; cur !== null; cur = cx.d.folders.get(cur)!.parent_id) {
      if (cur === after.id) throw new Rejected("folder_cycle", tr("文件夹不能移入自身或其子文件夹"));
    }
  }
  if (after.parent_id !== before.parent_id) {
    const there = spaceOf(cx, after.parent_id);
    if (there.root && subtreeOf(cx, before.id).some((f) => cx.d.shares.has(f.id))) {
      throw new Rejected("invalid", tr("共享的文件夹不能移入另一个共享的文件夹"));
    }
    checkPlace(cx, after);
    stays(areaToBe(cx, before), areaToBe(cx, after));
    // A shared folder takes its space along.
    if (!shared) to = there;
  }
  if (after.parent_id !== before.parent_id || after.name !== before.name) checkName(cx, after);
  if (from.root !== to.root) {
    cutOff(cx, before.id);
    carryOver(cx, before.id, from, to);
  }
  push(cx, { kind: "folder", before, after: { ...after, updated_at: cx.now } });
}

/** Cuts the dependencies between the tasks in the subtree rooted at `id` and those outside it. */
export function cutOff(cx: Cx, id: FolderId) {
  const inside = new Set(subtreeTasks(cx, id).map((t) => t.id));
  for (const dep of [...cx.d.dependencies.values()]) {
    if (inside.has(dep.before) !== inside.has(dep.after)) cutDependency(cx, dep);
  }
}

/** Makes the tasks in the subtree rooted at `id`, moved from `from` to `to`, belong there: to `to`'s
 * owner, numbered anew if that is someone else, assigned only to people there. */
function carryOver(cx: Cx, id: FolderId, from: Space, to: Space) {
  for (const t of subtreeTasks(cx, id)) {
    const after = { ...t, assignees: t.assignees.filter((u) => to.root && edits(to, u)) };
    if (to.owner !== from.owner) after.number = 0;
    if (!same(t, after)) push(cx, { kind: "task", before: t, after });
  }
}

/** Removes everything in the subtree: dependencies, attachments, completion records, tasks, AI jobs, then folders deepest first, so that
 * undo brings it all back in reverse order. Shared folders inside go first. A shared folder stops
 * being shared first, its tasks assigned to nobody before, so that bringing it back shares it again
 * and then assigns them again. */
export function deleteFolder(cx: Cx, id: FolderId) {
  spaceOf(cx, id);
  const share = cx.d.shares.get(id);
  if (share) {
    if (share.owner !== cx.me) throw new Rejected("forbidden", tr("仅共享人可改名、移动、归档或删除共享的文件夹"));
    for (const t of subtreeTasks(cx, id)) if (t.assignees.length) push(cx, { kind: "task", before: t, after: { ...t, assignees: [] } });
    push(cx, { kind: "share", before: share, after: null });
  } else if (!sharedRoot(cx, id)) {
    for (const f of subtreeOf(cx, id)) if (cx.d.shares.has(f.id)) deleteFolder(cx, f.id);
  }
  const depth = new Map<FolderId, number>([[id, 0]]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of cx.d.folders.values()) {
      if (!depth.has(f.id) && f.parent_id !== null && depth.has(f.parent_id)) {
        depth.set(f.id, depth.get(f.parent_id)! + 1);
        grew = true;
      }
    }
  }
  const tasks = [...cx.d.tasks.values()].filter((t) => t.folder_id !== null && depth.has(t.folder_id));
  const ids = new Set(tasks.map((t) => t.id));
  for (const dep of [...cx.d.dependencies.values()].filter((dep) => ids.has(dep.before) || ids.has(dep.after))) {
    push(cx, { kind: "dependency", before: dep, after: null });
  }
  for (const a of [...cx.d.attachments.values()].filter((a) => a.task_id !== null && ids.has(a.task_id))) deleteAttachment(cx, a);
  for (const c of [...cx.d.completions.values()]) if (ids.has(c.task_id)) deleteCompletion(cx, c);
  for (const b of [...cx.d.plugin_badges.values()]) if (ids.has(b.task)) push(cx, { kind: "plugin_badge", before: b, after: null });
  for (const h of [...cx.d.reminder_handles.values()]) if (ids.has(h.task)) push(cx, { kind: "reminder_handle", before: h, after: null });
  for (const p of [...cx.d.next_order.values()]) if (ids.has(p.task)) push(cx, { kind: "next_order", before: p, after: null });
  for (const t of tasks) push(cx, { kind: "task", before: t, after: null });
  for (const j of [...cx.d.ai_jobs.values()].filter((j) => j.folder_id !== null && depth.has(j.folder_id))) deleteJob(cx, j);
  const folders = [...depth].sort((a, b) => b[1] - a[1]).map(([f]) => cx.d.folders.get(f)!);
  for (const f of folders) push(cx, { kind: "folder", before: f, after: null });
}

const atRoot = () => new Rejected("invalid", tr("插件 view、hidden 或不在文件夹树里显示的文件夹只能在根目录"));

const nested = () => new Rejected("invalid", tr("插件 view、hidden 或不在文件夹树里显示的文件夹里不能再有插件的文件夹"));

/** As `ops::unowned_show`. */
const unownedAccess = () => new Rejected("invalid", tr("只有插件自己的文件夹能设置 access，且只有这个插件能改"));
const unownedShow = () => new Rejected("invalid", tr("只有插件自己的文件夹能设置 show，且只有这个插件能改"));

const hiddenShow = () => new Rejected("invalid", tr("hidden 的文件夹不显示在任何地方，不能设置 show"));

const unownedPlugins = () => new Rejected("invalid", tr("只有插件自己的文件夹能设置 plugins，且只有这个插件能改"));

const openedNotHidden = () => new Rejected("invalid", tr("只有 hidden 的文件夹能开放给别的插件，别的照 access"));
