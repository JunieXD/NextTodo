// Panels for choosing: a folder or several, a task to link.

import { Check } from "lucide-react";
import { type CSSProperties, useId, useLayoutEffect, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { FolderId } from "../api/types/FolderId";
import type { Task } from "../api/types/Task";
import type { Board, FolderPicks } from "../domain/board";
import { isoDate } from "../domain/dates";
import { lastKey } from "../domain/keys";
import { find, numbers, searching as looksFor } from "../domain/search";
import { checkFolderName, checkTitle } from "../domain/text";
import { folderTick, tickFolder } from "../next-filter";
import { useCommit, useView } from "../session";
import { Action, CheckRow } from "../ui/controls";
import { Modal } from "../ui/feedback";
import { Batches } from "../ui/batches";
import { RowFold } from "../ui/fold";
import { Hits } from "../ui/hits";
import { Back, Icon, Onward, Plus, Search } from "../ui/icons";
import { tint } from "../ui/tint";
import { Crumbs } from "./crumbs";
import { Calendar } from "./day-time";
import { FolderGlyph, besideGlyph, useTaskColor } from "./folder-look";
import { FolderName } from "./share";
import { tr } from "../i18n";

/** A row `depth` folders in (styles/sheets.css). */
const stepIn = (depth: number): CSSProperties => ({ "--in": `${depth * 16}px` });

/** Picks a folder or the root, checking `current`: to add to, the one picked so far; to move to, where
 * what is moved is now, which cannot be picked, nor can where `exclude`, a folder moved, may not go; for
 * a note for AI organizing, any; for a plugin, any but the root. The folders others share with the user
 * follow, apart. With `top`, that folder and those in it alone. To add or to move to, one may be made there, and is picked. */
export function FolderPicker(p: PickerProps & { onPick(f: FolderId | null): void; onClose(): void }) {
  const [making, setMaking] = useState(false);
  const { mode, onPick, onClose } = p;
  if (making) return <NewFolder top={p.top} exclude={p.exclude} onMade={(f) => (onPick(f), onClose())} onBack={() => setMaking(false)} onClose={onClose} />;
  return (
    <Modal
      title={{ add: tr("添加到"), move: tr("移动到"), note: tr("选择文件夹"), plugin: tr("选择文件夹") }[mode]}
      onClose={onClose}
      footer={
        (mode === "add" || mode === "move") && (
          <button type="button" className="text-btn apart with-icon" onClick={() => setMaking(true)}>
            <Icon of={Plus} size={18} />
            {tr("新建文件夹")}
          </button>
        )
      }
    >
      <FolderRows {...p} onPick={(f) => (onPick(f), onClose())} />
    </Modal>
  );
}

/** Makes a folder by the name given, at the root or `top` unless another place is picked, not where `exclude` can't go, and hands it on. */
function NewFolder({ top, exclude, onMade, onBack, onClose }: Pick<PickerProps, "top" | "exclude"> & { onMade(f: FolderId): void; onBack(): void; onClose(): void }) {
  const { board } = useView();
  const commit = useCommit();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [place, setPlace] = useState<FolderId | null>(top ?? null);
  const [placing, setPlacing] = useState(false);
  // One gone meanwhile, or no longer the user's to change, elsewhere.
  const parent = board.known(place) && board.editable(place) ? place : (top ?? null);
  const form = useId();
  const field = useRef<HTMLInputElement>(null);
  if (placing)
    return (
      <Modal title={tr("放在哪里")} onClose={onClose} onBack={() => setPlacing(false)}>
        <FolderRows mode="add" current={parent} top={top} exclude={exclude} onPick={(f) => (setPlace(f), setPlacing(false))} />
      </Modal>
    );
  const make = (e: React.FormEvent) => {
    e.preventDefault();
    const c = checkFolderName(name);
    if (!c.ok) return setError(c.error);
    const id = uuidv7();
    const sort_key = lastKey(board.subfolders(parent).map((f) => f.sort_key));
    if (commit([{ op: "folder.create", id, name: c.value, sort_key, ...(parent && { parent_id: parent }) }])) onMade(id);
  };
  return (
    <Modal
      title={tr("新建文件夹")}
      focus={field}
      onClose={onClose}
      onBack={onBack}
      footer={
        <>
          {error && <p className="form-error">{error}</p>}
          <button type="button" className="text-btn" onClick={onBack}>
            {tr("取消")}
          </button>
          <button className="filled-btn" form={form}>
            {tr("新建")}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={make}>
        <label className="field">
          <span>{tr("名称")}</span>
          <input ref={field} value={name} onChange={(e) => (setName(e.target.value), setError(""))} />
        </label>
      </form>
      <div className="group">
        <Action label={tr("放在")} value={board.folderName(parent)} onClick={() => setPlacing(true)} />
      </div>
    </Modal>
  );
}

interface PickerProps {
  mode: "add" | "move" | "note" | "plugin";
  current?: FolderId | null;
  exclude?: FolderId;
  top?: FolderId;
  /** For a plugin limited to some folders, those it reads. */
  only?: (f: FolderId) => boolean;
}

/** The folders a `FolderPicker` lists. */
function FolderRows({
  mode,
  current,
  exclude,
  top,
  only,
  onPick,
}: PickerProps & { onPick(f: FolderId | null): void }) {
  const { board } = useView();
  const depth = (f: FolderId | null) => Math.max(0, board.depth(f) - (top ? board.depth(top) : 1));
  const row = (f: FolderId | null) => {
    const disabled = (mode === "move" && f === current) || (exclude !== undefined && !board.canMove(exclude, f));
    return (
      <button key={f ?? "root"} className="row" style={stepIn(depth(f))} disabled={disabled} onClick={() => onPick(f)}>
        <div className="row-inner">
          <FolderGlyph board={board} id={f} size={22} />
          <span className="folder-main">
            <span>
              <FolderName board={board} id={f} />
            </span>
          </span>
          {current === f && (
            <span className="text-primary">
              <Icon of={Check} />
            </span>
          )}
        </div>
      </button>
    );
  };
  // Those it can be put in: not where the user can only view (docs/ui/sharing.md); for a plugin, any but
  // the root.
  const tree = board.folderTree().filter((f) => (mode === "plugin" ? f !== null && (!only || only(f)) : board.editable(f)) && (!top || board.inSubtree(f, top)));
  const theirs = top ? [] : tree.filter((f) => board.ownerOf(f) !== board.me);
  return (
    <>
      <div className="group picker">{tree.filter((f) => !theirs.includes(f)).map(row)}</div>
      {theirs.length > 0 && (
        <>
          <h2 className="group-title">{tr("共享给我")}</h2>
          <div className="group picker">{theirs.map(row)}</div>
        </>
      )}
    </>
  );
}

/** The user's own folders, the root first, and those others share with them, each in the folder list's
 * order. */
export function folderGroups(board: Board): { mine: (FolderId | null)[]; theirs: FolderId[] } {
  const tree = board.folderTree();
  return { mine: tree.filter((f) => board.ownerOf(f) === board.me), theirs: tree.filter((f): f is FolderId => f !== null && board.ownerOf(f) !== board.me) };
}

/** Ticks folders in a panel of its own, as `FolderCheckRows`; those others share with the user follow,
 * apart. */
export function FolderChecks({ title, picks, onChange, onClose }: { title: string; picks: FolderPicks; onChange(to: FolderPicks): void; onClose(): void }) {
  const { board } = useView();
  const { mine, theirs } = folderGroups(board);
  return (
    <Modal title={title} onClose={onClose}>
      <FolderCheckRows folders={mine} picks={picks} onChange={onChange} />
      {theirs.length > 0 && (
        <>
          <h2 className="group-title">{tr("共享给我")}</h2>
          <FolderCheckRows folders={theirs} picks={picks} onChange={onChange} />
        </>
      )}
    </Modal>
  );
}

/** Ticks `folders`, each with the folders inside it, all, some or none, the root being all of them: a box
 * with none or some ticks all, one with all ticks none. With `only`, a folder's name picks it alone
 * (docs/ui/next.md#接下来的筛选). */
export function FolderCheckRows({ folders, picks, only = false, onChange }: { folders: (FolderId | null)[]; picks: FolderPicks; only?: boolean; onChange(to: FolderPicks): void }) {
  const { board } = useView();
  const alone = (f: FolderId | null) => picks.folders.length === 1 && picks.folders[0] === f && !picks.except_folders.length;
  const row = (f: FolderId | null) => {
    const ticked = folderTick(board, picks, f);
    return (
      <CheckRow
        key={f ?? "root"}
        ticked={ticked}
        onTick={() => onChange(tickFolder(board, picks, f, ticked !== true))}
        only={only ? { on: alone(f), pick: () => onChange({ folders: [alone(f) ? null : f], except_folders: [] }) } : undefined}
        name={board.folderName(f)}
        style={stepIn(Math.max(0, board.depth(f) - 1))}
      >
        <FolderGlyph board={board} id={f} size={22} />
        <span className="folder-main">
          <span>
            <FolderName board={board} id={f} />
          </span>
        </span>
      </CheckRow>
    );
  };
  return <div className="group picker">{folders.map(row)}</div>;
}

/** Picks a task to come before (`pred`) or after (`succ`) `task`, of those it can be linked to, in the
 * same place (docs/design.md#依赖), finished ones too, to tie a task to how it came about: folder by
 * folder, finished ones last, as the folders page has them, starting in the
 * task's own and up to the shared folder it is in, if any; or by searching them all. Tasks that would
 * close a loop are shown but cannot be picked. One not there yet is created from the search, in the
 * folder the panel is at. */
export function TaskPicker({
  link,
  only,
  onPick,
  onClose,
}: {
  /** The task to link to, which way, and how to make one not there yet; without, for a plugin, any task. */
  link?: { task: Task; dir: "pred" | "succ"; onCreate(title: string, folder: FolderId | null): void };
  /** For a plugin limited to some folders, the tasks it reads. */
  only?: (t: Task) => boolean;
  onPick(t: Task): void;
  onClose(): void;
}) {
  const { board } = useView();
  const [query, setQuery] = useState("");
  // `move`: the last step, into a subfolder or up, whose way the folder's page slides in; `ended`: the finished ones
  // of the folder are shown.
  const [nav, setNav] = useState<{ folder: FolderId | null; move?: "forth" | "back"; ended?: boolean }>({ folder: link?.task.folder_id ?? null });
  const top = link ? (board.sharedRoot(link.task.folder_id) ?? null) : null;
  // Deleted meanwhile, on another device say, out of the task's shared folder, the task moved, or out of the
  // folder tree, as a plugin's the task is in may be: from the top.
  // Nor an archived one, but the one the task is in.
  const near = (f: FolderId | null) => board.known(f) && [undefined, link && board.archived(link.task.folder_id)].includes(board.archived(f));
  const at = near(nav.folder) && (!link || (board.sharedRoot(nav.folder) ?? null) === top) ? nav.folder : top;
  // One not there yet is made in the folder shown: not in an archived one, which takes nothing more.
  const makes = link && board.archived(at) === undefined;
  const go = (folder: FolderId | null, move: "forth" | "back") => setNav({ folder, move });
  const field = useRef<HTMLLabelElement>(null);
  const color = useTaskColor();
  const searching = query.trim() !== "";
  // Another folder, or back at the root as this one went, and the results or the folder again, from
  // the top: of the modal's body, which scrolls, and nothing around it, the panel still sliding in.
  useLayoutEffect(() => {
    field.current!.parentElement!.scrollTo(0, 0);
  }, [at, searching]);
  const linked = new Set(link ? [link.task.id, ...(link.dir === "pred" ? board.before(link.task) : board.after(link.task)).map((t) => t.id)] : []);
  const choice = (t: Task) => near(t.folder_id) && (!link || (!linked.has(t.id) && board.together(t, link.task))) && (!only || only(t));
  const choices = board.snapshot.tasks.filter(choice);
  const open = (tasks: Task[]) => tasks.filter((t) => t.done_at === null);
  const row = (t: Task, path: boolean) => {
    const loop = link && (link.dir === "pred" ? board.chain(link.task.id, t.id) : board.chain(t.id, link.task.id));
    const label = path && numbers(looksFor(query), board.label(t)) !== null && board.label(t);
    const note = loop ? tr("添加后将形成循环") : path && [label, board.place(t.folder_id)].filter(Boolean).join(" · ");
    const status = board.status(t);
    return (
      <button key={t.id} className={`row dep ${status}`} disabled={!!loop} onClick={() => (onPick(t), onClose())}>
        <div className="row-inner">
          <span {...tint(`dot ${status}`, color(t))} />
          <span className="dep-main">
            <span className="dep-title">{path ? <Hits q={looksFor(query)} text={t.title} read /> : t.title}</span>
            {note && <span className="dep-path">{note}</span>}
          </span>
        </div>
      </button>
    );
  };

  let list;
  if (searching) {
    const found = find(board, looksFor(query), choices).slice(0, 100);
    const title = link ? checkTitle(query) : null;
    list = (
      <>
        {((makes && title?.ok) || found.length > 0) && (
          <div className="group picker">
            {makes && title?.ok && (
              <button className="row dep add-row" onClick={() => (link.onCreate(title.value, at), onClose())}>
                <div className="row-inner">
                  <Icon of={Plus} />
                  <span className="dep-main">
                    <span className="dep-title">{tr("新建“{{value}}”", { value: title.value })}</span>
                    <span className="dep-path">{tr("放在{{v1}}", { v1: board.place(at) })}</span>
                  </span>
                </div>
              </button>
            )}
            {found.map((t) => row(t, true))}
          </div>
        )}
        {!found.length && <p className="empty">{tr("未找到包含“{{v1}}”的事项。", { v1: query.trim() })}</p>}
      </>
    );
  } else {
    // Only the folders with something to pick, at any depth.
    // At the root, the folders others share with the user too.
    const subs = [...board.subfolders(at), ...(at === null ? board.sharedWithMe() : [])]
      .map((f) => ({ f, inside: choices.filter((t) => board.inSubtree(t.folder_id, f.id)) }))
      .filter(({ inside }) => inside.length > 0);
    const here = board.tasksIn(at).filter(choice);
    const ended = here.filter((t) => t.done_at !== null);
    list = (
      // Gone back to the root by itself, it doesn't slide in: that answers no step of the user's.
      <div key={at ?? "root"} className={at === nav.folder && nav.move ? `page-${nav.move}` : undefined}>
        <h2 className="group-title">
          <span>
            <Crumbs board={board} folder={at} from={top} here go={(to) => go(to, "back")} />
          </span>
        </h2>
        <div className="group picker">
          {at !== null && at !== top && (
            <button className="row" onClick={() => go(board.parent(at), "back")}>
              <div className="row-inner">
                <Icon of={Back} />
                <span className="folder-main">{tr("上一级")}</span>
              </div>
            </button>
          )}
          {subs.map(({ f, inside }) => (
            <button key={f.id} className="row" onClick={() => go(f.id, "forth")}>
              <div className="row-inner">
                <FolderGlyph board={board} id={f.id} size={22} />
                <span className="folder-main">
                  <span>{besideGlyph(board, f.id)}</span>
                  <span className="folder-sub">{open(inside).length ? tr("{{count}} 项可选", { count: open(inside).length }) : tr("已完成 {{count}} 项", { count: inside.length })}</span>
                </span>
                <Onward />
              </div>
            </button>
          ))}
          <Batches>{open(here).map((t) => row(t, false))}</Batches>
          {ended.length > 0 && (
            <RowFold label={tr("已完成 {{count}} 项", { count: ended.length })} open={!!nav.ended} onToggle={() => setNav({ folder: at, ended: !nav.ended })}>
              <Batches>{ended.map((t) => row(t, false))}</Batches>
            </RowFold>
          )}
        </div>
        {subs.length + here.length === 0 && (
          <p className="empty">
            {makes
              ? tr("{{v1}}可在上方输入标题新建。", { v1: at === top ? tr("暂无可选的事项。") : tr("此处暂无可选的事项。") })
              : at === top
                ? tr("暂无可选的事项。")
                : tr("此处暂无可选的事项。")}
          </p>
        )}
      </div>
    );
  }
  return (
    <Modal title={link ? (link.dir === "pred" ? tr("添加前置") : tr("添加后续")) : tr("选择事项")} onClose={onClose}>
      {link && (
        <p className="group-note">
          {link.dir === "pred" ? tr("所选事项完成后，才能开始“{{title}}”", { title: link.task.title }) : tr("“{{title}}”完成后，才能开始所选事项", { title: link.task.title })}
        </p>
      )}
      <label className="search" ref={field}>
        <Icon of={Search} size={18} />
        {/* Back from the results, the folder's page shows again without sliding in. */}
        <input value={query} onChange={(e) => (setQuery(e.target.value), setNav({ folder: at }))} placeholder={makes ? tr("搜索或新建") : tr("搜索")} autoComplete="off" />
      </label>
      {list}
    </Modal>
  );
}

/** Picks a day on a month's calendar, from `value`, or today. */
export function DatePicker({ title = tr("选择日期"), value, onPick, onClose }: { title?: string; value?: string; onPick(date: string): void; onClose(): void }) {
  const [date, setDate] = useState(() => value ?? isoDate(new Date()));
  return (
    <Modal title={title} onClose={onClose}>
      <Calendar value={date} onChange={setDate} onPicked={onPick} />
    </Modal>
  );
}
