// What only the desktop app does: reminders, shown by the app while it runs, on the reminder card or as
// notifications, the panel of the menu bar or tray icon and its shortcut, and the command line it carries.
// See docs/desktop.md.

import { Effect, getCurrentWindow } from "@tauri-apps/api/window";
import { navigate } from "wouter/use-browser-location";
import { app, desktopOs, quitsClosed } from "./api/http";
import type { Attachment } from "./api/types/Attachment";
import type { AttachmentId } from "./api/types/AttachmentId";
import type { DeviceReminder } from "./api/types/DeviceReminder";
import type { TaskId } from "./api/types/TaskId";
import type { Language } from "./api/types/Language";
import type { Op } from "./api/types/Op";
import type { AppIcon } from "./mobile";
import type { Notices } from "./mobile/watch";
import type { DeviceNotice } from "./plugins/here";
import { isoDate } from "./domain/dates";
import { deviceReminders, digestText, digests } from "./domain/reminders";
import { isLocked, leaveEdits, lockClosed, lockNow, onLock, privacyLock } from "./lock";
import { digestTime } from "./builtins";
import { cardShown, onRemindSettings, remindAgain, telling } from "./remind-settings";
import type { Store } from "./sync/store";
import { invoke } from "./native";
import { offerFolder } from "./offered-folders";
import { anew } from "./opened";
import { busy } from "./reload";
import { back } from "./ui/back";
import { typing } from "./ui/typing";
import { signedIn } from "./plugins/auth";
import type { Scheme } from "./theme";
import { movedFromCard } from "./domain/reschedule";
import { type ShortcutOf, shortcutUrl } from "./plugins/shortcuts";

/** Changes coming close together are handled once, at most this long after the first: a stream of
 * them does not hold back a reminder. */
const SETTLE_MS = 2000;

/** A daily digest as the app takes it, of no task. */
type Digest = { at: number; title: string; body: string; task: null };

/** A task's reminder as the app takes it: as the phones do, and whether the card moves it to tomorrow, which a
 * hidden one still waiting can, though not be done. */
export type TaskReminder = DeviceReminder & { movable: boolean };

/** What the app shows, on the reminder card too: a task's reminder or a digest. */
export type Reminder = TaskReminder | Digest;

/** What is on the reminder card: a reminder, or a plugin's notification (docs/desktop.md#弹窗提醒). */
export type OnCard = Reminder | DeviceNotice;

export const isNotice = (c: OnCard): c is DeviceNotice => "key" in c;

/** Whether `r`'s task is still to start `now`, by this computer's clock. */
export const starts = (r: DeviceReminder, now: Date) => r.start !== null && new Date(`${r.start}T${r.start_time ?? "00:00"}`) > now;

/** Whether `r` can be done from the reminder card `now`: its task waits for nothing, nor to start. */
export const ready = (r: DeviceReminder, now: Date) => r.completable && r.waiting === 0 && !starts(r, now);

/** Hands the reminders to the app (`apps/desktop/src-tauri/src/reminders.rs`), and the daily
 * digests; how often one not handled comes again, and whether they show on the reminder card; and the plugins'
 * `notices`, with the latest `made` given here then. `fresh`, the time the app asked for them anew that this
 * answers, caught up. */
const hand = (list: Reminder[], notices: DeviceNotice[], made: number, fresh?: number) =>
  invoke("set_reminders", { reminders: list, again: remindAgain(), card: cardShown(), notices: { list: notices, made }, fresh });

/** What marks done the task of a reminder done on the card, as a tick in the app does: of its time, should it
 * repeat, counted from today. */
const doneFromCard = (r: DeviceReminder): Op[] => [{ op: "task.update", id: r.task, done: true, today: isoDate(new Date()), ...(r.occurrence && { occurrence: r.occurrence }) }];

/** Keeps the app's reminders, and the plugins' `notices`, in step with the local copy, also when the window
 * comes back: the time has moved on. Not before the copy is `settled`, caught up with the server or found it can't be for now:
 * the app takes the first handover as which of those it kept from before are still wanted, and shows
 * those missed meanwhile (docs/desktop.md#提醒). Asked anew as one comes due, hands them over once it has
 * `caughtUp` again. A handover that fails is reported to `failed`; the next change tries again. Tasks done
 * or moved to another day on the reminder card are changed by `commit`; the buttons of the plugins' notifications clicked there go to
 * `notices.tap`, by the links they would open. Returns how to stop and clear them. */
export function watch(
  store: Store,
  notices: Notices & { tap(link: string): void },
  settled: Promise<void>,
  caughtUp: () => Promise<void>,
  sent: () => Promise<boolean>,
  commit: (ops: Op[]) => void,
  failed: (e: unknown) => void,
  widgetRemoved: (label: string) => void,
): () => Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let handing = false;
  // All of them, those long past too: the app shows those it has missed only if not long ago, and keeps
  // those on the reminder card until handled.
  const update = (fresh?: number) => {
    const { board } = store.getView();
    // Hidden, they say no more than that something is due, nor what it waits for or when it starts; locked
    // (docs/design.md#隐私锁), nothing is done from the card without unlocking.
    const locked = isLocked();
    const says = telling(locked);
    const now = new Date();
    const told = (r: DeviceReminder): TaskReminder => ({
      ...r,
      movable: !locked && r.completable,
      ...(says === "hidden" && { completable: !locked && ready(r, now), ...(locked && { occurrence: undefined }), waiting: 0, start: null }),
    });
    const time = digestTime(board);
    const list: Reminder[] = [
      ...deviceReminders(board, says).map(told),
      ...(time ? digests(board, time).map((d): Digest => ({ at: d.at.getTime(), task: null, ...digestText(d.tasks.map((t) => t.title), says === "hidden") })) : []),
    ];
    return hand(list, notices.list(board, says === "hidden"), notices.made(), fresh);
  };
  const changed = () => {
    if (!handing) return;
    timer ??= setTimeout(() => {
      timer = undefined;
      update().catch(failed);
    }, SETTLE_MS);
  };
  const shown = () => document.visibilityState === "visible" && changed();
  const unsubscribe = store.subscribe(changed);
  const unset = onRemindSettings(changed);
  // At once: one a plugin takes back in the moments before it comes would come still, its window up.
  const unnoticed = notices.on(() => void (handing && update().catch(failed)));
  // At once: a reminder due in the meantime would say what it is of.
  const unwatch = onLock(() => void (handing && update().catch(failed)));
  document.addEventListener("visibilitychange", shown);
  let stopped = false;
  // Not known to be caught up, it hands over the copy here, as when offline.
  const start = () => {
    if (stopped) return;
    handing = true;
    update().catch(failed);
  };
  settled.then(start, (e: unknown) => {
    failed(e);
    start();
  });
  // Before showing one, as a connection may have died unseen while the computer slept.
  const asked = getCurrentWindow()
    .listen<number>("reminders-due", ({ payload }) => {
      if (!handing) return;
      const fresh = () => void (handing && update(payload).catch(failed));
      caughtUp().then(fresh, (e: unknown) => {
        failed(e);
        fresh();
      });
    })
    .catch(failed);
  const completed = getCurrentWindow()
    .listen<DeviceReminder>("complete-reminder", ({ payload }) => {
      try {
        commit(doneFromCard(payload));
      } catch (e) {
        failed(e);
      }
    })
    .catch(failed);
  const moved = getCurrentWindow()
    .listen<{ reminder: DeviceReminder; date: string }>("move-reminder", ({ payload: { reminder, date } }) => {
      // As the server has it now: the copy here may have fallen behind, as while the computer slept.
      caughtUp()
        .catch(failed)
        .then(() => {
          if (stopped) return;
          const ops = movedFromCard(store.getView().board, reminder.task, reminder.occurrence, date);
          if (ops.length) commit(ops);
        })
        .catch(failed);
    })
    .catch(failed);
  // Seen or put off on the card, for the other devices to follow (docs/design/dates.md#提醒).
  const handled = getCurrentWindow()
    .listen<{ task: TaskId; at: number; until: number | null }>("reminder-handled", ({ payload: { task, at, until } }) => {
      try {
        commit([{ op: "reminder.handle", task, at, ...(until !== null && { until }) }]);
      } catch (e) {
        failed(e);
      }
    })
    .catch(failed);
  const tapped = getCurrentWindow()
    .listen<string>("notice-tapped", ({ payload }) => {
      try {
        notices.tap(payload);
      } catch (e) {
        failed(e);
      }
    })
    .catch(failed);
  const release = beforeGoing(sent);
  const widgets = desktopWidget.onChange((removed) => {
    if (removed) {
      localStorage.removeItem(widgetPageKey(removed));
      localStorage.removeItem(widgetNameKey(removed));
      localStorage.removeItem(widgetTitlesKey(removed));
      localStorage.removeItem(widgetGroupingKey(removed));
      localStorage.removeItem(widgetCardsKey(removed));
      localStorage.removeItem(widgetThroughKey(removed));
      localStorage.removeItem(widgetLockedKey(removed));
      widgetRemoved(removed);
    }
  });
  // Report now even if the session lasts a long time; its cleanup still waits for registration.
  const unlisten = widgets.catch(failed);
  return async () => {
    stopped = true;
    handing = false;
    unsubscribe();
    unset();
    unnoticed();
    unwatch();
    document.removeEventListener("visibilitychange", shown);
    clearTimeout(timer);
    release();
    (await unlisten)?.();
    (await asked)?.();
    (await completed)?.();
    (await moved)?.();
    (await handled)?.();
    (await tapped)?.();
    // Those due but not shown yet go too.
    await invoke("clear_reminders", { made: notices.made() });
  };
}

const label = app === "desktop" ? getCurrentWindow().label : "main";
/** In the reminder card's window (docs/desktop.md#弹窗提醒), which shows only the card. */
export const inReminderCard = label === "reminders";
export const widgetLabel = label.startsWith("widget-") ? label : null;
export const inWidget = widgetLabel !== null;
/** In the menu bar or tray panel (docs/desktop.md#菜单栏小窗), or the desktop widget, which shows the
 * same, rather than the main window. */
export const inPanel = label === "panel" || inWidget;

/** In the app on Windows 10, as the app tells its pages (src-tauri/src/lib.rs): the panel's page draws its
 * rounded corners there (docs/desktop.md#菜单栏小窗). */
export const windows10 = app === "desktop" && window.nexttodoWindows10 === true;

/** Whether the desktop can show through this window, in the system's material (docs/ui/themes.md#玻璃): the
 * main window, on macOS, and on Windows from 11. */
export const desktopShows = app === "desktop" && !inPanel && (desktopOs === "macOS" || (desktopOs === "Windows" && !windows10));

/** What the system draws of the main window, as `dressWindow` last told it: kept with the window, which stays so
 * when the page loads again. */
type Dressed = { scheme: Scheme; through: boolean };
const DRESSED = "nexttodo.dressed";

/** Has what the system draws of the main window go with the page: the desktop shows `through`, in the system's
 * material (docs/ui/themes.md#玻璃); on Windows, as light or dark as the page's `scheme`, its edge too. */
export async function dressWindow(scheme: Scheme, through: boolean) {
  const window = getCurrentWindow();
  const windows = desktopOs === "Windows";
  const kept = sessionStorage.getItem(DRESSED);
  const was: Dressed = kept ? JSON.parse(kept) : { scheme: "system", through: false };
  const now: Dressed = { scheme: through || windows ? scheme : "system", through };
  sessionStorage.setItem(DRESSED, JSON.stringify(now));
  await Promise.all([
    // The window (on macOS, the whole app) follows the system unless told otherwise: told only what the user
    // picked, so that it goes on following the system else.
    now.scheme !== was.scheme && window.setTheme(now.scheme === "system" ? null : now.scheme),
    through !== was.through && (through ? window.setEffects({ effects: [windows ? Effect.Mica : Effect.Sidebar] }) : window.clearEffects()),
  ]);
}

/** Tells the native part the interface's language, for the tray and reminders (docs/design/languages.md#用哪种). */
export const setLanguage = (language: Language) => invoke<void>("set_language", { language });

/** The reminder card's (docs/desktop.md#弹窗提醒): what is on it, which its page is told has changed, and
 * what is done with each, which takes it off, a task done or `move`d to another day by the main window's page: a
 * plugin's notification's button `tap`ped, its plugin's background
 * hears of it. Placed `height` high once drawn, it shows; closed, the tray keeps what is on it. */
export const reminderCard = {
  list: () => invoke<OnCard[]>("reminder_cards"),
  onChange: (changed: () => void) => getCurrentWindow().listen("cards-changed", changed),
  /** One has come: the sound is its page's to make (reminder-sound.ts), but for the system's. */
  onRing: (ring: () => void) => getCurrentWindow().listen("cards-ring", ring),
  ringSystem: () => invoke<void>("ring_system"),
  place: (height: number) => invoke<void>("place_card", { height }),
  close: () => invoke<void>("close_card"),
  dismiss: (cards: OnCard[]) => invoke<void>("dismiss_cards", { cards: cards.map((c) => (isNotice(c) ? { key: c.key, made: c.made } : { task: c.task, at: c.at })) }),
  complete: (r: DeviceReminder) => invoke<void>("complete_card", { task: r.task, at: r.at }),
  snooze: (rs: DeviceReminder[], until: number) => invoke<void>("snooze_cards", { cards: rs.map((r) => [r.task, r.at]), until }),
  move: (r: DeviceReminder, date: string) => invoke<void>("move_card", { task: r.task, at: r.at, date }),
  open: (c: OnCard) => (isNotice(c) ? invoke<void>("open_notice", { key: c.key, made: c.made }) : invoke<void>("open_card", { task: c.task, at: c.at })),
  tap: (n: DeviceNotice, action: number) => invoke<void>("tap_notice", { key: n.key, made: n.made, action }),
};

/** Shows `path` in the main window: the panel's task or page, which it closes for. */
export const openMain = (path: string) => invoke<void>("open_main", { path });

/** Shows the window of a plugin's shortcut in the panel, open or not (`src-tauri/src/plugin_shortcuts.rs`). */
export const openShortcut = (of: ShortcutOf) => invoke<void>("open_plugin_shortcut", { ...of });

/** Closes the panel, giving the focus back to the app it was opened from (`src-tauri/src/panel.rs`). */
export const hidePanel = () => invoke<void>("hide_panel");

/** What was copied in another app while the main window was away (docs/desktop.md#剪贴板里的事项): its
 * text, or on macOS, unread, that the system takes it for an event, as of its change count `change`. */
export type ClipboardOffer = { kind: "text"; text: string } | { kind: "event"; change: number };

/** Not on Linux (`src-tauri/src/clipboard.rs`). */
export const clipboard = {
  /** Notes how it is as the main window loses the focus. */
  mark: () => invoke<void>("clipboard_mark"),
  /** What was copied since, once. */
  offer: () => invoke<ClipboardOffer | null>("clipboard_offer"),
  /** On macOS, its text as of `change`, which the system may ask the user to allow; none once changed. */
  text: (change: number) => invoke<string | null>("clipboard_text", { change }),
};

/** Whether the panel stays open as other windows and apps take the focus (docs/desktop.md#置顶). */
export const panelPin = {
  pinned: () => invoke<boolean>("panel_pinned"),
  pin: (pinned: boolean) => invoke<void>("pin_panel", { pinned }),
};

/** Hands attachment `a`'s file to the app (`src-tauri/src/attachments.rs`): the body is the file, not
 * JSON; `watch` says what a file opened from a task is of, for what is changed in it to be saved back
 * (docs/design/attachments.md#电脑上改了自动存回). */
const handOver = async <T>(command: string, a: Pick<Attachment, "id" | "name">, file: Blob, watch?: object) =>
  invoke<T>(command, new Uint8Array(await file.arrayBuffer()), {
    headers: { "x-id": a.id, "x-name": encodeURIComponent(a.name), ...(watch && { "x-watch": JSON.stringify(watch) }) },
  });

/** Opens the file with the system's default app; one of a task's, of `account` (`accountKey`), is watched.
 * Whether what was opened is the one on the computer that could not be saved back. */
export const openAttachment = (a: Attachment, file: Blob, account: string) =>
  handOver<boolean>("open_attachment", a, file, a.task_id !== null ? { account, file: a.file, task: a.task_id, type: a.type } : undefined);

/** A file opened from a task, changed: `id` names it, the attachment's it was opened as; `file` is the
 * file it was opened or last saved back as, which the attachment it goes back into has. */
export interface Changed {
  id: string;
  account: string;
  file: string;
  task: string;
  name: string;
  type: string;
  size: number;
}

export const savingBack = {
  /** Hears of files changed; once listening, of those it was told of before too. */
  async listen(heard: (c: Changed) => void) {
    const stop = await getCurrentWindow().listen<Changed>("attachment-changed", ({ payload }) => heard(payload));
    await invoke<void>("listening_for_opened");
    return stop;
  },
  /** What is in it now. */
  read: (account: string, id: string) => invoke<ArrayBuffer>("read_opened", { account, id }),
  /** What was read is saved back, as `file`. */
  saved: (account: string, id: string, file: string) => invoke<void>("saved_back", { account, id, file }),
  /** The one to go into `file`'s place is not saved back, its changes kept on the computer: which it is. */
  stop: (account: string, file: string) => invoke<{ id: AttachmentId; name: string } | null>("stop_saving_back", { account, file }),
  /** Shows it in the file manager. */
  reveal: (account: string, id: string) => invoke<void>("reveal_opened", { account, id }),
};

/** Shows a path on this computer, written in a description, selected in the file manager. */
export const reveal = (written: string) => invoke<void>("reveal", { written });

/** Shows the app's log in Explorer or the Finder, to send along when the app failed (docs/desktop.md#日志). */
export const showLog = () => invoke<void>("show_log");

/** The files, or the folders, the user picks to link to in a description; none when they cancel. */
export const pickPaths = (folders: boolean) => invoke<string[]>("pick_paths", { folders });

let drops = 0;

/** The paths of `folders`, just dropped on the page, whose drop event doesn't give them
 * (docs/desktop.md#附件): none on Linux, whose web view has no way to them. */
export async function droppedPaths(folders: File[]): Promise<string[]> {
  if (desktopOs === "macOS") {
    // What was dragged last, if it is these: one by each one's name, or none.
    const dragged = await invoke<string[]>("dragged_paths");
    const name = (path: string) => path.slice(path.lastIndexOf("/") + 1).normalize();
    const paths: string[] = [];
    for (const f of folders) {
      const i = dragged.findIndex((p) => name(p) === f.name.normalize());
      if (i < 0) return [];
      paths.push(...dragged.splice(i, 1));
    }
    return paths;
  }
  if (desktopOs !== "Windows") return [];
  // Each its own, for one dropped before another is told.
  const asked = `dropped-paths:${++drops}`;
  let told: (r: { Ok: string[] } | { Err: string }) => void = () => {};
  const paths = new Promise<{ Ok: string[] } | { Err: string }>((resolve) => (told = resolve));
  await getCurrentWindow().once<{ Ok: string[] } | { Err: string }>(asked, (e) => told(e.payload));
  window.chrome!.webview.postMessageWithAdditionalObjects(asked, folders);
  const r = await paths;
  if ("Err" in r) throw new Error(r.Err);
  return r.Ok;
}

/** Asks where to save the file; where it went, nothing when the user cancelled. */
export const saveAttachment = (a: Pick<Attachment, "id" | "name">, file: Blob) => handOver<string | null>("save_attachment", a, file);

/** What this window does before it goes for good, true once done: a widget removed saves its changes, for the main window
 * to send them (docs/desktop.md#桌面小组件); the main window, the app quitting with it, sends them (#便携版). Nothing to wait
 * for while it shows no data. */
let settle = () => Promise.resolve(true);

/** Has this window do `f` before it goes, until the returned function is called. */
export function beforeGoing(f: () => Promise<boolean>) {
  settle = f;
  return () => {
    settle = () => Promise.resolve(true);
  };
}

/** The main window closed on a USB drive, the app quits, once the edits being made are saved, and sent. Of what was changed
 * elsewhere meanwhile it is asked whose stays, which counts as closed unanswered: the edit here (docs/design.md#详情). */
async function quit() {
  const rendered = () => new Promise((done) => setTimeout(done));
  leaveEdits();
  await rendered();
  back("dialog");
  await rendered();
  await settle();
  await invoke("quit_closed");
}

/** Has the page ask about the folders' files opened with the app since it last did (`src-tauri/src/folder_files.rs`). */
async function askOpened() {
  for (const { at, name } of await invoke<{ at: number; name: string }[]>("opened_folders"))
    offerFolder({ name, read: async () => new Blob([await invoke<ArrayBuffer>("read_folder", { at })]) });
}

/** Listens, each window only to what is sent to it: the panel for being opened, to quick add; the main
 * window for what to show, from the panel, a click on a reminder or a plugin's notification come, for a
 * plugin's sign-in on another site coming back, for folders' files opened with the app, for the menu's 锁定, which with no lock
 * set opens its settings, and for having been closed; a widget for being removed. */
export async function listen() {
  const here = getCurrentWindow();
  if (inWidget) return void (await here.listen("widget-remove", async () => (await settle()) && (await invoke("close_widget"))));
  // Not under what covers it, the details or a list, which it shows again as they were.
  if (inPanel) {
    await here.listen("shown", () => document.querySelector(".sheet") || navigate(`${location.pathname}?add`, { replace: true }));
    return void (await here.listen<ShortcutOf>("shortcut", ({ payload }) => navigate(shortcutUrl(location.pathname, payload), { replace: true })));
  }
  // Each time anew, for the page to show it over a search (views/Desktop.tsx).
  const open = (path: string) => navigate(path, anew());
  await here.listen<string>("open", (e) => open(e.payload));
  await here.listen<string>("oauth", (e) => signedIn(new URLSearchParams(e.payload)));
  // Come up for a plugin's notification, it stays where something is typed or asked, the notification on the card.
  await here.listen<string>("bring", (e) => busy() || open(e.payload));
  await here.listen("folders-opened", askOpened);
  await askOpened();
  await here.listen("lock", () => (privacyLock() ? lockNow() : void openMain("/settings/lock")));
  await here.listen("closed", () => {
    if (quitsClosed) void quit();
    lockClosed();
  });
}

/** Where the command line the app carries stands: on macOS its place may hold another one, `by` says
 * what (`apps/desktop/src-tauri/src/cli.rs`). */
export type CliStatus = { state: "installed" | "missing" } | { state: "taken"; by: string };

/** The command line the app carries: where it stands, and putting it where a terminal finds it, in
 * place of another one only when told to `replace` it. */
export const cli = {
  status: () => invoke<CliStatus>("cli_status"),
  install: (replace: boolean) => invoke<void>("install_cli", { replace }),
};

declare global {
  interface Window {
    /** The page a desktop widget just added was chosen to show, set by the app as it opens it. */
    nexttodoFirstPage?: string;
    /** Set by the app on Windows 10. */
    nexttodoWindows10?: true;
    /** WebView2's, in the Windows app. */
    chrome?: { webview: { postMessageWithAdditionalObjects(message: string, objects: File[]): void } };
  }
}

export const widgetPageKey = (label: string) => `nexttodo.widgetPage.${label}`;
/** The name given the widget `label`, kept while it has one (widget.ts). */
export const widgetNameKey = (label: string) => `nexttodo.widgetName.${label}`;
/** Under which it keeps whether its month shows titles. */
export const widgetTitlesKey = (label: string) => `nexttodo.widgetTitles.${label}`;
/** Under which it keeps what its “接下来” is grouped by. */
export const widgetGroupingKey = (label: string) => `nexttodo.widgetGrouping.${label}`;
/** Under which it keeps the plugins' cards it leaves out. */
export const widgetCardsKey = (label: string) => `nexttodo.widgetCards.${label}`;
/** Kept while the pointer goes through the widget `label` (widget.ts). */
export const widgetThroughKey = (label: string) => `nexttodo.widgetThrough.${label}`;
/** Kept while the widget `label` is locked in place (widget.ts). */
export const widgetLockedKey = (label: string) => `nexttodo.widgetLocked.${label}`;

type Widgets = { labels: string[]; /** Those set to be over every window instead of under them. */ pinned: string[]; full: boolean; dock: boolean };

export const desktopWidget = {
  list: () => invoke<Widgets>("widgets"),
  /** A new widget showing `page`, a path of the panel's. */
  add: (page: string) => invoke<void>("add_widget", { page }),
  remove: (label: string) => invoke<void>("remove_widget", { label }),
  pin: (label: string, pinned: boolean) => invoke<void>("pin_widget", { label, pinned }),
  /** Whether widgets dragged to the edge of the screen slide into it. */
  dock: (on: boolean) => invoke<void>("dock_widgets", { on }),
  onChange: (changed: (removed: string | null) => void) => getCurrentWindow().listen<string | null>("widgets-changed", ({ payload }) => changed(payload)),
};

/** Tells the app while this widget is in use, covered by the details or a list, or typed in or with a menu
 * or dialog open as it has the focus: at the edge of the screen, it stays out meanwhile
 * (docs/desktop.md#桌面小组件). */
export function reportUse() {
  // Not taken for out of use: the page may have loaded again while in use.
  let was: boolean | undefined;
  const check = () => {
    const now =
      document.querySelector(".sheet[aria-modal]") !== null ||
      (document.hasFocus() && (typing() || document.querySelector("[role=menu], [role=dialog], [role=alertdialog]") !== null));
    if (now === was) return;
    was = now;
    void invoke("widget_in_use", { inUse: now });
  };
  // Where the focus went is known once it has moved.
  for (const event of ["focusin", "focusout"]) document.addEventListener(event, () => setTimeout(check));
  addEventListener("focus", check);
  addEventListener("blur", check);
  new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
  check();
}

/** How large what stays in sight of this widget in the screen's edge is, in logical pixels: how far out of the edge and how long along
 * it, at the sides and at the top; a bar for none (docs/desktop.md#桌面小组件, 贴边收起). */
export const dockTab = (tab: Record<"side" | "top", [out: number, along: number]> | null) => invoke<void>("widget_tab", { tab });

/** A way into the edge of the screen or out, as the app tells a widget's page (docs/desktop.md#桌面小组件,
 * 贴边收起), in logical pixels: from and to how far on the way in, of which the window goes `travel`, then
 * each end of the strip left in sight, `strip` wide, goes `cut`; the window `side` long along the edge;
 * over `ms` milliseconds, of which `elapsed` had gone as the app told it. */
type Way = { edge: "left" | "right" | "top"; from: number; to: number; travel: number; cut: number; strip: number; side: number; ms: number; elapsed: number };

/** As the card's corners (styles/desktop.css). */
const RADIUS = 12;

/** The strip along the page's side at `edge`, which stays in sight, `k` cut off each end, and `i` in from its
 * ends and the side away from the edge (CSS pixels, page `w` by `h`). */
function strip(edge: Way["edge"], w: number, h: number, k: number, i: number) {
  const r = RADIUS - i;
  return edge === "left"
    ? `M0 ${k + i}H${w - i - r}A${r} ${r} 0 0 1 ${w - i} ${k + i + r}V${h - k - i - r}A${r} ${r} 0 0 1 ${w - i - r} ${h - k - i}H0Z`
    : edge === "right"
      ? `M${w} ${k + i}V${h - k - i}H${i + r}A${r} ${r} 0 0 1 ${i} ${h - k - i - r}V${k + i + r}A${r} ${r} 0 0 1 ${i + r} ${k + i}Z`
      : `M${k + i} 0H${w - k - i}V${h - i - r}A${r} ${r} 0 0 1 ${w - k - i - r} ${h - i}H${k + i + r}A${r} ${r} 0 0 1 ${k + i} ${h - i - r}Z`;
}

/** What of the page is drawn, `k` cut off each end of the strip `c` wide along its side at `edge`, which
 * stays in sight: the rest whole, should the window be moving yet (CSS pixels, page `w` by `h`). The rest
 * stops a pixel short of the strip: the page is a whole number of pixels, on Windows up to one past the
 * window, and the rest would show along the screen's edge as a line (#62). */
function clip(edge: Way["edge"], w: number, h: number, c: number, k: number) {
  const r = c + 1;
  const rest = edge === "left" ? `M0 0H${w - r}V${h}H0Z` : edge === "right" ? `M${r} 0H${w}V${h}H${r}Z` : `M0 0H${w}V${h - r}H0Z`;
  return `path("${rest}${strip(edge, w, h, k, 0)}")`;
}

/** Shortens the strip of this widget left in sight at the edge to a bar, tinting it, and back, as the
 * app moves the window: on the same curve, from the same start; drawn anew as the page is sized anew, by
 * the text size say. */
export async function followDock() {
  const root = document.documentElement;
  let way: Way | undefined;
  /** When `way` started on this page's clock, which drifts from the system's by seconds a day. */
  let start = 0;
  let frame = 0;
  const draw = (now: number) => {
    if (!way) return;
    const part = way.ms === 0 ? 1 : Math.min(1, Math.max(0, (now - start) / way.ms));
    const cut = way.from + (way.to - way.from) * (1 - (1 - part) ** 3) - way.travel;
    if (cut > 0) {
      const { width, height } = document.body.getBoundingClientRect();
      const px = (way.edge === "top" ? width : height) / way.side;
      root.dataset.dock = way.edge;
      root.style.setProperty("--dock-clip", clip(way.edge, width, height, way.strip * px, cut * px));
      root.style.setProperty("--dock-core", `path("${strip(way.edge, width, height, cut * px, 1)}")`);
      root.style.setProperty("--dock-strip", `${way.strip * px}px`);
      // In, `cut` can come out a hair over `way.cut`, the app's lengths each rounded into logical pixels; over
      // 100% color-mix is invalid, and neither the strip nor the bar would be drawn (#62).
      root.style.setProperty("--dock-tint", `${Math.min(1, cut / way.cut) * 100}%`);
    } else delete root.dataset.dock;
    if (part < 1) frame = requestAnimationFrame(draw);
  };
  const redraw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  const follow = (told: Way) => {
    way = told;
    start = performance.now() - told.elapsed;
    redraw();
  };
  addEventListener("resize", redraw);
  await getCurrentWindow().listen<Way>("dock", ({ payload }) => follow(payload));
  // On its way since before this page listened, or in already as it loads.
  const last = await invoke<Way | null>("widget_dock");
  if (!way && last) follow(last);
}

/** A global shortcut, as `control+alt+KeyK`, and whether another app had it when the app registered it
 * (`apps/desktop/src-tauri/src/shortcut.rs`). */
export type Shortcut = { keys: string; taken: boolean };

/** What a global shortcut opens: the panel or the main window. */
export type Opens = "panel" | "main";

/** The global shortcuts, if any; stopped while the settings take a new one. */
export const shortcuts = {
  get: (opens: Opens) => invoke<Shortcut | null>("shortcut", { opens }),
  set: (opens: Opens, keys: string | null) => invoke<void>("set_shortcut", { opens, keys }),
  pause: (paused: boolean) => invoke<void>("pause_shortcuts", { paused }),
};

/** The app icon on this computer, not on Linux (`apps/desktop/src-tauri/src/app_icon.rs`). */
export const appIcon = {
  get: () => invoke<AppIcon>("app_icon"),
  set: (icon: AppIcon) => invoke<void>("set_app_icon", { icon }),
};

/** Whether a click on the menu bar or tray icon opens the main window instead of the panel
 * (`apps/desktop/src-tauri/src/tray_click.rs`). */
export const trayClick = {
  get: () => invoke<boolean>("tray_opens_main"),
  set: (main: boolean) => invoke<void>("set_tray_opens_main", { main }),
};
