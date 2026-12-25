// The archived folders (docs/ui.md#已归档的文件夹): their list, folded away, and the note on the page of one.

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { FolderId } from "../api/types/FolderId";
import { tr } from "../i18n";
import { useKeptOn } from "../kept";
import { useView } from "../session";
import { Fold, FoldTitle } from "../ui/fold";
import { Icon } from "../ui/icons";
import { mayArchive, useArchive } from "./archive";
import { folderUrl } from "./nav";
import { FolderRow } from "./rows";

/** Whether the list of archived folders is unfolded, kept on this device: folded till it is. */
const useArchiveOpen = (user: string) => useKeptOn(`nexttodo.archiveOpen:${user}`);

/** The archived folders at the end of a phone's list of folders; `go` opens the page of one. */
export function ArchivedFolders({ go }: { go(to: string): void }) {
  const { board } = useView();
  const [open, setOpen] = useArchiveOpen(board.me);
  const folders = board.archive();
  if (!folders.length) return null;
  return (
    <>
      <FoldTitle label={tr("已归档")} open={open} count={tr("{{count}} 个", { count: folders.length, context: "folders" })} onToggle={() => setOpen(!open)} />
      <Fold open={open}>
        <div className="group">
          {folders.map((f) => (
            <FolderRow key={f.id} folder={f} board={board} listed="archive" onOpen={() => go(folderUrl(f.id))} />
          ))}
        </div>
      </Fold>
    </>
  );
}

/** The archived folders at the end of the sidebar's tree, `item` drawing one. */
export function ArchivedTree({ item }: { item(f: FolderId): ReactNode }) {
  const { board } = useView();
  const [open, setOpen] = useArchiveOpen(board.me);
  const folders = board.archive();
  if (!folders.length) return null;
  return (
    <>
      <div className="sb-label">
        <button className="fold-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tr("已归档")}
          <span className="chev">
            <Icon of={ChevronDown} size={16} />
          </span>
        </button>
      </div>
      <Fold open={open}>{folders.map((f) => item(f.id))}</Fold>
    </>
  );
}

/** Says on folder `folder`'s page that it is archived, itself or with one it is in, and restores that. */
export function ArchivedNote({ folder }: { folder: FolderId }) {
  const { board } = useView();
  const { restore } = useArchive();
  const at = board.archived(folder);
  if (!at) return null;
  return (
    <div className="tip-card archived">
      <p>
        {at === folder
          ? tr("已归档：不提醒，不在“接下来”和日历中")
          : tr("已随“{{name}}”归档：不提醒，不在“接下来”和日历中", { name: board.folderName(at) })}
      </p>
      {mayArchive(board, at) && (
        <button className="text-btn" onClick={() => restore(at)}>
          {at === folder ? tr("恢复", { context: "archive" }) : tr("恢复“{{name}}”", { name: board.folderName(at) })}
        </button>
      )}
    </div>
  );
}
