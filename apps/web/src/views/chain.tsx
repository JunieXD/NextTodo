// What follows a task in “接下来”, unfolded under its row (docs/ui/next.md#接下来里的后续); and the chains folded up in
// folders' lists (docs/ui.md#收起一串).

import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { Board } from "../domain/board";
import { plainRail, type RailRow, railLayout } from "../domain/rail";
import { useKept } from "../kept";
import { useCountdown } from "../session";
import { useWideWindow } from "../ui/hooks";
import { tint } from "../ui/tint";
import { useTaskColor } from "./folder-look";
import { Fact, MAX_LANES, type RowActions, asideMeta, dueMeta, startMeta, waitMeta } from "./rows";
import { tr } from "../i18n";
import { textScale } from "../text-scale";

/** How many are listed before “还有 N 项”. */
const MOST = 8;

/** Whether a chain in “接下来” goes on through `a`: not a repeating one put aside, which waits for nothing, nor one in a plugin's
 * folder that leaves it out of “接下来” (docs/design/plugins/folders.md). */
export const goesOn = (board: Board) => (a: Task) => !board.standsAside(a) && board.shows(a.folder_id, "next");
/** How high one is, with nothing said of it under its title, and with. */
const ITEM = 40;
const NOTED = 52;

/** How many unfolded tasks are kept, and chains folded up. Ended ones stay, so that undoing or reopening one brings it back
 * as it was, until this many others were turned since. */
const KEPT = 50;

const parse = (saved: string | null): TaskId[] => (saved ? JSON.parse(saved) : []);

/** Some tasks kept on this device for each user under `prefix`, and putting one in or taking it out. */
function useKeptTasks(prefix: string, board: Board): [Set<TaskId>, (id: TaskId) => void] {
  const key = `${prefix}:${board.me}`;
  const [kept, keep] = useKept(key);
  const toggle = (id: TaskId) => {
    // As kept now: another window may have changed it since this one drew.
    const was = parse(localStorage.getItem(key));
    const rest = was.filter((other) => other !== id);
    keep(JSON.stringify(rest.length < was.length ? rest : [...rest, id].slice(-KEPT)));
  };
  return [new Set(parse(kept)), toggle];
}

/** Which tasks have what follows them unfolded in “接下来”. */
export const useChains = (board: Board) => useKeptTasks("nexttodo.openChains", board);

/** Which chains are folded up in folders' lists, as `Board.chainOf` names them now, and turning the one of a task. Each is kept by
 * the task it was folded up by: the one it is named by may be deleted, or come to follow an earlier one. */
export function useFoldedChains(board: Board): [ReadonlySet<TaskId>, (t: Task) => void] {
  const [kept, toggle] = useKeptTasks("nexttodo.foldedChains", board);
  const there = [...kept].map((id) => board.task(id)).filter((t) => t !== undefined);
  const turn = (t: Task) => {
    const by = there.filter((k) => board.chainOf(k) === board.chainOf(t));
    for (const k of by.length ? by : [t]) toggle(k.id);
  };
  return [new Set(there.map((t) => board.chainOf(t))), turn];
}

type Countdown = ReturnType<typeof useCountdown>;

/** What is said of a task after `t` under its title: when it is due, and that `t` is all it waits for, what else it does, but for those
 * `listed` with it, or from when it can be done; of one put aside, that it is. */
export function followMeta(board: Board, t: Task, now: Date, countdown: Countdown, listed: ReadonlySet<TaskId> = new Set()) {
  const unlocks = new Set(board.unlocks(t).map((a) => a.id));
  const waits = (a: Task) => {
    if (unlocks.has(a.id)) return <Fact key="unlock" className="m-unlock">{tr("完成后可做")}</Fact>;
    const others = board.before(a).filter((p) => p.id !== t.id && !listed.has(p.id) && board.holdsUp(p));
    if (others.length) return waitMeta(tr("另需{{tasks}}", { tasks: others.length === 1 ? tr("“{{title}}”", { title: others[0].title }) : tr(" {{count}} 项", { count: others.length }) }));
    return board.notStarted(a) && startMeta(a, now);
  };
  return (a: Task): ReactNode[] => (board.aside(a) ? [asideMeta(board, a)] : [dueMeta(board, a, now, countdown(a)), waits(a)].filter(Boolean));
}

/** The open tasks after `task`, not past a repeating one put aside, the rail going on from its circle in the row above; `off` while tasks are
 * being chosen, which these are not among. */
export function Chain({ task: t, board, now, selected, actions, off }: { task: Task; board: Board; now: Date; selected: TaskId | null; actions: RowActions; off: boolean }) {
  const [all, setAll] = useState(false);
  const wide = useWideWindow();
  const color = useTaskColor();
  const countdown = useCountdown();
  const after = board.order([t, ...board.openAfter(t, goesOn(board))], () => false).slice(1);
  const shown = all ? after : after.slice(0, MOST);
  const chained = new Set(after.map((a) => a.id));
  const metas = shown.map(followMeta(board, t, now, countdown, chained));
  const heights = metas.map((meta) => (meta.length ? NOTED : ITEM) * textScale());
  const top = (i: number) => heights.slice(0, i).reduce((sum, h) => sum + h, 0);
  const mid = (i: number) => top(i) + heights[i] / 2;
  // The task's own row is above; its lines leave from the top, bending within the first item's height.
  const row = (i: number): RailRow =>
    i === 0 ? { top: 0, mid: 0, bottom: 12, clear: 0 } : { top: top(i - 1), mid: mid(i - 1), bottom: top(i), clear: 8 };
  const layout = railLayout([t, ...shown], board, MAX_LANES[wide ? "wide" : "narrow"]);
  const rail = layout ?? { ...plainRail, x: () => plainRail.x };
  return (
    <div className="chain" inert={off} style={{ "--gutter": `${rail.gutter}px` }}>
      <svg className="rail" width={rail.gutter} height={top(shown.length)}>
        {layout ? (
          layout.paths([t, ...shown].map((_, i) => row(i))).map((p) => <path key={p.key} d={p.d} className={p.live ? "live" : undefined} />)
        ) : (
          // Without the lines, still on from the row, ready as all in “接下来” are, to the first, which
          // always follows it directly.
          <path d={`M${plainRail.x} 0 V${mid(0)}`} className="live" />
        )}
        {shown.map((a, i) => (
          <circle key={a.id} cx={rail.x(a)} cy={mid(i)} r={6} {...tint(board.status(a), color(a))} />
        ))}
      </svg>
      {shown.map((a, i) => (
        <button key={a.id} type="button" className={`chain-item ${board.status(a)}${selected === a.id ? " selected" : ""}`} style={{ height: heights[i] }} onClick={() => actions.open(a)}>
          <span className="chain-title">{a.title}</span>
          {metas[i].length > 0 && <span className="task-meta">{metas[i]}</span>}
        </button>
      ))}
      {shown.length < after.length && (
        <button
          type="button"
          className="chain-more"
          onClick={(e) => {
            const list = e.currentTarget.parentElement!;
            flushSync(() => setAll(true));
            // The button is gone: on to the first of those it brought.
            list.querySelectorAll<HTMLElement>(".chain-item")[MOST].focus();
          }}
        >
          {tr("另有 {{count}} 项", { count: after.length - shown.length })}
        </button>
      )}
    </div>
  );
}
