// In the phone apps: what reminders, and on Android the widget and the calendar, need from the system,
// and where to grant it.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { CalendarTarget, ReminderSettings } from "../mobile";
import { calendarFolders, calendarState, setCalendar, setCalendarFolders } from "../mobile/calendar";
import { NextTodo } from "../native";
import { app } from "../api/http";
import type { FolderPicks } from "../domain/board";
import { duration } from "../domain/dates";
import { useKept } from "../kept";
import { folderParts } from "../next-filter";
import { useSession, useView } from "../session";
import { Select } from "../ui/controls";
import { forUser, useFeedback } from "../ui/feedback";
import { openHelp } from "../ui/help";
import { Onward } from "../ui/icons";
import { FolderChecks } from "./pickers";
import { sentences, tr } from "../i18n";

const TIP_SEEN = "nexttodo.backgroundTip";
/** When the user last put away that a reminder had been held back, in milliseconds. */
const HELD_SEEN = "nexttodo.heldTip";
/** How long it isn't said again after that, should another be. */
const HELD_AGAIN = 7 * 24 * 3600_000;

/** Whether the reminder card was turned on without the permission it needs, which the system
 * settings opened for: it goes on once that is given. */
let wantCard = false;

/** With whether the calendars may be changed, where the reminders are in one too. */
async function reminderSettings(): Promise<ReminderSettings & { calendars?: boolean }> {
  let now = await NextTodo.reminderSettings();
  const card = wantCard && now.overlay && !now.card;
  wantCard = false;
  if (card) {
    await NextTodo.setCard({ on: true });
    // Read again: with the card on, its channel counts too.
    now = await NextTodo.reminderSettings();
  }
  return now.calendar ? { ...now, calendars: await calendarAllowed() } : now;
}

const calendarAllowed = async () => (await NextTodo.checkPermissions()).calendar === "granted";

/** Asks for the calendar; whether it is allowed, saying where to allow it if not. */
function useAskCalendar() {
  const { snack } = useFeedback();
  return async () => {
    if ((await NextTodo.requestPermissions({ permissions: ["calendar"] })).calendar === "granted") return true;
    snack({ text: tr("未允许读写日历，需在系统设置中允许"), action: tr("前往设置"), onAction: () => void NextTodo.openAppSettings() });
    return false;
  };
}

/** Asks for notifications. When they stay off, say because the system no longer asks once they
 * were turned off in its settings or turned down for good, opens the app's system settings. */
async function allowNotifications() {
  if (!(await NextTodo.allowNotifications()).notify) await NextTodo.openAppSettings();
}

/** What the system allows, read again on coming back from its settings. */
function useAllowed<T>(read: () => Promise<T>): [T | null, () => Promise<void>] {
  const [state, setState] = useState<T | null>(null);
  const check = useCallback(() => read().then(setState), [read]);
  useEffect(() => {
    const shown = () => document.visibilityState === "visible" && check();
    void check();
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, [check]);
  return [state, check];
}

/** What a button does about something not allowed: its words, and that. */
type Allow = [string, () => unknown];

/** The reminders' settings that a phone app's native side keeps, and what the system allows them, none till read; only in such an app. */
export function usePhoneReminders() {
  const [state, check] = useAllowed(reminderSettings);
  const askCalendar = useAskCalendar();
  if (!state) return null;
  const android = app === "android";
  const settings = (open: () => unknown): Allow => [tr("前往设置"), open];
  /** A switch the native side keeps, read again once it has. */
  const keeps = (set: (to: { on: boolean }) => Promise<unknown>) => async (on: boolean) => {
    await set({ on });
    await check();
  };
  return {
    /** What isn't allowed, and what goes without. */
    missing: [
      // The system calendar shows them on HarmonyOS: docs/harmonyos.md#提醒.
      !state.notify && { title: app === "harmony" ? tr("系统日历") : tr("通知"), without: tr("未允许时不会弹出提醒"), allow: [tr("允许"), () => allowNotifications().then(check)] satisfies Allow },
      state.background === false && { title: tr("后台 App 刷新"), without: tr("未允许时，在其他设备上新设的提醒须打开 App 后才会弹出"), allow: settings(() => NextTodo.openAppSettings({ background: true })) },
      android && !state.exact && { title: tr("准时提醒"), without: tr("未允许时提醒可能延迟几分钟"), allow: settings(() => NextTodo.openExactAlarmSettings()) },
      android && state.calendars === false && { title: tr("读写日历"), without: tr("未允许时不会补发提醒"), allow: settings(() => NextTodo.openAppSettings()) },
      android && state.card && !state.overlay && { title: tr("显示在其他应用上层"), without: tr("未允许时弹窗提醒改用顶部横幅"), allow: settings(() => NextTodo.openOverlaySettings()) },
    ].filter((m) => m !== false),
    /** Turned down in the system's settings, they may come without a sound or a banner. */
    quiet: state.notify && !!state.quiet,
    /** Whether the launcher takes a number on the icon, as Huawei's and Honor's do. */
    badge: state.badge === true,
    card: state.card,
    setCard: async (on: boolean) => {
      if (on && !state.overlay) {
        wantCard = true;
        return NextTodo.openOverlaySettings();
      }
      await keeps(NextTodo.setCard)(on);
    },
    /** Android's other ways to have them noticed. */
    ways: [
      state.exact && { label: tr("闹钟模式"), sub: tr("提醒按闹钟排定，更准时，响法不变；状态栏可能显示闹钟图标"), on: state.alarmClock === true, turn: keeps(NextTodo.setAlarmClock) },
      state.calendar !== undefined && {
        label: tr("日历补发"),
        sub: tr("App 被系统清理、没有按时提醒时，由系统日历晚 1 分钟补发"),
        on: state.calendar,
        turn: async (on: boolean) => {
          if (!on || (await askCalendar())) await keeps(NextTodo.setReminderCalendar)(on);
        },
      },
      { label: tr("持续响铃"), sub: tr("提醒一直响铃和振动，直到查看或处理"), on: state.insistent === true, turn: keeps(NextTodo.setInsistent) },
      { label: tr("常驻通知"), sub: tr("一键清除通知时保留提醒，完成、稍后提醒或点开后收起"), on: state.ongoing === true, turn: keeps(NextTodo.setOngoing) },
    ].filter((w) => w !== false),
  };
}

/** What the system doesn't allow, a row each with where to. */
export const Missing = ({ of }: { of: NonNullable<ReturnType<typeof usePhoneReminders>>["missing"] }) =>
  of.length > 0 && (
    <div className="group">
      {of.map((m) => (
        <Row key={m.title} title={m.title} sub={m.without} action={m.allow} />
      ))}
    </div>
  );

/** Where to pick how reminders sound, in the system's settings. */
export const SoundRow = ({ quiet }: { quiet: boolean }) => (
  <Row title={tr("铃声和振动")} sub={quiet ? tr("“提醒”类通知已调低或静音，到时间可能不响铃或不弹出") : tr("在系统设置中选择")} action={[tr("打开设置"), () => NextTodo.openReminderSound()]} />
);

/** The system's section on Android and HarmonyOS: running in the background on Android, and the system
 * calendar. */
export function SystemSettings() {
  const [calendar] = useAllowed(calendarAllowed);
  return (
    <>
      {app === "android" && (
        <div className="group">
          <Row title={tr("自启动和省电")} sub={sentences([tr("请允许自启动，并将省电策略设为“无限制”（各品牌的叫法不同），小组件和提醒才能按时工作。"), tr("如需在屏幕顶部弹出提醒，还需在通知设置的“提醒”中允许“悬浮通知”")])} action={[tr("打开设置"), () => NextTodo.openAppSettings()]} />
        </div>
      )}
      {calendar !== null && <CalendarSettings allowed={calendar} />}
    </>
  );
}

function Row({ title, sub, action }: { title: string; sub: string; action?: Allow }) {
  return (
    <div className="row">
      <div className="row-inner">
        <span className="folder-main">
          <span>{title}</span>
          <span className="folder-sub full">{sub}</span>
        </span>
        {action && (
          <button className="text-btn" onClick={action[1]}>
            {action[0]}
          </button>
        )}
      </div>
    </div>
  );
}

/** Whether the tasks with a deadline are written into a system calendar here, as last read or set: one for
 * every switch showing it. */
let calendarOn: boolean | null = null;
const calendarWatchers = new Set<() => void>();
const watchCalendar = (f: () => void) => {
  calendarWatchers.add(f);
  return () => calendarWatchers.delete(f);
};
const tellCalendar = (on: boolean) => {
  calendarOn = on;
  for (const f of calendarWatchers) f();
};

/** Whether the tasks with a deadline are written into a system calendar here (docs/android.md#写入系统日历),
 * unknown until read, and read again on coming back to the app: the account calendar written to may have
 * gone meanwhile, and writing with it. Turning it on writes into a calendar of its own once allowed. As
 * the 插件 page has it (docs/ui/settings.md#插件). */
export function useSystemCalendar(): [on: boolean | null, turn: (on: boolean) => Promise<void>] {
  const { snack } = useFeedback();
  const askCalendar = useAskCalendar();
  const on = useSyncExternalStore(watchCalendar, () => calendarOn);
  useEffect(() => {
    const read = () =>
      calendarState(false).then(
        (r) => tellCalendar(r.target !== undefined),
        (e) => snack(forUser(tr("读取日历设置"), e)),
      );
    const shown = () => document.visibilityState === "visible" && read();
    void read();
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, [snack]);
  const turn = async (to: boolean) => {
    if (to && !(await askCalendar())) return;
    await setCalendar(to ? "own" : undefined).then(
      () => tellCalendar(to),
      (e) => snack(forUser(tr("设置写入的日历"), e)),
    );
  };
  return [on, turn];
}

/** Which calendar the tasks with a deadline are written into, while they are (docs/android.md#写入系统日历). */
function CalendarSettings({ allowed }: { allowed: boolean }) {
  const { snack } = useFeedback();
  // Read again on coming back to the app: the calendar written to may have gone, and writing with it, or
  // others come.
  const read = useCallback(() => calendarState(allowed), [allowed]);
  const [state, check] = useAllowed(read);
  // Off, as the 插件 page turns it.
  if (state?.target === undefined) return null;
  const { target, calendars } = state;
  const change = (to: CalendarTarget) => setCalendar(to).then(check, (e) => snack(forUser(tr("设置写入的日历"), e)));
  const chosen = typeof target === "number" ? calendars?.find((c) => c.id === target) : undefined;
  let body;
  if (!allowed) {
    body = <Row title={tr("写入系统日历")} sub={tr("未允许读写日历，日程暂停更新")} action={[tr("前往设置"), () => NextTodo.openAppSettings()]} />;
  } else if (calendars) {
    const items: [string, string][] = [["own", "NextTodo"], ...calendars.map((c): [string, string] => [`${c.id}`, c.name === c.account ? c.name : tr("{{name}}（{{account}}）", { name: c.name, account: c.account })])];
    body = (
      <>
        {/* None but its own on HarmonyOS. */}
        {calendars.length > 0 && <Select look="row" label={tr("写入的日历")} items={items} value={`${target}`} onChange={(v) => change(v === "own" ? v : Number(v))} />}
        <CalendarFolders />
      </>
    );
  }
  const where = target === "own" ? tr("写入 App 新建的“NextTodo”日历，仅保存在这台设备上。") : chosen?.synced ? tr("日程会随账号 {{account}} 同步到云端。", { account: chosen.account }) : tr("该日历仅保存在这台设备上。");
  return (
    <>
      <h2 className="group-title">{tr("系统日历")}</h2>
      <div className="group">{body}</div>
      {allowed && calendars && (
        <p className="group-note">
          {tr("{{where}}日程不带提醒，提醒仍由 NextTodo 发出。", { where })}
          {app === "android" && tr("常被系统清理、收不到提醒的，可在“设置 → 提醒 → 更多通知方式”中打开“日历补发”。")}
        </p>
      )}
    </>
  );
}

/** Shown once on the first start, autostart being off by default on many phones; and from then on where the system held a
 * reminder back, how late it came (docs/android/reminders.md#来晚了), for those it never happens to never to hear of it. */
export function BackgroundTip() {
  const [seen, setSeen] = useState(() => localStorage.getItem(TIP_SEEN) !== null);
  if (seen) return <HeldTip />;
  const dismiss = () => {
    localStorage.setItem(TIP_SEEN, "");
    setSeen(true);
  };
  return (
    <div className="tip-card">
      <p>{tr("为确保提醒和小组件按时工作，请在系统设置中允许 NextTodo 自启动，并将省电策略设为“无限制”（各品牌的叫法不同）；如需在屏幕顶部弹出提醒，还需在通知设置的“提醒”中允许“悬浮通知”。此项也可在设置中找到。")}</p>
      <div className="tip-actions">
        <button className="text-btn" onClick={dismiss}>
          {tr("关闭")}
        </button>
        <button
          className="text-btn"
          onClick={() => {
            dismiss();
            void NextTodo.openAppSettings();
          }}
        >
          {tr("前往设置")}
        </button>
      </div>
    </div>
  );
}

const heldReminder = async () => (await NextTodo.reminderSettings()).held;

function HeldTip() {
  const [held, check] = useAllowed(heldReminder);
  const [seen, keepSeen] = useKept(HELD_SEEN);
  // Opening the app is often what lets it through: it comes while the page is there.
  useEffect(() => {
    const told = NextTodo.addListener("reminderHeld", () => void check());
    return () => void told.then((t) => t.remove());
  }, [check]);
  if (!held || held.shown < (seen === null ? 0 : Number(seen) + HELD_AGAIN)) return null;
  const dismiss = () => keepSeen(`${Date.now()}`);
  return (
    <div className="tip-card">
      <p>{tr("上个提醒晚了 {{late}}：系统未让 NextTodo 在后台运行。请在系统设置中允许自启动和后台运行，并取消省电限制。", { late: duration(held.shown - held.at) })}</p>
      <div className="tip-actions">
        <button className="text-btn" onClick={dismiss}>
          {tr("关闭")}
        </button>
        <button className="text-btn" onClick={() => openHelp("faq#background")}>
          {tr("查看办法")}
        </button>
        <button
          className="text-btn"
          onClick={() => {
            dismiss();
            void NextTodo.openAppSettings();
          }}
        >
          {tr("前往设置")}
        </button>
      </div>
    </div>
  );
}

/** The folders whose tasks the calendar gets (docs/android.md#写入系统日历). */
function CalendarFolders() {
  const { snack } = useFeedback();
  const { user } = useSession();
  const { board } = useView();
  const [picks, setPicks] = useState(() => calendarFolders(user.id));
  const [picking, setPicking] = useState(false);
  const change = (to: FolderPicks) => {
    setPicks(to);
    setCalendarFolders(user.id, to).catch((e) => snack(forUser(tr("更新系统日历"), e)));
  };
  // Without those gone, deleted, no longer shared with the user or out of the folder tree.
  const live = { folders: picks.folders.filter((f) => board.inTree(f)), except_folders: picks.except_folders.filter((f) => board.inTree(f)) };
  const names = !live.folders.length ? tr("未选") : folderParts(board, live).join(tr("、")) || tr("全部");
  return (
    <>
      <button className="row pick" onClick={() => setPicking(true)}>
        <div className="row-inner">
          <span className="row-name">{tr("写入的文件夹")}</span>
          <span className="row-value long">{names}</span>
          <Onward />
        </div>
      </button>
      {picking && <FolderChecks title={tr("写入的文件夹")} picks={live} onChange={change} onClose={() => setPicking(false)} />}
    </>
  );
}
