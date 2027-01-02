// Archiving a folder and taking it up again (docs/design.md#归档).

import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { Board } from "./board";
import type { Moment } from "./dates";
import { fromToday } from "./repeat";

/** The changes restoring archived folder `f` `now`, as the `resume` tool makes them: the repeating tasks it put aside go
 * on from today; as they are, in an archived one still. */
export function restoreOps(board: Board, f: FolderId, now: Moment): Op[] {
  const back: Op = { op: "folder.update", id: f, archived: false };
  if (board.archived(board.parent(f)) !== undefined) return [back];
  return [back, ...board.archivedIn(f).flatMap((t) => (t.paused ? [] : (fromToday(t, now) ?? [])))];
}

/** Whether `ops` put something more into a folder archived by then, or have AI do so: one of them may take it up again first, or make a
 * folder in it. */
export function fillsArchive(board: Board, ops: Op[]): boolean {
  const parents = new Map<FolderId, FolderId | null>();
  const states = new Map<FolderId, boolean>();
  const archived = (f: FolderId | null | undefined): boolean => !!f && ((states.get(f) ?? !!board.folder(f)?.archived_at) || archived(parents.has(f) ? parents.get(f) : board.folder(f)?.parent_id));
  return ops.some((op) => {
    if (op.op === "task.create") return archived(op.folder_id);
    if (op.op === "task.update") return op.folder_id !== undefined && op.folder_id !== board.task(op.id)?.folder_id && archived(op.folder_id);
    if (op.op === "ai_job.create") return archived(op.folder_id);
    if (op.op === "ai_job.retry") return archived(op.folder_id === undefined ? board.snapshot.ai_jobs.find((j) => j.id === op.id)?.folder_id : op.folder_id);
    if (op.op !== "folder.create" && op.op !== "folder.update") return false;
    if (op.op === "folder.update" && op.archived !== undefined) states.set(op.id, op.archived);
    const into = op.parent_id !== undefined && op.parent_id !== board.folder(op.id)?.parent_id && archived(op.parent_id);
    if (op.parent_id !== undefined) parents.set(op.id, op.parent_id);
    return into;
  });
}
