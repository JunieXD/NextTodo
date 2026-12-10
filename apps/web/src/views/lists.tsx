// The bodies of the main pages: what is next, what is done, a folder (the root too), search results.

import { ChevronRight, FolderPlus, Folders, List, Workflow } from "lucide-react";
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Folder } from "../api/types/Folder";
import type { FolderId } from "../api/types/FolderId";
import type { Task } from "../api/types/Task";
import { type Board, keptEnded } from "../domain/board";
import { finds, searching } from "../domain/tags";
import { dueKind, formatDay, upperFirst } from "../domain/dates";
import { usePrefs, useView } from "../session";
import { widgetLabel } from "../desktop";
import { useKept } from "../kept";
import { madeWithin, narrows, readyIn, setFilter, useFilter, useWithin } from "../next-filter";
import { Fold, FoldTitle } from "../ui/fold";
import { Select, Seg } from "../ui/controls";
import { type PluginPageOf, usePluginViews } from "../plugins/here";
import { Tip } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { useWide } from "../ui/hooks";
import { useTaskActions } from "./actions";
import { useListed } from "./batch";
import { Chain, useChains } from "./chain";
import { type DueGroup, type FolderGroup, setGroupClosed, useClosedGroups } from "./closed-groups";
import { moved, useRowDrag } from "./drag";
import { useNewFolder, usePlaceFolder } from "./FolderMenu";
import { useMarking, useMarks } from "./marks";
import { type FolderView, folderUrl, pluginViewKey, useFolderView, useSelection, useShowing } from "./nav";
import { said } from "./plugin-switches";
import { JobRows } from "./jobs";
import { folderGroups } from "./pickers";
import { FolderRow, RailList, TaskRow } from "./rows";
import { StartTip } from "./start-tip";
import { tr } from "../i18n";
import { PluginPanels } from "./PluginPanels";

const GROUPS: [DueGroup, string, string][] = [
  ["overdue", tr("已逾期"), "overdue"],
  ["today", tr("今天"), "today"],
  ["week", tr("7 天内"), ""],
  ["later", tr("以后"), ""],
  ["none", tr("无截止时间"), ""],
];

const BY_FOLDER = "nexttodo.nextByFolder";

/** Whether “接下来” is grouped by folder rather than by when due, as picked on this device; not in a
 * desktop widget, which has no such choice. */
function useByFolder(): [boolean, (on: boolean) => void] {
  const [on, keep] = useKept(BY_FOLDER);
  return [on === "on" && widgetLabel === null, (v) => keep(v ? "on" : "off")];
}

/** The button in “接下来”'s title row grouping it by folder, pressed while it does. */
export function ByFolderButton() {
  const [on, set] = useByFolder();
  return (
    <Tip label={tr("按文件夹分组")}>
      <button type="button" className="icon-btn" aria-pressed={on} onClick={() => set(!on)}>
        <Icon of={Folders} />
      </button>
    </Tip>
  );
}

/** `tasks`, in their order, by folder: in the order of the folder tree, those others share with the user
 * last. */
function inFolders(board: Board, tasks: Task[]): [FolderGroup, string, string, Task[]][] {
  const of = new Map<FolderId | null, Task[]>();
  for (const t of tasks) of.set(t.folder_id, [...(of.get(t.folder_id) ?? []), t]);
  const { mine, theirs } = folderGroups(board);
  return [...mine, ...theirs].filter((f) => of.has(f)).map((f) => [`folder:${f ?? "root"}`, board.place(f), "", of.get(f)!]);
}

/** Tasks that can be done now, grouped by when they are due, or by folder. */
export function NextBody({ now }: { now: Date }) {
  const { board } = useView();
  const { linger, leaving } = useMarks();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const filter = useFilter(board, "next");
  // In a desktop widget, by when they are due too.
  const within = useWithin(board.me);
  const ready = readyIn(board, filter).filter(madeWithin(board, within, now));
  const lingering = [...linger.keys()].map((id) => board.task(id)).filter((t): t is Task => !!t && t.done_at !== null);
  // The deadline of a task after it that it is to make (docs/design/dates.md#后续的截止); one lingering, as
  // it was listed by.
  const by = (t: Task) => (t.done_at === null ? board.dueBy().get(t.id) : linger.get(t.id));
  const [byFolder] = useByFolder();
  const closed = useClosedGroups(board.me);
  const chains = useChains(board);
  const listed = board.byDue([...ready, ...lingering], (t) => by(t) ?? t);
  const kind = (t: Task): DueGroup => {
    const due = (by(t) ?? t).due;
    return due ? dueKind(due, now) : "none";
  };
  const groups = byFolder
    ? inFolders(board, listed)
    : GROUPS.map(([g, label, cls]): [DueGroup, string, string, Task[]] => [g, label, cls, listed.filter((t) => kind(t) === g)]).filter(([, , , tasks]) => tasks.length > 0);
  // Every job not done yet, wherever it was submitted.
  const jobs = board.snapshot.ai_jobs;
  const none = within === undefined ? undefined : within === 7 ? tr("7 天内暂无要截止的可做事项") : tr("今天暂无要截止的可做事项");
  return (
    <>
      {within === undefined && <PluginPanels at="next" />}
      <StartTip ready={ready} now={now} />
      {jobs.length > 0 && (
        <section>
          <h2 className="group-title">{tr("AI 整理")}</h2>
          <div className="group">
            <JobRows jobs={jobs} board={board} path />
          </div>
        </section>
      )}
      {!groups.length && !jobs.length && !narrows(filter) && (
        <p className="empty">{none ?? tr("暂无可做的事项。可在文件夹中添加，或让 agent 拆分计划。")}</p>
      )}
      {!groups.length && narrows(filter) && (
        <div className="empty">
          <p>{none ?? (filter.tags.length ? tr("暂无符合筛选的可做事项") : tr("这些文件夹中暂无可做的事项"))}</p>
          <button className="text-btn" onClick={() => setFilter(board.me, "next", { folders: [null], tags: [] })}>
            {tr("查看全部")}
          </button>
        </div>
      )}
      {groups.map(([g, label, cls, tasks]) => {
        const open = !closed.has(g);
        return (
          <section key={g}>
            <FoldTitle label={label} className={cls} open={open} folded={tr("{{count}} 项", { count: tasks.length })} onToggle={() => setGroupClosed(board.me, g, open)} />
            <Fold open={open}>
              <div className="group">
                {tasks.map((t) => {
                  const follows = t.done_at === null && board.after(t).some((a) => a.done_at === null);
                  const unfolded = follows && chains.open.has(t.id);
                  return (
                    <Fragment key={t.id}>
                      <TaskRow
                        task={t}
                        board={board}
                        now={now}
                        path
                        underFolder={byFolder}
                        step
                        dueBy={by(t)}
                        leaving={leaving.has(t.id) && t.done_at !== null}
                        selected={selected === t.id}
                        chain={follows ? { open: unfolded, toggle: () => chains.toggle(t) } : undefined}
                        actions={actions}
                      />
                      <Fold open={unfolded}>
                        <Chain task={t} board={board} now={now} selected={selected} actions={actions} />
                      </Fold>
                    </Fragment>
                  );
                })}
              </div>
            </Fold>
          </section>
        );
      })}
    </>
  );
}

/** A folder's subfolders and tasks. The root always lists its folders, with a row to make one. */
export function FolderBody({ folder, now }: { folder: FolderId | null; now: Date }) {
  const { board } = useView();
  const { linger, leaving } = useMarks();
  const marking = useMarking();
  const [showing, revealed] = useShowing(folder);
  const prefs = usePrefs();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const [doneOpen, setDoneOpen] = useState(false);
  const subs = board.subfolders(folder);
  // Pending tasks in dependency order, with those ended kept in place among them.
  const finished = board.tasksIn(folder).filter((t) => t.done_at !== null);
  const { shown, folding } = keptEnded(board, finished, prefs.keep_done ?? 0, prefs.keep_chains === true, new Set(linger.keys()), leaving);
  const open = board.order(
    board.contents(folder).filter((t) => t.done_at === null || shown.has(t.id)),
    (t) => t.done_at === null,
  );
  const done = finished.filter((t) => !shown.has(t.id));
  // A task to show here: in the middle, flashing, out of the folded completed ones if it is one of them.
  if (showing && !doneOpen && done.some((t) => t.id === showing.id)) setDoneOpen(true);
  const show = showing?.id;
  useEffect(() => {
    if (!show) return;
    document.querySelector(`[data-task="${show}"]`)?.scrollIntoView({ block: "center" });
    marking.flash([show]);
    revealed();
  }, [show, marking, revealed]);
  const jobs = board.snapshot.ai_jobs.filter((j) => j.folder_id === folder);
  // On a computer, the folders others share are in the sidebar.
  const wide = useWide();
  const theirs = folder === null && !wide ? board.sharedWithMe() : [];
  const [, navigate] = useLocation();
  useListed(doneOpen ? [...open, ...done] : open);
  return (
    <>
      {(subs.length > 0 || folder === null) && (
        <>
          <h2 className="group-title">{tr("文件夹")}</h2>
          <FolderList folder={folder} folders={subs} />
        </>
      )}
      {theirs.length > 0 && (
        <>
          <h2 className="group-title">{tr("共享给我")}</h2>
          <div className="group">
            {theirs.map((f) => (
              <FolderRow key={f.id} folder={f} board={board} onOpen={() => navigate(folderUrl(f.id))} />
            ))}
          </div>
        </>
      )}
      {open.length + done.length + jobs.length > 0 ? (
        <>
          <h2 className="group-title">
            <span>{tr("事项")}</span>
            <span>{tr("{{count}} 项可做", { count: open.filter((t) => board.status(t) === "ready").length })}</span>
          </h2>
          <div className="group">
            {jobs.length > 0 && <JobRows jobs={jobs} board={board} />}
            {open.length > 0 && <RailList tasks={open} folding={folding} board={board} now={now} selected={selected} actions={actions} />}
            {done.length > 0 && (
              <button className={`row done-toggle${doneOpen ? " open" : ""}`} onClick={() => setDoneOpen(!doneOpen)}>
                <div className="row-inner">
                  {tr("已完成 {{count}} 项", { count: done.length })}
                  <span className="chev">
                    <Icon of={ChevronRight} size={18} />
                  </span>
                </div>
              </button>
            )}
            <Fold open={doneOpen} instant={showing !== null}>
              {done.map((t) => (
                <TaskRow key={t.id} task={t} board={board} now={now} batchable selected={selected === t.id} actions={actions} />
              ))}
            </Fold>
          </div>
        </>
      ) : (
        subs.length === 0 && <p className="empty">{board.editable(folder) ? tr("暂无事项。可在下方输入，或让 agent 拆分计划。") : tr("暂无事项")}</p>
      )}
    </>
  );
}

/** The folders in `folder`, which can be dragged into another order or into one another unless it is
 * shared with the user only to view; in the root, also a row to make one. */
function FolderList({ folder, folders }: { folder: FolderId | null; folders: Folder[] }) {
  const { board } = useView();
  const [, navigate] = useLocation();
  const newFolder = useNewFolder();
  const place = usePlaceFolder();
  const list = useRef<HTMLDivElement>(null);
  useRowDrag(list, ".folder-row", {
    places: (from) => folders.map((_, at) => ({ at, rows: () => moved(folders.length, from, at) })),
    drop: (from, to) => place(folders[from].id, folder, folders.filter((_, i) => i !== from)[to]?.id ?? null),
    canInto: (from, into) => into !== folder && board.canMove(folders[from].id, into),
    into: (from, into) => place(folders[from].id, into, null),
    off: !board.editable(folder),
  });
  return (
    <div className="group reorderable" ref={list}>
      {folders.map((f) => (
        <FolderRow key={f.id} folder={f} board={board} onOpen={() => navigate(folderUrl(f.id))} />
      ))}
      {folder === null && (
        <button className="row add-row" onClick={() => newFolder(null)}>
          <div className="row-inner">
            <span className="folder-glyph">
              <Icon of={FolderPlus} size={22} />
            </span>
            {tr("新建文件夹")}
          </div>
        </button>
      )}
    </div>
  );
}

/** How folder `folder` shows here: as chosen, but as a list for a plugin's view not here now, and at the
 * root, which plugins' views are not for. */
export function useShownView(folder: FolderId | null): "list" | "graph" | PluginPageOf {
  const [view] = useFolderView();
  const views = usePluginViews();
  if (view === "list" || view === "graph") return view;
  return (folder !== null && views.find((v) => pluginViewKey(v.plugin.id, v.page.id) === view)) || "list";
}

/** The switch between the views of `folder`: on a phone a select, once plugins add views to the two. */
export function FolderViewSeg({ folder }: { folder: FolderId | null }) {
  const [, setView] = useFolderView();
  const shown = useShownView(folder);
  const views = usePluginViews();
  const wide = useWide();
  const value = typeof shown === "string" ? shown : pluginViewKey(shown.plugin.id, shown.page.id);
  const plugins = folder === null ? [] : views.map((v): [FolderView, string] => [pluginViewKey(v.plugin.id, v.page.id), said(v.page.title)]);
  if (!wide && plugins.length) return <Select label={tr("视图")} items={[["list", tr("列表")], ["graph", tr("关系图")], ...plugins]} value={value} onChange={setView} />;
  return <Seg label={tr("视图")} items={[["list", tr("列表"), List], ["graph", tr("关系图"), Workflow], ...plugins]} value={value} onChange={setView} />;
}

// The graph pulls in React Flow and ELK, so it loads when first shown.
const Graph = lazy(() => import("./Graph"));

export function FolderGraph(props: { folder: FolderId | null; across: boolean; now: Date }) {
  return (
    <Suspense fallback={<div className="graph-area" />}>
      <Graph key={props.folder ?? "root"} {...props} />
    </Suspense>
  );
}

/** The user's completed tasks from every folder, the latest first, by the day they were completed. */
export function DoneBody({ now }: { now: Date }) {
  const { board } = useView();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const days = new Map<string, Task[]>();
  const done = board.snapshot.tasks.filter((t) => t.done_at !== null && board.mine(t)).sort((a, b) => b.done_at! - a.done_at!);
  useListed(done);
  for (const t of done) {
    const day = upperFirst(formatDay(t.done_at!, now));
    days.set(day, [...(days.get(day) ?? []), t]);
  }
  if (!days.size) return <p className="empty">{tr("暂无已完成的事项。")}</p>;
  return [...days].map(([day, tasks]) => (
    <section key={day}>
      <h2 className="group-title">{day}</h2>
      <div className="group">
        {tasks.map((t) => (
          <TaskRow key={t.id} task={t} board={board} now={now} path batchable selected={selected === t.id} actions={actions} />
        ))}
      </div>
    </section>
  ));
}

export function SearchResults({ query, now }: { query: string; now: Date }) {
  const { board } = useView();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const q = searching(query);
  const hits = board
    .sort(board.snapshot.tasks.filter((t) => finds(q, t)))
    .sort((a, b) => Number(a.done_at !== null) - Number(b.done_at !== null));
  if (!hits.length) return <p className="empty">{tr("未找到符合“{{v1}}”的事项。", { v1: query.trim() })}</p>;
  return (
    <>
      <h2 className="group-title">{tr("{{count}} 个结果", { count: hits.length })}</h2>
      <div className="group">
        {hits.map((t) => (
          <TaskRow key={t.id} task={t} board={board} now={now} path selected={selected === t.id} actions={actions} />
        ))}
      </div>
    </>
  );
}
