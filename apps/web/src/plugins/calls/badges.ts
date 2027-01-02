// `nt.badges`, `nt.marks`, `nt.cards` and `nt.sidebar`: what a plugin shows on tasks, on days, of its own and in the sidebar.

import type { Badge } from "../../api/types/Badge";
import type { BadgeColor } from "../../api/types/BadgeColor";
import type { BadgePlace } from "../../api/types/BadgePlace";
import type { Card } from "../../api/types/Card";
import type { CardFace } from "../../api/types/CardFace";
import type { CardRow } from "../../api/types/CardRow";
import type { Op } from "../../api/types/Op";
import { MAX_OPS } from "../../domain/apply";
import { seenBy } from "../../domain/plugins";
import { checkDate } from "../../domain/text";
import { tr } from "../../i18n";
import { isFolderIcon } from "../../views/folder-look";
import { pinCard } from "../../views/pin-card";
import { installedName } from "../../views/plugin-switches";
import type { Mark } from "../api";
import { can } from "../can";
import { V7 } from "../ops";
import { readSidebar, sidebarContents, sidebarKey } from "../sidebar";
import { type Asking, type CallsOf, checked, device, Refused, text, wrote } from "./asking";

const COLORS: BadgeColor[] = ["primary", "error", "warn", "neutral"];

const PLACES: BadgePlace[] = ["title", "end", "below"];

/** `v`, a badge as `nt.badges.set` takes it, its text and HTML left for the store to check as the server does. */
function badge(v: unknown): Badge | null {
  if (v === null) return null;
  const b = v as Partial<Record<keyof Badge, unknown>> | undefined;
  const color = COLORS.find((c) => c === b?.color);
  const place = PLACES.find((p) => p === b?.place);
  const { html, rank, times } = b ?? {};
  const int32 = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= -(2 ** 31) && n < 2 ** 31;
  const texts = (t: unknown): t is Record<string, string> => typeof t === "object" && t !== null && !Array.isArray(t) && Object.values(t).every((x) => typeof x === "string");
  if (
    typeof b?.text !== "string" ||
    !color ||
    (b.place !== undefined && !place) ||
    (html !== undefined && typeof html !== "string") ||
    (rank !== undefined && !int32(rank)) ||
    (times !== undefined && !texts(times))
  )
    throw new Refused("invalid", tr("小标签应为 {text, color, place?, html?, rank?, times?} 或 null，color 为 primary、error、warn、neutral 之一，place 为 title、end 或 below，html 为文字，rank 为整数，times 为 {日期: 文字}"));
  for (const due of Object.keys(times ?? {})) checked(due, checkDate);
  return { text: b.text, color, ...(place && { place }), ...(typeof html === "string" && { html }), ...(rank !== undefined && { rank: rank as number }), ...(times && { times }) };
}

/** `v`, a mark as `nt.marks.set` takes it, its text left for the store to check as the server does. */
function mark(v: unknown): Mark | null {
  if (v === null) return null;
  const m = v as Partial<Record<keyof Mark, unknown>> | undefined;
  const color = COLORS.find((c) => c === m?.color);
  if (typeof m?.text !== "string" || !color) throw new Refused("invalid", tr("标记应为 {text, color} 或 null，color 为 primary、error、warn、neutral 之一"));
  return { text: m.text, color };
}

/** `v`, a card as `nt.cards.set` takes it, its text and HTML left for the store to check as the server does, but for what its
 * buttons do. */
function card(cx: Asking, v: unknown): Card | null {
  if (v === null) return null;
  const { later, tasks, rows } = (v ?? {}) as Partial<Record<keyof Card, unknown>>;
  const times = (l: unknown): l is { at: number }[] => Array.isArray(l) && l.every((x) => Number.isSafeInteger((x as { at?: unknown } | null)?.at));
  if (later !== undefined && !times(later)) throw new Refused("invalid", tr("卡片的 later 应为一组 {at, …}，at 为 Unix 毫秒，其余同卡片"));
  if (tasks !== undefined && !(Array.isArray(tasks) && tasks.every((t) => typeof t === "string" && V7.test(t)))) throw new Refused("invalid", tr("卡片的 tasks 应为一组事项 ID"));
  return { ...face(cx, v), ...(later && { later: later.map((l) => ({ at: l.at, ...face(cx, l) })) }), ...(tasks !== undefined && { tasks }), ...(rows !== undefined && { rows: rowsOf(cx, rows) }) };
}

/** `v`, the rows of a card's own, each with the page it opens one of the plugin's. */
function rowsOf({ m }: Asking, v: unknown): CardRow[] {
  const wrong = () => new Refused("invalid", tr("卡片的 rows 应为一组 {id, title, text?, value?, done?, open?}，done 为 true 或 false，其余为文字"));
  if (!Array.isArray(v)) throw wrong();
  return v.map((r: Partial<Record<keyof CardRow, unknown>> | null) => {
    const { id, title, text, value, done, open } = r ?? {};
    const said = (x: unknown) => x === undefined || typeof x === "string";
    if (typeof id !== "string" || typeof title !== "string" || !said(text) || !said(value) || !said(open) || (done !== undefined && typeof done !== "boolean")) throw wrong();
    if (open !== undefined && !m.pages?.some((p) => p.id === open)) throw new Refused("not_found", tr("plugin.json 中没有卡片要打开的页面“{{page}}”", { page: open as string }));
    return { id, title, ...(text !== undefined && { text: text as string }), ...(value !== undefined && { value: value as string }), ...(done !== undefined && { done }), ...(open !== undefined && { open: open as string }) };
  });
}

/** What `v`, a card, says, or what it says later. */
function face({ m, may }: Asking, v: unknown): CardFace {
  const { title, text, value, progress, html } = (v ?? {}) as Partial<Record<keyof CardFace, unknown>>;
  if (
    typeof title !== "string" ||
    typeof text !== "string" ||
    (value !== undefined && typeof value !== "string") ||
    (progress !== undefined && typeof progress !== "number") ||
    (html !== undefined && typeof html !== "string")
  )
    throw new Refused("invalid", tr("卡片应为 {title, text, value?, progress?, html?} 或 null，progress 为 0 到 1 的数，其余为文字"));
  for (const { dataset } of new DOMParser().parseFromString(html ?? "", "text/html").querySelectorAll<HTMLElement>("[data-open], [data-shortcut], [data-task], [data-done]")) {
    const { open: page, shortcut, task, done, due } = dataset;
    if (page !== undefined && !m.pages?.some((p) => p.id === page)) throw new Refused("not_found", tr("plugin.json 中没有卡片要打开的页面“{{page}}”", { page }));
    if (shortcut !== undefined && !m.shortcuts?.some((s) => s.id === shortcut))
      throw new Refused("not_found", tr("plugin.json 中没有卡片要打开的快捷入口“{{shortcut}}”", { shortcut }));
    if ([task, done].some((id) => id !== undefined && !V7.test(id))) throw new Refused("invalid", tr("卡片的 data-task 和 data-done 应为事项 ID"));
    // As the plugin could do it by itself, and not else: its words on the button are all the user goes by. And so as it is tapped
    // (`toBeDone`), its scope or the task's folder being another by then maybe.
    if (done !== undefined && !may("write")) throw new Refused("forbidden", tr("插件无修改事项的权限"));
    if (due !== undefined) checked(due, checkDate);
  }
  return { title, text, ...(value !== undefined && { value }), ...(progress !== undefined && { progress }), ...(html !== undefined && { html }) };
}

/** `v`, the id of a page the plugin has. */
function pageOf({ m }: Asking, v: unknown): string {
  const id = text(v, 100);
  if (!m.pages?.some((p) => p.id === id)) throw new Refused("not_found", tr("plugin.json 中没有这个页面"));
  return id;
}

export const badgeCalls = {
  "badges.list": ({ plugin, store }) => {
    return store
      .getView()
      .board.snapshot.plugin_badges.filter((b) => b.plugin === plugin.id)
      .map(({ plugin: _, task, ...badge }) => ({ task, badge }));
  },
  "badges.set": async ({ plugin, user, k, store, live, writing, commit }, args) => {
    const given = typeof args[0] === "string" ? { [args[0]]: args[1] } : args[0];
    if (typeof given !== "object" || given === null || Array.isArray(given)) throw new Refused("invalid", tr("应为事项 ID 和小标签，或一组 {事项 ID: 小标签}"));
    const ops: Op[] = Object.entries(given).map(([task, b]) => ({ op: "plugin.badge", plugin: plugin.id, generation: k.generation, task, badge: badge(b) }));
    if (ops.length > MAX_OPS) throw new Refused("invalid", tr("每次最多 {{max}} 个操作，本次有 {{count}} 个", { count: ops.length, max: MAX_OPS }));
    if (!ops.length) return;
    writing();
    await wrote(plugin.id);
    if (!live()) return;
    const limit = plugin.scope;
    if (limit) {
      const seen = new Set(seenBy(store.getView().all, user.id, plugin.id, true, limit).tasks.map((t) => t.id));
      if (Object.entries(given).some(([task, b]) => b !== null && !seen.has(task))) throw new Refused("forbidden", tr("插件只能修改选定的文件夹中的事项"));
    }
    return void commit(ops);
  },
  "marks.list": ({ plugin, store }, args) => {
    const [from, to] = [checked(args[0], checkDate), checked(args[1], checkDate)];
    return store
      .getView()
      .board.snapshot.plugin_marks.filter((m) => m.plugin === plugin.id && m.day >= from && m.day <= to)
      .map(({ day, text, color }) => ({ day, mark: { text, color } }));
  },
  "marks.set": async ({ plugin, k, live, writing, commit }, args) => {
    const given = typeof args[0] === "string" ? { [args[0]]: args[1] } : args[0];
    if (typeof given !== "object" || given === null || Array.isArray(given)) throw new Refused("invalid", tr("应为日子和标记，或一组 {日子: 标记}"));
    const ops: Op[] = Object.entries(given).map(([day, m]) => ({ op: "plugin.mark", plugin: plugin.id, generation: k.generation, day: checked(day, checkDate), mark: mark(m) }));
    if (ops.length > MAX_OPS) throw new Refused("invalid", tr("每次最多 {{max}} 个操作，本次有 {{count}} 个", { count: ops.length, max: MAX_OPS }));
    if (!ops.length) return;
    writing();
    await wrote(plugin.id);
    if (!live()) return;
    return void commit(ops);
  },
  "cards.list": ({ plugin, store }) => {
    return store
      .getView()
      .board.snapshot.plugin_cards.filter((c) => c.plugin === plugin.id)
      .map(({ plugin: _, name, ...card }) => ({ name, card }));
  },
  "cards.set": async (cx, args) => {
    const { plugin, k, live, writing, commit } = cx;
    const given = typeof args[0] === "string" ? { [args[0]]: args[1] } : args[0];
    if (typeof given !== "object" || given === null || Array.isArray(given)) throw new Refused("invalid", tr("应为名字和卡片，或一组 {名字: 卡片}"));
    const ops: Op[] = Object.entries(given).map(([name, c]) => ({ op: "plugin.card", plugin: plugin.id, generation: k.generation, name, card: card(cx, c) }));
    if (!ops.length) return;
    writing();
    await wrote(plugin.id);
    if (!live()) return;
    return void commit(ops);
  },
  "cards.pin": ({ plugin, m, store, confirm, tapped }, args) => {
    const name = text(args[0], 64);
    tapped();
    if (!can.pin) throw new Refused("unsupported", tr("这台设备无法从插件中添加桌面小组件"));
    const pinned = store.getView().board.snapshot.plugin_cards.find((c) => c.plugin === plugin.id && c.name === name);
    if (!pinned) throw new Refused("not_found", tr("插件没有名为“{{name}}”的卡片", { name }));
    return device(tr("添加桌面小组件"), pinCard(pinned, installedName(m), confirm));
  },
  "sidebar.get": (cx, args) => {
    const page = pageOf(cx, args[0]);
    return sidebarContents(cx.store.getView().board.snapshot.plugin_data).get(`${cx.plugin.id} ${page}`) ?? null;
  },
  "sidebar.set": async (cx, args) => {
    const { plugin, k, live, writing, commit } = cx;
    const key = sidebarKey(pageOf(cx, args[0]));
    const content = args[1] === null ? { ok: true as const, value: null } : readSidebar(args[1], isFolderIcon);
    if (!content.ok) throw new Refused("invalid", content.error);
    writing();
    await wrote(plugin.id);
    if (!live()) return;
    return void commit([{ op: "plugin.set", plugin: plugin.id, generation: k.generation, key, value: content.value }]);
  },
} satisfies CallsOf;
