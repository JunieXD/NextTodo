// The pages the settings have here, their addresses and titles (docs/ui/settings.md); what is on them (Settings.tsx) is
// fetched later.

import { HardDrive, History, Info, KeyRound, LayoutGrid, LayoutPanelLeft, ListPlus, Lock, type LucideIcon, MonitorSmartphone, Palette, Server, Sparkles, Volume2 } from "lucide-react";
import type { ChannelKind } from "../api/types/ChannelKind";
import type { PluginId } from "../api/types/PluginId";
import { app, desktopOs, phoneApp } from "../api/http";
import { builtInHere } from "../builtins";
import { lockable, thisDevice } from "../devices";
import { tr } from "../i18n";
import * as local from "../local";
import { usePrivacyLock } from "../lock";
import { setsWidgets } from "../mobile";
import { useCalendarOn } from "../mobile/calendar";
import { useRunning } from "../plugins/here";
import { useBuiltIn, useSession, useView } from "../session";
import { Bell, Paperclip, Puzzle, Tag } from "../ui/icons";
import { later } from "../ui/later";
import { type SettingsSection, addPluginUrl, channelUrl, pluginSettingsUrl, pluginUrl, settingsUrl } from "./nav";
import { ABOUT, type BuiltInPlugin, installedName } from "./plugin-switches";

export const SettingsPage = later(() => import("./Settings").then((m) => m.SettingsPage));
/** Beside the title of the change log's page. */
export const LogMenu = later(() => import("./Log").then((m) => m.LogMenu));

const TITLES: Record<SettingsSection, string> = {
  account: tr("账号"),
  local: tr("本机模式"),
  log: tr("改动记录"),
  lock: tr("隐私锁"),
  appearance: tr("外观"),
  pages: tr("页面", { context: "group" }),
  lists: tr("列表和添加"),
  sounds: tr("声音和触感"),
  tags: tr("标签"),
  reminders: tr("提醒"),
  widget: tr("小组件"),
  system: tr("系统"),
  plugins: tr("插件"),
  ai: tr("AI 整理"),
  agent: tr("agent 接入"),
  server: tr("服务器"),
  about: tr("关于"),
};

const ICONS: Record<Exclude<SettingsSection, "account">, LucideIcon> = {
  local: HardDrive,
  log: History,
  lock: Lock,
  appearance: Palette,
  pages: LayoutPanelLeft,
  lists: ListPlus,
  sounds: Volume2,
  tags: Tag,
  reminders: Bell,
  widget: LayoutGrid,
  system: MonitorSmartphone,
  plugins: Puzzle,
  ai: Sparkles,
  agent: KeyRound,
  server: Server,
  about: Info,
};

/** In local mode the server is the app's, and has nothing of its own to set but the attachments. */
export const settingsTitle = (section: SettingsSection) => (section === "server" && local.inLocalMode() ? tr("附件") : TITLES[section]);

export const sectionIcon = (section: Exclude<SettingsSection, "account">) => (section === "server" && local.inLocalMode() ? Paperclip : ICONS[section]);

/** The sections here, in the home page's groups. Agents reach no phone in local mode: its server
 * listens on the phone alone, which has no command line. */
export function useSections(): SettingsSection[][] {
  const { user } = useSession();
  const { board } = useView();
  const { devices } = board.snapshot;
  const me = thisDevice(user.id);
  const inLocal = local.inLocalMode();
  const calendar = useCalendarOn();
  // On iPhones only the calendar tasks are written into, if they are, and the one to look at elsewhere.
  const system = (app !== null && app !== "ios") || calendar || builtInHere(board, "ical");
  // Under Wayland, Linux lets a window neither place itself nor stay on top (docs/desktop.md#linux).
  const widgets = setsWidgets || (app === "desktop" && desktopOs !== "Linux");
  // The privacy lock's settings while it is on here, and the user's web and desktop apps to lock
  // (docs/ui/lock.md).
  const locks = usePrivacyLock() !== null || devices?.some((d) => d.id !== me && lockable(d, user.local));
  const groups: SettingsSection[][] = [
    [inLocal ? "local" : "account", "log", ...(locks ? (["lock"] as const) : [])],
    // Widgets and the system's settings only in the apps, the web has the browser's; the calendar to look at
    // elsewhere everywhere (docs/design/ical.md).
    ["appearance", "pages", "lists", "sounds", "tags", "reminders", ...(widgets ? (["widget"] as const) : []), ...(system ? (["system"] as const) : [])],
  ];
  groups.push(["plugins", ...(builtInHere(board, "ai") ? (["ai"] as const) : []), ...(!inLocal || app === "desktop" ? (["agent"] as const) : [])]);
  // The server's own: its admin's, or in local mode the user's, who has it alone.
  if (user.is_admin || inLocal) groups.push(["server"]);
  groups.push(["about"]);
  return groups;
}

/** The ways reminders also go out by (Channels.tsx), in the order they are listed. */
export const CHANNELS: Record<ChannelKind, string> = { email: tr("邮件"), qq: "QQ", feishu: tr("飞书"), dingtalk: tr("钉钉"), wecom: tr("企业微信"), webhook: "Webhook" };
const CHANNEL_KINDS = Object.keys(CHANNELS) as ChannelKind[];

/** A plugin's page, by the plugin's id, or the page to add one; or an installed one's settings, under the
 * page of `settingsOf`, its name. With its title. */
export type PluginAt = { id: BuiltInPlugin | PluginId | "add"; title: string } | { id: PluginId; title: string; settingsOf: string };

/** Those this device has a use for: the daily summary in the apps, which notify; the system calendar in the
 * phones' apps; the privacy lock in the browser and the desktop app; reminders by email and
 * the like where there is a server. */
export function useBuiltIns(): BuiltInPlugin[] {
  const inLocal = local.inLocalMode();
  const has: Partial<Record<BuiltInPlugin, boolean>> = {
    daily_summary: app !== null,
    system_calendar: phoneApp,
    privacy_lock: app === null || app === "desktop",
    push: !inLocal,
  };
  return (Object.keys(ABOUT) as BuiltInPlugin[]).filter((p) => has[p] ?? true);
}

/** The page at `location`, if it is a plugin's here or the page to add one. */
function usePluginAt(location: string): PluginAt | null {
  const { board } = useView();
  const built = useBuiltIns().find((p) => location === pluginUrl(p));
  const set = useRunning().find((p) => p.package!.manifest.settings && location === pluginSettingsUrl(p.id));
  if (set) return { id: set.id, title: tr("设置"), settingsOf: installedName(set.package!.manifest) };
  if (built) return { id: built, title: ABOUT[built][0] };
  if (location === addPluginUrl) return { id: "add", title: tr("添加插件") };
  const p = board.snapshot.plugins.find((p) => p.package && location === pluginUrl(p.id));
  return p?.package ? { id: p.id, title: installedName(p.package.manifest) } : null;
}

/** A page of the settings: the home page, with no section; a section; a way's page in “提醒”; or a plugin's
 * page in “插件”. */
export interface SettingsAt {
  section: SettingsSection | null;
  channel: ChannelKind | null;
  plugin: PluginAt | null;
}

/** The page at `location`; undefined for one not here, such as the invites for someone not an admin. A
 * way's page where the server sends nothing, an app's own, finds so itself. */
export function useSettingsAt(location: string): SettingsAt | undefined {
  const sections = useSections().flat();
  const plugin = usePluginAt(location);
  const channel = CHANNEL_KINDS.find((k) => location === channelUrl(k)) ?? null;
  const pushed = useBuiltIn("push");
  if (channel) return pushed ? { section: "reminders", channel, plugin: null } : undefined;
  if (plugin) return { section: "plugins", channel: null, plugin };
  if (location === settingsUrl()) return { section: null, channel: null, plugin: null };
  const section = sections.find((s) => location === settingsUrl(s));
  return section && { section, channel: null, plugin: null };
}

/** The title of page `at`, and the address and title of the page above it, for going back to. */
export function settingsHead({ section, channel, plugin }: SettingsAt): { title: string; up: [string, string] | null } {
  if (channel) return { title: CHANNELS[channel], up: [settingsUrl("reminders"), settingsTitle("reminders")] };
  if (plugin) return { title: plugin.title, up: "settingsOf" in plugin ? [pluginUrl(plugin.id), plugin.settingsOf] : [settingsUrl("plugins"), settingsTitle("plugins")] };
  return section ? { title: settingsTitle(section), up: [settingsUrl(), tr("设置")] } : { title: tr("设置"), up: null };
}
