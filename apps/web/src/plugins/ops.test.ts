import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import type { Nt } from "./api";
import client from "./client.ts?script";
import { readFilter, readOps, readValue } from "./ops";

/** The `nt` the script NextTodo puts in a plugin's frame makes, the time being `now`; the page's `crypto`, and what it is told of. */
function frame(now: number, page: { crypto?: Partial<Crypto>; heard?: [type: string, f: (e: unknown) => void][]; sent?: unknown[] } = {}): Nt {
  const start = { zone: null, context: {}, look: { dark: false, theme: "default", controls: "default", motion: "default", variables: {}, parts: "", plain: "", room: "" }, faces: [] };
  const global = {
    document: {
      currentScript: { dataset: { nt: JSON.stringify(start) } },
      documentElement: { style: {}, dataset: {} },
      head: { appendChild: (element: object) => element },
      createElement: () => ({}),
      addEventListener() {},
    },
    parent: { postMessage: (m: unknown) => page.sent?.push(m) },
    addEventListener: (type: string, f: (e: unknown) => void) => page.heard?.push([type, f]),
    AudioNode: class {},
    AudioContext: class {},
    HTMLMediaElement: class {
      get volume() {
        return 1;
      }
    },
    crypto: page.crypto ?? crypto,
    Date: { now: () => now },
  };
  runInNewContext(client, global);
  return (global as unknown as { nt: Nt }).nt;
}

const task = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const folder = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";

describe("a plugin's frame", () => {
  it("has crypto.randomUUID() where the page has none, as over plain HTTP", () => {
    const plain: Partial<Crypto> = { getRandomValues: (a) => crypto.getRandomValues(a) };
    frame(0, { crypto: plain });
    const ids = Array.from({ length: 300 }, () => plain.randomUUID!());
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(ids).size).toBe(300);
  });

  it("is broken by what is thrown in it, not by the ResizeObserver's notice, which some WebViews give as an error", () => {
    const page = { heard: [], sent: [] } as { heard: [string, (e: unknown) => void][]; sent: { nt: string; message?: string }[] };
    frame(0, page);
    const notice = "ResizeObserver loop completed with undelivered notifications.";
    for (const e of [{ message: notice, error: null }, { message: notice, error: notice }, { message: "Script error.", error: null }, { message: "Uncaught Error: 坏了", error: new Error("坏了") }])
      page.heard.find(([type]) => type === "error")![1](e);
    expect(page.sent.filter((m) => m.nt === "error")).toEqual([{ nt: "error", message: "Uncaught Error: 坏了" }]);
  });
});

describe("what a plugin hands nt.apply", () => {
  it("takes ops as the server reads them", async () => {
    const ops = [
      { op: "task.create", id: task, folder_id: folder, title: "写初稿", tags: ["写作"], due: { date: "2026-12-31", time: "18:00" } },
      { op: "task.update", id: task, done: true },
    ];
    expect(await readOps(ops)).toEqual({ ok: true, ops });
  });

  it("takes the ids nt.id() makes, which sort by when they were made", async () => {
    const [early, late] = [frame(0x0190a1b2c3d4), frame(0x0190a1b2c3d5)];
    const id = early.id();
    expect(id.startsWith("0190a1b2-c3d4-7")).toBe(true);
    expect(id < late.id()).toBe(true);
    const ids = Array.from({ length: 300 }, () => late.id());
    expect(await readOps([{ op: "task.create", id, title: "写初稿" }, ...ids.map((id) => ({ op: "task.delete", id }))])).toMatchObject({ ok: true });
  });

  it("turns down the ops plugins may not hand in, and takes those it may with a permission", async () => {
    const off = [
      { op: "attachment.add", id: task, name: "a.png", type: "image/png", size: 1, task_id: task },
      { op: "undo", mutation: task },
      { op: "plugin.set", plugin: "file/x", generation: task, key: "k", value: 1 },
    ];
    for (const op of off) expect(await readOps([op])).toMatchObject({ ok: false, code: "forbidden" });
    const ops = [
      { op: "share.add", folder_id: folder, username: "bob", role: "edit" },
      { op: "attachment.delete", id: task },
      { op: "prefs.set", accent: null },
      { op: "ai_job.delete", id: task },
    ];
    expect(await readOps(ops)).toEqual({ ok: true, ops });
  });

  it("says what is wrong, as the app says it of what is typed", async () => {
    const wrong = async (op: object) => {
      const r = await readOps([{ op: "task.update", id: task }, op]);
      return r.ok ? "" : `${r.code} ${r.message}`;
    };
    expect(await wrong({ op: "task.update", id: task, title: "长".repeat(201) })).toBe("invalid 第 2 个操作 task.update 有误：title 标题不能超过 200 个字");
    expect(await wrong({ op: "task.update", id: task, due: { date: "2026-02-30" } })).toBe("invalid 第 2 个操作 task.update 有误：due.date 日期“2026-02-30”格式错误，应为 YYYY-MM-DD");
    expect(await wrong({ op: "task.update", id: task, colour: "red" })).toMatch(/^invalid 第 2 个操作 task.update 有误：.*colour/);
    expect(await wrong({ op: "task.update", id: "42" })).toMatch(/^invalid 第 2 个操作 task.update 有误：id /);
    // The server takes UUIDv7 only: what crypto.randomUUID() makes is turned down here, not as it syncs.
    expect(await wrong({ op: "task.create", id: "0190a1b2-c3d4-4e5f-8a9b-0c1d2e3f4a5b", title: "写初稿" })).toBe("invalid 第 2 个操作 task.create 有误：id ID 应为 nt.id() 生成的 UUIDv7");
    expect(await wrong({ op: "task.frob", id: task })).toBe("invalid 第 2 个不是操作");
    // What the server would read otherwise: `done: null` as no change, `#写作` as 写作.
    expect(await wrong({ op: "task.update", id: task, done: null })).toMatch(/^invalid 第 2 个操作 task.update 有误：done /);
    expect(await wrong({ op: "task.update", id: task, tag: ["#写作"] })).toBe("invalid 第 2 个操作 task.update 有误：tag.0 应写作“写作”");
    expect(await wrong({ op: "task.update", id: task, due: null })).toBe("");
    // But not what nothing else in the change goes by, as the server makes it good; what it refuses is.
    expect(await wrong({ op: "folder.update", id: folder, color: "#AABBCC" })).toBe("");
    expect(await wrong({ op: "attachment.update", id: task, name: " 收据.pdf " })).toBe("");
    expect(await wrong({ op: "task.update", id: task, paused: true, pause_note: "等快递 " })).toBe("");
    expect(await wrong({ op: "folder.update", id: folder, color: "#AABBCC " })).toBe("invalid 第 2 个操作 folder.update 有误：color 应写作“#aabbcc”");
    expect(await wrong({ op: "folder.update", id: folder, color: "#abc" })).not.toBe("");
    expect(await wrong({ op: "attachment.update", id: task, name: "收\t据.pdf" })).not.toBe("");
    expect(await wrong({ op: "task.update", id: task, paused: true, pause_note: "等\t快递" })).not.toBe("");
    expect(await wrong({ op: "folder.update", id: folder, color: "淡蓝" })).toBe("invalid 第 2 个操作 folder.update 有误：color 应为预设的颜色的名字，或 #rrggbb");
    expect(await wrong({ op: "task.update", id: task, paused: true, pause_note: " " })).toBe("invalid 第 2 个操作 task.update 有误：pause_note 在等什么不能为空");
  });

  it("turns down repeats the server would not read, which would reckon days without end", async () => {
    const repeat = (r: object) => ({ every: 1, unit: "week", from: "due", ...r });
    const read = async (r: object) => [
      (await readValue("Repeat", repeat(r))).ok,
      (await readOps([{ op: "task.update", id: task, due: { date: "2026-12-14", repeat: repeat(r) } }])).ok,
    ];
    for (const r of [
      { days: [1, 3, 5] },
      { days: [1, 2, 3, 4, 5], legal: true, region: "HK" },
      { days: [5, 4, 3, 2, 1, 1], legal: true },
      { days: [1, 2, 3, 4, 5, 6], legal: true },
      { days: [6, 7], legal: true },
      { days: [1, 2], legal: true },
      { days: [1, 2, 3, 4, 5], every: 2, legal: true },
      { every: 2, weeks: [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5]], cycle_from: "2026-11-02", legal: true },
      { every: 3, weeks: [[1], [], [5]], cycle_from: "2026-11-04" },
      { unit: "month", days: [5], nth: [-1] },
      { unit: "month", every: 12, days: [2, 4], nth: [1, 3] },
      { unit: "day", every: 4, days: [1, 2], cycle_from: "2026-11-05" },
      { unit: "month", days: [1], lunar: true },
      { unit: "month", days: [31] },
      { moved_from: "2026-12-10" },
    ])
      expect(await read(r), JSON.stringify(r)).toEqual([true, true]);
    for (const r of [
      { every: 0 },
      { days: [] },
      { days: [9] },
      { unit: "day", days: [1] },
      { unit: "month", days: [32] },
      { unit: "month", lunar: true },
      { unit: "month", days: [31], lunar: true },
      { legal: true },
      { unit: "day", legal: true },
      { unit: "month", days: [1], legal: true },
      { days: [1, 2, 3, 4, 5, 6], big_week: "2026-11-02" },
      { unit: "day", skip_holidays: true },
      { every: 2, weeks: [[1], [2], [3]], cycle_from: "2026-11-02" },
      { every: 2, weeks: [[], []], cycle_from: "2026-11-02" },
      { every: 2, weeks: [[1], [2]] },
      { every: 2, days: [1], weeks: [[1], [2]], cycle_from: "2026-11-02" },
      { every: 5, weeks: [[1], [], [], [], []], cycle_from: "2026-11-02" },
      { unit: "month", nth: [1] },
      { unit: "month", days: [1], nth: [0] },
      { unit: "month", days: [8], nth: [1] },
      { days: [1], nth: [1] },
      { unit: "month", days: [1], nth: [1], lunar: true },
      { unit: "day", every: 4, days: [1, 2] },
      { unit: "day", every: 40, days: [1], cycle_from: "2026-11-05" },
      { unit: "day", every: 4, days: [5], cycle_from: "2026-11-05" },
      { unit: "day", every: 4, days: [1, 2], cycle_from: "2026-11-05", legal: true },
      { region: "HK" },
      { from: "done", moved_from: "2026-12-10" },
    ])
      expect(await read(r), JSON.stringify(r)).toEqual([false, false]);
  });

  it("takes for nt.filter.set a saved filter's parts, but not its name, nor tags written otherwise than kept", async () => {
    const ok = async (f: object) => (await readFilter(f)).ok;
    expect(await ok({})).toBe(true);
    expect(await ok({ folders: [null, folder], except_folders: [folder], tags: ["早上"], badges: { "file/quadrants": ["重要"] } })).toBe(true);
    expect(await ok({ page: folder, due: "week", folders: [null], direct: true })).toBe(true);
    expect(await ok({ name: "早上", tags: ["早上"] })).toBe(false);
    expect(await ok({ tags: ["#早上"] })).toBe(false);
    expect(await ok({ folders: ["工作"] })).toBe(false);
  });

  it("leaves the standard formats to other checks, such as of an action's params", async () => {
    const v4 = "0190a1b2-c3d4-4e5f-8a9b-0c1d2e3f4a5b";
    expect((await readOps([{ op: "task.create", id: v4, title: "写初稿" }])).ok).toBe(false);
    const { Validator } = await import("@cfworker/json-schema");
    expect(new Validator({ type: "string", format: "uuid" }, "2020-12").validate(v4).valid).toBe(true);
  });
});
