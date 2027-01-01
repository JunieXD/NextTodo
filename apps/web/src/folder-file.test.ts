// Folders' files as fixtures/folder-file.json has them; the server is checked against the same
// (crates/server/tests/it/folder_file.rs). Names stand for ids: of a folder its name, of a task its title, of an attachment its name.

import { v7 as uuidv7 } from "uuid";
import { expect, test } from "vitest";
import type { Op } from "./api/types/Op";
import fixture from "../../../fixtures/folder-file.json";
import { apply } from "./domain/apply";
import { Board } from "./domain/board";
import { copyFolder, gatherTasks } from "./domain/copy";
import { type Data, emptySnapshot, fromSnapshot, toSnapshot } from "./domain/data";
import { type ReadFolder, anew, readFolderFile, writeFolderFile } from "./folder-file";
import { writeTar } from "./tar";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const { today, now } = fixture;
const cx = { me: ME, now, local: { today }, effectsOf: () => undefined, effectsAfter: () => [], pluginOf: () => null, lastDone: () => undefined };
const board = (d: Data) => new Board(toSnapshot(d), { today }, ME);

type AnyOp = Record<string, unknown>;
const IDS = ["id", "folder_id", "parent_id", "task_id", "before", "after"];

/** `ops` with the ids `names` has in place of names, and in what descriptions refer to, or the other way round. */
function renamed(ops: AnyOp[], names: Map<string, string>): Op[] {
  const swap = (key: string, value: unknown) => {
    if (typeof value !== "string") return value;
    if (key === "description") return [...names].reduce((s, [from, to]) => s.replaceAll(`attachment:${from})`, `attachment:${to})`), value);
    return IDS.includes(key) ? (names.get(value) ?? value) : value;
  };
  return ops.map((op) => Object.fromEntries(Object.entries(op).map(([key, value]) => [key, swap(key, value)]))) as unknown as Op[];
}

/** What each thing `ops` make is called, by its id. */
const called = (ops: AnyOp[]) => new Map(ops.flatMap((op): [string, string][] => (op.name || op.title ? [[op.id as string, (op.name ?? op.title) as string]] : [])));

/** An id for each thing `ops` name, in the order they come. */
const ids = (ops: AnyOp[]) => new Map(ops.flatMap((op) => IDS.flatMap((key) => (typeof op[key] === "string" ? [op[key]] : []))).map((name): [string, string] => [name, uuidv7()]));

const bytes = new Blob(["12345"]);
const failure = (file: Blob) => readFolderFile(file).then(() => null, (e: Error) => e.message);

/** What is in `folder` put in no one's data yet, and the board of it. */
function into(folder: ReadFolder) {
  const made = anew(folder, now)!;
  const d = fromSnapshot(emptySnapshot());
  apply(d, made.ops, cx);
  apply(d, made.attachments.map(([op]) => op), cx);
  return { root: made.root, board: board(d) };
}

test.each(fixture.exports)("a file, $name, and what it makes where it is imported", async (e) => {
  const d = fromSnapshot(emptySnapshot());
  apply(d, renamed(fixture.given, ids(fixture.given)), cx);
  const b = board(d);
  const state = !!e.keep_done;
  const copies = e.folder
    ? copyFolder(b, b.snapshot.folders.find((f) => f.name === e.folder)!.id, null, { id: uuidv7(), name: e.folder }, { state })
    : gatherTasks(b, e.tasks!.map((title) => b.snapshot.tasks.find((t) => t.title === title)!), e.as!, state);
  expect(renamed(copies.ops, called(copies.ops))).toEqual(e.ops);

  const read = await readFolderFile(await writeFolderFile(copies, () => Promise.resolve(bytes)));
  expect([read.name, read.files.size]).toEqual([e.folder ?? e.as, copies.files.length]);
  // Saved in turn as it is.
  const { root, board: theirs } = into(read);
  const again = copyFolder(theirs, root, null, { id: uuidv7(), name: read.name }, { state: true });
  expect(renamed(again.ops, called(again.ops))).toEqual(e.ops);
});

test.each(fixture.refused)("refused: $name", async ({ ops }) => {
  const made = renamed(ops, ids(ops));
  const files = made.flatMap((op): [string, Blob][] => (op.op === "attachment.add" ? [[`files/${op.id}`, new Blob([new Uint8Array(op.size)])]] : []));
  expect(await failure(writeTar([["folder.json", new Blob([JSON.stringify({ format: 1, ops: made })])], ...files]))).toMatch(/^文件已损坏/);
});

test("a file cut short, changed or of a later version is refused, saying which", async () => {
  const d = fromSnapshot(emptySnapshot());
  apply(d, renamed(fixture.given, ids(fixture.given)), cx);
  const b = board(d);
  const copies = copyFolder(b, b.snapshot.folders[0].id, null, { id: uuidv7(), name: "回归测试" }, { state: false });
  const whole = await writeFolderFile(copies, () => Promise.resolve(bytes));
  const damaged = "文件已损坏，或不是 NextTodo 导出的文件夹";
  // Its end, and its last attachment's file; that alone, as what is left reads as a whole tar; in a file's middle.
  expect(await failure(whole.slice(0, whole.size - 1024))).toBeNull();
  for (const size of [whole.size - 2048, whole.size - 1300, 700, 0]) expect(await failure(whole.slice(0, size))).toBe(damaged);
  expect(await failure(new Blob(["不是"]))).toBe(damaged);
  expect(await failure(await writeFolderFile(copies, () => Promise.resolve(new Blob(["1234"]))))).toBe(damaged);
  const json = (value: unknown) => writeTar([["folder.json", new Blob([JSON.stringify(value)])]]);
  expect(await failure(json({ format: 2, things: [] }))).toBe("该文件来自更新版本的 NextTodo，请先更新");
  expect(await failure(json([]))).toBe(damaged);
  expect(await failure(writeTar([["backup.json", new Blob(["{}"])]]))).toBe(damaged);
});

test("what was done by a clock ahead of this one is done now", () => {
  const ops: Op[] = [
    { op: "folder.create", id: uuidv7(), name: "回归测试" },
  ];
  ops.push({ op: "task.create", id: uuidv7(), title: "登录", folder_id: (ops[0] as { id: string }).id, done: true, done_at: now + 1000 });
  const { board: b } = into({ name: "回归测试", ops, files: new Map() });
  expect(b.snapshot.tasks[0].done_at).toBe(now);
});
