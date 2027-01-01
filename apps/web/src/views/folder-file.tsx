// Saving a folder, or tasks chosen, as a file to hand on, and adding one to the root (docs/design/folder-file.md).

import { type FormEvent, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { v7 as uuidv7 } from "uuid";
import { native, phoneApp } from "../api/http";
import type { Attachment } from "../api/types/Attachment";
import type { Folder } from "../api/types/Folder";
import type { Op } from "../api/types/Op";
import type { Task } from "../api/types/Task";
import { copyFolder, copyName, gatherTasks } from "../domain/copy";
import { lastKey } from "../domain/keys";
import { checkFolderName } from "../domain/text";
import { EXTENSION, type ReadFolder, anew, readFolderFile, writeFolderFile } from "../folder-file";
import { UserError, tr } from "../i18n";
import { shareFile } from "../mobile/files";
import { type Offered, offerFolder, over, take, useOffered } from "../offered-folders";
import { useCommit, useSession, useUndo, useView } from "../session";
import { dropFiles } from "../sync/files";
import { Switch } from "../ui/controls";
import { ConfirmDialog, DialogFrame, forUser, useFeedback } from "../ui/feedback";
import { pick } from "../ui/files";
import { saveFile, sizeLabel } from "./attachments";
import { folderUrl } from "./nav";

/** What `ops`, which make a folder, put in it: `12 个事项、2 个子文件夹`. */
function inside(ops: Op[]): string {
  const count = (kind: Op["op"]) => ops.filter((op) => op.op === kind).length;
  const [tasks, folders, attachments] = [count("task.create"), count("folder.create") - 1, count("attachment.add")];
  const parts = [
    tasks && tr("{{count}} 个事项", { count: tasks }),
    folders && tr("{{count}} 个子文件夹", { count: folders }),
    attachments && tr("{{count}} 个附件", { count: attachments }),
  ];
  return parts.filter(Boolean).join(tr("、")) || tr("没有事项");
}

/** Asks how to save `of`, a folder or tasks chosen, for which it asks a name too, and saves it, or on a phone shares it; `onSaved`
 * once it is. */
export function ExportDialog({ of, onClose, onSaved }: { of: Folder | Task[]; onClose(): void; onSaved?(): void }) {
  const { files } = useSession();
  const { snack } = useFeedback();
  const { board } = useView();
  // As they are now: changed meanwhile, on another device say, or gone.
  const folder = Array.isArray(of) ? undefined : board.folder(of.id);
  const tasks = Array.isArray(of) ? of.flatMap((t) => board.task(t.id) ?? []) : board.within(of.id);
  const gone = Array.isArray(of) ? !tasks.length : !folder;
  const [name, setName] = useState(() => {
    const [first, ...rest] = new Set(tasks.map((t) => t.folder_id));
    return (!rest.length && first && board.folder(first)?.name) || tr("导出的事项");
  });
  const [wrong, setWrong] = useState("");
  const [state, setState] = useState(false);
  const [doing, setDoing] = useState("");
  const [error, setError] = useState("");
  const stop = useRef<AbortController>(null);
  useEffect(() => {
    const c = (stop.current = new AbortController());
    return () => c.abort();
  }, []);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (gone) close();
  }, [gone]);
  const text = useMemo(() => {
    if (!folder) return "";
    const { ops, files } = copyFolder(board, folder.id, null, { id: folder.id, name: folder.name }, { state: false });
    const size = files.reduce((n, [, a]) => n + a.size, 0);
    const what = size ? tr("{{inside}}，共 {{size}}", { inside: inside(ops), size: sizeLabel(size) }) : inside(ops);
    return tr("{{what}}。对方导入后是独立的一份，各自勾选，互不影响。", { what });
  }, [board, folder]);
  if (gone) return null;

  /** An attachment's file, saying which it is where it can't be had. */
  const read = (a: Attachment) =>
    files.blob(a).catch((e: unknown) => {
      throw new UserError(forUser(tr("读取附件“{{name}}”", { name: a.name }), e));
    });
  const save = async (share: boolean) => {
    const checked = checkFolderName(name);
    if (!folder && !checked.ok) return setWrong(checked.error);
    const called = folder ? folder.name : name.trim();
    const copies = folder ? copyFolder(board, folder.id, null, { id: uuidv7(), name: called }, { state }) : gatherTasks(board, tasks, called, state);
    const { signal } = stop.current!;
    // A folder's name may have a backslash, a file's may not; beginning with a dot, the file would be hidden.
    const as = { id: uuidv7(), name: called.replaceAll("\\", "_").replace(/^\./, "_") + EXTENSION, type: "application/octet-stream" };
    setError("");
    setDoing(tr("正在导出"));
    try {
      let n = 0;
      const file = await writeFolderFile(copies, (a) => {
        setDoing(tr("正在读取附件 {{n}}/{{all}}", { n: ++n, all: copies.files.length }));
        return read(a);
      });
      if (signal.aborted) return;
      const said = share ? await shareFile(as, file, signal) : await saveFile(as, file, signal);
      if (signal.aborted) return;
      // Cancelled; a browser says nothing of what it has taken.
      if (!share && !said && native) return setDoing("");
      if (said) snack(said);
      onClose();
      onSaved?.();
    } catch (e) {
      if (signal.aborted) return;
      setDoing("");
      setError(forUser(tr("导出"), e));
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(false);
  };
  const count = tasks.filter((t) => t.done_at !== null || t.paused).length;
  return (
    <DialogFrame title={folder ? tr("导出“{{name}}”", { name: folder.name }) : tr("导出 {{count}} 项", { count: tasks.length })} close={onClose}>
      <form onSubmit={submit}>
        {folder ? (
          <p>{text}</p>
        ) : (
          <label className={`field${wrong ? " error" : ""}`}>
            {tr("名称")}
            <input autoFocus value={name} onChange={(e) => (setName(e.target.value), setWrong(""))} />
            <span className={`hint${wrong ? " error-text" : ""}`}>{wrong || tr("对方导入后，这几项在以此命名的文件夹中")}</span>
          </label>
        )}
        {count > 0 && (
          <div className="group">
            <Switch
              label={tr("保留完成状态")}
              sub={tasks.some((t) => t.paused) ? tr("关闭时，已完成、已暂停的 {{count}} 项恢复为待办", { count }) : tr("关闭时，已完成的 {{count}} 项恢复为待办", { count })}
              on={state}
              disabled={!!doing}
              onChange={setState}
            />
          </div>
        )}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : (
          doing && <p role="status">{doing}</p>
        )}
        <div className="dialog-actions">
          <button type="button" className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="text-btn" disabled={!!doing}>
            {tr("存为文件")}
          </button>
          {phoneApp && (
            <button type="button" className="text-btn" disabled={!!doing} onClick={() => void save(true)}>
              {tr("分享", { context: "button" })}
            </button>
          )}
        </div>
      </form>
    </DialogFrame>
  );
}

/** Asks for a folder's file to import: for a menu. */
export function usePickFolderFile() {
  // The phones' choosers know types of files, not this name: all of them there.
  const accept = phoneApp || matchMedia("(pointer: coarse)").matches ? "" : EXTENSION;
  return async () => {
    const file = await pick(accept);
    if (file) offerFolder({ name: file.name, read: () => Promise.resolve(file) });
  };
}

/** Adds a folder read to the root, opening its page, or says why it can't: false when the session ends before. */
function useImportFolder() {
  const { user, store, files } = useSession();
  const { snack } = useFeedback();
  const commit = useCommit();
  const undo = useUndo();
  const [, navigate] = useLocation();
  return async (folder: ReadFolder) => {
    const made = anew(folder, Date.now())!;
    const drop = () => void dropFiles(user.id, made.attachments.map(([op]) => op.id));
    try {
      // First, for it to be all here or not at all.
      for (const [op, blob] of made.attachments) await files.keep(op.id, blob);
    } catch (e) {
      drop();
      if (files.stopped) return false;
      snack(forUser(tr("导入文件夹"), e));
      return true;
    }
    // Signed out meanwhile: what was kept goes with the rest.
    if (files.stopped) return false;
    // Its name and place as the root is by now: keeping files takes a while.
    const { board } = store.getView();
    const name = copyName(folder.name, (n) => board.taken(null, n));
    const sort_key = lastKey(board.subfolders(null).map((f) => f.sort_key));
    const r = commit(made.ops.map((op) => (op.op === "folder.create" && op.id === made.root ? { ...op, name, sort_key } : op)));
    if (!r) {
      drop();
      return true;
    }
    // Each a change of its own, as files added to a task are: the others, and the folder, don't wait for one that is slow to go up,
    // nor fail with it.
    for (const [op] of made.attachments) commit([op]);
    navigate(folderUrl(made.root));
    snack({ text: name === folder.name ? tr("已导入“{{name}}”", { name }) : tr("已导入为“{{name}}”", { name }), action: tr("撤销"), onAction: () => undo(r.id) });
    return true;
  };
}

/** Asks about the folders' files given to the page, one after another, each until the user has answered: locked or signed out before, it
 * asks again after. Not while the app was just opened from `outside` for something else. */
export function OfferedFolders({ outside }: { outside: boolean }) {
  const offered = useOffered();
  return offered && !outside && <Offer offered={offered} />;
}

/** Asks whether to add the folder in the file `offered` to the root. */
function Offer({ offered }: { offered: Offered }) {
  const { board } = useView();
  const { snack } = useFeedback();
  const importFolder = useImportFolder();
  const [read, setRead] = useState<{ of: Offered; folder: ReadFolder }>();
  const failed = useEffectEvent((e: unknown) => {
    over(offered);
    const problem = forUser(tr("导入文件夹"), e);
    snack(offered.name ? tr("“{{title}}”：{{problem}}", { title: offered.name, problem }) : problem);
  });
  useEffect(() => {
    let gone = false;
    offered
      .read()
      .then(readFolderFile)
      .then(
        (folder) => gone || setRead({ of: offered, folder }),
        (e: unknown) => gone || failed(e),
      );
    return () => void (gone = true);
  }, [offered]);
  if (read?.of !== offered) return null;
  const { folder } = read;
  const what = { inside: inside(folder.ops), root: board.folderName(null) };
  const done = folder.ops.filter((op) => op.op === "task.create" && op.done).length;
  const paused = folder.ops.filter((op) => op.op === "task.update").length;
  const states = [done && tr("{{count}} 项已完成", { count: done }), paused && tr("{{count}} 项已暂停", { count: paused })].filter(Boolean).join(tr("、"));
  const body = states
    ? tr("{{inside}}，加入“{{root}}”，其中 {{states}}。导入后可撤销。", { ...what, states })
    : folder.ops.some((op) => op.op === "task.create")
      ? tr("{{inside}}，加入“{{root}}”，均为待办。导入后可撤销。", what)
      : tr("{{inside}}，加入“{{root}}”。导入后可撤销。", what);
  const close = (ok: boolean) => void (ok ? take(offered, () => importFolder(folder)) : over(offered));
  return <ConfirmDialog title={tr("导入“{{name}}”？", { name: folder.name })} body={body} ok={tr("导入")} close={close} />;
}
