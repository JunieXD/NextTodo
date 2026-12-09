// Where plugins are turned on (docs/design/plugins.md#启用和设备), as crates/core/src/model/plugin.rs has it.

import type { BuiltIn } from "../api/types/BuiltIn";
import type { Device } from "../api/types/Device";
import type { DeviceId } from "../api/types/DeviceId";
import type { DeviceKind } from "../api/types/DeviceKind";
import type { Enabled } from "../api/types/Enabled";
import type { Plugin } from "../api/types/Plugin";
import type { PluginId } from "../api/types/PluginId";

/** Where each built-in plugin is on until the user says otherwise, as `BuiltIn::default_on`; those the
 * server runs are on for all devices or none (`BuiltIn::on_server`). In the order the 插件 page lists them. */
export const BUILT_INS: Record<BuiltIn, { on: Enabled; server?: true }> = {
  calendar: { on: "all" },
  lunar: { on: "all" },
  holidays: { on: "all" },
  countdown: { on: "none" },
  ai: { on: "all" },
  daily_summary: { on: "none" },
  ical: { on: "all", server: true },
  push: { on: "all", server: true },
};

export const builtIn = (id: PluginId): BuiltIn | undefined => (Object.hasOwn(BUILT_INS, id) ? (id as BuiltIn) : undefined);

/** Where built-in plugin `b` is turned on, of the user's `plugins`. */
export const builtInOn = (plugins: readonly Plugin[], b: BuiltIn): Enabled => plugins.find((p) => p.id === b)?.on ?? BUILT_INS[b].on;

/** Whether `on` takes in device `id`, a `kind`. */
export function covers(on: Enabled, id: DeviceId, kind: DeviceKind): boolean {
  if (Array.isArray(on)) return on.includes(id);
  return on === "all" || (on === "phones" && kind === "phone") || (on === "computers" && kind === "computer");
}

/** Where `b`, on where `on` says, is on once turned on (`here`) or off on device `me`, a `kind`, of the user's
 * `devices` (docs/ui/settings.md#插件): there too, or not, the others as they were; all devices once it is on
 * every one. */
export function turned(b: BuiltIn, on: Enabled, me: DeviceId, kind: DeviceKind, devices: readonly Device[], here: boolean): Enabled {
  if (BUILT_INS[b].server) return here ? "all" : "none";
  if (covers(on, me, kind) === here) return on;
  if (here && on === "none") return b === "daily_summary" ? [me] : "all";
  const others = devices.filter((d) => d.id !== me && covers(on, d.id, d.kind)).map((d) => d.id);
  const ids = here ? [...others, me] : others;
  if (!ids.length) return "none";
  return here && devices.every((d) => ids.includes(d.id)) ? "all" : ids.sort();
}
