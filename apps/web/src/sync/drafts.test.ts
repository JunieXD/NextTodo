import { afterEach, expect, test, vi } from "vitest";
import { DRAFT, addToDraft, draft, draftIn, draftsOf, keepDraft, keepSetting, keepStaged, onDrafts, setting, stagedFiles } from "./drafts";

const U = "u1";
const FOLDER = "019a4b2c-0000-7000-8000-000000000010";
const file = (name: string) => ({ id: name, name, type: "image/png", size: 1 });
const kept = (d: object) => localStorage.setItem(`drafts:${U}`, JSON.stringify({ text: {}, files: {}, set: {}, withdrawn: [], ...d }));
// Of other tabs' changes, of which there are none here.
for (const how of ["addEventListener", "removeEventListener"]) vi.stubGlobal(how, () => {});
afterEach(() => localStorage.clear());

test("the draft an earlier version kept for a page is the one there is, going where it was to", () => {
  kept({ text: { [FOLDER]: "买砂纸" }, files: { [FOLDER]: [file("a.png")] }, set: { [FOLDER]: { starred: true } } });
  expect([draft(U, DRAFT), stagedFiles(U, DRAFT), setting(U, DRAFT)]).toEqual(["买砂纸", [file("a.png")], { starred: true, into: { folder: FOLDER, on: FOLDER } }]);
  kept({ text: { [FOLDER]: "买砂纸" }, set: { [FOLDER]: { into: null } } });
  expect(setting(U, DRAFT).into).toEqual({ folder: null, on: FOLDER });
  kept({ text: { calendar: "体检" } });
  expect([draft(U, DRAFT), setting(U, DRAFT)]).toEqual(["体检", {}]);
});

test("those of several pages are a line each, with all their files, and kept so from the next write on", () => {
  kept({ text: { next: "买菜", calendar: "体检", "widget-1": "另一份" }, files: { root: [file("b.png")], next: [file("a.png")] }, set: { next: { due: null } } });
  keepDraft(U, DRAFT, `${draft(U, DRAFT)}！`);
  expect([draft(U, DRAFT), stagedFiles(U, DRAFT).map((f) => f.name), setting(U, DRAFT)]).toEqual(["买菜\n体检！", ["a.png", "b.png"], { due: null }]);
  expect([draft(U, "widget-1"), draft(U, "calendar"), stagedFiles(U, "root")]).toEqual(["另一份", "", []]);
});

test("nothing written for one of them is lost, its description and the tasks to come before; what is set is the first's that has it", () => {
  const made = (title: string) => ({ id: title, title, folder: null });
  const due = { date: "2026-11-20" };
  kept({
    text: { next: "甲", calendar: "乙" },
    set: { next: { description: "甲说明", before: ["a"], made: [made("a")] }, calendar: { description: "乙说明", due, starred: true, before: ["b"], made: [made("b")] } },
  });
  keepDraft(U, DRAFT, draft(U, DRAFT));
  expect(setting(U, DRAFT)).toEqual({ description: "甲说明\n\n乙说明", due, starred: true, before: ["a", "b"], made: [made("a"), made("b")] });
});

test("what was pasted on several lines goes with what was written for the other pages, each a line of its own", () => {
  kept({ text: { next: "买牛奶", calendar: "买鸡蛋 买面包" }, set: { calendar: { lines: ["买鸡蛋", "买面包"] } } });
  expect([draft(U, DRAFT), setting(U, DRAFT).lines]).toEqual(["买牛奶\n买鸡蛋 买面包", ["买牛奶", "买鸡蛋", "买面包"]]);
});

test("a box hears of whatever is put in the draft, by another page's still at it too", () => {
  let heard = 0;
  const stop = onDrafts(() => heard++);
  keepStaged(U, DRAFT, [file("a.png")]);
  keepSetting(U, DRAFT, { starred: true });
  stop();
  keepDraft(U, DRAFT, "买菜");
  expect([heard, draftIn(draftsOf(U), DRAFT)]).toEqual([2, { text: "买菜", files: [file("a.png")], set: { starred: true } }]);
});

test("a plugin's text goes after what is there, into the folder it gives", () => {
  keepDraft(U, DRAFT, "买");
  addToDraft(U, "牛奶", FOLDER);
  expect([draft(U, DRAFT), setting(U, DRAFT).into]).toEqual(["买 牛奶", { folder: FOLDER, on: FOLDER }]);
});
