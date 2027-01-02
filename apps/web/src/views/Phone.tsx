// The phone layout: one page at a time with a tab bar, the sidebar sliding in over it, details in a bottom sheet.

import { PanelLeft } from "lucide-react";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Redirect, useLocation, useSearchParams } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import type { FolderId } from "../api/types/FolderId";
import type { Board } from "../domain/board";
import { formatToday, isoDate } from "../domain/dates";
import { anew } from "../opened";
import { useBuiltIn, useView } from "../session";
import { useBack } from "../ui/back";
import { useKeyboardUp } from "../ui/keyboard";
import { RootContext, Tip } from "../ui/feedback";
import { useNow } from "../ui/hooks";
import { Back as BackIcon, Icon, Search } from "../ui/icons";
import { lens } from "../ui/lens";
import { still } from "../ui/motion";
import { HeaderArt } from "../ui/theme-art";
import { Drawer, type Drawing } from "../ui/Drawer";
import { Sheet } from "../ui/Sheet";
import { type Sideways, useSideways } from "../ui/swipe";
import { app, desktopOs } from "../api/http";
import { NextTodo } from "../native";
import { BackgroundTip } from "./Background";
import { BatchBar, BatchButton, BatchHead, useBatch } from "./batch";
import { CalendarBody, type CalendarPick, type CalendarView, useCalendarPick, useCalendarView } from "./calendar-view";
import { Detail } from "./Detail";
import { ArchivedNote } from "./archived";
import { FolderMenu } from "./FolderMenu";
import { FolderGlyph, styled } from "./folder-look";
import { SharedWith, sharer } from "./share";
import { DoneViewSeg, RecapBody, useDoneView } from "./done-view";
import { DoneBody, FolderBody, FolderGraph, FolderViewSeg, NextBody, NextMenu, SearchResults, doneItem, useShownView } from "./lists";
import { EditFilterButton, FilterButton, FilterNote } from "./filter";
import { QuickAdd } from "./quick-add";
import { type PagedFilter, pageLine, readyIn, takesNew, useFilter, useListedBy, waitingIn } from "../next-filter";
import { addedAt, attachmentsAt, byItem, folderPageAt, folderUrl, searchUrl, settingsUrl, useRevealRequest, useSelection } from "./nav";
import { LogMenu, type SettingsAt, SettingsPage, settingsHead, useSettingsAt } from "./settings-pages";
import { UnsentNote } from "./status";
import { SyncLine } from "./DriveSync";
import * as local from "../local";
import { tr } from "../i18n";
import { PluginPageBody, PluginSettingsButton, PluginViewBody, usePluginPageAt } from "./PluginPages";
import { MoreTab } from "./MoreGrid";
import { MORE, keyAt } from "./page-order";
import { NextGone, type Page, PageIcon, isPage, pageKey, pageTitle, pageUrl, useFilterPageAt, useHome, useTabPages } from "./pages";
import { keepPlace, type Place, PlacesContext } from "../ui/places";
import { type Levels, levelNames } from "../plugins/shown";
import { said } from "./plugin-switches";
import { FolderDescription } from "./folder-description";
import { type AttachmentKind, AttachmentsBody, KindSeg } from "./folder-attachments";
import { AddedBody } from "./added";
import { Sidebar } from "./Sidebar";

/** Opens the sidebar, from a first page's title row, or by a finger drawing it out over the page. */
const Side = createContext<{ open(): void; draw: Sideways }>(null!);

/** Whether a finger going sideways on `at` in `page` is for that: a field, the graph, a control dragged that way, or what scrolls. */
function keepsSideways(at: Element, page: Element) {
  for (let e: Element | null = at; e && e !== page; e = e.parentElement) {
    if (e.matches("input, textarea, .graph-wrap, .seg")) return true;
    const { touchAction, overflowX } = getComputedStyle(e);
    if (touchAction === "none" || (e.scrollWidth > e.clientWidth && /auto|scroll/.test(overflowX))) return true;
  }
  return false;
}

/** Whether the page shown was opened from the sidebar: a first page then, however deep it is. */
const FromSide = createContext(false);

/** The page above one, and what it is called: where the top bar's way back and Android's back button go. */
type Up = { to: string; label: string };

export function Phone({ onSignOut }: { onSignOut(): void }) {
  const [location, navigate] = useLocation();
  const { board } = useView();
  const { selected, close } = useSelection();
  const batch = useBatch();
  const now = useNow();
  const keyboard = useKeyboardUp();
  const [searching, setSearching] = useState(false);
  const folder = folderPageAt(location);
  const listing = attachmentsAt(location);
  const attaching = useBuiltIn("attachments");
  const settings = useSettingsAt(location);
  const calendar = useBuiltIn("calendar");
  const next = useBuiltIn("next");
  const pages = useTabPages();
  const home = useHome();
  const pluginPage = usePluginPageAt(location);
  const filterPage = useFilterPageAt(location);
  const [levels, setLevels] = useState<Levels | null>(null);
  const names = levelNames(pluginPage ? said(pluginPage.page.title) : "", levels);
  const added = addedAt(location);
  const on = { next, calendar, done: pages.done };
  const key = keyAt(location, on);
  const tab = key === "next" || key === "done" || key === "calendar" || key === "folders" || key === "settings" ? key : filterPage === undefined ? "plugins" : "filter";
  // Going deeper in a tab (into a folder, to what is done, to a section of the settings) slides the
  // new page in from the right; going back, the other way.
  const depth =
    tab === "done" ? 0 : location === "/done" || added !== undefined ? 1 : tab === "settings" ? (settings?.channel || settings?.plugin ? 2 : Number(!!settings?.section)) : listing !== undefined ? board.depth(listing && board.folder(listing) ? listing : null) + 1 : folder && board.folder(folder) ? board.depth(folder) : 0;
  // Each tab opens again at the page it was left at, as it was; one gone back from opens at its top the next time.
  const places = useRef(new Map<string, Place>());
  const left = useRef(new Map<string, { location: string; depth: number; item: string | null }>());
  // A plugin's page by which item of the sidebar.
  const item = useSearchParams()[0].get("item");
  useEffect(() => {
    const was = left.current.get(key);
    if (was && was.location !== location && depth <= was.depth) places.current.delete(was.location);
    left.current.set(key, { location, depth, item });
  }, [key, location, depth, item]);
  const [view, setView] = useCalendarView();
  const pick = useCalendarPick(now, view);
  // What the sidebar was asked for, and the page of each tab it opened, till that tab goes anywhere but deeper from there.
  const [fromSide, setFromSide] = useState<{ asked: string | null; opened: Record<string, { location: string; depth: number }> }>({ asked: null, opened: {} });
  const opened = fromSide.opened[key];
  const [page, setPage] = useState({ tab, depth, location, anim: "" });
  if (page.tab !== tab || page.depth !== depth || page.location !== location) {
    const asked = fromSide.asked === location;
    // Only going deeper or back within a tab: not to another page as deep, nor the same page with more or fewer
    // above it, as a folder moved meanwhile; nor where the sidebar goes.
    const anim = asked || tab !== page.tab || location === page.location || depth === page.depth ? "" : depth > page.depth ? " anim-push" : " anim-pop";
    setPage({ tab, depth, location, anim });
    if (asked) setFromSide({ asked: null, opened: { ...fromSide.opened, [key]: { location, depth } } });
    else if (opened && opened.location !== location && depth <= opened.depth) setFromSide({ ...fromSide, opened: Object.fromEntries(Object.entries(fromSide.opened).filter(([k]) => k !== key)) });
  }
  const anim = page.anim;
  // Where 已完成, no page of its own on the tab bar, and the tasks just added are gone into from.
  const list: Up = next ? { to: "/", label: tr("接下来") } : { to: folderUrl(null), label: rootTitle(board) };

  let screen: ReactNode;
  if (location === "/done") screen = <DoneScreen key="done" up={tab === "done" ? undefined : list} anim={anim} now={now} />;
  else if (added !== undefined) {
    screen = (
      <Screen key={location} title={tr("新添加的事项")} up={list} anim={anim}>
        <div className="hero">
          <h1 className="large-title">{tr("新添加的事项")}</h1>
        </div>
        <AddedBody change={added} now={now} />
      </Screen>
    );
  }
  else if (tab === "calendar") screen = <CalendarScreen key="calendar" anim={anim} now={now} view={view} onView={setView} pick={pick} />;
  else if (tab === "plugins") {
    // Its plugin turned off here or removed meanwhile, say: home.
    screen = pluginPage ? (
      <Screen key={location} title={names.at(-1)!} level={levels && { label: names.at(-2)!, onClick: () => levels.back() }} anim={anim} fill>
        <div className="hero">
          <h1 className="large-title">{names.at(-1)}</h1>
          <span className="hero-actions">
            <PluginSettingsButton of={pluginPage} />
          </span>
        </div>
        <PluginPageBody of={pluginPage} onLevels={setLevels} />
      </Screen>
    ) : (
      <Redirect to={home} replace />
    );
  }
  else if (tab === "filter") screen = filterPage ? <FilterScreen key={filterPage.page} of={filterPage} anim={anim} now={now} /> : <Redirect to={home} replace />;
  else if (tab === "settings") {
    screen =
      settings === undefined ? (
        <Redirect to={settingsUrl()} replace />
      ) : (
        <SettingsScreen key={settings.channel ?? settings.plugin?.id ?? settings.section ?? "home"} at={settings} anim={anim} onSignOut={onSignOut} />
      );
  } else if (tab === "next") {
    screen = next ? <NextScreen key="next" anim={anim} now={now} /> : <NextGone />;
  }
  // Gone meanwhile, out of the folder tree, or the plugin turned off here.
  else if (listing && !board.known(listing)) screen = <Redirect to="/folders" replace />;
  else if (listing !== undefined && !attaching) screen = <Redirect to={folderUrl(listing)} replace />;
  else if (listing !== undefined) screen = <AttachmentsScreen key={`attachments ${listing}`} anim={anim} folder={listing} />;
  else if (folder && !board.known(folder)) screen = <Redirect to="/folders" replace />;
  else screen = <FolderScreen key={folder ?? "root"} anim={anim} folder={folder} now={now} onSearching={setSearching} />;

  const bar = pages.shown.first.filter((e) => e === MORE || isPage(e));
  // The page here behind 更多, hidden or not: the one opened there last from now on. “接下来” off here goes home.
  const behind = pages.more.filter(isPage).find((p) => pageKey(p) === key && (p !== "next" || next));
  const { change } = pages;
  const isBehind = behind !== undefined;
  useEffect(() => {
    if (isBehind) change({ last: key });
  }, [isBehind, change, key]);
  const root = useContext(RootContext);
  // The tab one is on goes to its first page, or there already, to its top; the calendar, to today.
  const again = (p: Page) => {
    if (location !== pageUrl(p) || item !== null) return navigate(pageUrl(p));
    levels?.back(levels.titles.length);
    if (p === "calendar") flushSync(() => pick.pick(isoDate(now)));
    const scroller = root!.querySelector(".screen > .scroll")!;
    const behavior = still() ? "auto" : "smooth";
    const hour = scroller.querySelector(".tg-mark");
    if (hour) hour.scrollIntoView({ block: "start", behavior });
    else scroller.scrollTo({ top: 0, behavior });
  };
  const open = (p: Page) => {
    const was = left.current.get(pageKey(p));
    // 已完成 may have been gone into from another tab, and be one of its own since.
    navigate(was && keyAt(was.location, on) === pageKey(p) ? byItem(was.location, was.item) : pageUrl(p));
  };
  // The sidebar over the page goes as the page goes elsewhere or is asked for something, as by a folder's menu in it.
  const [side, setSide] = useState<boolean | "drawn">(false);
  const drawing = useRef<Drawing>(null);
  const draw: Sideways = {
    take: () => flushSync(() => setSide("drawn")),
    // Closed meanwhile, by a change of page, say.
    move: (dx) => drawing.current?.to(dx),
    end: (dx, far) => drawing.current?.end(far && dx > 0),
  };
  const asked = useHistoryState();
  const [under, setUnder] = useState({ location, asked });
  if (under.location !== location || under.asked !== asked) {
    setUnder({ location, asked });
    setSide(false);
  }
  const goFromSide = (to: string) => {
    setSide(false);
    const [path] = to.split("?");
    if (path !== location) setFromSide({ ...fromSide, asked: path });
    navigate(to, anew());
  };
  const shows = behind ?? pages.last;
  const tabButton = (p: Page) => (
    <button key={pageKey(p)} className={`tab${pageKey(p) === key ? " on" : ""}`} onClick={() => (pageKey(p) === key ? again(p) : open(p))}>
      <span className="tab-ic">
        <PageIcon p={p} size={pages.named ? 22 : 26} />
      </span>
      <span className="tab-label">{pageTitle(p)}</span>
    </button>
  );
  // The keyboard up, or a search going on, has the bottom of the page to itself, as with no page on the tab bar: what
  // sat on it, the snackbar too, goes down to it.
  const away = !batch.on && (keyboard || searching || !bar.length);
  const at = bar.findIndex((e) => (e === MORE ? isBehind : pageKey(e) === key));
  useLayoutEffect(() => {
    if (!root || !away) return;
    root.style.setProperty("--tabbar-h", "var(--safe-bottom)");
    return () => void root.style.removeProperty("--tabbar-h");
  }, [root, away]);
  return (
    <PlacesContext value={places}>
      <Side value={{ open: () => setSide(true), draw }}>
        <FromSide value={opened?.location === location}>{screen}</FromSide>
      </Side>
      {batch.on ? (
        <BatchBar />
      ) : away ? null : (
        <nav className={`tabbar${at < 0 ? " unpicked" : ""}${pages.named ? "" : " bare"}`} ref={lens} style={{ "--n": bar.length, "--i": at }}>
          {bar.map((e) => (e === MORE ? <MoreTab key={MORE} of={shows} size={pages.named ? 22 : 26} others={pages.shown.more.some((p) => isPage(p) && p !== shows)} on={isBehind} onOpen={open} onAgain={again} /> : tabButton(e)))}
        </nav>
      )}
      {selected && board.task(selected) && (
        <Sheet label={tr("事项详情")} onClose={close}>
          <Detail id={selected} now={now} onClose={close} />
        </Sheet>
      )}
      {side && (
        <Drawer label={tr("左栏")} drawing={side === "drawn" ? drawing : undefined} onClose={() => setSide(false)}>
          <Sidebar
            search={
              <button className="search" onClick={() => goFromSide(searchUrl())}>
                <Icon of={Search} size={18} />
                {tr("搜索")}
              </button>
            }
            go={goFromSide}
          />
        </Drawer>
      )}
    </PlacesContext>
  );
}

/** Whether the window's own buttons are in the bar, which leaves the large title a row under it (styles/shell.css). */
const macWindow = app === "desktop" && desktopOs === "macOS";

/** A page with a large title that gives way to a small one in a frosted bar once scrolled past. A first page, a tab's own or one
 * opened from the sidebar, has what opens that at its top left, in the title's row; one gone into from the page `up`, the way back
 * there, in a row over the title; and one with a plugin's levels to go back from, that back, where the other was.
 * With `fill`, the page doesn't scroll and its last child takes the height left, as the graph does.
 * With `head`, which it is given, the page draws its own title row there, over what scrolls. The theme's picture goes over
 * the large title, unless either is so. With `choosing`, its tasks are being chosen, and the bar is for that. One that `turns` goes on
 * to its next days as it is swiped sideways, which else, on a first page, draws the sidebar out. `after` is the
 * quick add bar over the end of the page, which has room under it for that wherever there is one, now or not (`false`), unless it is `away` for as long as the page is so. */
function Screen(p: {
  title: string;
  up?: Up;
  level?: { label: string; onClick(): void } | null;
  anim?: string;
  fill?: boolean;
  head?: (el: HTMLElement | null) => void;
  choosing?: boolean;
  turns?: boolean;
  children: ReactNode;
  after?: ReactNode;
  away?: boolean;
}) {
  const { title, up, level, anim = "", fill, head, choosing, turns, children, after, away } = p;
  const side = useContext(Side);
  const fromSide = useContext(FromSide);
  // Whether the large title has come to the bar over it, and whether it has gone under it.
  const [under, setUnder] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [arted, setArted] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // Scrolled as it was left, after what scrolls as the page opens, as the time grid to its hour.
  const places = useContext(PlacesContext)!;
  const [location, navigate] = useLocation();
  const first = !up || fromSide;
  const goUp = () => navigate(up!.to);
  // A plugin's levels are gone back from by themselves (plugins/host.tsx).
  useBack("page", up && !level ? goUp : null);
  const back = level ?? (first ? null : { label: up.label, onClick: goUp });
  const page = useRef<HTMLElement>(null);
  const swipe = useSideways(page, side.draw, (at, dx) => dx > 0 && !keepsSideways(at, page.current!));
  const draws = !back && !choosing && !turns;
  useLayoutEffect(() => {
    const top = places.current.get(location)?.top;
    if (top !== undefined) scroller.current!.scrollTop = top;
  }, [places, location]);
  const art = useRef<HTMLImageElement | null>(null);
  // The large title comes to the bar 4 down and is under it 36 down, or 20 from beside the button, past the theme's picture over
  // it: one whose height changes as it loads or the scheme turns moves it, scrolling or not.
  const measure = useCallback(() => {
    const top = scroller.current?.scrollTop ?? 0;
    const over = art.current?.offsetHeight ?? 0;
    const beside = first && !art.current && !macWindow;
    const past = top > over + (beside ? 20 : 36);
    setScrolled(past);
    setUnder(past || (!beside && top > over + 4));
  }, [first]);
  const watchArt = useCallback(
    (img: HTMLImageElement | null) => {
      art.current = img;
      setArted(!!img);
      if (!img) return;
      const sized = new ResizeObserver(measure);
      sized.observe(img);
      return () => {
        sized.disconnect();
        art.current = null;
        measure();
      };
    },
    [measure],
  );
  return (
    <section ref={page} {...(draws && swipe)} className={`screen${draws ? " draws" : ""}${first ? " first" : ""}${arted ? " arted" : ""}${under && !head ? " under" : ""}${scrolled && !head ? " scrolled" : ""}${head ? " pinned" : ""}${choosing ? " choosing" : ""}${after === undefined || away ? "" : " adds"}${anim}`}>
      <header className="nav" data-tauri-drag-region="deep">
        {choosing ? (
          <BatchHead />
        ) : (
          <>
            <div className="nav-start">
              {back ? (
                <button className="back-btn" onClick={back.onClick}>
                  <Icon of={BackIcon} size={22} />
                  <span className={first ? "sr-only" : undefined}>{back.label}</span>
                </button>
              ) : (
                <Tip label={tr("{{v1}}左栏", { v1: tr("展开") })}>
                  <button className="icon-btn" aria-haspopup="dialog" onClick={side.open}>
                    <Icon of={PanelLeft} />
                  </button>
                </Tip>
              )}
            </div>
            <span className="nav-title">{title}</span>
            <span />
          </>
        )}
      </header>
      {head && <div ref={head} className="page-head" />}
      <div ref={scroller} className={`scroll${fill ? " fill" : ""}`} onScroll={(e) => (measure(), keepPlace(places.current, location, { top: e.currentTarget.scrollTop }))}>
        {!fill && !head && <HeaderArt ref={watchArt} />}
        {children}
      </div>
      {after}
    </section>
  );
}

function NextScreen({ anim, now }: { anim: string; now: Date }) {
  const { board } = useView();
  const listed = useFilter(board, "next");
  const [, navigate] = useLocation();
  const batch = useBatch();
  return (
    <Screen title={tr("接下来")} anim={anim} choosing={batch.on} after={!batch.on && <QuickAdd floats />}>
      <div className="hero">
        <h1 className="large-title">{tr("接下来")}</h1>
        {!batch.on && <span className="hero-actions">
          <Tip label={tr("搜索")}>
            <button className="icon-btn" onClick={() => navigate(searchUrl())}>
              <Icon of={Search} />
            </button>
          </Tip>
          <FilterButton page="next" bare />
          <NextMenu />
        </span>}
      </div>
      <p className="subtitle">
        {[formatToday(now), tr("{{count}} 项可做", { count: readyIn(board, listed).length })].join(tr("，"))}
      </p>
      {!batch.on && <FilterNote />}
      {local.inLocalMode() ? <SyncLine /> : <UnsentNote />}
      {app === "android" && <BackgroundTip />}
      <NextBody now={now} />
    </Screen>
  );
}

/** The page of filter `of` (docs/ui/pages.md#筛选页面). */
function FilterScreen({ of, anim, now }: { of: PagedFilter; anim: string; now: Date }) {
  const { board } = useView();
  const batch = useBatch();
  const listed = useListedBy(board, of);
  const waiting = waitingIn(board, listed).length;
  return (
    <Screen title={of.name} anim={anim} choosing={batch.on} after={takesNew(listed) ? !batch.on && <QuickAdd of={of} floats /> : undefined}>
      <div className="hero">
        <h1 className="large-title">{of.name}</h1>
        {!batch.on && (
          <span className="hero-actions">
            <EditFilterButton of={of} />
            <NextMenu of={of} />
          </span>
        )}
      </div>
      <p className="subtitle">
        {[pageLine(board, of.name, listed), listed.state !== "waiting" && tr("{{count}} 项可做", { count: readyIn(board, listed).length }), waiting > 0 && tr("{{count}} 项等待中", { count: waiting })].filter(Boolean).join(tr("，"))}
      </p>
      <NextBody now={now} of={of} />
    </Screen>
  );
}

function CalendarScreen({ anim, now, view, onView, pick }: { anim: string; now: Date; view: CalendarView; onView(v: CalendarView): void; pick: CalendarPick }) {
  const batch = useBatch();
  const [head, setHead] = useState<HTMLElement | null>(null);
  // How tall it is, for what stays put under it to be on the page's background as it is there (styles/themes.css).
  const takeHead = useCallback((el: HTMLElement | null) => {
    setHead(el);
    if (!el) return;
    const sized = new ResizeObserver(() => el.parentElement!.style.setProperty("--head", `${el.offsetHeight}px`));
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  return (
    <Screen title={tr("日历")} anim={anim} turns head={takeHead} away={view === "year"} choosing={batch.on} after={!batch.on && <QuickAdd key="calendar" on={pick.picked} at={pick.at} writing={pick.writing} hide={view === "year"} floats onDay={pick.pick} />}>
      <CalendarBody now={now} view={view} onView={onView} pick={pick} head={head} hero />
    </Screen>
  );
}

/** A page of the settings. */
function SettingsScreen({ at, anim, onSignOut }: { at: SettingsAt; anim: string; onSignOut(): void }) {
  const { title, up } = settingsHead(at);
  return (
    <Screen title={title} up={up ? { to: up[0], label: up[1] } : undefined} anim={anim}>
      <div className="hero">
        <h1 className="large-title">{title}</h1>
        {at.section === "log" && (
          <span className="hero-actions">
            <LogMenu />
          </span>
        )}
      </div>
      <SettingsPage at={at} onSignOut={onSignOut} />
    </Screen>
  );
}

function DoneScreen({ up, anim, now }: { up?: Up; anim: string; now: Date }) {
  const { board } = useView();
  const batch = useBatch();
  const [view] = useDoneView();
  const recapping = useBuiltIn("recap");
  const any = board.snapshot.tasks.some((t) => t.done_at !== null && board.mine(t) && board.shows(t.folder_id, "tree"));
  return (
    <Screen title={tr("已完成")} up={up} anim={anim} choosing={batch.on}>
      <div className="hero">
        <h1 className="large-title">{tr("已完成")}</h1>
        {any && !batch.on && view === "list" && <BatchButton />}
      </div>
      {!batch.on && recapping && (
        <div className="view-seg">
          <DoneViewSeg />
        </div>
      )}
      {view === "recap" ? <RecapBody now={now} /> : <DoneBody now={now} />}
    </Screen>
  );
}

/** The attachments of a folder, or the root's (docs/ui/attachments.md#附件页). */
/** The root's page on a phone, the 文件夹 tab's: named after the tab unless the user named the root to see. */
const rootTitle = (board: Board) => board.snapshot.prefs?.root_name ?? tr("文件夹");

function AttachmentsScreen({ folder, anim }: { folder: FolderId | null; anim: string }) {
  const { board } = useView();
  const [kind, setKind] = useState<AttachmentKind>("all");
  const title = tr("附件");
  return (
    <Screen title={title} up={{ to: folderUrl(folder), label: folder ? board.folderName(folder) : rootTitle(board) }} anim={anim}>
      <div className="hero">
        <h1 className="large-title">{title}</h1>
      </div>
      <div className="view-seg">
        <KindSeg kind={kind} onChange={setKind} />
      </div>
      <AttachmentsBody folder={folder} kind={kind} />
    </Screen>
  );
}

/** A folder, or the root (`null`). The list and the graph share the page, so switching between them
 * changes only what is under the switch. The root is where the folders are reached from, so it is
 * always a list, with the search over all tasks. */
function FolderScreen({ folder, anim, now, onSearching }: { folder: FolderId | null; anim: string; now: Date; onSearching(on: boolean): void }) {
  const { board } = useView();
  const view = useShownView(folder);
  const [levels, setLevels] = useState<Levels | null>(null);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  // Quick add asked for at the root (`?add`, a plugin's `nt.ui.quickAdd`) ends a search there, which hides it.
  const [params] = useSearchParams();
  if (folder === null && params.has("add") && (query || focused)) {
    setQuery("");
    setFocused(false);
  }
  const searching = folder === null && (focused || query !== "");
  const field = useRef<HTMLInputElement>(null);
  const leave = () => {
    setQuery("");
    setFocused(false);
    field.current?.blur();
  };
  useBack("page", searching ? leave : null);
  useEffect(() => {
    onSearching(searching);
    return () => onSearching(false);
  }, [searching, onSearching]);
  // From the search button of “接下来”, or a plugin's `nt.ui.go` with the words to search: on Android with the
  // keyboard up, which focusing alone does not bring.
  const [location, navigate] = useLocation();
  const toSearch = params.get("search");
  const [took, setTook] = useState<string | null>(null);
  if (toSearch !== took) {
    setTook(toSearch);
    if (toSearch) setQuery(toSearch);
  }
  useEffect(() => {
    if (toSearch === null) return;
    field.current?.focus();
    if (app === "android") void NextTodo.showKeyboard();
    navigate(location, { replace: true });
  }, [toSearch, location, navigate]);
  // A task to show is on the root's list, which the search covers: ended each time it is asked, a
  // search made while it waits staying.
  const request = useRevealRequest();
  const [asked, setAsked] = useState(request);
  if (request !== asked) {
    setAsked(request);
    if (request) setQuery("");
  }
  const f = folder ? board.folder(folder)! : null;
  const title = f ? f.name : rootTitle(board);
  const up = f ? { to: folderUrl(f.parent_id), label: f.parent_id ? board.folderName(f.parent_id) : rootTitle(board) } : undefined;
  // A view's levels, the way back first, under the folder's own title.
  const level = levels && { label: levelNames(title, levels).at(-2)!, onClick: () => levels.back() };
  const batch = useBatch();
  const graph = f !== null && view === "graph";
  const plugin = typeof view === "string" ? null : view;
  // Only to view: said over its subfolders' titles too (docs/ui/sharing.md).
  const viewing = !board.editable(folder);
  const adds = !viewing && !board.archived(folder);
  const by = f && (sharer(board, f.id) ?? (viewing ? board.ownerOf(f.id) : null));
  // With “接下来” off here, the root's page has what it had and nothing else does (docs/ui/pages.md#排列).
  const next = useBuiltIn("next");
  const stands = folder === null && !next;
  return (
    <Screen title={title} up={up} level={level} anim={anim} fill={graph || !!plugin} choosing={batch.on} after={adds ? !graph && !batch.on && !searching && <QuickAdd folder={folder} floats /> : undefined}>
      {by && (
        <p className="over-title">
          {tr("{{v1}} 共享", { v1: board.name(by) })}{viewing && tr(" · 只读")}
        </p>
      )}
      <div className="hero">
        <h1 className="large-title">
          {styled(board, folder) && <FolderGlyph board={board} id={folder} size={28} className="title-ic" />}
          {title}
        </h1>
        {batch.on ? null : query.trim() ? (
          // What goes for what was found, not for the folder under it.
          <span className="hero-actions">{batch.found && <BatchButton />}</span>
        ) : (
          <span className="hero-actions">
            <SharedWith folder={folder} />
            <FolderMenu folder={folder} last={stands ? doneItem(navigate) : undefined} />
          </span>
        )}
      </div>
      {stands && (
        <>
          {local.inLocalMode() ? <SyncLine /> : <UnsentNote />}
          {app === "android" && <BackgroundTip />}
        </>
      )}
      {f && !batch.on && <ArchivedNote folder={f.id} />}
      {f && !batch.on && <FolderDescription key={f.id} folder={f} />}
      {batch.on ? null : f ? (
        <div className="view-seg">
          <FolderViewSeg folder={folder} />
        </div>
      ) : (
        <div className="search-row">
          <label className="search">
            <Icon of={Search} size={18} />
            <input
              ref={field}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={tr("搜索全部事项和文件夹")}
              autoComplete="off"
            />
          </label>
          {searching && (
            <button className="text-btn" onPointerDown={(e) => e.preventDefault()} onClick={leave}>
              {tr("取消")}
            </button>
          )}
        </div>
      )}
      {graph ? (
        <FolderGraph folder={f.id} across={false} now={now} />
      ) : plugin && f ? (
        <PluginViewBody of={plugin} folder={f.id} onLevels={setLevels} />
      ) : query.trim() && (!batch.on || batch.place === "found") ? (
        <SearchResults query={query} now={now} go={navigate} />
      ) : (
        <FolderBody folder={folder} now={now} />
      )}
    </Screen>
  );
}
