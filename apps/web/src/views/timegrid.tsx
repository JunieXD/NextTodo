// The calendar's time grid (docs/ui/calendar.md): a week by the hour, what is due at its minute, from when it starts that day if it
// does, and what is due on a day alone above them; a tap where nothing is picks that half hour to add to.

import { ChevronsDownUp } from "lucide-react";
import { type ComponentProps, type CSSProperties, type ReactNode, startTransition, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "wouter";
import type { Board } from "../domain/board";
import { completionKey } from "../domain/data";
import { day, isoTime, monthDay, timeAt, weekdayLong, weekdayName, weekdayOf } from "../domain/dates";
import { type Block, DAY, drawnOver, firstLook, fit, type Fold, foldOf, HALF, laneSpans, layOut, opensAt, type Piece, type Shown, shownBy, type Slot, slotTime, spanOf, spansBetween, timed } from "../domain/timegrid";
import { widgetLabel } from "../desktop";
import { useCalendarShows } from "../next-filter";
import { useMarked } from "./tags";
import { usePrefs, useView } from "../session";
import { Batches } from "../ui/batches";
import { Modal } from "../ui/feedback";
import { useWideWindow } from "../ui/hooks";
import { Icon, Plus } from "../ui/icons";
import { ContextMenu } from "../ui/menu";
import { type Tint, blockTint } from "../ui/tint";
import { useTaskActions } from "./actions";
import { useChoice } from "./batch";
import { across, down, dragOf, minuteAt, sizable } from "./calendar-drag";
import { scrollerOf } from "./drag";
import { useTaskColor } from "./folder-look";
import { DayNote, daySpoken, isRest, useDayShown } from "./daynote";
import { useSelection } from "./nav";
import { hourHigh, useHourZoom } from "./timegrid-zoom";
import { useTyped } from "./typed";
import { Occurrence, type RowActions, TaskRow, TimeDoneRow, useTaskMenu } from "./rows";
import { textScale } from "../text-scale";
import { tr } from "../i18n";

/** How narrow a block may be beside others and how high a line of it is, before the system's font size enlarges its text; and the room
 * around each, on both sides, and above and below. */
const MIN_BLOCK = 50;
const LINE = 13;
const AROUND = 4;
const BETWEEN = 2;

/** Hour labels this close to now, in minutes, make way for its time; further where an hour is lower than usual, `zoom` times. */
const nearNow = (zoom: number) => Math.max(20, 12.5 / zoom);

/** A block's key among a day's. */
export const keyOf = (b: Block) => (b.record ? `record ${completionKey(b.record)}` : `${b.later ? "later" : "task"} ${b.task.id}${b.part ? ` ${b.part}` : ""}`);

/** What a block has room for (docs/ui/calendar.md): so many lines of its title; its times under that or beside it, from when to when or
 * from when alone; and its circle. `flat`, one line is all. */
interface Room {
  lines: number;
  time: "under" | "beside" | null;
  both: boolean;
  ring: boolean;
  flat: boolean;
}

/** What one `width` by `height` px has room for. */
function roomIn(width: number, height: number): Room {
  const [w, h] = [width / textScale(), height / textScale()];
  const lines = Math.max(1, Math.floor((h - 3) / LINE));
  const ring = w >= 84;
  const time = w < 38 ? null : lines > 1 ? "under" : w >= 150 ? "beside" : null;
  return { lines: time === "under" ? lines - 1 : lines, time, both: w >= (ring ? 86 : 68), ring, flat: lines === 1 };
}

/** The hours shown of those the account's settings have, and the others, folded away in a row before them and one after, till opened:
 * by a tap, by what is dragged resting there, and by itself for what is `needed`, now and what is picked to add to, as that comes to be
 * there; and folded again by hand, or once the grid is left. */
function useFolds(needed: Shown[]) {
  const [from, to] = shownBy(usePrefs().time_grid_hours);
  const [open, setOpen] = useState({ early: false, late: false });
  const [was, setWas] = useState({ early: false, late: false });
  const there = { early: needed.some((n) => n[0] < from), late: needed.some((n) => n[1] > to) };
  if (there.early !== was.early || there.late !== was.late) {
    setWas(there);
    setOpen({ early: open.early || (there.early && !was.early), late: open.late || (there.late && !was.late) });
  }
  const shown: Shown = [open.early ? 0 : from, open.late ? DAY : to];
  return {
    shown,
    folds: [
      ...(from > 0 ? [{ fold: "early" as const, from: 0, to: from, open: open.early }] : []),
      ...(to < DAY ? [{ fold: "late" as const, from: to, to: DAY, open: open.late }] : []),
    ],
    turn: (fold: Fold, on: boolean) => setOpen({ ...open, [fold]: on }),
  };
}

/** Where a block goes: over minutes `[from, to)`, `i`th of `k` side by side. */
const place = (from: number, to: number, i: number, k: number): CSSProperties => ({
  ...across(from, to),
  left: `calc(${i} * 100% / ${k} + ${AROUND / 2}px)`,
  width: `calc(100% / ${k} - ${AROUND}px)`,
});

/** `11月25日 周三` */
const dayName = (date: string) => {
  const d = day(date);
  return tr("{{date}} {{weekday}}", { date: monthDay(d), weekday: weekdayName(d) });
};

/** The week of `days`, or three of them, `picked` among them, with the `blocks` of each (`weekBlocks`); `at`, what is
 * picked on it to add to. `onPick` picks a day, and a half hour of it or none; `onWrite`, a tap on the frame of what is
 * picked, or a mouse's click picking it, is to write what to add there. A stretch is dragged out by `useStretchDrag`, the frame's edges too. */
export function TimeGrid({
  days,
  blocks: week,
  today,
  picked,
  at,
  now,
  onPick,
  onWrite,
  corner,
}: {
  days: string[];
  blocks: Map<string, Block[]>;
  today: string;
  picked: string;
  at: Slot | null;
  now: Date;
  onPick(date: string, at?: Slot): void;
  onWrite(): void;
  /** Left of the days. */
  corner?: ReactNode;
}) {
  const { board } = useView();
  const wide = useWideWindow();
  const noted = useDayShown();
  const actions = useTaskActions();
  const { selected } = useSelection();
  const shows = useCalendarShows(board);
  const marked = useMarked(days[0], days[days.length - 1]);
  /** The minutes of blocks gone together, or of those folded away, open in a panel. */
  const [cell, setCell] = useState<{ date: string; from: number; to: number; fold?: Fold } | null>(null);
  const [allDay, setAllDay] = useState(false);
  // How wide a day and how high an hour are, which what is on them goes by; zoomed, every so much higher, once there is time.
  const cols = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ day: 100, hour: 64 });
  const count = days.length;
  const minutes = now.getHours() * 60 + now.getMinutes();
  const thisWeek = days.includes(today);
  const { shown, folds, turn } = useFolds([...(thisWeek ? [[minutes, minutes + 1] as const] : []), ...(at && days.includes(picked) ? [drawnOver({ time: at.time, start: at.from })] : [])]);
  const [shownFrom, shownTo] = shown;
  const hours = (shownTo - shownFrom) / 60;
  const nowShown = thisWeek && minutes >= shownFrom && minutes < shownTo;
  useLayoutEffect(() => {
    const el = cols.current!;
    const measure = () => {
      const now = { day: el.clientWidth / count, hour: el.clientHeight / hours };
      setSize((was) => (was.day === now.day && Math.abs(now.hour / was.hour - 1) < 0.04 ? was : now));
    };
    measure();
    const measured = new ResizeObserver(() => startTransition(measure));
    measured.observe(el);
    return () => measured.disconnect();
  }, [count, hours]);
  const abreast = Math.max(1, Math.floor(size.day / (MIN_BLOCK * textScale() + AROUND)));
  /** The fewest minutes a block is drawn over: a line of its title. */
  const least = ((LINE * textScale() + BETWEEN) * 60) / size.hour;
  const roomOf = (from: number, to: number, k: number) => roomIn(size.day / k - AROUND, ((to - from) * size.hour) / 60 - BETWEEN);
  // Opened, and on to another week, at a time worth seeing, below the days that stay on top.
  const head = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const first = days[0];
  useLayoutEffect(() => {
    // Below the days and what stays on top over them.
    mark.current!.style.scrollMarginTop = `${head.current!.offsetHeight + parseFloat(getComputedStyle(head.current!).top)}px`;
    mark.current!.scrollIntoView({ block: "start" });
  }, [first]);
  // What a link picks comes in sight too.
  useLayoutEffect(() => {
    const frame = at && cols.current!.querySelector<HTMLElement>(".tg-new");
    if (!frame) return;
    const { top, bottom } = frame.getBoundingClientRect();
    if (bottom < head.current!.getBoundingClientRect().bottom || top > scrollerOf(frame).getBoundingClientRect().bottom) frame.scrollIntoView({ block: "center" });
  }, [at, picked]);
  const grid = useRef<HTMLDivElement>(null);
  const zoom = useHourZoom(grid, cols);
  // Under what is dragged they open upwards, the hours it is over staying there.
  const turned = useEffectEvent(turn);
  useEffect(() => {
    const el = grid.current!;
    const unfold = (e: Event) => {
      const fold = (e.target as HTMLElement).dataset.fold as Fold;
      const end = () => cols.current!.getBoundingClientRect().bottom;
      const was = end();
      flushSync(() => turned(fold, true));
      if (fold === "early") scrollerOf(el).scrollTop += end() - was;
    };
    el.addEventListener("unfold", unfold);
    return () => el.removeEventListener("unfold", unfold);
  }, []);
  const opening = opensAt(week, now, today);
  // On the row of those folded before them too, unless that leaves more than an hour to scroll by.
  const onTop = opening <= shownFrom + 60 && folds[0]?.fold === "early";
  const fits = wide ? 3 : 2;
  // Spans of dates, and of a day or more, across the row of whole days, a line left in each day for its own
  // or how many more, as the month with titles has them; all of them once it is opened.
  const spans = spansBetween(board, days[0], days[days.length - 1], now, shows, false);
  const folded = laneSpans(spans, days, fits - 1);
  const { lanes } = allDay ? laneSpans(spans, days, Infinity) : folded;
  // Opening a task from the panel closes it.
  const fromPanel: RowActions = { ...actions, open: (t) => (setCell(null), actions.open(t)) };
  // Gone with the week it is in, or once nothing is left in it.
  const inCell =
    cell &&
    week
      .get(cell.date)
      ?.filter(timed)
      .filter((b) => {
        const fold = foldOf(b, shown);
        if (cell.fold || fold) return cell.fold === fold;
        const [from, to] = drawnOver(b, least, shown);
        return from < cell.to && to > cell.from;
      });
  if (cell && !inCell?.length) setCell(null);
  // Nor over what opens meanwhile from it or a snackbar: a copy's details from a block's menu, the tasks
  // added (`/added/…` over the panel's page).
  const [location] = useLocation();
  const [over, setOver] = useState({ location, selected });
  if (over.location !== location || over.selected !== selected) {
    setOver({ location, selected });
    setCell(null);
  }
  /** Whether the last press on the hours was a mouse's: a click doesn't tell in every browser. */
  const mouse = useRef(false);
  /** Whether what is picked was by a finger: its frame has handles to drag it longer by, on a phone from the start. */
  const [touched, setTouched] = useState(() => matchMedia("(pointer: coarse)").matches);
  // A block's menu and the picker it opens send their clicks to the day too, by React's tree.
  const onDay = (e: React.MouseEvent) => e.currentTarget.contains(e.target as Node);

  const blockButton = (b: Block, style?: CSSProperties, room?: Room) => {
    const [from, to] = b.time !== null && room ? spanOf({ ...b, time: b.time }) : shown;
    const cut = `${from < shownFrom ? "from-before" : ""} ${to > shownTo ? "on-after" : ""}`.trim() || undefined;
    return <DayBlock key={keyOf(b)} block={b} now={now} actions={actions} className={cut} style={style} room={room} />;
  };
  const foldRow = (which: Fold) => {
    const f = folds.find((f) => f.fold === which);
    if (!f) return null;
    const name = `${timeAt(f.from)}–${timeAt(f.to)}`;
    return (
      <div className="tg-row tg-fold" data-fold={which} data-closed={f.open ? undefined : ""} onClick={() => f.open || turn(which, true)}>
        <button type="button" className="tg-gutter" aria-expanded={f.open} aria-label={f.open ? tr("收起 {{hours}}", { hours: name }) : name} onClick={(e) => (e.stopPropagation(), turn(which, !f.open))}>
          {f.open ? <Icon of={ChevronsDownUp} size={14} /> : `${f.from / 60}–${f.to / 60}`}
        </button>
        {days.map((d) => {
          const list = f.open ? [] : week.get(d)!.filter((b) => timed(b) && foldOf(b, shown) === which);
          return (
            <div key={d} className="tg-cell">
              {list.length > 0 && (
                <MergedBlock label blocks={list} onOpen={() => setCell({ date: d, from: f.from, to: f.to, fold: which })}>
                  {tr("{{count}} 项", { count: list.length })}
                </MergedBlock>
              )}
            </div>
          );
        })}
        {which === "early" && onTop && <div ref={mark} className="tg-mark" />}
      </div>
    );
  };
  return (
    <div
      ref={grid}
      className={count > 3 ? "tg whole" : "tg"}
      style={{ "--days": count, "--from": shownFrom / 60, "--hours": hours, ...(zoom !== 1 && { "--hour": hourHigh(zoom) }) }}
    >
      <div ref={head} className="tg-head">
        <div className="tg-row">
          <span className="tg-corner">{corner}</span>
          {days.map((d) => (
            <button
              key={d}
              type="button"
              className="tg-day"
              aria-pressed={d === picked}
              aria-current={d === today ? "date" : undefined}
              aria-label={tr("{{weekday}}，{{date}}{{notes}}", { weekday: weekdayLong(day(d)), date: monthDay(day(d)), notes: daySpoken(d, noted, marked.get(d)) })}
              onClick={() => onPick(d)}
            >
              <small>{d === today ? tr("今") : weekdayOf(day(d))}</small>
              <span className="cal-num">{Number(d.slice(8))}</span>
              <DayNote date={d} shown={noted} mark={marked.get(d)} />
            </button>
          ))}
        </div>
        <div className="tg-row tg-allday">
          <span className="tg-gutter">{tr("全天")}</span>
          {days.map((d) => {
            const list = week.get(d)!.filter((b) => !b.time && !b.across);
            // As many as fit folded: the bars, then those of the day alone, the last line how many more.
            const [bars, hidden] = [folded.lanes.get(d)!, folded.over.get(d) ?? 0];
            const left = fits - bars.length;
            const { shown, merged } = hidden ? { shown: list.slice(0, left - 1), merged: list.slice(left - 1) } : fit(list, left);
            const more = merged.length + hidden;
            return (
              <div key={d} className="tg-cell" data-day={d} data-allday="" onClick={(e) => onDay(e) && onPick(d)}>
                {lanes.get(d)!.map((p, lane) =>
                  p ? <SpanBar key={`${keyOf(p.span.block)} ${p.span.to}`} piece={p} now={now} actions={actions} precise tabIndex={0} /> : <span key={`lane ${lane}`} className="tg-lane" aria-hidden />,
                )}
                {(allDay ? list : shown).map((b) => blockButton(b))}
                {more > 0 && (
                  <button type="button" className="tg-label more" onClick={(e) => (e.stopPropagation(), setAllDay(!allDay))}>
                    {allDay ? tr("收起") : `+${more}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {foldRow("early")}
      <div className="tg-body">
        <div className="tg-hours" aria-hidden>
          {Array.from({ length: hours - 1 }, (_, i) => shownFrom / 60 + i + 1)
            .filter((h) => !nowShown || Math.abs(h * 60 - minutes) >= nearNow(zoom))
            .map((h) => (
              <span key={h} style={{ top: down(h * 60) }}>
                {h}:00
              </span>
            ))}
          {nowShown && (
            <span className="now" style={{ top: down(minutes) }}>
              {isoTime(now)}
            </span>
          )}
        </div>
        <div ref={cols} className="tg-cols" data-shown={shown.join("-")} onPointerDown={(e) => (mouse.current = e.pointerType === "mouse")}>
          {nowShown && <div className="tg-now" style={{ top: down(minutes) }} />}
          {days.map((d) => {
            const pick = (e: React.MouseEvent<HTMLDivElement>) => {
              if (!onDay(e)) return;
              onPick(d, { time: slotTime(Math.floor(Math.min(minuteAt(e.currentTarget, e.clientY), shownTo - 1) / HALF)) });
              setTouched(!mouse.current);
              if (mouse.current) onWrite();
            };
            return (
              <div key={d} className={`tg-col${d === today ? " today" : isRest(d, noted) ? " rest" : ""}`} data-day={d} onClick={pick}>
                {d === today && nowShown && <div className="tg-now-today" style={{ top: down(minutes) }} />}
                {at && d === picked && !foldOf({ time: at.time, start: at.from }, shown) && <PickedFrame at={at} shown={shown} roomOf={roomOf} touched={touched} onWrite={onWrite} />}
                {layOut(week.get(d)!.filter(timed), abreast, least, shown).map((p) =>
                  "block" in p ? (
                    blockButton(p.block, place(p.from, p.to, p.i, p.k), roomOf(p.from, p.to, p.k))
                  ) : (
                    <MergedBlock
                      key={`merged ${p.from}`}
                      blocks={p.merged}
                      style={place(p.from, p.to, p.i, p.k)}
                      onOpen={() => setCell({ date: d, from: p.from, to: p.to })}
                    >
                      {p.k > 1 ? `+${p.merged.length}` : tr("{{count}} 项", { count: p.merged.length })}
                    </MergedBlock>
                  ),
                )}
              </div>
            );
          })}
          {!onTop && <div ref={mark} className="tg-mark" style={{ top: down(opening) }} />}
        </div>
      </div>
      {foldRow("late")}
      {cell && inCell && (
        <Modal title={`${dayName(cell.date)} ${timeAt(Math.floor(cell.from))}–${timeAt(Math.ceil(cell.to))}`} onClose={() => setCell(null)}>
          <div className="group tasks">
            <Batches>
              {inCell.map((b) =>
                b.later ? (
                  <Occurrence path key={keyOf(b)} task={b.task} due={cell.date} meta={tr("{{time}} · 之后的一次", { time: b.time })} onOpen={() => fromPanel.open(b.task)} />
                ) : b.record ? (
                  <TimeDoneRow key={keyOf(b)} task={b.task} record={b.record} time={b.time} actions={fromPanel} />
                ) : (
                  <TaskRow key={keyOf(b)} task={b.task} board={board} now={now} path theirs={b.theirs} dueTimeOnly selected={selected === b.task.id} actions={fromPanel} />
                ),
              )}
            </Batches>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** The frame of what is picked to add to: a +, or, once the quick add bar is written in, what is written there, looking as the block
 * it is to be; a caret till there is any. `touched`, picked by a finger, it has handles. */
function PickedFrame({ at, shown, roomOf, touched, onWrite }: { at: Slot; shown: Shown; roomOf(from: number, to: number, k: number): Room; touched: boolean; onWrite(): void }) {
  const typed = useTyped();
  const [from, to] = drawnOver({ time: at.time, start: at.from }, 0, shown);
  const room = roomOf(from, to, 1);
  return (
    <button type="button" className={typed ? `tg-new typed${room.flat ? " flat" : ""}` : "tg-new"} data-sizing={touched ? "" : undefined} aria-label={tr("添加事项")} style={place(from, to, 0, 1)} onClick={(e) => (e.stopPropagation(), onWrite())}>
      {typed === null ? (
        <Icon of={Plus} size={16} />
      ) : typed ? (
        <Said title={typed} from={at.from} to={at.time} room={room} />
      ) : (
        <i className="tg-caret" />
      )}
      <span className="tg-edge" data-edge="top" aria-hidden />
      <span className="tg-edge" data-edge="bottom" aria-hidden />
    </button>
  );
}

/** The tasks of `blocks` that can be chosen with others (docs/ui/batch.md): as they are now, not other times of them,
 * where the user may change them; none in a desktop widget, which keeps to its view. */
export const choosable = (board: Board, blocks: Block[]) => (widgetLabel !== null ? [] : blocks.filter((b) => !b.later && !b.record && board.editable(b.task.folder_id)).map((b) => b.task));

/** Blocks at one time with no room each, together, or, a `label`, those of hours folded away: opening them, or, while choosing, choosing
 * all of them that can be, or letting them go. */
function MergedBlock({ blocks, label, style, onOpen, children }: { blocks: Block[]; label?: boolean; style?: CSSProperties; onOpen(): void; children: ReactNode }) {
  const { board } = useView();
  const choice = useChoice();
  const ids = choice.on ? choosable(board, blocks).map((t) => t.id) : [];
  const chosen = ids.filter((id) => choice.has(id)).length;
  const all = chosen > 0 && chosen === ids.length;
  const look = all ? "chosen" : `${firstLook(blocks)}${chosen > 0 ? " some" : ""}${blocks.every((b) => b.theirs) ? " theirs" : ""}${choice.on && !ids.length ? " off" : ""}`;
  return (
    <button type="button" className={`${label ? "tg-label" : "tg-block"} merged ${look}`} style={style} aria-pressed={choice.on ? all : undefined} onClick={(e) => (e.stopPropagation(), choice.on ? choice.group(ids) : onOpen())}>
      <span>{children}</span>
    </button>
  );
}

/** From when to when, `both` or from when alone; of a piece of a span, the end that is on its day; when it is due, with no start. */
const timesOf = (from: string | undefined, to: string, part: Block["part"], both: boolean) =>
  part === "head" ? `${from}–` : part === "tail" ? `–${to}` : from === undefined || from === to ? to : both ? `${from}–${to}` : from;

/** What a block says, as far as it has `room`: its title, and its times. */
function Said({ title, from, to, part, room }: { title: string; from?: string; to: string; part?: Block["part"]; room: Room }) {
  return (
    <span className={room.time === "beside" ? "tg-said beside" : "tg-said"}>
      <span className="tg-title" style={{ "--lines": room.lines } as CSSProperties}>
        {title}
      </span>
      {room.time && <time>{timesOf(from, to, part, room.both)}</time>}
    </span>
  );
}

/** How far from the middle of a block's circle a press is on it, in px. */
const RING = 14;

/** What is on a day, which opens its task: a block at its time, with `room` for so much, whose circle ends it; or a `label`, for one due
 * on the day alone or in the month with titles. That of a task as it is now has the task's menu on a right click. */
export function DayBlock({
  block,
  now,
  actions,
  label,
  timed,
  room,
  ...rest
}: { block: Block; now: Date; actions: RowActions; label?: boolean; timed?: boolean; room?: Room } & Pick<ComponentProps<"button">, "className" | "style" | "tabIndex">) {
  const button = <BlockButton {...rest} block={block} label={label || !block.time} timed={timed} room={room} onOpen={() => actions.open(block.task)} onToggle={() => actions.toggle(block.task)} />;
  return block.later || block.record ? button : <TaskMenu block={block} now={now} actions={actions}>{button}</TaskMenu>;
}

/** A span's piece in the month with titles (docs/ui/calendar.md): a label across its days in the week, drawn
 * in the first of them. Rounded where it starts and is due, else to the edge, going on in the week before or
 * after. On a phone, as the labels, not one to aim at; on a computer it opens its task. */
export function SpanBar({ piece, now, actions, precise, tabIndex }: { piece: Piece; now: Date; actions: RowActions; precise: boolean; tabIndex: number }) {
  const lookOf = useBlockLook();
  const { board } = useView();
  const { block } = piece.span;
  const className = `tg-span${piece.from ? " from" : ""}${piece.to ? " to" : ""}`;
  // The days' width, the 2 each day keeps on either side between them, and out to the edge at an open end.
  const style = {
    width: `calc(${piece.days * 100}% + ${(piece.days - 1) * 4 + (piece.from ? 0 : 2) + (piece.to ? 0 : 2)}px)`,
    marginLeft: piece.from ? 0 : -2,
  };
  if (precise) return <DayBlock block={block} now={now} actions={actions} label className={className} style={style} tabIndex={tabIndex} />;
  const look = lookOf(block, `tg-label ${className}`);
  return (
    <span {...dragOf(board, block)} className={look.className} style={{ ...style, ...look.style }}>
      {block.task.title}
    </span>
  );
}

/** How a block or a label of `block` looks: by its state, in its folder's colour; or, while choosing, as chosen, or faint
 * where it can't be. */
export function useBlockLook(): (block: Block, kind: string) => Tint {
  const color = useTaskColor();
  const { board } = useView();
  const choice = useChoice();
  return (block, kind) => {
    const can = choice.on && choosable(board, [block]).length > 0;
    if (can && choice.has(block.task.id)) return { className: `${kind} chosen` };
    return blockTint(`${kind} ${block.look}${block.theirs ? " theirs" : ""}${choice.on && !can ? " off" : ""}`, color(block.task));
  };
}

/** A block or a label, `timed` with when it starts that day, or is due; `rest`, where it goes and what a menu around it adds. While
 * choosing, a press chooses it. */
function BlockButton({ block, label, timed, room, onOpen, onToggle, ...rest }: { block: Block; label: boolean; timed?: boolean; room?: Room; onOpen(): void; onToggle(): void } & ComponentProps<"button">) {
  const { board } = useView();
  const choice = useChoice();
  const ring = useRef<HTMLElement>(null);
  const { id } = block.task;
  // Its edges dragged, longer or shorter (docs/ui/drag.md): the task as it is; of a span ending the next day,
  // where its piece starts or ends it.
  const edges = !choice.on && !label && !block.later && !block.record && sizable(board, block.task, block.part);
  const time = timed && (block.start ?? block.time);
  const look = useBlockLook()(block, time ? "tg-label timed" : label ? "tg-label" : room?.flat ? "tg-block flat" : "tg-block");
  const ringed = room?.ring && !choice.on && !block.later && !block.record && board.editable(block.task.folder_id);
  // Of one overdue too, whose colours are those of that.
  const waits = board.status(block.task) === "waiting";
  const press = (e: React.MouseEvent) => {
    e.stopPropagation();
    const can = choosable(board, [block]).length > 0;
    if (choice.on) return void (can && choice.tap(id, e.shiftKey));
    // Ctrl, or ⌘ on a Mac, where Control with a click is a right click, as on a row.
    if (can && (e.ctrlKey || e.metaKey)) return choice.start(id);
    // By where it is, as what is in a button hears no press of its own in every browser. A key's is nowhere.
    const box = e.detail ? ring.current?.getBoundingClientRect() : undefined;
    if (box && Math.hypot(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2) < RING) onToggle();
    else onOpen();
  };
  return (
    <button
      {...rest}
      type="button"
      className={rest.className ? `${look.className} ${rest.className}` : look.className}
      style={{ ...rest.style, ...look.style }}
      title={room ? `${block.task.title}\n${timesOf(block.start, block.time!, block.part, true)}` : block.task.title}
      {...dragOf(board, block)}
      data-part={block.part}
      aria-pressed={choice.on ? choice.has(id) : undefined}
      onClick={press}
    >
      {ringed && <i ref={ring} className={waits ? "tg-ring waits" : "tg-ring"} />}
      {room ? <Said title={block.task.title} from={block.start} to={block.time!} part={block.part} room={room} /> : <span>{block.task.title}</span>}
      {time && <time>{time}</time>}
      {edges && block.part !== "tail" && <span className="tg-edge" data-edge="top" aria-hidden />}
      {edges && block.part !== "head" && <span className="tg-edge" data-edge="bottom" aria-hidden />}
    </button>
  );
}

/** The task's menu around `children`, on a right click. */
function TaskMenu({ block, now, actions, children }: { block: Block; now: Date; actions: RowActions; children: React.ReactElement }) {
  const { selected } = useSelection();
  const choice = useChoice();
  const { menu, picker } = useTaskMenu(block.task, now, actions, { selected: selected === block.task.id, path: true });
  return (
    <>
      <ContextMenu items={menu} off={choice.on}>{children}</ContextMenu>
      {picker}
    </>
  );
}
