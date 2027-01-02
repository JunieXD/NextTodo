// The signed-in app: the layout for the screen size, the desktop app's panel, or Android's quick add
// card; and what the session reports.

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocalRunner } from "../ai";
import { aiTap, tellEnded, undoes } from "../ai-notices";
import { Redirect, useLocation, useSearchParams } from "wouter";
import { app, beside, inCard, phoneApp, webLocal } from "../api/http";
import { windowless } from "../capacitor";
import { inLocalMode } from "../local";
import { fetchServerSettings } from "../attach";
import type { FolderId } from "../api/types/FolderId";
import type { LogEntry } from "../api/types/LogEntry";
import type { PluginId } from "../api/types/PluginId";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import { keptByUndo } from "../domain/apply/undo";
import type { Board } from "../domain/board";
import { same } from "../domain/data";
import { startLabel } from "../domain/dates";
import { toldHere } from "../calls";
import { callsLeft, ended, endedSaid, handedOver, restSaid } from "../domain/calls";
import { AI_ACTOR } from "../domain/jobs";
import { useRunCalls } from "./calls";
import { inPanel } from "../desktop";
import { takeUnlockedBy } from "../devices";
import { SessionContext, useSession, useUndo, useView } from "../session";
import type { Session } from "../signed-in";
import { forUser, useFeedback } from "../ui/feedback";
import { useInSight, useWide } from "../ui/hooks";
import { Root } from "../ui/Root";
import { followPrefs, systemLanguageHere, zoneHere } from "../prefs";
import { keepTap, noticeTap } from "../plugins/here";
import { useDev } from "../plugins/dev";
import { useKept } from "../kept";
import { supports } from "../plugins/on-device";
import { shortcutAsked } from "../plugins/shortcuts";
import { KeptPluginTheme } from "../plugins/theme";
import { SwipedMenus } from "../plugins/shown";
import { told, untold } from "../plugins/waiting";
import { olderThanApp, useServerVersions } from "../server-update";
import { AUTO_UPDATE, EVERY_MS, check, install, newer, restart, useDownload, usePending } from "../updates";
import { BatchProvider } from "./batch";
import { Card } from "./Card";
import { WhatsNew } from "./Changelog";
import { Desktop } from "./Desktop";
import { UPDATE_ACTOR, actorName } from "./detail-text";
import { installedName } from "./plugin-switches";
import { MarksProvider, useMarking } from "./marks";
import { Unlocked } from "./unlocked";
import { swipedMenu } from "./rows";
import { Panel } from "./Panel";
import { Phone } from "./Phone";
import { PluginMenu, menuPicked } from "./plugin-menus";
import { PluginShortcut, ShortcutMenu } from "./plugin-shortcuts";
import { SaveBack } from "./save-back";
import { ClipboardOffers, offersClipboard } from "./clipboard-offers";
import { OfferedFolders } from "./folder-file";
import { GivenBack, useGiveBack, written } from "./give-back";
import { ADD_PLUGIN_LINK, addPluginUrl, byItem, pluginStart, pluginUrl, reportUrl, settingsUrl, useSelection } from "./nav";
import { Tidied } from "./suggestions";
import { WebBanners } from "./WebLocal";
import { PluginsPaused } from "./PluginsPaused";
import { Recording } from "./Recording";
import { useUpdateNextTodo } from "./About";
import { Banners } from "../ui/banners";
import { afterSignOut } from "./accounts";
import { tr } from "../i18n";
import { CardCalls } from "./CardCalls";
import { PluginBackgrounds } from "./PluginBackgrounds";
import { OpenHome, useGoingHome } from "./pages";

export function Main({ session, onSignedOut }: { session: Session; onSignedOut(notice?: string): void }) {
  const wide = useWide();
  // Opened from outside the app: quick add from the widget or the panel opening (`?add`); a task from
  // the widget or a reminder, on the page of what to do next, or from the panel, on the page it shows
  // (`?open=<task>`); a plugin's menu item picked there (`?menu=`), or its shortcut (`?shortcut=`); the calendar on a day from a widget or the panel
  // (`?view=`). Dialogs make way.
  const [params] = useSearchParams();
  const [location, navigate] = useLocation();
  const open = params.get("open");
  const outside = !!open || params.has("add") || params.has("menu") || params.has("shortcut") || (location === "/calendar" && params.has("view"));
  useEffect(() => followPrefs(session), [session]);
  // A plugin's notification tapped: kept for its background, the page it opened left as it is, on the item it did.
  const search = params.toString();
  useEffect(() => {
    const params = new URLSearchParams(search);
    const tap = noticeTap(params);
    if (!tap) return;
    keepTap(session.store.getView().board, session.user.id, tap);
    navigate(byItem(location, params.get("item")), { replace: true });
  }, [search, location, navigate, session]);
  const signOut = async () => {
    await session.signOut();
    await afterSignOut(onSignedOut);
  };
  const className = inPanel ? "app phone panel" : inCard ? `app phone card${params.has("shortcut") ? " bare" : ""}` : wide ? "app desk" : "app phone";
  // A link to install a plugin opens the page plugins are added on (docs/ui/settings.md#插件).
  if (location === ADD_PLUGIN_LINK) return <Redirect to={`${addPluginUrl}?${params}`} replace />;
  // A plugin's card tapped on a widget opens the plugin, as one tapped on a page does (`?plugin=<id>`), or a button of it a page
  // of the plugin's (`&page=<id>&item=<item>`).
  const plugin = params.get("plugin");
  if (plugin && !params.has("shortcut")) return <Redirect to={pluginStart(session.store.getView().board, plugin, { page: params.get("page"), item: params.get("item") })} replace />;
  return (
    <SessionContext value={session}>
      <SwipedMenus value={swipedMenu}>
        <MarksProvider>
          <Root className={className} outside={outside}>
            <Banners>
              {webLocal && <WebBanners />}
              <PluginsPaused />
              <Recording />
            </Banners>
            {inPanel || beside ? <KeptPluginTheme /> : <PreviewedPluginTheme />}
            {!inPanel && !inCard && <PluginBackgrounds />}
            {app === "android" && !inCard && <CardCalls />}
            <Events onSignedOut={onSignedOut} />
            <GivenBack outside={outside} />
            {/* The main window's, done once; the card hands AI jobs over itself. */}
            {!inPanel && !beside && (
              <>
                <OpenHome />
                <ShortcutMenu />
                <LocalRunner />
                <Tidied />
                <Updates />
                {app === "desktop" && <SaveBack />}
                {offersClipboard && <ClipboardOffers />}
                <OfferedFolders outside={outside} />
                <WhatsNew outside={outside} />
                <Waiting />
                {(session.user.is_admin || app) && !inLocalMode() && <ServerVersions admin={session.user.is_admin} computer={session.user.local} />}
              </>
            )}
            <BatchProvider>
              {inPanel ? <Panel /> : inCard ? <Card /> : windowless ? null : wide ? <Desktop onSignOut={signOut} /> : <Phone onSignOut={signOut} />}
              <Unlocked />
            </BatchProvider>
          </Root>
        </MarksProvider>
      </SwipedMenus>
    </SessionContext>
  );
}

/** The main window's: in developer mode, the theme picked as the dev server has it (docs/design/plugins/develop.md#文档模板和工具). */
function PreviewedPluginTheme() {
  return <KeptPluginTheme dev={useDev()} />;
}

/** How long ago an agent's change may be to still be announced when it arrives. */
const RECENT_MS = 2 * 60_000;

/** Tells the user about changes the server turned down, changes their agents and the plugins' daily check
 * made, and changes others made that concern them; and notices when the session has ended elsewhere. */
function Events({ onSignedOut }: { onSignedOut(notice?: string): void }) {
  const session = useSession();
  const { snack } = useFeedback();
  const giveBack = useGiveBack();
  // Shown again, unlocked from another of the user's devices: by which.
  useEffect(() => {
    const by = takeUnlockedBy();
    if (by) snack(tr("已在 {{device}} 上解锁", { device: by }));
  }, [snack]);
  const undo = useUndo();
  const run = useRunCalls();
  const marking = useMarking();
  // As the page is when a snackbar's 查看 is clicked, which may be another than when it showed.
  const { select: selectNow } = useSelection();
  const select = useRef(selectNow);
  useEffect(() => {
    select.current = selectNow;
  });
  const [location, navigate] = useLocation();
  const updateNextTodo = useUpdateNextTodo();
  // What the address opens, on the page it is on: there till the main window goes home from `/`.
  const [params] = useSearchParams();
  const search = params.toString();
  const going = useGoingHome(location);
  // AI organizing's notification tapped: the page shows what it added, or plugins did, with the snackbar to undo that; its 撤销
  // undoes it.
  const tappedAi = useEffectEvent(() => {
    const t = aiTap(session.user.id, new URLSearchParams(search));
    if (!t) return;
    const change = undoes(t.notice);
    if (change && t.action === "undo") undo(change);
    else if (change) snack({ text: t.notice.added ? t.notice.title : tr("{{title}}：{{body}}", { title: t.notice.title, body: t.notice.body }), action: tr("撤销"), onAction: () => undo(change), news: true });
    navigate(location, { replace: true });
  });
  useEffect(() => {
    if (!going) tappedAi();
  }, [search, going]);
  // A task, on top of the page without details, which closing them goes back to: there may be no page before. And a plugin's
  // menu item picked on it, or on the folder.
  const open = params.get("open");
  const picks = params.has("menu");
  const picked = going ? null : menuPicked(location, params);
  const [menu, setMenu] = useState(picked);
  if (picked && !same(picked, menu)) setMenu(picked);
  // A plugin's shortcut, over the page: Android's card is one itself.
  const asked = going || inCard ? null : shortcutAsked(params);
  const [shortcut, setShortcut] = useState(asked);
  if (asked && !same(asked, shortcut)) setShortcut(asked);
  useEffect(() => {
    if (!(open || picks || asked) || going) return;
    navigate(location, { replace: true });
    if (open) navigate(`${location}?t=${open}`, { state: { sheet: true } });
  }, [open, picks, asked, going, location, navigate]);
  useEffect(() => {
    session.listen({
      signedOut: () => onSignedOut(tr("登录已失效，请重新登录")),
      rejected: (m, e, unshared) => {
        // This device's entry on the list, kept up by the app itself, and a reminder handled here, which the other
        // devices don't follow on an older server: the user did nothing to be told about. One asked for is.
        if (m.ops.every((op) => op.op === "device.set" || (op.op === "reminder.handle" && !op.asked))) return;
        const old = !unshared && e.code === "invalid" && olderThanApp();
        const mine = old && session.user.is_admin && !session.user.local;
        const why = unshared
          ? tr("“{{folder}}”已不再共享，这些改动未保存", { folder: unshared })
          : !old
            ? tr("保存失败：{{message}}", { message: e.message })
            : session.user.local
              ? tr("主机上的 NextTodo 版本较旧，无法保存，请更新主机上的 NextTodo")
              : mine
                ? tr("服务器版本较旧，无法保存，请先升级服务器")
                : tr("服务器版本较旧，无法保存，请联系管理员升级服务器");
        // Written offline, or as what it is of was deleted elsewhere: it is nowhere else.
        const text = written(m);
        if (text) giveBack({ title: tr("内容未能保存"), why, text });
        else snack({ text: why, ...(mine && { action: tr("查看"), onAction: () => navigate(settingsUrl("server")) }) });
      },
      unsaved: () => snack(tr("无法保存到本机，关闭页面前请保持联网")),
      told: (text) => snack(text),
      appFailed: (e) => snack(forUser(phoneApp ? tr("更新提醒和小组件") : tr("更新提醒"), e)),
      arrived(entries) {
        const board = session.store.getView().board;
        // Not a job starting or failing: its row shows that; nor settings, which show as they are; nor what undoing
        // leaves as it is: the devices the privacy lock locks from elsewhere, which say so themselves, and what plugins
        // have and keep, which shows so.
        const told = (e: LogEntry) => e.effects.some((x) => !(keptByUndo(x) || (x.kind === "ai_job" && x.before && x.after) || x.kind === "prefs" || x.kind === "next_order"));
        const recent = entries.filter((e) => e.created_at > Date.now() - RECENT_MS).reverse();
        // How AI organizing asked for here went, from the windows that hand the device its notifications, not the
        // computer's panels: in one, out of sight. Android's pages beside the app's show nothing of what arrives.
        const reports = inPanel ? [] : tellEnded(session.user.id, recent, beside || document.visibilityState !== "visible" || !document.hasFocus());
        if (beside) return;
        const report = reports.at(-1);
        if (report) return snack({ text: report.state === "ready" ? tr("AI 总结已生成") : tr("AI 总结失败"), action: tr("查看"), onAction: () => navigate(reportUrl(report)), news: true });
        const plugins = recent.map((e) => (e.user === board.me && e.actor === UPDATE_ACTOR ? updated(e, board) : null));
        // The latest worth telling.
        for (const [i, e] of recent.entries()) {
          if (e.user === board.me) {
            // Of the plugins', one this device can't run first: it drops out of sight.
            const plugin = plugins[i] && (plugins.find((p) => p?.first) ?? plugins[i]);
            if (plugin?.nextTodo) return snack({ text: plugin.text, action: tr("更新 NextTodo"), onAction: updateNextTodo, news: true, first: true });
            if (plugin) return snack({ text: plugin.text, action: tr("查看"), onAction: () => navigate(pluginUrl(plugin.id)), news: true });
            // What a plugin did for AI, told of as that ends; by the page that had it done, if it was this one.
            if (e.plugin && e.actor === AI_ACTOR) continue;
            const calls = ended(e);
            if (calls) {
              if (toldHere(calls.job.id) || (!calls.done.length && !calls.failed)) continue;
              return snack({ text: endedSaid(calls), ...(calls.undoes && { action: tr("撤销"), onAction: () => undo(e.id) }), news: true });
            }
            // What plugins are to do of a text, and nothing added: to be had done from here, one alone.
            const asks = handedOver(e);
            if (asks && !asks.added) {
              // Being done already, that is told of as it ends.
              if (asks.job.state !== "ready") continue;
              const calls = callsLeft(asks.job);
              const [one] = calls;
              if (!one) return snack({ text: tr("插件无法处理：{{what}}", { what: asks.job.plugins!.cannot![0] }), news: true });
              if (calls.length > 1) return snack({ text: tr("AI 整理完成，{{count}} 个插件动作待确认", { count: calls.length }), action: tr("查看"), onAction: () => navigate("/"), news: true });
              return snack({ text: tr("AI 整理完成，待确认：{{what}}", { what: one.summary }), action: tr("执行"), onAction: () => void run(asks.job, [one]), news: true });
            }
            const via = through(e, board);
            if (via === null || !told(e)) continue;
            // What was added: the one task, or the page listing them.
            const added = e.effects.flatMap((x) => (x.kind === "task" && !x.before && x.after ? [x.after.id] : []));
            return snack({ text: describe(e, via, board), action: tr("撤销"), onAction: () => undo(e.id), news: true, more: marking.viewingAdded(e.id, added) });
          }
          const notice = concerning(e, board);
          if (notice) return snack({ text: notice.text, action: tr("查看"), onAction: () => (notice.open ? select.current(notice.open) : navigate("/")), news: true });
        }
      },
    });
  });
  useEffect(() => {
    void session.check();
    void fetchServerSettings();
    // As the app opens and comes back to the front, the last one in use.
    const here = () => {
      systemLanguageHere(session);
      zoneHere(session);
    };
    here();
    const back = () => {
      if (!document.hidden) here();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [session]);
  return (
    <>
      {menu && <PluginMenu key={JSON.stringify(menu)} {...menu} onClose={() => setMenu(null)} />}
      {shortcut && <PluginShortcut key={JSON.stringify(shortcut)} of={shortcut} onClose={() => setShortcut(null)} />}
    </>
  );
}

/** Has AI organize, with what is set up on this device (ai.ts). */
function LocalRunner() {
  const session = useSession();
  const { snack } = useFeedback();
  useLocalRunner(session.store, session.user.id, (_, e) => snack(forUser(tr("开始 AI 整理"), e)));
  return null;
}

/** Looks for updates when the app opens, comes back to the front, and while it runs, unless turned off, and
 * tells the user once about one waiting. */
function Updates() {
  const [auto] = useKept(AUTO_UPDATE);
  const { snack } = useFeedback();
  const [, navigate] = useLocation();
  const pending = usePending();
  const download = useDownload();
  const { local } = useSession().user;
  const server = useServerVersions()?.server ?? null;
  useEffect(() => {
    if (auto === "off") return;
    const shown = () => document.visibilityState === "visible" && void check({ local, server });
    void check({ local, server });
    document.addEventListener("visibilitychange", shown);
    // The desktop app may stay open, or in the menu bar or tray, for days.
    const timer = setInterval(() => void check({ local, server }), EVERY_MS);
    return () => {
      document.removeEventListener("visibilitychange", shown);
      clearInterval(timer);
    };
  }, [auto, local, server]);
  useEffect(() => {
    if (pending?.kind === "apk") {
      const downloading = () => snack({ text: tr("正在下载 {{version}}…", { version: pending.version }), action: tr("查看"), onAction: () => navigate(settingsUrl("about")), news: true });
      snack({ text: tr("NextTodo {{version}} 可供安装", { version: pending.version }), action: tr("安装"), onAction: () => (downloading(), void install(pending, snack)), news: true });
    }
    if (pending?.kind === "restart") snack({ text: tr("新版本已准备好，重启后生效"), action: tr("重启"), onAction: () => void restart(snack), news: true });
    if (pending?.kind === "sidestore") snack({ text: tr("NextTodo {{version}} 已发布，请在 iloader 或 SideStore 中更新", { version: pending.version }), news: true });
    if (pending?.kind === "sideload") snack({ text: tr("NextTodo {{version}} 已发布，请用侧载工具重新安装", { version: pending.version }), news: true });
  }, [pending, snack, navigate]);
  // In a browser: it loads once downloaded, which would otherwise come out of the blue; nor is the user
  // left waiting for that when the download fails.
  useEffect(() => {
    if (download === "downloading") snack({ text: tr("正在下载新版本，完成后自动刷新"), news: true });
    if (download === "failed") snack({ text: tr("新版本未下载完成，稍后自动重试"), news: true });
  }, [download, snack]);
  return null;
}

/** The latest version told about for each server, and the server's own version told to be older than
 * the app, after these prefixes and the server's address. */
const SERVER_TOLD = "nexttodo.serverUpdateTold:";
const OLDER_TOLD = "nexttodo.olderServerTold:";

/** As the app hears the server's version (`watchServer`): for its admin, beside the latest release,
 * telling once about each newer (docs/design.md#部署); for others, in an app, telling once of each
 * server version older than the app, which may turn down what the app sends (docs/design/updates.md),
 * and so of the computer connected to (docs/local/lan.md). */
function ServerVersions({ admin, computer }: { admin: boolean; computer: boolean }) {
  const { snack } = useFeedback();
  const [, navigate] = useLocation();
  const versions = useServerVersions();
  useEffect(() => {
    if (!versions) return;
    const tell = (key: string, version: string, text: string) => {
      if (localStorage.getItem(key + versions.of) === version) return;
      localStorage.setItem(key + versions.of, version);
      snack(admin ? { text, action: tr("查看"), onAction: () => navigate(settingsUrl("server")), news: true } : { text, news: true });
    };
    const latest = versions.latest;
    if (admin && latest && newer(latest, versions.server)) tell(SERVER_TOLD, latest, tr("服务器可升级到 {{latest}}", { latest }));
    const older = computer
      ? tr("主机上的 NextTodo 比这台设备旧，部分改动可能无法保存，请更新主机上的 NextTodo")
      : tr("服务器的版本比 App 旧，部分改动可能无法保存，请联系管理员升级服务器");
    if (!admin && newer(import.meta.env.WEB_VERSION, versions.server)) tell(OLDER_TOLD, versions.server, older);
  }, [versions, admin, computer, snack, navigate]);
  return null;
}

/** What someone else did that concerns the user, which their other changes don't (docs/design/sharing.md):
 * assigning them a task, or completing tasks that leave some of the user's ready; and the task to
 * open, when it is one. */
function concerning(entry: LogEntry, board: Board): { text: string; open: TaskId | null } | null {
  const via = through(entry, board);
  const who = via ? tr("{{v1}} 的 {{actor}}", { v1: board.name(entry.user), actor: actorName(via) }) : board.name(entry.user);
  const changed = entry.effects.flatMap((x) => (x.kind === "task" && x.after ? [{ before: x.before, after: x.after }] : []));
  /** `“装灯具”`, or ` 3 项`; in English, after a space either way. */
  const which = (tasks: Task[]) => (tasks.length > 1 ? tr(" {{count}} 项", { count: tasks.length }) : tr("“{{title}}”", { title: tasks[0].title }));
  const open = (tasks: Task[]) => (tasks.length > 1 ? null : tasks[0].id);
  const assigned = changed.filter(({ before, after }) => after.assignees.includes(board.me) && !before?.assignees.includes(board.me)).map((c) => c.after);
  if (assigned.length) return { text: tr("{{who}} 将{{tasks}}指派给我", { who, tasks: which(assigned) }), open: open(assigned) };
  // Done, or a repeating task done this time, and so no longer holding up what follows.
  const done = changed
    .filter(({ before, after }) => before && board.holdsUp(before) && !board.holdsUp(after) && (after.done_at !== null || after.completions?.count !== before.completions?.count))
    .map((c) => c.after);
  const ready = new Map(
    done
      .flatMap((t) => board.after(t))
      .filter((t) => board.mine(t) && board.status(t) === "ready" && board.shows(t.folder_id, "next"))
      .map((t) => [t.id, t]),
  );
  const unlocked = [...ready.values()];
  if (!unlocked.length) return null;
  const said = { who, tasks: which(done), unlocked: which(unlocked) };
  const text = done.every((t) => t.dropped) ? tr("{{who}} 放弃了{{tasks}}，解锁了{{unlocked}}", said) : tr("{{who}} 完成了{{tasks}}，解锁了{{unlocked}}", said);
  return { text, open: open(unlocked) };
}

/** What the daily check for plugins' updates did to one, as it tells (docs/ui/settings.md#插件), while it still holds:
 * another device may have gone back or removed it since. It turned it off as the blocklist has it, or put a newer
 * version in place; one asking for more waits, told of by `Waiting`. `first` when this device can't run the version
 * put in place, told before the others; `nextTodo` when the button updates NextTodo. */
function updated(entry: LogEntry, board: Board): { text: string; id: PluginId; first?: boolean; nextTodo?: boolean } | null {
  // As it was before and is after: the check may turn it off, then put a newer version in place.
  const changed = entry.effects.flatMap((x) => (x.kind === "plugin" && x.before?.package && x.after?.package ? [{ was: x.before.package, k: x.after.package, id: x.after.id }] : []));
  if (!changed.length) return null;
  const { was } = changed[0];
  const { k, id } = changed[changed.length - 1];
  const plugin = board.snapshot.plugins.find((p) => p.id === id);
  const now = plugin?.package;
  const name = installedName(k.manifest);
  if (k.blocked && !was.blocked && now?.file === k.file && now.blocked) return { text: tr("“{{name}}”在停用名单上，已停用", { name }), id };
  if (k.manifest.version !== was.manifest.version) {
    if (now?.file !== k.file) return null;
    const version = k.manifest.version;
    const first = !supports(k.manifest.api);
    // Off as the blocklist has the version before, now or earlier: the new one stays off till turned on.
    if (plugin?.on === "none" && (was.blocked || changed.some((c) => c.k.blocked))) return { text: tr("“{{name}}”的旧版本在停用名单上，已停用；已更新到 {{version}}，可重新启用", { name, version }), id, first };
    if (first) return { text: tr("“{{name}}”已更新到 {{version}}，这台设备要先更新 NextTodo 才能用", { name, version }), id, first, nextTodo: true };
    return { text: tr("“{{name}}”已更新到 {{version}}", { name, version }), id };
  }
  return null;
}

/** The plugins' versions waiting for the user to agree to, told of once each on this device, as the app opens or one
 * comes (docs/ui/settings.md#插件): otherwise they were heard of only where the app was open as the daily check found
 * them. Told where the user sees it, kept as told once the snackbar is drawn: not when other news, of a version this
 * device can't run or one of the server, say, takes its place first. */
function Waiting() {
  const { board } = useView();
  const { snack } = useFeedback();
  const inSight = useInSight();
  const [, navigate] = useLocation();
  const plugins = board.snapshot.plugins;
  useEffect(() => {
    if (!inSight) return;
    const waiting = plugins.flatMap((p) => (p.package?.pending ? [{ id: p.id, name: installedName(p.package.manifest), version: p.package.pending.manifest.version }] : []));
    const fresh = untold(board.me, waiting.map((w) => `${w.id}@${w.version}`));
    const onShown = () => told(board.me, fresh);
    if (fresh.length > 1) snack({ text: tr("{{count}} 个插件有新版本，须确认后更新", { count: fresh.length }), action: tr("查看"), onAction: () => navigate(settingsUrl("plugins")), news: true, onShown });
    const one = fresh.length === 1 && waiting.find((w) => fresh[0] === `${w.id}@${w.version}`);
    if (one) snack({ text: tr("“{{name}}”有新版本 {{version}}，须确认后更新", one), action: tr("查看"), onAction: () => navigate(pluginUrl(one.id)), news: true, onShown });
  }, [plugins, board.me, inSight, snack, navigate]);
  return null;
}

/** `在“求职”中`, `在“求职”、“面试”中`, `在“求职”等 3 个文件夹中`: where tasks were added (docs/ui.md#交互细节). */
function addedIn(board: Board, folders: (FolderId | null)[]): string {
  const name = (f: FolderId | null) => (f ? (board.folder(f)?.name ?? tr("文件夹", { context: "single" })) : board.folderName(null));
  if (folders.length > 2) return tr("在“{{v1}}”等 {{count}} 个文件夹中", { v1: name(folders[0]), count: folders.length });
  return tr("在{{v1}}中", { v1: folders.map((f) => `“${name(f)}”`).join(tr("、")) });
}

/** What a change was made through, as History says it: the token, or the plugin, `插件“番茄钟”`, named as
 * the user's own of the same ID is, else by the ID; running its action for an agent, `插件“番茄钟”（Claude Code）`. */
function through(entry: LogEntry, board: Board): string | null {
  if (!entry.plugin) return entry.actor;
  const k = board.snapshot.plugins.find((p) => p.id === entry.plugin)?.package;
  const plugin = tr("插件“{{name}}”", { name: k ? installedName(k.manifest) : entry.plugin });
  return entry.actor ? tr("{{plugin}}（{{agent}}）", { plugin, agent: actorName(entry.actor) }) : plugin;
}

/** `Claude Code 在“求职”中添加了 4 项`, of a change the user made `through`. */
function describe(entry: LogEntry, through: string, board: Board): string {
  const actor = actorName(through);
  const tasks = entry.effects.filter((e) => e.kind === "task");
  const created = tasks.filter((e) => !e.before).map((e) => e.after!);
  const folders = [...new Set(created.map((t) => t.folder_id))];
  if (through === AI_ACTOR && created.length) {
    // Said only when some went elsewhere than the job's folder (docs/ai.md#整理请求).
    const job = entry.effects.find((e) => e.kind === "ai_job")?.before;
    const where = folders.length === 1 && folders[0] === job?.folder_id ? "" : addedIn(board, folders);
    // One with a start to come stays out of 接下来 and looks never added: say when it shows.
    const later = created.filter((t) => board.notStarted(t));
    const [t] = later;
    const asks = handedOver(entry);
    const rest = asks ? restSaid(asks.job) : "";
    if (created.length === 1 && t) return tr("AI 整理完成，已{{where}}添加“{{title}}”，{{v1}}", { where, title: t.title, v1: startLabel(t.start!, t.start_time, new Date()) }) + rest;
    return tr("AI 整理完成，已{{where}}添加 {{count}} 项{{v1}}", { where, count: created.length, v1: later.length ? tr("，其中 {{count}} 项未到可做时间", { count: later.length }) : "" }) + rest;
  }
  if (created.length && created.length === tasks.length) return tr("{{actor}} {{where}}添加了 {{count}} 项", { actor, where: addedIn(board, folders), count: created.length });
  const ended = tasks.filter((e) => e.before && e.after && e.before.done_at === null && e.after.done_at !== null);
  const [dropped, done] = [ended.filter((e) => e.after!.dropped), ended.filter((e) => !e.after!.dropped)];
  if (done.length && done.length === tasks.length) return tr("{{actor}} 完成了 {{count}} 项", { actor, count: done.length });
  if (dropped.length && dropped.length === tasks.length) return tr("{{actor}} 放弃了 {{count}} 项", { actor, count: dropped.length });
  const deleted = tasks.filter((e) => !e.after);
  if (deleted.length && deleted.length === tasks.length) return tr("{{actor}} 删除了 {{count}} 项", { actor, count: deleted.length });
  return tr("{{actor}} 进行了 {{count}} 处改动", { actor, count: entry.effects.length });
}
