// The calendar page (docs/ui/calendar.md): a month, a week or a year, what is due and done on each day,
// and the day picked listed under it.

import { CalendarRange, ChevronLeft, ChevronRight, LetterText } from "lucide-react";
import { type ReactNode, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useLocation, useSearchParams } from "wouter";
import { completionKey } from "../domain/data";
import { type DoneOn, type DueOn, agenda, doneByDay, dueBetween, endedBetween, heat, overdue } from "../domain/calendar";
import { day, daysFrom, dueKind, formatToday, intoWeek, isoDate, monthDay, monthGrid, monthName, monthTitle, weekdayName, weekdays, weeksOf, yearAround, yearTitle } from "../domain/dates";
import { plus } from "../domain/repeat";
import type { Board } from "../domain/board";
import { type Block, type Slot, weekBlocks } from "../domain/timegrid";
import type { Task } from "../api/types/Task";
import { openMain, widgetLabel } from "../desktop";
import { useKeptOn } from "../kept";
import { useCalendarShows } from "../next-filter";
import { FilterButton } from "./filter";
import { useMarked } from "./tags";
import { useTimeGridOn } from "../prefs";
import { useView, useWeekStart } from "../session";
import { Batches } from "../ui/batches";
import { Select } from "../ui/controls";
import { Fold, FoldTitle } from "../ui/fold";
import { RootContext, Tip } from "../ui/feedback";
import { useWide } from "../ui/hooks";
import { Icon, Today } from "../ui/icons";
import { Sheet } from "../ui/Sheet";
import { useSwipeTurn, useWheelTurn } from "../ui/swipe";
import { tint } from "../ui/tint";
import { useTaskActions } from "./actions";
import { BatchButton, GroupChoice, useBatch, useChoice, useListed } from "./batch";
import { movable, useCalendarDrag, useStretchDrag } from "./calendar-drag";
import { type CalendarPick, type CalendarView, VIEWS, useMonthTitles, useViews } from "./calendar-view";
import { scrollerOf } from "./drag";
import { useTaskColor } from "./folder-look";
import { DayNote, DayNotes, daySpoken, useDayShown } from "./daynote";
import { useMarks } from "./marks";
import { setGroupClosed, useClosedGroups } from "./closed-groups";
import { MonthTitles } from "./monthtitles";
import { ARROWS } from "./day-time";
import { opensHere, useSelection } from "./nav";
import { Occurrence, TaskRow, TimeDoneRow } from "./rows";
import { PluginPanels } from "./PluginPanels";
import { TimeGrid, choosable } from "./timegrid";
import { HandleOverdue } from "./overdue";
import { tr } from "../i18n";

/** Day `date` moved `by` months, weeks (or `days` together) or years, as the view turns: the same day of the month, or
 * the last one where there is none. */
function turned(date: string, view: CalendarView, by: number, days = 7): string {
  const d = day(date);
  if (view === "week" || view === "time") return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days * by));
  const [y, m] = view === "year" ? [d.getFullYear() + by, d.getMonth()] : [d.getFullYear(), d.getMonth() + by];
  const last = new Date(y, m + 1, 0).getDate();
  return isoDate(new Date(y, m, Math.min(d.getDate(), last)));
}

/** The calendar in `view`, which the year turns into the month of a day picked in it. Its month and the
 * buttons beside it are the page's title row, in the page's `head` once there: on a phone (`hero`) with the views in a
 * menu and the days of the week under it, over what scrolls; on a computer the month written with titles filling the height. */
export function CalendarBody({
  now,
  view,
  onView,
  pick: { picked, at, pick, write },
  compact = false,
  head,
  hero = false,
}: {
  now: Date;
  view: CalendarView;
  onView(v: CalendarView): void;
  pick: CalendarPick;
  compact?: boolean;
  head?: HTMLElement | null;
  hero?: boolean;
}) {
  const { board } = useView();
  // A view and a day in it, as the “时间轴” widget and the panel link to them (`?view=time&on=2026-11-26`):
  // taken once, the link then put away.
  const [params] = useSearchParams();
  const [location, navigate] = useLocation();
  const asked = params.get("view");
  const linked = VIEWS.find((v) => v === asked);
  const on = params.get("on");
  // In the time grid, a half hour of it.
  const slot = params.get("at");
  const timeGrid = useTimeGridOn();
  const views = useViews();
  const noted = useDayShown();
  const color = useTaskColor();
  const [titled, setTitled] = useMonthTitles();
  const titles = view === "month" && titled;
  // The panel's and the desktop widgets' month with titles fills the window, as Android's month widget, with no list
  // under it: a title opens its task, and a day is picked to add to.
  const fills = titles && compact;
  useEffect(() => {
    if (asked === null) return;
    if (linked) {
      // With the time grid turned off, the week it would show.
      onView(linked === "time" && !timeGrid ? "week" : linked);
      // A day there is, from a link typed in too.
      if (on && /^\d{4}-\d{2}-\d{2}$/.test(on) && isoDate(day(on)) === on) pick(on, slot && /^([01]\d|2[0-3]):[0-5]\d$/.test(slot) ? { time: slot } : undefined);
    }
    // `add` stays for the add box, which takes it once it shows.
    navigate(params.has("add") ? `${location}?add` : location, { replace: true });
  });
  const { selected, close } = useSelection();
  const wide = useWide();
  const today = isoDate(now);
  const shown = day(picked);
  const start = useWeekStart();
  // On a phone three days of the time grid, wide enough to read, from today on, unless the whole week is asked for; and
  // the month folds to the week of the day picked as it is scrolled up, which stays over the day's list.
  const [whole, setWhole] = useKeptOn("nexttodo.wholeWeek");
  const three = hero && view === "time" && !whole;
  const folds = hero && (view === "week" || (view === "month" && !titles));
  const days = three
    ? Array.from({ length: 3 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3 * Math.floor(daysFrom(now, picked) / 3) + i))
    : view === "week" || view === "time"
      ? Array.from({ length: 7 }, (_, i) => new Date(shown.getFullYear(), shown.getMonth(), shown.getDate() - intoWeek(shown, start) + i))
      : view === "month"
        ? monthGrid(shown.getFullYear(), shown.getMonth(), start, weeksOf(shown.getFullYear(), shown.getMonth(), start))
        : [];
  const isoDays = days.map(isoDate);
  const shows = useCalendarShows(board);
  // The year shows only what was done; the time grid, blocks.
  const due = view === "year" || view === "time" ? new Map<string, DueOn[]>() : dueBetween(board, isoDays[0], isoDays[isoDays.length - 1], shows);
  const blocks = view === "time" || titles ? weekBlocks(board, isoDays, now, shows) : new Map<string, Block[]>();
  const done = view === "time" ? new Map<string, DoneOn[]>() : doneByDay(board, shows.task);
  const marked = useMarked(isoDays[0] ?? today, isoDays[isoDays.length - 1] ?? today);
  const page = useRef<HTMLDivElement>(null);
  /** The end of the month's weeks. */
  const weeksEnd = useRef<HTMLDivElement>(null);
  /** How much of the month still shows under one week of it, in px, and of how much. */
  const unfolded = () => {
    const row = page.current!.querySelector<HTMLElement>(".cal-row")!.offsetHeight;
    const under = scrollerOf(page.current!).getBoundingClientRect().top + row;
    return [weeksEnd.current!.getBoundingClientRect().top - under, (days.length / 7 - 1) * row];
  };
  const folded = () => {
    if (!folds || view !== "month") return false;
    const [left, all] = unfolded();
    return left < all / 2;
  };
  // Folded, the month stays so on another day, which may be in one of other weeks, with that day's list from its top.
  const keepFolded = useRef(false);
  const choice = useChoice();
  const setPicked = (date: string, at?: Slot) => {
    const another = date !== picked;
    // On a phone the details cover the calendar: left open on another day, they'd be on the wrong one.
    if (!wide && selected && another) close();
    keepFolded.current = another && folded();
    // Nothing is added while choosing.
    pick(date, choice.on ? undefined : at);
  };
  useLayoutEffect(() => {
    if (!keepFolded.current) return;
    keepFolded.current = false;
    scrollerOf(page.current!).scrollTop += unfolded()[0];
  });
  // The week on top has a background, seen over a theme's picture, only once the others are under it.
  useLayoutEffect(() => {
    if (!folds) return;
    const el = page.current!;
    const scroller = scrollerOf(el);
    const mark = () => el.toggleAttribute("data-stuck", scroller.scrollTop > 0 && el.querySelector(".cal-row.on")!.getBoundingClientRect().top < scroller.getBoundingClientRect().top + 1);
    mark();
    scroller.addEventListener("scroll", mark, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", mark);
      el.removeAttribute("data-stuck");
    };
  }, [folds, view, picked]);
  const turn = (by: number) => setPicked(turned(picked, folded() ? "week" : view, by, three ? 3 : 7));
  // Where today is, and picked; the year shows no day picked.
  const current = view === "year" ? picked.slice(0, 4) === today.slice(0, 4) : picked === today;
  // The arrow keys move the day picked, which takes the focus, to another month, week or year too.
  const { el: grid, step, handlers } = useSwipeTurn(turn);
  // A task dragged to another day (docs/ui/drag.md).
  const { reschedule, resize } = useTaskActions();
  useCalendarDrag(page, {
    can(id) {
      const t = choice.on ? undefined : board.task(id);
      return t && movable(board, t) ? t : undefined;
    },
    turn: (by) => step(by, (by * grid.current!.offsetWidth) / 4),
    drop: reschedule,
    resize,
  });
  useStretchDrag(page, (date, at) => {
    setPicked(date, at);
    if (!choice.on) write();
  });
  useWheelTurn(grid, (by) => step(by, (by * grid.current!.offsetWidth) / 4));
  const focus = (date: string) => grid.current!.querySelector<HTMLElement>(`[data-date="${date}"]`)!.focus();
  const move = (e: React.KeyboardEvent, from: Date) => {
    const by = ARROWS.get(e.key);
    if (by === undefined) return;
    e.preventDefault();
    const to = isoDate(new Date(from.getFullYear(), from.getMonth(), from.getDate() + by));
    flushSync(() => setPicked(to));
    focus(to);
  };
  // The day's list under the month, drawn first: how far it scrolls depends on how long it is. The
  // panel's month, filling it, has the list over it.
  const [over, setOver] = useState<string | null>(null);
  const root = useContext(RootContext);
  const showDay = (date: string) => {
    if (!opensHere()) return void openMain(`/calendar?view=month&on=${date}`);
    flushSync(() => setPicked(date));
    if (compact) setOver(date);
    else page.current!.querySelector(".cal-day")!.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // Another view, in the same scroll as the one before, which may have been far down (the time grid
  // opens at an hour), starts with its month and arrows in sight: by where they start, as they may
  // stay on top.
  const top = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (view !== "time") top.current!.scrollIntoView({ block: "nearest" });
  }, [view]);
  const headed = hero || head !== undefined;
  const tall = headed && wide;
  const stretch = titles && tall;
  const onDay = (date: string): OnDay => {
    const ended = endedBetween(board, date, date, shows).get(date) ?? [];
    const listed = new Set(ended.map(doneKey));
    return {
      overdue: date === today ? overdue(board, today, shows.task) : [],
      due: due.get(date) ?? [],
      ended,
      // What was done that day and due then is with what is due, as in the grid (docs/design.md#日历).
      done: shows.ended ? (done.get(date) ?? []).filter((d) => !listed.has(doneKey(d))) : [],
    };
  };
  const lists = (view === "month" && !fills) || view === "week";
  // What can be chosen, on the days shown and then in the day's list, not those folded away; those chosen on other days
  // stay so, in their place by the time they are due (docs/ui/batch.md).
  const overdueShown = !useClosedGroups(board.me).has("calendar-overdue");
  const listedOn = lists ? picked : over;
  const shownTasks = !choice.on ? [] : [...new Set([...choosable(board, [...blocks.values()].flat()), ...(listedOn === null ? [] : choosableOn(board, onDay(listedOn), overdueShown))])];
  // Those still in the calendar: moved out of what it is filtered by elsewhere, say, one is let go of, as from a list.
  const elsewhere = [...(choice.ids ?? [])]
    .flatMap((id) => (shownTasks.some((t) => t.id === id) ? [] : (board.task(id) ?? [])))
    .filter((t) => shows.task(t) && (t.done_at === null ? !!t.due && !board.aside(t) : shows.ended) && board.editable(t.folder_id));
  useListed(withByDue(shownTasks, board.byDue(elsewhere)));
  // The year has nothing to choose.
  const batch = useBatch();
  const left = useEffectEvent(batch.end);
  useEffect(() => {
    if (view === "year") left();
  }, [view]);
  // On a phone, short of room in its title row, by the day whose list has what to choose.
  const starts = !choice.on && !compact && view !== "year" && <BatchButton small />;
  const byDay = hero && lists;
  // Swiped with the days above it; under a month filling the window, out of the height it fills.
  const dayList = (date: string) => <DayList date={date} now={now} on={onDay(date)} action={byDay && starts} />;
  const list = lists && dayList(picked);
  const classes = ["cal-page", view === "time" ? "time" : titles && "titles", fills && "fill", folds && "folds", stretch && "stretch", headed && "headed"].filter(Boolean).join(" ");
  // The month is the page's title where the page has no other.
  const Month = headed ? "h1" : "span";
  // On a phone, whose title shares its row with more, the year is in small, of another year than this one alone.
  const [before, after] = hero && shown.getFullYear() !== now.getFullYear() ? yearAround(shown.getFullYear(), shown.getMonth()) : [];
  const bar = (
    <div className="cal-bar">
      <Month aria-live="polite">
        {view === "year" ? (
          yearTitle(shown.getFullYear())
        ) : !hero ? (
          monthTitle(shown.getFullYear(), shown.getMonth())
        ) : (
          <>
            {before && <small>{before}</small>}
            {monthName(shown.getMonth())}
            {after && <small>{after}</small>}
          </>
        )}
      </Month>
      <div className="cal-tools">
        {/* On a phone, where the title row is short of room, and text grows with the system's font size. */}
        {!hero ? (
          <button type="button" className="text-btn go-today" disabled={current} onClick={() => setPicked(today)}>
            {tr("今天")}
          </button>
        ) : (
          <Tip label={tr("今天")}>
            <button type="button" className="icon-btn sm go-today" disabled={current} onClick={() => setPicked(today)}>
              <Icon of={Today} size={18} />
            </button>
          </Tip>
        )}
        {headed && <FilterButton page="calendar" bare={!wide} small />}
        {!byDay && starts}
        {view === "month" && (
          <Tip label={tr("显示标题")}>
            <button type="button" className="icon-btn sm" aria-pressed={titled} onClick={() => setTitled(!titled)}>
              <Icon of={LetterText} size={18} />
            </button>
          </Tip>
        )}
        <Tip label={view === "year" ? tr("上一年") : view === "month" ? tr("上个月") : three ? tr("前 3 天") : tr("上一周")}>
          <button type="button" className="icon-btn sm turn" onClick={() => step(-1, -grid.current!.offsetWidth / 4)}>
            <Icon of={ChevronLeft} size={18} />
          </button>
        </Tip>
        <Tip label={view === "year" ? tr("下一年") : view === "month" ? tr("下个月") : three ? tr("后 3 天") : tr("下一周")}>
          <button type="button" className="icon-btn sm turn" onClick={() => step(1, grid.current!.offsetWidth / 4)}>
            <Icon of={ChevronRight} size={18} />
          </button>
        </Tip>
        {hero && <Select look="text" label={tr("日历的视图")} items={views} value={view} onChange={onView} />}
      </div>
    </div>
  );
  const week = (
    <div className={titles ? "cal-week edge" : "cal-week"} aria-hidden>
      {[...weekdays(start)].map((w) => (
        <span key={w}>{w}</span>
      ))}
    </div>
  );
  const title = hero ? (
    <>
      <div className="hero cal-hero">{bar}</div>
      {(view === "month" || view === "week") && week}
    </>
  ) : (
    bar
  );
  return (
    <>
      <div ref={page} className={classes} style={folds ? { "--weeks": days.length / 7 } : undefined}>
        <div ref={top} className="cal-top" />
        {!headed ? title : head && createPortal(title, head)}
        <div ref={grid} className="cal-swipe" {...handlers}>
          {view === "year" ? (
            <Year
              year={shown.getFullYear()}
              today={today}
              picked={picked}
              done={done}
              onMove={move}
              onPick={(d) => {
                flushSync(() => {
                  setPicked(d);
                  onView("month");
                });
                focus(d);
              }}
            />
          ) : view === "time" ? (
            <TimeGrid
              days={isoDays}
              blocks={blocks}
              today={today}
              picked={picked}
              at={at}
              now={now}
              onPick={setPicked}
              onWrite={write}
              corner={
                hero && (
                  <Tip label={tr("显示整周")}>
                    <button type="button" className="icon-btn" aria-pressed={whole} onClick={() => setWhole(!whole)}>
                      <Icon of={CalendarRange} size={18} />
                    </button>
                  </Tip>
                )
              }
            />
          ) : titles ? (
            <>
              {!hero && week}
              <MonthTitles days={isoDays} blocks={blocks} month={shown.getMonth()} today={today} picked={picked} now={now} fill={compact || tall} onPick={setPicked} onMove={(e, d) => move(e, day(d))} onMore={showDay} />
            </>
          ) : (
            <>
              {!hero && week}
              <div className="cal-grid">
                {Array.from({ length: days.length / 7 }, (_, week) => (
                  <div key={isoDays[7 * week]} className={`cal-row${isoDays.slice(7 * week, 7 * week + 7).includes(picked) ? " on" : ""}`}>
                    {days.slice(7 * week, 7 * week + 7).map((d, i) => {
                      const iso = isoDays[7 * week + i];
                      const dots = due.get(iso) ?? [];
                      const n = done.get(iso)?.length ?? 0;
                      // The other months' days, in their faint colour, aren't tinted: on a tint it would be hard to read.
                      const out = view === "month" && d.getMonth() !== shown.getMonth();
                      return (
                        <button
                          key={iso}
                          type="button"
                          data-date={iso}
                          data-day={iso}
                          className={out ? "out" : undefined}
                          tabIndex={iso === picked ? 0 : -1}
                          aria-pressed={iso === picked}
                          aria-current={iso === today ? "date" : undefined}
                          aria-label={tr("{{date}}{{notes}}，{{count}} 项截止{{done}}", { date: monthDay(d), notes: daySpoken(iso, noted, marked.get(iso)), count: dots.length, done: n ? tr("，完成 {{count}} 项", { count: n }) : "" })}
                          onClick={() => setPicked(iso)}
                          onKeyDown={(e) => move(e, d)}
                        >
                          <span className={n && !out ? `heat-${heat(n)}` : undefined}>
                            <span className="cal-num">{d.getDate()}</span>
                            <DayNote date={iso} shown={noted} mark={marked.get(iso)} />
                            <span className="cal-dots">
                              {dots.slice(0, 3).map((o, j) =>
                                !o.later && dueKind(o.task.due!, now) === "overdue" ? (
                                  <i key={j} className={board.mine(o.task) ? "overdue" : "overdue theirs"} />
                                ) : (
                                  <i key={j} {...tint(board.mine(o.task) ? "" : "theirs", color(o.task))} />
                                ),
                              )}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div ref={weeksEnd} />
            </>
          )}
          <PluginPanels at="calendar" view={{ view, date: picked }} />
          {!stretch && list}
        </div>
        {stretch && list}
      </div>
      {/* Out of the panel's scroll, as its details are. */}
      {over !== null &&
        root &&
        createPortal(
          <Sheet label={formatToday(day(over))} full onClose={() => setOver(null)}>
            {dayList(over)}
          </Sheet>,
          root,
        )}
    </>
  );
}

export function AgendaBody({ now }: { now: Date }) {
  const { board } = useView();
  const shows = useCalendarShows(board);
  const actions = useTaskActions();
  const { linger, was, leaving } = useMarks();
  const just = [...linger.keys()].map((id) => was.get(id) ?? board.task(id)).filter((t): t is Task => !!t && t.done_at !== null && shows.task(t));
  const { overdue, days } = agenda(board, board.now.today, 7, shows, just);
  // One across several days is under each.
  useListed([...new Set([...overdue, ...days.flatMap(([, due]) => dueTasks(due))])].filter((t) => board.editable(t.folder_id)));
  const tomorrow = plus(board.now.today, 1);
  if (!overdue.length && !days.length) return <p className="empty">{tr("这 7 天内无截止的事项")}</p>;
  /** `overdue`, it says which day it was due, which no heading does. */
  const row = (task: Task, overdue = false) => <TaskRow key={task.id} task={task} board={board} now={now} path theirs={!board.mine(task)} batchable={widgetLabel === null && task.done_at === null} dueTimeOnly={!overdue} leaving={task.done_at !== null && leaving.has(task.id)} selected={false} actions={actions} />;
  return (
    <>
      {overdue.length > 0 && (
        <section>
          <Overdue tasks={overdue}>{overdue.map((t) => row(t, true))}</Overdue>
        </section>
      )}
      {days.map(([date, due]) => {
        const d = day(date);
        const heading = date === board.now.today ? tr("今天") : date === tomorrow ? tr("明天") : tr("{{weekday}} {{date}}", { weekday: weekdayName(d), date: monthDay(d) });
        return (
          <section key={date}>
            <h2 className="group-title day">{heading}</h2>
            <div className="group tasks">
              {due.map(({ task, later }) =>
                later ? <Occurrence path key={`later ${task.id}`} task={task} meta={tr("之后的一次")} time={task.due?.time} onOpen={() => actions.open(task)} /> : row(task),
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}

/** A year of days, tinted by what was done on them; a day picked opens its month. Tab comes to the
 * day picked, which the arrow keys move. */
function Year(p: {
  year: number;
  today: string;
  picked: string;
  done: Map<string, DoneOn[]>;
  onMove(e: React.KeyboardEvent, from: Date): void;
  onPick(day: string): void;
}) {
  const { year, today, picked, done, onMove, onPick } = p;
  const start = useWeekStart();
  return (
    <div className="cal-year">
      {Array.from({ length: 12 }, (_, m) => {
        const first = new Date(year, m, 1);
        const length = new Date(year, m + 1, 0).getDate();
        return (
          <section key={m} className="cal-mini">
            <h3>{monthName(m)}</h3>
            <div style={{ "--skip": intoWeek(first, start) }}>
              {Array.from({ length }, (_, i) => {
                const iso = isoDate(new Date(year, m, i + 1));
                const n = done.get(iso)?.length ?? 0;
                return (
                  <button
                    key={iso}
                    type="button"
                    data-date={iso}
                    className={n ? `heat-${heat(n)}` : undefined}
                    tabIndex={iso === picked ? 0 : -1}
                    aria-current={iso === today ? "date" : undefined}
                    aria-label={`${monthDay(new Date(year, m, i + 1))}${n ? tr("，完成 {{count}} 项", { count: n }) : ""}`}
                    title={`${monthDay(new Date(year, m, i + 1))}${n ? tr(" · 完成 {{count}} 项", { count: n }) : ""}`}
                    onClick={() => onPick(iso)}
                    onKeyDown={(e) => onMove(e, new Date(year, m, i + 1))}
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** The overdue `tasks` before the rest, folded away and back as “接下来”'s groups are: in the day's list
 * and the agenda alike, as on this device. */
function Overdue({ tasks, as, children }: { tasks: Task[]; as?: "h3"; children: ReactNode[] }) {
  const { board } = useView();
  const choice = useChoice();
  const open = !useClosedGroups(board.me).has("calendar-overdue");
  const toggle = () => setGroupClosed(board.me, "calendar-overdue", open);
  return (
    <>
      {choice.on ? (
        <GroupChoice as={as} label={tr("已逾期")} className="overdue" tasks={tasks.filter((t) => board.editable(t.folder_id))} open={open} onOpen={toggle} />
      ) : (
        <FoldTitle as={as} label={tr("已逾期")} className="overdue" open={open} count={tr("{{count}} 项", { count: tasks.length })} menu={<HandleOverdue tasks={tasks} />} onToggle={toggle} />
      )}
      <Fold open={open}>
        <div className="group tasks">
          <Batches name="overdue">{children}</Batches>
        </div>
      </Fold>
    </>
  );
}

/** `shown`, with `others`, by when they are due, each before the first of it due later. */
function withByDue(shown: Task[], others: Task[]): Task[] {
  const at = (t: Task) => (t.due ? `${t.due.date} ${t.due.time ?? "24:00"}` : "9999");
  const all = [...shown];
  for (const t of others) {
    const i = all.findIndex((x) => at(x) > at(t));
    all.splice(i < 0 ? all.length : i, 0, t);
  }
  return all;
}

/** What a day's list has: what is due on the day, what of that has `ended`, done or given up; what else was `done` that
 * day; and for today, what is `overdue`. */
interface OnDay {
  overdue: Task[];
  due: DueOn[];
  ended: DoneOn[];
  done: DoneOn[];
}

const doneKey = ({ task, record }: DoneOn) => (record ? `record ${completionKey(record)}` : task.id);

/** Of what is done, the tasks as they are now, not the times repeating ones were done. */
const doneTasks = (done: DoneOn[]) => done.flatMap((d) => (d.record ? [] : [d.task]));
const dueTasks = (due: DueOn[]) => due.flatMap((d) => (d.later ? [] : [d.task]));

/** The tasks of a day's list that can be chosen with others (docs/ui/batch.md), in its order: those `overdue` where they
 * show. */
const choosableOn = (board: Board, on: OnDay, overdue: boolean) => [...(overdue ? on.overdue : []), ...dueTasks(on.due), ...doneTasks(on.ended), ...doneTasks(on.done)].filter((t) => board.editable(t.folder_id));

/** What is due and done on `date`, with `action` beside its title. */
function DayList({ date, now, on: { overdue, due, ended, done }, action }: { date: string; now: Date; on: OnDay; action: ReactNode }) {
  const { board } = useView();
  const { selected } = useSelection();
  const actions = useTaskActions();
  const shown = useDayShown();
  const choice = useChoice();
  const task = (t: Task) => <TaskRow key={t.id} task={t} board={board} now={now} path theirs={!board.mine(t)} batchable={widgetLabel === null} selected={selected === t.id} actions={actions} />;
  const row = (d: DoneOn) => (d.record ? <TimeDoneRow key={doneKey(d)} task={d.task} record={d.record} actions={actions} /> : task(d.task));
  const title = (label: string, tasks: Task[]) => (choice.on ? <GroupChoice as="h3" label={label} tasks={tasks.filter((t) => board.editable(t.folder_id))} /> : <h3 className="group-title">{label}</h3>);
  return (
    <section className="cal-day">
      <div className="cal-day-head">
        <h2 className="cal-date">
          {formatToday(day(date))}
          <DayNotes date={date} shown={shown} />
        </h2>
        {action}
      </div>
      {!overdue.length && !due.length && !ended.length && !done.length && <p className="empty">{tr("这天无事项")}</p>}
      {overdue.length > 0 && (
        <Overdue tasks={overdue} as="h3">
          {overdue.map(task)}
        </Overdue>
      )}
      {due.length + ended.length > 0 && (
        <>
          {title(tr("日程"), [...dueTasks(due), ...doneTasks(ended)])}
          <div className="group tasks" data-on={date}>
            <Batches name="due">
              {[
                ...due.map(({ task: t, later }) =>
                  later ? <Occurrence path key={`later ${t.id}`} task={t} meta={tr("之后的一次")} onOpen={() => actions.open(t)} /> : task(t),
                ),
                ...ended.map(row),
              ]}
            </Batches>
          </div>
        </>
      )}
      {done.length > 0 && (
        <>
          {title(tr("完成"), doneTasks(done))}
          <div className="group tasks">
            <Batches name="done">{done.map(row)}</Batches>
          </div>
        </>
      )}
    </section>
  );
}
