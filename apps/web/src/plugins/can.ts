// What plugins can do on this device, `nt.context.can` (docs/design/plugins/runtime.md#这台设备); the app's own
// notifications go by it too (ai-notices.ts).

import { app, desktopOs, harmonyComputer, phoneApp, webLocal } from "../api/http";

export const can = {
  notify: phoneApp || app === "desktop",
  // On computers, the reminder card has them, notifications their 打开 alone (docs/desktop.md#弹窗提醒), and Linux
  // no card; HarmonyOS's are the calendar's.
  notifyActions: app === "android" || app === "ios" || (app === "desktop" && desktopOs !== "Linux"),
  // Phones' apps can't come to the front by themselves, nor can Linux's windows under Wayland.
  notifyWindow: app === "desktop" && desktopOs !== "Linux",
  // Android's WebView never lets a page read it, its native part does; ArkWeb's and WebKitGTK's ask nobody, nor do
  // the apps.
  paste: app === "android" || (app !== "harmony" && !(app === "desktop" && desktopOs === "Linux") && "clipboard" in navigator && "readText" in navigator.clipboard),
  // Android's WebView and ArkWeb have no Web Share: their native parts.
  share: app === "android" || app === "harmony" || "share" in navigator,
  // WebKit has none: iOS's native part; ArkWeb's is not known to work. A computer has nothing to vibrate.
  vibrate: app === "ios" || (app === "harmony" && !harmonyComputer) || (app !== "desktop" && "vibrate" in navigator),
  keepAwake: "wakeLock" in navigator,
  // iOS's and HarmonyOS's native parts, iOS's WebKit asking again each time the app starts; the computers' WebViews
  // give a page none.
  location: app === "ios" || app === "harmony" || (app !== "desktop" && "geolocation" in navigator && isSecureContext),
  // ArkWeb and WebKitGTK leave asking for the microphone to the apps, which don't; a browser gives it over HTTPS alone.
  record: app !== "harmony" && !(app === "desktop" && desktopOs === "Linux") && "mediaDevices" in navigator && "MediaRecorder" in globalThis,
  // The server makes them, the app's own too; the browser's own, in it, could no more than the plugin.
  fetch: !webLocal,
  // HarmonyOS lets an app read no calendar but its own; the computers' and browsers' have none for a page.
  calendar: app === "android" || app === "ios",
  // Where there are widgets: Linux's desktops let an app put none up (docs/desktop.md#linux), nor HarmonyOS before 5.1.
  pin: app === "android" || (app === "harmony" && window.NextTodoHarmony!.addsCards()) || (app === "desktop" && desktopOs !== "Linux"),
};
