// Archiving a folder and restoring it (docs/ui.md#已归档的文件夹).

import type { FolderId } from "../api/types/FolderId";
import { restoreOps } from "../domain/archive";
import type { Board } from "../domain/board";
import { momentOf } from "../domain/dates";
import { tr } from "../i18n";
import { useCommit, useSession, useUndo } from "../session";
import { useFeedback } from "../ui/feedback";
import { sharer } from "./share";

/** Whether the user may archive folder `f` or restore it, as to rename it: not one others share with them, its owner's to. */
export const mayArchive = (board: Board, f: FolderId) => board.editable(f) && !sharer(board, f);

/** Archives a folder with all in it, or restores it, with the undo. */
export function useArchive() {
  const { store } = useSession();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const now = () => store.getView().board;
  return {
    archive(f: FolderId) {
      const r = commit([{ op: "folder.update", id: f, archived: true }]);
      if (!r) return;
      const [name, count] = [now().folderName(f), now().heldBy(f).length];
      const text = count ? tr("已归档“{{name}}”，别处仍有 {{count}} 项在等其中的事项", { name, count }) : tr("已归档“{{name}}”", { name });
      snack({ text, action: tr("撤销"), onAction: () => undo(r.id) });
    },
    restore(f: FolderId) {
      const r = commit(restoreOps(now(), f, momentOf(new Date())));
      if (r) snack({ text: tr("已恢复“{{name}}”", { name: now().folderName(f) }), action: tr("撤销"), onAction: () => undo(r.id) });
    },
  };
}
