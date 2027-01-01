// Before all else, for whatever reads the time as it loads.
import { fixedZone, onZoneChange } from "./time-zone";
import { drawHarmonyTitleBar, drawWindowsTitleBar } from "./title-bar";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Router } from "wouter";
import { App, resumeAtStart } from "./App";
import { followAccent, iconChanges } from "./app-icon";
import { loadAiMode } from "./ai";
import { app, beside, desktopOs, harmonyComputer, loadServer, native, phoneApp } from "./api/http";
import { badgesHere } from "./remind-settings";
import { showBadge } from "./badge";
import { refuseStrayDrops } from "./attach";
import { widgetsHere } from "./mobile";
import * as links from "./mobile/links";
import { paintWith } from "./mobile/widgets";
import * as desktop from "./desktop";
import { loadMode } from "./local";
import { startLock } from "./lock";
import { NextTodo, invoke } from "./native";
import { loadAccounts } from "./accounts";
import { followChosenFont } from "./chosen-font";
import { onAccountElsewhere } from "./signed-in";
import { registerWorker } from "./updates";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { listenForFailures } from "./ui/failures";
import { startAppLog } from "./app-log";
import { fetchAhead } from "./ui/later";
import { limitBrowserMenu } from "./ui/menu";
import { ringsByKeys } from "./ui/focus";
import { isWide } from "./ui/hooks";
import { watchPinches } from "./ui/swipe";
import { Tips } from "./ui/Root";
import { arrive } from "./reload";
import { restorePage } from "./views/Panel";
import { takeOverPages } from "./views/page-order";
import { ReminderCard } from "./views/ReminderCard";
import "./index.css";
import { applyTheme, folderPalette, nativeLook, onThemeChange, publicVariables } from "./theme";
import { keepShown } from "./prefs";
import { followSystemAccent } from "./system-accent";
import { takeOverWithin } from "./next-filter";
import { language, onLanguageChange } from "./i18n";
import { paintWidget } from "./paint-widget";
import { followLockedInPlace, followThrough } from "./widget";
import { measureTextScale } from "./text-scale";
import { holdZoom } from "./hold-zoom";
import { followZoom } from "./zoom";
import { startSafety } from "./plugins/safety";

// What fails to load from here on, the app shows, not index.html.
document.documentElement.dataset.running = "";
listenForFailures();
startAppLog();
arrive();
if (phoneApp) {
  void NextTodo.setLanguage({ language });
  void NextTodo.setTimeZone({ zone: fixedZone });
}
if (app === "desktop" && !desktop.inReminderCard) void desktop.setLanguage(language);
keepShown();
followChosenFont();
applyTheme();
if (!beside && !desktop.inReminderCard) followSystemAccent();
if (widgetsHere) paintWith(nativeLook, folderPalette, publicVariables, onThemeChange);
measureTextScale();
if (!beside && !desktop.inPanel && !desktop.inReminderCard) takeOverPages(isWide());
if (app === "desktop") takeOverWithin();
limitBrowserMenu();
refuseStrayDrops();
ringsByKeys();
watchPinches();
// The macOS app draws under the title bar, around the window's buttons.
if (app === "desktop" && desktopOs === "macOS") document.documentElement.classList.add("macos");
if (app === "desktop" && desktopOs === "Linux") document.documentElement.classList.add("linux");
if (desktop.windows10) document.documentElement.classList.add("windows10");
if (app === "harmony") holdZoom();
if (app === "harmony" && harmonyComputer) drawHarmonyTitleBar();
if (app === "desktop" && desktopOs === "Windows" && !desktop.inPanel && !desktop.inReminderCard) drawWindowsTitleBar();
// Before any plugin's frame, which keeps the touch-action it finds as it is made (styles/base.css).
if (app === "android") document.documentElement.classList.add("android");
// iOS zooms into a field with small text as it gets the focus, a plugin's say, and the page stays so; into what is tapped twice, too, at
// times. Safari, whose page may be zoomed with two fingers, takes no notice of it for those.
if (CSS.supports("-webkit-touch-callout", "none")) document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content += ", maximum-scale=1";
// The reminder card is drawn at its own size, which the app sizes its window by.
if (app === "desktop" && !desktop.inReminderCard) void followZoom();
if (desktop.inPanel) {
  document.documentElement.classList.add("in-panel");
  if (desktop.widgetLabel) {
    document.documentElement.classList.add("in-widget");
    paintWidget();
    desktop.reportUse();
    followThrough(desktop.widgetLabel);
    followLockedInPlace(desktop.widgetLabel);
    void desktop.followDock();
  }
  restorePage();
  // A sign-in in the main window, local mode's new session too, or its leaving the account to add
  // another, loads the panel and the widget again, whatever they show, for the server and session each
  // keeps in memory (api/http.ts) to be read anew.
  onAccountElsewhere(() => location.reload());
}
// The app icon follows the accent from the main window, on a computer there from start to end: not from
// Android's pages beside the app's.
if (desktop.inReminderCard) document.documentElement.classList.add("in-reminder-card");
else if (iconChanges && !beside && !desktop.inPanel) followAccent();
// A number an installed web app was left with: the session, should there be one, shows it anew.
if (app === null && badgesHere) void showBadge(0);
// The app carries its files in the package; only the web app needs a service worker for offline use, and
// only as built: Vite serves the files in development. None where the page is not a secure context.
if (!native && import.meta.env.PROD && "serviceWorker" in navigator) void registerWorker();

/** What the app needs before it shows. */
async function start() {
  // Side by side: as a phone app starts, each call to the native side waits up to some 100 ms for its answer.
  await Promise.all([loadServer(), loadMode(), loadAiMode(), loadAccounts(), startSafety(), app && (phoneApp ? links : desktop).listen()]);
  // Locked by now if left long enough, for nothing of the app to show (docs/design.md#隐私锁).
  if (!phoneApp) startLock(app === "desktop" ? await invoke<number>("run_id") : undefined);
}

const root = createRoot(document.getElementById("app")!);
// The reminder card's page shows only what the app has on it: no account, data or sync of its own. It has
// no session to follow the account's language and time zone by, as the other windows do: it hears of them from those.
if (desktop.inReminderCard) {
  onLanguageChange(() => location.reload());
  onZoneChange(() => location.reload());
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <Tips>
          <ReminderCard />
        </Tips>
      </ErrorBoundary>
    </StrictMode>,
  );
} else
  start().then(
    () => {
      resumeAtStart();
      root.render(
        <StrictMode>
          <ErrorBoundary>
            {/* The app page is in a folder of the website (docs/local/web.md): its paths are under it. */}
            <Router base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <App />
            </Router>
          </ErrorBoundary>
        </StrictMode>,
      );
      // Not the panel, the widgets and the pages beside the app, which show little of it.
      if (!desktop.inPanel && !beside) fetchAhead();
    },
    // Not started, it shows the page a crash does, rather than nothing.
    (e: unknown) => {
      console.error(e);
      root.render(<ErrorBoundary error={e instanceof Error ? e : new Error(String(e))} />);
    },
  );
