// 处理逾期: the overdue tasks one at a time, each moved to another day, done, given up or left for later, and then, should
// the user go on, those due today (docs/ui/next.md#处理逾期).

import { type ReactNode, useEffect, useState } from "react";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { Board } from "../domain/board";
import { deadline, dueIn, dueKind, formatSpan, isoDate, momentOf } from "../domain/dates";
import { firstWords } from "../domain/reminders";
import { skippable } from "../domain/repeat";
import { inPanel, widgetLabel } from "../desktop";
import { useView } from "../session";
import { Modal, type Snack, SnackInto, useFeedback } from "../ui/feedback";
import { useNow } from "../ui/hooks";
import { tr } from "../i18n";
import { useTaskActions } from "./actions";
import { useDays } from "./reschedule";

type Round = "overdue" | "today";

/** Whether `t` is to go through in `round`: by its own due date, not only holding up what is overdue, and the user's to change. */
const goesThrough = (board: Board, t: Task, round: Round, now: Date) =>
  board.active(t) && !!t.due && (round === "today" ? t.due.date === isoDate(now) : dueKind(t.due, now) === "overdue") && board.editable(t.folder_id);

/** How many it takes to go through them one at a time. */
const SEVERAL = 2;

/** 逐项处理, for the title of the group of `overdue` tasks, when there are several to go through; and the dialog it opens, for
 * outside that group, which is gone as the last of them is seen to, before going on to those the list has due `today`. Not in the small
 * windows on the desktop, which keep to their view. */
export function useWalk(overdue: Task[], today: Task[], now: Date): { act: ReactNode; dialog: ReactNode } {
  const { board } = useView();
  const [queue, setQueue] = useState<TaskId[] | null>(null);
  const through = (tasks: Task[], round: Round) => tasks.filter((t) => goesThrough(board, t, round, now)).map((t) => t.id);
  const ids = through(overdue, "overdue");
  return {
    act: !inPanel && widgetLabel === null && ids.length >= SEVERAL && (
      <button className="text-btn group-act" onClick={() => setQueue(ids)}>
        {tr("逐项处理")}
      </button>
    ),
    dialog: queue && <Walk overdue={queue} today={through(today, "today")} onClose={() => setQueue(null)} />,
  };
}

/** Through `overdue`, as it was when opened, then those due `today`, as they are when gone on to: the first not seen to, one
 * done or moved elsewhere meanwhile passed by. */
function Walk({ overdue, today, onClose }: { overdue: TaskId[]; today: TaskId[]; onClose(): void }) {
  const [{ round, queue }, setRound] = useState<{ round: Round; queue: TaskId[] }>({ round: "overdue", queue: overdue });
  const { board } = useView();
  const now = useNow();
  const { snack } = useFeedback();
  const [seen, setSeen] = useState<ReadonlySet<TaskId>>(new Set());
  const [last, setLast] = useState<Snack | null>(null);
  const [back, setBack] = useState(false);
  /** Whether task `id` is still to go through in `round`. */
  const stays = (id: TaskId, in_: Round = round) => !!board.task(id) && goesThrough(board, board.task(id)!, in_, now);
  const left = (seen: ReadonlySet<TaskId>) => queue.filter((id) => !seen.has(id) && stays(id));
  /** Those to go on to, several of them, after the overdue ones `seen` to, some moved to today. */
  const more = (seen: ReadonlySet<TaskId>) => {
    const next = round === "overdue" ? today.filter((id) => !seen.has(id)) : [];
    return next.length < SEVERAL ? null : next;
  };
  const id = left(seen)[0];
  const task = id ? board.task(id) : undefined;
  const next = task ? null : more(seen);
  const over = !task && !next;
  // The one at hand seen to elsewhere meanwhile is passed by with a word.
  const [at, setAt] = useState(task);
  const elsewhere = at && at.id !== id && !seen.has(at.id) && !stays(at.id) ? tr("“{{v1}}”已在别处处理", { v1: at.title }) : null;
  if (id !== at?.id) {
    setAt(task);
    if (elsewhere) setLast({ text: elsewhere });
  }
  // The last ones seen to from elsewhere, it is through.
  useEffect(() => {
    if (!over) return;
    if (last && !last.action) snack(last);
    onClose();
  }, [over, last, snack, onClose]);
  if (over) return null;
  /** On to the next, with what was done to this one said, or out after the last one, where it is said as ever. */
  const pass = (done: Snack | null) => {
    const through = new Set(seen).add(id);
    if (!left(through).length && !more(through)) {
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
  const kept = overdue.filter((id) => stays(id, "overdue")).length;
  const goOn = () => {
    setRound({ round: "today", queue: next! });
    setSeen(new Set());
    setLast(null);
    setBack(false);
  };
  return (
    <Modal title={round === "today" ? tr("安排今天") : tr("处理逾期")} onClose={onClose}>
      <div key={id ?? "more"} className={`group late-card page-${back ? "back" : "forth"}`}>
        {task ? (
          <Card task={task} now={now} at={queue.indexOf(id) + 1} count={queue.length} />
        ) : (
          <>
            <h4 className="late-title">{kept ? tr("已看完，仍有 {{count}} 项逾期", { count: kept }) : tr("逾期事项已处理完")}</h4>
            <p className="late-words">{tr("今天还有 {{count}} 项，可以接着逐项安排。", { count: next!.length })}</p>
          </>
        )}
      </div>
      {task ? (
        // What can't be done is only said, with nothing to undo.
        <SnackInto to={(s) => (s.action ? pass(s) : setLast(s))}>
          <Ways key={id} task={task} round={round} now={now} onLater={() => pass(null)} />
        </SnackInto>
      ) : (
        <>
          <button className="filled-btn late-done" onClick={goOn}>
            {tr("安排今天的事项")}
          </button>
          <div className="late-more">
            <button className="text-btn" onClick={onClose}>
              {tr("关闭")}
            </button>
          </div>
        </>
      )}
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
      <p className={`late-due ${dueKind(t.due!, now)}`}>{[t.due!.time ? tr("{{when}} 截止", { when }) : tr("{{when}}截止", { when }), late].filter(Boolean).join(" · ")}</p>
      {words && <p className="late-words">{words}</p>}
      {held > 0 && <p className="late-held">{tr("有 {{count}} 项后续在等它", { count: held })}</p>}
    </>
  );
}

/** What can be done with `task`, by the lists' own actions: in today's `round`, to leave it there rather than move it there. */
function Ways({ task: t, round, now, onLater }: { task: Task; round: Round; now: Date; onLater(): void }) {
  const actions = useTaskActions();
  const today = isoDate(now);
  const { time, repeat, from } = t.due!;
  // Today at its time it would be overdue still: moved without the time, but where the later times or a span go by it.
  const gone = time !== undefined && deadline({ date: today, time }) <= now;
  const { items, dialog } = useDays(today, (date) => actions.reschedule(t, date, date === today && gone && !repeat && !from ? null : undefined), t.due!.date);
  const [first, ...others] = items;
  const skips = skippable(t, momentOf(now));
  const days = round === "today" ? others : [gone ? { ...first, hint: repeat || from ? tr("{{time}} 已过", { time }) : tr("不设时间"), disabled: !!(repeat || from) } : first, ...others];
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
          {round === "today" ? tr("留在今天") : tr("暂不处理")}
        </button>
      </div>
      {dialog}
    </>
  );
}
