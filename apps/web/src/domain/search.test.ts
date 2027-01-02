import { expect, test } from "vitest";
import cases from "../../../../fixtures/search.json";
import type { Attachment } from "../api/types/Attachment";
import type { Folder } from "../api/types/Folder";
import type { Snapshot } from "../api/types/Snapshot";
import type { Task } from "../api/types/Task";
import { Board } from "./board";
import { emptySnapshot } from "./data";
import { find, findFolders, foundIn, hits, holds, names, numbers, searching } from "./search";

/** The titles a search for `query` finds among `tasks`, in order. */
function found(query: string, tasks: (Partial<Task> & { title: string; files?: string[] })[]) {
  const board = new Board(
    {
      ...emptySnapshot(),
      tasks: tasks.map(({ files: _, ...t }, i) => ({ id: String(i), number: i + 1, folder_id: null, description: "", done_at: null, dropped: false, start: null, due: null, sort_key: `a${i}`, assignees: [], created_at: 0, updated_at: 0, created_by: "me", updated_by: "me", created_via: null, updated_via: null, ...t })),
      attachments: tasks.flatMap(({ files = [] }, i) => files.map((name) => ({ id: name, task_id: String(i), name }) as Attachment)),
    } as Snapshot,
    { today: "2026-12-22" },
    "me",
  );
  return find(board, searching(query), board.snapshot.tasks).map((t) => t.title);
}

/** The names of the folders a search for `query` finds among `folders`, in order. */
const foundFolders = (query: string, folders: { name: string; description?: string }[]) =>
  findFolders(searching(query), folders.map(({ name, description = "" }) => ({ name, description }) as Folder)).map((f) => f.name);

// As crates/core/tests/search.rs.
test.each(cases.tasks)("searches find what the fixtures say: $name", (c) => {
  expect(found(c.query, [c])).toEqual(c.found ? [c.title] : []);
  expect((c.files ?? []).filter((name) => names(searching(c.query), { name } as Attachment))).toEqual(c.names ?? []);
});

test.each(cases.numbers)("searches go by the number as the fixtures say: $name", (c) => {
  expect(numbers(searching(c.query), c.label)).toBe(c.rank ?? null);
});

test("the task by its number comes first, done or not, then those with it written", () => {
  expect(found("3", [{ title: "买 3 斤苹果" }, { title: "买菜" }, { title: "交报告", done_at: 1 }, { title: "3 月体检" }])).toEqual(["交报告", "买 3 斤苹果", "3 月体检"]);
});

test.each(cases.folders)("searches find folders as the fixtures say: $name", (c) => {
  expect(foundFolders(c.query, [{ name: c.folder, description: c.description }])).toEqual(c.found ? [c.folder] : []);
});

test("folders are found by the name first, as written before only read so, then by the description, which is not found by pinyin", () => {
  expect(foundFolders("ma", [{ name: "采购", description: "找 Mark 报价" }, { name: "妈妈" }, { name: "Mac 软件" }, { name: "家里", description: "妈妈的事" }])).toEqual(["Mac 软件", "妈妈", "采购"]);
});

test("Chinese is found by its pinyin: whole, the first letters, or both, the last cut short", () => {
  for (const typed of ["shiyanbaogao", "sybg", "shiyanbg", "syanbaog", "baog", "BaoGao", "tijiao"]) expect(holds("提交 实验报告", typed), typed).toBe(true);
  for (const typed of ["b", "ybs", "baogaoa", "bagao", "2026"]) expect(holds("提交 实验报告", typed), typed).toBe(false);
  // Read more than one way, with ü as v, and with letters and digits between.
  for (const [name, typed] of [["重复事项", "chongfu"], ["银行转账", "yhzz"], ["绿萝浇水", "lvluo"], ["买 iPhone 17 壳", "miphone17ke"], ["周报3", "zb3"]]) expect(holds(name, typed), name).toBe(true);
});

test("what was looked for is shown where it is: each word, every time, whichever its case, those that touch as one; and read so where not written", () => {
  const shown = (query: string, text: string, read?: boolean) => hits(searching(query), text, read).map((s) => text.slice(s.from, s.to));
  expect(shown("报告 实验", "提交实验报告，报告要两份")).toEqual(["实验报告", "报告"]);
  expect(shown("api #早上", "Read the API docs, then the api key")).toEqual(["API", "api"]);
  expect(shown("sybg", "提交 实验 报告 实验报告", true)).toEqual(["实验 报告"]);
  expect(shown("bg", "报报告", true)).toEqual(["报告"]);
  expect(shown("bg 提交", "BG 提交报告", true)).toEqual(["BG", "提交"]);
  expect(shown("sybg", "提交实验报告")).toEqual([]);
  expect(shown("#3", "买 3 斤苹果")).toEqual([]);
});

test("of a description, the line with what the title doesn't have is shown, without its Markdown, from a little before it", () => {
  const of = (query: string, title: string, description: string) => foundIn(searching(query), { title, description });
  const long = "# 报告\n\n- [ ] 先把上周的 **实验数据** 整理成表格，再写结论\n- [x] 交报告";
  expect(of("数据 报告", "交报告", long)).toBe("先把上周的 实验数据 整理成表格，再写结论");
  expect(of("结论", "交报告", long)).toBe("…验数据 整理成表格，再写结论");
  expect(of("报告", "交报告", long)).toBe("报告");
  expect(of("example", "看文章", "先看 [这篇](https://example.com/a)")).toBe("…这篇](https://example.com/a)");
  expect(of("合同", "交报告", long)).toBeNull();
});

test("a long text read many ways is searched in no time", () => {
  expect(holds("南安".repeat(100), `${"na".repeat(100)}z`)).toBe(false);
});

test("a description is not found by pinyin, being long enough to have the letters of nearly anything", () => {
  expect(found("bg", [{ title: "写周报", description: "实验报告" }])).toEqual([]);
});

test("what is written so comes before what is only read so, and what is done last", () => {
  expect(found("ma", [{ title: "买菜" }, { title: "妈妈生日" }, { title: "回 Mark 邮件" }, { title: "发 mail", done_at: 1 }])).toEqual(["回 Mark 邮件", "买菜", "妈妈生日", "发 mail"]);
  expect(found("mai cai", [{ title: "买菜" }, { title: "买米" }])).toEqual(["买菜"]);
});
