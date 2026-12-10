// The community's plugins that run on this device (docs/design/plugins.md#启用和设备): installed, turned on
// here, asking for a version of the API this NextTodo has; none while loading them is paused.

import { app, desktopOs } from "../api/http";
import { inPanel } from "../desktop";
import { inCard } from "../mobile";
import type { Page } from "../api/types/Page";
import type { Board } from "../domain/board";
import type { Plugin } from "../api/types/Plugin";
import { useView } from "../session";
import { onHere } from "../views/plugin-switches";
import { API_VERSION } from "./api";
import { usePaused } from "./safety";

/** Whether this NextTodo has API `api`, `1.3` asking for 1.3 or a later 1.x (docs/design/plugins.md#接口和版本). */
export function supports(api: string): boolean {
  const [major, minor] = api.split(".").map(Number);
  const [has, upTo] = API_VERSION.split(".").map(Number);
  return major === has && minor <= upTo;
}

/** Whether plugins run in this window: not in the desktop app's menu bar panel and widget, nor in Android's
 * quick add card (docs/design/plugins.md#不做); nor yet in the desktop app on Windows and Linux, where what a frame
 * reaches isn't tried (docs/design/plugins.md#运行). */
const runsPlugins = !inPanel && !inCard && (app !== "desktop" || desktopOs === "macOS");

/** Whether plugin `p` is for this device: installed, turned on here, asking for an API this NextTodo has. */
export const onDevice = (board: Board, p: Plugin) => !!p.package && supports(p.package.manifest.api) && onHere(board, p.id);

/** In the order they were installed, as what they add is listed. */
export function useRunning(): Plugin[] {
  const { board } = useView();
  const paused = usePaused();
  if (paused || !runsPlugins) return [];
  return board.snapshot.plugins.filter((p) => onDevice(board, p)).sort((a, b) => a.package!.installed_at - b.package!.installed_at);
}

/** A plugin's page, with its plugin. */
export interface PluginPageOf {
  plugin: Plugin;
  page: Page;
}

/** The folder views of the plugins running here. */
export function usePluginViews(): PluginPageOf[] {
  return useRunning().flatMap((plugin) => (plugin.package!.manifest.views ?? []).map((page) => ({ plugin, page })));
}

/** The pages of the plugins running here. */
export function usePluginPages(): PluginPageOf[] {
  return useRunning().flatMap((plugin) => (plugin.package!.manifest.pages ?? []).map((page) => ({ plugin, page })));
}

