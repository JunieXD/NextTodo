// Dragging a task in the calendar to another day, or another half hour of the time grid
// (docs/ui/drag.md): lifted as the lists' rows are (drag.ts), a copy following the pointer over the day
// it would go to, lit, or a frame where it would go; held at the side, the page turns. A block's edges on
// the time grid dragged, it gets longer or shorter. And, with a mouse, a stretch of a day dragged out to add to.

import { type RefObject, useEffect, useRef } from "react";
import type { Task } from "../api/types/Task";
import type { Board } from "../domain/board";
import { minutesOf, timeAt } from "../domain/dates";
import { plus, shifted } from "../domain/repeat";
import { type Block, DAY, type Drawn, drawnOver, edgeAt, HALF, resized, type Shown, type Slot, stretch } from "../domain/timegrid";
import { edgeStep, hearDrags, scrollerOf, SLOP, springs } from "./drag";
import { haptic } from "../ui/haptics";
import { tr } from "../i18n";

/** How near the calendar's side, and how long there, turns the page. */
const EDGE = 32;
const TURN_MS = 700;

/** Half hours in a day of the time grid. */
const SLOTS = DAY / HALF;

/** How far down a day of the time grid a minute is, from the first hour it shows. */
export const down = (minute: number) => `calc((${minute / 60} - var(--from)) * var(--hour))`;

/** Where a block or a frame goes down a day: over minutes `[from, to)`. */
export const across = (from: number, to: number) => ({ top: `calc((${from / 60} - var(--from)) * var(--hour) + 1px)`, height: `calc(${(to - from) / 60} * var(--hour) - 2px)` });

/** The minutes that `column`, a day of the time grid, shows, as the grid has them (`data-shown`). */
const shownIn = (column: HTMLElement) => column.parentElement!.dataset.shown!.split("-").map(Number) as unknown as Shown;

/** As much of the minutes `[from, to)` as `column` shows. */
const within = (column: HTMLElement, from: number, to: number) => {
  const [first, last] = shownIn(column);
  return [Math.min(Math.max(first, from), last), Math.min(Math.max(first, to), last)] as const;
};

/** The minute of the day at `y` down `column`, a day of the time grid. */
export const minuteAt = (column: HTMLElement, y: number) => {
  const box = column.getBoundingClientRect();
  const [first, last] = shownIn(column);
  return first + ((y - box.top) / box.height) * (last - first);
};

/** How far down the screen minute `m` of the day is in `column`, or would be with all the day shown. */
const yOf = (column: HTMLElement, m: number) => {
  const box = column.getBoundingClientRect();
  const [first, last] = shownIn(column);
  return box.top + ((m - first) / (last - first)) * box.height;
};

/** The row of hours folded away at a point, which `springs` unfolds. */
const foldAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>(".tg-fold") ?? null;

/** The step of `HALF` hours nearest to `minutes`, from `least` to `most` of them. */
const steps = (minutes: number, least: number, most: number) => HALF * Math.min(Math.max(Math.round(minutes / HALF), least), most);

/** Whether `t` may be dragged in the calendar: one ended too where it is `drawn` on the day it is due, put to when it was
 * really done, say, but for a repeating one, whose last time is on record there; not in a day's list, which has those done that
 * day but due on another. */
export const movable = (board: Board, t: Task, drawn: boolean) =>
  !!t.due && board.editable(t.folder_id) && (t.done_at === null || (drawn && !t.due.repeat && !t.completions));

/** Why block `b` can't be dragged; none where it can. */
function stays(board: Board, b: Block): string | undefined {
  if (b.later) return tr("重复事项仅可拖动当前的一次");
  if (!board.editable(b.task.folder_id)) return tr("只读文件夹中的事项不可拖动");
  return b.record || !movable(board, b.task, true) ? tr("重复事项完成的一次不可拖动") : undefined;
}

/** What names, on what block `b` is drawn as, the task to drag (docs/ui/drag.md): as it is now, not another time of it; and says why
 * it can't be, for trying to to tell. */
export const dragOf = (board: Board, b: Block) => ({ "data-task": b.later || b.record ? undefined : b.task.id, "data-stays": stays(board, b) });

/** What a block on the time grid of `t` as it is now goes by, due at a time, the `part` of its span it is:
 * from the start of its span within a day. None for a span of a day or more, which is not in the half hours. */
const drawnAs = (t: Task, part: Block["part"]): Drawn | undefined => {
  const d = t.due;
  const f = d?.from;
  if (!d?.time) return undefined;
  const opens = t.start === d.date && t.start_time ? { opens: t.start_time } : {};
  if (!f) return { time: d.time, ...opens };
  if (!f.time) return undefined;
  if (f.date === d.date) return { time: d.time, start: f.time, ...opens };
  return part && { time: d.time, ...(part === "head" && { start: f.time }), part, ...opens };
};

/** Whether the block of `t` on the time grid, the `part` of its span it is, may be made longer or shorter. */
export const sizable = (board: Board, t: Task, part: Block["part"]) => movable(board, t, true) && !!drawnAs(t, part);

/** Whether `now` changed elsewhere since it was `was` in a way that what was dragged would undo: its due
 * date or time, its span's start or when it can be done from moved, or done once more, ended or open again. */
const moved = (now: Task, was: Task) =>
  (now.done_at === null) !== (was.done_at === null) ||
  now.due?.date !== was.due?.date ||
  now.due?.time !== was.due?.time ||
  now.due?.from?.date !== was.due?.from?.date ||
  now.due?.from?.time !== was.due?.from?.time ||
  now.start !== was.start ||
  now.start_time !== was.start_time ||
  now.completions?.count !== was.completions?.count;

/** Whether the details lying over the middle cover a point (docs/ui.md#布局): no day there, nor a side, nor what
 * scrolls scrolled from there. */
const covered = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest(".detail-pane, .pane-edge");

/** The times a frame in the time grid `el` stands for, beside its hours, level with where it starts and ends (docs/ui/drag.md):
 * the hours they would lie on make way. */
function timesBeside(el: HTMLElement) {
  const hours = el.querySelector<HTMLElement>(".tg-hours")!;
  const [top, bottom] = [0, 1].map(() => Object.assign(document.createElement("span"), { className: "at" }));
  hours.append(top, bottom);
  let said = "";
  return {
    /** `start` by minute `from`, `end` by `to`; one not given is on another day, or there is none. */
    say(from: number, to: number, start: string | undefined, end: string | undefined) {
      const now = [from, to, start, end].join();
      if (now === said) return;
      said = now;
      for (const [label, minute, time] of [[top, from, start], [bottom, to, end]] as const) {
        label.textContent = time ?? "";
        label.style.top = down(minute);
      }
      const shown = [top, bottom].filter((s) => s.textContent);
      for (const s of hours.querySelectorAll<HTMLElement>("span:not(.at)")) s.toggleAttribute("data-under", shown.some((t) => Math.abs(t.offsetTop - s.offsetTop) < s.offsetHeight));
    },
    remove() {
      top.remove();
      bottom.remove();
      for (const s of hours.querySelectorAll("[data-under]")) s.removeAttribute("data-under");
    },
  };
}

type Times = ReturnType<typeof timesBeside>;

/** `minutes` from the start of a day, which may be before it or in the next, as the time on their own. */
const timeOn = (minutes: number) => timeAt(minutes - Math.floor(minutes / DAY) * DAY);

export interface CalendarDrag {
  /** The task an element's `data-task` names, if it may be dragged from there, `drawn` on the day it is due or listed. */
  can(id: string, drawn: boolean): Task | undefined;
  /** Says why what was to be dragged stays: an element's `data-stays`. */
  say(why: string): void;
  /** Turns the page `by` one. */
  turn(by: number): void;
  /** Let go on `date`: at `time`, with none for `null`, as it was for none given. */
  drop(t: Task, date: string, time?: string | null): void;
  /** Dragged at an edge: its span to start at `start` (as it does for none) and be due at `due`, on their days. */
  resize(t: Task, start: string | undefined, due: string): void;
}

/** Whether `row` is what a task is drawn as in the calendar, rather than its row in a day's list. */
const isDrawn = (row: HTMLElement) => row.matches(".tg-block, .tg-label");

/** Drags in `page` what has a `data-task` to what has a `data-day`: a day of the time grid (`.tg-col`)
 * by half hours, its row for the day alone (`data-allday`), or a day elsewhere; and a block's
 * `.tg-edge`, with a mouse, or on a phone once held and let go of still. */
export function useCalendarDrag(page: RefObject<HTMLElement | null>, drag: CalendarDrag) {
  const latest = useRef(drag);
  useEffect(() => {
    latest.current = drag;
  });
  useEffect(() => {
    const el = page.current!;
    const scroller = scrollerOf(el);
    let l: {
      task: Task;
      row: HTMLElement;
      drawn: boolean;
      ghost: HTMLElement;
      /** Where the pointer took the row, from its top left corner; where it was held still to, until it
       * moves: let go of there, a block shows its handles; at a side, the page does not turn. */
      grab: { x: number; y: number };
      held: { x: number; y: number } | null;
      /** How far under where it is from its top is: drawn from the first hour shown, or raised for a line of its title to fit. */
      over: number;
      /** On the time grid, for how many minutes it is drawn; the one its top goes to near another, by half hours from where it is,
       * within the day; and from there the minute it is due at. */
      long: number;
      topAt: (minute: number) => number;
      dueAt: (top: number) => number;
      /** The times it would have there, as it is drawn: at its top, and at its bottom. */
      times: (top: number) => [start: string | undefined, end: string | undefined];
      beside?: Times;
      x: number;
      y: number;
      on: HTMLElement | null;
      /** The minute its top is at, over a day of the time grid. */
      top?: number;
      frame: HTMLElement | null;
      side: number;
      turning?: ReturnType<typeof setTimeout>;
      following: number;
      /** For a bar across days, the day it was taken by: moved as many days as the pointer is. */
      by?: string;
      /** A bar in the time grid's row of whole days, which moves along that row alone, its times kept. */
      whole: boolean;
    } | null = null;

    // The side by the details over the middle is where the middle shows up to.
    const shownRight = (right: number) => Math.min(right, document.querySelector(".over .detail-pane")?.getBoundingClientRect().left ?? right);
    // The day of what is on top at a point; on a bar, drawn in the first of its days, the day under it.
    const dayAt = (x: number, y: number) => {
      if (covered(x, y)) return null;
      const hit = document.elementsFromPoint(x, y).filter((e): e is HTMLElement => el.contains(e) && e instanceof HTMLElement);
      return (hit[0]?.closest(".tg-span") ? hit.find((e) => "day" in e.dataset) : hit[0]?.closest<HTMLElement>("[data-day]")) ?? null;
    };
    // Hours folded away open under what is held over them.
    const folds = springs();
    // What it is over, lit or framed; the page turning while it is held at a side.
    const aim = () => {
      const s = l!;
      const [was, at] = [s.on, s.top];
      s.ghost.style.transform = `translate(${s.x - s.grab.x}px, ${s.y - s.grab.y}px)`;
      const on = dayAt(s.x, s.y);
      const column = !s.whole && on?.classList.contains("tg-col") ? on : null;
      if (on !== s.on) {
        if (s.on) delete s.on.dataset.drop;
        if (on && !column) on.dataset.drop = "";
        s.on = on;
      }
      if (column) {
        s.top = s.topAt(minuteAt(column, s.y - s.grab.y - s.over));
        s.frame ??= Object.assign(document.createElement("div"), { className: "tg-new tg-drop" });
        if (s.frame.parentElement !== column) column.append(s.frame);
        const over = within(column, s.top, s.top + s.long);
        Object.assign(s.frame.style, { ...across(...over), left: "2px", right: "2px" });
        (s.beside ??= timesBeside(el)).say(...over, ...s.times(s.top));
      } else {
        s.top = undefined;
        s.frame?.remove();
        s.beside?.remove();
        s.beside = undefined;
      }
      folds.over(on || s.whole ? null : foldAt(s.x, s.y));
      if (was && s.on && (s.on !== was || s.top !== at)) haptic("tick");
      // The page, which stays as what it holds slides in.
      const box = el.getBoundingClientRect();
      const side = s.held || covered(s.x, s.y) ? 0 : s.x < box.left + EDGE ? -1 : s.x > shownRight(box.right) - EDGE ? 1 : 0;
      if (side === s.side) return;
      s.side = side;
      clearTimeout(s.turning);
      if (side) s.turning = setTimeout(turn, TURN_MS);
    };
    // Still held at the side once turned, it turns again.
    const turn = () => {
      const s = l!;
      latest.current.turn(s.side);
      // Ended as the page turned, its row gone.
      if (l !== s) return;
      s.side = 0;
      aim();
    };
    // Each frame, what it is over: as it moves, as what scrolls keeps scrolling near its top or bottom
    // (the time grid's hours), and as a page turned slides in.
    const follow = () => {
      const s = l!;
      if (!s.held && !covered(s.x, s.y)) scroller.scrollTop += edgeStep(scroller, s.x, s.y);
      aim();
      s.following = requestAnimationFrame(follow);
    };

    const { stop } = hearDrags(el, "[data-task], [data-stays]", {
      can: (row) => !!row.dataset.stays || !!latest.current.can(row.dataset.task!, isDrawn(row)),
      refuse(row) {
        const why = row.dataset.stays;
        if (why) latest.current.say(why);
        return !!why;
      },
      lift(row, x, y, held) {
        const drawn = isDrawn(row);
        const task = latest.current.can(row.dataset.task!, drawn)!;
        const box = row.getBoundingClientRect();
        const ghost = row.cloneNode(true) as HTMLElement;
        ghost.classList.add("cal-ghost");
        // Moved by its transform, from the corner.
        Object.assign(ghost.style, { position: "fixed", left: "0", top: "0", width: `${box.width}px`, height: `${box.height}px` });
        // Outside what may move or be cut off: on top of everything.
        document.body.append(ghost);
        row.dataset.lifted = "";
        let placed: Pick<NonNullable<typeof l>, "long" | "topAt" | "dueAt" | "times"> = {
          long: HALF,
          topAt: (minute) => steps(minute, 0, SLOTS - 1),
          dueAt: (top) => top,
          times: (top) => [timeOn(top), undefined],
        };
        const column = row.closest<HTMLElement>(".tg-col");
        const here = column && drawnAs(task, row.dataset.part as Block["part"]);
        let over = 0;
        if (here) {
          const [from, to] = drawnOver(here);
          over = box.top - yOf(column, from);
          const due = minutesOf(here.time);
          const { part, start } = here;
          // Due by 23:59 that day, but for a span, which may come to end the next.
          const most = Math.floor(Math.min(DAY - to, task.due?.from ? DAY : DAY - 1 - due) / HALF);
          const dueAt = (top: number) => due + top - from;
          placed = {
            long: to - from,
            topAt: (minute) => from + steps(minute - from, -Math.floor(from / HALF), most),
            dueAt,
            // Its piece of a span across midnight starts or ends it alone.
            times: (top) => (part || start ? [start && timeOn(minutesOf(start) + top - from), part === "head" ? undefined : timeOn(dueAt(top))] : [timeOn(dueAt(top)), undefined]),
          };
        }
        // The day it was taken by, for a span moved as many days as the pointer is: under it on a bar, else the day
        // it is drawn or listed on (`data-on`, the calendar's list of the day, not a place to drop on); none for
        // one overdue, moved to the day it is dropped on.
        const listed = row.closest<HTMLElement>("[data-day], [data-on]");
        const by = row.classList.contains("tg-span") ? dayAt(x, y)?.dataset.day : (listed?.dataset.day ?? listed?.dataset.on);
        const whole = !!row.closest(".tg-allday .tg-span");
        l = { task, row, drawn, ghost, grab: { x: x - box.left, y: y - box.top }, held: held ? { x, y } : null, over, ...placed, x, y, on: null, frame: null, side: 0, following: 0, by, whole };
        aim();
        l.following = requestAnimationFrame(follow);
      },
      move(x, y) {
        const s = l!;
        Object.assign(s, { x, y });
        if (s.held && Math.hypot(x - s.held.x, y - s.held.y) > SLOP) s.held = null;
      },
      end(drop) {
        const s = l!;
        // Where it is let go, should no frame have come since.
        if (drop) aim();
        l = null;
        cancelAnimationFrame(s.following);
        clearTimeout(s.turning);
        folds.stop();
        s.ghost.remove();
        s.frame?.remove();
        s.beside?.remove();
        delete s.row.dataset.lifted;
        if (s.on) delete s.on.dataset.drop;
        // Held and let go of still, a block on the time grid shows its handles, to make it longer or shorter.
        if (drop && s.held && s.row.querySelector(".tg-edge")) return hold(s.row);
        // Done, given up or moved meanwhile, elsewhere: the time lifted is gone.
        const now = latest.current.can(s.task.id, s.drawn);
        if (!drop || !s.on || !now || moved(now, s.task)) return;
        const on = s.by && now.due ? shifted(now.due.date, s.by, s.on.dataset.day!) : s.on.dataset.day!;
        // A span moved among the hours may come to end on another day, its piece kept within its day.
        const minutes = s.top !== undefined ? s.dueAt(s.top) : 0;
        const day = plus(on, Math.floor(minutes / DAY));
        const at = s.top !== undefined ? timeOn(minutes) : "allday" in s.on.dataset && !s.whole ? null : undefined;
        // Put back where it was, it stays as it is: one due some days after its prerequisites, too.
        if (day === now.due?.date && (at === undefined || (at ?? undefined) === now.due.time)) return;
        latest.current.drop(now, day, at);
      },
    });

    // A block held on a phone shows its handles until a press elsewhere.
    let unhold = () => {};
    const hold = (block: HTMLElement) => {
      unhold();
      block.dataset.sizing = "";
      const out = (e: PointerEvent) => (e.target as Element).closest(".tg-edge")?.closest("[data-sizing]") !== block && unhold();
      unhold = () => {
        delete block.dataset.sizing;
        removeEventListener("pointerdown", out, true);
        unhold = () => {};
      };
      addEventListener("pointerdown", out, true);
    };

    // A block's edge dragged: a frame over what it would then cover, as a drag's, the task changed once let go.
    let sizing: {
      id: number;
      block: HTMLElement;
      edge: "top" | "bottom";
      task: Task;
      drawn: Drawn;
      frame: HTMLElement;
      beside: Times;
      /** How far off the edge's minute the pointer took it: a short block is drawn longer than it is. */
      off: number;
      x: number;
      y: number;
      to: ReturnType<typeof resized>;
      following: number;
    } | null = null;
    /** The pointer whose press was for an edge: the click after it is not one on the block. */
    let spent: number | null = null;
    const aimSize = (s: NonNullable<typeof sizing>) => {
      const column = s.frame.parentElement!;
      s.to = resized(s.drawn, s.edge, minuteAt(column, s.y - s.off), shownIn(column));
      const to: Drawn = s.to ? { ...s.drawn, time: s.to.due, start: s.to.start ?? s.drawn.start } : s.drawn;
      const over = drawnOver(to, 0, shownIn(column));
      Object.assign(s.frame.style, across(...over));
      s.beside.say(...over, ...(to.start || to.part ? ([to.start, to.part === "head" ? undefined : to.time] as const) : ([to.time, undefined] as const)));
    };
    const followSize = () => {
      const s = sizing!;
      // Its day gone, the week turned elsewhere say.
      if (!s.frame.isConnected) return stopSizing(false);
      if (!covered(s.x, s.y)) scroller.scrollTop += edgeStep(scroller, s.x, s.y);
      aimSize(s);
      folds.over(foldAt(s.x, s.y));
      s.following = requestAnimationFrame(followSize);
    };
    const press = (e: PointerEvent) => {
      const edge = (e.target as Element).closest<HTMLElement>(".tg-block > .tg-edge");
      if (!edge || !e.isPrimary || e.button !== 0 || sizing || l) return;
      const block = edge.closest<HTMLElement>("[data-task]")!;
      const task = latest.current.can(block.dataset.task!, true);
      const at = task && drawnAs(task, block.dataset.part as Block["part"]);
      // On a phone, once held: an edge is too thin to find under a finger, which scrolls the grid there.
      if (!at || (e.pointerType !== "mouse" && !("sizing" in block.dataset))) return;
      // Not a press that lifts the block too, nor one that scrolls or swipes.
      e.stopPropagation();
      e.preventDefault();
      spent = e.pointerId;
      block.dataset.lifted = "";
      const frame = Object.assign(document.createElement("div"), { className: "tg-new tg-drop" });
      Object.assign(frame.style, { left: block.style.left, width: block.style.width });
      block.parentElement!.append(frame);
      const side = edge.dataset.edge as "top" | "bottom";
      const off = e.clientY - yOf(block.parentElement!, edgeAt(at, side));
      sizing = { id: e.pointerId, block, edge: side, task: task!, drawn: at, frame, beside: timesBeside(el), off, x: e.clientX, y: e.clientY, to: null, following: 0 };
      followSize();
    };
    const stopSizing = (done: boolean) => {
      const s = sizing!;
      sizing = null;
      cancelAnimationFrame(s.following);
      folds.stop();
      s.frame.remove();
      s.beside.remove();
      delete s.block.dataset.lifted;
      // Done, given up or moved meanwhile, elsewhere: what was dragged is gone.
      const now = latest.current.can(s.task.id, true);
      if (done && s.to && now && !moved(now, s.task)) latest.current.resize(now, s.to.start, s.to.due);
    };
    const sizeTo = (e: PointerEvent) => {
      if (sizing?.id !== e.pointerId) return;
      e.stopPropagation();
      Object.assign(sizing, { x: e.clientX, y: e.clientY });
    };
    const sized = (e: PointerEvent) => {
      if (sizing?.id === e.pointerId) {
        // Where it is let go, should no frame have come since.
        if (e.type === "pointerup" && sizing.frame.isConnected) aimSize(Object.assign(sizing, { x: e.clientX, y: e.clientY }));
        stopSizing(e.type === "pointerup");
      }
      // The click comes right after.
      if (spent === e.pointerId) setTimeout(() => (spent = null), 50);
    };
    const click = (e: Event) => spent !== null && e.stopPropagation();
    const key = (e: KeyboardEvent) => {
      if (!sizing || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      stopSizing(false);
    };
    const blur = () => sizing && stopSizing(false);
    el.addEventListener("pointerdown", press, true);
    el.addEventListener("click", click, true);
    addEventListener("pointermove", sizeTo, true);
    addEventListener("pointerup", sized, true);
    addEventListener("pointercancel", sized, true);
    // Before what else Esc closes, the details say.
    addEventListener("keydown", key, true);
    addEventListener("blur", blur);
    return () => {
      stop();
      unhold();
      if (sizing) stopSizing(false);
      el.removeEventListener("pointerdown", press, true);
      el.removeEventListener("click", click, true);
      removeEventListener("pointermove", sizeTo, true);
      removeEventListener("pointerup", sized, true);
      removeEventListener("pointercancel", sized, true);
      removeEventListener("keydown", key, true);
      removeEventListener("blur", blur);
    };
  }, [page]);
}

/** Drags out a stretch of a day of the time grid in `page`, `pick`ed once let go (docs/ui/calendar.md): with a mouse, from where
 * nothing is on it, a frame over the half hours from the one pressed to the one the pointer is by; and by an edge of what is
 * picked already, with a finger too, `held` there. */
export function useStretchDrag(page: RefObject<HTMLElement | null>, pick: (date: string, at: Slot, held: boolean) => void) {
  const latest = useRef(pick);
  useEffect(() => {
    latest.current = pick;
  });
  useEffect(() => {
    const el = page.current!;
    const scroller = scrollerOf(el);
    let l: {
      column: HTMLElement;
      frame: HTMLElement;
      beside: Times;
      /** The half hour that stays, and the last to the other side of it. */
      from: number;
      to: number;
      /** The edge it is dragged by, and how far off that the pointer took it. */
      edge?: "top" | "bottom";
      off: number;
      x: number;
      y: number;
      following: number;
    } | null = null;
    /** The half hour shown that `y` is in, or, `line`d, how many of the day are over the line nearest to it. */
    const slotAt = (column: HTMLElement, y: number, lined = false) => {
      const [first, last] = shownIn(column);
      const at = minuteAt(column, y) / HALF;
      return Math.min(Math.max(lined ? Math.round(at) : Math.floor(at), first / HALF), last / HALF - (lined ? 0 : 1));
    };
    const aim = () => {
      const s = l!;
      const was = s.to;
      if (!s.edge) s.to = slotAt(s.column, s.y);
      else if (s.edge === "top") s.to = Math.min(slotAt(s.column, s.y - s.off, true), s.from);
      else s.to = Math.max(slotAt(s.column, s.y - s.off, true) - 1, s.from);
      if (s.edge && s.to !== was) haptic("tick");
      const [first, last] = [Math.min(s.from, s.to), Math.max(s.from, s.to)];
      const over = [first * HALF, (last + 1) * HALF] as const;
      Object.assign(s.frame.style, across(...over));
      const { from, time } = stretch(first, last);
      s.beside.say(...over, from, time);
    };
    const folds = springs();
    // Each frame, as what scrolls keeps scrolling near its top or bottom.
    const follow = () => {
      const s = l!;
      // Its day gone, the week turned elsewhere say.
      if (!s.column.isConnected) return end(false);
      if (!covered(s.x, s.y)) scroller.scrollTop += edgeStep(scroller, s.x, s.y);
      aim();
      folds.over(foldAt(s.x, s.y));
      s.following = requestAnimationFrame(follow);
    };
    const start = (at: Omit<NonNullable<typeof l>, "frame" | "beside" | "following">) => {
      const frame = Object.assign(document.createElement("div"), { className: "tg-new tg-drop" });
      Object.assign(frame.style, { left: "2px", right: "2px" });
      at.column.append(frame);
      // What was picked before makes way (dates.css).
      el.dataset.stretching = "";
      l = { ...at, frame, beside: timesBeside(el), following: 0 };
      follow();
    };
    const end = (drop: boolean) => {
      const s = l!;
      // Gone since the last frame, too.
      const picked = drop && s.column.isConnected;
      if (picked) aim();
      l = null;
      cancelAnimationFrame(s.following);
      folds.stop();
      s.frame.remove();
      s.beside.remove();
      delete el.dataset.stretching;
      if (picked) latest.current(s.column.dataset.day!, stretch(s.from, s.to), "sizing" in s.frame.dataset);
    };
    const { stop } = hearDrags(el, ".tg-col, .tg-block", {
      can: (on, held) => !held && on.classList.contains("tg-col"),
      lift(column, x, y) {
        const from = slotAt(column, y);
        start({ column, from, to: from, off: 0, x, y });
      },
      // Ended before it is let go, where its day went.
      move: (x, y) => void (l && Object.assign(l, { x, y })),
      end: (drop) => void (l && end(drop)),
    });

    // By an edge: pressed there and moved; let go of still, it is a tap on what is picked.
    let press: { id: number; x: number; y: number; edge: HTMLElement } | null = null;
    /** The pointer that dragged an edge: no click comes from it. */
    let spent: number | null = null;
    const down = (e: PointerEvent) => {
      // Another finger: it zooms.
      if (!e.isPrimary) return cancel();
      const edge = (e.target as Element).closest<HTMLElement>(".tg-new > .tg-edge");
      if (!edge || e.button !== 0 || l) return;
      // Nor a stretch from there, nor a swipe.
      e.stopPropagation();
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, edge };
    };
    const move = (e: PointerEvent) => {
      if (press?.id !== e.pointerId) return;
      e.stopPropagation();
      if (l) return void Object.assign(l, { x: e.clientX, y: e.clientY });
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= SLOP) return;
      // Gone meanwhile, the week turned elsewhere say.
      const { edge, x, y } = press;
      if (!edge.isConnected) return void (press = null);
      const box = edge.parentElement!.getBoundingClientRect();
      const column = edge.closest<HTMLElement>(".tg-col")!;
      const [first, last] = [slotAt(column, box.top + 2), slotAt(column, box.bottom - 2)];
      const top = edge.dataset.edge === "top";
      spent = e.pointerId;
      start({ column, from: top ? last : first, to: top ? first : last, edge: top ? "top" : "bottom", off: y - (top ? box.top : box.bottom), x, y: e.clientY });
      if ("sizing" in edge.parentElement!.dataset) {
        l!.frame.dataset.sizing = "";
        l!.frame.append(edge.cloneNode());
      }
      haptic("lift");
    };
    const up = (e: PointerEvent) => {
      if (press?.id === e.pointerId) {
        press = null;
        if (l) end(e.type === "pointerup");
      }
      // The click comes right after.
      if (spent === e.pointerId) setTimeout(() => (spent = null), 50);
    };
    const click = (e: Event) => spent !== null && e.stopPropagation();
    const cancel = () => {
      if (press && l) end(false);
      press = null;
    };
    const key = (e: KeyboardEvent) => {
      if (!press || !l || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("click", click, true);
    addEventListener("pointermove", move, true);
    addEventListener("pointerup", up, true);
    addEventListener("pointercancel", up, true);
    addEventListener("keydown", key, true);
    addEventListener("blur", cancel);
    return () => {
      stop();
      cancel();
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("click", click, true);
      removeEventListener("pointermove", move, true);
      removeEventListener("pointerup", up, true);
      removeEventListener("pointercancel", up, true);
      removeEventListener("keydown", key, true);
      removeEventListener("blur", cancel);
    };
  }, [page]);
}
