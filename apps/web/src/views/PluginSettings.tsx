// The plugins (docs/ui/settings.md#插件): the built-in ones and those installed, each turned on or off on this
// device, and a page of each for where it is on.

import type { ReactNode } from "react";
import { useLocation } from "wouter";
import type { BuiltIn } from "../api/types/BuiltIn";
import { phoneApp } from "../api/http";
import { DEV_SERVER, serves, setDevServer, useDev, useDevServer } from "../plugins/dev";
import { useView } from "../session";
import { Fold, FoldTitle } from "../ui/fold";
import { Help } from "../ui/help";
import { useGroupOpen } from "./closed-groups";
import { Action, Switch } from "../ui/controls";
import { useFeedback } from "../ui/feedback";
import { BETWEEN, tr } from "../i18n";
import { useSystemCalendar } from "./Background";
import { AddPluginPage, InstalledGroup, InstalledPage } from "./InstalledPlugins";
import { useLockSwitch } from "./Lock";
import { InstalledSettings, PanelSettings } from "./PluginPages";
import { PauseSwitch } from "./PluginsPaused";
import { type SettingsSection, addPluginUrl, settingsUrl } from "./nav";
import { onHere } from "../plugins/on-device";
import { ABOUT, type BuiltInPlugin, EnableGroup, type Own, PluginRow, Row, installedName, said } from "./plugin-switches";
import { type PluginAt, useBuiltIns } from "./settings-pages";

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

const isBuiltIn = (id: string): id is BuiltInPlugin => Object.hasOwn(ABOUT, id);

/** How one of a device's own stands here: on, unknown until read; turning it, by `dialog` where one does
 * that; `note`, why it can't be turned on here. */
interface OwnState {
  on: boolean | null;
  turn(on: boolean): void;
  dialog?: ReactNode;
  note?: string;
}

function useCalendar(): OwnState {
  const [on, turn] = useSystemCalendar();
  return { on, turn: (to) => void turn(to) };
}

export function PluginsPage() {
  const [, navigate] = useLocation();
  const { board } = useView();
  const builtIns = useBuiltIns();
  const installed = board.snapshot.plugins.some((p) => p.package);
  const [open, turn] = useGroupOpen(board.me, "plugins-built-in", !installed);
  return (
    <>
      <InstalledGroup />
      <div className="group settings">
        <Action label={tr("添加插件")} onClick={() => navigate(addPluginUrl)} />
        {installed && <PauseSwitch />}
      </div>
      <FoldTitle label={tr("内置")} open={open} count={tr("{{count}} 个", { count: builtIns.length, context: "plugins" })} onToggle={turn} />
      <Fold open={open}>
        <div className="group settings">
          {builtIns.map((p) =>
            p === "privacy_lock" ? <LockRow key={p} /> : p === "system_calendar" ? <CalendarRow key={p} /> : <PluginRow key={p} id={p} name={ABOUT[p][0]} about={ABOUT[p][1]} settings={SETTINGS[p]} />,
          )}
        </div>
      </Fold>
      <PanelSettings />
      {!phoneApp && <DevGroup />}
    </>
  );
}

/** Developer mode: a plugin's pages from `npm run dev` (docs/design/plugins/develop.md#文档模板和工具). */
function DevGroup() {
  const { board } = useView();
  const { prompt } = useFeedback();
  const address = useDevServer();
  const dev = useDev();
  const change = async () => {
    const to = await prompt({
      title: tr("开发服务器"),
      label: tr("地址"),
      value: address ?? DEV_SERVER,
      ok: tr("确定"),
      check: (s) => (/^https?:\/\/[^/\s]+$/.test(s.trim()) ? { ok: true, value: s.trim() } : { ok: false, error: tr("地址应为 http://主机:端口") }),
    });
    if (to !== null) setDevServer(to);
  };
  const served = board.snapshot.plugins.find((p) => serves(dev, p));
  const status =
    address === null || dev === undefined
      ? undefined
      : dev === "unreachable"
        ? tr("无法连接开发服务器：请在插件的文件夹中运行 npm run dev。")
        : dev === "nameless"
          ? tr("开发服务器上的 plugin.json 缺少 name。")
          : served
            ? dev.themes && "refused" in dev.themes
              ? tr("主题未通过检查，仍使用已安装的版本：{{reason}}。", { reason: dev.themes.refused })
              : tr("正在预览“{{name}}”，修改文件后将自动重新加载。", { name: installedName(served.package!.manifest) })
            : tr("未从文件安装“{{name}}”：请先用 npm run build 打包，再从文件安装。", { name: said(dev.name) });
  return (
    <>
      <div className="group settings">
        <Switch label={tr("开发者模式")} sub={tr("使用 npm run dev 实时预览自己编写的插件")} on={address !== null} onChange={(on) => setDevServer(on ? DEV_SERVER : null)} />
        {address !== null && <Action label={tr("开发服务器")} value={address} onClick={() => void change()} />}
      </div>
      <p className="group-note">
        {status && (
          <>
            {status}
            {BETWEEN}
          </>
        )}
        <Help to="plugins#dev-mode">{tr("如何使用")}</Help>
      </p>
    </>
  );
}

function OwnRow({ p, own }: { p: Own; own: OwnState }) {
  return (
    <Row id={p} name={ABOUT[p][0]} sub={own.note ?? ABOUT[p][1]} on={own.on === true} disabled={own.on === null || own.note !== undefined} onChange={own.turn}>
      {own.dialog}
    </Row>
  );
}

const LockRow = () => <OwnRow p="privacy_lock" own={useLockSwitch()} />;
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

/** A plugin's page: what it is, where it is on, and where its settings are; or the page to add one. */
export function PluginPage({ at }: { at: PluginAt }) {
  if ("settingsOf" in at) return <InstalledSettings id={at.id} />;
  const { id } = at;
  if (id === "add") return <AddPluginPage />;
  if (!isBuiltIn(id)) return <InstalledPage id={id} />;
  return id === "privacy_lock" ? <LockPluginPage /> : id === "system_calendar" ? <CalendarPluginPage /> : <BuiltInPage b={id} />;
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
      <p className="group-note">{own.note ?? tr("仅对这台设备生效")}</p>
      {own.on && settings && (
        <div className="group settings">
          <Action label={tr("设置")} onClick={() => navigate(settingsUrl(settings))} />
        </div>
      )}
      {own.dialog}
    </>
  );
}

const LockPluginPage = () => <OwnPage p="privacy_lock" own={useLockSwitch()} />;
const CalendarPluginPage = () => <OwnPage p="system_calendar" own={useCalendar()} />;

function BuiltInPage({ b }: { b: BuiltIn }) {
  const [, navigate] = useLocation();
  const { board } = useView();
  const settings = SETTINGS[b];
  return (
    <>
      <About p={b} />
      <EnableGroup id={b} />
      {settings && onHere(board, b) && (
        <div className="group settings">
          <Action label={tr("设置")} onClick={() => navigate(settingsUrl(settings))} />
        </div>
      )}
    </>
  );
}

