// The plugins' panels (docs/ui/plugins.md#面板): in a task's details under its description, at the top of
// “接下来”, a folder's page and “已完成”, under the calendar's month, in the sidebar, and in the desktop app's menu bar
// panel; one block each, as tall as what it shows, up to half the screen.
// Each can be turned off on this device, and put in another order (docs/ui/settings.md#面板).

import { useCallback, useEffect, useRef, useState } from "react";
import type { Panel } from "../api/types/Panel";
import type { PanelAt } from "../api/types/PanelAt";
import { app, desktopOs } from "../api/http";
import type { FolderId } from "../api/types/FolderId";
import type { Plugin } from "../api/types/Plugin";
import type { TaskId } from "../api/types/TaskId";
import type { View } from "../plugins/api";
import { tr } from "../i18n";
import { keep, read, useKept } from "../kept";
import { reach } from "../domain/plugins";
import { usePanelPlugins } from "../plugins/here";
import { shortcutKey, shortcutLabel, shortcutsHere } from "../plugins/shortcuts";
import { useView } from "../session";
import type { On } from "../plugins/calls/asking";
import { PluginBlock } from "../plugins/shown";
import { Switch } from "../ui/controls";
import { said } from "./plugin-switches";

const PREFIX = "nexttodo.pluginPanels:";
/** The panels turned off here before each user had their own: for all users on this device at once. */
const SHARED = "nexttodo.hiddenPanels";

/** What is kept of the panels on this device for each user, each panel by its `key`: the order they were put in,
 * of those not here now too, which keep their place; those turned off. */
interface Kept {
  order: string[];
  hidden: string[];
}

const parse = (kept: string | null, shared: string | null): Kept => ({ order: [], hidden: shared ? JSON.parse(shared) : [], ...(kept && JSON.parse(kept)) });

export function useKeptPanels(): [Kept, (change: Partial<Kept>) => void] {
  const { board } = useView();
  const key = PREFIX + board.me;
  // Onto what is kept as it is changed: another window may have changed something else just before.
  const change = useCallback((change: Partial<Kept>) => keep(key, JSON.stringify({ ...parse(localStorage.getItem(key), localStorage.getItem(SHARED)), ...change })), [key]);
  return [parse(useKept(key)[0], useKept(SHARED)[0]), change];
}

/** How panel `panel` of `plugin` is kept. */
const keyOf = (plugin: Plugin, panel: Panel) => `${plugin.id} ${panel.id}`;

/** A plugin's panel, with its plugin, and how it is kept. */
export interface PanelOf {
  plugin: Plugin;
  panel: Panel;
  key: string;
}

/** The panels at `at` of `plugins`, in the order kept here, those never put in it last, as the plugins are. */
export function panelsAt(plugins: Plugin[], at: PanelAt, order: string[]): PanelOf[] {
  const place = ({ key }: PanelOf) => {
    const i = order.indexOf(key);
    return i < 0 ? order.length : i;
  };
  return plugins.flatMap((plugin) => panelsHere(plugin).filter((p) => p.at === at).map((panel) => ({ plugin, panel, key: keyOf(plugin, panel) }))).sort((a, b) => place(a) - place(b));
}

/** The panels at `at`: on task `task` in its details, or on folder `folder`'s page, the root's `null`; in `view`, as
 * it is now, in “接下来” and the calendar. */
export function PluginPanels({ at, task, folder, view }: { at: PanelAt; task?: TaskId; folder?: FolderId | null; view?: View }) {
  const [{ order, hidden }] = useKeptPanels();
  const { board, all } = useView();
  // On a task or a folder, not by a plugin whose scope leaves it out.
  const within = task ? (board.task(task)?.folder_id ?? null) : folder;
  const plugins = usePanelPlugins(at).filter((plugin) => within === undefined || reach(all, board.me, plugin)(within));
  const panels = panelsAt(plugins, at, order).filter(({ key }) => !hidden.includes(key));
  return panels.map((of) => <PagePanel key={of.key} of={of} on={{ task, folder: folder ?? undefined, view }} />);
}

/** Panel `of` on a page, `on` the task or folder that is of, if any, which it may have more or less to say of than of others. */
function PagePanel({ of: { plugin, panel, key }, on }: { of: PanelOf; on: On }) {
  const height = useRoom([key, on.task ?? on.folder].filter(Boolean).join(" "));
  return (
    <div className="plugin-panel">
      <PluginBlock plugin={plugin} at={{ place: "panel", id: panel.id }} on={on} fit height={height} />
    </div>
  );
}

/** Where the heights panels had last are kept, by panel and what it was on, before the user's id. */
const HEIGHTS = "nexttodo.panelHeights:";
/** How many of them: of panels on tasks there would be no end. */
const MOST_HEIGHTS = 200;

/** The room panel `key` took last, for it to have from the start, not to move what is under it as it loads. */
function useRoom(key: string) {
  const { board } = useView();
  const under = HEIGHTS + board.me;
  const [first] = useState(() => read<Record<string, number>>(under)?.[key] ?? 0);
  const set = (px: number) => {
    const { [key]: was, ...others } = read<Record<string, number>>(under) ?? {};
    if (was === px) return;
    // The latest last, the oldest gone.
    keep(under, JSON.stringify(Object.fromEntries([...Object.entries(others), [key, px]].slice(-MOST_HEIGHTS))));
  };
  return { first, set };
}

/** Panel `of` in the sidebar, among the pages (docs/ui/plugins.md#左栏里的内容); in a phone's sidebar, loaded once that has slid in. */
export function SidebarPanel({ of: { plugin, panel, key } }: { of: PanelOf }) {
  const height = useRoom(key);
  const [still, setStill] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let here = true;
    const moving = box.current!.closest(".drawer")?.getAnimations() ?? [];
    void Promise.allSettled(moving.map((a) => a.finished)).then(() => here && setStill(true));
    return () => void (here = false);
  }, []);
  return (
    <div ref={box} className="plugin-panel in-sidebar">
      {still ? <PluginBlock plugin={plugin} at={{ place: "panel", id: panel.id }} fit height={height} /> : <div className="plugin-room" style={{ height: height.first }} />}
    </div>
  );
}

const LABELS: Record<PanelAt, () => string> = {
  detail: () => tr("在事项详情中显示"),
  next: () => tr("在“接下来”顶部显示"),
  folder: () => tr("在文件夹页顶部显示"),
  calendar: () => tr("在日历中显示"),
  done: () => tr("在“已完成”顶部显示"),
  tray: () => (desktopOs === "macOS" ? tr("在菜单栏小窗中显示") : tr("在托盘小窗中显示")),
  sidebar: () => tr("在左栏中显示"),
};

const PLACES: Record<PanelAt, () => string> = {
  next: () => tr("“接下来”顶部"),
  detail: () => tr("事项详情"),
  folder: () => tr("文件夹页顶部"),
  calendar: () => tr("日历"),
  done: () => tr("“已完成”顶部"),
  tray: () => (desktopOs === "macOS" ? tr("菜单栏小窗") : tr("托盘小窗")),
  sidebar: () => tr("左栏"),
};

/** Where panels at `at` go, as the settings' “面板” say. */
export const placeName = (at: PanelAt) => PLACES[at]();

/** Plugin `plugin`'s panels that can show on this device: those in the menu bar panel on computers alone. */
export const panelsHere = (plugin: Plugin) => (plugin.package!.manifest.panels ?? []).filter((p) => p.at !== "tray" || app === "desktop");

/** Whether anything of plugin `plugin` can be turned off on this device by itself: `PanelSwitches` has a switch. */
export const switchable = (plugin: Plugin) => panelsHere(plugin).length > 0 || shortcutsHere(plugin).length > 0;

/** “显示”: a switch for each of plugin `plugin`'s panels and shortcuts, on this device. */
export function PanelSwitches({ plugin }: { plugin: Plugin }) {
  const [{ hidden }, keep] = useKeptPanels();
  if (!switchable(plugin)) return null;
  const items = [
    ...panelsHere(plugin).map((p) => ({ key: keyOf(plugin, p), label: LABELS[p.at](), sub: p.description && said(p.description) })),
    ...shortcutsHere(plugin).map((s) => ({ key: shortcutKey(plugin, s.id), label: shortcutLabel(said(s.title)), sub: undefined })),
  ];
  return (
    <>
      <h2 className="group-title">{tr("显示")}</h2>
      <div className="group settings">
        {items.map(({ key, ...said }) => (
          <Switch key={key} {...said} on={!hidden.includes(key)} onChange={(on) => keep({ hidden: on ? hidden.filter((k) => k !== key) : [...hidden, key] })} />
        ))}
      </div>
      <p className="group-note">{tr("仅对这台设备生效")}</p>
    </>
  );
}
