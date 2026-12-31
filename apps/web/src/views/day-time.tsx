// The parts of picking a day and a time that dialogs share: a month to pick the day in, a row and menu for the
// time, and a row naming its controls (docs/ui/dialogs.md).

import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Popover } from "radix-ui";
import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { day, isoDate, monthDay, monthGrid, monthName, monthTitle, nextFive, parseTime, weekdays, yearTitle } from "../domain/dates";
import { useWeekStart } from "../session";
import { useBack } from "../ui/back";
import { RootContext, SafeAreaContext, Tip } from "../ui/feedback";
import { unlessTaken } from "../ui/focus";
import { haptic } from "../ui/haptics";
import { useNow } from "../ui/hooks";
import { Icon, UpDown } from "../ui/icons";
import { composing } from "../ui/keys";
import { still } from "../ui/motion";
import { useSwipeTurn } from "../ui/swipe";
import { DayNote, daySpoken, useDayShown } from "./daynote";
import { useMarked } from "./tags";
import { tr } from "../i18n";

const monthOf = (d: Date) => ({ year: d.getFullYear(), month: d.getMonth() });
/** How many days each arrow key moves a calendar's day by. */
export const ARROWS = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
  ["ArrowUp", -7],
  ["ArrowDown", 7],
]);

/** A month of days, Monday first, to pick `value` from, if any, between `min` and `max`; the days
 * around it in the six weeks shown are there to pick too. With no day picked, the month of `min`, or
 * this month, is shown. `onPicked` is told of a day clicked, not of one moved to with the arrow keys.
 * The month and year above open the year's months instead, to go far quickly (docs/ui/dialogs.md). */
export function Calendar({
  value,
  min,
  max,
  onChange,
  onPicked,
}: {
  value: string;
  min?: string;
  max?: string;
  onChange(date: string): void;
  onPicked?(date: string): void;
}) {
  const today = isoDate(useNow());
  const noted = useDayShown();
  const [shown, setShown] = useState(() => monthOf(day(value || (min && min > today ? min : today))));
  // Changed from outside, as the repeat's days move it, the day picked is shown too.
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    if (value) setShown(monthOf(day(value)));
  }
  const [months, setMonths] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const out = (iso: string) => (min !== undefined && iso < min) || (max !== undefined && iso > max);
  const start = useWeekStart();
  const weeks = monthGrid(shown.year, shown.month, start);
  const marked = useMarked(isoDate(weeks[0]), isoDate(weeks.at(-1)!));
  // Tab comes to the day picked, or with none there to the first of the month that can be.
  const tabStop =
    weeks.some((d) => isoDate(d) === value) && !out(value) ? value : isoDate(weeks.find((d) => d.getMonth() === shown.month && !out(isoDate(d))) ?? new Date(shown.year, shown.month, 1));
  const pick = (d: Date) => {
    onChange(isoDate(d));
    setShown(monthOf(d));
  };
  const { el: grid, step, handlers } = useSwipeTurn((by) => setShown(monthOf(new Date(shown.year + (months ? by : 0), shown.month + (months ? 0 : by)))));
  const move = (e: React.KeyboardEvent, from: Date) => {
    const by = ARROWS.get(e.key);
    if (by === undefined) return;
    e.preventDefault();
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + by);
    if (out(isoDate(to))) return;
    // Shown at once, in its month, to take the focus.
    flushSync(() => pick(to));
    grid.current!.querySelector<HTMLElement>(`[data-date="${isoDate(to)}"]`)!.focus();
  };
  const toDays = (month: number) => {
    flushSync(() => {
      setShown({ year: shown.year, month });
      setMonths(false);
    });
    grid.current!.querySelector<HTMLElement>('[tabindex="0"]')!.focus();
  };
  useBack("dialog", months ? () => setMonths(false) : null);
  useEffect(() => {
    if (!months) return;
    // Back to the days, before the dialog, which hears it on the document, closes; not when in what
    // is over it, a time picker or another month.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !root.current!.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      setMonths(false);
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [months]);
  const month = (m: number) => `${shown.year}-${pad(m + 1)}`;
  return (
    <div className="group cal" ref={root}>
      <div className="cal-head">
        <button type="button" className="cal-title" aria-expanded={months} onClick={() => setMonths(!months)}>
          <span aria-live="polite">{months ? yearTitle(shown.year) : monthTitle(shown.year, shown.month)}</span>
          <Icon of={months ? ChevronUp : ChevronDown} size={16} />
        </button>
        <Tip label={months ? tr("上一年") : tr("上个月")}>
          <button className="icon-btn sm" onClick={() => step(-1, -grid.current!.offsetWidth / 4)}>
            <Icon of={ChevronLeft} size={18} />
          </button>
        </Tip>
        <Tip label={months ? tr("下一年") : tr("下个月")}>
          <button className="icon-btn sm" onClick={() => step(1, grid.current!.offsetWidth / 4)}>
            <Icon of={ChevronRight} size={18} />
          </button>
        </Tip>
      </div>
      {months ? (
        <div className="cal-months cal-swipe" ref={grid} {...handlers}>
          {Array.from({ length: 12 }, (_, m) => (
            <button
              key={m}
              aria-pressed={value.slice(0, 7) === month(m)}
              aria-current={today.slice(0, 7) === month(m) ? "date" : undefined}
              disabled={(min !== undefined && isoDate(new Date(shown.year, m + 1, 0)) < min) || (max !== undefined && `${month(m)}-01` > max)}
              onClick={() => toDays(m)}
            >
              <span>{monthName(m)}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="cal-week" aria-hidden>
            {[...weekdays(start)].map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="cal-days cal-swipe" ref={grid} {...handlers}>
            {weeks.map((d) => {
              const iso = isoDate(d);
              return (
                <button
                  key={iso}
                  data-date={iso}
                  className={d.getMonth() === shown.month ? undefined : "out"}
                  tabIndex={iso === tabStop ? 0 : -1}
                  aria-pressed={iso === value}
                  aria-current={iso === today ? "date" : undefined}
                  disabled={out(iso)}
                  aria-label={`${monthDay(d)}${daySpoken(iso, noted, marked.get(iso))}`}
                  onClick={() => (pick(d), onPicked?.(iso))}
                  onKeyDown={(e) => move(e, d)}
                >
                  <span>
                    <time dateTime={iso}>{d.getDate()}</time>
                    <DayNote date={iso} shown={noted} mark={marked.get(iso)} />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const FIVES = Array.from({ length: 12 }, (_, i) => i * 5);

/** The time of day, `HH:MM`, in a row: picked in a `TimeMenu`. `optional`, it can be none, "", said as `none`: opened then, it starts
 * at `first`, or the next five minutes, not before `min` nor after `max`, to take as it is or change. */
export function TimeRow({
  label = tr("时间"),
  value,
  extra,
  optional = false,
  none = tr("不设时间"),
  first,
  min,
  max,
  onChange,
}: {
  label?: string;
  value: string;
  extra?: string;
  optional?: boolean;
  none?: string;
  first?: string;
  min?: string;
  max?: string;
  onChange(time: string): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <TimeMenu
      value={value}
      extra={extra}
      optional={optional}
      none={none}
      open={open}
      onOpenChange={(o) => {
        // In the same render as opening, so that the menu finds the hour picked to focus.
        if (o && !value) {
          const next = first ?? nextFive(new Date());
          onChange(min && next < min ? min : max && next > max ? max : next);
        }
        setOpen(o);
      }}
      onChange={onChange}
    >
      <Popover.Trigger className="row pick">
        <div className="row-inner">
          {label}
          <span className="row-value">{value || none}</span>
          <UpDown />
        </div>
      </Popover.Trigger>
    </TimeMenu>
  );
}

/** The menu picking the time of day, `HH:MM`, hung from what `children` puts in its place, a `Popover.Trigger` or
 * `Popover.Anchor`: typed, or the hour, then the minute, every 5, from two wheels, `value` changing as they turn. The
 * minutes of `extra`, the time it was, and of `value` are there to pick too; `optional`, "" for none. */
export function TimeMenu({
  value,
  extra,
  optional,
  none = tr("不设时间"),
  open,
  onOpenChange,
  onChange,
  onCloseAutoFocus = unlessTaken,
  children,
}: {
  value: string;
  extra?: string;
  optional: boolean;
  none?: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  onChange(time: string): void;
  onCloseAutoFocus?(e: Event): void;
  children: ReactNode;
}) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  useBack("dialog", open ? () => onOpenChange(false) : null);
  const cols = useRef<HTMLDivElement>(null);
  // Opened, it has a time.
  const hour = value ? Number(value.slice(0, 2)) : 0;
  const minute = value ? Number(value.slice(3)) : 0;
  const minutes = [...new Set([...FIVES, ...[extra, value].filter((t) => t).map((t) => Number(t!.slice(3)))])].sort((a, b) => a - b);
  // Picked from the columns, what was typed is no longer the time: the field starts afresh.
  const [picks, setPicks] = useState(0);
  const pick = (time: string) => (onChange(time), setPicks((n) => n + 1));
  // The hour picked takes the focus, for the arrow keys.
  const show = (e: Event) => {
    e.preventDefault();
    cols.current!.querySelector<HTMLElement>(".on")!.focus({ preventScroll: true });
  };
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange} modal>
      {children}
      <Popover.Portal container={root}>
        <Popover.Content className="menu time-menu" align="end" sideOffset={4} collisionBoundary={safe} onOpenAutoFocus={show} onCloseAutoFocus={onCloseAutoFocus}>
          <TimeInput key={picks} onChange={onChange} onDone={() => onOpenChange(false)} />
          <div ref={cols} className="time-cols">
            <Wheel label={tr("时")} items={HOURS.map(pad)} at={hour} onPick={(i) => pick(`${pad(i)}:${pad(minute)}`)} />
            <Wheel
              label={tr("分")}
              items={minutes.map(pad)}
              at={minutes.indexOf(minute)}
              onPick={(i) => pick(`${pad(hour)}:${pad(minutes[i])}`)}
              onTap={(i) => (pick(`${pad(hour)}:${pad(minutes[i])}`), onOpenChange(false))}
            />
          </div>
          {optional && (
            <button className="menu-item" onClick={() => (onChange(""), onOpenChange(false))}>
              {none}
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The height of a wheel's row, CSS's `.time-cols button`. */
const ROW = 40;

/** A wheel of `items` with `at` in its middle, as a phone's time picker: the one scrolled to the middle is
 * picked, as is one tapped, unless `onTap` says otherwise; the arrow keys move it by one. */
function Wheel({ label, items, at, onPick, onTap = onPick }: { label: string; items: string[]; at: number; onPick(i: number): void; onTap?(i: number): void }) {
  const col = useRef<HTMLDivElement>(null);
  const settle = useRef<number>(undefined);
  const opened = useRef(true);
  /** The item in the middle, from a finger's touch till the wheel comes to rest. */
  const passed = useRef<number | null>(null);
  // What it comes to rest on is picked as things are by then: the other wheel may have picked meanwhile.
  const latest = useRef({ at, onPick });
  useLayoutEffect(() => {
    latest.current = { at, onPick };
  });
  // At what is picked: at once as it opens, or as it is typed; turning to it after a tap. Again as the list
  // changes under it, a minute typed coming in before it.
  const picked = items[at];
  useLayoutEffect(() => {
    const el = col.current!;
    const jump = opened.current || still();
    if (Math.round(el.scrollTop / ROW) !== at) el.scrollTo({ top: at * ROW, behavior: jump ? "auto" : "smooth" });
    opened.current = false;
  }, [at, picked]);
  useEffect(() => () => clearTimeout(settle.current), []);
  return (
    <div
      ref={col}
      role="group"
      aria-label={label}
      onPointerDown={() => (passed.current = at)}
      // Picked once it comes to rest, snapped to a row: what is in the middle as it scrolls is passed by, each felt
      // as a finger turns it.
      onScroll={() => {
        const i = Math.round(col.current!.scrollTop / ROW);
        if (passed.current !== null && i !== passed.current) {
          passed.current = i;
          haptic("tick");
        }
        clearTimeout(settle.current);
        settle.current = window.setTimeout(() => {
          passed.current = null;
          const el = col.current!;
          const i = Math.min(el.children.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)));
          // At once, for the other wheel's, coming to rest in the same frame, to pick with this one's.
          if (i !== latest.current.at) flushSync(() => latest.current.onPick(i));
        }, 120);
      }}
      onKeyDown={(e) => {
        const to = e.key === "ArrowUp" ? at - 1 : e.key === "ArrowDown" ? at + 1 : -1;
        if (to < 0 || to >= items.length) return;
        e.preventDefault();
        onPick(to);
        (e.currentTarget.children[to] as HTMLElement).focus({ preventScroll: true });
      }}
    >
      {items.map((item, i) => (
        <button key={item} className={i === at ? "on" : undefined} aria-pressed={i === at} tabIndex={i === at ? 0 : -1} onClick={() => onTap(i)}>
          {item}
        </button>
      ))}
    </div>
  );
}

/** A time typed, taken as it is typed, since the number pads of some phones have no Enter; Enter is
 * done with it. */
function TimeInput({ onChange, onDone }: { onChange(time: string): void; onDone(): void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const type = (typed: string) => {
    setText(typed);
    setBad(false);
    const time = parseTime(typed);
    if (time) onChange(time);
  };
  const enter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || composing(e)) return;
    e.preventDefault();
    if (parseTime(text)) onDone();
    else setBad(true);
  };
  return (
    <input
      className="time-input"
      value={text}
      onChange={(e) => type(e.target.value)}
      onKeyDown={enter}
      placeholder={tr("输入，如 9:07")}
      aria-label={tr("输入时间")}
      aria-invalid={bad}
      // Digits on a phone, and a dot to part the hour from the minutes: few number pads have a colon.
      inputMode="decimal"
      autoComplete="off"
    />
  );
}

/** A row named on the left with controls for its value on the right, or under the name, to the right,
 * where the two don't fit side by side: a narrow screen, or large text. */
export function Controls({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-inner controls">
        {name}
        <span className="row-value">{children}</span>
      </div>
    </div>
  );
}
