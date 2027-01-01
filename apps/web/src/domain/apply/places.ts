// Where things are, and who sees and changes them there.

import type { AiJob } from "../../api/types/AiJob";
import type { AiJobId } from "../../api/types/AiJobId";
import type { Folder } from "../../api/types/Folder";
import type { FolderId } from "../../api/types/FolderId";
import type { PluginFolder } from "../../api/types/PluginFolder";
import type { PluginId } from "../../api/types/PluginId";
import type { Task } from "../../api/types/Task";
import type { TaskId } from "../../api/types/TaskId";
import { tr } from "../../i18n";
import { type Data, same } from "../data";
import { barredTo, fenced } from "../plugins";
import { type Cx, Rejected } from "./cx";

/** Where something is, as far as who can see it: the user's own data, or a folder its owner shares. */
export interface Space {
  owner: string;
  /** The shared folder. */
  root: FolderId | null;
  members: string[];
  /** Those of the members who can only view it. */
  viewers: string[];
  /** The plugin whose hidden folder it is in (docs/design/plugins/folders.md). */
  hidden: PluginId | null;
}

const sees = (space: Space, user: string) => space.owner === user || space.members.includes(user);

export const edits = (space: Space, user: string) => sees(space, user) && !space.viewers.includes(user);

/** The shared folder `f` is in, or is. */
export function sharedRoot(cx: Cx, f: FolderId | null): FolderId | null {
  for (let cur = f; cur !== null; cur = cx.d.folders.get(cur)!.parent_id) if (cx.d.shares.has(cur)) return cur;
  return null;
}

/** Whether folder `f` is archived, or is in one that is (docs/design.md#归档); not one deleted since. */
export function archived(cx: Cx, f: FolderId | null): boolean {
  for (let cur = cx.d.folders.get(f!); cur; cur = cx.d.folders.get(cur.parent_id!)) if (cur.archived_at !== undefined) return true;
  return false;
}

/** Whose folder `f` is: the owner of the shared folder it is in, else the user's. */
export function ownerIn(cx: Cx, f: FolderId | null): string {
  const root = sharedRoot(cx, f);
  return (root === null ? undefined : cx.d.shares.get(root)?.owner) ?? cx.me;
}

/** Where what is in folder `f` is, to be changed: not where the user can only view it, which every
 * change of anything finds out by (docs/design/sharing.md). */
export function spaceOf(cx: Cx, f: FolderId | null): Space {
  const root = sharedRoot(cx, f);
  const share = root ? cx.d.shares.get(root)! : undefined;
  if (share?.viewers.includes(cx.me)) throw new Rejected("forbidden", tr("只能查看该共享文件夹，不能修改"));
  if (barredIn(cx, f) === "view") throw new Rejected("forbidden", tr("只能查看插件的文件夹，不能修改"));
  const area = areaAt(cx, f);
  const hidden = area?.access === "hidden" ? area.id : null;
  return { owner: share?.owner ?? cx.me, root, members: share?.members ?? [], viewers: share?.viewers ?? [], hidden };
}

export function areaAt(cx: Cx, f: FolderId | null): PluginFolder | undefined {
  return areaIn(cx.d, f);
}

/** As `Cx::area_of`: the plugin's fenced folder what is in folder `f`, as it is to be, is in. */
export function areaToBe(cx: Cx, f: Folder): PluginFolder | undefined {
  return f.parent_id === null ? lockedArea(f) : areaAt(cx, f.parent_id);
}

/** What the one making the change can't do in folder `f`, another than the plugin whose folder it is:
 * change it, in a view-only one, or see it, in a hidden one. */
export function barredIn(cx: Cx, f: FolderId | null): "view" | "hidden" | undefined {
  if (cx.unbarred) return undefined;
  const area = areaAt(cx, f);
  return area && barredTo(area, cx.plugin);
}

/** As `Cx::its_plugins`: a plugin's hidden folder itself, opened as it may be to other plugins to change what is in
 * it, is that plugin's alone to change or delete. */
export function checkItsPlugins(cx: Cx, f: Folder) {
  if (f.plugin?.access === "hidden" && !cx.unbarred && f.plugin.id !== cx.plugin) throw new Rejected("forbidden", tr("只有建这个文件夹的插件能修改或删除它"));
}

/** The folders in the subtree rooted at `id`, it first, each before its subfolders. */
export function subtreeOf(cx: Cx, id: FolderId): Folder[] {
  const list = [cx.d.folders.get(id)!];
  for (let i = 0; i < list.length; i++) for (const f of cx.d.folders.values()) if (f.parent_id === list[i].id) list.push(f);
  return list;
}

export function subtreeTasks(cx: Cx, id: FolderId): Task[] {
  const inside = new Set(subtreeOf(cx, id).map((f) => f.id));
  return [...cx.d.tasks.values()].filter((t) => t.folder_id !== null && inside.has(t.folder_id));
}

export function getFolder(cx: Cx, id: FolderId): Folder {
  const f = cx.d.folders.get(id);
  if (!f || barredIn(cx, id) === "hidden") throw new Rejected("not_found", tr("文件夹不存在"));
  spaceOf(cx, id);
  return f;
}

export function getTask(cx: Cx, id: TaskId): Task {
  const t = cx.d.tasks.get(id);
  if (!t || barredIn(cx, t.folder_id) === "hidden") throw new Rejected("not_found", tr("事项不存在"));
  spaceOf(cx, t.folder_id);
  return t;
}

export function getJob(cx: Cx, id: AiJobId): AiJob {
  const j = cx.d.ai_jobs.get(id);
  if (!j) throw new Rejected("not_found", tr("AI 整理请求不存在"));
  return j;
}

/** As `Cx::visible_task`: task `id`, unless it is gone or in a plugin's hidden folder this change doesn't see;
 * in one the user can only view, turned down. */
export function visibleTask(cx: Cx, id: TaskId): Task | undefined {
  const t = cx.d.tasks.get(id);
  if (!t || barredIn(cx, t.folder_id) === "hidden") return;
  spaceOf(cx, t.folder_id);
  return t;
}

/** As `Cx::seen_task`: task `id`, unless it is gone or in a plugin's hidden folder this change doesn't see; be it
 * where the user can only view it, for what is the user's own about it. */
export function seenTask(cx: Cx, id: TaskId): Task | undefined {
  const t = cx.d.tasks.get(id);
  return t && barredIn(cx, t.folder_id) !== "hidden" ? t : undefined;
}

/** As `Cx::visible_folder`: folder `id`, to change, as `visibleTask` has tasks. */
export function visibleFolder(cx: Cx, id: FolderId): Folder | undefined {
  const f = cx.d.folders.get(id);
  if (!f || barredIn(cx, id) === "hidden") return;
  spaceOf(cx, id);
  return f;
}

/** The plugin's fenced folder `f` is, or is in, as in store::plugin_area: one at the root
 * (docs/design/plugins/folders.md). */
export function areaIn(d: Data, f: FolderId | null): PluginFolder | undefined {
  if (f === null) return undefined;
  let root = d.folders.get(f)!;
  while (root.parent_id !== null) root = d.folders.get(root.parent_id)!;
  return lockedArea(root);
}

/** The plugin's, `f` being its fenced folder. */
export function lockedArea(f: Folder): PluginFolder | undefined {
  return f.plugin && fenced(f.plugin) ? f.plugin : undefined;
}

/** As `Cx::stays`: what is in a plugin's fenced folder stays in it, and nothing comes in from outside. */
export function stays(was: PluginFolder | undefined, is: PluginFolder | undefined) {
  // Not by `plugins`: the plugin opens and closes its folders to other plugins as it likes.
  const fence = (p: PluginFolder | undefined) => p && [p.id, p.access, p.show];
  if (!same(fence(was), fence(is))) throw new Rejected("invalid", tr("不能移进或移出插件 view、hidden 或不在文件夹树里显示的文件夹"));
}
