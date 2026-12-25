// 稍后提醒: reminded of a task once more, whatever reminders it has (docs/ui.md#事项菜单).

import { AlarmClock, AlarmClockOff, CalendarClock, Sunrise, Timer } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Task } from "../api/types/Task";
import type { Board } from "../domain/board";
import { hoursText, isoDate, isoTime, minutesText, remindAtTime } from "../domain/dates";
import { momentLabel, toCome } from "../domain/reminders";
import { Modal } from "../ui/feedback";
import type { MenuItem } from "../ui/menu";
import { useRemindAt } from "./remind";
import { tr } from "../i18n";

/** How long a reminder is put off: so many minutes, or until 09:00 tomorrow. */
export type Later = number | "tomorrow";

/** The usual choices, on the reminder cards and in a task's menu, as on Android (docs/android/reminders.md#稍后提醒). */
export const LATER: readonly Later[] = [15, 30, 60, 180, "tomorrow"];

export const laterText = (later: Later) => (later === "tomorrow" ? tr("明天 09:00") : later < 60 ? minutesText(later) : hoursText(later / 60));

/** When a reminder put off `later` at `now` comes again. */
export const laterTime = (later: Later, now: Date) =>
  later === "tomorrow" ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9).getTime() : now.getTime() + later * 60_000;

/** The menu's item to be reminded of `t` later, `onPick`ed when, with when it is to be should it be asked for or put off
 * already, which `null` calls off; and the `dialog` of any other time. None for one that reminds of nothing now. */
export function useLater(board: Board, t: Task, now: Date, onPick: (until: number | null) => void): { items: MenuItem[]; dialog: ReactNode } {
  const [custom, setCustom] = useState(false);
  if (!board.active(t)) return { items: [], dialog: null };
  const later = toCome(board, t, now);
  const items: MenuItem[] = LATER.map((l) => ({
    icon: l === "tomorrow" ? Sunrise : Timer,
    label: laterText(l),
    // Tomorrow's says when already.
    ...(l !== "tomorrow" && { hint: momentLabel(laterTime(l, now), now) }),
    onSelect: () => onPick(laterTime(l, new Date())),
  }));
  items.push({ icon: CalendarClock, label: tr("自定义…"), onSelect: () => setCustom(true) });
  if (later) items.push({ icon: AlarmClockOff, label: tr("取消稍后提醒"), apart: true, onSelect: () => onPick(null) });
  return {
    items: [{ icon: AlarmClock, label: tr("稍后提醒"), ...(later && { hint: later.when }), items }],
    dialog: custom && <LaterDialog now={now} onPick={onPick} onClose={() => setCustom(false)} />,
  };
}

/** Any day and time to be reminded at, the next hour to begin with. */
function LaterDialog({ now, onPick, onClose }: { now: Date; onPick(until: number): void; onClose(): void }) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1);
  const { rows, at, refuses, error } = useRemindAt(now, { date: isoDate(next), time: isoTime(next) });
  const pick = () => {
    if (refuses()) return;
    onPick(remindAtTime(at).getTime());
    onClose();
  };
  return (
    <Modal
      title={tr("稍后提醒")}
      onClose={onClose}
      footer={
        <>
          {error}
          <button className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="filled-btn" onClick={pick}>
            {tr("确定")}
          </button>
        </>
      }
    >
      {rows}
    </Modal>
  );
}
