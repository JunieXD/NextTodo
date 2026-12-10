// The community's plugins that run on this device (docs/design/plugins.md#启用和设备): installed, turned on
// here, asking for a version of the API this NextTodo has; none while loading them is paused.

import { app } from "../api/http";
import type { Page } from "../api/types/Page";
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

/** Whether plugins run here: in a browser; in an app once its native bridge is found to refuse their frames
 * (docs/design/plugins.md#运行). */
export const runsPlugins = app === null;

/** In the order they were installed, as what they add is listed. */
export function useRunning(): Plugin[] {
  const { board } = useView();
  const paused = usePaused();
  if (paused || !runsPlugins) return [];
  return board.snapshot.plugins
    .filter((p) => p.package && supports(p.package.manifest.api) && onHere(board, p.id))
    .sort((a, b) => a.package!.installed_at - b.package!.installed_at);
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
