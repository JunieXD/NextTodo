// The plugins' panels (docs/ui/plugins.md#面板): in a task's details under its description, and at the top of
// “接下来”; one block each, as tall as what it shows, up to half the screen.

import type { TaskId } from "../api/types/TaskId";
import { useRunning } from "../plugins/here";
import { PluginBlock } from "../plugins/host";

export function PluginPanels({ at, task }: { at: "detail" | "next"; task?: TaskId }) {
  const panels = useRunning().flatMap((plugin) => (plugin.package!.manifest.panels ?? []).filter((p) => p.at === at).map((panel) => ({ plugin, panel })));
  return panels.map(({ plugin, panel }) => (
    <div key={`${plugin.id} ${panel.id}`} className="plugin-panel">
      <PluginBlock plugin={plugin} at={{ place: "panel", id: panel.id }} on={{ task }} fit />
    </div>
  ));
}
