// Rows in lists: tasks, folders, and the folder view's tasks with the dependency rail on the left.

import { ArrowUpRight, Ban, CalendarArrowRight, CheckCheck, ChevronDown, ChevronRight, Copy, CopyPlus, FolderInput, Check as CheckIcon, type LucideIcon, PanelRightOpen, Pause, Play, RotateCcw, SkipForward, Sparkles, Star, StarOff } from "lucide-react";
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
import { type Board, type Dated, makes } from "../domain/board";
import { completionKey } from "../domain/data";
import { lateness } from "../domain/calendar";
import { dueAfterLabel, dueKind, dueLabel, isoDate, startLabel, upperFirst } from "../domain/dates";
import { readdable } from "../domain/jobs";
import { plainRail, type RailRow, railLayout } from "../domain/rail";
import { firstWords } from "../domain/reminders";
import { skippable } from "../domain/repeat";
import { asShown, moves, sortOp } from "../domain/reorder";
import { inPanel, inWidget } from "../desktop";
import { useBuiltIn, useCommit, useCountdown, useSession, useUndo, useView } from "../session";
import { Tip, useFeedback } from "../ui/feedback";
import { haptic } from "../ui/haptics";
import { useWideWindow } from "../ui/hooks";
import { Box, Check } from "../ui/controls";
import { Hourglass, Clock, Ellipsis, Icon, Inbound, Outbound, Paperclip, Repeat, Trash2, Undo2 } from "../ui/icons";
import { AttachmentChip } from "../ui/attachment-chip";
import { type MenuItem, OpenMenu, type Rect, useRightClick } from "../ui/menu";
import type { SwipeAction } from "../plugins/api";
import { useBadgeSorts } from "./badge-sort";
import { useChoice } from "./batch";
import { inPlace, nearest, useRowDrag } from "./drag";
import { FolderContextMenu } from "./FolderMenu";
import { folderUrl, useFolderView } from "./nav";
import { useMarks } from "./marks";
import { FolderPicker } from "./pickers";
import { useLater } from "./later";
import { useDays } from "./reschedule";
import { FolderGlyph, styled, useTaskColor } from "./folder-look";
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
  /** Moves its due date to `date`, at `time`, with none for `null` or as it is for none given (docs/ui.md#事项菜单). */
  reschedule(t: Task, date: string, time?: string | null): void;
  /** Puts off the tasks after it, which it is due later than (docs/design/dates.md#后续一并顺延). */
  putOffAfter(t: Task): void;
  /** Reminds of it once more at `until`, or for `null` no more (docs/design/dates.md#提醒). */
  remindLater(t: Task, until: number | null): void;
  /** Copies it right after it, open again (docs/design.md#事项). */
  copy(t: Task): void;
  /** Puts its title on the clipboard. */
  copyTitle(t: Task): void;
  /** Hands it back to AI add, as a job (docs/ai.md#重新添加). */
  readd(t: Task): void;
  remove(t: Task): void;
}

/** How many of the attachments a search found a task's row shows; more are counted. */
const FOUND_SHOWN = 3;
/** How far a row is swiped, in px, for letting it go to do what that does. */
const ACTS = 90;

/** Why there is nothing to do with `t` now, put aside as it is (`Board.aside`): its folder is archived, or it is paused, and
 * what for. */
export const asideLabel = (board: Board, t: Task) =>
  board.archived(t.folder_id) ? tr("已归档") : t.pause_note ? tr("已暂停：{{note}}", { note: t.pause_note }) : tr("已暂停");

/** `overdue` or `today` for a task to do due then, which is when the date is coloured. */
export function dueClass(board: Board, t: Task, now: Date): string {
  if (!board.active(t) || !t.due) return "";
  const kind = dueKind(t.due, now);
  return kind === "overdue" || kind === "today" ? kind : "";
}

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
  /** In “接下来”, for an open task with open ones after it: whether they are unfolded under the row
   * (docs/ui/next.md#接下来里的后续). */
  chain?: { open: boolean; toggle(): void };
  /** In the calendar's lists, one not the user's to do, drawn fainter (docs/ui/sharing.md). */
  theirs?: boolean;
  /** In a search's results, its attachments whose names have what was looked for, which open from a line
   * of their own (docs/ui/attachments.md#搜索附件); and whether it is its `number` that was. */
  found?: { list: Attachment[]; number: boolean; open(a: Attachment): void };
  actions: RowActions;
}) {
  const marks = useMarks();
  const status = board.status(t);
  const counts = useCountdown();
  const countdown = counts(t) && status !== "archived" && status !== "done" && status !== "dropped";
  const [notes] = useRowNotes();
  const note = notes ? rowNote(t) : undefined;
  const paths = useFolderPaths();
  const unlocks = status === "ready" ? board.unlocks(t).length : 0;
  const meta: ReactNode[] = [];
  if (found?.number) meta.push(<span key="number">{board.label(t)}</span>);
  if (status === "dropped") meta.push(<span key="dropped">{tr("已放弃")}</span>);
  // In an archived folder's own page, its note says so.
  if (status === "paused" || (status === "archived" && path)) meta.push(<span key="aside" className="m-wait"><span>{asideLabel(board, t)}</span></span>);
  // Its time, should it have been, is no time to do it in while it is paused.
  const dated = !dueTimeOnly && status !== "paused";
  if (path && !underFolder && paths && t.folder_id) meta.push(<PathMeta key="path" board={board} folder={t.folder_id} />);
  // Done for today, as a repeating task done today waits for its next time: shown fainter.
  const doneToday = t.done_at === null && board.doneToday(t, isoDate(now));
  if (doneToday) {
    meta.push(
      <span key="today" className="m-done-today">
        <Icon of={CheckIcon} size={14} />
        {tr("今天已完成")}
      </span>,
    );
  }
  if (dated && t.due) {
    meta.push(
      <span key="due" className={dueClass(board, t, now)}>
        <Icon of={t.due.repeat ? Repeat : Clock} size={14} />
        {upperFirst(dueLabel(t.due, now, countdown))}
      </span>,
    );
    if (dueBy)
      meta.push(
        <span key="by" className="m-warn">
          {tr("晚于后续")}
        </span>,
      );
  } else if (dated && dueBy) {
    meta.push(
      <span key="due" className={dueClass(board, { ...dueBy, due: makes(dueBy) }, now)}>
        <Icon of={Clock} size={14} />
        {tr("后续 {{v1}}", { v1: dueLabel(makes(dueBy), now, counts(dueBy)) })}
      </span>,
    );
  } else if (dated && t.due_after) {
    meta.push(
      <span key="due">
        <Icon of={Clock} size={14} />
        {dueAfterLabel(t.due_after)}
      </span>,
    );
  }
  if (status === "waiting" && board.waitingOn(t) > 0) {
    const on = board.before(t).filter((p) => board.holdsUp(p));
    meta.push(
      <span key="wait" className="m-wait">
        <Icon of={Inbound} size={14} />
        <span>{on.length === 1 ? tr("等“{{title}}”", { title: on[0].title }) : tr("等 {{count}} 项", { count: on.length })}</span>
      </span>,
    );
  }
  if (status === "waiting" && board.notStarted(t)) {
    meta.push(
      <span key="start">
        <Icon of={Hourglass} size={14} />
        {upperFirst(startLabel(t.start!, t.start_time, now))}
      </span>,
    );
  }
  const at = step ? board.step(t) : undefined;
  if (unlocks) {
    meta.push(
      <span key="unlock" className="m-unlock">
        <Icon of={Outbound} size={14} />
        {tr("解锁 {{count}} 项", { count: unlocks })}
      </span>,
    );
  }
  const files = board.attachments(t.id).length;
  if (files) {
    meta.push(
      <span key="files" aria-label={tr("{{count}} 个附件", { count: files })}>
        <Icon of={Paperclip} size={14} />
        {files}
      </span>,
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
    if (a === "reschedule") return can.days ? (row) => open("reschedule", row) : null;
    if (a === "move") return can.move ? (row) => open("move", row) : null;
    if (a === "star") return () => actions.star(acted);
    if (a === "copy") return () => actions.copyTitle(acted);
    if (a === "more") return (row) => open("more", row);
    return null;
  };
  const rightClick = useRightClick((at) => open("more", at), choosing);
  const swiped = useSwipe(inner, choosing || viewing ? null : { left: act(left), right: act(right) });
  const cls = ["row", "task", status, doneToday && "done-today", theirs && "theirs", marks.flash.has(t.id) && "unlocked", leaving && "leaving", fresh && "fresh", selected && "selected", chosen && "chosen", chain?.open && "chain-open", choice.on && !choosing && "off"].filter(Boolean).join(" ");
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
        <span className="task-title">{marks.pop.has(t.id) ? <span>{t.title}</span> : t.title}</span>
        <TitleStar task={t} />
        {at && (
          <span className="task-step">
            {at[0]}/{at[1]}
          </span>
        )}
        <TitleBadges badges={badges.title} />
      </span>
      {note && <span className="task-note">{note}</span>}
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
            status={status}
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
              {/* Its own clicks open an attachment, not the task. */}
              <span className="task-found" onClick={(e) => (e.target as Element).closest(".ref-chip") && e.stopPropagation()}>
                {found.list.slice(0, FOUND_SHOWN).map((a) => (
                  <AttachmentChip key={a.id} a={a} onOpen={found.open} />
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
          {chain && !choosing && (
            <Tip label={chain.open ? tr("收起后续") : tr("展开后续")}>
              <button
                type="button"
                className={`icon-btn sm chain-btn${chain.open ? " open" : ""}`}
                aria-expanded={chain.open}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!swiped.current) chain.toggle();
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

/** A time a repeating task is due later, or was `done`: not a task to tick, but one to open; with its
 * folder's `path` in lists of tasks from many folders. The last time done can be taken back by its circle,
 * `onUndo`. */
export function Occurrence({
  task,
  meta,
  done,
  path,
  time,
  onOpen,
  onUndo,
}: {
  task: Task;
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
  const badges = useRowBadges(task.id);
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
            <span>{meta}</span>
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
      meta={time ? tr("{{time}} · 第 {{n}} 次 · {{v1}}", { time, ...values }) : tr("第 {{n}} 次 · {{v1}}", values)}
      onOpen={() => actions.open(task)}
      onUndo={latest ? () => actions.undoLastDone(task) : undefined}
    />
  );
}

/** A task's menu (docs/ui.md#事项菜单), which a right click opens, and a swipe set to: “打开” unless it is
 * `selected`, “在文件夹中显示” in lists that show the `path`; only those where the user can only view it.
 * With its page of the `days` to move it to, those not done; `move` opening the folder picker; and the
 * dialogs they open. In its `details`, what is not there otherwise (views/detail-bar.tsx). */
export function useTaskMenu(t: Task, now: Date, actions: RowActions, { selected, path, details }: { selected?: boolean; path?: boolean; details?: boolean }) {
  const { board } = useView();
  const { store } = useSession();
  const ai = useBuiltIn("ai");
  const [moving, setMoving] = useState(false);
  const plugins = usePluginMenu({ task: t.id });
  const dates = useDays(isoDate(now), (date) => actions.reschedule(t, date), t.due?.date);
  const later = useLater(board, t, now, (until) => actions.remindLater(t, until));
  // In a plugin's folder out of the folder tree, it stays there and has no folder page to show it on.
  const listed = board.shows(t.folder_id, "tree");
  const seeing: MenuItem[] = [
    ...(selected || details ? [] : [{ icon: PanelRightOpen, label: tr("打开"), onSelect: () => actions.open(t) }]),
    // In the lists of tasks from many folders; not in a desktop widget, which keeps to its own view.
    ...(path && !inWidget && listed ? [{ icon: ArrowUpRight, label: tr("在文件夹中显示"), onSelect: () => actions.reveal(t) }] : []),
  ];
  const dialogs = (
    <>
      {later.dialog}
      {plugins.dialog}
    </>
  );
  const title: MenuItem = { icon: Copy, label: tr("复制标题"), onSelect: () => actions.copyTitle(t) };
  // Reminders are each user's own, of what they can only view too.
  if (!board.editable(t.folder_id)) return { menu: [...seeing, ...later.items, title, ...plugins.items], days: null, move: null, picker: dialogs };
  const open = t.done_at === null;
  const move = () => setMoving(true);
  const heads: MenuItem[] = [
    t.paused
      ? { row: true, icon: Play, label: tr("恢复", { context: "pause" }), onSelect: () => actions.resume(t) }
      : open
        ? { row: true, icon: CheckIcon, label: tr("完成"), onSelect: () => actions.toggle(t) }
        : { row: true, icon: RotateCcw, label: tr("重新打开"), onSelect: () => actions.toggle(t) },
    ...(open ? [{ row: true, icon: CalendarArrowRight, label: tr("改期"), items: dates.items }] : []),
    ...(listed ? [{ row: true, icon: FolderInput, label: tr("移动"), onSelect: move }] : []),
    { row: true, icon: Trash2, label: tr("删除"), danger: true, onSelect: () => actions.remove(t) },
    ...seeing,
    t.starred ? { icon: StarOff, label: tr("取消标星"), onSelect: () => actions.star(t) } : { icon: Star, label: tr("标星"), onSelect: () => actions.star(t) },
  ];
  const rest: MenuItem[] = [
    ...later.items,
    ...(details && store.lastDone(t) ? [{ icon: Undo2, label: tr("撤销上一次完成"), onSelect: () => actions.undoLastDone(t) }] : []),
    ...(!t.paused && skippable(t, isoDate(now)) ? [{ icon: SkipForward, label: tr("跳过这一次"), onSelect: () => actions.skip(t) }] : []),
    ...(open && !t.paused ? [{ icon: Pause, label: tr("暂停"), onSelect: () => actions.pause(t) }] : []),
    ...(t.due?.repeat ? [{ icon: CheckCheck, label: tr("结束重复并完成"), onSelect: () => actions.endRepeat(t) }] : []),
    ...(open ? [{ icon: Ban, label: tr("放弃"), onSelect: () => actions.drop(t) }] : []),
    ...(ai && readdable(board, t) ? [{ icon: Sparkles, label: tr("AI 重新添加"), onSelect: () => actions.readd(t) }] : []),
    title,
    // It goes beside it: not in an archived folder, which takes nothing more.
    ...(board.archived(t.folder_id) ? [] : [{ icon: CopyPlus, label: tr("复制一份"), onSelect: () => actions.copy(t) }]),
    ...plugins.items,
  ];
  const menu = details ? [...rest, { icon: Trash2, label: tr("删除"), danger: true, apart: true, onSelect: () => actions.remove(t) }] : [...heads, ...rest];
  const picker = (
    <>
      {moving && <FolderPicker mode="move" current={t.folder_id} onPick={(f: FolderId | null) => actions.move(t, f)} onClose={() => setMoving(false)} />}
      {dates.dialog}
      {dialogs}
    </>
  );
  const can = opens(board, t);
  return { menu, days: can.days ? dates.items : null, move: can.move ? move : null, picker };
}

/** What a task's menu opens on besides its menu, as a swipe opens it: the days to move it to. */
type Opening = "reschedule" | "move" | "more";

/** What a task's menu has that a swipe can open by itself: the days to move it to, while it is open; the folder
 * picker, while it is in the folder tree. Neither in a folder only viewed. */
function opens(board: Board, t: Task) {
  const editable = board.editable(t.folder_id);
  return { days: editable && t.done_at === null, move: editable && board.shows(t.folder_id, "tree") };
}

/** Task `task`'s menu as `how` opens it, built only now: the days to move it to or all of it, hung `at` a point
 * right-clicked or a box on the page, as of a row in a plugin's frame, or in a row; or the folder picker. With the
 * dialogs they open, which it stays for once the menu closes. */
function TaskMenuAt({
  task,
  now = new Date(),
  actions,
  selected,
  path = true,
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
  const { menu, days, move, picker } = useTaskMenu(task, now, actions, { selected, path });
  const [held, setHeld] = useState(how !== "move");
  useEffect(() => {
    if (how === "move") move?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens
  }, []);
  const items = how === "reschedule" ? days : menu;
  const shown = held && items && (at instanceof Element ? createPortal(<OpenMenu items={items} onClose={() => setHeld(false)} />, at) : <OpenMenu items={items} at={at} onClose={() => setHeld(false)} />);
  return (
    <>
      {shown}
      {picker}
    </>
  );
}

/** `TaskMenuAt` for the `n`th swipe in a frame, as the app hands it to the frames (plugins/host.tsx `SwipedMenus`). */
export const swipedMenu = ({ n, ...swiped }: { task: Task; how: Opening; at: Rect; actions: RowActions; n: number }) => <TaskMenuAt key={n} {...swiped} />;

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
  reschedule: [CalendarArrowRight, tr("改期")],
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
        const dy = e.clientY - s.y;
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          s = null;
          return;
        }
        if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy)) return;
        // Nothing that way: a swipe there is no swipe.
        if (!(dx > 0 ? sides.right : sides.left)) {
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
  return swiped;
}

/** Folder `folder`'s row in a list, `depth` levels in from the page's own folders, with the arrow that
 * unfolds what it holds in place, when it holds something to unfold (docs/ui.md#布局); `listed` among those a search found
 * or the archived ones, with where it is instead. */
export function FolderRow({
  folder,
  board,
  depth = 0,
  unfold = null,
  listed,
  onOpen,
}: {
  folder: Folder;
  board: Board;
  depth?: number;
  unfold?: { open: boolean; toggle(): void } | null;
  listed?: "found" | "archive";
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
              <FolderName board={board} id={folder.id} />
            </span>
            <span className="folder-sub">{sub}</span>
          </span>
          <span className="chev">
            <Icon of={ChevronRight} size={18} />
          </span>
        </div>
      </button>
    </FolderContextMenu>
  );
}

/** What a row shows of the task's description, when the lists show it: its first line with words on it. */
const rowNote = (t: Task) => firstWords(t.description);

/** How many lanes the rail may take before the list goes without it: on a phone, on a computer. */
export const MAX_LANES = { narrow: 3, wide: 5 };

export function RailList({
  tasks,
  folding,
  board,
  now,
  selected,
  actions,
  unfolded,
}: {
  tasks: Task[];
  /** Those folding away, completed. */
  folding: Set<TaskId>;
  board: Board;
  now: Date;
  selected: TaskId | null;
  actions: RowActions;
  /** The tasks are those of `folder`, unfolded in place in the folder above, `indent` further in
   * (docs/ui.md#布局). */
  unfolded?: { folder: FolderId; indent: number };
}) {
  // With more lanes the titles get squeezed: the graph view shows them better.
  const layout = railLayout(tasks, board, MAX_LANES[useWideWindow() ? "wide" : "narrow"]);
  const rail = layout ?? { ...plainRail, x: () => plainRail.x };
  const indent = unfolded?.indent ?? 0;
  const [, setView] = useFolderView();
  const [, navigate] = useLocation();
  const commit = useCommit();
  const { snack } = useFeedback();
  const undo = useUndo();
  const list = useRef<HTMLDivElement>(null);
  const choice = useChoice();
  // Sorted otherwise than by hand, they are moved as they show, which the move saves as the manual order
  // (docs/design.md#排序).
  const folder = tasks[0].folder_id;
  const sorted = board.sortBy(folder) !== undefined;
  const shown = () => (sorted ? asShown(board, tasks) : { list: tasks, keys: [] });
  // Only into a folder while listed by a plugin's badges, the user's own order, which would become all members'
  // by hand.
  const byBadges = useBadgeSorts()(folder) !== undefined;
  useRowDrag(list, ".row.task", {
    off: choice.on || tasks.some((t) => !board.editable(t.folder_id)),
    places: (from) => (byBadges ? inPlace(list, ".row.task", from) : moves(board, shown().list, from).to),
    drop(from, target) {
      if (byBadges) return;
      const t = tasks[from];
      const now = shown();
      const { to, follows } = moves(board, now.list, from);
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
    canInto: (from, folder) => folder !== tasks[from].folder_id && board.editable(folder),
    into: (from, folder) => actions.move(tasks[from], folder),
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
        {tasks.map((t) => (
          <TaskRow key={t.id} task={t} board={board} now={now} railX={rail.x(t) + indent} leaving={folding.has(t.id)} batchable selected={selected === t.id} actions={actions} />
        ))}
      </div>
    </>
  );
}

/** The lines of `layout` beside the `rows` rows of the list it is in, through their checks as they are drawn: a title may
 * take one line or two. */
function Rail({ layout, rows, indent }: { layout: NonNullable<ReturnType<typeof railLayout>>; rows: number; indent: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<RailRow[]>([]);
  const measure = useCallback(() => {
    const list = svg.current!.parentElement!;
    // Not while one done folds away, the rail out of sight till the rows settle.
    if (list.querySelector(":scope > .leaving")) return;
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
      {drawn.length === rows && layout.paths((i) => drawn[i]).map((p) => <path key={p.key} d={p.d} className={p.live ? "live" : undefined} />)}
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
function PathMeta({ board, folder }: { board: Board; folder: FolderId }) {
  const place = board.place(folder);
  return styled(board, folder) ? (
    <span className="m-folder">
      <FolderGlyph board={board} id={folder} size={14} />
      <span className="m-path">{place}</span>
    </span>
  ) : (
    <span className="m-path">{place}</span>
  );
}
