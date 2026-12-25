import { expect, test } from "vitest";
import { apply } from "./apply";
import { restoreOps } from "./archive";
import { Board } from "./board";
import { type Data, emptySnapshot, fromSnapshot, toSnapshot } from "./data";

const ME = "019a4b2c-0000-7000-8000-0000000000ee";
const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`;
const cx = { me: ME, now: 1000, local: { today: "2026-11-20" }, effectsOf: () => undefined, effectsAfter: () => [], pluginOf: () => null, lastDone: () => undefined };
const board = (d: Data) => new Board(toSnapshot(d), { today: "2026-11-20" }, ME);

test("restoring a folder takes up what repeats from today, not what is paused itself nor in one inside archived too", () => {
  const d = fromSnapshot(emptySnapshot());
  const daily = { date: "2026-11-16", repeat: { every: 1, unit: "day", from: "due" } } as const;
  apply(
    d,
    [
      { op: "folder.create", id: id(1), name: "英语" },
      { op: "folder.create", id: id(2), name: "词汇", parent_id: id(1) },
      { op: "folder.create", id: id(3), name: "旧书", parent_id: id(1) },
      { op: "task.create", id: id(4), title: "背单词", folder_id: id(2), due: daily },
      { op: "task.create", id: id(5), title: "听力", folder_id: id(1), due: daily },
      { op: "task.create", id: id(6), title: "精读", folder_id: id(3), due: daily },
      { op: "task.create", id: id(7), title: "报名", folder_id: id(1), due: { date: "2026-11-16" } },
      { op: "task.update", id: id(5), paused: true },
      { op: "folder.update", id: id(3), archived: true },
      { op: "folder.update", id: id(1), archived: true },
    ],
    cx,
  );
  const dues = () => [4, 5, 6, 7].map((n) => board(d).task(id(n))!.due!.date);
  // Still in an archived one, it is as it was.
  expect(restoreOps(board(d), id(3), "2026-11-20")).toEqual([{ op: "folder.update", id: id(3), archived: false }]);
  apply(d, restoreOps(board(d), id(1), "2026-11-20"), cx);
  expect(dues()).toEqual(["2026-11-20", "2026-11-16", "2026-11-16", "2026-11-16"]);
  expect(board(d).archive().map((f) => f.name)).toEqual(["旧书"]);
});
