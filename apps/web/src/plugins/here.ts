// The community's plugins that run on this device (docs/design/plugins.md#启用和设备): installed, turned on
// here, asking for a version of the API this NextTodo has; none while loading them is paused.

import { inCard } from "../api/http";
import { inPanel, inReminderCard, inWidget } from "../desktop";
import type { FolderId } from "../api/types/FolderId";
import type { Page } from "../api/types/Page";
import type { PanelAt } from "../api/types/PanelAt";
import type { Board } from "../domain/board";
import { reach } from "../domain/plugins";
import type { Plugin } from "../api/types/Plugin";
import { type PageNames, usePageNames } from "../page-names";
import { useView } from "../session";
import { useInSight } from "../ui/hooks";
import { pluginPageUrl, pluginUrl } from "../views/nav";
import { said } from "../views/plugin-switches";
import { can } from "./can";
import { type Tap, kept, onNotices, tap } from "./notices";
import { onDevice, pluginsHere } from "./on-device";
import { onPaused, pausedHere, usePaused } from "./safety";

/** Whether plugins run in this window: not in the desktop app's menu bar panel, widget and reminder card, nor in
 * Android's quick add card (docs/design/plugins.md#不做); in the menu bar panel, their panels there alone. */
const runsPlugins = !inPanel && !inReminderCard && !inCard;
const inTray = inPanel && !inWidget;

/** The plugins for this device, as `pluginsHere`. */
export const usePluginsHere = () => pluginsHere(useView().board, usePaused());

/** Those running in this window. */
export function useRunning(): Plugin[] {
  const here = usePluginsHere();
  return runsPlugins ? here : [];
}

/** Those whose panels at `at` run in this window: those in the menu bar panel there alone, while it shows. */
export function usePanelPlugins(at: PanelAt): Plugin[] {
  const here = usePluginsHere();
  const seen = useInSight();
  if (at === "tray") return inTray && seen ? here : [];
  return runsPlugins ? here : [];
}

/** A plugin's page, with its plugin. */
export interface PluginPageOf {
  plugin: Plugin;
  page: Page;
}

/** The views of folder `folder` the plugins running here add: none at the root, nor by a plugin whose scope leaves it
 * out. */
export function usePluginViews(folder: FolderId | null): PluginPageOf[] {
  const running = useRunning();
  const { all, board } = useView();
  if (folder === null) return [];
  return running.filter((p) => reach(all, board.me, p)(folder)).flatMap((plugin) => (plugin.package!.manifest.views ?? []).map((page) => ({ plugin, page })));
}

/** How a page is kept, as the panels are. */
export const keyOf = ({ plugin, page }: PluginPageOf) => `${plugin.id} ${page.id}`;

/** Plugin `plugin`'s pages, titled as the user has `names` for them. */
export const pagesOf = (plugin: Plugin, names: PageNames): PluginPageOf[] =>
  (plugin.package!.manifest.pages ?? []).map((page) => {
    const name = names[keyOf({ plugin, page })];
    return { plugin, page: name ? { ...page, title: { zh: name, en: name } } : page };
  });

/** The pages of the plugins running here. */
export function usePluginPages(): PluginPageOf[] {
  const [names] = usePageNames();
  return useRunning().flatMap((p) => pagesOf(p, names));
}

/** A plugin's notification as the apps hand it to the device: `key`, the plugin's ID, a space and its own; `made`, when it was scheduled, for
 * the app to tell one scheduled for now from one handed over before; `from`, the plugin's name, none where the content
 * is hidden, it being the title then; `open`, the address tapping it opens; `actions`, its buttons, each opening its
 * own, none where the content is hidden or the device shows none; `card`, false where the plugin has it a
 * notification only, not on the reminder card; `window`, the address the main window opens on as it comes, where the
 * plugin asks and the device can (docs/design/plugins/runtime.md). */
export interface DeviceNotice {
  key: string;
  at: number;
  made: number;
  title: string;
  body: string;
  from?: string;
  open: string;
  actions?: { title: string; open: string }[];
  card?: false;
  window?: string;
}

/** The tap on a plugin's notification that the address a `DeviceNotice` opens has in `params`; none for another. */
export function noticeTap(params: URLSearchParams): Tap | null {
  const [id, plugin, made] = ["notification", "plugin", "made"].map((k) => params.get(k));
  return id === null || plugin === null || made === null ? null : { plugin, id, made: Number(made), action: params.get("action") };
}

/** Takes off the notification tap `t` is on, keeping the tap for its plugin's background where it has one; the plugin
 * on this device (docs/design/plugins/runtime.md). */
export function keepTap(board: Board, user: string, t: Tap) {
  const p = board.snapshot.plugins.find((p) => p.id === t.plugin);
  if (p && onDevice(board, p)) tap(user, t, p.package!.manifest.background !== undefined);
}

/** The plugins' notifications for the app to show (docs/design/plugins/runtime.md): of plugins for this device, as
 * their data still is, while loading them isn't paused; `hidden`, saying only whose they are. */
export function deviceNotices(board: Board, user: string, hidden: boolean): DeviceNotice[] {
  if (pausedHere()) return [];
  return kept(user, Date.now()).flatMap((n) => {
    const p = board.snapshot.plugins.find((p) => p.id === n.plugin);
    if (!p || !onDevice(board, p) || p.package!.generation !== n.generation || !p.package!.manifest.permissions?.includes("notify")) return [];
    const m = p.package!.manifest;
    // Not one the plugin had once.
    const asked = m.pages?.find((page) => page.id === n.open?.page);
    const page = asked ?? m.pages?.[0];
    const link = `nexttodo://page${page ? pluginPageUrl(p.id, page.id, asked && n.open?.item) : pluginUrl(p.id)}`;
    // Which it is, for the tap to go to its background (`noticeTap`).
    const tapped = (action?: string) =>
      `${link}${link.includes("?") ? "&" : "?"}${new URLSearchParams({ notification: n.id, plugin: p.id, made: String(n.made), ...(action !== undefined && { action }) })}`;
    const actions = !hidden && can.notifyActions && n.actions?.length ? { actions: n.actions.map((a) => ({ title: a.title, open: tapped(a.action) })) } : {};
    const card = n.card === false ? { card: n.card } : {};
    const window = can.notifyWindow && n.window ? { window: link } : {};
    return [{ key: `${p.id} ${n.id}`, at: n.at, made: n.made, ...(hidden ? { title: said(m.name), body: "" } : { title: n.title, body: n.body, from: said(m.name) }), open: tapped(), ...actions, ...card, ...window }];
  });
}

/** Calls `f` as what `deviceNotices` gives may change but with the board: the user's notifications, or loading
 * plugins paused; returns how to stop. */
export function onDeviceNotices(user: string, f: () => void) {
  const unnoticed = onNotices(user, f);
  const unpaused = onPaused(f);
  return () => {
    unnoticed();
    unpaused();
  };
}
