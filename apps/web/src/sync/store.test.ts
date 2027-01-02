import { v7 as uuidv7 } from "uuid";
import { expect, onTestFinished, test, vi } from "vitest";
import type { AiJob } from "../api/types/AiJob";
import type { Effect } from "../api/types/Effect";
import type { ErrorBody } from "../api/types/ErrorBody";
import type { Folder } from "../api/types/Folder";
import type { LogEntry } from "../api/types/LogEntry";
import type { Mutation } from "../api/types/Mutation";
import type { Op } from "../api/types/Op";
import type { Plugin } from "../api/types/Plugin";
import type { Task } from "../api/types/Task";
import { Rejected } from "../domain/apply";
import { type Base, emptySnapshot } from "../domain/data";
import { isoDate } from "../domain/dates";
import { type Pending, type Saved, Store } from "./store";

/** The user whose data it is. */
const ME = "019a4b2c-0000-7000-8000-0000000000ee";

const id = (n: number) => `019a4b2c-0000-7000-8000-${String(n).padStart(12, "0")}`;

function task(n: number, title: string, extra: Partial<Task> = {}): Task {
  return {
    id: id(n),
    number: n,
    folder_id: null,
    title,
    description: "",
    done_at: null,
    dropped: false,
    start: null,
    due: null,
    sort_key: `a${n}`,
    created_at: 0,
    updated_at: 0,
    assignees: [],
    created_by: ME,
    updated_by: ME,
    created_via: null,
    updated_via: null,
    ...extra,
  };
}

function setup(saved: Saved = Store.empty()) {
  /** What saving waits on; resolved unless a test holds it back. */
  let written = Promise.resolve();
  const sent: Mutation[] = [];
  const rejected: [Mutation, ErrorBody, string | undefined][] = [];
  const arrived: LogEntry[][] = [];
  const uploaded = new Set<string>();
  const awaited: [string, boolean][] = [];
  const dropped: Mutation[] = [];
  const confirmed: Mutation[] = [];
  let last = saved;
  let online = true;
  const outbox = new Map(saved.outbox.map((p) => [p.mutation.id, p]));
  const store = new Store(ME, saved, {
    save(copy, queued: Pending[], settled) {
      for (const p of queued) outbox.set(p.mutation.id, p);
      for (const id of settled) outbox.delete(id);
      last = { ...copy, outbox: [...outbox.values()] };
      return written.then(() => true);
    },
    online: () => online,
    send: (m) => sent.push(m),
    uploaded: (m) => m.ops.every((op) => op.op !== "attachment.add" || uploaded.has(op.id)),
    awaiting(m, missing) {
      awaited.push([m.id, missing]);
      // As the session's files do: missing, they are not uploaded from then on.
      if (missing) for (const op of m.ops) if (op.op === "attachment.add") uploaded.delete(op.id);
    },
    rejected: (m, e, unshared) => rejected.push([m, e, unshared]),
    dropped: (m) => dropped.push(m),
    arrived: (e) => arrived.push(e),
    confirmed: (ms) => confirmed.push(...ms),
  });
  const titles = () => store.getView().board.sort([...store.getView().board.snapshot.tasks]).map((t) => t.title);
  const hold = () => {
    let release!: () => void;
    written = new Promise((r) => (release = r));
    return release;
  };
  const connect = (on: boolean) => void (online = on);
  return { store, sent, rejected, arrived, titles, hold, uploaded, awaited, dropped, confirmed, connect, saved: () => last };
}

/** Lets the saves made so far finish. */
const settle = () => new Promise((r) => setTimeout(r));

/** How the server echoes a change back. */
const echo = (m: Mutation, seq: number, effects: LogEntry["effects"]): LogEntry => ({ seq, id: m.id, user: ME, actor: null, effects, plugin: null, created_at: 0 });

test("a change shows at once, is sent once saved, and leaves the queue when the server confirms it", async () => {
  const { store, sent, titles, hold, saved } = setup();
  const release = hold();
  const { effects } = store.commit([{ op: "task.create", id: id(1), title: "交电费", sort_key: "a1" }]);
  expect(titles()).toEqual(["交电费"]);
  expect(store.getView().pending).toBe(1);
  expect(saved().outbox).toHaveLength(1);
  // Not sent, nor sent again on reconnecting, until it is saved.
  await settle();
  expect([sent.length, store.unconfirmed.length]).toEqual([0, 0]);
  release();
  await settle();
  expect([sent.length, store.unconfirmed.length]).toEqual([1, 1]);
  expect(store.standing(sent[0].id)).toBe("waiting");

  const made = effects[0].after as Task;
  store.receive([echo(sent[0], 1, [{ kind: "task", before: null, after: { ...made, number: 7 } }])], 1);
  expect(store.getView().pending).toBe(0);
  expect(store.standing(sent[0].id)).toBe("confirmed");
  expect(store.getView().board.task(id(1))!.number).toBe(7);
  expect([store.since, saved().seq, saved().base.tasks.length]).toEqual([1, 1, 1]);
});

test("changes the Android widget could not send join the queue in the order made, and are sent once saved", async () => {
  const { store, sent, hold, saved } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "交房租")] } });
  const mine = store.commit([{ op: "task.create", id: id(2), title: "买菜", sort_key: "a2" }]);
  await settle();
  const earlier = { id: uuidv7({ msecs: 1 }), ops: [{ op: "task.update" as const, id: id(1), done: true }] };
  const release = hold();
  store.adopt([earlier, sent[0]]);
  expect(store.getView().board.task(id(1))!.done_at).not.toBeNull();
  expect(saved().outbox.map((p) => p.mutation.id).sort()).toEqual([earlier.id, mine.id].sort());
  expect(store.unconfirmed.map((m) => m.id)).toEqual([mine.id]);
  release();
  await settle();
  expect(sent.map((m) => m.id)).toEqual([mine.id, earlier.id]);
});

test("a completion record moved to today says the day here, which the server checks it against", async () => {
  const today = isoDate(new Date());
  const due = { date: "2026-11-30", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const record = { task_id: id(1), due: "2026-11-20", done: "2026-11-20", again: 0 };
  const { store, sent } = setup({ ...Store.empty(), base: { ...Store.empty().base, tasks: [task(1, "吃药", { due })], completions: [record] } });
  store.commit([{ op: "completion.update", task_id: id(1), due: record.due, again: 0, done: today }]);
  await settle();
  expect(sent[0].today).toBe(today);
});

test("changes from elsewhere merge under the ones still queued", () => {
  const { store, titles, arrived } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "写初稿")] } });
  store.commit([{ op: "task.update", id: id(1), title: "写终稿" }]);
  const other = { kind: "task" as const, before: null, after: task(2, "投稿") };
  store.receive([{ seq: 5, id: id(50), user: ME, actor: "Claude Code", effects: [other], plugin: null, created_at: 0 }], 5);
  expect(titles()).toEqual(["写终稿", "投稿"]);
  expect(arrived.flat().map((e) => e.actor)).toEqual(["Claude Code"]);
});

// Syncing through a drive (docs/local/drive.md#先存本机), the app's server makes changes again under those of other devices.
test("a change the server made again is told of only the first time, whichever number it has then", async () => {
  const { store, sent, arrived, titles } = setup();
  store.commit([{ op: "task.create", id: id(1), title: "一", sort_key: "a1" }]);
  await settle();
  const made = (title: string): Effect[] => [{ kind: "task", before: null, after: task(1, title) }];
  store.receive([echo(sent[0], 1, made("一"))], 1);
  const other = { ...echo({ id: id(51), ops: [] }, 2, [{ kind: "task", before: null, after: task(2, "别处加的") }]) };
  store.receive([other, echo(sent[0], 3, made("一，在别处改过"))], 3);
  expect(titles()).toEqual(["一，在别处改过", "别处加的"]);
  expect(arrived).toEqual([[other]]);
});

test("a change the server took and then had to drop leaves the queue as what came before it arrives", async () => {
  const { store, sent, rejected, titles } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "一")] } });
  store.commit([{ op: "task.update", id: id(1), title: "一，改过" }]);
  store.commit([{ op: "task.create", id: id(2), title: "二", sort_key: "a2" }]);
  await settle();
  store.acked(sent[0].id, 1);
  store.acked(sent[1].id, 2);
  // Another device's went in first; the second got another number.
  store.receive([echo({ id: id(51), ops: [] }, 3, [{ kind: "task", before: task(1, "一"), after: null }]), echo(sent[1], 4, [{ kind: "task", before: null, after: task(2, "二") }])], 4);
  expect([titles(), store.getView().pending, rejected]).toEqual([["二"], 0, []]);
  expect(store.unconfirmed).toEqual([]);
});

test("a change the server took is confirmed though the data is downloaded again before it arrives", async () => {
  const { store, sent, dropped, confirmed } = setup();
  store.commit([{ op: "task.create", id: id(1), title: "一", sort_key: "a1" }]);
  await settle();
  store.acked(sent[0].id, 1);
  store.resync({ seq: 2, base: { ...emptySnapshot(), tasks: [task(1, "一")] } });
  store.receive([], 2);
  store.connected();
  store.acked(sent[1].id, 1);
  await settle();
  expect([sent.map((m) => m.id), dropped, confirmed.map((m) => m.id), store.getView().pending]).toEqual([[sent[0].id, sent[0].id], [], [sent[0].id], 0]);
});

test("those listening hear of each change the server tells of, this copy's own and what went on in plugins' hidden folders too, with the data the server had before and after them", () => {
  const { store } = setup();
  const heard: [string[], string[], string[]][] = [];
  const titles = (s: Base) => s.tasks.map((t) => t.title);
  store.hear((entries, before, after) => heard.push([entries.map((e) => e.id), titles(before), titles(after)]));
  const { id: mine } = store.commit([{ op: "task.create", id: id(1), title: "写初稿" }]);
  const added = { kind: "task" as const, before: null, after: task(2, "投稿") };
  const hidden = { kind: "task" as const, before: null, after: task(3, "打卡") };
  store.receive([{ seq: 1, id: mine, user: ME, actor: null, effects: store.effectsOf(mine)!, plugin: null, created_at: 0 }], 1);
  store.commit([{ op: "task.create", id: id(4), title: "改稿" }]);
  store.receive([{ seq: 2, id: id(52), user: ME, actor: "Claude Code", effects: [added], plugin: null, created_at: 0 }, { seq: 3, id: id(53), user: ME, actor: null, effects: [hidden], hidden: [0], plugin: "file/habits", created_at: 0 }], 3);
  expect(heard).toEqual([
    [[mine], [], ["写初稿"]],
    [[id(52), id(53)], ["写初稿"], ["写初稿", "投稿", "打卡"]],
  ]);
});

test("what went on in plugins' hidden folders is told of only to the plugins", () => {
  const { store, arrived } = setup();
  const added = (n: number) => ({ kind: "task" as const, before: null, after: task(n, `第 ${n} 项`) });
  const entry = (seq: number, effects: Effect[], hidden: number[]) => ({ seq, id: id(50 + seq), user: ME, actor: null, effects, hidden, plugin: "file/habits", created_at: 0 });
  store.receive([entry(1, [added(1)], [0]), entry(2, [added(2), added(3)], [0])], 2);
  expect(arrived.flat().map((e) => e.effects)).toEqual([[added(3)]]);
  expect(store.getView().all.tasks.map((t) => t.id)).toEqual([id(1), id(2), id(3)]);
});

test("undoing a plugin's change waiting to be sent breaks nothing once what it changed is deleted elsewhere", () => {
  const { store } = setup();
  const f: Folder = { id: id(9), parent_id: null, name: "书单", sort_key: "a0", color: null, icon: null, description: "", created_at: 0, updated_at: 0 };
  const t = task(1, "读书", { folder_id: f.id });
  const renamed = { ...t, title: "读书笔记" };
  const entry = (seq: number, effects: Effect[], plugin: string | null): LogEntry => ({ seq, id: id(50 + seq), user: ME, actor: null, effects, plugin, created_at: 0 });
  store.receive([entry(1, [{ kind: "folder", before: null, after: f }, { kind: "task", before: null, after: t }], null), entry(2, [{ kind: "task", before: t, after: renamed }], "file/habits")], 2);
  store.commit([{ op: "undo", mutation: id(52) }]);
  store.receive([entry(3, [{ kind: "task", before: renamed, after: null }, { kind: "folder", before: f, after: null }], null)], 3);
  expect([store.getView().all.tasks, store.getView().stuck.size]).toEqual([[], 0]);
});

test("a rejected change leaves the view and is reported", async () => {
  const { store, sent, rejected, titles } = setup();
  store.commit([{ op: "task.create", id: id(1), title: "一", sort_key: "a1" }]);
  await settle();
  store.reject(sent[0].id, { code: "conflict", message: "事项 ID 已存在" });
  expect(titles()).toEqual([]);
  expect(rejected.map(([, e]) => e.message)).toEqual(["事项 ID 已存在"]);
  expect(store.standing(sent[0].id)).toBe("turned down");
});

test("a change turned down as the folder it was made in is no longer shared with the user says so", async () => {
  const folder = (n: number, name: string, parent_id: string | null): Folder => ({ id: id(n), parent_id, name, sort_key: `a${n}`, color: null, icon: null, description: "", created_at: 0, updated_at: 0 });
  const [shared, wiring, paint] = [folder(7, "装修", null), folder(8, "水电", id(7)), folder(9, "油漆", id(7))];
  const share = { folder_id: shared.id, owner: id(50), members: [ME], viewers: [] };
  const receipt = { id: id(30), task_id: id(1), job_id: null, name: "发票.png", type: "image/png", size: 100, created_at: 0, file: id(31) };
  const base = {
    ...Store.empty().base,
    folders: [shared, wiring, paint],
    tasks: [task(1, "买瓷砖", { folder_id: shared.id }), task(2, "交房租"), task(3, "布线", { folder_id: wiring.id })],
    attachments: [receipt],
    shares: [share],
  };
  const { store, sent, rejected, uploaded } = setup({ ...Store.empty(), seq: 3, base });
  // Made offline; meanwhile the folder stopped being shared, and the task of the user's own was deleted elsewhere.
  store.commit([{ op: "task.update", id: id(1), title: "买地砖" }]);
  store.commit([{ op: "task.update", id: id(2), title: "交电费" }]);
  // Out of the folder, and changed there after, as the server still has it in the folder.
  store.commit([{ op: "folder.update", id: wiring.id, parent_id: null }]);
  store.commit([{ op: "task.update", id: id(3), title: "布线和插座" }]);
  store.commit([{ op: "folder.delete", id: paint.id }]);
  store.commit([{ op: "ai_job.create", id: id(20), text: "周末买灯", local_time: "2026-11-17 09:00 星期二", folder_id: shared.id }]);
  store.commit([{ op: "attachment.update", id: receipt.id, task_id: id(2) }]);
  // Made here, moved out and changed again: the server has none of it.
  store.commit([{ op: "task.create", id: id(4), title: "买灯", sort_key: "a4", folder_id: shared.id }]);
  store.commit([{ op: "task.update", id: id(4), folder_id: null }]);
  store.commit([{ op: "task.update", id: id(4), title: "买吊灯" }]);
  store.commit([{ op: "attachment.add", id: id(32), name: "灯.png", type: "image/png", size: 1, task_id: id(4) }]);
  uploaded.add(id(32));
  store.commit([{ op: "folder.create", id: id(10), name: "软装", parent_id: shared.id }]);
  store.commit([{ op: "folder.update", id: id(10), parent_id: null }]);
  store.commit([{ op: "task.create", id: id(5), title: "选窗帘", sort_key: "a5", folder_id: id(10) }]);
  store.resync({ seq: 9, base: emptySnapshot() });
  store.connected();
  await settle();
  for (const m of sent) store.reject(m.id, { code: "not_found", message: "事项不存在" });
  expect(rejected.map(([, , unshared]) => unshared)).toEqual([
    "装修",
    undefined,
    ...Array.from({ length: 12 }, () => "装修"),
  ]);
});

test("a change another tab heard turned down leaves the view without being reported again", async () => {
  const { store, rejected, titles, saved } = setup();
  const { id: change } = store.commit([{ op: "task.create", id: id(1), title: "一", sort_key: "a1" }]);
  const [made] = store.queued;
  await store.drop(change);
  expect([titles(), saved().outbox, rejected, store.standing(change)]).toEqual([[], [], [], "turned down"]);
  // Handed over by a tab that had not heard yet, it stays out.
  store.adopt([made]);
  expect([titles(), store.getView().pending, store.standing(change)]).toEqual([[], 0, "turned down"]);
});

test("a change heard turned down before another tab hands it over is not taken", async () => {
  const { store, titles } = setup();
  const made = { id: id(9), ops: [{ op: "task.create" as const, id: id(1), title: "一", sort_key: "a1" }] };
  await store.drop(made.id);
  store.adopt([made]);
  expect([titles(), store.getView().pending]).toEqual([[], 0]);
});

test("a change longer than the server takes is refused as it is made, not left to wait for good", () => {
  const { store } = setup();
  const long = Array.from({ length: 500 }, (_, n): Op => ({ op: "task.create", id: id(n + 100), title: "长文", description: "长".repeat(6000) }));
  expect(() => store.commit(long)).toThrow("每次改动不能超过 8 MB");
  expect(store.queued).toEqual([]);
  expect(store.getView().board.snapshot.tasks).toEqual([]);
});

test("a change that no longer applies waits for the server instead of breaking the view", () => {
  const { store, titles } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "旧")] } });
  const { id: change } = store.commit([{ op: "task.update", id: id(1), title: "新" }]);
  store.receive([{ seq: 1, id: id(60), user: ME, actor: null, effects: [{ kind: "task", before: task(1, "旧"), after: null }], plugin: null, created_at: 0 }], 1);
  expect(titles()).toEqual([]);
  expect(store.getView().stuck.has(change)).toBe(true);
});

test("changes the server has not seen yet can be undone here", async () => {
  const { store, titles } = setup();
  const { id: made } = store.commit([{ op: "task.create", id: id(1), title: "一", sort_key: "a1" }]);
  store.commit([{ op: "undo", mutation: made }]);
  expect(titles()).toEqual([]);
  await settle();
  expect(store.unconfirmed).toHaveLength(2);
});

test("an attachment the server has not yet is made by the last change adding it or bringing it back", () => {
  const { store } = setup({
    ...Store.empty(),
    base: { ...Store.empty().base, tasks: [task(1, "审价")], attachments: [{ id: id(5), task_id: id(1), job_id: null, name: "报价.txt", type: "text/plain", size: 5, created_at: 0, file: id(5) }] },
  });
  const add = { op: "attachment.add", id: id(6), name: "合同.pdf", type: "application/pdf", size: 3, task_id: id(1) } as const;
  expect(store.madeBy(id(5))).toBeUndefined();
  const { id: added } = store.commit([add]);
  expect(store.madeBy(id(6))).toBe(added);
  const { id: deleted } = store.commit([{ op: "attachment.delete", id: id(5) }]);
  const { id: back } = store.commit([{ op: "undo", mutation: deleted }]);
  expect(store.madeBy(id(5))).toBe(back);
});

test("the last time a repeating task was done is found among the changes, also after undoing it, one time after another", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  // Done once on another device, then here.
  const first = task(1, "背单词", { due: { ...due, date: "2026-11-11" }, completions: { count: 1, last: "2026-11-10" } });
  store.receive([{ seq: 1, id: id(70), user: ME, actor: null, effects: [{ kind: "task", before: task(1, "背单词", { due }), after: first }], plugin: null, created_at: 0 }], 1);
  const { id: second } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-11" }]);
  store.commit([{ op: "task.update", id: id(1), title: "背单词 30 个" }]);
  const count = () => store.getView().board.task(id(1))!.completions?.count;
  expect([count(), store.lastDone(store.getView().board.task(id(1))!)]).toEqual([2, second]);

  const { id: undone } = store.commit([{ op: "undo", mutation: second }]);
  expect([count(), store.lastDone(store.getView().board.task(id(1))!)]).toEqual([1, id(70)]);
  // Undoing the undo is the last time again.
  const { id: redone } = store.commit([{ op: "undo", mutation: undone }]);
  expect([count(), store.lastDone(store.getView().board.task(id(1))!)]).toEqual([2, redone]);
  // Brought back after being deleted, it was not done one more time.
  const { id: deleted } = store.commit([{ op: "task.delete", id: id(1) }]);
  store.commit([{ op: "undo", mutation: deleted }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(redone);
});

test("a time done is not taken back once the task was done again since", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: first } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-11" }]);
  // As offered on a copy that had not heard of the second time yet.
  expect(() => store.commit([{ op: "undo", mutation: first }])).toThrow("又完成或撤销过");
  expect(store.getView().board.task(id(1))!.completions?.count).toBe(2);
});

test("a time done, taken back and done again that day, is not taken back by undoing the first", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const done = { op: "task.update" as const, id: id(1), done: true, today: "2026-11-10" };
  const { id: first } = store.commit([done]);
  const { id: undone } = store.commit([{ op: "undo", mutation: first }]);
  store.commit([done]);
  // The same count on the same day as after the first, yet not the first.
  expect(() => store.commit([{ op: "undo", mutation: first }])).toThrow("又完成或撤销过");
  expect(() => store.commit([{ op: "undo", mutation: undone }])).toThrow("又完成或撤销过");
  // Nor by a change that does it again first.
  expect(() => store.commit([done, { op: "undo", mutation: first }])).toThrow("又完成或撤销过");
  expect(store.getView().board.task(id(1))!.completions?.count).toBe(1);
});

test("times done are taken back one after another, the last first", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: first } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  const { id: second } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-11" }]);
  store.commit([{ op: "undo", mutation: second }]);
  store.commit([{ op: "undo", mutation: first }]);
  expect(store.getView().board.task(id(1))!.completions).toBeUndefined();
});

test("a change that did a task twice is undone whole", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: both } = store.commit(
    ["2026-11-10", "2026-11-11"].map((today) => ({ op: "task.update" as const, id: id(1), done: true, today })),
  );
  store.commit([{ op: "undo", mutation: both }]);
  const t = store.getView().board.task(id(1))!;
  expect([t.completions, t.due?.date]).toEqual([undefined, "2026-11-10"]);
});

test("the last time is offered to undo though doing it cleared how its reminder was handled", () => {
  const due = { date: "2026-11-20", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  store.commit([{ op: "reminder.handle", task: id(1), at: 1000, until: 2000 }]);
  const { id: done } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-20" }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(done);
});


test("the record undoing the last time done takes back is the one it made, not an older one it moved to that day", () => {
  const due = { date: "2026-11-11", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const older = { task_id: id(1), due: "2026-11-10", done: "2026-11-10", again: 0 };
  const { store } = setup({ ...Store.empty(), base: { ...Store.empty().base, tasks: [task(1, "背单词", { due, completions: { count: 1, last: "2026-11-10" } })], completions: [older] } });
  store.commit([
    { op: "task.update", id: id(1), done: true, today: "2026-11-11" },
    { op: "completion.update", task_id: id(1), due: older.due, again: 0, done: "2026-11-11" },
  ]);
  expect(store.lastDoneRecord(store.getView().board.task(id(1))!)).toMatchObject({ due: "2026-11-11", done: "2026-11-11" });
});

test("the record undoing the last time done takes back is the one it made again after undoing it in the same change", () => {
  const due = { date: "2026-11-11", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...Store.empty().base, tasks: [task(1, "背单词", { due })] } });
  store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-11" }]);
  store.commit([
    { op: "completion.undo", task_id: id(1) },
    { op: "task.update", id: id(1), done: true, today: "2026-11-12" },
  ]);
  expect(store.lastDoneRecord(store.getView().board.task(id(1))!)).toMatchObject({ due: "2026-11-11", done: "2026-11-12" });
});

test("the record undoing the last time done takes back is the one it made, due as it was moved to then", () => {
  const due = { date: "2026-11-11", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup({ ...Store.empty(), base: { ...Store.empty().base, tasks: [task(1, "背单词", { due })] } });
  store.commit([{ op: "task.update", id: id(1), due: { ...due, date: "2026-11-12" }, done: true, today: "2026-11-12" }]);
  expect(store.lastDoneRecord(store.getView().board.task(id(1))!)).toMatchObject({ due: "2026-11-12", done: "2026-11-12" });
});

test("the record undoing the last time done takes back is the one it made, though done on a day before the latest", () => {
  const due = { date: "2026-11-12", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const later = { task_id: id(1), due: "2026-11-11", done: "2026-11-11", again: 0 };
  const { store } = setup({ ...Store.empty(), base: { ...Store.empty().base, tasks: [task(1, "背单词", { due, completions: { count: 1, last: "2026-11-11" } })], completions: [later] } });
  store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  expect(store.lastDoneRecord(store.getView().board.task(id(1))!)).toMatchObject({ due: "2026-11-12", done: "2026-11-10" });
});

test("the last time is not offered to undo when made and done in one change", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store } = setup();
  store.commit([
    { op: "task.create", id: id(1), title: "背单词", sort_key: "a1", due },
    { op: "task.update", id: id(1), done: true, today: "2026-11-10" },
  ]);
  expect([store.getView().board.task(id(1))!.completions?.count, store.lastDone(store.getView().board.task(id(1))!)]).toEqual([1, undefined]);
});

test("the last time is not offered to undo when done together with other tasks", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const tasks = [task(1, "背单词", { due }), task(2, "跑步", { due })];
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks } });
  store.commit([1, 2].map((n) => ({ op: "task.update" as const, id: id(n), done: true, today: "2026-11-10" })));
  // Undoing both would take back the run done since as well.
  store.commit([{ op: "task.update", id: id(2), done: true, today: "2026-11-11" }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBeUndefined();
});

test("taking back the last time done is queued as undoing the change that did it, to take back no other once replayed", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const } };
  const { store, saved } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  const { id: second } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-11" }]);
  store.commit([{ op: "completion.undo", task_id: id(1) }]);
  expect(store.getView().board.task(id(1))!.completions?.count).toBe(1);
  expect(saved().outbox.at(-1)!.mutation.ops).toEqual([{ op: "undo", mutation: second }]);
});

test("a refused change is not queued", () => {
  const { store, sent } = setup();
  expect(() => store.commit([{ op: "task.update", id: id(9), title: "x" }])).toThrow("事项不存在");
  expect([store.unconfirmed.length, sent.length]).toEqual([0, 0]);
});

test("a fresh copy keeps the queued changes on top", () => {
  const { store, titles } = setup({ ...Store.empty(), seq: 3, base: { ...emptySnapshot(), tasks: [task(1, "旧")] } });
  store.commit([{ op: "task.create", id: id(2), title: "新", sort_key: "a2" }]);
  store.resync({ seq: 90, base: { ...emptySnapshot(), tasks: [task(3, "服务器上的")] } });
  expect(titles()).toEqual(["新", "服务器上的"]);
  expect(store.since).toBe(90);
});

test("a copy without the settings that go with the account, or its devices, gets them on connecting", () => {
  // Downloaded while the server was too old to keep them.
  const { store } = setup({ ...Store.empty(), seq: 3, base: { ...emptySnapshot(), prefs: undefined, devices: undefined } });
  expect(() => store.commit([{ op: "prefs.set", keep_done: 2 }])).toThrow(Rejected);
  store.receive([], 3, { prefs: { keep_done: 4 }, devices: [], plugins: [] });
  store.commit([{ op: "prefs.set", keep_done: 2, if_unset: true }]);
  expect(store.getView().board.snapshot.prefs).toEqual({ keep_done: 4 });
  expect(store.getView().board.snapshot.devices).toEqual([]);
});

test("a change the fresh copy already has leaves the queue when the server acknowledges it again", async () => {
  const { store, sent, titles } = setup();
  store.commit([{ op: "task.create", id: id(1), title: "交电费", sort_key: "a1" }]);
  await settle();
  // The server applied it at 5, but the reply was lost; later the copy was too old and downloaded afresh.
  store.resync({ seq: 9, base: { ...emptySnapshot(), tasks: [task(1, "交电费")] } });
  expect(store.getView().stuck.has(sent[0].id)).toBe(true);
  store.acked(sent[0].id, 12);
  expect(store.unconfirmed).toHaveLength(1);
  store.acked(sent[0].id, 5);
  expect([store.unconfirmed.length, store.getView().stuck.size, store.standing(sent[0].id)]).toEqual([0, 0, "confirmed"]);
  expect(titles()).toEqual(["交电费"]);
});

test("a change comes after the queued ones also when the clock has gone back since they were made", async () => {
  // Queued while the clock was a minute ahead, before the page opened again.
  const at = Date.now() + 60_000;
  const queued: Pending = { mutation: { id: uuidv7({ msecs: at }), ops: [{ op: "task.create", id: id(1), title: "交电费", sort_key: "a1" }] }, at };
  const { store, saved } = setup({ ...Store.empty(), outbox: [queued] });
  store.commit([{ op: "task.update", id: id(1), title: "交水费" }]);
  await settle();
  const ids = saved().outbox.map((p) => p.mutation.id);
  expect(ids.toSorted()).toEqual(ids);
});

test("a task becomes ready as its start comes, the view moving on then and not before, and back with the clock", () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 12, 19, 59, 30) });
  onTestFinished(() => void vi.useRealTimers());
  const saved = Store.empty();
  saved.base.tasks = [task(1, "抢票", { start: "2026-11-12", start_time: "20:00" })];
  const { store } = setup(saved);
  let moved = 0;
  store.subscribe(() => moved++);
  const status = () => store.getView().board.status(store.getView().board.task(id(1))!);
  store.tick();
  expect([status(), moved]).toEqual(["waiting", 0]);
  vi.setSystemTime(new Date(2026, 10, 12, 20, 0, 5));
  store.tick();
  expect([status(), moved]).toEqual(["ready", 1]);
  // The clock or the time zone turned back.
  vi.setSystemTime(new Date(2026, 10, 12, 19, 30));
  store.tick();
  expect([status(), moved]).toEqual(["waiting", 2]);
});

test("a task waits again as the span of a repeating one before it starts, and with the clock turned back no more", () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 12, 21, 59, 30) });
  onTestFinished(() => void vi.useRealTimers());
  const saved = Store.empty();
  const due = { date: "2026-11-13", time: "02:00", from: { date: "2026-11-12", time: "22:00" }, repeat: { every: 1, unit: "day", from: "due" } } as const;
  saved.base.tasks = [task(1, "值班", { due, completions: { count: 1, last: "2026-11-12" } }), task(2, "写交接")];
  saved.base.dependencies = [{ before: id(1), after: id(2), created_at: 0 }];
  const { store } = setup(saved);
  const status = () => store.getView().board.status(store.getView().board.task(id(2))!);
  const unlocked = () => store.getView().board.unlocks(store.getView().board.task(id(1))!).length;
  store.tick();
  expect([status(), unlocked()]).toEqual(["ready", 0]);
  vi.setSystemTime(new Date(2026, 10, 12, 22, 0, 5));
  store.tick();
  expect([status(), unlocked()]).toEqual(["waiting", 1]);
  // Not done by the next span's start: doing this one then leaves it held up.
  vi.setSystemTime(new Date(2026, 10, 13, 21, 59, 30));
  store.tick();
  expect([status(), unlocked()]).toEqual(["waiting", 1]);
  vi.setSystemTime(new Date(2026, 10, 13, 22, 0, 5));
  store.tick();
  expect([status(), unlocked()]).toEqual(["waiting", 0]);
  vi.setSystemTime(new Date(2026, 10, 12, 21, 30));
  store.tick();
  expect(status()).toBe("ready");
});

test("the view moves on as a task in a plugin's hidden folder starts, for the plugin to see", () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 12, 19, 59, 30) });
  onTestFinished(() => void vi.useRealTimers());
  const saved = Store.empty();
  const habits = { id: id(1), parent_id: null, name: "习惯", sort_key: "a1", color: null, icon: null, description: "", created_at: 0, updated_at: 0 };
  saved.base.folders = [{ ...habits, plugin: { id: "file/habits", access: "hidden" } }];
  saved.base.tasks = [task(1, "抢票", { folder_id: id(1), start: "2026-11-12", start_time: "20:00" })];
  const { store } = setup(saved);
  vi.setSystemTime(new Date(2026, 10, 12, 20, 0, 5));
  store.tick();
  expect(store.getView().board.now.time).toBe("20:00");
});

test("a change adding attachments goes once its files are uploaded, and those after it once the server has it", async () => {
  const { store, sent, uploaded, awaited } = setup();
  store.connected();
  store.commit([{ op: "task.create", id: id(1), title: "报销", sort_key: "a1" }]);
  const add = store.commit([{ op: "attachment.add", id: id(2), name: "发票.png", type: "image/png", size: 3, task_id: id(1) }]);
  store.commit([{ op: "attachment.update", id: id(2), name: "发票 1.png" }]);
  await settle();
  expect(sent.map((m) => m.id)).toHaveLength(1);
  expect(awaited.at(-1)).toEqual([add.id, false]);

  uploaded.add(id(2));
  store.flush();
  expect(sent.map((m) => m.id).at(-1)).toBe(add.id);
  expect(sent).toHaveLength(2);

  // Its file is not on the server after all: it waits to be uploaded again, and what comes after it
  // with it.
  store.reject(add.id, { code: "file_missing", message: "附件的文件不在服务器上，请重新上传" });
  expect(awaited.at(-1)).toEqual([add.id, true]);
  expect(store.getView().pending).toBe(3);
  store.flush();
  expect(sent).toHaveLength(2);
  uploaded.add(id(2));
  store.flush();
  expect(sent).toHaveLength(3);
  expect(sent.at(-1)!.id).toBe(add.id);

  store.receive([echo(sent[0], 1, []), echo(sent[2], 2, [])], 2);
  expect(sent).toHaveLength(4);
  expect(sent.at(-1)!.ops[0].op).toBe("attachment.update");
});

test("others go past a change whose files are on their way, up to the first that may rest on it", async () => {
  const { store, sent, uploaded, awaited } = setup();
  store.connected();
  const titles = () => sent.map((m) => m.ops.map((op) => (op.op === "attachment.add" ? op.name : op.op === "task.update" ? (op.title ?? "勾掉") : op.op)).join());
  const attach = (file: number, name: string, task: number) => store.commit([{ op: "attachment.add", id: id(file), name, type: "image/png", size: 3, task_id: id(task) }]);
  store.commit([{ op: "task.create", id: id(1), title: "报销", sort_key: "a1" }, { op: "task.create", id: id(2), title: "买菜", sort_key: "a2" }]);
  const first = attach(11, "发票 1.png", 1);
  await settle();
  sent.length = 0;
  // The app says which device it is on each time it opens.
  store.commit([{ op: "device.set", id: id(90), name: "手机", app: "android", kind: "phone", locked: false }]);
  // Of another task, and of the same one, as long as it is there after.
  store.commit([{ op: "task.update", id: id(2), title: "买菜和水果" }]);
  store.commit([{ op: "task.update", id: id(1), done: true }]);
  // Another task's file goes as soon as it is uploaded; the same task's second waits for its first, and what is after for it.
  uploaded.add(id(12)).add(id(13));
  attach(12, "小票.png", 2);
  attach(13, "发票 2.png", 1);
  store.commit([{ op: "task.update", id: id(2), title: "买水果" }]);
  await settle();
  expect(titles()).toEqual(["device.set", "买菜和水果", "勾掉", "小票.png"]);
  expect(awaited.at(-1)).toEqual([first.id, false]);

  uploaded.add(id(11));
  store.flush();
  expect(titles().at(-1)).toBe("发票 1.png");
  expect(sent).toHaveLength(5);
  store.receive([echo(sent[4], 1, [])], 1);
  expect(titles().slice(5)).toEqual(["发票 2.png", "买水果"]);
});

test("a change that may rest on one with files waits for it, and all after it", async () => {
  const ops: Op[][] = [
    // Its text shows the picture.
    [{ op: "task.update", id: id(2), description: `![](${id(11)})` }],
    [{ op: "task.delete", id: id(1) }],
    // It may be the folder of the task.
    [{ op: "folder.delete", id: id(9) }],
    [{ op: "attachment.update", id: id(11), name: "发票.png" }],
  ];
  const receipts: Folder = { id: id(9), parent_id: null, name: "报销", sort_key: "a9", color: null, icon: null, description: "", created_at: 0, updated_at: 0 };
  const base = { ...Store.empty().base, folders: [receipts], tasks: [task(1, "报销", { folder_id: id(9) }), task(2, "买菜")] };
  for (const resting of ops) {
    const { store, sent } = setup({ ...Store.empty(), base });
    store.connected();
    store.commit([{ op: "attachment.add", id: id(11), name: "发票 1.png", type: "image/png", size: 3, task_id: id(1) }]);
    store.commit(resting);
    store.commit([{ op: "task.create", id: id(3), title: "别的", sort_key: "a3" }]);
    await settle();
    expect(sent, resting[0].op).toEqual([]);
  }
  // Undoing says nothing of what it takes back.
  const { store, sent } = setup({ ...Store.empty(), base });
  store.connected();
  const { id: renamed } = store.commit([{ op: "task.update", id: id(2), title: "买水果" }]);
  store.commit([{ op: "attachment.add", id: id(11), name: "发票 1.png", type: "image/png", size: 3, task_id: id(1) }]);
  store.commit([{ op: "undo", mutation: renamed }]);
  await settle();
  expect(sent.map((m) => m.id)).toEqual([renamed]);
});

test("the last time of a repeat is what made the task done until it is reopened and done again", () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 10, 9) });
  onTestFinished(() => void vi.useRealTimers());
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const, until: "2026-11-10" } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: last } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(last);
  store.commit([{ op: "task.update", id: id(1), done: false }]);
  vi.setSystemTime(new Date(2026, 10, 10, 10));
  store.commit([{ op: "task.update", id: id(1), done: true }]);
  // Done again as it is now, the last time is no longer why.
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(undefined);
});

test("the last time of a repeat is what made the task done again once doing it again and reopening it are undone", () => {
  vi.useFakeTimers({ now: new Date(2026, 10, 10, 9) });
  onTestFinished(() => void vi.useRealTimers());
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const, until: "2026-11-10" } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: last } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  const { id: reopened } = store.commit([{ op: "task.update", id: id(1), done: false }]);
  vi.setSystemTime(new Date(2026, 10, 10, 10));
  const { id: again } = store.commit([{ op: "task.update", id: id(1), done: true }]);
  store.commit([{ op: "undo", mutation: again }]);
  store.commit([{ op: "undo", mutation: reopened }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(last);
});

test("the last time of a repeat stays what made the task done as the time it was done is changed", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const, until: "2026-11-10" } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: last } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  const at = store.getView().board.task(id(1))!.done_at!;
  store.commit([{ op: "task.update", id: id(1), done_at: at - 60_000 }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(last);
});

test("the last time of a repeat a plugin did is what made the task done, what it did in its hidden folders aside", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const, until: "2026-11-10" } };
  const habits: Folder = { id: id(9), parent_id: null, name: "习惯", sort_key: "a0", color: null, icon: null, description: "", created_at: 0, updated_at: 0, plugin: { id: "file/habits", access: "hidden" } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), folders: [habits], tasks: [task(1, "背单词", { due })] } });
  const { id: last } = store.commit([
    { op: "task.update", id: id(1), done: true, today: "2026-11-10" },
    { op: "folder.create", id: id(8), name: "统计", parent_id: habits.id },
  ], "file/habits");
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(last);
});

test("the last time of a repeat is the undo that did it again, its time changed before it was undone", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const, until: "2026-11-10" } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: last } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  const at = store.getView().board.task(id(1))!.done_at!;
  store.commit([{ op: "task.update", id: id(1), done_at: at - 60_000 }]);
  const { id: undone } = store.commit([{ op: "undo", mutation: last }]);
  const { id: again } = store.commit([{ op: "undo", mutation: undone }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(again);
});

test("the last time of a repeat is what made the task done again once reopening it is undone", () => {
  const due = { date: "2026-11-10", repeat: { every: 1, unit: "day" as const, from: "due" as const, until: "2026-11-10" } };
  const { store } = setup({ ...Store.empty(), base: { ...emptySnapshot(), tasks: [task(1, "背单词", { due })] } });
  const { id: last } = store.commit([{ op: "task.update", id: id(1), done: true, today: "2026-11-10" }]);
  const { id: reopened } = store.commit([{ op: "task.update", id: id(1), done: false }]);
  store.commit([{ op: "undo", mutation: reopened }]);
  expect(store.lastDone(store.getView().board.task(id(1))!)).toBe(last);
});

/** What a plugin keeps under a key. */
const DAYS = { plugin: "file/habits", key: "days" };
const days = Array.from({ length: 60 }, (_, i) => ({ day: i, count: 1, note: "跑步" }));
/** With `count` on day `n`. */
const counted = (n: number, count: number) => days.map((d) => (d.day === n ? { ...d, count } : d));
const replacing = (n: number, value: number) => [{ op: "replace" as const, path: `/${n}/count`, value }];

/** A copy with a plugin that keeps `days`, set by change 50. */
function keeping(): Saved {
  const saved = Store.empty();
  saved.base.plugins = [{ id: DAYS.plugin, on: "all", package: { generation: id(9) } } as unknown as Plugin];
  saved.base.plugin_data = [{ ...DAYS, value: days, rev: id(50) }];
  return saved;
}

test("what a plugin keeps goes as what it changes, one that is not waiting for those; and all whole, in order, once it was set elsewhere meanwhile", async () => {
  const { store, sent } = setup(keeping());
  store.connected(true);
  const set = (value: unknown) => store.commit([{ op: "plugin.set", ...DAYS, generation: id(9), value }], DAYS.plugin).id;
  const patch = (rev: string, patch: unknown) => ({ op: "plugin.patch", ...DAYS, generation: id(9), rev, patch });
  const values = [counted(3, 2), counted(5, 7), null];
  const ids: string[] = [];
  for (const value of values) {
    ids.push(set(value));
    await settle();
  }
  const [first, second] = ids;
  const { id: aside } = store.commit([{ op: "task.create", id: id(1), title: "交电费" }]);
  await settle();
  const both = [...replacing(3, 1), ...replacing(5, 7)];
  expect(sent.map((m) => [m.id, m.ops[0]])).toEqual([[first, patch(id(50), replacing(3, 2))], [second, patch(first, both)], [aside, expect.anything()]]);

  sent.length = 0;
  for (const id of [first, second]) store.reject(id, { code: "stale", message: "" });
  expect(sent.map((m) => [m.id, "value" in m.ops[0] && m.ops[0].value])).toEqual(ids.map((id, i) => [id, values[i]]));
});

test("what a plugin sets again before it is sent goes once, as it is last; not where it was sent, or something else was done to its data since", async () => {
  const { store, sent, saved, connect } = setup(keeping());
  connect(false);
  const set = (value: unknown, key = DAYS.key, run?: string) =>
    store.commit([{ op: "plugin.set", ...DAYS, key, generation: id(9), value }], DAYS.plugin, run).id;
  const waiting = () => saved().outbox.map((p) => p.mutation.id);
  const ran = set(1, DAYS.key, id(70));
  // The room this makes may be what the other key takes.
  const cleared = set(null);
  const other = set(3, "other");
  await settle();
  set(4);
  store.commit([{ op: "folder.create", id: id(71), name: "别的事" }]);
  await settle();
  const last = set(5);
  await settle();
  expect([waiting().filter((id) => [ran, cleared, other, last].includes(id)), store.getView().pending]).toEqual([[ran, cleared, other, last], 5]);
  connect(true);
  store.connected();
  const next = set(6);
  await settle();
  expect([sent.length, waiting().at(-1), waiting().length]).toEqual([6, next, 6]);
});

test("a plugin's version before, which a server taking patches leaves out on connecting, stays as the copy has it", () => {
  const { store } = setup(keeping());
  const installed = (version: string, previous?: object) => ({ id: DAYS.plugin, on: "all", package: { generation: id(9), manifest: { version }, ...(previous && { previous }) } }) as unknown as Plugin;
  const before = { manifest: { version: "1.0.0" }, data: { days } };
  const kept = () => store.getView().all.plugins.map((p) => [p.package!.manifest.version, p.package!.previous]);
  store.receive([], 1, { plugins: [installed("1.1.0", before)] });
  store.receive([], 1, { plugins: [installed("1.1.0")], patches: true });
  expect(kept()).toEqual([["1.1.0", before]]);
  store.receive([], 1, { plugins: [installed("1.1.0")] });
  expect(kept()).toEqual([["1.1.0", undefined]]);
});

test("what another device changed of what a plugin keeps is taken where it is of what is here, and kept without the values", () => {
  const told = (rev: string): LogEntry => ({
    seq: 1,
    id: id(60),
    user: ME,
    actor: null,
    effects: [{ kind: "plugin_data", before: { ...DAYS, value: null, rev }, after: { ...DAYS, value: null, rev: id(60), patch: replacing(3, 2) } }],
    plugin: DAYS.plugin,
    created_at: 0,
  });
  const { store, saved } = setup(keeping());
  const kept = () => store.getView().all.plugin_data;
  expect([store.receive([told(id(51))], 1), store.since, kept()]).toEqual([false, 0, [{ ...DAYS, value: days, rev: id(50) }]]);
  expect([store.receive([told(id(50))], 1), store.since, kept()]).toEqual([true, 1, [{ ...DAYS, value: counted(3, 2), rev: id(60) }]]);
  expect(saved().log[0][1]).toEqual([{ kind: "plugin_data", before: { ...DAYS, value: null, rev: id(50) }, after: { ...DAYS, value: null, rev: id(60) } }]);
});

test("what undoing would put back of what plugins keep is kept with its values: what an agent had one do, and what did or undid a job's calls", () => {
  const { store, saved } = setup(keeping());
  const gone: Effect = { kind: "plugin_data", before: { ...DAYS, value: days, rev: id(50) }, after: null };
  const back: Effect = { kind: "plugin_data", before: null, after: { ...DAYS, value: days, rev: id(50) } };
  const job = { id: id(1), plugins: { calls: [] } } as unknown as AiJob;
  const undone: Effect[] = [gone, { kind: "ai_job", before: null, after: job }];
  const entry = (seq: number, effects: Effect[], by: Partial<LogEntry>) => ({ seq, id: id(60 + seq), user: ME, actor: null, plugin: null, created_at: 0, effects, ...by });
  store.receive([entry(1, undone, {}), entry(2, [back], { actor: "AI 整理", plugin: DAYS.plugin })], 2);
  expect(saved().log.map(([, effects]) => effects)).toEqual([undone, [back]]);
});
