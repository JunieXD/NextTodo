// A folder as a file, to hand on or take to another account (docs/design/folder-file.md#文件格式): a tar, first in it
// `folder.json`, what makes the folder, then its attachments' files. Made and read here, offline too; the server has its own for the
// command line (crates/server/src/folder_file.rs). Both are checked against fixtures/folder-file.json.

import { v7 as uuidv7 } from "uuid";
import type { Attachment } from "./api/types/Attachment";
import type { AttachmentId } from "./api/types/AttachmentId";
import type { FolderFile } from "./api/types/FolderFile";
import type { FolderId } from "./api/types/FolderId";
import type { Op } from "./api/types/Op";
import type { TaskId } from "./api/types/TaskId";
import { MAX_FILE_SIZE } from "./attach";
import { MAX_OPS } from "./domain/apply";
import type { Copies } from "./domain/copy";
import { UserError, tr } from "./i18n";
import { readOpsOf } from "./plugins/ops";
import { readTar, writeTar } from "./tar";

/** How the files are written now, and the newest read: `FOLDER_FORMAT` in crates/core/src/folder_file.rs. */
const FORMAT = 1;
const JSON_NAME = "folder.json";
/** The most `folder.json` may take, as much as a change may: `MAX_FOLDER_JSON` there. */
const MAX_JSON = 8 * 1024 * 1024;
/** What the files' names end with, after the folder's name. */
export const EXTENSION = ".nexttodo";

/** Whether `f` says it is a folder's file, by its name. */
export const isFolderFile = (f: File) => f.name.toLowerCase().endsWith(EXTENSION);

const tooMuch = () => tr("内容过多，一次最多导出 {{MAX_OPS}} 项（文件夹、事项、依赖和附件合计；保留完成状态时，已暂停、已放弃的各计两项）", { MAX_OPS });

/** The file of `copies`, with each attachment's file as `read` has it. Throws what to tell the user. */
export async function writeFolderFile({ ops, files }: Copies, read: (a: Attachment) => Promise<Blob>): Promise<Blob> {
  const json = new Blob([JSON.stringify({ format: FORMAT, ops } satisfies FolderFile)]);
  if (ops.length > MAX_OPS || json.size > MAX_JSON) throw new UserError(tooMuch());
  const entries: [string, Blob][] = [[JSON_NAME, json]];
  for (const [id, a] of files) entries.push([`files/${id}`, await read(a)]);
  return writeTar(entries);
}

/** A folder read from its file: what makes it, and its attachments' files, by their ids in it. */
export interface ReadFolder {
  name: string;
  ops: Op[];
  files: Map<AttachmentId, Blob>;
}

/** The operations a file may have. */
const MAKING: Set<string> = new Set<Op["op"]>(["folder.create", "task.create", "task.drop", "task.update", "dep.add", "attachment.add"]);

/** The folder in `file`, checked whole. Throws what to tell the user. */
export async function readFolderFile(file: Blob): Promise<ReadFolder> {
  const damaged = new UserError(tr("文件已损坏，或不是 NextTodo 导出的文件夹"));
  const [first, ...rest] = (await readTar(file)) ?? [];
  if (first?.[0] !== JSON_NAME || first[1].size > MAX_JSON) throw damaged;
  let json: { format?: unknown; ops?: unknown };
  try {
    json = JSON.parse(await first[1].text());
  } catch {
    throw damaged;
  }
  if (typeof json.format !== "number") throw damaged;
  if (json.format > FORMAT) throw new UserError(tr("该文件来自更新版本的 NextTodo，请先更新"));
  const read = await readOpsOf(json.ops, MAKING);
  // What a later version has in it, this one doesn't know.
  if (!read.ok) throw new UserError(tr("文件已损坏，或来自更新版本的 NextTodo，请更新后重试"));
  const { ops } = read;
  const files = new Map<AttachmentId, Blob>();
  for (const op of ops) {
    if (op.op !== "attachment.add") continue;
    const [name, blob] = rest[files.size] ?? [];
    if (name !== `files/${op.id}` || blob?.size !== op.size || !op.size || op.size > MAX_FILE_SIZE) throw damaged;
    files.set(op.id, blob);
  }
  const [root] = ops;
  if (files.size !== rest.length || root?.op !== "folder.create" || !anew({ name: root.name, ops, files }, 0)) throw damaged;
  return { name: root.name, ops, files };
}

/** What makes a folder read again at the root, everything by a new id: the folders, tasks and dependencies; and the attachments to add to
 * them, each with its file. What was done later than `now`, by the clock where it was, is done now. Null when it isn't what makes a
 * folder: it refers to what isn't in it, say. As `FolderFile::anew` in crates/core/src/folder_file.rs. */
export function anew(
  { ops, files }: ReadFolder,
  now: number,
): { root: FolderId; ops: Op[]; attachments: [Extract<Op, { op: "attachment.add" }>, Blob][] } | null {
  const renewed = new Map([...files.keys()].map((id): [AttachmentId, AttachmentId] => [id, uuidv7()]));
  const folders = new Map<FolderId, FolderId>();
  const tasks = new Map<TaskId, TaskId>();
  /** A new id for `old`, kept in `ids`; none when it has one already. */
  const renew = (ids: Map<string, string>, old: string) => {
    if (ids.has(old)) return null;
    const id = uuidv7();
    ids.set(old, id);
    return id;
  };
  const made: Op[] = [];
  const attachments: [Extract<Op, { op: "attachment.add" }>, Blob][] = [];
  for (const op of ops) {
    switch (op.op) {
      case "folder.create": {
        // The first is the folder itself, each other in one before it.
        const root = folders.size === 0;
        const parent_id = op.parent_id && folders.get(op.parent_id);
        const id = renew(folders, op.id);
        if (!id || root !== !op.parent_id || (!root && !parent_id) || op.access || op.show || op.plugins) return null;
        made.push({ ...op, id, ...(parent_id && { parent_id }) });
        break;
      }
      case "task.create": {
        const folder_id = op.folder_id && folders.get(op.folder_id);
        const id = renew(tasks, op.id);
        if (!id || !folder_id || op.assignees?.length) return null;
        const description = op.description?.replace(/attachment:([0-9a-f-]{36})/g, (link, old: string) => (renewed.has(old) ? `attachment:${renewed.get(old)!}` : link));
        made.push({ ...op, id, folder_id, ...(description && { description }), ...(op.done_at !== undefined && { done_at: Math.min(op.done_at, now) }) });
        break;
      }
      case "task.drop": {
        const id = tasks.get(op.id);
        if (!id) return null;
        made.push({ ...op, id });
        break;
      }
      case "task.update": {
        const id = tasks.get(op.id);
        // Paused, and nothing else.
        const { op: what, id: of, paused, pause_note, ...more } = op;
        if (!id || paused !== true || Object.keys(more).length) return null;
        made.push({ op: what, id, paused, ...(pause_note && { pause_note }) });
        break;
      }
      case "dep.add": {
        const [before, after] = [tasks.get(op.before), tasks.get(op.after)];
        if (!before || !after) return null;
        made.push({ ...op, before, after });
        break;
      }
      case "attachment.add": {
        const task_id = op.task_id && tasks.get(op.task_id);
        const [id, file] = [renewed.get(op.id), files.get(op.id)];
        if (!task_id || op.job_id || !id || !file) return null;
        attachments.push([{ ...op, id, task_id }, file]);
        break;
      }
      default:
        return null;
    }
  }
  return folders.size ? { root: folders.values().next().value!, ops: made, attachments } : null;
}
