// “以后再做”: what to do with a task not now, one page wherever it is opened from (docs/ui.md#以后再做).

import { Ban, Pause, SkipForward } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Task } from "../api/types/Task";
import type { Board } from "../domain/board";
import { day, formatDue, momentOf, monthDay, startLabel, upperFirst } from "../domain/dates";
import { byClock, skipTo } from "../domain/repeat";
import { tr } from "../i18n";
import { useView } from "../session";
import { Hourglass, Inbound } from "../ui/icons";
import type { MenuItem } from "../ui/menu";
import { DatesEditor } from "./due";
import { TaskPicker } from "./pickers";
import { useDays } from "./reschedule";
import type { RowActions } from "./rows";
import { startTipSeen } from "./next-tips";

/** Whether `t` can be left for later: still to do, paused or not, where the user can change it; not in an archived folder,
 * where all is. */
export const canWait = (board: Board, t: Task) => t.done_at === null && board.editable(t.folder_id) && board.archived(t.folder_id) === undefined;

/** The page for `t`, `null` where it can't be left for later, `remind` its item to be reminded of it once more; and the
 * dialogs it opens. */
export function useNotNow(t: Task, now: Date, actions: RowActions, remind: MenuItem[]): { items: MenuItem[] | null; dialogs: ReactNode } {
  const { board } = useView();
  const at = momentOf(now);
  const today = at.date;
  const days = useDays(today, (date) => actions.reschedule(t, date), t.due?.date);
  const [asking, setAsking] = useState<"start" | "pred" | null>(null);
  const close = () => setAsking(null);
  // Out of the folder tree, as a plugin's folder may be, there are none to pick from.
  const links = board.shows(t.folder_id, "tree");
  const next = t.due && t.done_at === null && !t.paused ? skipTo(t.due, at) : null;
  const others: MenuItem[] = [
    ...(next ? [{ icon: SkipForward, label: tr("跳过这一次"), hint: tr("下次 {{date}}", { date: byClock(next) ? formatDue(next, now) : monthDay(day(next.date)) }), onSelect: () => actions.skip(t) }] : []),
    // No day is left before it is due today or was: moving that is what puts it off (docs/design/dates.md#可做时间).
    ...(t.due && t.due.date <= today
      ? []
      : [
          {
            icon: Hourglass,
            label: tr("到某天再出现…"),
            hint: board.notStarted(t) ? upperFirst(startLabel(t.start!, t.start_time, now)) : tr("可做时间"),
            onSelect: () => setAsking("start"),
          },
        ]),
    ...(links ? [{ icon: Inbound, label: tr("等另一项做完…"), hint: tr("前置"), onSelect: () => setAsking("pred") }] : []),
    ...(t.paused ? [] : [{ icon: Pause, label: tr("暂停"), hint: tr("自己恢复"), onSelect: () => actions.pause(t) }]),
    ...remind.map((item) => ({ hint: tr("截止不变"), ...item })),
  ];
  const drop: MenuItem = { icon: Ban, label: tr("放弃"), hint: tr("不做了"), apart: true, onSelect: () => actions.drop(t) };
  return {
    items: canWait(board, t) ? [...days.items, ...others.map((item, i) => (i ? item : { ...item, apart: true })), drop] : null,
    dialogs: (
      <>
        {days.dialog}
        {asking === "start" && (
          <DatesEditor
            task={t}
            tab="start"
            prereqs={board.before(t).length > 0}
            endedAs={null}
            onSave={(f) => {
              actions.setDates(t, f);
              if (f.start) startTipSeen(board.me);
            }}
            onClose={close}
          />
        )}
        {asking === "pred" && (
          <TaskPicker link={{ task: t, dir: "pred", onCreate: (title, folder) => actions.linkNew(t, "pred", title, folder) }} onPick={(o) => actions.link(o.id, t.id)} onClose={close} />
        )}
      </>
    ),
  };
}
