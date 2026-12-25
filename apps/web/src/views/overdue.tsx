// 处理逾期: the overdue tasks one at a time, each moved to another day, done, given up or left for later
// (docs/ui/next.md#处理逾期).

import { useEffect, useState } from "react";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { Board } from "../domain/board";
import { deadline, dueIn, dueKind, formatSpan, isoDate } from "../domain/dates";
import { firstWords } from "../domain/reminders";
import { skippable } from "../domain/repeat";
import { inPanel, widgetLabel } from "../desktop";
import { useView } from "../session";
import { Modal, type Snack, SnackInto, useFeedback } from "../ui/feedback";
import { useNow } from "../ui/hooks";
import { tr } from "../i18n";
import { useTaskActions } from "./actions";
import { useDays } from "./reschedule";

/** Overdue itself, not only holding up what is, and the user's to change. */
const handleable = (board: Board, t: Task, now: Date) => board.active(t) && !!t.due && dueKind(t.due, now) === "overdue" && board.editable(t.folder_id);

/** 逐项处理, in the title of the group of overdue `tasks`, when there are several to go through; not in the small windows
 * on the desktop, which keep to their view. */
export function HandleOverdue({ tasks }: { tasks: Task[] }) {
  const { board } = useView();
  const now = useNow();
  const [queue, setQueue] = useState<TaskId[] | null>(null);
  const ids = tasks.filter((t) => handleable(board, t, now)).map((t) => t.id);
  if (inPanel || widgetLabel !== null || (!queue && ids.length < 2)) return null;
  return (
    <>
      <button className="text-btn group-act" onClick={() => setQueue(ids)}>
        {tr("逐项处理")}
      </button>
      {queue && <Walk queue={queue} onClose={() => setQueue(null)} />}
    </>
  );
}

/** Through `queue`, as it was when opened: the first not seen to, one done or moved elsewhere meanwhile passed by. */
function Walk({ queue, onClose }: { queue: TaskId[]; onClose(): void }) {
  const { board } = useView();
  const now = useNow();
  const { snack } = useFeedback();
  const [seen, setSeen] = useState<ReadonlySet<TaskId>>(new Set());
  const [last, setLast] = useState<Snack | null>(null);
  const [back, setBack] = useState(false);
  const left = (seen: ReadonlySet<TaskId>) => queue.filter((id) => !seen.has(id) && board.task(id) && handleable(board, board.task(id)!, now));
  const id = left(seen)[0];
  const task = id && board.task(id);
  // The last ones seen to from elsewhere, it is through.
  useEffect(() => {
    if (!task) onClose();
  }, [task, onClose]);
  if (!task) return null;
  /** On to the next, with what was done to this one said, or out after the last one, where it is said as ever. */
  const pass = (done: Snack | null) => {
    const through = new Set(seen).add(id);
    if (!left(through).length) {
      if (done) snack(done);
      return onClose();
    }
    setBack(false);
    setSeen(through);
    setLast(
      done && {
        ...done,
        onAction() {
          done.onAction!();
          setBack(true);
          setSeen((s) => new Set([...s].filter((x) => x !== id)));
          setLast(null);
        },
      },
    );
  };
  return (
    <Modal title={tr("处理逾期")} onClose={onClose}>
      <div key={id} className={`group late-card page-${back ? "back" : "forth"}`}>
        <Card task={task} now={now} at={queue.indexOf(id) + 1} count={queue.length} />
      </div>
      {/* What can't be done is only said, with nothing to undo. */}
      <SnackInto to={(s) => (s.action ? pass(s) : setLast(s))}>
        <Ways task={task} now={now} onLater={() => pass(null)} />
      </SnackInto>
      <div className="late-foot" role="status">
        <span className="late-said">{last?.text.replaceAll("\n", tr("，"))}</span>
        {last?.action && (
          <button className="text-btn" onClick={last.onAction}>
            {last.action}
          </button>
        )}
      </div>
    </Modal>
  );
}

function Card({ task: t, now, at, count }: { task: Task; now: Date; at: number; count: number }) {
  const { board } = useView();
  const words = firstWords(t.description);
  const held = board.openAfter(t).length;
  const when = formatSpan(t.due!, now);
  const late = dueIn(t.due!, now);
  return (
    <>
      <p className="late-path">
        <span>{board.place(t.folder_id)}</span>
        <span aria-label={tr("第 {{at}} 项，共 {{count}} 项", { at, count })}>
          {at}/{count}
        </span>
      </p>
      <h4 className="late-title">{t.title}</h4>
      <p className="late-due">{[t.due!.time ? tr("{{when}} 截止", { when }) : tr("{{when}}截止", { when }), late].filter(Boolean).join(" · ")}</p>
      {words && <p className="late-words">{words}</p>}
      {held > 0 && <p className="late-held">{tr("有 {{count}} 项后续在等它", { count: held })}</p>}
    </>
  );
}

/** What can be done with `task`, by the lists' own actions. */
function Ways({ task: t, now, onLater }: { task: Task; now: Date; onLater(): void }) {
  const actions = useTaskActions();
  const today = isoDate(now);
  const { time, repeat, from } = t.due!;
  // Today at its time it would be overdue still: moved without the time, but where the later times or a span go by it.
  const gone = time !== undefined && deadline({ date: today, time }) <= now;
  const { items, dialog } = useDays(today, (date) => actions.reschedule(t, date, date === today && gone && !repeat && !from ? null : undefined), t.due!.date);
  const [first, ...others] = items;
  const skips = skippable(t, today);
  const days = [gone ? { ...first, hint: repeat || from ? tr("{{time}} 已过", { time }) : tr("不设时间"), disabled: !!(repeat || from) } : first, ...others];
  return (
    <>
      <div className="late-days">
        {days.map((d) => (
          <button key={d.label} className="tonal-btn" disabled={d.disabled} onClick={d.onSelect}>
            {d.label}
            {d.hint && <small>{d.hint}</small>}
          </button>
        ))}
      </div>
      <button className="filled-btn late-done" onClick={() => actions.toggle(t)}>
        {tr("完成")}
      </button>
      <div className="late-more">
        <button className="text-btn" onClick={() => (skips ? actions.skip(t) : actions.drop(t))}>
          {skips ? tr("跳过这一次") : tr("放弃")}
        </button>
        <button className="text-btn" onClick={onLater}>
          {tr("暂不处理")}
        </button>
      </div>
      {dialog}
    </>
  );
}
