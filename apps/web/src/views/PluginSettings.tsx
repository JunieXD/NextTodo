// The plugins (docs/ui/settings.md#插件): the built-in ones, each turned on or off on this device, and a page
// of each for where it is on.

import { Switch as Toggle } from "radix-ui";
import type { ReactNode } from "react";
import { useLocation } from "wouter";
import type { BuiltIn } from "../api/types/BuiltIn";
import type { Enabled } from "../api/types/Enabled";
import { app } from "../api/http";
import { shownName, thisDevice, thisKind } from "../devices";
import { Rejected } from "../domain/apply";
import type { Board } from "../domain/board";
import { BUILT_INS, builtInOn, covers, turned } from "../domain/plugins";
import * as local from "../local";
import { canLock } from "../lock";
import { useSession, useView } from "../session";
import { Action, Box, Select, Switch } from "../ui/controls";
import { useFeedback } from "../ui/feedback";
import { tr } from "../i18n";
import { useSystemCalendar } from "./Background";
import { useLockSwitch } from "./Lock";
import { type SettingsSection, pluginUrl, settingsUrl } from "./nav";

/** The built-in plugins each device turns on for itself alone, kept on it (docs/design/plugins.md#内置插件). */
type Own = "system_calendar" | "privacy_lock";

/** A built-in plugin, as the 插件 page lists them. */
export type BuiltInPlugin = BuiltIn | Own;

/** Each one's name, and what it is for; in the order of the list. */
const ABOUT: Record<BuiltInPlugin, [string, string]> = {
  calendar: [tr("日历"), tr("日历页，含时间轴视图和热力图")],
  lunar: [tr("农历"), tr("显示农历日期和节气，可按农历重复")],
  holidays: [tr("节假日"), tr("标出放假和补班，可按法定工作日重复")],
  countdown: [tr("倒数日"), tr("截止时间显示为剩余天数")],
  ai: [tr("AI 整理"), tr("用 AI 添加事项、整理文件夹和识别图片")],
  daily_summary: [tr("每日汇总"), tr("每天定时通知今天截止和已逾期的事项")],
  system_calendar: [tr("写入系统日历"), tr("在系统日历中查看带截止时间的事项")],
  privacy_lock: [tr("隐私锁"), tr("闲置一段时间后锁定 NextTodo，用 PIN 解锁。仅防他人查看，不加密数据")],
  ical: [tr("日历订阅"), tr("在其他日历应用中订阅事项")],
  push: [tr("邮件和推送"), tr("通过邮件、QQ 和群机器人发送提醒")],
};

/** Where the settings of those with some are. */
const SETTINGS: Partial<Record<BuiltInPlugin, SettingsSection>> = {
  calendar: "appearance",
  holidays: "appearance",
  countdown: "appearance",
  ai: "ai",
  daily_summary: "reminders",
  system_calendar: "system",
  privacy_lock: "lock",
  ical: "system",
  push: "reminders",
};

export const pluginTitle = (p: BuiltInPlugin) => ABOUT[p][0];

/** Those this device has a use for: the daily summary in the apps, which notify; the system calendar in the
 * Android and HarmonyOS apps; the privacy lock in the browser and the desktop app; the calendar to subscribe
 * to where there is a server, or the desktop app's own in local mode; reminders by email and the like where
 * there is a server. */
export function useBuiltIns(): BuiltInPlugin[] {
  const inLocal = local.inLocalMode();
  const has: Partial<Record<BuiltInPlugin, boolean>> = {
    daily_summary: app !== null,
    system_calendar: app === "android" || app === "harmony",
    privacy_lock: app === null || app === "desktop",
    ical: !inLocal || app === "desktop",
    push: !inLocal,
  };
  return (Object.keys(ABOUT) as BuiltInPlugin[]).filter((p) => has[p] ?? true);
}

/** The plugin whose page is at `location`, if one here has it. */
export function usePluginAt(location: string): BuiltInPlugin | null {
  return useBuiltIns().find((p) => location === pluginUrl(p)) ?? null;
}

/** Turns built-in plugin `b` on where `on` says. Not in the history, and not undone. */
function useEnable() {
  const { store } = useSession();
  const { snack } = useFeedback();
  return (b: BuiltIn, on: Enabled) => {
    try {
      store.commit([{ op: "plugin.enable", plugin: b, on }]);
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      snack(e.message);
    }
  };
}

/** Turns `b` on or off on this device, as it is on the others. */
function useTurn(b: BuiltIn) {
  const { board } = useView();
  const enable = useEnable();
  return (here: boolean) => enable(b, turned(b, builtInOn(board.snapshot.plugins, b), thisDevice(board.me), thisKind, board.snapshot.devices ?? [], here));
}

/** Whether `b` is on on this device; or where the server runs it, at all. */
const onHere = (board: Board, b: BuiltIn) => {
  const on = builtInOn(board.snapshot.plugins, b);
  return BUILT_INS[b].server ? on === "all" : covers(on, thisDevice(board.me), thisKind);
};

/** How one of a device's own stands here: on, unknown until read; turning it, by `dialog` where one does
 * that; `note`, why it can't be turned on here. */
interface OwnState {
  on: boolean | null;
  turn(on: boolean): void;
  dialog?: ReactNode;
  note?: string;
}

function useLock(): OwnState {
  const { on, turn, dialog } = useLockSwitch();
  return canLock() ? { on, turn, dialog } : { on, turn, note: tr("经 HTTP 打开时无法使用隐私锁，请改用 HTTPS") };
}

function useCalendar(): OwnState {
  const [on, turn] = useSystemCalendar();
  return { on, turn: (to) => void turn(to) };
}

export function PluginsPage() {
  return (
    <>
      <h2 className="group-title">{tr("内置")}</h2>
      <div className="group settings">
        {useBuiltIns().map((p) => (p === "privacy_lock" ? <LockRow key={p} /> : p === "system_calendar" ? <CalendarRow key={p} /> : <PluginRow key={p} b={p} />))}
      </div>
    </>
  );
}

/** A plugin's row: its switch on the right, its page from anywhere else; `extra`, a line under what it is for;
 * `children`, what turning it opens. */
function Row(r: { p: BuiltInPlugin; on: boolean; disabled?: boolean; sub?: string; extra?: string; onChange(on: boolean): void; children?: ReactNode }) {
  const [, navigate] = useLocation();
  const [name, about] = ABOUT[r.p];
  return (
    <>
      <div className="row opens">
        <button className="row-open" aria-label={name} onClick={() => navigate(pluginUrl(r.p))} />
        <div className="row-inner">
          <span className="folder-main">
            <span>{name}</span>
            <span className="folder-sub full">{r.sub ?? about}</span>
            {r.extra && <span className="folder-sub full">{r.extra}</span>}
          </span>
          <Toggle.Root className="switch" aria-label={name} checked={r.on} disabled={r.disabled} onCheckedChange={r.onChange}>
            <Toggle.Thumb />
          </Toggle.Root>
        </div>
      </div>
      {r.children}
    </>
  );
}

function PluginRow({ b }: { b: BuiltIn }) {
  const { board } = useView();
  const turn = useTurn(b);
  const here = onHere(board, b);
  const me = thisDevice(board.me);
  const on = builtInOn(board.snapshot.plugins, b);
  const others = here ? [] : (board.snapshot.devices ?? []).filter((d) => d.id !== me && covers(on, d.id, d.kind));
  const extra = others.length === 1 ? tr("已在 {{device}} 上启用", { device: shownName(others[0]) }) : others.length > 1 ? tr("已在 {{count}} 台设备上启用", { count: others.length }) : undefined;
  return <Row p={b} on={here} extra={extra} onChange={turn} />;
}

function OwnRow({ p, own }: { p: Own; own: OwnState }) {
  return (
    <Row p={p} on={own.on === true} disabled={own.on === null || own.note !== undefined} sub={own.note} onChange={own.turn}>
      {own.dialog}
    </Row>
  );
}

const LockRow = () => <OwnRow p="privacy_lock" own={useLock()} />;
const CalendarRow = () => <OwnRow p="system_calendar" own={useCalendar()} />;

/** What a plugin is for, and whose. */
function About({ p }: { p: BuiltInPlugin }) {
  return (
    <p className="group-note">
      {ABOUT[p][1]}
      <br />
      {tr("NextTodo · 内置")}
    </p>
  );
}

/** A plugin's page: what it is, where it is on, and where its settings are. */
export function PluginPage({ p }: { p: BuiltInPlugin }) {
  return p === "privacy_lock" ? <LockPluginPage /> : p === "system_calendar" ? <CalendarPluginPage /> : <BuiltInPage b={p} />;
}

/** One of a device's own: turned on and off here alone. */
function OwnPage({ p, own }: { p: Own; own: OwnState }) {
  const [, navigate] = useLocation();
  const settings = SETTINGS[p];
  return (
    <>
      <About p={p} />
      <h2 className="group-title">{tr("启用")}</h2>
      <div className="group settings">
        <Switch label={tr("启用")} on={own.on === true} disabled={own.on === null || own.note !== undefined} onChange={own.turn} />
      </div>
      <p className="group-note">{own.note ?? tr("只在这台设备上开关")}</p>
      {own.on && settings && (
        <div className="group settings">
          <Action label={tr("设置")} onClick={() => navigate(settingsUrl(settings))} />
        </div>
      )}
      {own.dialog}
    </>
  );
}

const LockPluginPage = () => <OwnPage p="privacy_lock" own={useLock()} />;
const CalendarPluginPage = () => <OwnPage p="system_calendar" own={useCalendar()} />;

type Which = "all" | "phones" | "computers" | "devices" | "none";

function BuiltInPage({ b }: { b: BuiltIn }) {
  const [, navigate] = useLocation();
  const { board } = useView();
  const enable = useEnable();
  const turn = useTurn(b);
  const on = builtInOn(board.snapshot.plugins, b);
  const devices = board.snapshot.devices ?? [];
  const me = thisDevice(board.me);
  const here = onHere(board, b);
  const settings = SETTINGS[b];
  const picks = !BUILT_INS[b].server && devices.length > 1;
  const choose = (w: Which) => {
    if (w !== "devices") return enable(b, w);
    const covered = devices.filter((d) => covers(on, d.id, d.kind)).map((d) => d.id);
    enable(b, (covered.length ? covered : [me]).sort());
  };
  // Not those taken off the list since.
  const tick = (id: string) => {
    const ids = Array.isArray(on) ? on.filter((x) => devices.some((d) => d.id === x)) : [];
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    enable(b, next.length ? next.sort() : "none");
  };
  return (
    <>
      <About p={b} />
      <h2 className="group-title">{tr("启用")}</h2>
      <div className="group settings">
        {picks ? (
          <Select<Which>
            look="row"
            label={tr("启用于")}
            items={[
              ["all", tr("所有设备")],
              ["phones", tr("所有手机")],
              ["computers", tr("所有电脑")],
              ["devices", tr("指定设备")],
              ["none", tr("不启用")],
            ]}
            value={Array.isArray(on) ? "devices" : on}
            onChange={choose}
          />
        ) : (
          <Switch label={tr("启用")} on={here} onChange={turn} />
        )}
        {picks &&
          Array.isArray(on) &&
          devices.map((d) => (
            <button key={d.id} className="row" role="checkbox" aria-checked={on.includes(d.id)} onClick={() => tick(d.id)}>
              <div className="row-inner">
                <span className="folder-main">
                  <span>{d.id === me ? tr("{{device}}（本机）", { device: shownName(d) }) : shownName(d)}</span>
                  <span className="folder-sub">{d.kind === "phone" ? tr("手机") : tr("电脑")}</span>
                </span>
                <Box checked={on.includes(d.id)} />
              </div>
            </button>
          ))}
      </div>
      {settings && here && (
        <div className="group settings">
          <Action label={tr("设置")} onClick={() => navigate(settingsUrl(settings))} />
        </div>
      )}
    </>
  );
}
