// The bodies of the main pages: what is next, or what a saved filter picks, what is done, a folder (the root too),
// search results.

import { ChevronsDownUp, FolderPlus, Folders, ListChecks, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "wouter";
import type { Folder } from "../api/types/Folder";
import type { Op } from "../api/types/Op";
import type { FolderId } from "../api/types/FolderId";
import type { AiJob } from "../api/types/AiJob";
import type { Tag } from "../api/types/Tag";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import { type Board, keptEnded, makes } from "../domain/board";
import type { FilterPageId } from "../api/types/FilterPageId";
import { find, findFolders, names, numbers, searching } from "../domain/search";
import { inLists } from "../domain/jobs";
import { grouped } from "../domain/tags";
import { foldable } from "../domain/folds";
import { nextMoves } from "../domain/reorder";
import { doneByDay, doneInOrder, doneKey, endedByDay, withoutJust } from "../domain/calendar";
import { day, daysFrom, dueKind, formatDay, isoDate, upperFirst } from "../domain/dates";
import { useCommit, usePrefs, useView } from "../session";
import { widgetGroupingKey, widgetLabel } from "../desktop";
import { useKept, useKeptOn } from "../kept";
import { NO_FILTER, type NextFilter, type PagedFilter, doneIn, endedIn, foldersGone, narrows, narrowsWithin, readyIn, setFilter, useListedBy, waitingIn } from "../next-filter";
import { Batches, More, ROWS_AT_ONCE } from "../ui/batches";
import { useDrawn } from "../ui/places";
import { Fold, FoldTitle, GroupTitle, RowFold } from "../ui/fold";
import { Select, Seg } from "../ui/controls";
import { type PluginPageOf, usePluginViews } from "../plugins/here";
import { Tip, useFeedback } from "../ui/feedback";
import { Clock, Done, Folder as FolderIcon, Icon, List, Tag as TagIcon, Workflow } from "../ui/icons";
import { MenuButton, type MenuItem } from "../ui/menu";
import { useLookFor } from "../ui/hits";
import { useWide } from "../ui/hooks";
import { later } from "../ui/later";
import { useTaskActions } from "./actions";
import { useOpenAttachment } from "./attachments";
import { rankBy, useBadgeSorts } from "./badge-sort";
import { BatchButton, GroupChoice, useBatch, useChoice, useFinding, useListed } from "./batch";
import { Chain, goesOn, useChains, useFoldedChains } from "./chain";
import { type DueGroup, type FolderGroup, type PageGroup, type TagsGroup, setGroupClosed, useClosedGroups } from "./closed-groups";
import { moved, nearest, useIntoDrag, useRowDrag } from "./drag";
import { useNewFolder, usePlaceFolder } from "./FolderMenu";
import { EditFilter } from "./filter";
import { ArchivedFolders } from "./archived";
import { FirstPlan } from "./first-plan";
import { useJustDone, useMarking, useMarks } from "./marks";
import { useTags } from "./tags";
import { type FolderView, deletedUrl, folderUrl, pluginViewKey, useFolderView, useSelection, useShowing } from "./nav";
import { useWalk } from "./overdue";
import { said } from "./plugin-switches";
import { JobRows } from "./jobs";
import { foldAway, setFolderOpen, useOpenFolders } from "./open-folders";
import { type ChainButton, FolderRow, RailList, TaskRow, TimeDoneRow, useTasksInto } from "./rows";
import { NextTips } from "./next-tips";
import { tr } from "../i18n";
import { PluginPanels } from "./PluginPanels";
import { EmptyArt } from "../ui/theme-art";

/** A group of rows, by its key: its title, the title's class, its tasks. */
type RowGroup = [DueGroup | PageGroup | FolderGroup | TagsGroup, string, string, Task[]];

const GROUPS: [DueGroup, string, string][] = [
  ["overdue", tr("已逾期"), "overdue"],
  ["today", tr("今天"), "today"],
  ["week", tr("7 天内"), ""],
  ["later", tr("以后"), ""],
  ["none", tr("无截止时间"), ""],
];

/** Where a switch of “接下来”'s is kept, or of the page of a filter apart, as its page's id is no user's alone. */
const keptOf = (key: string, page?: FilterPageId) => (page ? `${key}:${page}` : key);

/** What “接下来” or the page of a filter is grouped by, as picked on this device, in each desktop widget apart for “接下来”:
 * kept with `folder` as `on` and `due` as `off`, as when there was a switch for by folder alone. */
type Grouping = "due" | "folder" | "tag" | "none";

function useGrouping(page?: FilterPageId): [Grouping, (by: Grouping) => void] {
  const [kept, keep] = useKept(widgetLabel && !page ? widgetGroupingKey(widgetLabel) : keptOf("nexttodo.nextByFolder", page));
  return [kept === "on" ? "folder" : kept === "tag" || kept === "none" ? kept : "due", (to) => keep(to === "folder" ? "on" : to === "due" ? "off" : to)];
}

const GROUPINGS: [Grouping, LucideIcon, string][] = [
  ["due", Clock, tr("按截止")],
  ["folder", FolderIcon, tr("按文件夹")],
  ["tag", TagIcon, tr("按标签")],
  ["none", List, tr("不分组")],
];

/** What “接下来” or filter `of`'s page is grouped by, and the menu's items for picking it. */
function useGroupings(of?: PagedFilter): [by: Grouping, items: MenuItem[]] {
  const [by, set] = useGrouping(of?.page);
  return [by, GROUPINGS.map(([to, icon, label]) => ({ icon, label, checked: by === to, onSelect: () => set(to) }))];
}

/** The button in the title row of “接下来” or of filter `of`'s page: what it is grouped by. */
export function GroupingButton({ of }: { of?: PagedFilter }) {
  const [by, items] = useGroupings(of);
  return (
    <MenuButton label={tr("分组")} className={`icon-btn${by === "due" ? "" : " on"}`} items={items}>
      <Icon of={Folders} />
    </MenuButton>
  );
}

/** Whether “接下来” or filter `of`'s page has a task to choose. */
function useSome(of?: PagedFilter) {
  const { board } = useView();
  const filter = useListedBy(board, of);
  return readyIn(board, filter).length > 0 || (!!of && waitingIn(board, filter).length > 0);
}

/** 批量操作 on “接下来” or on filter `of`'s page, when there is something to choose. */
export const NextBatchButton = ({ of }: { of?: PagedFilter }) => useSome(of) && <BatchButton />;

/** A phone's “…” in the title row of “接下来” or of filter `of`'s page, for what a computer has buttons of their own for. */
export function NextMenu({ of }: { of?: PagedFilter }) {
  const [by, groupings] = useGroupings(of);
  const some = useSome(of);
  const batch = useBatch();
  const [, navigate] = useLocation();
  const items: MenuItem[] = [
    { icon: Folders, label: tr("分组"), hint: GROUPINGS.find(([g]) => g === by)![2], items: groupings },
    ...(some ? [{ icon: ListChecks, label: tr("批量操作"), onSelect: batch.start }] : []),
    ...(of ? [] : [doneItem(navigate)]),
  ];
  return <MenuButton label={tr("更多")} items={items} />;
}

/** The way to “已完成” in a phone's “…”. */
export const doneItem = (navigate: (to: string) => void): MenuItem => ({ icon: Done, label: tr("已完成"), apart: true, onSelect: () => navigate("/done") });

/** The day `n` days after `now`'s, as its group is titled: `明天`, `12月25日 周五`. */
function dayAfter(now: Date, n: number) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  return n === 1 ? tr("明天") : formatDay(date.getTime(), now);
}

/** `tasks`, in their order, by folder: in the order of the folder tree, those others share with the user
 * last; those of plugins' folders out of the folder tree too. */
function inFolders(board: Board, tasks: Task[]): [FolderGroup, string, string, Task[]][] {
  const of = new Map<FolderId | null, Task[]>();
  for (const t of tasks) of.set(t.folder_id, [...(of.get(t.folder_id) ?? []), t]);
  return board.everyFolder().filter((f) => of.has(f)).map((f) => [`folder:${f ?? "root"}`, board.place(f), "", of.get(f)!]);
}

/** `tasks`, in their order, by the first tag of each, in the order the user's `tags` are listed; those without last. */
function byTags(tasks: Task[], tags: Tag[]): RowGroup[] {
  const rank = new Map(tags.map((g, i) => [g, i]));
  const at = (g: Tag) => rank.get(g) ?? Infinity;
  const of = (t: Task) => (t.tags ?? []).reduce<Tag | null>((first, g) => (first === null || at(g) < at(first) ? g : first), null);
  const groups = [...new Set(tasks.map(of))].sort((a, b) => (a === null ? Infinity : at(a)) - (b === null ? Infinity : at(b)) || Number(a === null) - Number(b === null));
  return groups.map((g) => [`tag:${g ?? ""}`, g === null ? tr("无标签") : `#${g}`, "", tasks.filter((t) => of(t) === g)]);
}

const drawers = new Set<(id: TaskId) => void>();

/** Draws the rows of “接下来”, or of a filter's page, down to task `id`'s, to be brought into sight: the rest of a long list is drawn as it
 * is scrolled to. */
export const drawDownTo = (id: TaskId) => drawers.forEach((draw) => draw(id));

/** Tasks that can be done now, grouped by when they are due, by folder, by tag or not at all. On filter `of`'s page
 * (docs/ui/pages.md#筛选页面), those it picks, each day after today apart where it picks by those, and after them
 * those that can't be done yet. */
export function NextBody({ now, of }: { now: Date; of?: PagedFilter }) {
  const { board } = useView();
  const { linger, was, leaving } = useMarks();
  const prefs = usePrefs();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const filter = useListedBy(board, of);
  const choice = useChoice();
  // A repeating task's next time once its time just done has gone, which meanwhile is where it was.
  const come = (t: Task) => choice.on || !was.has(t.id);
  const ready = readyIn(board, filter).filter(come);
  // Not while tasks are being chosen, which those done are not among.
  const lingering = choice.on ? [] : [...linger.keys()].map((id) => was.get(id) ?? board.task(id)).filter((t): t is Task => !!t && t.done_at !== null);
  // Done while it still waited, it stays among those.
  const waited = (t: Task) => of !== undefined && (board.waitingOn(t) > 0 || board.notStarted(t));
  // Those ended staying in place while their chains go on, as in a folder (docs/ui/settings.md), and of them
  // and those just ended those folding away now; a repeating task's time just done goes as it came.
  const keepChains = prefs.keep_chains === true && !choice.on;
  const ended = [...lingering.filter((t) => !was.has(t.id)), ...(keepChains ? endedIn(board, filter).filter((t) => !linger.has(t.id)) : [])];
  const kept = keptEnded(board, 0, keepChains, new Set(linger.keys()), leaving)(ended);
  const staying = ended.filter((t) => kept.shown.has(t.id) && !linger.has(t.id));
  // The deadline of a task after it that it is to make (docs/design/dates.md#后续的截止); one lingering, as
  // it was listed by; one staying, as before it ended.
  const by = (t: Task) => (t.done_at === null ? board.dueBy().get(t.id) : linger.has(t.id) ? linger.get(t.id) : board.endedBy().get(t.id));
  const [grouping] = useGrouping(of?.page);
  const byFolder = grouping === "folder";
  const tags = useTags();
  const closed = useClosedGroups(board.me, of?.page);
  const fold = (g: RowGroup[0], close: boolean) => setGroupClosed(board.me, g, close, of?.page);
  const [unfoldedChains, turnChain] = useChains(board);
  const listed = board.byDue([...ready, ...lingering.filter((t) => !waited(t)), ...staying], (t) => by(t) ?? t);
  const held = of ? waitingIn(board, filter).filter(come) : [];
  const waiting = board.byDue([...held.filter((t) => !t.paused), ...lingering.filter(waited)], (t) => by(t) ?? t);
  const paused = held.filter((t) => t.paused);
  const daily = of !== undefined && (filter.due === "tomorrow" || filter.due === "week");
  const kind = (t: Task): DueGroup | PageGroup => {
    const s = by(t);
    const due = s ? makes(s) : t.due;
    if (!due) return "none";
    const away = daysFrom(now, due.date);
    return daily && away > 0 ? `in:${away}` : dueKind(due, now);
  };
  const doneToday = useDoneToday(now, filter, choice.on, new Set(staying.map((t) => t.id)), of?.page);
  const byKind = (): RowGroup[] => {
    const at = listed.map(kind);
    // By day, those there are, after the overdue and today's; those with no deadline last.
    const days = [...new Set(at)].flatMap((g) => (g.startsWith("in:") ? [Number(g.slice(3))] : [])).sort((a, b) => a - b);
    const kinds: [DueGroup | PageGroup, string, string][] = [
      ...GROUPS.filter(([g]) => !daily || g === "overdue" || g === "today"),
      ...days.map((n): [PageGroup, string, string] => [`in:${n}`, dayAfter(now, n), ""]),
      ...GROUPS.filter(([g]) => daily && g === "none"),
    ];
    return kinds.map(([g, label, cls]): RowGroup => [g, label, cls, listed.filter((_, i) => at[i] === g)]).filter(([, , , tasks]) => tasks.length > 0);
  };
  const sorted = (of: Task[]): RowGroup[] => (byFolder ? inFolders(board, of) : byTags(of, grouped(tags, prefs.tag_styles ?? []).flatMap(([, list]) => list.map((u) => u.name))));
  const last: RowGroup[] = ([["waiting", tr("等待中"), "", waiting], ["paused", tr("已暂停"), "", paused]] satisfies RowGroup[]).filter(([, , , tasks]) => tasks.length > 0);
  // On a page of what can't be done yet alone, that is what is grouped.
  const groups: RowGroup[] =
    byFolder || grouping === "tag"
      ? filter.state === "waiting"
        ? [...sorted(waiting), ...last.filter(([g]) => g === "paused")]
        : [...sorted(listed), ...last]
      : grouping === "none"
        ? [...(listed.length > 0 ? [["all", waiting.length ? tr("可做") : "", "", listed] satisfies RowGroup] : []), ...last]
        : [...byKind(), ...last];
  const due = (g: DueGroup) => groups.find(([key]) => key === g)?.[3] ?? [];
  const walk = useWalk(due("overdue"), due("today"), now);
  const empty = groups.length === 0;
  // Drawn so far: the groups, with their rows, up to `shown` of them in all.
  const [shown, setShown] = useDrawn(ROWS_AT_ONCE, "open");
  const drawn: [RowGroup, Task[]][] = [];
  let left = shown;
  for (const group of groups) {
    if (left <= 0) break;
    const rows = closed.has(group[0]) ? group[3] : group[3].slice(0, left);
    if (!closed.has(group[0])) left -= rows.length;
    drawn.push([group, rows]);
  }
  const more = drawn.length < groups.length || drawn.some(([group, rows]) => rows.length < group[3].length);
  const unfolded = groups.flatMap(([g, , , tasks]) => (closed.has(g) ? [] : tasks));
  // Chosen all, or a group at once (docs/ui/batch.md), as unfolded, drawn yet or not.
  useListed(unfolded);
  useEffect(() => {
    const draw = (id: TaskId) => {
      const at = unfolded.findIndex((t) => t.id === id);
      if (at >= shown) flushSync(() => setShown(at + ROWS_AT_ONCE));
    };
    drawers.add(draw);
    return () => void drawers.delete(draw);
  });
  // Every job not done yet, wherever it was submitted; on a filter's page, of its folders.
  const jobs = board.snapshot.ai_jobs.filter((j) => inLists(j) && (!of || board.picks(j.folder_id ?? null, filter, true)));
  return (
    <>
      {!of && (
        <>
          {/* Not in a desktop widget set to those of some day. */}
          {(!widgetLabel || filter.due === undefined) && <PluginPanels at="next" view={{ byFolder }} />}
          <NextTips ready={ready} now={now} />
        </>
      )}
      {jobs.length > 0 && (
        <section>
          <h2 className="group-title">{tr("AI 整理")}</h2>
          <div className="group">
            <JobRows jobs={jobs} board={board} path />
          </div>
        </section>
      )}
      {empty &&
        (of ? (
          <PageEmpty of={of} />
        ) : narrows(filter) ? (
          <div className="empty">
            <EmptyArt />
            <p>{narrowsWithin(filter) ? tr("暂无符合筛选的可做事项") : tr("这些文件夹中暂无可做的事项")}</p>
            {/* A desktop widget lists what it is set to, today's say, and is often empty: not to be set anew by a tap here. */}
            {!widgetLabel && (
              <button className="text-btn" onClick={() => setFilter(board.me, "next", NO_FILTER)}>
                {tr("查看全部")}
              </button>
            )}
          </div>
        ) : (
          !jobs.length &&
          (!widgetLabel && !board.snapshot.tasks.length ? (
            <FirstPlan />
          ) : (
            <p className="empty">
              <EmptyArt />
              {tr("暂无可做的事项。可在文件夹中添加，或让 agent 拆分计划。")}
            </p>
          ))
        ))}
      {drawn.map(([[g, label, cls, tasks], rows]) => {
        const open = !closed.has(g);
        const waits = g === "waiting" || filter.state === "waiting";
        const follows = (t: Task) => !waits && t.done_at === null && board.after(t).some((a) => a.done_at === null && goesOn(board)(a));
        const unfolds = (t: Task | undefined) => t !== undefined && unfoldedChains.has(t.id) && follows(t);
        const list = rows.map((t, i) => {
          const unfolded = unfolds(t);
          return (
            <Fragment key={t.id}>
              <TaskRow
                task={t}
                board={board}
                now={now}
                path
                underFolder={byFolder && g !== "waiting"}
                step
                // Not in a desktop widget, which keeps to its view; nor one done a moment ago, lingering.
                batchable={widgetLabel === null && t.done_at === null}
                dueBy={by(t)}
                leaving={t.done_at !== null && (was.has(t.id) ? leaving.has(t.id) : kept.folding.has(t.id))}
                selected={selected === t.id}
                above={unfolds(rows[i - 1]) ? undefined : rows[i - 1]}
                below={unfolded ? undefined : rows[i + 1]}
                chain={follows(t) ? { open: unfolded, toggle: () => turnChain(t.id) } : undefined}
                actions={actions}
              />
              <Fold open={unfolded}>
                <Chain task={t} board={board} now={now} selected={selected} actions={actions} off={choice.on} />
              </Fold>
            </Fragment>
          );
        });
        return (
          <section key={g}>
            {/* The only one, not grouped: under the page's own title. */}
            {!label ? null : choice.on ? (
              <GroupChoice label={label} className={cls} tasks={tasks} open={open} onOpen={() => fold(g, false)} />
            ) : (
              <FoldTitle label={label} className={cls} open={open} count={tr("{{count}} 项", { count: tasks.filter((t) => t.done_at === null).length })} menu={g === "overdue" && walk.act} onToggle={() => fold(g, open)} />
            )}
            <Fold open={open || !label}>
              {waits ? (
                <IntoGroup tasks={rows}>{list}</IntoGroup>
              ) : (
                <NextGroup listed={listed} tasks={rows} by={(t) => by(t) ?? t}>
                  {list}
                </NextGroup>
              )}
            </Fold>
          </section>
        );
      })}
      {more ? (
        <More key={shown} onNear={() => setShown(shown + ROWS_AT_ONCE)} />
      ) : (
        doneToday.done.length > 0 && (
          <div className="group tasks">
            <RowFold label={tr("今天已完成 {{count}} 项", { count: doneToday.done.length })} open={doneToday.open} onToggle={() => doneToday.setOpen(!doneToday.open)}>
              <Batches name="done">
                {doneToday.done.map((d) =>
                  d.record ? (
                    <TimeDoneRow key={doneKey(d)} task={d.task} record={d.record} actions={actions} />
                  ) : (
                    <TaskRow key={d.task.id} task={d.task} board={board} now={now} path selected={selected === d.task.id} actions={actions} />
                  ),
                )}
              </Batches>
            </RowFold>
          </div>
        )
      )}
      {walk.dialog}
    </>
  );
}

/** In place of a filter's page's groups: nothing it picks to do, or none of its folders left to pick from. */
function PageEmpty({ of }: { of: PagedFilter }) {
  const { board } = useView();
  const [editing, setEditing] = useState(false);
  if (!foldersGone(board, of))
    return (
      <p className="empty">
        <EmptyArt />
        {tr("暂无符合条件的事项")}
      </p>
    );
  return (
    <div className="empty">
      <EmptyArt />
      <p>{tr("所选文件夹已不在或已归档")}</p>
      <button className="text-btn" onClick={() => setEditing(true)}>
        {tr("修改筛选")}
      </button>
      {editing && <EditFilter name={of.name} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** What was done `now`'s day that “接下来”, or the page of a filter, `page`, lists last, of what `filter` lets
 * through, folded away unless opened on this device (docs/design.md#接下来): as the calendar has it, but for what
 * still lingers where it was, and those ended `staying` there, the earlier times of one repeating aside; none when
 * `off`. */
function useDoneToday(now: Date, filter: NextFilter, off: boolean, staying: ReadonlySet<TaskId>, page?: FilterPageId) {
  const { board } = useView();
  const just = useJustDone();
  const [open, setOpen] = useKeptOn(keptOf("nexttodo.todayDoneOpen", page));
  const today = off ? [] : doneIn(board, filter, doneByDay(board, (t) => board.mine(t) && board.shows(t.folder_id, "next")).get(isoDate(now)) ?? []);
  return { done: doneInOrder(board, withoutJust(board, today, just).filter((d) => d.record || !staying.has(d.task.id))), open, setOpen };
}

/** What a folder holds to list: its pending tasks in dependency order and its sort, or a plugin's here,
 * with those ended kept in place among them, and the rest ended. Of a chain folded up, only what comes next is `shown`
 * (docs/ui.md#收起一串), and what has not folded away yet. */
function useHeld() {
  const { board } = useView();
  const { linger, was, leaving } = useMarks();
  const marking = useMarking();
  const [foldedUp, turn] = useFoldedChains(board);
  const prefs = usePrefs();
  const kept = keptEnded(board, prefs.keep_done ?? 0, prefs.keep_chains !== false, new Set(linger.keys()), leaving);
  const sortedBy = useBadgeSorts();
  return (folder: FolderId | null) => {
    const finished = board.ended(folder);
    const { shown, folding } = kept(finished);
    const plugin = sortedBy(folder);
    // A repeating task's time just done stays where it was until its next time comes in its place: in order as
    // it was before then, by the deadline it went by, shown done.
    const done = (t: Task) => (!leaving.has(t.id) && was.get(t.id)) || undefined;
    const before = (t: Task) => {
      const d = done(t);
      const by = linger.get(t.id);
      return d ? { ...d, done_at: null, ...(by && { due: makes(by) }) } : t;
    };
    const open = board
      .order(
        board
          .contents(folder)
          .filter((t) => t.done_at === null || shown.has(t.id))
          .map(before),
        (t) => t.done_at === null,
        board.sortBy(folder),
        plugin && rankBy(board, plugin),
      )
      .map((t) => done(t) ?? t);
    const chains = new Map<TaskId, ChainButton>();
    const away = new Set<TaskId>();
    for (const { chain, next, rest } of foldable(board, open, foldedUp)) {
      const up = foldedUp.has(chain);
      // By the last of it, which is there the longest.
      const toggle = () => (marking.folded(rest.map((t) => t.id), !up), turn(rest.at(-1)!));
      next.forEach((t, i) => chains.set(t.id, { open: !up, toggle: i === 0 ? toggle : undefined }));
      if (up) for (const t of rest) away.add(t.id);
    }
    for (const id of away) if (leaving.has(id)) folding.add(id);
    return { open, shown: open.filter((t) => !away.has(t.id) || linger.has(t.id) || leaving.has(t.id)), folding, chains, done: finished.filter((t) => !shown.has(t.id)) };
  };
}

type Held = ReturnType<ReturnType<typeof useHeld>>;
type Holding = { folders: Folder[]; tasks: Held; jobs: AiJob[] };
type Unfolding = ReturnType<typeof useUnfolding>;

/** Which folders are unfolded in place here, and what a folder unfolds to: its folders, its AI jobs and
 * its pending tasks, or nothing when it holds none of them (docs/ui.md#布局). */
function useUnfolding(held: ReturnType<typeof useHeld>) {
  const { board } = useView();
  const opened = useOpenFolders(board.me);
  const holds = (f: FolderId): Holding | null => {
    const tasks = held(f);
    const folders = board.subfolders(f);
    const jobs = board.snapshot.ai_jobs.filter((j) => inLists(j) && j.folder_id === f);
    return folders.length + tasks.open.length + jobs.length > 0 ? { folders, tasks, jobs } : null;
  };
  /** The tasks unfolded under `folders` that can be chosen, in order: not those of folders shared with
   * the user only to view. */
  const choosableUnder = (folders: Folder[]): Task[] =>
    folders.flatMap((f) => {
      const u = opened.has(f.id) ? holds(f.id) : null;
      return u ? [...choosableUnder(u.folders), ...(board.editable(f.id) ? u.tasks.shown : [])] : [];
    });
  return { opened, holds, choosableUnder };
}

/** A folder's subfolders and tasks. The root always lists its folders, with a row to make one. */
export function FolderBody({ folder, now }: { folder: FolderId | null; now: Date }) {
  const { board } = useView();
  const marking = useMarking();
  const [showing, revealed] = useShowing(board, folder);
  const { selected } = useSelection();
  const actions = useTaskActions();
  const [, navigate] = useLocation();
  const [doneOpen, setDoneOpen] = useState(false);
  const subs = board.subfolders(folder);
  const held = useHeld();
  const tasks = held(folder);
  const { open, shown, done } = tasks;
  const unfolding = useUnfolding(held);
  const { opened, holds, choosableUnder } = unfolding;
  // A task to show here: in the middle, flashing, out of the folded completed ones if it is one of them.
  if (showing && !doneOpen && done.some((t) => t.id === showing.id)) setDoneOpen(true);
  const show = showing?.id;
  // Or out of its chain folded up.
  const inside = open.some((t) => t.id === show) && !shown.some((t) => t.id === show);
  const [, turn] = useFoldedChains(board);
  const unfold = useEffectEvent(() => turn(showing!));
  useEffect(() => {
    if (inside) return unfold();
    if (!show) return;
    document.querySelector(`[data-task="${show}"]`)?.scrollIntoView({ block: "center" });
    marking.flash([show]);
    revealed();
  }, [show, inside, marking, revealed]);
  const jobs = board.snapshot.ai_jobs.filter((j) => inLists(j) && j.folder_id === folder);
  // On a computer, the folders others share are in the sidebar.
  const wide = useWide();
  const theirs = folder === null && !wide ? board.sharedWithMe() : [];
  useListed([...choosableUnder(subs), ...choosableUnder(theirs), ...shown, ...(doneOpen ? done : [])]);
  const listed = [...subs, ...theirs];
  const unfolded = listed.some((f) => opened.has(f.id) && holds(f.id));
  const under = (folders: Folder[]): FolderId[] => folders.flatMap((f) => [f.id, ...under(board.subfolders(f.id))]);
  return (
    <>
      <PluginPanels at="folder" folder={folder} />
      {(subs.length > 0 || folder === null) && (
        <>
          <GroupTitle label={tr("文件夹")}>
            {unfolded && (
              <Tip label={tr("全部收起")}>
                <button className="icon-btn fold-all" onClick={() => foldAway(board.me, under(listed))}>
                  <Icon of={ChevronsDownUp} size={16} />
                </button>
              </Tip>
            )}
          </GroupTitle>
          <FolderList folder={folder} folders={subs} depth={0} now={now} unfolding={unfolding} />
        </>
      )}
      {theirs.length > 0 && (
        <>
          <h2 className="group-title">{tr("共享给我")}</h2>
          <div className="group folder-list">
            {theirs.map((f) => (
              <FolderItem key={f.id} folder={f} depth={0} now={now} unfolding={unfolding} />
            ))}
          </div>
        </>
      )}
      {open.length + done.length + jobs.length > 0 ? (
        <>
          <GroupTitle label={tr("事项")} count={board.archived(folder) ? undefined : tr("{{count}} 项可做", { count: open.filter((t) => board.status(t) === "ready").length })} />
          <div className="group tasks">
            {jobs.length > 0 && <JobRows jobs={jobs} board={board} />}
            {open.length > 0 && <RailList {...tasks} show={show} board={board} now={now} selected={selected} actions={actions} />}
            {done.length > 0 && (
              <RowFold label={tr("已完成 {{count}} 项", { count: done.length })} open={doneOpen} instant={showing !== null} onToggle={() => setDoneOpen(!doneOpen)}>
                <Batches name="done" to={done.findIndex((t) => t.id === show)}>
                  {done.map((t) => (
                    <TaskRow key={t.id} task={t} board={board} now={now} batchable selected={selected === t.id} actions={actions} />
                  ))}
                </Batches>
              </RowFold>
            )}
          </div>
        </>
      ) : (
        subs.length === 0 && (
          <p className="empty">
            <EmptyArt />
            {board.takes(folder) ? tr("暂无事项。可直接添加，或让 agent 拆分计划。") : tr("暂无事项")}
          </p>
        )
      )}
      {folder === null && !wide && <ArchivedFolders go={navigate} />}
    </>
  );
}

/** The folders in `folder`, `depth` levels in, which can be dragged into another order or into one
 * another unless it is shared with the user only to view; in the root, also a row to make one. */
function FolderList({ folder, folders, depth, now, unfolding }: { folder: FolderId | null; folders: Folder[]; depth: number; now: Date; unfolding: Unfolding }) {
  const { board } = useView();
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
    <div className={`${depth === 0 ? "group " : ""}reorderable folder-list`} ref={list}>
      {folders.map((f) => (
        <FolderItem key={f.id} folder={f} depth={depth} now={now} unfolding={unfolding} />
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

/** Folder `folder`'s row, and under it what it holds, unfolded in place while it is (docs/ui.md#布局). */
function FolderItem({ folder, depth, now, unfolding }: { folder: Folder; depth: number; now: Date; unfolding: Unfolding }) {
  const { board } = useView();
  const [, navigate] = useLocation();
  const holding = unfolding.holds(folder.id);
  const open = holding !== null && unfolding.opened.has(folder.id);
  return (
    <>
      <FolderRow
        folder={folder}
        board={board}
        depth={depth}
        unfold={holding && { open, toggle: () => setFolderOpen(board.me, folder.id, !open) }}
        onOpen={() => navigate(folderUrl(folder.id))}
      />
      {holding && (
        <Fold open={open}>
          <Unfolded folder={folder.id} holding={holding} depth={depth + 1} now={now} unfolding={unfolding} />
        </Fold>
      )}
    </>
  );
}

/** What folder `folder` holds, `depth` levels in: its folders, then its AI jobs and its pending tasks,
 * which stand where a folder's glyph does at that depth. */
function Unfolded({ folder, holding, depth, now, unfolding }: { folder: FolderId; holding: Holding; depth: number; now: Date; unfolding: Unfolding }) {
  const { board } = useView();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const indent = 12 + 16 * depth;
  return (
    <div className="unfolded" style={{ "--indent": `${indent}px` }}>
      {holding.folders.length > 0 && <FolderList folder={folder} folders={holding.folders} depth={depth} now={now} unfolding={unfolding} />}
      {holding.jobs.length > 0 && <JobRows jobs={holding.jobs} board={board} />}
      {holding.tasks.open.length > 0 && <RailList {...holding.tasks} board={board} now={now} selected={selected} actions={actions} unfolded={{ folder, indent }} />}
    </div>
  );
}

/** How folder `folder` shows here: as chosen, but as a list for a plugin's view not here now or not for it. */
export function useShownView(folder: FolderId | null): "list" | "graph" | PluginPageOf {
  const [view] = useFolderView();
  const views = usePluginViews(folder);
  if (view === "list" || view === "graph") return view;
  return views.find((v) => pluginViewKey(v.plugin.id, v.page.id) === view) ?? "list";
}

/** The switch between the views of `folder`: on a phone a select, once plugins add views to the two. */
export function FolderViewSeg({ folder }: { folder: FolderId | null }) {
  const [, setView] = useFolderView();
  const shown = useShownView(folder);
  const views = usePluginViews(folder);
  const wide = useWide();
  const value = typeof shown === "string" ? shown : pluginViewKey(shown.plugin.id, shown.page.id);
  const plugins = views.map((v): [FolderView, string] => [pluginViewKey(v.plugin.id, v.page.id), said(v.page.title)]);
  if (!wide && plugins.length) return <Select label={tr("视图")} items={[["list", tr("列表")], ["graph", tr("关系图")], ...plugins]} value={value} onChange={setView} />;
  return <Seg label={tr("视图")} items={[["list", tr("列表"), List], ["graph", tr("关系图"), Workflow], ...plugins]} value={value} onChange={setView} />;
}

// It pulls in React Flow and ELK.
const Graph = later(() => import("./Graph").then((m) => m.Graph), { ahead: false, meanwhile: () => <div className="graph-area" /> });

export const FolderGraph = (props: { folder: FolderId | null; across: boolean; now: Date }) => <Graph key={props.folder ?? "root"} {...props} />;

/** `tasks`, a group of rows the app orders, which drag into a folder of the sidebar, or onto a filter's page there. */
function IntoGroup({ tasks, children }: { tasks: Task[]; children: ReactNode }) {
  const choice = useChoice();
  const sidebar = useWide();
  const into = useTasksInto(tasks, useTaskActions());
  const list = useRef<HTMLDivElement>(null);
  useIntoDrag(list, ".row.task", { off: !sidebar || choice.on, ...into });
  return (
    <div className="group tasks" ref={list}>
      {children}
    </div>
  );
}

/** A group of “接下来”, `tasks` of `listed` as it lists them by `by` (`Board.byDue`): those due at once can be dragged
 * into the user's own order there, and on a computer any into a folder in the sidebar or onto a filter's page
 * (docs/ui/drag.md). */
function NextGroup({ listed, tasks, by, children }: { listed: Task[]; tasks: Task[]; by: (t: Task) => Task; children: ReactNode }) {
  const { board } = useView();
  const choice = useChoice();
  const sidebar = useWide();
  const commit = useCommit();
  const { snack } = useFeedback();
  const into = useTasksInto(tasks, useTaskActions());
  const list = useRef<HTMLDivElement>(null);
  useRowDrag(list, ".row.task", {
    off: choice.on,
    stacked: true,
    places: (from) => nextMoves(board, listed, tasks, from, by),
    drop(from, target) {
      const to = nextMoves(board, listed, tasks, from, by);
      if (target < to[0].at || target > to.at(-1)!.at) return void snack(tr("只能在截止相同的事项之间移动"));
      const place = nearest(to, target);
      if (place.rows().some((r, i) => r !== i)) commit(place.keys().map(({ id, sort_key }): Op => ({ op: "next.order", task: id, sort_key })));
    },
    ...into,
    canInto: (from, folder) => sidebar && into.canInto(from, folder),
  });
  return (
    <div className="group tasks reorderable" ref={list}>
      {children}
    </div>
  );
}

/** The user's ended tasks from every folder and the times repeating ones were done, by the day, the latest
 * first: on each, the tasks, the latest ended first, then the times. */
export function DoneBody({ now }: { now: Date }) {
  const { board } = useView();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const days = endedByDay(board, (t) => board.mine(t) && board.shows(t.folder_id, "tree"));
  // Drawn so far: the days, with their rows, up to `shown` of them in all.
  const [shown, setShown] = useDrawn(ROWS_AT_ONCE, "done");
  const drawn: typeof days = [];
  let left = shown;
  for (const [date, items] of days) {
    if (left <= 0) break;
    drawn.push([date, items.slice(0, left)]);
    left -= items.length;
  }
  // Chosen all, those drawn, not the times done (docs/ui/batch.md).
  useListed(drawn.flatMap(([, items]) => items.flatMap((d) => (d.record ? [] : [d.task]))));
  return (
    <>
      <PluginPanels at="done" />
      {!days.length && (
        <p className="empty">
          <EmptyArt />
          {tr("暂无已完成的事项。")}
        </p>
      )}
      {drawn.map(([date, items]) => (
        <section key={date}>
          <h2 className="group-title">{upperFirst(formatDay(day(date).getTime(), now))}</h2>
          <IntoGroup tasks={items.map((d) => d.task)}>
            {items.map((d) =>
              d.record ? (
                <TimeDoneRow key={doneKey(d)} task={d.task} record={d.record} actions={actions} />
              ) : (
                <TaskRow key={d.task.id} task={d.task} board={board} now={now} path batchable selected={selected === d.task.id} actions={actions} />
              ),
            )}
          </IntoGroup>
        </section>
      ))}
      {(left < 0 || drawn.length < days.length) && <More key={shown} onNear={() => setShown(shown + ROWS_AT_ONCE)} />}
    </>
  );
}

/** Of more folders found than this, one less shows till the others are unfolded: the tasks are under them. */
const FOLDERS_FOUND = 4;

/** What a search for `query` finds, folders and tasks (docs/design.md#搜索), to open or to choose among (docs/ui/batch.md): those to do, after
 * the one looked for by its number, done or not, and then the rest of those ended. `go` opens a folder's page, which ends it. */
export function SearchResults({ query, now, go }: { query: string; now: Date; go(to: string): void }) {
  const { board } = useView();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const attachment = useOpenAttachment();
  const choice = useChoice();
  useLookFor(query);
  const q = searching(query);
  // Kept as tasks are chosen among them: looking through many thousands takes a moment.
  const [folders, hits] = useMemo(() => {
    const q = searching(query);
    const away = (f: Folder) => Number(board.archived(f.id) !== undefined);
    const folders = findFolders(q, board.knownFolders().flatMap((f) => (f ? [board.folder(f)!] : []))).sort((a, b) => away(a) - away(b));
    return [folders, find(board, q, board.snapshot.tasks.filter((t) => board.shows(t.folder_id, "tree")))];
  }, [board, query]);
  const numbered = (t: Task) => numbers(q, board.label(t)) !== null;
  const first = (t: Task) => t.done_at === null || numbered(t);
  const groups = [
    [tr("事项"), hits.filter(first)],
    [tr("已完成"), hits.filter((t) => !first(t))],
  ] satisfies [string, Task[]][];
  const choosable = (tasks: Task[]) => tasks.filter((t) => board.editable(t.folder_id));
  const all = groups.flatMap(([, tasks]) => choosable(tasks));
  useListed(all);
  useFinding(all.length);
  // The search whose other folders are unfolded: another one starts with them folded.
  const [unfolded, setUnfolded] = useState<string>();
  if (!folders.length && !hits.length)
    return (
      <p className="empty">
        <EmptyArt />
        {tr("未找到符合“{{v1}}”的事项或文件夹。", { v1: query.trim() })}
        <br />
        <button className="text-btn" onClick={() => go(deletedUrl(query.trim()))}>
          {tr("在已删除的内容中查找")}
        </button>
      </p>
    );
  const few = folders.length > FOLDERS_FOUND ? FOLDERS_FOUND - 1 : folders.length;
  const folderRow = (f: Folder) => <FolderRow key={f.id} folder={f} board={board} listed="found" q={q} onOpen={() => go(folderUrl(f.id))} />;
  return (
    <>
      {folders.length > 0 && (
        <>
          <GroupTitle label={tr("文件夹")} count={tr("{{count}} 个", { count: folders.length, context: "folders" })} />
          <div className="group">
            {folders.slice(0, few).map(folderRow)}
            {folders.length > few && (
              <RowFold label={tr("另有 {{count}} 个文件夹", { count: folders.length - few })} open={unfolded === query} onToggle={() => setUnfolded(unfolded === query ? undefined : query)}>
                {folders.slice(few).map(folderRow)}
              </RowFold>
            )}
          </div>
        </>
      )}
      {groups.map(
        ([label, tasks]) =>
          tasks.length > 0 && (
            <Fragment key={label}>
              {choice.on ? <GroupChoice label={label} tasks={choosable(tasks)} /> : <GroupTitle label={label} count={tr("{{count}} 项", { count: tasks.length })} />}
              <IntoGroup tasks={tasks}>
                <Batches name={`found ${label}`}>
                  {tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      board={board}
                      now={now}
                      path
                      batchable
                      selected={selected === t.id}
                      found={{ q, list: board.attachments(t.id).filter((a) => names(q, a)), number: numbered(t), open: (a) => attachment.open(a, t.id) }}
                      actions={actions}
                    />
                  ))}
                </Batches>
              </IntoGroup>
            </Fragment>
          ),
      )}
      {attachment.viewer}
    </>
  );
}
