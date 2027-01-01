// The desktop layout: folders on the left, which can be folded away, the list in the middle, and the
// open task's details on the right.

import { PanelLeft } from "lucide-react";
import { Fragment, type MouseEvent, type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, Redirect, useLocation, useSearchParams } from "wouter";
import type { FolderId } from "../api/types/FolderId";
import { formatToday } from "../domain/dates";
import { anew, useOpened } from "../opened";
import { useBlankCloses } from "../prefs";
import { useBuiltIn, useView } from "../session";
import { back, useBack } from "../ui/back";
import { Tip } from "../ui/feedback";
import { useMedia, useNow, useThreeColumns } from "../ui/hooks";
import { AddedBody } from "./added";
import { Back, Icon, Search } from "../ui/icons";
import { inSelection } from "../ui/menu";
import { BatchButton, BatchTools, batchTitle, useBatch } from "./batch";
import { useColumns } from "./columns";
import { Crumbs } from "./crumbs";
import { Detail } from "./Detail";
import { FolderMenu } from "./FolderMenu";
import { CalendarBody, CalendarViewSeg, useCalendarPick, useCalendarView, useMonthTitles } from "./calendar-view";
import { DoneViewSeg, RecapBody, useDoneView } from "./done-view";
import { DoneBody, FolderBody, FolderGraph, FolderViewSeg, GroupingButton, NextBatchButton, NextBody, SearchResults, useShownView } from "./lists";
import { EditFilterButton, FilterButton } from "./filter";
import { AddSlotContext, QuickAdd } from "./quick-add";
import { LevelCrumbs, PluginPageBody, PluginSettingsButton, PluginViewBody, usePluginPageAt } from "./PluginPages";
import { NextGone, useFilterPageAt, useHome } from "./pages";
import { type Levels, levelNames } from "../plugins/shown";
import { said } from "./plugin-switches";
import { type PagedFilter, pageLine, takesNew, useListedBy } from "../next-filter";
import { addedAt, attachmentsAt, folderPageAt, folderUrl, settingsUrl, useRevealRequest, useSelection } from "./nav";
import { LogMenu, type SettingsAt, SettingsPage, settingsHead, useSettingsAt } from "./settings-pages";
import { ArchivedNote } from "./archived";
import { FolderGlyph, styled } from "./folder-look";
import { SharedWith, sharer } from "./share";
import { Sidebar } from "./Sidebar";
import { FolderDescription } from "./folder-description";
import { type AttachmentKind, AttachmentsBody, KindSeg } from "./folder-attachments";
import { tr } from "../i18n";

/** What a click in the middle column is meant for; anywhere else there it closes the details. The
 * time grid's blank half hours and the month's days written with titles are picked, the column edges
 * dragged. */
const MEANT = "button, a, input, textarea, select, label, form, [role], [tabindex], .row, .tg, .cal-titles, .col-edge, svg";

export function Desktop({ onSignOut }: { onSignOut(): void }) {
  const [location, navigate] = useLocation();
  const { board } = useView();
  const [sideOpen, setSideOpen] = useState(true);
  const { selected, close } = useSelection();
  // As on phones, a task not here (yet) shows nothing: one opened from outside may still be on its way.
  const open = selected !== null && board.task(selected) !== undefined;
  const three = useThreeColumns();
  const pane = useRef<HTMLElement>(null);
  const columns = useColumns({ sidebar: sideOpen, pane: open }, !three);
  useBack("panel", open ? close : null);
  const [blankCloses] = useBlankCloses();
  const touch = useMedia("(pointer: coarse)");
  /** By touch, details over the middle column have it covered until closed, as the phone's sheet does: a tap beside them
   * is to be rid of them. With a mouse it is there to click as beside them. */
  const covering = open && !three && touch;
  // In the column itself: not on what a dialog opened from it puts over the page.
  const blank = (e: MouseEvent<HTMLElement>) => open && (blankCloses || !three) && e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest(MEANT);
  // Esc closes what is open over the page, the latest first, as back does on Android: the details, the
  // graph's linking, which then leaves Esc alone. Not what a field, a dialog or a menu takes.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest("input, textarea") && back("panel")) e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  // The pane keeps showing the task it was closed on while it slides away, and lets go of it after.
  const [shown, setShown] = useState(open ? selected : null);
  if (open && selected !== shown) setShown(selected);
  const now = useNow();
  const batch = useBatch();
  const [query, setQuery] = useState("");
  // Searching leaves the page the tasks were being chosen on.
  const search = (q: string) => {
    setQuery(q);
    batch.end();
  };
  const go = (to: string) => (search(""), navigate(to, anew()));
  // Quick add (`/?add`) is on the page of what to do next and the calendar on a day (`/calendar?view=`)
  // on theirs, which a search covers; as is the page of tasks just added, opened.
  const [params] = useSearchParams();
  if ((params.has("add") || (location === "/calendar" && params.has("view"))) && query) setQuery("");
  const added = addedAt(location);
  const [was, setWas] = useState(location);
  if (location !== was) {
    setWas(location);
    if (added !== undefined) setQuery("");
  }
  // And what the app opens here from elsewhere, the panel or a reminder, each time.
  const opened = useOpened();
  const [seen, setSeen] = useState(opened);
  if (opened !== seen) {
    setSeen(opened);
    if (opened) setQuery("");
  }
  // Gone back to, it isn't opened again.
  useEffect(() => {
    if (opened && history.state?.opened === opened) history.replaceState({ ...history.state, opened: undefined }, "");
  }, [opened]);
  // A search the address asks for (`searchUrl`), a plugin's `nt.ui.go`: its words in the sidebar's field, focused. After
  // `opened`, which such a link has too and which would clear them.
  const field = useRef<HTMLInputElement>(null);
  const searched = params.get("search");
  const [took, setTook] = useState<string | null>(null);
  if (searched !== took) {
    setTook(searched);
    if (searched !== null) setQuery(searched);
  }
  const tookSearch = useEffectEvent(() => {
    batch.end();
    field.current?.focus();
    navigate(location, { replace: true });
  });
  useEffect(() => {
    if (searched !== null) tookSearch();
  }, [searched]);
  // And a task to show, on its folder's: each time it is asked, a search made while it waits staying.
  const request = useRevealRequest();
  const [asked, setAsked] = useState(request);
  if (request !== asked) {
    setAsked(request);
    if (request) setQuery("");
  }
  const folder = folderPageAt(location);
  const listing = attachmentsAt(location);
  const attaching = useBuiltIn("attachments");
  const view = useShownView(folder);
  const settings = useSettingsAt(location);
  const calendar = useBuiltIn("calendar");
  const next = useBuiltIn("next");
  const home = useHome();
  const [doneView] = useDoneView();
  const pluginPage = usePluginPageAt(location);
  const filterPage = useFilterPageAt(location);
  const [levels, setLevels] = useState<Levels | null>(null);
  const at =
    location === "/done"
      ? "done"
      : added !== undefined
        ? "added"
      : location === "/calendar" && calendar
        ? "calendar"
        : pluginPage !== undefined
          ? "plugin"
          : filterPage !== undefined
          ? "filter"
          : listing !== undefined
          ? (listing ?? "root")
          : location.startsWith("/folders")
          ? (folder ?? "root")
          : location.startsWith("/settings")
            ? "settings"
            : "next";

  let main: ReactNode;
  if (query.trim()) {
    const actions = batch.on ? (
      <BatchTools />
    ) : (
      batch.found && (
        <div className="head-actions">
          <BatchButton />
        </div>
      )
    );
    main = (
      <Page title={batch.on ? batchTitle(batch.tasks.length) : tr("搜索")} actions={actions}>
        <SearchResults query={query} now={now} go={go} />
      </Page>
    );
  } else if (listing !== undefined) {
    // Gone meanwhile, out of the folder tree, or the plugin turned off here.
    main =
      listing && !board.known(listing) ? (
        <Redirect to="/folders" replace />
      ) : !attaching ? (
        <Redirect to={folderUrl(listing)} replace />
      ) : (
        <AttachmentsPage folder={listing} />
      );
  } else if (at === "next" && !next) {
    main = <NextGone />;
  } else if (at === "next") {
    main = (
      <Page
        title={batch.on ? batchTitle(batch.tasks.length) : tr("接下来")}
        crumbs={formatToday(now)}
        actions={
          batch.on ? (
            <BatchTools />
          ) : (
            <div className="head-actions">
              <FilterButton page="next" />
              <GroupingButton />
              <NextBatchButton />
            </div>
          )
        }
        add={!batch.on && <QuickAdd key="next" />}
      >
        <NextBody now={now} />
      </Page>
    );
  } else if (at === "settings") {
    main =
      settings === undefined ? <Redirect to={settingsUrl()} replace /> : <SettingsMain at={settings} onSignOut={onSignOut} />;
  } else if (at === "done") {
    const any = board.snapshot.tasks.some((t) => t.done_at !== null && board.mine(t) && board.shows(t.folder_id, "tree"));
    const actions = batch.on ? (
      <BatchTools />
    ) : (
      <div className="head-actions">
        <DoneViewSeg />
        {any && doneView === "list" && <BatchButton />}
      </div>
    );
    main = (
      <Page title={batch.on ? batchTitle(batch.tasks.length) : tr("已完成")} actions={actions}>
        {doneView === "recap" ? <RecapBody now={now} /> : <DoneBody now={now} />}
      </Page>
    );
  } else if (added !== undefined) {
    main = (
      <Page key={location} title={tr("新添加的事项")}>
        <AddedBody change={added} now={now} />
      </Page>
    );
  } else if (at === "calendar") {
    main = <CalendarPage now={now} />;
  } else if (at === "plugin") {
    // Turned off here or removed meanwhile, say.
    const names = levelNames(pluginPage ? said(pluginPage.page.title) : "", levels);
    main = pluginPage ? (
      <Page
        title={names.at(-1)}
        crumbs={levels && <LevelCrumbs names={names} levels={levels} />}
        actions={
          <div className="head-actions">
            <PluginSettingsButton of={pluginPage} />
          </div>
        }
        scroll={false}
      >
        <PluginPageBody of={pluginPage} onLevels={setLevels} />
      </Page>
    ) : (
      <Redirect to={home} replace />
    );
  } else if (at === "filter") {
    main = filterPage ? <FilteredPage of={filterPage} now={now} /> : <Redirect to={home} replace />;
  } else if (at !== "root" && !board.known(at)) {
    main = <Redirect to="/folders" replace />;
  } else {
    const f = at === "root" ? null : board.folder(at)!;
    const id = f?.id ?? null;
    const title = batch.on ? batchTitle(batch.tasks.length) : board.folderName(id);
    const actions = batch.on ? (
      <BatchTools />
    ) : (
      <div className="head-actions">
        <SharedWith folder={id} />
        <FolderViewSeg folder={id} />
        <FolderMenu folder={id} />
      </div>
    );
    const by = f && sharer(board, f.id);
    const viewing = !board.editable(id) && tr(" · 只读");
    const adds = !viewing && !board.archived(id);
    const crumbs = by ? (
      tr("{{v1}} 共享{{v2}}", { v1: board.name(by), v2: viewing || "" })
    ) : (
      f && (
        <>
          <Crumbs board={board} folder={f.parent_id} go={(to) => navigate(folderUrl(to))} />
          {viewing}
        </>
      )
    );
    const icon = !batch.on && styled(board, id) && <FolderGlyph board={board} id={id} size={24} className="title-ic" />;
    const description = f && !batch.on && (
      <>
        <ArchivedNote folder={f.id} />
        <FolderDescription key={`${f.id} description`} folder={f} />
      </>
    );
    main =
      view === "graph" ? (
        <Page title={title} icon={icon} crumbs={crumbs} actions={actions} description={description} scroll={false}>
          <FolderGraph folder={id} across now={now} />
        </Page>
      ) : typeof view !== "string" ? (
        <Page title={title} icon={icon} crumbs={crumbs} actions={actions} description={description} add={!batch.on && adds && <QuickAdd key={at} folder={id} />} scroll={false}>
          <PluginViewBody of={view} folder={f!.id} />
        </Page>
      ) : (
        <Page title={title} icon={icon} crumbs={crumbs} actions={actions} description={description} add={!batch.on && adds && <QuickAdd key={at} folder={id} />}>
          <FolderBody key={at} folder={id} now={now} />
        </Page>
      );
  }

  const label = tr("{{v1}}左栏", { v1: sideOpen ? tr("收起") : tr("展开") });
  return (
    <div
      className={`desk-cols${three ? "" : " over"}${sideOpen ? "" : " side-closed"}${open ? "" : " pane-closed"}${columns.dragging ? " resizing" : ""}`}
      style={{ "--sidebar": `${columns.shown.sidebar}px`, "--pane": `${columns.shown.pane}px` }}
      onTransitionEnd={(e) => (e.target === e.currentTarget || e.target === pane.current) && !open && setShown(null)}
    >
      <Tip label={label}>
        <button className="icon-btn side-toggle" onClick={() => setSideOpen(!sideOpen)} aria-pressed={sideOpen} inert={covering && !sideOpen}>
          <Icon of={PanelLeft} />
        </button>
      </Tip>
      <nav className="sidebar">
        <Sidebar
          search={
            <label className="search">
              <Icon of={Search} size={18} />
              <input ref={field} type="search" value={query} onChange={(e) => search(e.target.value)} placeholder={tr("搜索")} autoComplete="off" />
            </label>
          }
          searching={!!query.trim()}
          go={go}
        />
      </nav>
      <main
        className={`main${batch.on ? " choosing" : ""}`}
        inert={covering}
        onClick={(e) => blank(e) && close()}
        onContextMenu={(e) => blank(e) && !inSelection(e.target as Node) && close()}
      >
        {/* Each place a page of its own, which fades in. */}
        <Fragment key={query.trim() ? "search" : `${at}${listing === undefined ? "" : " attachments"} ${filterPage?.page} ${settings?.section} ${settings?.channel} ${settings?.plugin?.id} ${view}`}>{main}</Fragment>
        {/* After the page: of what the window is dragged by, the later has its place (desktop.css). */}
        {sideOpen && <div className="col-edge sidebar-edge" {...columns.edge("sidebar")} />}
      </main>
      {touch && !three && <div className={`pane-scrim${covering ? " on" : ""}`} onClick={close} />}
      {open && <div className="col-edge pane-edge" {...columns.edge("pane")} />}
      <aside ref={pane} className="detail-pane" inert={!open}>
        <div className="pane-inner">{shown && <Detail id={shown} now={now} closing={!open} onClose={close} />}</div>
      </aside>
    </div>
  );
}

/** The page of filter `of` (docs/ui/pages.md#筛选页面), what it picks by over the title. */
function FilteredPage({ of, now }: { of: PagedFilter; now: Date }) {
  const { board } = useView();
  const batch = useBatch();
  const listed = useListedBy(board, of);
  const line = pageLine(board, of.name, listed);
  return (
    <Page
      title={batch.on ? batchTitle(batch.tasks.length) : of.name}
      crumbs={line}
      actions={
        batch.on ? (
          <BatchTools />
        ) : (
          <div className="head-actions">
            <EditFilterButton of={of} />
            <GroupingButton of={of} />
            <NextBatchButton of={of} />
          </div>
        )
      }
      add={!batch.on && takesNew(listed) && <QuickAdd key={of.page} of={of} />}
    >
      <NextBody now={now} of={of} />
    </Page>
  );
}

/** The attachments of a folder, or the root's, its path over the title (docs/ui/attachments.md#附件页). */
function AttachmentsPage({ folder }: { folder: FolderId | null }) {
  const { board } = useView();
  const [, navigate] = useLocation();
  const [kind, setKind] = useState<AttachmentKind>("all");
  return (
    <Page
      title={tr("附件")}
      crumbs={<Crumbs board={board} folder={folder} go={(to) => navigate(folderUrl(to))} />}
      actions={
        <div className="head-actions">
          <KindSeg kind={kind} onChange={setKind} />
        </div>
      }
    >
      <AttachmentsBody folder={folder} kind={kind} />
    </Page>
  );
}

function CalendarPage({ now }: { now: Date }) {
  const [view, setView] = useCalendarView();
  const pick = useCalendarPick(now, view);
  const [titled] = useMonthTitles();
  const batch = useBatch();
  // Where the month and the buttons beside it go: the title row, the month the title, to leave the
  // calendar the height.
  const [head, setHead] = useState<HTMLDivElement | null>(null);
  return (
    <Page
      actions={
        <>
          <div ref={setHead} className="head-bar" />
          <div className="head-actions">
            <CalendarViewSeg />
          </div>
        </>
      }
      // While choosing, the month and the way to another stay: what is done to those chosen goes in the bar's place.
      add={
        batch.on ? (
          <div className="batch-row">
            <span className="batch-title">{batchTitle(batch.tasks.length)}</span>
            <BatchTools />
          </div>
        ) : (
          <QuickAdd key="calendar" on={pick.picked} at={pick.at} writing={pick.writing} hide={view === "year"} onDay={pick.pick} />
        )
      }
      narrow={view !== "time" && !(view === "month" && titled) ? "calendar" : undefined}
    >
      <CalendarBody now={now} view={view} onView={setView} pick={pick} head={head} />
    </Page>
  );
}

/** A page of the settings, with the way back to the one above it. */
function SettingsMain({ at, onSignOut }: { at: SettingsAt; onSignOut(): void }) {
  const { title, up } = settingsHead(at);
  return (
    <Page
      title={title}
      crumbs={
        up && (
          <Link className="crumb-back" to={up[0]}>
            <Icon of={Back} size={16} />
            {up[1]}
          </Link>
        )
      }
      actions={
        at.section === "log" && (
          <div className="head-actions">
            <LogMenu />
          </div>
        )
      }
      narrow="settings"
    >
      <SettingsPage at={at} onSignOut={onSignOut} />
    </Page>
  );
}

/** A page in the middle column; `narrow`, its title above the one column of the settings, or of the
 * calendar, a little wider. With no `title`, its `actions` hold one. */
function Page(p: {
  title?: string;
  /** Before the title: a folder's, when it has a colour or icon chosen. */
  icon?: ReactNode;
  crumbs?: ReactNode;
  actions?: ReactNode;
  /** Under the title: a folder's description. */
  description?: ReactNode;
  add?: ReactNode;
  scroll?: boolean;
  narrow?: "settings" | "calendar";
  children: ReactNode;
}) {
  const { title, icon, crumbs, actions, description, add, scroll = true, children } = p;
  // Where the + is, the quick add bar folded; the graph's too, in the page.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <AddSlotContext value={slot}>
      <header className={`main-head${p.narrow ? " narrow" : ""}${p.narrow === "calendar" ? " cal-narrow" : ""}`} data-tauri-drag-region="deep">
        {title !== undefined && (
          <div className="head-title">
            <div className="crumbs">{crumbs}</div>
            <h1 className="main-title">
              {icon}
              {title}
            </h1>
          </div>
        )}
        {actions}
        <span ref={setSlot} className="add-slot" />
      </header>
      {description}
      {add}
      {scroll ? <div className="main-scroll">{children}</div> : children}
    </AddSlotContext>
  );
}
