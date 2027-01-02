// The desktop app's reminder card (docs/desktop.md#弹窗提醒), in a window of its own at a corner of the
// screen: a reminder, or a plugin's notification; or those come together, a row each. The page has no copy of
// the data: what is on the card comes from the app, and what is done with each goes back to it, a task done by
// the main window's page.

import { AlarmClock, ArrowLeft, CalendarArrowRight, ListTodo } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type OnCard, type Reminder, type TaskReminder, isNotice, ready, reminderCard, starts } from "../desktop";
import { REMIND_UNITS, isoDate, startLabel, upperFirst } from "../domain/dates";
import { plus } from "../domain/repeat";
import { tr } from "../i18n";
import { useKept } from "../kept";
import { ring } from "../reminder-sound";
import { playDone } from "../ui/sounds";
import type { DeviceNotice } from "../plugins/here";
import { Check, Seg, Stepper } from "../ui/controls";
import { ends } from "../ui/ends";
import { useNow } from "../ui/hooks";
import { Icon, Puzzle, X } from "../ui/icons";
import { LATER, type Later, laterText, laterTime } from "./later";
import { LINGER_MS } from "./marks";
import { dayLabel } from "./reschedule";

/** Which it is, for what is on the card to tell them apart: which of a task's reminders, or which plugin's
 * notification as scheduled. */
const keyOf = (c: OnCard) => (isNotice(c) ? `notice ${c.key} ${c.made}` : `${c.task} ${c.at}`);

/** What the card says under the title: what the notification says, and what the task waits for. */
function meta(r: Reminder, now: Date) {
  if (r.task === null) return r.body;
  const waits = r.waiting > 0 ? tr("等 {{count}} 项", { count: r.waiting }) : r.start !== null && starts(r, now) ? upperFirst(startLabel(r.start, r.start_time, now)) : "";
  return [r.body, waits].filter(Boolean).join(" · ");
}

/** How a reminder handled here goes: its task done or moved to tomorrow, or it put off. */
type How = "done" | "moved" | Later;

/** A reminder handled here, and `told`, once the app has been told. */
type Leaving = { r: TaskReminder; how: How; told: boolean };

/** What is done with a reminder on the card: its task done, or it put off, or its task moved to tomorrow. */
type Leave = (rs: TaskReminder[], how: How) => void;

/** The day after `now`'s. */
const tomorrow = (now: Date) => plus(isoDate(now), 1);

export function ReminderCard() {
  const [list, setList] = useState<OnCard[] | null>(null);
  // Each done or put off here stays its moment, saying so, whatever comes meanwhile; then the app is told,
  // and it stays as it is until the app has taken it off, or the card goes.
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  // Those shown first come in with the window; the others after them, on the card.
  const [first, setFirst] = useState<Set<string> | null>(null);
  // The list as last read, for the timers below.
  const latest = useRef<OnCard[] | null>(null);
  useEffect(() => {
    // Replies may come out of order: only the last one asked for counts.
    let asked = 0;
    const read = () => {
      const n = ++asked;
      void reminderCard.list().then((l) => {
        if (n !== asked) return;
        latest.current = l;
        setList(l);
        // Once the app has taken one off, it is gone: should it come again, put off, it comes anew.
        const kept = (o: Leaving) => !o.told || l.some((r) => keyOf(r) === keyOf(o.r));
        setLeaving((ls) => (ls.every(kept) ? ls : ls.filter(kept)));
        setFirst((f) => f ?? new Set(l.map(keyOf)));
      });
    };
    // Listening first, then reading: what changes meanwhile is read again.
    const listening = Promise.all([reminderCard.onChange(read), reminderCard.onRing(() => ring())]);
    void listening.then(read);
    return () => void listening.then((stops) => stops.forEach((stop) => stop()));
  }, []);
  const listed = (r: OnCard) => list?.some((l) => keyOf(l) === keyOf(r)) ?? false;
  // Told the app once their moment is over, whether they are shown then or not.
  const leave = useCallback<Leave>((rs, how) => {
    const ls = rs.map((r): Leaving => ({ r, how, told: false }));
    // As chosen, not as the moment ends: tomorrow may be another day by then.
    const now = new Date();
    const date = tomorrow(now);
    const same = (o: Leaving) => ls.some((l) => keyOf(l.r) === keyOf(o.r));
    setLeaving((was) => [...was.filter((o) => !same(o)), ...ls]);
    setTimeout(() => {
      // Taken off meanwhile, as when put off elsewhere too, one is gone at once: the app tells of no change for
      // what it no longer has, and it may come again, put off.
      const there = (l: Leaving) => latest.current?.some((o) => keyOf(o) === keyOf(l.r)) ?? false;
      setLeaving((was) => was.flatMap((o) => (!ls.includes(o) ? o : there(o) ? { ...o, told: true } : [])));
      if (how === "done") for (const r of rs) void reminderCard.complete(r);
      else if (how === "moved") for (const r of rs) void reminderCard.move(r, date);
      else void reminderCard.snooze(rs, laterTime(how, now));
    }, LINGER_MS);
  }, []);
  const staying = leaving.filter((l) => !l.told || listed(l.r));
  // Those handled elsewhere during their moment stay first.
  const shown = [...staying.filter((l) => !listed(l.r)).map((l) => l.r), ...(list ?? [])];
  // Whether there have been several, the last left then shown by itself in their place.
  const [several, setSeveral] = useState(false);
  if (shown.length > 1 && !several) setSeveral(true);
  const card = useRef<HTMLDivElement>(null);
  const drawn = shown.length > 0;
  // Placed once drawn, and again as it changes or `list` does, which may bring one to ring for.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const several = () => [...el.querySelectorAll<HTMLElement>(".rc-list, .rc-rows")];
    const place = () => {
      const [list, rows] = several();
      // Of several, as high as with all of the list that may show, and a pixel for what rounding takes: in a window the screen has no more
      // room for, the list makes do with less (desktop.css).
      const hidden = list ? Math.min(rows.offsetHeight, parseFloat(getComputedStyle(list).maxHeight)) - list.clientHeight + 1 : 0;
      void reminderCard.place(Math.ceil(el.getBoundingClientRect().height + hidden));
    };
    // At once: the window is hidden until placed, and a hidden page may not be told of sizes.
    place();
    const sized = new ResizeObserver(place);
    for (const part of [el, ...several()]) sized.observe(part);
    return () => sized.disconnect();
  }, [list, drawn]);
  // Made while what was on it was handled elsewhere, it has nothing to show.
  useEffect(() => {
    if (list?.length === 0 && staying.length === 0) void reminderCard.close();
  }, [list, staying.length]);
  if (!list || !drawn) return null;
  const next = (c: OnCard) => first !== null && !first.has(keyOf(c));
  const left = (c: OnCard) => staying.find((l) => keyOf(l.r) === keyOf(c)) ?? null;
  const [one] = shown;
  // Its × closes the card: not while one on it stays, which would not be told the app.
  const closable = staying.length === 0;
  const way = several ? " rc-turned" : next(one) ? " rc-next" : "";
  // Higher than the screen's work area, which the app makes the window no higher than, it scrolls.
  return (
    <div className="reminder-cards">
      <div ref={card} className="reminder-room">
        {shown.length > 1 ? (
          <Cards cards={shown} next={next} left={left} closable={closable} onLeave={leave} />
        ) : isNotice(one) ? (
          <NoticeCard key={keyOf(one)} n={one} way={way} />
        ) : (
          <Card key={keyOf(one)} r={one} way={way} leaving={left(one)} closable={closable} onLeave={leave} />
        )}
      </div>
    </div>
  );
}

const Close = ({ closable = true }: { closable?: boolean }) => (
  <button className="icon-btn" aria-label={tr("关闭")} disabled={!closable} onClick={() => void reminderCard.close()}>
    <Icon of={X} />
  </button>
);

/** Those come together, a row each: one pressed shows what can be done with it alone, and is opened by its title then; and, below them,
 * what is done with all. */
function Cards({ cards, next, left, closable, onLeave }: { cards: OnCard[]; next(c: OnCard): boolean; left(c: OnCard): Leaving | null; closable: boolean; onLeave: Leave }) {
  const [open, setOpen] = useState<string | null>(null);
  // Whether the choices to put them all off are shown, and whether that has changed.
  const [snoozing, setSnoozing] = useState<boolean | null>(null);
  const now = useNow();
  const tasks = cards.filter((c): c is TaskReminder => !isNotice(c) && c.task !== null);
  const swap = snoozing === null ? "" : " rc-swap";
  return (
    <article className="reminder-card several">
      <div className="rc-head">
        {snoozing && (
          <button className="icon-btn rc-swap" aria-label={tr("返回")} onClick={() => setSnoozing(false)}>
            <Icon of={ArrowLeft} />
          </button>
        )}
        <span key={`${snoozing}`} className={`rc-count${swap}`}>
          {snoozing ? tr("全部稍后提醒") : tr("{{count}} 项提醒", { count: cards.length })}
        </span>
        <Close closable={closable} />
      </div>
      <div className="rc-list" ref={ends}>
        <div className="rc-rows">
          {cards.map((c) => (
            <Row key={keyOf(c)} c={c} now={now} open={open === keyOf(c) && !snoozing} onOpen={() => (setSnoozing(null), setOpen(keyOf(c)))} next={next(c)} leaving={left(c)} onLeave={onLeave} />
          ))}
        </div>
      </div>
      <div className="rc-all">
        {snoozing ? (
          // But those going already, one ticked just now say.
          <Snooze onSnooze={(later) => (setSnoozing(false), setOpen(null), onLeave(tasks.filter((t) => !left(t)), later))} />
        ) : (
          <div className={`rc-actions${swap}`}>
            <button className="text-btn" disabled={!closable} onClick={() => void reminderCard.dismiss(cards)}>
              {tr("全部知道了")}
            </button>
            <span className="rc-gap" />
            {tasks.length > 1 && (
              <button className="tonal-btn" onClick={() => setSnoozing(true)}>
                {tr("全部稍后提醒")}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** `c`'s row among those come together. */
function Row({ c, now, open, onOpen, next, leaving, onLeave }: { c: OnCard; now: Date; open: boolean; onOpen(): void; next: boolean; leaving: Leaving | null; onLeave: Leave }) {
  const row = useRef<HTMLElement>(null);
  const shows = open && !leaving;
  // What it can be done with below it, in sight.
  useLayoutEffect(() => {
    if (shows) row.current!.scrollIntoView({ block: "nearest" });
  }, [shows]);
  const task = !isNotice(c) && c.task !== null ? c : null;
  const said = isNotice(c) ? [c.from, !shows && c.body].filter(Boolean).join(" · ") : meta(c, now);
  const [snoozing, setSnoozing] = useState(false);
  if (snoozing && !shows) setSnoozing(false);
  const complete = task && completes(task, now, leaving, onLeave);
  const done = leaving?.how === "done";
  return (
    <section ref={row} className={`rc-row${shows ? " open" : ""}${next ? " rc-next" : ""}`}>
      <div className="rc-head">
        {snoozing ? (
          <button className="icon-btn rc-swap" aria-label={tr("返回")} onClick={() => setSnoozing(false)}>
            <Icon of={ArrowLeft} />
          </button>
        ) : (
          <span className="rc-check">{task ? <Circle r={task} now={now} done={done} complete={complete} /> : <Icon of={isNotice(c) ? Puzzle : ListTodo} size={22} />}</span>
        )}
        <button className="rc-text" aria-expanded={shows} disabled={leaving !== null} onClick={() => (shows ? void reminderCard.open(c) : onOpen())}>
          <span className={`rc-title${done ? " done" : ""}`}>{c.title}</span>
          {leaving && leaving.how !== "done" ? <Told how={leaving.how} /> : said && <span className="rc-meta">{said}</span>}
          {shows && task?.note && <span className="rc-note">{task.note}</span>}
          {shows && isNotice(c) && c.body && <span className="rc-body">{c.body}</span>}
        </button>
      </div>
      {shows && (snoozing && task ? <SnoozeTask r={task} now={now} onLeave={onLeave} /> : <Buttons c={c} complete={complete} onSnooze={() => setSnoozing(true)} />)}
    </section>
  );
}

/** Ticks `r`'s task, where it can be done `now` and isn't `leaving`. The theme's sounds are not had here: the card loads no plugins. */
const completes = (r: TaskReminder, now: Date, leaving: Leaving | null, onLeave: Leave) => (ready(r, now) && !leaving ? () => (playDone({}), onLeave([r], "done")) : null);

const Circle = ({ r, now, done, complete }: { r: TaskReminder; now: Date; done: boolean; complete: (() => void) | null }) => (
  <Check status={done ? "done" : ready(r, now) ? "ready" : "waiting"} color={null} pop={done} onToggle={complete ?? undefined} />
);

/** What became of one moved or put off. */
const Told = ({ how }: { how: Exclude<How, "done"> }) => (
  <span className="rc-later rc-swap">
    <Icon of={how === "moved" ? CalendarArrowRight : AlarmClock} size={18} />
    {how === "moved" ? tr("已改期到明天") : how === "tomorrow" ? tr("明天 09:00 再提醒") : tr("{{time}}后再提醒", { time: laterText(how) })}
  </span>
);

/** The buttons of `c`, `off` while it stays its moment: to `complete` its task, or open it where that can't be; a plugin's notification's go to
 * the plugin's background. */
function Buttons({ c, complete, off = false, swap = "", onSnooze }: { c: OnCard; complete: (() => void) | null; off?: boolean; swap?: string; onSnooze?(): void }) {
  const actions = isNotice(c) ? (c.actions ?? []) : [];
  return (
    <div className={`rc-actions${isNotice(c) ? " rc-buttons" : ""}${swap}`}>
      <button className="text-btn" disabled={off} onClick={() => void reminderCard.dismiss([c])}>
        {tr("知道了")}
      </button>
      <span className="rc-gap" />
      {!isNotice(c) && c.task !== null && (
        <button className="tonal-btn" disabled={off} onClick={onSnooze}>
          {tr("稍后提醒")}
        </button>
      )}
      {isNotice(c) && actions.length ? (
        actions.map((a, i) => (
          <button key={a.open} className={i === actions.length - 1 ? "filled-btn" : "tonal-btn"} onClick={() => void reminderCard.tap(c, i)}>
            {a.title}
          </button>
        ))
      ) : complete || off ? (
        <button className="filled-btn" disabled={off} onClick={complete ?? undefined}>
          {tr("完成")}
        </button>
      ) : (
        <button className="filled-btn" onClick={() => void reminderCard.open(c)}>
          {tr("打开")}
        </button>
      )}
    </div>
  );
}

/** The card for `r` alone, coming in its `way`; `leaving` while it stays its moment, done or put off. */
function Card({ r, way, leaving, closable, onLeave }: { r: Reminder; way: string; leaving: Leaving | null; closable: boolean; onLeave: Leave }) {
  // Whether the choices to put it off are shown, and whether that has changed since it came.
  const [snoozing, setSnoozing] = useState<boolean | null>(null);
  const now = useNow();
  const task = r.task === null ? null : r;
  const done = leaving?.how === "done";
  const complete = task && completes(task, now, leaving, onLeave);
  const said = meta(r, now);
  const swap = snoozing === null ? "" : " rc-swap";
  return (
    <article className={`reminder-card${way}`}>
      <div className="rc-head">
        {snoozing ? (
          <button className={`icon-btn${swap}`} aria-label={tr("返回")} disabled={leaving !== null} onClick={() => setSnoozing(false)}>
            <Icon of={ArrowLeft} />
          </button>
        ) : (
          task && (
            <span className={`rc-check${swap}`}>
              <Circle r={task} now={now} done={done} complete={complete} />
            </span>
          )
        )}
        <button className="rc-text" disabled={leaving !== null} onClick={() => void reminderCard.open(r)}>
          <span className={`rc-title${done ? " done" : ""}`}>{r.title}</span>
          {said && <span className="rc-meta">{said}</span>}
          {task?.note && <span className="rc-note">{task.note}</span>}
        </button>
        <Close closable={closable} />
      </div>
      {leaving && leaving.how !== "done" ? (
        <Told how={leaving.how} />
      ) : snoozing && task ? (
        <SnoozeTask r={task} now={now} onLeave={onLeave} />
      ) : (
        <Buttons c={r} complete={complete} off={leaving !== null} swap={swap} onSnooze={() => setSnoozing(true)} />
      )}
    </article>
  );
}

/** Plugin notification `n`'s card, as `Card`: whose it is, and what; a click on it opens its page, as on the notification
 * (docs/design/plugins/runtime.md). */
function NoticeCard({ n, way }: { n: DeviceNotice; way: string }) {
  return (
    <article className={`reminder-card${way}`}>
      <div className="rc-head">
        <button className="rc-text" onClick={() => void reminderCard.open(n)}>
          {n.from && <span className="rc-from">{n.from}</span>}
          <span className="rc-title">{n.title}</span>
          {n.body && <span className="rc-body">{n.body}</span>}
        </button>
        <Close />
      </div>
      <Buttons c={n} complete={null} />
    </article>
  );
}

/** How long to put off `r`, or its task moved to tomorrow. */
const SnoozeTask = ({ r, now, onLeave }: { r: TaskReminder; now: Date; onLeave: Leave }) => (
  <Snooze onSnooze={(later) => onLeave([r], later)} moved={r.movable ? tomorrow(now) : undefined} onMove={() => onLeave([r], "moved")} />
);

/** The minutes last set by hand on a card on this device. */
const LAST = "nexttodo.laterLast";

/** How long to put it off: the usual choices, after the one last set by hand should that be another, or a number of minutes
 * or hours, up to a day, as on Android (docs/android/reminders.md#稍后提醒); the steppers' buttons only, as the card takes no
 * typing. Below the choices, moving the task to the day it can be `moved` to, should it be one that can be. */
function Snooze({ onSnooze, moved, onMove }: { onSnooze(later: Later): void; moved?: string; onMove?(): void }) {
  const [custom, setCustom] = useState(false);
  const [kept, keep] = useKept(LAST);
  const last = kept === null ? null : Number(kept);
  const [unit, setUnit] = useState<"minute" | "hour">(last !== null && last >= 60 ? "hour" : "minute");
  const [minutes, setMinutes] = useState(last !== null && last < 60 ? last : 10);
  const [hours, setHours] = useState(last !== null && last >= 60 ? last / 60 : 2);
  if (!custom)
    return (
      <div key="choices" className="rc-swap">
        <div className="rc-snooze">
          {(last === null || LATER.includes(last) ? LATER : [last, ...LATER]).map((l) => (
            <button key={l} className="tonal-btn" onClick={() => onSnooze(l)}>
              {laterText(l)}
            </button>
          ))}
          <button className="tonal-btn" onClick={() => setCustom(true)}>
            {tr("自定义")}
          </button>
        </div>
        {moved && (
          <div className="rc-moves">
            <button className="rc-move" onClick={onMove}>
              <Icon of={CalendarArrowRight} size={20} />
              {tr("改期到明天")}
              <span className="rc-gap" />
              <span className="rc-day">{dayLabel(moved)}</span>
            </button>
          </div>
        )}
      </div>
    );
  return (
    <div key="custom" className="rc-custom rc-swap">
      <div className="rc-amount">
        {unit === "minute" ? (
          <Stepper label={tr("推迟多久")} value={minutes} min={5} max={55} step={5} onChange={setMinutes} />
        ) : (
          <Stepper label={tr("推迟多久")} value={hours} min={1} max={24} onChange={setHours} />
        )}
        <Seg<"minute" | "hour">
          label={tr("推迟的单位")}
          small
          items={[
            ["minute", REMIND_UNITS.minute.name(minutes)],
            ["hour", REMIND_UNITS.hour.name(hours)],
          ]}
          value={unit}
          onChange={setUnit}
        />
      </div>
      <div className="rc-actions">
        <span className="rc-gap" />
        <button
          className="filled-btn"
          onClick={() => {
            const later = unit === "minute" ? minutes : hours * 60;
            keep(String(later));
            onSnooze(later);
          }}
        >
          {tr("确定")}
        </button>
      </div>
    </div>
  );
}
