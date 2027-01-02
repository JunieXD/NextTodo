// What plugins add to the menus of tasks and folders (docs/ui/plugins.md#菜单项): after NextTodo's own, set off
// by a line, an item each, opening a dialog the plugin fills.

import { type ReactNode, useState } from "react";
import { useLocation } from "wouter";
import type { FolderId } from "../api/types/FolderId";
import type { Plugin } from "../api/types/Plugin";
import type { PluginId } from "../api/types/PluginId";
import type { TaskId } from "../api/types/TaskId";
import { inPanel, openMain } from "../desktop";
import { reach } from "../domain/plugins";
import { usePluginsHere, useRunning } from "../plugins/here";
import { type Levels, PluginBlock, levelNames } from "../plugins/shown";
import { useView } from "../session";
import { Modal } from "../ui/feedback";
import { Puzzle } from "../ui/icons";
import type { MenuItem } from "../ui/menu";
import { PluginIcon } from "./PluginPages";
import { folderPageAt, folderUrl, inMainWindow } from "./nav";
import { said } from "./plugin-switches";

type On = { task: TaskId } | { folder: FolderId };

/** Item `menu` of plugin `plugin` among a menu's others. */
export const menuKey = (plugin: PluginId, menu: string) => `${plugin} ${menu}`;

/** An item picked: which of which plugin's. */
interface Item {
  plugin: PluginId;
  menu: string;
}

/** Whether a plugin reaches `on`: not one whose scope leaves it out. */
function useReaching(on: On | null): (plugin: Plugin) => boolean {
  const { board, all } = useView();
  if (!on) return () => false;
  const folder = "task" in on ? (board.task(on.task)?.folder_id ?? null) : on.folder;
  return (plugin) => reach(all, board.me, plugin)(folder);
}

/** The items for the menu of `on`, none for the root, and the dialog the one chosen opens: in the main window, from the menu bar
 * panel or a desktop widget, which run no plugins but the panel's own (docs/design/plugins.md#不做). */
export function usePluginMenu(on: On | null): { items: MenuItem[]; dialog: ReactNode } {
  const here = usePluginsHere();
  const reaches = useReaching(on);
  const [location] = useLocation();
  const [open, setOpen] = useState<Item | null>(null);
  if (!on) return { items: [], dialog: null };
  const kind = "task" in on ? "task" : "folder";
  const pick = (item: Item) => {
    if (!inPanel) return setOpen(item);
    const page = new URL("task" in on ? inMainWindow(location, on.task) : folderUrl(on.folder), origin);
    page.searchParams.set("menu", item.menu);
    page.searchParams.set("of", item.plugin);
    void openMain(page.pathname + page.search);
  };
  const items = here.filter(reaches).flatMap((plugin) =>
    (plugin.package!.manifest.menus ?? [])
      .filter((m) => m.on === kind)
      .map((menu): MenuItem => ({ key: menuKey(plugin.id, menu.id), icon: Puzzle, picture: <PluginIcon k={plugin.package!} path={plugin.package!.manifest.icon} />, label: said(menu.title), onSelect: () => pick({ plugin: plugin.id, menu: menu.id }) })),
  );
  if (items.length) items[0].apart = true;
  return { items, dialog: open && <PluginMenu on={on} item={open} onClose={() => setOpen(null)} /> };
}

/** The item of a plugin's menu that `params` say was picked in another window, on the task they open or the folder whose page is
 * at `location`. */
export function menuPicked(location: string, params: URLSearchParams): { on: On; item: Item } | null {
  const [plugin, menu, task, folder] = [params.get("of"), params.get("menu"), params.get("open"), folderPageAt(location)];
  const on = task ? { task } : folder ? { folder } : null;
  return plugin && menu && on ? { on, item: { plugin, menu } } : null;
}

/** The dialog of `item`, picked on `on`. */
export function PluginMenu({ on, item, onClose }: { on: On; item: Item; onClose(): void }) {
  const [levels, setLevels] = useState<Levels | null>(null);
  const reaches = useReaching(on);
  // The plugin as it is now, gone as it stops running here or its scope comes to leave this out.
  const plugin = useRunning().find((p) => p.id === item.plugin && reaches(p));
  const menu = plugin?.package!.manifest.menus?.find((m) => m.id === item.menu);
  if (!plugin || !menu) return null;
  return (
    <Modal title={levelNames(said(menu.title), levels).at(-1)!} onClose={onClose} onBack={levels ? () => levels.back() : undefined}>
      <PluginBlock plugin={plugin} at={{ place: "menu", id: menu.id }} on={on} onClose={onClose} fit onLevels={setLevels} />
    </Modal>
  );
}
