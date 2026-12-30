// The desktop app's reminder card (docs/desktop.md#弹窗提醒), in a window of its own at a corner of the
// screen: up to 3 reminders and plugins' notifications, stacked, the newest nearest the corner, or one at a
// time, the others behind them, as on Android's card. The page has no copy of the data: what is on the card
// comes from the app, and what is done with each goes back to it, a task done by the main window's page.

import { AlarmClock, ArrowLeft, CalendarArrowRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type OnCard, type Reminder, type TaskReminder, isNotice, ready, reminderCard, starts } from "../desktop";
import { REMIND_UNITS, isoDate, startLabel, upperFirst } from "../domain/dates";
import { plus } from "../domain/repeat";
import { tr } from "../i18n";
import { useKept } from "../kept";
import { playDone } from "../ui/sounds";
import type { DeviceNotice } from "../plugins/here";
import { cardsAtOnce, useCardsAtOnce } from "../remind-settings";
import { Check, Seg, Stepper } from "../ui/controls";
import { Icon, X } from "../ui/icons";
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

/** The day after `now`'s. */
const tomorrow = (now: Date) => plus(isoDate(now), 1);

export function ReminderCard() {
  const atOnce = useCardsAtOnce();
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
        // The same list again: nothing to draw, so not drawn over again for nothing.
        const same = latest.current !== null && JSON.stringify(latest.current) === JSON.stringify(l);
        latest.current = l;
        if (!same) setList(l);
        // Once the app has taken one off, it is gone: should it come again, put off, it comes anew.
        const kept = (o: Leaving) => !o.told || l.some((r) => keyOf(r) === keyOf(o.r));
        setLeaving((ls) => (ls.every(kept) ? ls : ls.filter(kept)));
        setFirst((f) => f ?? new Set(l.slice(0, cardsAtOnce()).map(keyOf)));
      });
    };
    // Listening first, then reading: what changes meanwhile is read again.
    const stop = reminderCard.onChange(read);
    void stop.then(read);
    return () => void stop.then((unlisten) => unlisten());
  }, []);
  const listed = (r: OnCard) => list?.some((l) => keyOf(l) === keyOf(r)) ?? false;
  // Told the app once its moment is over, whether its card is shown then or not.
  const leave = useCallback((r: TaskReminder, how: How) => {
    const l: Leaving = { r, how, told: false };
    // As chosen, not as the moment ends: tomorrow may be another day by then.
    const now = new Date();
    const date = tomorrow(now);
    setLeaving((ls) => [...ls.filter((o) => keyOf(o.r) !== keyOf(r)), l]);
    setTimeout(() => {
      // Taken off meanwhile, as when put off elsewhere too, it is gone at once: the app tells of no change for
      // what it no longer has, and it may come again, put off.
      const there = latest.current?.some((o) => keyOf(o) === keyOf(r)) ?? false;
      setLeaving((ls) => (there ? ls.map((o) => (o === l ? { ...l, told: true } : o)) : ls.filter((o) => o !== l)));
      void (how === "done" ? reminderCard.complete(r) : how === "moved" ? reminderCard.move(r, date) : reminderCard.snooze(r, laterTime(how, now)));
    }, LINGER_MS);
  }, []);
  const staying = leaving.filter((l) => !l.told || listed(l.r));
  // Those handled elsewhere during their moment stay first.
  const shown = [...staying.filter((l) => !listed(l.r)).map((l) => l.r), ...(list ?? [])].slice(0, atOnce);
  const stack = useRef<HTMLDivElement>(null);
  const drawn = shown.length > 0;
  // The height last told the app: told the same again, the window is only sized and moved for nothing.
  const placed = useRef(0);
  // Placed once drawn, and again as it changes or `list` does, which may bring one to ring for.
  useLayoutEffect(() => {
    const cards = stack.current;
    if (!cards) {
      // Nothing drawn: placed anew when there is something to show.
      placed.current = 0;
      return;
    }
    const place = () => {
      const height = Math.ceil(cards.getBoundingClientRect().height);
      if (height === placed.current) return;
      placed.current = height;
      void reminderCard.place(height);
    };
    // At once: the window is hidden until placed, and a hidden page may not be told of sizes.
    place();
    const sized = new ResizeObserver(place);
    sized.observe(cards);
    return () => sized.disconnect();
  }, [list, drawn]);
  // Made while what was on it was handled elsewhere, it has nothing to show.
  useEffect(() => {
    if (list?.length === 0 && staying.length === 0) void reminderCard.close();
  }, [list, staying.length]);
  if (!list || !drawn) return null;
  const more = list.filter((r) => !shown.some((s) => keyOf(s) === keyOf(r))).length;
  // The newest first, nearest the corner. The stack is measured whole; the app makes the window no higher
  // than the screen's work area, and what is beyond scrolls, from the corner.
  return (
    <div className="reminder-cards">
      <div ref={stack} className="reminder-stack">
        {[...shown].reverse().map((r, i) => {
          const key = keyOf(r);
          if (isNotice(r)) return <NoticeCard key={key} n={r} more={i === 0 ? more : 0} next={first !== null && !first.has(key)} closable={staying.length === 0} />;
          return (
            <Card
              key={key}
              r={r}
              more={i === 0 ? more : 0}
              next={first !== null && !first.has(key)}
              leaving={staying.find((l) => keyOf(l.r) === key) ?? null}
              closable={staying.length === 0}
              onLeave={leave}
            />
          );
        })}
      </div>
    </div>
  );
}

/** The card for `r`, `more` behind the stack, sliding in if it is `next` after the first; `leaving` while it
 * stays its moment, done or put off. Its × closes the whole stack: not `closable` while one on it stays,
 * which would not be told the app. */
function Card({ r, more, next, leaving, closable, onLeave }: { r: Reminder; more: number; next: boolean; leaving: Leaving | null; closable: boolean; onLeave(r: TaskReminder, how: How): void }) {
  // Whether the choices to put it off are shown, and whether that has changed since it came.
  const [snoozing, setSnoozing] = useState<boolean | null>(null);
  const now = new Date();
  const task = r.task === null ? null : r;
  const done = leaving?.how === "done";
  const can = task !== null && ready(task, now) && !leaving;
  // As the tick is drawn. The theme's sounds are not had here: the card loads no plugins.
  const complete = () => {
    if (!task) return;
    playDone({});
    onLeave(task, "done");
  };
  const said = meta(r, now);
  const swap = snoozing === null ? "" : " rc-swap";
  return (
    <article className={`reminder-card${next ? " rc-next" : ""}`}>
      <div className="rc-head">
        {snoozing ? (
          <button className={`icon-btn${swap}`} aria-label={tr("返回")} disabled={leaving !== null} onClick={() => setSnoozing(false)}>
            <Icon of={ArrowLeft} />
          </button>
        ) : (
          task && (
            <span className={`rc-check${swap}`}>
              <Check status={done ? "done" : can ? "ready" : "waiting"} color={null} pop={done} onToggle={can ? complete : undefined} />
            </span>
          )
        )}
        <button className="rc-text" disabled={leaving !== null} onClick={() => void reminderCard.open(r)}>
          <span className={`rc-title${done ? " done" : ""}`}>{r.title}</span>
          {said && <span className="rc-meta">{said}</span>}
          {task?.note && <span className="rc-note">{task.note}</span>}
        </button>
        {more > 0 && <span className="rc-more">{tr("另有 {{count}} 项", { count: more })}</span>}
        <button className="icon-btn" aria-label={tr("关闭")} disabled={!closable} onClick={() => void reminderCard.close()}>
          <Icon of={X} />
        </button>
      </div>
      {leaving && leaving.how !== "done" ? (
        <p className="rc-later rc-swap">
          <Icon of={leaving.how === "moved" ? CalendarArrowRight : AlarmClock} size={18} />
          {leaving.how === "moved"
            ? tr("已改期到明天")
            : leaving.how === "tomorrow"
              ? tr("明天 09:00 再提醒")
              : tr("{{time}}后再提醒", { time: laterText(leaving.how) })}
        </p>
      ) : snoozing && task ? (
        <Snooze onSnooze={(later) => onLeave(task, later)} moved={task.movable ? tomorrow(now) : undefined} onMove={() => onLeave(task, "moved")} />
      ) : (
        <div className={`rc-actions${swap}`}>
          <button className="text-btn" disabled={leaving !== null} onClick={() => void reminderCard.dismiss(r)}>
            {tr("知道了")}
          </button>
          <span className="rc-gap" />
          {task && (
            <button className="tonal-btn" disabled={leaving !== null} onClick={() => setSnoozing(true)}>
              {tr("稍后提醒")}
            </button>
          )}
          {can || done ? (
            <button className="filled-btn" disabled={leaving !== null} onClick={complete}>
              {tr("完成")}
            </button>
          ) : (
            <button className="filled-btn" onClick={() => void reminderCard.open(r)}>
              {tr("打开")}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** Plugin notification `n`'s card: whose it is, and what; its buttons go to the plugin's background, a click on
 * it opens its page, as on the notification (docs/design/plugins/runtime.md). As `Card` but for those. */
function NoticeCard({ n, more, next, closable }: { n: DeviceNotice; more: number; next: boolean; closable: boolean }) {
  const actions = n.actions ?? [];
  return (
    <article className={`reminder-card${next ? " rc-next" : ""}`}>
      <div className="rc-head">
        <button className="rc-text" onClick={() => void reminderCard.open(n)}>
          {n.from && <span className="rc-from">{n.from}</span>}
          <span className="rc-title">{n.title}</span>
          {n.body && <span className="rc-body">{n.body}</span>}
        </button>
        {more > 0 && <span className="rc-more">{tr("另有 {{count}} 项", { count: more })}</span>}
        <button className="icon-btn" aria-label={tr("关闭")} disabled={!closable} onClick={() => void reminderCard.close()}>
          <Icon of={X} />
        </button>
      </div>
      <div className="rc-actions rc-buttons">
        <button className="text-btn" onClick={() => void reminderCard.dismiss(n)}>
          {tr("知道了")}
        </button>
        <span className="rc-gap" />
        {actions.length ? (
          actions.map((a, i) => (
            <button key={a.open} className={i === actions.length - 1 ? "filled-btn" : "tonal-btn"} onClick={() => void reminderCard.tap(n, i)}>
              {a.title}
            </button>
          ))
        ) : (
          <button className="filled-btn" onClick={() => void reminderCard.open(n)}>
            {tr("打开")}
          </button>
        )}
      </div>
    </article>
  );
}

/** The minutes last set by hand on a card on this device. */
const LAST = "nexttodo.laterLast";

/** How long to put it off: the usual choices, after the one last set by hand should that be another, or a number of minutes
 * or hours, up to a day, as on Android (docs/android/reminders.md#稍后提醒); the steppers' buttons only, as the card takes no
 * typing. Below the choices, moving the task to the day it can be `moved` to, should it be one that can be. */
function Snooze({ onSnooze, moved, onMove }: { onSnooze(later: Later): void; moved?: string; onMove(): void }) {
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
