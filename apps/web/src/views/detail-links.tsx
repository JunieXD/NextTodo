// What a task waits for and what waits for it, in its details and on the new task page (docs/ui.md#详情), and the row adding
// more of them.

import { useState } from "react";
import type { Task } from "../api/types/Task";
import type { Board } from "../domain/board";
import { useCountdown } from "../session";
import { Tip } from "../ui/feedback";
import { Icon, Plus, X } from "../ui/icons";
import { tint } from "../ui/tint";
import { tr } from "../i18n";
import { AddFiles } from "./attachments";
import { dueNote, followNote } from "./chain";
import { asideLabel } from "./rows";
import { useTaskColor } from "./folder-look";

/** How many still open are listed before 全部 N 项. */
const MOST = 3;

/** The prerequisites of `task` (`pred`), over its title, or its follow-ups (`succ`), under its head: on a rail with its
 * check, as in the lists. Those still open, the ones that can be done first, up to `MOST`; one ended is listed too, more
 * are only counted, till all are asked for. */
export function Links({ dir, task, list, board, now, onOpen, onRemove }: {
  dir: "pred" | "succ";
  task: Task;
  list: Task[];
  board: Board;
  now: Date;
  onOpen?: (t: Task) => void;
  onRemove?: (t: Task) => void;
}) {
  const [all, setAll] = useState(false);
  const color = useTaskColor();
  const countdown = useCountdown();
  if (!list.length) return null;
  const pred = dir === "pred";
  const ended = list.filter((o) => o.done_at !== null);
  const ready = (o: Task) => board.status(o) === "ready";
  const open = [...list.filter(ready), ...list.filter((o) => o.done_at === null && !ready(o))];
  const some = [ended.length > 1 ? [] : ended, open.slice(0, MOST)];
  const parts = all ? [ended, open] : some;
  const shown = (pred ? parts : [...parts].reverse()).flat();
  const folds = some.flat().length < list.length;
  const follows = followNote(board, task, now, countdown);
  const note = (o: Task) => {
    if (o.done_at !== null) return null;
    if (!pred) return follows(o);
    if (board.aside(o)) return <span className="chain-note">{asideLabel(board, o)}</span>;
    if (o.due) return dueNote(board, o, now, countdown);
    const waits = board.waitingOn(o);
    return waits > 0 ? <span className="chain-note">{tr("等 {{count}} 项", { count: waits })}</span> : null;
  };
  const live = pred ? shown.some(ready) : ready(task);
  return (
    <div className={`d-links ${dir}${live ? " live" : ""}`} role="group" aria-label={pred ? tr("前置") : tr("后续")}>
      <p className="d-links-head">
        {pred ? tr("前置") : tr("后续")}
        {!all && ended.length > 1 && <span>{tr("已完成 {{count}} 项", { count: ended.length })}</span>}
        {folds && (
          <button type="button" className="text-btn" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? tr("收起") : tr("全部 {{count}} 项", { count: list.length })}
          </button>
        )}
      </p>
      {shown.map((o) => {
        const status = board.status(o);
        const body = (
          <>
            <span className="dep-title">{o.title}</span>
            {o.folder_id !== task.folder_id && <span className="dep-path">{board.place(o.folder_id)}</span>}
          </>
        );
        return (
          <div key={o.id} className={`d-link dep ${status}`}>
            <span className="d-link-dot">
              <span {...tint(`dot ${status}`, color(o))} />
            </span>
            {onOpen ? (
              <button type="button" className="dep-main" onClick={() => onOpen(o)}>
                {body}
              </button>
            ) : (
              <span className="dep-main">{body}</span>
            )}
            {note(o)}
            {onRemove && (
              <Tip label={tr("移除此依赖")}>
                <button type="button" className="icon-btn sm" onClick={() => onRemove(o)}>
                  <Icon of={X} size={16} />
                </button>
              </Tip>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Adds a task to those before it or after it, or files, from one row under its description (docs/ui.md#详情). */
export function Adders({ before, after, files }: { before(): void; after?: () => void; files: Parameters<typeof AddFiles>[0] }) {
  const add = (text: string, label: string, onClick: () => void) => (
    <Tip label={label}>
      <button type="button" className="row add-row" onClick={onClick}>
        <div className="row-inner">
          <Icon of={Plus} />
          {text}
        </div>
      </button>
    </Tip>
  );
  return (
    <div className="group adders">
      {add(tr("前置", { context: "add" }), tr("添加前置"), before)}
      {after && add(tr("后续", { context: "add" }), tr("添加后续"), after)}
      <AddFiles {...files} />
    </div>
  );
}
