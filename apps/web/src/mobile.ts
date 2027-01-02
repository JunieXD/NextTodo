// What the web app asks of the phone apps' native part, and what both hand each other. What uses it is in mobile/:
// the reminders, the widgets and the calendar kept in step (watch.ts), what the widgets show and are set to
// (widget-data.ts, widgets.ts), the system calendar (calendar.ts), links into the app (links.ts), what is shared to
// it (shared.ts), files handed to it (files.ts) and the computer it is paired with (computer.ts).
// See docs/android.md, docs/ios.md and docs/harmonyos.md.

import type { PermissionState, PluginListenerHandle } from "@capacitor/core";
import { app } from "./api/http";
import type { Language } from "./api/types/Language";
import type { Occurrence } from "./api/types/Occurrence";
import type { PluginId } from "./api/types/PluginId";
import type { Tag } from "./api/types/Tag";
import type { TaskId } from "./api/types/TaskId";
import type { Telling } from "./api/types/Telling";
import type { Theme } from "./api/types/Theme";
import type { sizeLimit } from "./attach";
import type { Preset } from "./domain/accent";
import type { Hex } from "./domain/color";
import type { WidgetLook } from "./domain/widget-look";
import type { Started } from "./local";
import type { widgetAsks } from "./mobile/widget-data";
import type { SystemCalendar, SystemEvent } from "./plugins/api";
import type { Said } from "./plugins/told";
import type { Scheme } from "./theme";

/** A calendar on the device the app may write to; `synced` unless it is on this device alone. */
export interface DeviceCalendar {
  id: number | string;
  name: string;
  account: string;
  synced: boolean;
}

/** Where the tasks with a deadline are written: the app's own calendar, or one of the device's by id. */
export type CalendarTarget = "own" | DeviceCalendar["id"];

/** What reminders are allowed: `notify`, to show; `exact`, to come on time; and whether the reminder
 * card is on and allowed to draw over other apps (`overlay`). On Android, whether their channel is turned
 * down (`quiet`): no banner or no sound; whether their notifications stay when cleared (`ongoing`), and
 * sound until seen (`insistent`). */
export interface ReminderSettings {
  notify: boolean;
  exact: boolean;
  card: boolean;
  overlay: boolean;
  /** On iOS, whether the system lets the app fetch the latest in the background. */
  background?: boolean;
  quiet?: boolean;
  ongoing?: boolean;
  insistent?: boolean;
  /** On Android, whether reminders are set as alarm clocks. */
  alarmClock?: boolean;
  /** On Android, whether the system's calendar has the reminders too; an older app doesn't say. */
  calendar?: boolean;
  /** On Android, whether the launcher takes a number on the icon. */
  badge?: boolean;
  /** On Android, the last reminder the system held back, due at `at` and shown at `shown` (docs/android/reminders.md#来晚了);
   * none from an older app. */
  held?: { at: number; shown: number };
}

/** The tile of an app icon: deep, as the app's own, or white (docs/ui.md#换图标). */
export type IconBase = "dark" | "white";
/** An app icon: an accent's colour, or black and white, on a tile. */
export type AppIcon = `${IconColour}-${IconBase}`;
export type IconColour = "emerald" | Preset | "mono";

/** Whether the app keeps how each widget on the home screen is set: Android's, and HarmonyOS's cards; how an iPhone's are, the system does. */
export const setsWidgets = app === "android" || app === "harmony";

export type WidgetKind = "next" | "agenda" | "week" | "timeline" | "month" | "card";

/** What a tap on a card in Android's widgets, or bringing one up to date, wants of the page (docs/android/widgets.md#卡片上的按钮): what
 * `plugin`'s background is to hear, or the task `done`, at its time due on `due`; without a plugin, what the widgets draw the cards with.
 * To be over by `until`, in milliseconds since 1970. */
export type CardCall = { id: number; until: number } & ((Said & { plugin: PluginId }) | { plugin: PluginId; done: TaskId; due?: string } | { plugin?: undefined });

export interface PlacedWidget {
  /** As the system numbers it: on HarmonyOS a 64-bit number, as a string. */
  id: number | string;
  kind: WidgetKind;
  /** The name it was given, none for its kind's. */
  name?: string;
  filter?: string;
  /** The card a “插件卡片” widget shows, once picked; and on HarmonyOS how large it is, for its picture. */
  card?: { plugin: PluginId; name: string };
  size?: { width: number; height: number };
  /** Whether one of the calendar's shows the later times of repeating tasks, and a “月历” one titles, and with them what has
   * ended (docs/android/widgets.md#小组件的设置). */
  later?: boolean;
  titled?: boolean;
  ended?: boolean;
  /** There as the version with one list for all of them was left: it is to list what “接下来” did. */
  inherits?: true;
}

/** The app's own plugin, in `apps/android`, `apps/ios` and `apps/harmony`; iOS and HarmonyOS have what they need
 * only (docs/ios.md#结构, docs/harmonyos.md#和网页端的桥). */
/** The port other devices connect to this one in local mode at, as the desktop and Android apps tell of it (`HostState` in
 * crates/server/src/lan/host.rs): where they reach it, and why they can't. */
export interface HostState {
  on: boolean;
  port: number;
  addresses: string[];
  problem: string | null;
}
export type HostChange = { on: boolean } | { port: number };

/** A code to pair a device with (`Pairing` there), as a QR code too, its rows of modules, `1` dark. */
export interface Pairing {
  code: string;
  until: number;
  qr: string[];
  addresses: string[];
}

export interface NextTodoPlugin {
  /** Hands the device the reminders and the daily digests, as JSON in the shapes `deviceReminders`
   * and `deviceDigests` give, of the local copy as of change `seq`: the device leaves out the times
   * done on it that the copy may not have yet (docs/android/reminders.md). And the plugins'
   * notifications, `notices`, as `deviceNotices` gives them, with the latest `made` given on the device then.
   * The first time there are some, asks for notifications first. */
  /** `again`, minutes after which a reminder not handled comes again; none for never. `telling` and
   * `digestTime`, how they say what they are of and when the digest comes, none while off: with the page
   * not running, the app fetches them anew with these (docs/reminders.md#在后台取最新的). `badge`, the
   * tasks the number on the app's icon counts and when, as `badgeFrom` gives them, as JSON; none, no
   * number (docs/ui.md#应用图标上的数字). */
  setReminders(o: {
    reminders: string;
    digest: string;
    notices: string;
    made: number;
    seq: number;
    again?: number;
    telling: Telling;
    digestTime: string | null;
    badge: string;
  }): Promise<void>;
  /** Takes every reminder away, those put off and those shown too. */
  /** With the latest `made` given on the device: those scheduled till then are not new as they come back. */
  clearReminders(o: { made: number }): Promise<void>;
  reminderSettings(): Promise<ReminderSettings>;
  /** Asks for notifications where Android asks; whether they are allowed. */
  allowNotifications(): Promise<{ notify: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  /** Shows the system bars as over a page of `color`, `#rrggbb` (docs/android.md#结构). */
  setSystemBars(o: { color: string; dark: boolean }): Promise<void>;
  /** The HarmonyOS app on a computer alone: its window goes along with the pointer pressed now, or is maximized and back. */
  moveWindow(): Promise<void>;
  zoomWindow(): Promise<void>;
  setLaunchLook(o: { theme: Theme; accent: "emerald" | Preset; scheme: Scheme }): Promise<void>;
  /** The Android app alone: the accent the system has from the wallpaper, `#rrggbb`, from Android 12. */
  systemAccent(): Promise<{ color: Hex | null }>;
  /** The system settings choosing the sound and vibration of reminders (docs/android/reminders.md#通知). */
  openReminderSound(): Promise<void>;
  /** Turns the reminder card on or off (docs/android/reminders.md#弹窗提醒). */
  setCard(o: { on: boolean }): Promise<void>;
  /** Has reminders' notifications stay when notifications are cleared, or not (docs/android/reminders.md#通知). */
  setOngoing(o: { on: boolean }): Promise<void>;
  /** Has reminders' notifications sound until seen, or once (docs/android/reminders.md#通知). */
  setInsistent(o: { on: boolean }): Promise<void>;
  /** Has reminders set as alarm clocks from now on, or as exact alarms (docs/android/reminders.md#提醒). */
  setAlarmClock(o: { on: boolean }): Promise<void>;
  /** Has the system's calendar remind too from now on, for when the app doesn't, or not (docs/android/reminders.md#日历补发). */
  setReminderCalendar(o: { on: boolean }): Promise<void>;
  /** The system page that allows drawing over other apps, which the card needs. */
  openOverlaySettings(): Promise<void>;
  /** Signing in as `user`: the changes the widget and reminders made for anyone else go, before the
   * token is written, so that none is sent under it. */
  signIn(o: { user: string }): Promise<void>;
  /** The changes the widget and reminders made for `user` and could not send yet, as
   * JSON `[{id, ops}]`, for the app to take in as its own; they go from there too, the server taking
   * each once (docs/android.md#原生发出的改动). */
  takeChanges(o: { user: string }): Promise<{ changes: string }>;
  /** The iPhone app alone: the server has taken or refused the changes `ids` of those, and they go from there too: not sent again, nor what they
   * did left out of the lists and the reminders handed over from now on. */
  settleChanges(o: { ids: string[] }): Promise<void>;
  /** Deletes those changes: signed out. */
  forgetChanges(): Promise<void>;
  /** The widgets on the home screen, in the order they were put there, each with what it lists as
   * `chosenFilter` gave it (docs/android/widgets.md#小组件的设置); and whether the app can have it put up more, `adds`. */
  widgets(): Promise<{ widgets: PlacedWidget[]; adds?: boolean }>;
  /** Has the home screen put up a widget of `kind`, and waits for the user should it ask them first; whether it `answered`:
   * some phones' do nothing, without a word, unless the system's settings let the app. */
  addWidget(o: { kind: WidgetKind }): Promise<{ answered: boolean }>;
  /** Has the widget `id` list what `filter` lets through, as `chosenFilter` or `showing` gives it, its own fetches
   * asking for it as `widgetAsks` does. */
  setWidgetFilter(o: { id: PlacedWidget["id"]; filter?: string } & ReturnType<typeof widgetAsks>): Promise<void>;
  /** Gives the widget `id` the name `name`, its title on the home screen; none for its kind's
   * (docs/android/widgets.md#小组件的设置). */
  setWidgetName(o: { id: PlacedWidget["id"]; name?: string }): Promise<void>;
  /** Has the calendar's widget `id` show those of these that are given, or not. */
  setWidgetShows(o: Pick<PlacedWidget, "id" | "later" | "titled" | "ended">): Promise<void>;
  /** Has the “插件卡片” widget `id` show card `name` of `plugin` (docs/android/widgets.md#插件卡片). */
  setWidgetCard(o: { id: PlacedWidget["id"]; plugin: PluginId; name: string }): Promise<void>;
  /** Hands the widgets their lists, `lists` as JSON (`WidgetLists`), and the cards, `cards` as JSON (`widgetCards`),
   * as of the change `seq`, with the plugins on the device, `names` as JSON, their names by ID: those whose cards they
   * show and fetch, which Android lists the cards under to pick one. At `nextStart`, as the `next` tool's `next_start`
   * gives it, they fetch their lists themselves; `plugins` are those they fetch the badges and the marks of, and
   * `cardsHtml`, whether the server gives the cards' HTML too. As it changes, that HTML drawn, `cardPictures`
   * (`CardPicture`), on HarmonyOS; on Android, which draws it itself, what with, `cardLook` (`CardLook`): both as JSON. */
  updateWidgets(o: {
    lists: string;
    cards: string;
    names: string;
    seq: number;
    nextStart?: string;
    plugins: string[];
    /** The plugins with a background, to hear of taps on their cards' buttons. */
    acting: string[];
    cardsHtml: boolean;
    cardLook?: string;
    cardPictures?: string;
  }): Promise<void>;
  /** The iPhone app alone, in place of `updateWidgets`: hands the widgets all they can be set to show, `lists` as JSON (`everyList`), as of the
   * change `seq`; `nextStart` and `plugins` as there (docs/ios.md#小组件). */
  updateLists(o: { lists: string; seq: number; nextStart?: string; plugins: string[] }): Promise<void>;
  /** Empties the widgets: signed out. */
  clearWidgets(): Promise<void>;
  /** Hands the widgets what is written with each day (`widgetDays`), as JSON. */
  updateDays(o: { days: string }): Promise<void>;
  /** Hands the widgets and the reminder card their colours (`nativeColors`), as JSON. */
  updateColors(o: { colors: string }): Promise<void>;
  /** Which tasks' due dates the widgets write as the days left, as `useCountdown` says: all of them, `on`
   * (as pages from before `tags` call it: a newer APK may run one), or those with one of `tags`
   * (docs/ui.md#事项行). */
  updateCountdown(o: { on: boolean; tags: Tag[] }): Promise<void>;
  /** Has the widgets, the notifications and the native screens speak `language`, this page's
   * (docs/design/languages.md#用哪种). */
  setLanguage(o: { language: Language }): Promise<void>;
  /** The time zone fixed, for what the app does without the page to go by; `null` for the device's. */
  setTimeZone(o: { zone: string | null }): Promise<void>;
  /** How the widgets look, which they keep. */
  widgetLook(): Promise<WidgetLook>;
  setWidgetLook(look: WidgetLook): Promise<void>;
  /** Where the tasks with a deadline are written in the system calendar, if anywhere
   * (docs/android.md#写入系统日历), and on iOS the `account` the app's own calendar is in, if any. */
  calendar(): Promise<{ target?: CalendarTarget; account?: string }>;
  /** The device's calendars the app may write to, but its own; with the permission. */
  calendars(): Promise<{ calendars: DeviceCalendar[] }>;
  /** Writes there from now on, or nowhere without a target; what was written before goes. */
  setCalendar(o: { target?: CalendarTarget }): Promise<void>;
  /** Makes the calendar show `events`, as JSON in the shape `calendarEvents` gives. */
  updateCalendar(o: { events: string }): Promise<void>;
  /** Deletes what was written, keeping where to write. */
  clearCalendar(): Promise<void>;
  checkPermissions(): Promise<{ calendar: PermissionState }>;
  requestPermissions(o: { permissions: "calendar"[] }): Promise<{ calendar: PermissionState }>;
  /** The system settings page of this app, where autostart and battery use are allowed; on iOS, the one of its
   * `notifications` when asked for. */
  openAppSettings(o?: { notifications: boolean }): Promise<void>;
  /** The installed version, and its native version, which builds of the web app may need. */
  appInfo(): Promise<{ version: string; native: number }>;
  /** Says the web app has started, so that the build being tried is kept. */
  webReady(): Promise<void>;
  /** Shows the keyboard for the field just focused, which a page cannot but on a tap. */
  showKeyboard(): Promise<void>;
  /** Says `text` as the system does, over whichever app is in front: on Android. */
  toast(o: { text: string }): Promise<void>;
  /** Has the menu of the app's icon list the plugins' `shortcuts`, as JSON `[{plugin, id, title, of?, icon?}]`, `of` the plugin's
   * name, where it isn't the title too, and `icon` its shape as a PNG in base64, on Android; the first few alone where the
   * system takes no more. */
  setShortcuts(o: { shortcuts: string }): Promise<void>;
  /** What another app shared, when it opened the quick add card: the text, and the files copied into
   * the app's cache, but for those larger than `sizeLimit` allows, or why one could not be read;
   * nothing else, or once taken. */
  takeShared(limit: ReturnType<typeof sizeLimit>): Promise<{
    text?: string;
    files?: ({ path: string; name: string; type: string } | { name: string; tooLarge: true } | { error: string })[];
  }>;
  /** The folder's file the app was opened with at `url`, as `appUrlOpen` gives it, in the app's cache for the page to fetch
   * (docs/design/folder-file.md#直接打开文件). */
  openedFile(o: { url: string }): Promise<{ path: string; name: string }>;
  /** Takes the quick add card from sight, back to the app it was opened over, saying `toast` there; its page goes on
   * behind until `closeCard`. */
  hideCard(o: { toast?: string }): Promise<void>;
  /** Closes the quick add card, back to the app it was opened over should it still show. */
  closeCard(): Promise<void>;
  /** Says `text` in a notification among the changes not applied, which opens the app. */
  notifyRefused(o: { text: string }): Promise<void>;
  /** Opens the app at `url`, `nexttodo://…`, and closes the quick add card. */
  openApp(o: { url: string }): Promise<void>;
  /** Downloads `server`'s build of the web app for the next start; the version when there was one. */
  updateWeb(o: { server: string }): Promise<{ staged?: string }>;
  /** Downloads the APK at `url`, or at `elsewhere` should that fail or be slow, and hands it to the
   * system installer; `elsewhere` tells where it came from, but not from an APK before it, nor when a
   * download was under way already. `started: false` when the app may not install apps yet, and the
   * settings page that allows it opened instead. */
  installApp(o: { url: string; elsewhere?: string }): Promise<{ started: boolean; elsewhere?: boolean }>;
  /** Follows `installApp`'s download: the `percent` come, as it grows, should the size be known. */
  addListener(event: "installProgress", f: (e: { percent?: number }) => void): Promise<PluginListenerHandle>;
  /** On Android, the reminder card's “改期到明天”, which it leaves to the app's page: `task`, of the time
   * `occurrence` of a repeating one, to be due on `date` (docs/android/reminders.md#弹窗提醒). Those asked for
   * before the page listened come once it does. */
  addListener(event: "moved", f: (e: { task: TaskId; occurrence?: Occurrence; date: string }) => void): Promise<PluginListenerHandle>;
  /** On Android, a reminder has just come that the system held back (`ReminderSettings.held`). */
  addListener(event: "reminderHeld", f: () => void): Promise<PluginListenerHandle>;
  /** The port of `host` is open, closed or elsewhere now, by its notification or on another network. */
  addListener(event: "host", f: () => void): Promise<PluginListenerHandle>;
  /** On Android, the app asks whether its page runs, for the page to answer `pong` (docs/android.md#停住的页面). */
  addListener(event: "ping", f: () => void): Promise<PluginListenerHandle>;
  /** iOS: whether the page has a step to take back, which a finger swiping in from the screen's left edge does (docs/ios.md#返回). */
  setSteps(a: { any: boolean }): Promise<void>;
  /** iOS: that finger has gone far enough, or was let go there, to go `back`. */
  addListener(event: "edge", f: (e: { back: boolean }) => void): Promise<PluginListenerHandle>;
  pong(): Promise<void>;
  /** On Android, what plugins' cards in widgets want of the page, one after another. */
  addListener(event: "cardCall", f: (e: CardCall) => void): Promise<PluginListenerHandle>;
  /** Call `id` is done with: the widgets have the cards as it left them. Not done, `error` is said to the user. */
  cardCalled(o: { id: number; error?: string }): Promise<void>;
  /** Local mode (docs/local.md), as the app's start opened it; should the server not have started,
   * tries again, and rejects with code `locked` while an earlier process of the app has the data. */
  openLocal(): Promise<Started>;
  /** Starts local mode's server, to enter it: whose data it has. */
  startLocal(): Promise<{ user: string }>;
  /** Enters local mode or leaves it, from the next start. */
  setLocalMode(o: { on: boolean }): Promise<void>;
  /** Ends the app's process and opens the app again; iOS, where an app cannot, stops local mode's
   * server and loads the page again (docs/ios.md#本机模式). */
  restart(): Promise<void>;
  /** Scans a QR code that starts with `prefix`: its `text`, nothing when the user went back. */
  scanQr(o: { prefix: string }): Promise<{ text?: string }>;
  /** The port other devices connect to this Android phone in local mode at, once `what` was done with it, if anything
   * (docs/local/lan.md#手机当主机). */
  host(o: { what?: HostChange }): Promise<HostState>;
  /** A code to pair a device with. */
  pairingCode(): Promise<Pairing>;
  /** Looks on the local network for the computer or phone with id `computer` for at most `ms`
   * (docs/local/lan.md#地址变了): the `server` it is at, nothing when not found. */
  findComputer(o: { computer: string; ms: number }): Promise<{ server?: string }>;
  /** Whether connecting to `url` fails for the certificate the server shows: one not trusted, out of
   * date or for another name (docs/web.md#出错). */
  certificateInvalid(o: { url: string }): Promise<{ invalid: boolean }>;
  /** The app icon on the home screen. */
  appIcon(): Promise<{ icon: AppIcon }>;
  /** Puts `icon` on the home screen; nothing when it is there already. */
  setAppIcon(o: { icon: AppIcon }): Promise<void>;
  /** Asks where to save a backup, offering `name`, and writes it there; `saved` is what the file is
   * called, nothing when the user cancelled. */
  backupLocal(o: { name: string }): Promise<{ saved?: string }>;
  /** Asks for a backup and prepares it to replace the data; whether the user picked one. */
  prepareRestore(): Promise<{ picked: boolean }>;
  /** The backup prepared replaces the data at the next start. */
  commitRestore(): Promise<void>;
  /** Writes the `first` piece of attachment `id`'s file, or the next, base64 `data`, to be opened or
   * saved as `name` (docs/android.md#附件); the `last` puts it in place. */
  writeAttachment(o: { id: string; name: string; data: string; first: boolean; last: boolean }): Promise<void>;
  /** Hands the file written to an app for its `type`. */
  openAttachment(o: { id: string; name: string; type: string }): Promise<void>;
  /** Asks where to save the file written and copies it there; `saved` is what the file is called,
   * nothing when the user cancelled. */
  saveAttachment(o: { id: string; name: string; type: string }): Promise<{ saved?: string }>;
  /** Offers `text` under `title` and the files written (`files`, as `writeAttachment` had them) to other apps in the system's
   * sheet; some text or a file. On iOS only files, one: what plugins share goes by the page's own there
   * (docs/design/plugins/runtime.md#这台设备). */
  share(o: { title?: string; text?: string; files: { id: string; name: string; type: string }[] }): Promise<void>;
  /** For a plugin, Android: the text on the clipboard. */
  paste(): Promise<{ text?: string }>;
  /** Android: puts `text` on the clipboard. */
  copy(o: { text: string }): Promise<void>;
  /** Writes `log`, a `PageLog` as JSON, into the app's log (docs/android.md#运行日志). */
  log(o: { log: string }): Promise<void>;
  /** Offers the log, as one text file, to other apps in the system's sheet. */
  shareLog(): Promise<void>;
  /** A light touch of the motor as the system has them, by its own setting too (ui/haptics.ts). */
  haptic(o: { touch: "done" | "lift" | "tick" }): Promise<void>;
  /** For a plugin, iOS and HarmonyOS: vibrates for `ms` milliseconds. */
  vibrate(o: { ms: number }): Promise<void>;
  /** For a plugin, iOS and HarmonyOS: where the device is, roughly; null when the user doesn't allow it. */
  location(): Promise<{ at: { latitude: number; longitude: number } | null }>;
  /** For a plugin, Android and iOS (docs/design/plugins/runtime.md#系统日历): the system's calendars, but the app's own; none when the
   * user doesn't allow it, which with `ask` they are asked, once. */
  systemCalendars(o: { ask: boolean }): Promise<{ calendars?: SystemCalendar[] }>;
  /** What is in `calendars` on the days from `from` to `to`, each time in milliseconds, or, all day, its days; none when not allowed,
   * the user not asked; `gone`, one of the calendars being there no more. */
  systemEvents(o: { calendars: string[]; from: string; to: string }): Promise<{ events?: (Omit<SystemEvent, "start" | "end"> & { start: number | string; end: number | string })[]; gone?: boolean }>;
  /** For the plugins' safe mode (plugins/safety.ts), Android and HarmonyOS: the app's page, by the id it goes by,
   * watched from now on for getting stuck; and of `pages`, those that got stuck or whose renderer went. */
  watch(options: { page: string }): Promise<void>;
  troubled(options: { pages: string[] }): Promise<{ pages: string[] }>;
}
