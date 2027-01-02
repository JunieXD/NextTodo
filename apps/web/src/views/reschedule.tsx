// 改期: tasks due on another day, picked from a few or on a month (docs/ui.md#改期).

import { CalendarRange, type LucideIcon, Sunrise } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Task } from "../api/types/Task";
import { day, isoDate, monthDay, weekdayName } from "../domain/dates";
import { plus, turned } from "../domain/repeat";
import { weekday } from "../domain/when";
import { useWeekStart } from "../session";
import { Modal } from "../ui/feedback";
import { CalendarDays, Today } from "../ui/icons";
import type { MenuItem } from "../ui/menu";
import { Calendar } from "./day-time";
import { tr } from "../i18n";

/** “12月14日 周一”. */
export const dayLabel = (date: string) => tr("{{date}} {{weekday}}", { date: monthDay(day(date)), weekday: weekdayName(day(date)) });

/** Whether `now` is due as `was` was, the same time of a repeating one: not done that time or moved
 * elsewhere meanwhile, as while a day was being picked. */
export const sameDue = (now: Task, was: Task) => now.due?.date === was.due?.date && (now.completions?.count ?? 0) === (was.completions?.count ?? 0) && !turned(was, now);

/** The days most tasks are moved to, from `today`: 今天, 明天, 下周一 as a title says it
 * (docs/design/dates.md#写在标题里的时间). */
export function useQuickDays(today: string): [LucideIcon, string, string][] {
  const weekStart = useWeekStart();
  return [
    [Today, tr("今天"), today],
    [Sunrise, tr("明天"), plus(today, 1)],
    [CalendarRange, tr("下周一"), isoDate(weekday(day(today), 1, true, weekStart))],
  ];
}

/** The days from `today` to move to, each `onPick`ed, the one `due` ticked, and 选日期…, which opens the
 * `dialog` of a month. */
export function useDays(today: string, onPick: (date: string) => void, due?: string): { items: MenuItem[]; dialog: ReactNode } {
  const days = useQuickDays(today);
  // What picking a day on the month does, as it was when opened: for the tasks as they were then.
  const [picking, setPicking] = useState<{ onPick(date: string): void } | null>(null);
  const [date, setDate] = useState("");
  const items = days.map(([icon, label, on]): MenuItem => ({ icon, label, hint: dayLabel(on), checked: on === due, onSelect: () => onPick(on) }));
  items.push({ icon: CalendarDays, label: tr("选日期…"), onSelect: () => (setDate(due ?? ""), setPicking({ onPick })) });
  const dialog = picking && (
    <Modal title={tr("改期")} onClose={() => setPicking(null)}>
      <Calendar
        value={date}
        onChange={setDate}
        onPicked={(picked) => {
          setPicking(null);
          picking.onPick(picked);
        }}
      />
    </Modal>
  );
  return { items, dialog };
}
