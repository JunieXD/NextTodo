import { describe, expect, it } from "vitest";
import { readOps } from "./ops";

const task = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const folder = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";

describe("what a plugin hands nt.apply", () => {
  it("takes ops as the server reads them", async () => {
    const ops = [
      { op: "task.create", id: task, folder_id: folder, title: "写初稿", tags: ["写作"], due: { date: "2026-12-31", time: "18:00" } },
      { op: "task.update", id: task, done: true },
    ];
    expect(await readOps(ops)).toEqual({ ok: true, ops });
  });

  it("turns down the ops plugins may not hand in", async () => {
    expect(await readOps([{ op: "share.add", folder_id: folder, username: "bob", role: "edit" }])).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("says what is wrong, as the app says it of what is typed", async () => {
    const wrong = async (op: object) => {
      const r = await readOps([{ op: "task.update", id: task }, op]);
      return r.ok ? "" : `${r.code} ${r.message}`;
    };
    expect(await wrong({ op: "task.update", id: task, title: "长".repeat(201) })).toBe("invalid 第 2 个操作 task.update 不对：title 标题不能超过 200 个字");
    expect(await wrong({ op: "task.update", id: task, due: { date: "2026-02-30" } })).toBe("invalid 第 2 个操作 task.update 不对：due.date 日期“2026-02-30”格式错误，应为 YYYY-MM-DD");
    expect(await wrong({ op: "task.update", id: task, colour: "red" })).toMatch(/^invalid 第 2 个操作 task.update 不对：.*colour/);
    expect(await wrong({ op: "task.update", id: "42" })).toMatch(/^invalid 第 2 个操作 task.update 不对：id /);
    expect(await wrong({ op: "task.frob", id: task })).toBe("invalid 第 2 个不是操作");
    // What the server would read otherwise: `done: null` as no change, `#写作` as 写作.
    expect(await wrong({ op: "task.update", id: task, done: null })).toMatch(/^invalid 第 2 个操作 task.update 不对：done /);
    expect(await wrong({ op: "task.update", id: task, tag: ["#写作"] })).toBe("invalid 第 2 个操作 task.update 不对：tag.0 应写作“写作”");
    expect(await wrong({ op: "task.update", id: task, due: null })).toBe("");
  });
});
