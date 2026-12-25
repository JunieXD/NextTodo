// Archiving a folder and taking it up again (docs/design.md#归档).

import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { Board } from "./board";
import { fromToday } from "./repeat";

/** The changes restoring archived folder `f` `today`, as the `resume` tool makes them: the repeating tasks it put aside go
 * on from today; as they are, in an archived one still. */
export function restoreOps(board: Board, f: FolderId, today: string): Op[] {
  const back: Op = { op: "folder.update", id: f, archived: false };
  if (board.archived(board.parent(f)) !== undefined) return [back];
  return [back, ...board.archivedIn(f).flatMap((t) => (t.paused ? [] : (fromToday(t, today) ?? [])))];
}
