// What a plugin's call is answered with, and what most calls check of what they are given.

import type { Applied } from "../../api/types/Applied";
import type { FolderId } from "../../api/types/FolderId";
import type { Manifest } from "../../api/types/Manifest";
import type { Op } from "../../api/types/Op";
import type { Package } from "../../api/types/Package";
import type { Permission } from "../../api/types/Permission";
import type { Plugin } from "../../api/types/Plugin";
import type { PluginId } from "../../api/types/PluginId";
import type { RunId } from "../../api/types/RunId";
import type { TaskId } from "../../api/types/TaskId";
import { ApiError } from "../../api/http";
import type { Board } from "../../domain/board";
import type { Base } from "../../domain/data";
import type { Checked } from "../../domain/text";
import { tr } from "../../i18n";
import type { useUndo } from "../../session";
import type { Session } from "../../signed-in";
import { exclusive } from "../../sync/locks";
import type { Store } from "../../sync/store";
import { forUser, type useFeedback } from "../../ui/feedback";
import type { Rect } from "../../ui/menu";
import type { useTaskActions } from "../../views/actions";
import type { Context, ErrorCode, Json, Place, View } from "../api";
import type { AskPanel } from "../panels";
import type { Call } from "../protocol";

/** The screen kept on for a frame, `nt.device.keepAwake`: wanted (`on`), and the lock had, which the browser lets go as
 * NextTodo goes to the back; `asked`, the latest asking for one, which alone counts. */
export interface Awake {
  on: boolean;
  lock: WakeLockSentinel | null;
  asked: number;
}

/** Where in a plugin a frame shows: the place, and the id in plugin.json of its page, view, panel, menu item or
 * dialog. */
export interface At {
  place: Place;
  id?: string;
}

/** What frame `at` is on: the task of a detail panel or a task's menu item, the folder of a folder view, a folder's
 * menu item or a panel on its page; how the view a panel is in is now; and the item of the sidebar a page was opened by. */
export interface On {
  task?: TaskId;
  folder?: FolderId;
  view?: View;
  item?: string;
}

/** What a swipe on task `task`'s row in a frame opened, `n` the frame's swipes so far: the days to move it to or its
 * menu, under `at` on the page; or the folder picker. */
export interface Swiping {
  task: TaskId;
  how: "reschedule" | "move" | "more";
  at: Rect;
  n: number;
}

/** A run of an action for an agent, and whether the action may change things. */
export interface Run {
  id: RunId;
  changes: boolean;
}

/** A call being answered: the plugin asking, the frame it asks from, and what NextTodo does for it. */
export interface Asking extends Pick<Session, "user" | "files" | "store">, Pick<ReturnType<typeof useFeedback>, "snack" | "confirm"> {
  plugin: Plugin;
  k: Package;
  m: Manifest;
  at: At;
  frame: HTMLIFrameElement;
  /** What the user sees, and all there is, as the frame was last drawn on. */
  board: Board;
  all: Base;
  context: Context;
  taskActions: ReturnType<typeof useTaskActions>;
  awake: Awake;
  /** Ends as the frame goes. */
  signal: AbortSignal;
  /** Whether the frame still runs the plugin's package as the user has it. */
  live(): boolean;
  may(p: Permission): boolean;
  /** Turns down a call the user has not just tapped for. */
  tapped(): void;
  /** Turns down a change in the run of an action that changes nothing. */
  writing(): void;
  /** Makes `ops`, in the plugin's name when `by`; `unnamed`: it doesn't read all the tasks, which a loop going
   * through them would name. */
  commit(ops: Op[], by?: PluginId, unnamed?: boolean): ReturnType<Store["commit"]>;
  /** Has the server make `ops`, which only it does, in the plugin's name. */
  online(ops: Op[]): Promise<Applied>;
  /** NextTodo's page at `path`, over what is open. */
  opening(path: string): void;
  ask: AskPanel;
  swiped(s: Omit<Swiping, "n">): void;
  undo: ReturnType<typeof useUndo>;
  navigate(path: string): void;
  select(id: TaskId): void;
  onClose?(result?: Json): void;
}

/** What answers calls, by their names, each given what the plugin gave it. */
export type CallsOf = { [C in Call]?: (cx: Asking, args: unknown[]) => unknown };

/** Why a call is turned down, as the frame is told. */
export class Refused {
  constructor(
    readonly code: ErrorCode,
    readonly message: string,
  ) {}
}

/** What a plugin without a permission can't do. */
const LACKS = {
  undo: tr("插件无撤销改动的权限"),
  backup: tr("插件无读取备份的权限"),
  clipboard: tr("插件无读取剪贴板的权限"),
  location: tr("插件无获取位置的权限"),
  microphone: tr("插件无使用麦克风的权限"),
  calendar: tr("插件无读取系统日历的权限"),
  network: tr("插件无连接网站的权限"),
  attach: tr("插件无添加和删除附件的权限"),
  settings: tr("插件无修改设置的权限"),
  share: tr("插件无管理共享的权限"),
  ai: tr("插件无使用 AI 整理的权限"),
};

/** Why a plugin without permission `p` can't do what needs it. */
export const denied = (p: keyof typeof LACKS) => new Refused("forbidden", LACKS[p]);

/** `v`, text of 1 to `max` characters, as a call's argument must be: counted as the server counts them, not
 * counted out past 2 code units each. */
export function text(v: unknown, max: number): string {
  if (typeof v !== "string" || !v.trim() || v.length > 2 * max || [...v].length > max) throw new Refused("invalid", tr("文字不能为空，最多 {{count}} 字", { count: max }));
  return v;
}

/** `s` as an address, from `base` where it is not a whole one; `null` when it isn't one. */
export function address(s: string, base?: string): URL | null {
  try {
    return new URL(s, base);
  } catch {
    return null;
  }
}

/** `v`, text `check` finds right. */
export function checked(v: unknown, check: (s: string) => Checked): string {
  const c = check(typeof v === "string" ? v : String(v));
  if (!c.ok) throw new Refused("invalid", c.error);
  return c.value;
}

/** Whether `v` is JSON as it is: what a frame sends may be any value a structured clone carries, an object inside itself
 * (`within` it) or an array with holes or more besides. */
export function json(v: unknown, within = new Set<object>()): v is Json {
  if (v === null || typeof v === "boolean" || typeof v === "string") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v !== "object" || within.has(v)) return false;
  const keys = Object.keys(v);
  if (Array.isArray(v) ? keys.length !== v.length || keys.some((k, i) => k !== String(i)) : Object.getPrototypeOf(v) !== Object.prototype) return false;
  within.add(v);
  const all = Object.values(v).every((e) => json(e, within));
  within.delete(v);
  return all;
}

/** What the server answers, its refusal as the plugin's error. */
export async function asked<T>(what: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    throw new Refused(e.status === 400 ? "invalid" : e.status === 404 ? "not_found" : "failed", forUser(what, e));
  }
}

/** What this device does for a plugin, the browser's or the app's native part, its failure as the plugin's error. */
export async function device<T>(what: string, done: Promise<T>): Promise<T> {
  try {
    return await done;
  } catch (e) {
    throw new Refused("failed", forUser(what, e));
  }
}

/** When each plugin wrote on this device in the last minute, at most `WRITES` times, in all its frames in all
 * pages (docs/design/plugins/runtime.md). */
const WRITES_KEY = "nexttodo.pluginWrites";
const WRITES = 60;

export const wrote = (plugin: string) =>
  exclusive(WRITES_KEY, async () => {
    const now = Date.now();
    const writes: Record<string, number[]> = JSON.parse(localStorage.getItem(WRITES_KEY) ?? "{}");
    const recent = Object.fromEntries(Object.entries(writes).map(([p, at]) => [p, at.filter((t) => now - t < 60_000)]));
    if ((recent[plugin] ?? []).length >= WRITES) throw new Refused("too_fast", tr("插件写入过于频繁，每分钟最多 {{count}} 次", { count: WRITES }));
    recent[plugin] = [...(recent[plugin] ?? []), now];
    localStorage.setItem(WRITES_KEY, JSON.stringify(Object.fromEntries(Object.entries(recent).filter(([, at]) => at.length))));
  });
