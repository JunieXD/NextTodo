// `nt.ui`, but for `nt.ui.onBack`, which asks nothing.

import { app, inCard } from "../../api/http";
import type { PluginId } from "../../api/types/PluginId";
import type { Board } from "../../domain/board";
import { readFolderColor } from "../../domain/folder-color";
import { seenBy } from "../../domain/plugins";
import { checkDate, checkTime } from "../../domain/text";
import { tr } from "../../i18n";
import { NextTodo } from "../../native";
import { addToDraft } from "../../sync/drafts";
import type { Rect } from "../../ui/menu";
import { REFUSED, scheme } from "../../ui/schemes";
import { type Tick, playDone, playTheirs } from "../../ui/sounds";
import { type Look, isFolderIcon } from "../../views/folder-look";
import { calendarOn, folderUrl, pluginPageUrl, pluginStart, searchUrl } from "../../views/nav";
import { said } from "../../views/plugin-switches";
import type { Json } from "../api";
import { onHere, pluginsHere } from "../on-device";
import { packageFiles } from "../package";
import { pausedNow } from "../safety";
import { shortcutUrl } from "../shortcuts";
import { type CallsOf, checked, json, Refused, text } from "./asking";

/** `v`, the options of `nt.ui.choose`: 1 to 100 `{value, label}`, each `value` once. */
function options(v: unknown): [string, string][] {
  if (!Array.isArray(v) || !v.length || v.length > 100) throw new Refused("invalid", tr("选项应为 1 到 100 个 {value, label}"));
  const all = v.map((o: Partial<Record<"value" | "label", unknown>> | null): [string, string] => [text(o?.value, 200), text(o?.label, 100)]);
  if (new Set(all.map(([value]) => value)).size < all.length) throw new Refused("invalid", tr("选项的 value 不能重复"));
  return all;
}

/** Where on the page a frame's element is, `v` where in the frame. */
function placed(v: unknown, frame: DOMRect): Rect {
  const r = v as Partial<Record<keyof Rect, unknown>> | null;
  const [x, y, width, height] = [r?.x, r?.y, r?.width, r?.height];
  if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n))) throw new Refused("invalid", tr("at 应为插件中的一个元素"));
  return { x: frame.x + (x as number), y: frame.y + (y as number), width: width as number, height: height as number };
}

/** The most bytes of JSON a dialog is opened or closed with. */
const MOST_GIVEN = 100 * 1024;

/** `v`, JSON of `MOST_GIVEN` bytes at most: what a dialog is opened or closed with. */
function given(v: unknown): Json {
  if (!json(v)) throw new Refused("invalid", tr("值应为 JSON"));
  if (new TextEncoder().encode(JSON.stringify(v)).length > MOST_GIVEN) throw new Refused("invalid", tr("值不可超过 100 KB"));
  return v;
}

/** `v`, what `nt.ui.pickLook` starts from: a name, and a colour and an icon as folders have them. */
function lookOf(v: unknown): { name: string; look: Look } {
  const l = v as Partial<Record<"name" | "color" | "icon", unknown>> | null;
  const [color, icon] = [l?.color ?? null, l?.icon ?? null];
  const read = readFolderColor(color);
  if (color !== null && !read) throw new Refused("invalid", tr("color 应为文件夹的颜色：预设的名字或 #rrggbb"));
  if (icon !== null && (typeof icon !== "string" || !isFolderIcon(icon))) throw new Refused("invalid", tr("icon 应为文件夹的图标之一"));
  return { name: text(l?.name, 100), look: { color: read, icon } };
}

/** The address of NextTodo's page `to` of `nt.ui.go`, on what `how` says, here; `self` the plugin asking. */
function pageAt(board: Board, to: unknown, how: unknown, self: PluginId): string {
  const on = (how ?? {}) as Partial<Record<"date" | "text" | "id" | "plugin" | "item", unknown>>;
  switch (to) {
    case "next":
      if (!onHere(board, "next")) throw new Refused("not_found", tr("这台设备上没有启用“接下来”"));
      return "/";
    case "done":
      return "/done";
    case "calendar":
      if (!onHere(board, "calendar")) throw new Refused("not_found", tr("这台设备上没有启用日历"));
      return on.date === undefined ? "/calendar" : calendarOn(checked(on.date, checkDate));
    case "search":
      return searchUrl(on.text === undefined || on.text === "" ? "" : text(on.text, 200));
    case "page": {
      const [id, of] = [text(on.id, 100), on.plugin === undefined ? self : text(on.plugin, 200)];
      if (!pluginsHere(board, pausedNow()).some((p) => p.id === of && p.package!.manifest.pages?.some((page) => page.id === id)))
        throw new Refused("not_found", tr("这台设备上没有这个插件页面"));
      return pluginPageUrl(of, id, on.item === undefined ? undefined : text(on.item, 64));
    }
    case "plugin": {
      const id = text(on.id, 200);
      if (!board.snapshot.plugins.some((p) => p.id === id && p.package)) throw new Refused("not_found", tr("未安装该插件"));
      return pluginStart(board, id);
    }
    case "shortcut": {
      const [shortcut, plugin] = [text(on.id, 100), on.plugin === undefined ? self : text(on.plugin, 200)];
      if (!pluginsHere(board, pausedNow()).some((p) => p.id === plugin && p.package!.manifest.shortcuts?.some((s) => s.id === shortcut)))
        throw new Refused("not_found", tr("这台设备上没有这个快捷入口"));
      return shortcutUrl(location.pathname, { plugin, shortcut, ...(on.item !== undefined && { item: text(on.item, 64) }) });
    }
    default:
      throw new Refused("invalid", tr("页面应为 next、calendar、done、search、page、plugin 或 shortcut"));
  }
}

const TICKS: readonly unknown[] = ["done", "unlock", "clear"] satisfies Tick[];

/** How to stop each of its own sounds a frame plays, by the number it is told; and the last of those numbers. */
const sounding = new WeakMap<HTMLIFrameElement, { last: number; stops: Map<number, () => void> }>();

export const uiCalls = {
  // The system's in Android's card, to be read once that has closed.
  "ui.toast": ({ snack }, args) => (inCard ? NextTodo.toast({ text: text(args[0], 200) }) : snack(text(args[0], 200))),
  "ui.confirm": ({ m, confirm }, args) => confirm({ title: said(m.name), body: text(args[0], 500), ok: tr("确定") }),
  "ui.open": ({ board, navigate, select }, args) => {
    const id = text(args[0], 36);
    if (board.task(id)) return select(id);
    if (board.hasFolder(id) && board.shows(id, "tree")) return navigate(folderUrl(id));
    throw new Refused("not_found", tr("事项或文件夹不存在"));
  },
  "ui.pickTask": ({ ask }) => ask<string>((done) => ({ kind: "task", done })),
  "ui.pickFolder": ({ ask }) => ask<string>((done) => ({ kind: "folder", done })),
  "ui.pickDate": ({ ask }, args) => {
    const value = (args[0] as { value?: unknown } | null | undefined)?.value;
    const from = value === undefined ? undefined : checked(value, checkDate);
    return ask<string>((done) => ({ kind: "date", value: from, done }));
  },
  "ui.pickLook": ({ ask }, args) => {
    const look = lookOf(args[0]);
    return ask<Look>((done) => ({ kind: "look", ...look, done }));
  },
  "ui.choose": ({ ask, frame }, args) => {
    const items = options(args[0]);
    const how = args[1] as { at?: unknown; value?: unknown } | null;
    const at = placed(how?.at, frame.getBoundingClientRect());
    const value = typeof how?.value === "string" ? how.value : undefined;
    return ask<string>((done) => ({ kind: "choice", items, value, at, frame, done }));
  },
  "ui.pickTime": ({ ask, frame }, args) => {
    const how = args[0] as { at?: unknown; value?: unknown; optional?: unknown } | null;
    const at = placed(how?.at, frame.getBoundingClientRect());
    const value = how?.value === undefined || how.value === "" ? "" : checked(how.value, checkTime);
    return ask<string>((done) => ({ kind: "time", value, optional: how?.optional === true, at, frame, done }));
  },
  "ui.dialog": ({ ask, at, m }, args) => {
    if (at.place === "background") throw new Refused("unsupported", tr("后台无法打开对话框"));
    const id = text(args[0], 64);
    if (!m.dialogs?.some((d) => d.id === id)) throw new Refused("not_found", tr("plugin.json 的 dialogs 中没有 {{id}}", { id }));
    const how = args[1] as { title?: unknown; args?: unknown } | null;
    const title = text(how?.title, 100);
    const with_ = how?.args === undefined ? undefined : given(how.args);
    return ask<Json>((done) => ({ kind: "dialog", id, title, args: with_, done }));
  },
  "ui.showKeyboard": ({ frame, at }) => {
    if (app !== "android") return;
    // The page the user went to has the keyboard with nothing else typed in, though a script giving a field the focus in a frame
    // gives the frame none here. Not a panel, which comes with NextTodo's own page.
    const free = document.activeElement === null || document.activeElement === document.body;
    if (free && !["panel", "settings", "background"].includes(at.place)) frame.focus({ preventScroll: true });
    if (document.activeElement === frame) return NextTodo.showKeyboard();
  },
  "ui.openUrl": async ({ m, at, signal, confirm, live }, args) => {
    const url = text(args[0], 2000);
    const to = scheme(url);
    if (to === null || to === "file:" || REFUSED.includes(to)) throw new Refused("invalid", tr("无法打开此链接：应为网址，或其他应用的链接"));
    // Seen and agreed to first: what a plugin read could go in the address, to a site it may not reach.
    if (at.place === "background") throw new Refused("unsupported", tr("后台无法打开网页"));
    const name = said(m.name);
    // The link the user clicks to agree opens it: another app opens from a click alone.
    if (!/^https?:$/.test(to)) return void (await confirm({ title: tr("用其他应用打开此链接？"), body: tr("“{{name}}”请求打开此链接，将交给系统，由对应的应用打开。", { name }), detail: url, ok: tr("打开"), link: url }));
    if ((await confirm({ title: tr("打开网页？"), body: tr("“{{name}}”请求打开 {{url}}", { name, url }), ok: tr("打开") })) && !signal.aborted && live()) window.open(url, "_blank", "noopener");
  },
  "ui.close": ({ onClose }, args) => {
    if (!onClose) throw new Refused("unsupported", tr("仅对话框可关闭自身"));
    return onClose(args[0] === undefined ? undefined : given(args[0]));
  },
  "ui.go": ({ plugin, at, store, opening }, args) => {
    if (at.place === "background") throw new Refused("unsupported", tr("后台无法打开页面"));
    return opening(pageAt(store.getView().board, args[0], args[1], plugin.id));
  },
  "ui.quickAdd": ({ at, user, store, opening }, args) => {
    if (at.place === "background") throw new Refused("unsupported", tr("后台无法打开快速添加"));
    const how = args[0] as { text?: unknown; folder?: unknown } | null;
    const words = how?.text === undefined || how.text === "" ? "" : text(how.text, 10_000);
    const folder = how?.folder === undefined || how.folder === null ? how?.folder : text(how.folder, 36);
    const b = store.getView().board;
    if (folder && !(b.hasFolder(folder) && b.shows(folder, "tree"))) throw new Refused("not_found", tr("文件夹不存在"));
    if (folder && b.archived(folder)) throw new Refused("invalid", tr("文件夹已归档，不能添加事项"));
    if (folder !== undefined && !b.editable(folder)) throw new Refused("forbidden", tr("只读的文件夹中不能添加事项"));
    // With “接下来” off here, the root's, where its address goes.
    const into = folder === undefined && !onHere(b, "next") ? null : folder;
    addToDraft(user.id, words, into);
    return opening(`${into === undefined ? "/" : folderUrl(into)}?add`);
  },
  "ui.swipe": ({ plugin, at, board, all, context, taskActions, frame, snack, may, swiped }, args) => {
    if (at.place === "background") throw new Refused("unsupported", tr("后台无法滑动事项"));
    const id = text(args[0], 36);
    const side = args[1];
    if (side !== "left" && side !== "right") throw new Refused("invalid", tr("方向应为 left 或 right"));
    const box = placed((args[2] as { at?: unknown } | null)?.at, frame.getBoundingClientRect());
    const t = board.task(id);
    if (!t || !seenBy(all, board.me, plugin.id, may("read"), plugin.scope).tasks.some((s) => s.id === id)) throw new Refused("not_found", tr("事项不存在"));
    const how = context.swipe[side];
    if (!how) return;
    if (how === "copy") return taskActions.copyTitle(t);
    if (how !== "more" && !board.editable(t.folder_id)) return snack(board.viewed(t.folder_id) ? tr("只能查看插件的文件夹，不能修改") : tr("只能查看该共享文件夹，不能修改"));
    // As a row in the lists swipes: not done paused, nor moved to another day once done.
    if (how === "done") return t.paused ? undefined : taskActions.toggle(t);
    if (how === "delete") return taskActions.remove(t);
    if (how === "star") return taskActions.star(t);
    if ((how === "reschedule" && t.done_at !== null) || (how === "move" && !board.shows(t.folder_id, "tree"))) return;
    swiped({ task: id, how, at: box });
  },
  "ui.sound": async ({ plugin, k, m, files, frame, signal }, args) => {
    if (TICKS.includes(args[0])) return playDone({ [args[0] as Tick]: true });
    const s = m.sounds?.find((s) => s.id === args[0]);
    if (!s) throw new Refused("invalid", tr("音效应为 done、unlock、clear，或 plugin.json 的 sounds 中的一个"));
    // One over and over goes on no longer than what asked for it.
    const loop = (args[1] as { loop?: unknown } | null)?.loop === true ? signal : undefined;
    const its = sounding.get(frame) ?? { last: 0, stops: new Map() };
    sounding.set(frame, its);
    const n = ++its.last;
    const read = async () => (await packageFiles(files, k.file)).get(s.file)!;
    const stop = await playTheirs(plugin.id, `${k.file} ${s.file}`, read, { of: s.loudness, loop, ended: () => its.stops.delete(n) }).catch((e: unknown) => {
      // As the browser says of what it can't decode.
      if (!(e instanceof DOMException)) throw e;
      throw new Refused("failed", tr("无法播放 {{file}}", { file: s.file }));
    });
    its.stops.set(n, stop);
    return n;
  },
  "ui.stopSound": ({ frame }, args) => sounding.get(frame)?.stops.get(args[0] as number)?.(),
} satisfies CallsOf;
