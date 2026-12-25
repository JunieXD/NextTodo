// Which of the calendar's views shows, and the day picked in it (docs/ui/calendar.md); what it draws (calendar.tsx) is
// fetched later.

import { useState } from "react";
import { inPanel, widgetLabel, widgetTitlesKey } from "../desktop";
import { isoDate } from "../domain/dates";
import type { Slot } from "../domain/timegrid";
import { tr } from "../i18n";
import { useKept } from "../kept";
import { useTimeGridOn } from "../prefs";
import { useView } from "../session";
import { draft, quickAddPlace } from "../sync/drafts";
import { Seg } from "../ui/controls";
import { useWide } from "../ui/hooks";
import { later } from "../ui/later";
import { CALENDAR_VIEW } from "./nav";

export const CalendarBody = later(() => import("./calendar").then((m) => m.CalendarBody));
export const AgendaBody = later(() => import("./calendar").then((m) => m.AgendaBody));

export const VIEWS = ["month", "week", "year", "time"] as const;
export type CalendarView = (typeof VIEWS)[number];

const TITLES_KEY = widgetLabel ? widgetTitlesKey(widgetLabel) : inPanel ? "nexttodo.panelTitles" : "nexttodo.monthTitles";

/** Whether the month shows the titles of what is on each day, rather than dots, as picked on this device, in the panel
 * and in each desktop widget apart; until then on a computer. */
export function useMonthTitles(): [boolean, (on: boolean) => void] {
  const [on, keep] = useKept(TITLES_KEY);
  const wide = useWide();
  return [on === null ? wide || inPanel : on === "on", (v) => keep(v ? "on" : "off")];
}

/** Which of a month, a week, a year or the time grid the calendar shows, remembered on this device
 * under `key`, the panel's apart; the week once the time grid is turned off. */
export function useCalendarView(key = CALENDAR_VIEW): [CalendarView, (v: CalendarView) => void] {
  const [view, keep] = useKept(key);
  const grid = useTimeGridOn();
  return [view === "time" && !grid ? "week" : ((view as CalendarView | null) ?? "month"), keep];
}

export function useViews(): [CalendarView, string][] {
  const grid = useTimeGridOn();
  return [["month", tr("月")], ["week", tr("周", { context: "view" })], ["year", tr("年")], ...(grid ? [["time", tr("时间轴")] satisfies [CalendarView, string]] : [])];
}

/** On a computer, the views side by side. */
export function CalendarViewSeg() {
  const [view, setView] = useCalendarView();
  return <Seg<CalendarView> label={tr("日历的视图")} items={useViews()} value={view} onChange={setView} />;
}

/** The day picked in the calendar and, in the time grid, the half hour or stretch of it picked to add to: gone once
 * the calendar shows another `view`. Today until another day is picked, and again past midnight, a widget staying open
 * for days: but not while something is written to be added to that day. */
export function useCalendarPick(now: Date, view: CalendarView) {
  const { me } = useView().board;
  const today = isoDate(now);
  const [chosen, setChosen] = useState<{ date: string; on: string } | null>(null);
  const [slot, setSlot] = useState<(Slot & { date: string }) | null>(null);
  const [writing, setWriting] = useState(0);
  if (view !== "time" && slot) setSlot(null);
  const picked = chosen && (chosen.on === today || draft(me, quickAddPlace(undefined, chosen.date))) ? chosen.date : today;
  return {
    picked,
    // Another day picked, it goes.
    at: slot?.date === picked ? slot : null,
    pick(date: string, at?: Slot) {
      setChosen(date === today ? null : { date, on: today });
      setSlot(at === undefined ? null : { ...at, date });
    },
    /** How many times what was picked was to be written to at once: by a tap on its frame, or with a mouse. Each time,
     * the field to add takes the focus. A half hour picked by a finger doesn't, which would bring up the keyboard over
     * the grid. */
    writing,
    write: () => setWriting((n) => n + 1),
  };
}

export type CalendarPick = ReturnType<typeof useCalendarPick>;
