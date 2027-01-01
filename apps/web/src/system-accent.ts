// The system's own accent, for the look to follow (docs/ui.md#跟随壁纸和系统): Android's from the wallpaper, Windows' and macOS'. Kept as it
// is told, for the page to load in it the next time; none where the system has none.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { app, desktopOs } from "./api/http";
import { keep } from "./kept";
import { NextTodo, invoke } from "./native";
import { SYSTEM_ACCENT } from "./prefs";

const heard = (color: string | null) => keep(SYSTEM_ACCENT, color);

/** Keeps it as it is from now on: as Android's page comes to the front, which another wallpaper was picked behind; at once on a computer,
 * whose widgets show all along. */
export function followSystemAccent() {
  if (app === "android") {
    const ask = () => void NextTodo.systemAccent().then(({ color }) => heard(color));
    ask();
    document.addEventListener("visibilitychange", () => document.hidden || ask());
  } else if (app === "desktop" && desktopOs !== "Linux") {
    void getCurrentWindow().listen<string | null>("system-accent", ({ payload }) => heard(payload));
    void invoke<string | null>("system_accent").then(heard);
  }
}
