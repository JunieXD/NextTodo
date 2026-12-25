// The sidebar (docs/ui.md#布局): the pages as this device arranges them, the tree of folders and, at the foot, the user. On
// a computer beside the page; on a phone it slides in over it (docs/ui/pages.md#手机上的左栏).

import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Lock, RefreshCw } from "lucide-react";
import { type ReactNode, type RefObject, useMemo, useRef } from "react";
import { useLocation, useSearchParams } from "wouter";
import type { FolderId } from "../api/types/FolderId";
import { tr } from "../i18n";
import * as local from "../local";
import { lockNow, usePrivacyLock } from "../lock";
import { pageCounts, pagedFilters, readyIn, useFilter } from "../next-filter";
import { useBuiltIn, usePrefs, useSession, useView } from "../session";
import { Tip, useFeedback } from "../ui/feedback";
import { Fold } from "../ui/fold";
import { useWide } from "../ui/hooks";
import { Done, Icon } from "../ui/icons";
import type { PluginPageOf } from "../plugins/here";
import { sidebarContents } from "../plugins/sidebar";
import { setClosedFolders, setFolderClosed, useClosedFolders } from "./closed-folders";
import { setGroupClosed, useClosedGroups } from "./closed-groups";
import { moved, useRowDrag, useTreeDrag } from "./drag";
import { useSyncNow } from "./DriveSync";
import { ArchivedTree } from "./archived";
import { FolderGlyph, LookGlyph } from "./folder-look";
import { FolderContextMenu, usePlaceFolder } from "./FolderMenu";
import { addedAt, attachmentsAt, folderPageAt, folderUrl, pluginPageUrl, settingsUrl } from "./nav";
import { MAX, MORE, TAB, arrangedAs, joinsBar, keyAt, putAt, spotAfter } from "./page-order";
import { type Entry, type Page, PageIcon, isPanel, isPlugins, pageKey, pageTitle, pageUrl, usePages } from "./pages";
import { SidebarPanel } from "./PluginPanels";
import { FolderName, sharer } from "./share";
import { useUnsent } from "./status";

/** `search` is what searches, a field or what goes to it, `searching` while its results have the page, none of the items
 * here then the one shown; `go` takes the page to an item's address. */
export function Sidebar({ search, searching = false, go }: { search: ReactNode; searching?: boolean; go(to: string): void }) {
  const { board } = useView();
  const wide = useWide();
  const [location] = useLocation();
  const builtIn = { next: useBuiltIn("next"), calendar: useBuiltIn("calendar") };
  const at = searching || addedAt(location) !== undefined ? null : location === "/done" ? "done" : keyAt(location, builtIn);
  const { bar, more, tab, shown, kept, change, here } = usePages();
  const showing = new Set([...shown.bar, ...shown.more].map(pageKey));
  const { filters } = usePrefs();
  const counts = useMemo(() => pageCounts(board, pagedFilters(filters)), [board, filters]);
  const listed = useFilter(board, "next");
  const closed = useClosedGroups(board.me);
  const moreOpen = !closed.has("sidebar-more");
  const { plugin_data } = board.snapshot;
  const contents = useMemo(() => sidebarContents(plugin_data), [plugin_data]);
  const [params] = useSearchParams();
  /** With what is under it folded or not, `fold` turning that. */
  const item = (to: string, on: boolean, icon: ReactNode, title: string, count?: ReactNode, fold?: { open: boolean; turn(): void }, depth = 0) => (
    <button key={to} className={`sb-item${on ? " on" : ""}`} style={depth ? { paddingLeft: 10 + depth * 12 } : undefined} onClick={() => go(to)}>
      <span className={`tw${fold?.open ? " open" : ""}`} onClick={fold && ((e) => (e.stopPropagation(), fold.turn()))}>
        {fold && <Icon of={ChevronRight} size={14} width={2.2} />}
      </span>
      {icon}
      <span className="truncate">{title}</span>
      {count !== undefined && <span className="count">{count}</span>}
    </button>
  );
  /** Plugin page `p`, with what its plugin has on it and under it (docs/ui/plugins.md#左栏里的内容). */
  const pluginItem = (p: PluginPageOf) => {
    const key = pageKey(p);
    const { value, items = [] } = contents.get(key) ?? {};
    const open = !closed.has(`sidebar:${key}`);
    const asked = at === key ? items.find((i) => i.id === params.get("item")) : undefined;
    return (
      <>
        {item(pageUrl(p), at === key && !(asked && open), <PageIcon p={p} size={18} />, pageTitle(p), value, items.length ? { open, turn: () => setGroupClosed(board.me, `sidebar:${key}`, open) } : undefined)}
        {items.length > 0 && (
          <Fold open={open}>{items.map((i) => item(pluginPageUrl(p.plugin.id, p.page.id, i.id), i === asked, <LookGlyph icon={i.icon} color={i.color} />, i.title, i.value, undefined, 1))}</Fold>
        )}
      </>
    );
  };
  // “接下来” has 已完成 along, in its place with it off here; 文件夹 is the tree, 设置 at the foot.
  const lists = (p: Entry) => p === "next" || (p !== "folders" && p !== "settings" && showing.has(pageKey(p)));
  const count = (p: Page) => (p === "next" ? readyIn(board, listed).length : typeof p === "string" || isPlugins(p) ? undefined : counts.get(p.page));
  /** The row of page or panel `p`, one to drag with all that is its; not a panel, whose web page has the presses on it. */
  const items = (p: Exclude<Entry, typeof MORE | typeof TAB>) =>
    lists(p) && (
      <div key={pageKey(p)} className="sb-row" data-fixed={isPanel(p) ? "" : undefined}>
        {isPanel(p) ? (
          <SidebarPanel of={p} />
        ) : isPlugins(p) ? (
          pluginItem(p)
        ) : (
          <>
            {showing.has(pageKey(p)) && item(pageUrl(p), at === pageKey(p), <PageIcon p={p} size={18} />, pageTitle(p), count(p))}
            {p === "next" && item("/done", at === "done", <Icon of={Done} size={18} />, tr("已完成"))}
          </>
        )}
      </div>
    );
  const scroll = useRef<HTMLDivElement>(null);
  const others = more.some(lists);
  // On a phone the tab bar's pages, then the others in their group, and the tree last wherever 文件夹 is among them: long, it
  // would have those after it out of sight.
  const parts: Entry[] = wide ? bar : [...bar.filter((e) => e !== "folders"), MORE];
  const list = useRef<HTMLDivElement>(null);
  const [barKeys, moreKeys] = [bar.map(pageKey), more.map(pageKey)];
  // As they are listed below: the heading by `MORE`, and the tree, which stay where they are.
  const rows = parts.flatMap((e) => (e === MORE ? (others ? [MORE, ...(moreOpen ? more.filter(lists).map(pageKey) : [])] : []) : e === "folders" || (e !== TAB && lists(e)) ? pageKey(e) : []));
  const spot = (from: number, to: number) => spotAfter(rows[moved(rows.length, from, to)[to - 1]], moreKeys, wide, !moreOpen);
  const may = (from: number, to: number) => wide || spot(from, to).part === "more" || barKeys.includes(rows[from]) || joinsBar(rows[from], barKeys, tab);
  const { snack } = useFeedback();
  useRowDrag(list, ".sb-row", {
    places: (from) => rows.flatMap((_, at) => (may(from, at) ? { at, rows: () => moved(rows.length, from, at) } : [])),
    drop(from, to) {
      if (!may(from, to)) return void snack(tr("底部栏最多 {{MAX}} 项，请先拖出一项", { MAX }));
      change(arrangedAs(kept, here, putAt({ bar: barKeys, more: moreKeys }, rows[from], spot(from, to))));
    },
    canInto: () => false,
    into() {},
    deep: true,
  });
  const tree = <Tree scroll={scroll} at={at === "folders" ? (attachmentsAt(location) ?? folderPageAt(location)) : undefined} go={go} />;
  return (
    <div className="sb-inner">
      <div className="sb-head" data-tauri-drag-region="deep">
        <span className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />
          NextTodo
        </span>
      </div>
      {search}
      <div className="sb-scroll" ref={scroll}>
        <div className="sb-pages" ref={list}>
          {parts.map((e) =>
            e === "folders" ? (
              <div key={e} className="sb-row sb-tree" data-fixed="">
                {tree}
              </div>
            ) : e === MORE ? (
              others && (
                <div key={MORE} className="sb-part">
                  <div className="sb-row" data-fixed="">
                    <div className="sb-label">
                      <button className="fold-title" aria-expanded={moreOpen} onClick={() => setGroupClosed(board.me, "sidebar-more", moreOpen)}>
                        {tr("更多")}
                        <span className="chev">
                          <Icon of={ChevronDown} size={16} />
                        </span>
                      </button>
                    </div>
                  </div>
                  <Fold open={moreOpen}>{more.map(items)}</Fold>
                </div>
              )
            ) : (
              e !== TAB && items(e)
            ),
          )}
        </div>
        {!wide && tree}
      </div>
      <div className="sb-foot">
        {local.inLocalMode() ? <LocalFoot on={at === "settings"} go={go} /> : <Foot on={at === "settings"} go={go} sub={null} />}
      </div>
    </div>
  );
}

/** The tree of folders in what scrolls, `scroll`: the root first, with the folders inside it; then each folder others share
 * with the user, which stays where it is, with who shares it. `at` is the folder whose page is shown, `null` for the root. */
function Tree({ scroll, at, go }: { scroll: RefObject<HTMLDivElement | null>; at: FolderId | null | undefined; go(to: string): void }) {
  const { board } = useView();
  const collapsed = useClosedFolders(board.me);
  // Folded all the way, whether or not the root is: folding them all leaves it open, showing the first level.
  const nested = board.folderTree().filter((f) => f !== null && board.subfolders(f).length > 0);
  const folded = nested.every((f) => collapsed.has(f));
  const place = usePlaceFolder();
  useTreeDrag(scroll, {
    canPlace: (folder, parent) => board.canMove(folder, parent),
    place,
    unfold: (id) => setFolderClosed(board.me, id, false),
  });
  const tree = (id: FolderId | null, parent: FolderId | null, depth: number): ReactNode => {
    const kids = board.subfolders(id);
    const open = !collapsed.has(id);
    const count = board.within(id).filter((t) => t.done_at === null).length;
    const theirs = id && sharer(board, id);
    return (
      <div key={id ?? "root"}>
        <FolderContextMenu folder={id}>
          <button
            className={`sb-item${at === id ? " on" : ""}`}
            style={{ paddingLeft: 10 + depth * 12 }}
            data-into={id ?? ""}
            data-parent={parent ?? ""}
            data-depth={depth}
            data-fixed={theirs || !board.editable(id) ? "" : undefined}
            data-closed={kids.length && !open ? "" : undefined}
            onClick={() => go(folderUrl(id))}
          >
            <span
              className={`tw${kids.length && open ? " open" : ""}`}
              onClick={(e) => {
                if (!kids.length) return;
                e.stopPropagation();
                setFolderClosed(board.me, id, open);
              }}
            >
              {kids.length > 0 && <Icon of={ChevronRight} size={14} width={2.2} />}
            </span>
            <FolderGlyph board={board} id={id} />
            <span className="truncate">
              <FolderName board={board} id={id} />
            </span>
            <span className="count">{count || ""}</span>
          </button>
        </FolderContextMenu>
        {kids.length > 0 && <Fold open={open}>{kids.map((f) => tree(f.id, id, depth + 1))}</Fold>}
      </div>
    );
  };
  return (
    <div className="sb-part">
      <div className="sb-label">
        {tr("文件夹")}
        {nested.length > 0 && (
          <Tip label={folded ? tr("全部展开") : tr("全部收起")}>
            <button className="icon-btn sb-fold" onClick={() => setClosedFolders(board.me, folded ? [] : nested)}>
              <Icon of={folded ? ChevronsUpDown : ChevronsDownUp} size={16} />
            </button>
          </Tip>
        )}
      </div>
      {tree(null, null, 0)}
      {board.sharedWithMe().length > 0 && (
        <div data-theirs>
          <div className="sb-label">{tr("共享给我")}</div>
          {board.sharedWithMe().map((f) => tree(f.id, null, 0))}
        </div>
      )}
      <ArchivedTree
        item={(id) => (
          <FolderContextMenu key={id} folder={id}>
            <button className={`sb-item away${at === id ? " on" : ""}`} style={{ paddingLeft: 10 }} onClick={() => go(folderUrl(id))}>
              <span className="tw" />
              <FolderGlyph board={board} id={id} />
              <span className="truncate">{board.place(id)}</span>
              <span className="count">{board.within(id).filter((t) => t.done_at === null).length || ""}</span>
            </button>
          </FolderContextMenu>
        )}
      />
    </div>
  );
}

/** The sidebar's bottom row: the user, who opens the settings, and the lock. */
function Foot({ on, go, sub, children }: { on: boolean; go(to: string): void; sub: { text: string; warn: boolean } | null; children?: ReactNode }) {
  const { user } = useSession();
  const { text, warn } = useUnsent() ?? sub ?? { text: tr("账号和设置"), warn: false };
  const lock = usePrivacyLock();
  return (
    <>
      <button className={`sb-user${on ? " on" : ""}`} onClick={() => go(settingsUrl())}>
        <span className="avatar">{[...user.display_name][0]}</span>
        <span className="folder-main">
          <span>{user.display_name}</span>
          <span className={`folder-sub full${warn ? " warn" : ""}`}>{text}</span>
        </span>
      </button>
      {children}
      {lock && (
        <Tip label={tr("锁定")}>
          <button className="icon-btn" onClick={lockNow}>
            <Icon of={Lock} size={18} />
          </button>
        </Tip>
      )}
    </>
  );
}

/** In local mode, how syncing through a drive goes, under the name, and syncing now (docs/ui.md#同步状态);
 * apart, as it is looked at every few seconds. */
function LocalFoot({ on, go }: { on: boolean; go(to: string): void }) {
  const shown = useSyncNow();
  return (
    <Foot on={on} go={go} sub={shown}>
      {shown && !shown.stopped && (
        <Tip label={tr("立即同步")}>
          <button className={`icon-btn${shown.busy ? " spin" : ""}`} onClick={() => void shown.sync()}>
            <Icon of={RefreshCw} size={18} />
          </button>
        </Tip>
      )}
    </Foot>
  );
}
