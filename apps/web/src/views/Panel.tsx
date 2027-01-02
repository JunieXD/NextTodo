// The menu bar panel and the desktop widgets share their contents (docs/desktop.md).

import { AppWindow, CalendarClock, CalendarRange, Check, ChevronDown, Pin, RefreshCw } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type ReactNode, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Redirect, useLocation } from "wouter";
import type { FolderId } from "../api/types/FolderId";
import type { Board } from "../domain/board";
import { beforeGoing, desktopWidget, hidePanel, inWidget, openMain, panelPin, widgetLabel, widgetPageKey } from "../desktop";
import { inLocalMode } from "../local";
import type { PrivacyLock } from "../lock";
import { type PagedFilter, pageCounts, pagedFilters, readyIn, takesNew, useListedBy } from "../next-filter";
import { useBuiltIn, usePrefs, useSession, useView } from "../session";
import { ends } from "../ui/ends";
import { forUser, RootContext, SafeAreaContext, Tip, useFeedback } from "../ui/feedback";
import { folderColor } from "../domain/folder-color";
import { useNow } from "../ui/hooks";
import { CalendarDays, CircleCheck, Icon, List, Puzzle, X } from "../ui/icons";
import { composing } from "../ui/keys";
import { useTapOpens } from "../ui/menu";
import { back } from "../ui/back";
import { Sheet } from "../ui/Sheet";
import { AddedBody } from "./added";
import { BatchBar, BatchHead, useBatch } from "./batch";
import { Detail } from "./Detail";
import { AgendaBody, CalendarBody, type CalendarView, useCalendarPick } from "./calendar-view";
import { useTimeGridOn } from "../prefs";
import { useSyncNow } from "./DriveSync";
import { FolderGlyph } from "./folder-look";
import { FolderBody, GroupingButton, NextBody } from "./lists";
import { FilterButton } from "./filter";
import { LockScreen } from "./Lock";
import { PluginPanels } from "./PluginPanels";
import { PageIcon, pageTitle } from "./pages";
import { CARDS_PAGE, CardPicksButton, PluginCardsBody, showOnly } from "./plugin-cards";
import { addedAt, filterAt, filterUrl, folderPageAt, folderUrl, settingsUrl, useSelection } from "./nav";
import { AddSlotContext, QuickAdd } from "./quick-add";
import { FolderName } from "./share";
import { UnsentNote } from "./status";
import { tr } from "../i18n";
import { useFolderPalette } from "../theme";
import { useDesktopLook, useDragRegion, useNameHere, useThroughHere } from "../widget";
import { DockTab } from "./dock-tab";

const PANEL_PAGE = "nexttodo.panelPage";
const PAGE = widgetLabel ? widgetPageKey(widgetLabel) : PANEL_PAGE;

export const PAGES = [
  { path: "/", name: tr("接下来"), icon: CircleCheck },
  { path: "/agenda", name: tr("日程"), icon: List },
  { path: "/calendar/week", name: tr("一周"), icon: CalendarRange, view: "week" },
  { path: "/calendar/month", name: tr("月历"), icon: CalendarDays, view: "month" },
  { path: "/calendar/time", name: tr("时间轴"), icon: CalendarClock, view: "time" },
  { path: CARDS_PAGE, name: tr("插件卡片"), icon: Puzzle },
] as const;

/** The pages of the user's filters (docs/ui/pages.md#筛选页面), which are listed after `PAGES`, and which of them is at a path. */
export function useFilterPages() {
  const pages = pagedFilters(usePrefs().filters);
  return { pages, at: (path: string): PagedFilter | undefined => pages.find((f) => f.page === filterAt(path)) };
}

/** Where the page at `path` is shown: the week's in place of the time grid's while that is off, and “接下来”
 * in place of the calendar's while the calendar plugin is off here (docs/design/plugins.md#内置插件), and of a filter's that is gone. */
function useAvailable(): (path: string) => string {
  const grid = useTimeGridOn();
  const calendar = useBuiltIn("calendar");
  const { at } = useFilterPages();
  return (path) =>
    (!calendar && (path.startsWith("/calendar") || path === "/agenda")) || (filterAt(path) && !at(path)) ? "/" : path === "/calendar/time" && !grid ? "/calendar/week" : path;
}

const close = () => {
  if (!inWidget) void hidePanel();
};

/** Older versions had one widget and stored the choice of calendar view separately. */
export function restorePage() {
  const legacy = widgetLabel === "widget-1" ? "nexttodo.widgetPage" : PAGE;
  const calendar = `${legacy}.calendarView`;
  const first = new URL(window.nexttodoFirstPage ?? "/", location.origin);
  const card = first.searchParams.get("card");
  let path = localStorage.getItem(PAGE) ?? localStorage.getItem(legacy);
  if (path === null && widgetLabel && card) showOnly(widgetLabel, card);
  path ??= first.pathname;
  if (path === "/calendar") path = localStorage.getItem(calendar) === "time" ? "/calendar/time" : "/calendar/week";
  if (legacy !== PAGE) localStorage.removeItem(legacy);
  localStorage.removeItem(calendar);
  localStorage.setItem(PAGE, path);
  history.replaceState(null, "", path);
}

/** The icon of the page at `path`, as the menu of pages has it. */
export function PanelPageIcon({ path }: { path: string }) {
  const { board } = useView();
  const available = useAvailable();
  const filter = useFilterPages().at(path);
  const p = PAGES.find((p) => p.path === available(path));
  if (p) return <Icon of={p.icon} size={18} />;
  if (filter) return <PageIcon p={filter} size={18} />;
  const folder = folderPageAt(path);
  return <FolderGlyph board={board} id={folder && board.inTree(folder) ? folder : null} />;
}

/** The folder the page at `path` shows, the root for `/folders`; `undefined` for any other page. */
function shownFolder(board: Board, path: string): FolderId | null | undefined {
  const folder = folderPageAt(path);
  return path === "/folders" ? null : folder && board.inTree(folder) ? folder : undefined;
}

/** Its name beside that icon, or in a title with none, `alone`. */
export function PanelPageName({ path, alone }: { path: string; alone?: boolean }) {
  const { board } = useView();
  const available = useAvailable();
  const filter = useFilterPages().at(path);
  const p = PAGES.find((p) => p.path === available(path));
  if (p) return p.name;
  if (filter) return alone ? filter.name : pageTitle(filter);
  const folder = shownFolder(board, path);
  return folder === undefined ? PAGES[0].name : <FolderName board={board} id={folder} alone={alone} />;
}

/** The name of the page at `path` as text, as `PanelPageName` has it but for who shared its folder. */
export function usePageTitle(): (path: string) => string {
  const { board } = useView();
  const available = useAvailable();
  const { at } = useFilterPages();
  return (path) => {
    const p = PAGES.find((p) => p.path === available(path));
    if (p) return p.name;
    const filter = at(path);
    if (filter) return filter.name;
    const folder = shownFolder(board, path);
    return folder === undefined ? PAGES[0].name : board.folderName(folder);
  };
}

/** This widget's tab in the screen's edge, on the page at `path`, how much there is on it where it lists what is to do: as the main window's
 * sidebar counts them, and in a folder what isn't done, in it and below. */
function Tab({ path }: { path: string }) {
  const { board } = useView();
  const [named, title] = [useNameHere(), usePageTitle()];
  const of = useFilterPages().at(path);
  const listed = useListedBy(board, of);
  const palette = useFolderPalette();
  const folder = shownFolder(board, path);
  const count =
    path === "/"
      ? readyIn(board, listed).length
      : of
        ? pageCounts(board, [of]).get(of.page)
        : folder === undefined
          ? undefined
          : board.within(folder).filter((t) => t.done_at === null).length;
  return <DockTab name={named ?? title(path)} count={count} color={folder ? folderColor(board, folder, palette) : null} />;
}

export function Panel() {
  const [location, navigate] = useLocation();
  const { board } = useView();
  const batch = useBatch();
  const now = useNow();
  const { selected, close: closeDetail } = useSelection();
  const root = useContext(RootContext);
  // The tasks a snackbar's 查看 shows, over the page it was on (docs/desktop.md#菜单栏小窗).
  const added = addedAt(location);
  const under = localStorage.getItem(PAGE) ?? "/";
  const gone = folderPageAt(under);
  const path = useAvailable()(added === undefined ? location : gone && !board.inTree(gone) ? "/" : under);
  const page = PAGES.find((p) => p.path === path);
  const folder = folderPageAt(path);
  const of = useFilterPages().at(path);
  const listed = useListedBy(board, of);
  const next = path === "/";
  const agenda = path === "/agenda";
  const cards = path === CARDS_PAGE;
  const view = page && "view" in page ? page.view : null;
  const pick = useCalendarPick(now, view ?? "week");
  // Where a widget's + is, its quick add bar folded.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const { tab } = useDesktopLook();
  // Not to be clicked, a widget the pointer goes through has no quick add bar.
  const through = useThroughHere();
  const drag = useDragRegion();
  const setView = (view: CalendarView) => navigate(`/calendar/${view}`);
  // Links out of the pages a panel hosts belong to the main window.
  const elsewhere = !page && path !== "/folders" && !folder && !of;
  useEffect(() => {
    if (!elsewhere) return;
    void openMain(location);
    history.back();
  }, [elsewhere, location]);
  useEffect(() => {
    if (!elsewhere) localStorage.setItem(PAGE, path);
  }, [elsewhere, path]);
  // A step back, the latest first: the details over the page, choosing, or the quick add bar a widget folds. A field
  // over the page keeps it, as the title being edited does; the quick add bar's closes the panel.
  useEscape((e) => {
    if (!(e.target as Element).closest(".sheet :is(input, textarea)") && !back("panel")) close();
  });
  const { store } = useSession();
  const { snack } = useFeedback();
  useEffect(
    () =>
      beforeGoing(async () => {
        const saved = await store.saved();
        if (!saved) snack(tr("移除失败：仍有改动尚未保存，请稍后重试"));
        return saved;
      }),
    [store, snack],
  );
  if (elsewhere) return null;
  if (added === undefined && path !== location) return <Redirect to={path} replace />;
  if (folder && !board.inTree(folder)) return <Redirect to="/" replace />;
  const adds = view || (of ? takesNew(listed) : board.editable(folder));
  const mainPath = view ? `/calendar?view=${view}&on=${pick.picked}` : agenda ? `/calendar?view=week&on=${board.now.today}` : cards ? settingsUrl("plugins") : path;
  return (
    <>
      {/* One element as the page changes under a sheet, which covers it (ui/Sheet.tsx). */}
      <div className={`panel-body${batch.on ? " choosing" : ""}`}>
        <header className="panel-head" data-tauri-drag-region={inWidget ? drag : undefined}>
          {batch.on ? (
            <BatchHead />
          ) : (
            <>
              <Pages path={path} />
              <span className="hero-actions">
                <span ref={setSlot} className="add-slot" />
                {(next || agenda || view) && <FilterButton page={next ? "next" : "calendar"} />}
                {next && <GroupingButton />}
                {cards && <CardPicksButton />}
                {inLocalMode() && <SyncNow />}
                {!inWidget && <PinButton />}
                <Tip label={tr("在主窗口打开")}>
                  <button className="icon-btn" onClick={() => void openMain(mainPath)}>
                    <Icon of={AppWindow} />
                  </button>
                </Tip>
              </span>
            </>
          )}
        </header>
        <UnsentNote />
        {!batch.on && (
          <AddSlotContext value={slot}>
            {view ? (
              <QuickAdd key="calendar" on={pick.picked} at={pick.at} writing={pick.writing} hide={through} onDay={pick.pick} />
            ) : (
              adds && <QuickAdd key={path} of={of} on={agenda ? board.now.today : undefined} folder={next || agenda || cards || of ? undefined : folder} hide={through} />
            )}
          </AddSlotContext>
        )}
        {(next || agenda || view) && (
          <div className="tray-panels">
            <PluginPanels at="tray" />
          </div>
        )}
        {/* Keyed apart from the quick add beside it, which is keyed by the page too. */}
        <div key={`page:${path}`} className="panel-scroll">
          {next || of ? (
            <NextBody now={now} of={of} />
          ) : agenda ? (
            <AgendaBody now={now} />
          ) : view ? (
            <CalendarBody now={now} view={view} onView={setView} pick={pick} compact />
          ) : cards ? (
            <PluginCardsBody />
          ) : (
            <FolderBody folder={folder} now={now} />
          )}
        </div>
        {batch.on && <BatchBar />}
      </div>
      {inWidget && tab && <Tab path={path} />}
      {/* At the root's end, as the day's list over the month is: the later over the earlier. */}
      {root &&
        added !== undefined &&
        createPortal(
          <Sheet label={tr("新添加的事项")} full onClose={() => navigate(path, { replace: true })}>
            <h2 className="group-title">{tr("新添加的事项")}</h2>
            <AddedBody change={added} now={now} />
          </Sheet>,
          root,
        )}
      {root &&
        selected &&
        board.task(selected) &&
        createPortal(
          <Sheet label={tr("事项详情")} full onClose={closeDetail}>
            <Detail id={selected} now={now} onClose={closeDetail} />
          </Sheet>,
          root,
        )}
    </>
  );
}

/** Keeps the panel open as other windows and apps take the focus, until pressed again (docs/desktop.md#置顶). */
function PinButton() {
  const { snack } = useFeedback();
  const [pinned, setPinned] = useState(false);
  useEffect(() => void panelPin.pinned().then(setPinned), []);
  const pin = () => void panelPin.pin(!pinned).then(() => setPinned(!pinned), (e: unknown) => snack(forUser(tr("置顶"), e)));
  return (
    <Tip label={tr("置顶")}>
      <button className="icon-btn" aria-pressed={pinned} onClick={pin}>
        <Icon of={Pin} />
      </button>
    </Tip>
  );
}

/** Esc, once nothing in the panel takes it, a menu or dialog, nor a field being written in with an input
 * method: what usually closes the panel. */
function useEscape(f: (e: KeyboardEvent) => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !composing(e) && f(e);
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
}

/** Syncing through a drive at once, as under the name in the main window (docs/ui.md#同步状态); held up,
 * why, with no room to write it. Stopped by itself, it opens the settings, which say why. */
function SyncNow() {
  const shown = useSyncNow();
  if (!shown) return null;
  return (
    <Tip label={shown.warn ? shown.text : tr("立即同步")}>
      <button
        className={`icon-btn${shown.busy ? " spin" : ""}${shown.warn ? " warn" : ""}`}
        onClick={() => void (shown.stopped ? openMain(settingsUrl()) : shown.sync())}
      >
        <Icon of={RefreshCw} />
      </button>
    </Tip>
  );
}

function Pages({ path }: { path: string }) {
  const { board } = useView();
  const [, navigate] = useLocation();
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  const { snack } = useFeedback();
  const available = useAvailable();
  const { pages } = useFilterPages();
  const [menu, setMenu] = useState(false);
  const named = useNameHere();
  const tap = useTapOpens(() => setMenu(true));
  const item = (to: string, icon: ReactNode, name: ReactNode, depth = 0) => (
    <DropdownMenu.Item key={to} className="menu-item" style={{ paddingLeft: 12 + depth * 16 }} onSelect={() => navigate(to)}>
      {icon}
      <span className="truncate">{name}</span>
      {path === to && (
        <span className="tick">
          <Icon of={Check} size={18} />
        </span>
      )}
    </DropdownMenu.Item>
  );
  const tree = (id: FolderId | null, depth: number): ReactNode[] => [
    item(folderUrl(id), <FolderGlyph board={board} id={id} />, <FolderName board={board} id={id} />, depth),
    ...board.subfolders(id).flatMap((f) => tree(f.id, depth + 1)),
  ];
  const theirs = board.sharedWithMe();
  const [pinned, setPinned] = useState(false);
  // Each time it opens: the main window's settings pin it too.
  useEffect(() => {
    if (widgetLabel && menu) void desktopWidget.list().then((w) => setPinned(w.pinned.includes(widgetLabel!)));
  }, [menu]);
  const pin = (on: boolean) => void desktopWidget.pin(widgetLabel!, on).catch((e: unknown) => snack(forUser(tr("置顶"), e)));
  const remove = () => {
    if (widgetLabel) void desktopWidget.remove(widgetLabel).catch((e: unknown) => snack(forUser(tr("移除桌面小组件"), e)));
  };
  return (
    <DropdownMenu.Root open={menu} onOpenChange={setMenu}>
      <DropdownMenu.Trigger className="panel-pages" {...tap.trigger}>
        <span className="truncate">{named ?? <PanelPageName path={path} alone />}</span>
        <Icon of={ChevronDown} size={18} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={root}>
        <DropdownMenu.Content className="menu panel-menu" align="start" sideOffset={4} collisionBoundary={safe} {...tap.content}>
          <div className="menu-scroll" ref={ends}>
            {PAGES.filter((p) => available(p.path) === p.path).map((p) => item(p.path, <Icon of={p.icon} />, p.name))}
            {pages.map((f) => item(filterUrl(f.page), <PageIcon p={f} size={18} />, pageTitle(f)))}
            <DropdownMenu.Separator className="menu-sep" />
            {tree(null, 0)}
            {theirs.length > 0 && (
              <>
                <DropdownMenu.Label className="menu-label">{tr("共享给我")}</DropdownMenu.Label>
                {theirs.flatMap((f) => tree(f.id, 0))}
              </>
            )}
            {widgetLabel && (
              <>
                <DropdownMenu.Separator className="menu-sep" />
                <DropdownMenu.CheckboxItem className="menu-item" checked={pinned} onCheckedChange={pin}>
                  <Icon of={Pin} />
                  {tr("置顶")}
                  <DropdownMenu.ItemIndicator className="tick">
                    <Icon of={Check} size={18} />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.Item className="menu-item danger-text" onSelect={remove}>
                  <Icon of={X} />
                  {tr("移除该小组件")}
                </DropdownMenu.Item>
              </>
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Locked (docs/design.md#隐私锁): unlocked here as in the main window, closed as the panel is. */
export function PanelLocked({ lock, password }: { lock: PrivacyLock | null; password: boolean }) {
  useEscape(close);
  return <LockScreen lock={lock} password={password} />;
}

/** Signed out, or local mode would not start: the main window is where to see to it, and a sign-in
 * there loads the panel again (main.tsx). */
export function PanelOut({ failed }: { failed?: string }) {
  useEscape(close);
  return (
    <div className="panel-out">
      {failed && <p>{failed}</p>}
      <button className="filled-btn" onClick={() => void openMain("/")}>
        {failed ? tr("打开 NextTodo") : tr("打开 NextTodo 登录")}
      </button>
    </div>
  );
}
