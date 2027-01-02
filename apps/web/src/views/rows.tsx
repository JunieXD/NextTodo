// Rows in lists: tasks, folders, and the folder view's tasks with the dependency rail on the left.

import { ArrowUpRight, CalendarArrowRight, CheckCheck, ChevronDown, ChevronRight, ClipboardCopy, Copy, CopyPlus, FolderInput, Check as CheckIcon, type LucideIcon, PanelRightOpen, Play, RotateCcw, Sparkles, Star, StarOff } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import type { Attachment } from "../api/types/Attachment";
import type { Completion } from "../api/types/Completion";
import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { Folder } from "../api/types/Folder";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { TaskFields } from "../domain/apply";
import { type Board, type Dated, makes } from "../domain/board";
import { completionKey } from "../domain/data";
import { lateness } from "../domain/calendar";
import { dueAfterLabel, dueKind, dueLabel, isoDate, startLabel, upperFirst } from "../domain/dates";
import { aiEdits } from "../domain/jobs";
import { plainRail, type RailRow, railLayout } from "../domain/rail";
import { firstWords } from "../domain/reminders";
import { type Query, foundIn } from "../domain/search";
import { movesAmong } from "../domain/folds";
import { asShown, sortOp } from "../domain/reorder";
import { inPanel, inWidget } from "../desktop";
import { type PagedFilter, pagedFilters, takesIn } from "../next-filter";
import { useBuiltIn, useCommit, useCountdown, usePrefs, useSession, useUndo, useView } from "../session";
import { More, ROWS_AT_ONCE } from "../ui/batches";
import { Tip, useFeedback } from "../ui/feedback";
import { haptic } from "../ui/haptics";
import { Hits } from "../ui/hits";
import { useWideWindow } from "../ui/hooks";
import { useDrawn } from "../ui/places";
import { Box, Check } from "../ui/controls";
import { Hourglass, Clock, Ellipsis, Icon, Inbound, Outbound, Paperclip, Repeat, Trash2, Undo2, Onward } from "../ui/icons";
import { AttachmentChip } from "../ui/attachment-chip";
import { type MenuItem, OpenMenu, type Rect, useRightClick } from "../ui/menu";
import type { SwipeAction } from "../plugins/api";
import { useBadgeSorts } from "./badge-sort";
import { useAiEdit } from "./ai-edit";
import { useChoice } from "./batch";
import { type Drag, inPlace, nearest, useRowDrag } from "./drag";
import { FolderContextMenu } from "./FolderMenu";
import { folderUrl, useFolderView } from "./nav";
import { useMarks } from "./marks";
import { FolderPicker } from "./pickers";
import { useLater } from "./later";
import { canWait, useNotNow } from "./not-now";
import { FolderGlyph, styled, useTaskColor } from "./folder-look";
import { goesSideways, takeMoves } from "../ui/sideways";
import { pinching, useSwipeAction } from "../ui/swipe";
import { Avatars, FolderName } from "./share";
import { EdgeBadges, TitleBadges, useRowBadges } from "./badges";
import { usePluginMenu } from "./plugin-menus";
import { TagsMeta } from "./tags";
import { useFolderPaths } from "../widget";
import { tr } from "../i18n";
import { useRowNotes } from "../prefs";

export interface RowActions {
  open(t: Task): void;
  /** Opens the task's folder and shows it there. */
  reveal(t: Task): void;
  toggle(t: Task): void;
  /** Stops a repeating task so that it is done. */
  endRepeat(t: Task): void;
  /** Takes back the last time a repeating task was done (docs/ui/dialogs.md, 撤销上一次完成). */
  undoLastDone(t: Task): void;
  /** Moves a repeating task on to its next time without counting it done. */
  skip(t: Task): void;
  /** Pauses it, asking what for unless it repeats, or takes it up again (docs/design.md#暂停). */
  pause(t: Task): void;
  resume(t: Task): void;
  /** Asks again what it is paused for. */
  notePause(t: Task): void;
  /** Gives it up (docs/design.md#放弃). */
  drop(t: Task): void;
  /** Puts the star on it, or takes it off (docs/design/tags.md#星标). */
  star(t: Task): void;
  move(t: Task, folder: FolderId | null): void;
  /** Has the page of a filter list it, dropped there (docs/ui/drag.md). */
  putOn(t: Task, page: PagedFilter): void;
  /** Moves its due date to `date`, at `time`, with none for `null` or as it is for none given (docs/ui.md#改期). */
  reschedule(t: Task, date: string, time?: string | null): void;
  /** Changes its dates as their dialog has them, saying from when it can be done. */
  setDates(t: Task, fields: TaskFields): void;
  /** Has `after` wait for `before`; or for a new task called `title` in `folder`, `dir` it. */
  link(before: TaskId, after: TaskId): void;
  linkNew(t: Task, dir: "pred" | "succ", title: string, folder: FolderId | null): void;
  /** Puts off the tasks after it, which it is due later than (docs/design/dates.md#后续一并顺延). */
  putOffAfter(t: Task): void;
  /** Reminds of it once more at `until`, or for `null` no more (docs/design/dates.md#提醒). */
  remindLater(t: Task, until: number | null): void;
  /** Copies it right after it, open again (docs/design.md#事项). */
  copy(t: Task): void;
  /** Puts its title on the clipboard. */
  copyTitle(t: Task): void;
  copyAll(t: Task): void;
  remove(t: Task): void;
}

/** How many of the attachments a search found a task's row shows; more are counted. */
const FOUND_SHOWN = 3;
/** How far a row is swiped, in px, for letting it go to do what that does. */
const ACTS = 90;

/** A few words in the line under a task's title, after their icon: cut short where the line has no room for all it says, those with a
 * name in them, `named`, before the others (styles/lists.css). */
export const Fact = ({ icon, className, named, label, children }: { icon?: LucideIcon; className?: string; named?: boolean; label?: string; children: ReactNode }) => (
  <span className={[named && "named", className].filter(Boolean).join(" ") || undefined} aria-label={label}>
    {icon && <Icon of={icon} size={14} />}
    <span>{children}</span>
  </span>
);

/** Why there is nothing to do with `t` now, put aside as it is (`Board.aside`), in the line under its title: its folder is
 * archived, or it is paused, and what for. */
export const asideMeta = (board: Board, t: Task) => (
  <Fact key="aside" named>
    {board.archived(t.folder_id) ? tr("已归档") : t.pause_note ? tr("已暂停：{{note}}", { note: t.pause_note }) : tr("已暂停")}
  </Fact>
);

/** `overdue` or `today` for a task to do due then, which is when the date is coloured. */
export function dueClass(board: Board, t: Task, now: Date): string {
  if (!board.active(t) || !t.due) return "";
  const kind = dueKind(t.due, now);
  return kind === "overdue" || kind === "today" ? kind : "";
}

/** When a task is due, or within how long of its prerequisites, in the line under its title; none for neither. */
export function dueMeta(board: Board, t: Task, now: Date, countdown: boolean) {
  if (t.due)
    return (
      <Fact key="due" icon={t.due.repeat ? Repeat : Clock} className={`m-due ${dueClass(board, t, now)}`}>
        {upperFirst(dueLabel(t.due, now, countdown))}
      </Fact>
    );
  return (
    t.due_after && (
      <Fact key="due" icon={Clock} className="m-due">
        {dueAfterLabel(t.due_after)}
      </Fact>
    )
  );
}

/** What a task waits for, there too. */
export const waitMeta = (text: string) => (
  <Fact key="wait" icon={Inbound} named>
    {text}
  </Fact>
);

/** From when a task can be done, there too. */
export const startMeta = (t: Task, now: Date) => (
  <Fact key="start" icon={Hourglass}>
    {upperFirst(startLabel(t.start!, t.start_time, now))}
  </Fact>
);

/** The tasks of the rows right over and under row `i` of a list with no rail, none for a row of something else (docs/ui.md#轨道). */
export const beside = (tasks: (Task | undefined)[], i: number) => ({ above: tasks[i - 1], below: tasks[i + 1] });

export function TaskRow({
  task: t,
  board,
  now,
  path,
  underFolder,
  step,
  dueBy,
  dueTimeOnly,
  railX,
  leaving,
  batchable,
  selected,
  above,
  below,
  chain,
  theirs,
  found,
  actions,
}: {
  task: Task;
  board: Board;
  now: Date;
  /** Show the folder, in lists that mix folders. */
  path?: boolean;
  /** Under a group titled with its folder, as in “接下来” by folder: the folder not written again. */
  underFolder?: boolean;
  /** Show which step it is, in “接下来”, which has no rail to show it (docs/design.md#关联进度). */
  step?: boolean;
  /** In “接下来”, the deadline of a task after it that it is to make (docs/design/dates.md#后续的截止). */
  dueBy?: Dated;
  dueTimeOnly?: boolean;
  /** Where the check sits on the rail. */
  railX?: number;
  /** Folding away out of its list, completed (docs/ui.md#交互细节). */
  leaving?: boolean;
  /** On a page where tasks can be chosen for [batch operations](docs/ui/batch.md). */
  batchable?: boolean;
  selected: boolean;
  /** `beside` it: a line joins it to one it waits for, or that waits for it. */
  above?: Task;
  below?: Task;
  /** In “接下来”, for an open task with open ones after it: whether they are unfolded under the row
   * (docs/ui/next.md#接下来里的后续). In a folder's list, for what comes next in a long chain: whether the `whole` of it shows. */
  chain?: ChainButton & { whole?: boolean };
  /** In the calendar's lists, one not the user's to do, drawn fainter (docs/ui/sharing.md). */
  theirs?: boolean;
  /** In a search's results, what it looks for, marked in the title and a line of the description; its attachments whose names have that,
   * which open from a line of their own (docs/ui/attachments.md#搜索附件); and whether it is its `number` that was looked for. */
  found?: { q: Query; list: Attachment[]; number: boolean; open(a: Attachment): void };
  actions: RowActions;
}) {
  const marks = useMarks();
  const status = board.status(t);
  const counts = useCountdown();
  const countdown = counts(t) && status !== "archived" && status !== "done" && status !== "dropped";
  const [notes] = useRowNotes();
  const note = (found && foundIn(found.q, t)) ?? (notes ? rowNote(t) : undefined);
  const paths = useFolderPaths();
  const unlocks = status === "ready" ? board.unlocks(t).length : 0;
  const meta: ReactNode[] = [];
  if (found?.number) meta.push(<Fact key="number">{board.label(t)}</Fact>);
  if (status === "dropped") meta.push(<Fact key="dropped">{tr("已放弃")}</Fact>);
  // In an archived folder's own page, its note says so.
  if (status === "paused" || (status === "archived" && path)) meta.push(asideMeta(board, t));
  // Its time, should it have been, is no time to do it in while it is paused.
  const dated = !dueTimeOnly && status !== "paused";
  if (path && !underFolder && paths && t.folder_id) meta.push(<PathMeta key="path" board={board} folder={t.folder_id} />);
  // Done for today, as a repeating task done today waits for its next time: shown fainter.
  const doneToday = t.done_at === null && board.doneToday(t, isoDate(now));
  if (doneToday) {
    meta.push(
      <Fact key="today" icon={CheckIcon} className="m-done-today">
        {tr("今天已完成")}
      </Fact>,
    );
  }
  if (dated && t.due) {
    meta.push(dueMeta(board, t, now, countdown));
    if (dueBy)
      meta.push(
        <Fact key="by" className="m-warn">
          {tr("晚于后续")}
        </Fact>,
      );
  } else if (dated && dueBy) {
    meta.push(
      <Fact key="due" icon={Clock} className={`m-due ${dueClass(board, { ...dueBy, due: makes(dueBy) }, now)}`}>
        {tr("后续 {{v1}}", { v1: dueLabel(makes(dueBy), now, counts(dueBy)) })}
      </Fact>,
    );
  } else if (dated && t.due_after) {
    meta.push(dueMeta(board, t, now, countdown));
  }
  if (status === "waiting" && board.waitingOn(t) > 0) {
    const on = board.before(t).filter((p) => board.holdsUp(p));
    meta.push(waitMeta(on.length === 1 ? tr("等“{{title}}”", { title: on[0].title }) : tr("等 {{count}} 项", { count: on.length })));
  }
  if (status === "waiting" && board.notStarted(t)) meta.push(startMeta(t, now));
  const at = step ? board.step(t) : undefined;
  if (unlocks) {
    meta.push(
      <Fact key="unlock" icon={Outbound} className="m-unlock">
        {tr("解锁 {{count}} 项", { count: unlocks })}
      </Fact>,
    );
  }
  const files = board.attachments(t.id).length;
  if (files) {
    meta.push(
      <Fact key="files" icon={Paperclip} label={tr("{{count}} 个附件", { count: files })}>
        {files}
      </Fact>,
    );
  }
  const badges = useRowBadges(t.id);
  if (t.tags?.length || badges.tags.length) meta.push(<TagsMeta key="tags" tags={t.tags ?? []} badges={badges.tags} />);
  const row = useRef<HTMLDivElement>(null);
  // Folding from the height it has.
  useLayoutEffect(() => {
    if (leaving) row.current!.style.setProperty("--h", `${row.current!.offsetHeight}px`);
  }, [leaving]);
  const choice = useChoice();
  const color = useTaskColor();
  // In a folder shared with the user only to view: opened, nothing more.
  const viewing = !board.editable(t.folder_id);
  const choosing = !!batchable && !viewing && choice.on;
  const chosen = choosing && choice.has(t.id);
  const inner = useRef<HTMLDivElement>(null);
  const [left] = useSwipeAction("left");
  const [right] = useSwipeAction("right");
  // A repeating task's time just done, lingering: its circle takes it back, where that can be done; all else
  // is the task's as it is now (docs/ui.md#交互细节).
  const { store } = useSession();
  const undoes = marks.was.get(t.id) === t;
  const live = board.task(t.id);
  const acted = (undoes && live) || t;
  const toggles = !viewing && (!undoes || (!!live && !!store.lastDone(live)));
  // Its menu, built only once it is opened, by a right click or a swipe: thousands of rows each building theirs as they
  // drew made long lists slow (docs/web.md#长列表).
  const [opened, setOpened] = useState<{ how: Opening; at: Rect | Element; n: number } | null>(null);
  const open = (how: Opening, at: Rect | Element) => setOpened((o) => ({ how, at, n: (o?.n ?? 0) + 1 }));
  const can = opens(board, acted);
  const fresh = t.done_at === null && marks.fresh.has(t.id);
  const act = (a: SwipeAction | null): Swiped | null => {
    // Not resuming a paused one, which the circle does.
    if (a === "done") return t.paused || !toggles ? null : () => actions.toggle(t);
    if (a === "delete") return () => actions.remove(acted);
    if (a === "reschedule") return can.later ? (row) => open("reschedule", row) : null;
    if (a === "move") return can.move ? (row) => open("move", row) : null;
    if (a === "star") return () => actions.star(acted);
    if (a === "copy") return () => actions.copyTitle(acted);
    if (a === "more") return (row) => open("more", row);
    return null;
  };
  const rightClick = useRightClick((at) => open("more", at), choosing);
  const swiped = useSwipe(inner, choosing || viewing ? null : { left: act(left), right: act(right) });
  const unfolded = chain?.open && !chain.whole;
  // A repeating one put aside waits for nothing, nor does anything for it.
  const joined = (a: Task | undefined, b: Task | undefined) => !!a && !!b && !marks.leaving.has(a.id) && !board.standsAside(a) && !board.standsAside(b) && board.after(a).some((x) => x.id === b.id);
  const lineIn = joined(above, t);
  const lineOut = unfolded || joined(t, below);
  const lines = [lineIn && (board.status(above!) === "ready" ? "line-in live-in" : "line-in"), lineOut && (status === "ready" ? "line-out live-out" : "line-out")];
  const cls = ["row", "task", status, ...lines, doneToday && "done-today", theirs && "theirs", marks.flash.has(t.id) && "unlocked", leaving && "leaving", fresh && "fresh", selected && "selected", chosen && "chosen", unfolded && "chain-open", choice.on && !choosing && "off"].filter(Boolean).join(" ");
  const tap = (e: React.MouseEvent) => {
    if (swiped.current) return;
    if (choosing) choice.tap(t.id, e.shiftKey);
    // Ctrl, or ⌘ on a Mac, where Control with a click is a right click.
    else if (batchable && !viewing && (e.ctrlKey || e.metaKey)) choice.start(t.id);
    else actions.open(t);
  };
  // The whole row opens the task; this button is how keyboards and screen readers get there.
  const main = (
    <button type="button" className="task-main" aria-pressed={choosing ? chosen : undefined}>
      <span className="task-head">
        {/* Struck through as it is ticked, line by line (styles/themes.css). */}
        <span className="task-title">{marks.pop.has(t.id) ? <span>{t.title}</span> : <Hits q={found?.q ?? null} text={t.title} read />}</span>
        <TitleStar task={t} />
        {at && (
          <span className="task-step">
            {at[0]}/{at[1]}
          </span>
        )}
        <TitleBadges badges={badges.title} />
      </span>
      {note && (
        <span className="task-note">
          <Hits q={found?.q ?? null} text={note} />
        </span>
      )}
      {meta.length > 0 && <span className="task-meta">{meta}</span>}
      <EdgeBadges badges={badges.below} at="below" />
    </button>
  );
  // The menu is not inside the row, where its clicks and its dialogs' would also open the task.
  return (
    <>
      <div ref={row} className={cls} data-task={t.id} onClick={tap} {...rightClick}>
        <div className="swipe-bg">
          <span className={right ?? undefined}>{right && <SwipeLabel action={right} starred={!!t.starred} />}</span>
          <span className={left ?? undefined}>{left && <SwipeLabel action={left} starred={!!t.starred} />}</span>
        </div>
        <div className="row-inner" ref={inner}>
          <Check
            status={t.paused ? "paused" : status}
            color={color(t)}
            pop={marks.pop.has(t.id)}
            left={railX === undefined ? undefined : railX - 12}
            picture={choosing}
            label={undoes ? tr("撤销上一次完成") : undefined}
            onToggle={toggles ? () => actions.toggle(t) : undefined}
          />
          {found?.list.length ? (
            <span className="task-col">
              {main}
              {/* Its own clicks open an attachment, not the task; while choosing, they choose the task as the rest of the row does. */}
              <span className="task-found" onClick={(e) => !choosing && (e.target as Element).closest(".ref-chip") && e.stopPropagation()}>
                {found.list.slice(0, FOUND_SHOWN).map((a) => (
                  <AttachmentChip key={a.id} a={a} onOpen={(a) => choosing || found.open(a)} />
                ))}
                {found.list.length > FOUND_SHOWN && <span>{tr("等 {{count}} 个", { count: found.list.length })}</span>}
              </span>
            </span>
          ) : (
            main
          )}
          <EdgeBadges badges={badges.end} at="end" />
          {choosing ? <Box checked={chosen} /> : t.assignees.length > 0 && <Avatars board={board} ids={t.assignees} size={22} max={3} />}
          {/* After the avatars, for the times of a day to line up. */}
          {dueTimeOnly && t.due?.time && <span className={`agenda-time ${dueClass(board, t, now)}`}>{t.due.time}</span>}
          {chain?.toggle && !choosing && (
            <Tip label={chain.whole ? (chain.open ? tr("收起这一串") : tr("展开这一串")) : chain.open ? tr("收起后续") : tr("展开后续")}>
              <button
                type="button"
                className={`icon-btn sm chain-btn${chain.whole ? " whole" : ""}`}
                aria-expanded={chain.open}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!swiped.current) chain.toggle!();
                }}
              >
                <Icon of={ChevronDown} size={18} />
              </button>
            </Tip>
          )}
        </div>
      </div>
      {opened && <TaskMenuAt key={opened.n} task={acted} now={now} actions={actions} selected={selected} path={path} how={opened.how} at={opened.at} />}
    </>
  );
}

/** A time a repeating task is due later, or was `done`, `due` then: not a task to tick, but one to open; with its
 * folder's `path` in lists of tasks from many folders. The last time done can be taken back by its circle,
 * `onUndo`. */
export function Occurrence({
  task,
  due,
  meta,
  done,
  path,
  time,
  onOpen,
  onUndo,
}: {
  task: Task;
  due?: string;
  meta: string;
  done?: boolean;
  path?: boolean;
  time?: string | null;
  onOpen(): void;
  onUndo?: () => void;
}) {
  const { board } = useView();
  const color = useTaskColor();
  const paths = useFolderPaths();
  const badges = useRowBadges(task.id, due);
  return (
    <div className={["row task occurrence", done && "done", !board.mine(task) && "theirs"].filter(Boolean).join(" ")} onClick={onOpen}>
      <div className="row-inner">
        {onUndo ? (
          <Check status="done" color={color(task)} label={tr("撤销上一次完成")} onToggle={onUndo} />
        ) : (
          <Check picture status={done ? "done" : "waiting"} color={color(task)} />
        )}
        <button type="button" className="task-main">
          <span className="task-head">
            <span className="task-title">{task.title}</span>
            <TitleStar task={task} />
            <TitleBadges badges={badges.title} />
          </span>
          <span className="task-meta">
            {path && paths && task.folder_id && <PathMeta board={board} folder={task.folder_id} />}
            <Fact>{meta}</Fact>
            {!!(task.tags?.length || badges.tags.length) && <TagsMeta tags={task.tags ?? []} badges={badges.tags} />}
          </span>
          <EdgeBadges badges={badges.below} at="below" />
        </button>
        <EdgeBadges badges={badges.end} at="end" />
        {task.assignees.length > 0 && <Avatars board={board} ids={task.assignees} size={22} max={3} />}
        {time && <span className="agenda-time">{time}</span>}
      </div>
    </div>
  );
}

/** A time repeating task `task` was done, its `record`, in lists of what was done (docs/design.md#已完成): the
 * nth time and how late, after the `time` of it where there is one. The latest is taken back by its circle,
 * where that can be done. */
export function TimeDoneRow({ task, record, time, actions }: { task: Task; record: Completion; time?: string; actions: RowActions }) {
  const { board } = useView();
  const { store } = useSession();
  const values = { n: board.nth(record), v1: lateness(record) };
  const made = board.editable(task.folder_id) ? store.lastDoneRecord(task) : undefined;
  const latest = made !== undefined && completionKey(made) === completionKey(record);
  return (
    <Occurrence
      path
      done
      task={task}
      due={record.due}
      meta={time ? tr("{{time}} · 第 {{n}} 次 · {{v1}}", { time, ...values }) : tr("第 {{n}} 次 · {{v1}}", values)}
      onOpen={() => actions.open(task)}
      onUndo={latest ? () => actions.undoLastDone(task) : undefined}
    />
  );
}

/** A task's menu (docs/ui.md#事项菜单), which a right click opens, and a swipe set to: “打开” unless it is
 * `selected`, “在文件夹中显示” in lists that show the `path`; only those where the user can only view it.
 * With its page of what to do with it `later`, where it can be; `move` opening the folder picker; and the
 * dialogs they open. In its `details`, what is not there otherwise (views/detail-bar.tsx). */
export function useTaskMenu(t: Task, now: Date, actions: RowActions, { selected, path, details }: { selected?: boolean; path?: boolean; details?: boolean }) {
  const { board } = useView();
  const { store } = useSession();
  const ai = useBuiltIn("ai");
  const [moving, setMoving] = useState(false);
  const plugins = usePluginMenu({ task: t.id });
  const remind = useLater(board, t, now, (until) => actions.remindLater(t, until));
  const later = useNotNow(t, now, actions, remind.items);
  const edit = useAiEdit();
  // In a plugin's folder out of the folder tree, it stays there and has no folder page to show it on.
  const listed = board.shows(t.folder_id, "tree");
  const seeing: MenuItem[] = [
    ...(selected || details ? [] : [{ icon: PanelRightOpen, label: tr("打开"), onSelect: () => actions.open(t) }]),
    // In the lists of tasks from many folders; not in a desktop widget, which keeps to its own view.
    ...(path && !inWidget && listed ? [{ icon: ArrowUpRight, label: tr("在文件夹中显示"), onSelect: () => actions.reveal(t) }] : []),
  ];
  const dialogs = (
    <>
      {remind.dialog}
      {plugins.dialog}
      {edit.panel}
    </>
  );
  const own = (key: OwnButton, onSelect: () => void): MenuItem => ({ key, icon: OWN_BUTTONS[key][0], label: OWN_BUTTONS[key][1], onSelect });
  const copies = [own("copy", () => actions.copyTitle(t)), ...(details ? [own("copyAll", () => actions.copyAll(t))] : [])];
  // Reminders are each user's own, of what they can only view too.
  if (!board.editable(t.folder_id)) return { menu: [...seeing, ...remind.items, ...copies, ...plugins.items], later: null, move: null, picker: dialogs };
  const open = t.done_at === null;
  const move = () => setMoving(true);
  // What its circle does.
  const toggle: MenuItem = t.paused
    ? { icon: Play, label: tr("恢复", { context: "pause" }), onSelect: () => actions.resume(t) }
    : { icon: open ? CheckIcon : RotateCcw, label: open ? tr("完成") : tr("重新打开"), onSelect: () => actions.toggle(t) };
  const heads: MenuItem[] = [
    { ...toggle, row: true },
    ...(later.items ? [{ row: true, icon: CalendarArrowRight, label: tr("以后再做"), items: later.items }] : []),
    ...(listed ? [{ row: true, icon: FolderInput, label: tr("移动"), onSelect: move }] : []),
    { row: true, icon: Trash2, label: tr("删除"), danger: true, onSelect: () => actions.remove(t) },
    ...seeing,
    t.starred ? { icon: StarOff, label: tr("取消标星"), onSelect: () => actions.star(t) } : { icon: Star, label: tr("标星"), onSelect: () => actions.star(t) },
  ];
  const rest: MenuItem[] = [
    ...(details && store.lastDone(t) ? [{ icon: Undo2, label: tr("撤销上一次完成"), onSelect: () => actions.undoLastDone(t) }] : []),
    ...(t.due?.repeat ? [{ icon: CheckCheck, label: tr("结束重复并完成"), onSelect: () => actions.endRepeat(t) }] : []),
    ...(ai && aiEdits(board, t) ? [own("ai", () => edit.start([t]))] : []),
    ...copies,
    // It goes beside it: not in an archived folder, which takes nothing more.
    ...(board.archived(t.folder_id) ? [] : [own("duplicate", () => actions.copy(t))]),
    ...plugins.items,
  ];
  const menu = details ? [toggle, ...rest, { ...own("delete", () => actions.remove(t)), danger: true, apart: true }] : [...heads, ...rest];
  const picker = (
    <>
      {moving && <FolderPicker mode="move" current={t.folder_id} onPick={(f: FolderId | null) => actions.move(t, f)} onClose={() => setMoving(false)} />}
      {later.dialogs}
      {dialogs}
    </>
  );
  const can = opens(board, t);
  return { menu, later: later.items, move: can.move ? move : null, picker };
}

/** Of what a task's details have under 更多, what the user may have at their top too (views/detail-buttons.tsx), each's icon and name. */
export type OwnButton = "ai" | "copy" | "copyAll" | "duplicate" | "delete";
export const OWN_BUTTONS: Record<OwnButton, [LucideIcon, string]> = {
  ai: [Sparkles, tr("AI 修改")],
  copy: [Copy, tr("复制标题")],
  copyAll: [ClipboardCopy, tr("复制标题和描述")],
  duplicate: [CopyPlus, tr("复制一份")],
  delete: [Trash2, tr("删除")],
};

/** What a task's menu opens on besides its menu, as a swipe opens it: what to do with it later. */
type Opening = "reschedule" | "move" | "more";

/** What a task's menu has that a swipe can open by itself: what to do with it later; the folder picker, while it is in the
 * folder tree. Neither in a folder only viewed. */
function opens(board: Board, t: Task) {
  return { later: canWait(board, t), move: board.editable(t.folder_id) && board.shows(t.folder_id, "tree") };
}

/** Task `task`'s menu as `how` opens it, built only now: what to do with it later or all of it, hung `at` a point
 * right-clicked or a box on the page, as of a row in a plugin's frame, or in a row; or the folder picker. With the
 * dialogs they open, which it stays for once the menu closes. */
function TaskMenuAt({
  task,
  now = new Date(),
  actions,
  selected,
  path,
  how,
  at,
}: {
  task: Task;
  now?: Date;
  actions: RowActions;
  selected?: boolean;
  path?: boolean;
  how: Opening;
  at: Rect | Element;
}) {
  const { menu, later, move, picker } = useTaskMenu(task, now, actions, { selected, path });
  const [held, setHeld] = useState(how !== "move");
  useEffect(() => {
    if (how === "move") move?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens
  }, []);
  const items = how === "reschedule" ? later : menu;
  const shown = held && items && (at instanceof Element ? createPortal(<OpenMenu items={items} onClose={() => setHeld(false)} />, at) : <OpenMenu items={items} at={at} onClose={() => setHeld(false)} />);
  return (
    <>
      {shown}
      {picker}
    </>
  );
}

/** `TaskMenuAt` for the `n`th swipe in a frame, as the app hands it to the frames (plugins/host.tsx `SwipedMenus`). */
export const swipedMenu = ({ n, ...swiped }: { task: Task; how: Opening; at: Rect; actions: RowActions; n: number }) => <TaskMenuAt key={n} path {...swiped} />;

/** The star after the title of a starred task, whole however long the title; not in a desktop widget, as in none
 * (docs/design/tags.md#星标). */
function TitleStar({ task }: { task: Task }) {
  if (!task.starred || inWidget) return null;
  return (
    <span className="title-star" role="img" aria-label={tr("已标星")}>
      <Icon of={Star} size={14} />
    </span>
  );
}

/** Each swipe's icon and name, as under the row swiped and in the settings. */
export const SWIPES: Record<SwipeAction, [LucideIcon, string]> = {
  done: [CheckIcon, tr("完成")],
  reschedule: [CalendarArrowRight, tr("以后再做")],
  move: [FolderInput, tr("移动到")],
  star: [Star, tr("标星")],
  copy: [Copy, tr("复制标题")],
  more: [Ellipsis, tr("更多")],
  delete: [Trash2, tr("删除")],
};

function SwipeLabel({ action, starred }: { action: SwipeAction; starred: boolean }) {
  const [icon, label] = action === "star" && starred ? [StarOff, tr("取消标星")] : SWIPES[action];
  return (
    <>
      <Icon of={icon} size={18} />
      {label}
    </>
  );
}

/** What a swipe does, told the row swiped. */
type Swiped = (row: Element) => void;

/** A swipe past 90px to the left or the right does what is given for that side; none on a side without.
 * One finger, or pen, at a time: once sideways, that one; a second finger down, none, a pinch, which takes
 * it back as if the browser had taken the touch.
 * Returns whether a swipe just ended, which is then not also a tap. Taken, a swipe goes no further: not
 * also the calendar's page turning under it (`useSwipeTurn`), which goes by the same moves and so finds
 * it sideways at the same one, after the row. */
function useSwipe(inner: React.RefObject<HTMLDivElement | null>, sides: { left: Swiped | null; right: Swiped | null } | null) {
  const swiped = useRef(false);
  const latest = useRef(sides);
  useEffect(() => {
    latest.current = sides;
  });
  useEffect(() => {
    const el = inner.current!;
    const row = el.parentElement!;
    let s: { id: number; x: number; y: number; dx: number; active: boolean } | null = null;
    const start = (e: PointerEvent) => {
      if (s?.active) return;
      if (e.pointerType !== "mouse" && e.isPrimary) s = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false };
    };
    const move = (e: PointerEvent) => {
      // A row picked up to be dragged elsewhere doesn't swipe.
      const sides = latest.current;
      if (s?.id !== e.pointerId || !sides || "lifted" in row.dataset) return;
      if (pinching(e)) return end(e);
      let dx = e.clientX - s.x;
      if (!s.active) {
        const sideways = goesSideways(dx, e.clientY - s.y);
        if (sideways === null) return;
        // With nothing that way, a swipe there is none either.
        if (!sideways || !(dx > 0 ? sides.right : sides.left)) {
          s = null;
          return;
        }
        s.active = true;
        row.setPointerCapture(e.pointerId);
        row.classList.add("swiping");
      }
      e.stopPropagation();
      // Not over to the side that does nothing.
      if (!(dx > 0 ? sides.right : sides.left)) dx = 0;
      // Far enough to do it once let go, or no longer.
      if (Math.abs(dx) > ACTS !== Math.abs(s.dx) > ACTS) haptic("tick");
      s.dx = dx;
      el.style.transform = `translateX(${dx}px)`;
    };
    const end = (e: PointerEvent) => {
      const ended = s;
      if (ended?.id !== e.pointerId) return;
      s = null;
      if (!ended.active) return;
      e.stopPropagation();
      swiped.current = true;
      setTimeout(() => (swiped.current = false), 50);
      row.classList.remove("swiping");
      el.style.transform = "";
      if (e.type === "pointerup" && !pinching(e) && Math.abs(ended.dx) > ACTS) (ended.dx > 0 ? latest.current?.right : latest.current?.left)?.(row);
    };
    row.addEventListener("pointerdown", start);
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", end);
    row.addEventListener("pointercancel", end);
    return () => {
      row.removeEventListener("pointerdown", start);
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", end);
      row.removeEventListener("pointercancel", end);
    };
  }, [inner]);
  const swipes = !!(sides?.left || sides?.right);
  useEffect(() => {
    const row = inner.current!.parentElement!;
    return swipes ? takeMoves(row, () => row.classList.contains("swiping")) : undefined;
  }, [inner, swipes]);
  return swiped;
}

/** Folder `folder`'s row in a list, `depth` levels in from the page's own folders, with the arrow that
 * unfolds what it holds in place, when it holds something to unfold (docs/ui.md#布局); `listed` among those a search for `q` found
 * or the archived ones, with where it is instead. */
export function FolderRow({
  folder,
  board,
  depth = 0,
  unfold = null,
  listed,
  q = null,
  onOpen,
}: {
  folder: Folder;
  board: Board;
  depth?: number;
  unfold?: { open: boolean; toggle(): void } | null;
  listed?: "found" | "archive";
  q?: Query | null;
  onOpen(): void;
}) {
  const away = board.archived(folder.id) !== undefined;
  const pending = board.within(folder.id).filter((t) => t.done_at === null);
  const ready = pending.filter((t) => board.status(t) === "ready").length;
  const all = away ? tr("共 {{count}} 项待办", { count: pending.length }) : tr("{{ready}} 项可做，共 {{length}} 项待办", { ready, length: pending.length });
  const holds = pending.length ? all : tr("{{count}} 个文件夹", { count: board.subfolders(folder.id).length });
  const parent = board.parent(folder.id);
  const sub = [listed === "found" && away && tr("已归档"), listed && parent && board.place(parent), holds].filter(Boolean).join(" · ");
  return (
    <FolderContextMenu folder={folder.id}>
      <button className={`row folder-row${listed ? " found" : ""}${away ? " away" : ""}`} data-into={folder.id} style={{ "--depth": depth }} onClick={onOpen}>
        <div className="row-inner">
          <span
            className={`unfold${unfold?.open ? " open" : ""}`}
            onClick={(e) => {
              if (!unfold) return;
              e.stopPropagation();
              unfold.toggle();
            }}
          >
            {!listed && <span className="tw">{unfold && <Icon of={ChevronRight} size={14} width={2.2} />}</span>}
            <FolderGlyph board={board} id={folder.id} size={22} />
          </span>
          <span className="folder-main">
            <span>
              <FolderName board={board} id={folder.id} q={q} />
            </span>
            <span className="folder-sub">{sub}</span>
          </span>
          <Onward />
        </div>
      </button>
    </FolderContextMenu>
  );
}

/** What a row shows of the task's description, when the lists show it: its first line with words on it. */
const rowNote = (t: Task) => firstWords(t.description);

/** How many lanes the rail may take before the list goes without it: on a phone, on a computer. */
export const MAX_LANES = { narrow: 3, wide: 5 };

/** Whether what goes with a row's task in its chain shows, and turning that, by the button at the row's end; none, where another
 * row of the chain has it. */
export interface ChainButton {
  open: boolean;
  toggle?(): void;
}

/** What dragging `tasks`, the rows of a list, out of it does (docs/ui/drag.md): into a folder, or onto the page of a filter in the
 * sidebar. */
export function useTasksInto(tasks: Task[], actions: RowActions): Pick<Drag, "canInto" | "into" | "onPage"> {
  const { board } = useView();
  const { filters } = usePrefs();
  const page = (id: string) => pagedFilters(filters).find((f) => f.page === id)!;
  return {
    canInto: (from, folder) => board.canPut(tasks[from], folder),
    into: (from, folder) => actions.move(tasks[from], folder),
    onPage: {
      can: (from, id) => takesIn(board, page(id), tasks[from]),
      put: (from, id) => actions.putOn(tasks[from], page(id)),
    },
  };
}

export function RailList({
  open: listed,
  shown: all,
  show,
  folding,
  chains,
  board,
  now,
  selected,
  actions,
  unfolded,
}: {
  /** The folder's, in order, and of them those shown, the others folded up. */
  open: Task[];
  shown: Task[];
  /** One about to be scrolled to. */
  show?: TaskId;
  /** Those folding away, completed or with their chain. */
  folding: Set<TaskId>;
  /** What comes next in each chain that can be folded up. */
  chains: ReadonlyMap<TaskId, ChainButton>;
  board: Board;
  now: Date;
  selected: TaskId | null;
  actions: RowActions;
  /** The tasks are those of `folder`, unfolded in place in the folder above, `indent` further in
   * (docs/ui.md#布局). */
  unfolded?: { folder: FolderId; indent: number };
}) {
  // With more lanes the titles get squeezed: the graph view shows them better.
  const layout = railLayout(all, board, MAX_LANES[useWideWindow() ? "wide" : "narrow"]);
  const rail = layout ?? { ...plainRail, x: () => plainRail.x };
  const indent = unfolded?.indent ?? 0;
  const [drawn, setDrawn] = useDrawn(ROWS_AT_ONCE, unfolded?.folder ?? "open");
  const to = all.findIndex((t) => t.id === show);
  if (to >= drawn) setDrawn(to + ROWS_AT_ONCE);
  const tasks = all.slice(0, drawn);
  const [, setView] = useFolderView();
  const [, navigate] = useLocation();
  const commit = useCommit();
  const { snack } = useFeedback();
  const undo = useUndo();
  const into = useTasksInto(tasks, actions);
  const list = useRef<HTMLDivElement>(null);
  const choice = useChoice();
  // Sorted otherwise than by hand, they are moved as they show, which the move saves as the manual order
  // (docs/design.md#排序).
  const folder = tasks[0].folder_id;
  const sorted = board.sortBy(folder) !== undefined;
  const ordered = () => (sorted ? asShown(board, listed) : { list: listed, keys: [] });
  // Only into a folder while listed by a plugin's badges, the user's own order, which would become all members'
  // by hand.
  const byBadges = useBadgeSorts()(folder) !== undefined;
  useRowDrag(list, ".row.task", {
    off: choice.on || tasks.some((t) => !board.editable(t.folder_id)),
    places: (from) => (byBadges ? inPlace(list, ".row.task", from) : movesAmong(board, ordered().list, tasks, from).to),
    drop(from, target) {
      if (byBadges) return;
      const t = tasks[from];
      const now = ordered();
      const { to, follows } = movesAmong(board, now.list, tasks, from);
      // The one it follows may be done already, kept in the list.
      if (target < to[0].at) snack(tr("{{v1}}，只能排在其后", { v1: follows!.done_at === null ? tr("“{{title}}”需等待“{{title2}}”完成", { title: t.title, title2: follows!.title }) : tr("“{{title}}”在“{{title2}}”之后", { title: t.title, title2: follows!.title }) }));
      else if (target > to.at(-1)!.at) snack(tr("“{{title}}”排在“{{title2}}”之后，只能在同一串中移动", { title: t.title, title2: follows!.title }));
      else {
        const place = nearest(to, target);
        if (!place.rows().some((r, i) => r !== i)) return;
        const keys = new Map([...now.keys, ...place.keys()].map((k) => [k.id, k.sort_key]));
        const ops = [...keys].map(([id, sort_key]): Op => ({ op: "task.update", id, sort_key }));
        if (!sorted) return void commit(ops);
        const r = commit([...ops, sortOp(folder, null)]);
        if (r) snack({ text: tr("已改为自定义顺序"), action: tr("撤销"), onAction: () => undo(r.id) });
      }
    },
    ...into,
  });
  return (
    <>
      {/* The panel and the widgets have no graph (docs/desktop.md#菜单栏小窗): the main window, a button
          away, has. */}
      {!layout &&
        (inPanel ? (
          <div className="row rail-note">
            <div className="row-inner">{tr("依赖较多，列表中不显示连线")}</div>
          </div>
        ) : (
          <button
            className="row rail-note"
            onClick={() => {
              if (unfolded) navigate(folderUrl(unfolded.folder));
              setView("graph");
            }}
          >
            <div className="row-inner">
              {tr("依赖较多，列表中不显示连线")}
              <span className="text-primary">{tr("查看关系图")}</span>
            </div>
          </button>
        ))}
      <div className={unfolded ? "rail-list reorderable" : "rail-list reorderable tasks"} ref={list} style={{ "--gutter": `${rail.gutter + indent}px`, "--sep-left": `${rail.gutter + indent}px` }}>
        {layout && <Rail layout={layout} rows={tasks.length} indent={indent} />}
        {tasks.map((t) => {
          const chain = chains.get(t.id);
          return (
            <TaskRow
              key={t.id}
              task={t}
              board={board}
              now={now}
              // Folded up, its rail no longer shows which step it is.
              step={chain?.open === false}
              railX={rail.x(t) + indent}
              leaving={folding.has(t.id)}
              batchable
              selected={selected === t.id}
              chain={chain && { ...chain, whole: true }}
              actions={actions}
            />
          );
        })}
        {all.length > drawn && <More key={drawn} onNear={() => setDrawn(drawn + ROWS_AT_ONCE)} />}
      </div>
    </>
  );
}

/** The lines of `layout` beside the `rows` rows drawn of the list it is in, through their checks as they are: a title may
 * take one line or two. */
function Rail({ layout, rows, indent }: { layout: NonNullable<ReturnType<typeof railLayout>>; rows: number; indent: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<RailRow[]>([]);
  const measure = useCallback(() => {
    const list = svg.current!.parentElement!;
    // Not while one done folds away, the rail out of sight till the rows settle; nor while the list is hidden, as what a folder has
    // unfolded is while folders are dragged: nothing in it has a place then.
    if (!list.offsetParent || list.querySelector(":scope > .leaving")) return;
    const now = [...list.querySelectorAll<HTMLElement>(":scope > .row.task")].map(railRow);
    setDrawn((was) => (was.length === now.length && was.every((r, i) => r.mid === now[i].mid && r.bottom === now[i].bottom) ? was : now));
  }, []);
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const resized = new ResizeObserver(measure);
    resized.observe(svg.current!.parentElement!);
    return () => resized.disconnect();
  }, [measure]);
  return (
    <svg ref={svg} className="rail" width={layout.gutter} height={drawn.at(-1)?.bottom ?? 0} style={{ left: indent }}>
      {drawn.length === rows && layout.paths(drawn).map((p) => <path key={p.key} d={p.d} className={p.live ? "live" : undefined} />)}
    </svg>
  );
}

/** Where row `row` is in its list, and its check, whose middle the rail goes through. */
function railRow(row: HTMLElement): RailRow {
  const check = row.querySelector<HTMLElement>(".check")!;
  const inner = check.offsetParent as HTMLElement;
  const top = row.offsetTop;
  return { top, mid: top + inner.offsetTop + inner.clientTop + check.offsetTop + check.offsetHeight / 2, bottom: top + row.offsetHeight, clear: 12 };
}

/** Where a task is, in its row: the folder's path, after its glyph when the folder has a look. */
export const PathMeta = ({ board, folder }: { board: Board; folder: FolderId | null }) => (
  <span className="named">
    {styled(board, folder) && <FolderGlyph board={board} id={folder} size={14} />}
    <span>{board.place(folder)}</span>
  </span>
);
